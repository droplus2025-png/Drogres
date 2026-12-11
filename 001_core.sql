-- Drogres server core (Supabase / PostgreSQL).  STATUS: draft, not yet executed against a real database.
-- Principles:
--   * every table is closed to the public key (RLS on, no grants): ALL access goes through the security-definer functions below
--   * trial and subscription time is the SERVER clock only; the device clock is never trusted
--   * a link code is only an invitation (single use, expires); every device then owns a random secret, stored here only as a hash
--   * the 4 paid features (sync, whatsapp text, reports, voice) are all checked by drg_entitled()

create extension if not exists pgcrypto;

create table shops (
  id          uuid primary key default gen_random_uuid(),
  main_device text not null,
  epoch       int  not null default 1,
  trial_ends  timestamptz not null default now() + interval '30 days',
  paid_until  timestamptz,
  created_at  timestamptz not null default now()
);
create table device_trials (           -- survives the deletion of a shop: dissolving and re-creating from the same device does not restart the free month
  device_id  text primary key,
  trial_ends timestamptz not null,
  paid_until timestamptz
);
create table devices (
  shop_id     uuid not null references shops(id) on delete cascade,
  device_id   text not null,
  secret_hash text not null,
  name        text,
  revoked     boolean not null default false,
  joined_at   timestamptz not null default now(),
  last_seen   timestamptz,
  primary key (shop_id, device_id)
);
create table invitations (            -- link codes: stored hashed, single use, 24 h
  code_hash text primary key,
  shop_id   uuid not null references shops(id) on delete cascade,
  expires_at timestamptz not null,
  used_at   timestamptz
);
create table license_codes (          -- subscription codes: stored hashed, single use, a fixed number of days
  code_hash text primary key,
  days      int  not null check (days between 1 and 3660),
  note      text,
  created_at timestamptz not null default now(),
  redeemed_by uuid references shops(id),
  redeemed_at timestamptz
);
create table redeem_attempts (shop_id uuid not null, at timestamptz not null default now());
create index on redeem_attempts (shop_id, at);
create table shop_counters (shop_id uuid primary key references shops(id) on delete cascade, seq bigint not null default 0);  -- one counter per shop: no global contention

-- rows of every shop, hash-partitioned so 1000+ shops spread over many small indexes
create table sync_rows (
  shop_id uuid not null, t text not null, k text not null, d jsonb not null,
  u timestamptz not null, dev text not null, seq bigint not null,
  primary key (shop_id, t, k)
) partition by hash (shop_id);
do $$ begin for i in 0..31 loop
  execute format('create table sync_rows_p%s partition of sync_rows for values with (modulus 32, remainder %s)', i, i);
end loop; end $$;
create index on sync_rows (shop_id, seq);
create index on sync_rows (shop_id, t);

alter table device_trials enable row level security;
alter table shops enable row level security;          alter table devices enable row level security;
alter table invitations enable row level security;    alter table license_codes enable row level security;
alter table redeem_attempts enable row level security; alter table shop_counters enable row level security;
alter table sync_rows enable row level security;
revoke all on all tables in schema public from anon, authenticated;

-- ------------------------------------------------------------------ helpers (never callable by the public key)
create or replace function drg_hash(p text) returns text language sql immutable as
$$ select encode(digest(coalesce(p,''), 'sha256'), 'hex') $$;
create or replace function drg_norm(p text) returns text language sql immutable as
$$ select upper(regexp_replace(coalesce(p,''), '[^A-Za-z0-9]', '', 'g')) $$;

create or replace function drg_norm_license(p text) returns text language sql immutable as
$$ select case when length(drg_norm(p)) = 15 then 'DRG' || drg_norm(p) else drg_norm(p) end $$;

create or replace function drg_auth(p_shop uuid, p_device text, p_secret text, p_need_main boolean default false)
returns shops language plpgsql security definer set search_path = public as $$
declare s shops; d devices;
begin
  select * into s from shops where id = p_shop;
  select * into d from devices where shop_id = p_shop and device_id = p_device;
  if s.id is null or d.device_id is null or d.revoked or d.secret_hash <> drg_hash(p_secret) then raise exception 'UNAUTHORIZED'; end if;
  if p_need_main and s.main_device <> p_device then raise exception 'MAIN_ONLY'; end if;
  -- at most one write per device per 5 minutes: idle polling must be read-only (1500 devices x 2 calls/min would be 50 UPDATEs a second)
  if d.last_seen is null or d.last_seen < now() - interval '5 minutes' then
    update devices set last_seen = now() where shop_id = p_shop and device_id = p_device;
  end if;
  return s;
end $$;

create or replace function drg_entitled(s shops) returns boolean language sql stable as
$$ select now() < s.trial_ends or (s.paid_until is not null and now() < s.paid_until) $$;

create or replace function drg_require_paid(s shops) returns void language plpgsql as
$$ begin if not drg_entitled(s) then raise exception 'SUBSCRIPTION_REQUIRED'; end if; end $$;

-- ------------------------------------------------------------------ shop creation (first device = main device)
create or replace function drg_create_shop(p_device text, p_name text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s shops; tr device_trials; secret text := encode(gen_random_bytes(32), 'hex');
begin
  if coalesce(length(p_device), 0) < 8 or length(p_device) > 80 then raise exception 'BAD_INPUT'; end if;
  insert into device_trials (device_id, trial_ends) values (p_device, now() + interval '30 days') on conflict (device_id) do nothing;
  select * into tr from device_trials where device_id = p_device;
  insert into shops (main_device, trial_ends, paid_until) values (p_device, tr.trial_ends, tr.paid_until) returning * into s;
  insert into devices (shop_id, device_id, secret_hash, name) values (s.id, p_device, drg_hash(secret), left(p_name, 60));
  insert into shop_counters (shop_id) values (s.id);
  return jsonb_build_object('shop', s.id, 'secret', secret, 'epoch', s.epoch, 'trial_ends', s.trial_ends);
end $$;

-- ------------------------------------------------------------------ invitation (main device) and join (secondary)
create or replace function drg_invite(p_shop uuid, p_device text, p_secret text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s shops; code text; alpha text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; i int; b bytea := gen_random_bytes(12);
begin
  s := drg_auth(p_shop, p_device, p_secret, true); perform drg_require_paid(s);
  code := '';
  for i in 0..11 loop code := code || substr(alpha, 1 + (get_byte(b, i) % 32), 1); end loop;
  insert into invitations (code_hash, shop_id, expires_at) values (drg_hash(code), s.id, now() + interval '24 hours');
  return jsonb_build_object('code', substr(code,1,4)||'-'||substr(code,5,4)||'-'||substr(code,9,4), 'expires_at', now() + interval '24 hours');
end $$;

create or replace function drg_join(p_code text, p_device text, p_name text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare inv invitations; s shops; secret text := encode(gen_random_bytes(32), 'hex');
begin
  select * into inv from invitations where code_hash = drg_hash(drg_norm(p_code)) for update;
  if inv.code_hash is null or inv.used_at is not null or inv.expires_at < now() then raise exception 'BAD_LINK_CODE'; end if;
  select * into s from shops where id = inv.shop_id;
  if s.main_device = p_device then raise exception 'IS_MAIN'; end if;
  update invitations set used_at = now() where code_hash = inv.code_hash;
  insert into devices (shop_id, device_id, secret_hash, name) values (s.id, p_device, drg_hash(secret), p_name)
    on conflict (shop_id, device_id) do update set secret_hash = excluded.secret_hash, revoked = false, name = excluded.name, joined_at = now();
  return jsonb_build_object('shop', s.id, 'secret', secret, 'epoch', s.epoch);
end $$;

-- ------------------------------------------------------------------ subscription codes
create or replace function drg_redeem(p_shop uuid, p_device text, p_secret text, p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s shops; c license_codes;
begin
  s := drg_auth(p_shop, p_device, p_secret, true);
  delete from redeem_attempts where at < now() - interval '1 day';
  if (select count(*) from redeem_attempts where shop_id = s.id and at > now() - interval '1 hour') >= 10 then
    return jsonb_build_object('error', 'TOO_MANY_ATTEMPTS');
  end if;
  insert into redeem_attempts (shop_id) values (s.id);                     -- kept: we return, we do not raise
  select * into c from license_codes where code_hash = drg_hash(drg_norm_license(p_code)) for update;
  if c.code_hash is null or c.redeemed_at is not null then return jsonb_build_object('error', 'BAD_LICENSE_CODE'); end if;
  update shops set paid_until = greatest(now(), coalesce(paid_until, now())) + make_interval(days => c.days) where id = s.id returning * into s;
  update license_codes set redeemed_by = s.id, redeemed_at = now() where code_hash = c.code_hash;
  update device_trials set paid_until = s.paid_until where device_id = s.main_device;
  return jsonb_build_object('paid_until', s.paid_until);
end $$;

-- ------------------------------------------------------------------ sync pull (PAID); push is in 002 (it needs the quotas)
create or replace function drg_pull(p_shop uuid, p_device text, p_secret text, p_epoch int, p_since bigint, p_limit int, p_all boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s shops; out jsonb; last_seq bigint;
begin
  s := drg_auth(p_shop, p_device, p_secret); perform drg_require_paid(s);
  if p_epoch is distinct from s.epoch and s.main_device <> p_device then raise exception 'EPOCH_CHANGED'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('t', t, 'k', k, 'd', d, 'u', u, 's', seq) order by seq), '[]'::jsonb), coalesce(max(seq), p_since)
    into out, last_seq
    from (select * from sync_rows where shop_id = s.id and seq > p_since and (p_all or dev <> p_device) order by seq limit greatest(1, least(coalesce(p_limit, 500), 1000))) x;
  return jsonb_build_object('rows', out, 'last', last_seq, 'epoch', s.epoch);
end $$;

grant execute on function drg_create_shop, drg_invite, drg_join, drg_redeem, drg_pull to anon, authenticated;
revoke execute on function drg_auth, drg_entitled, drg_require_paid, drg_hash, drg_norm, drg_norm_license from anon, authenticated, public;
