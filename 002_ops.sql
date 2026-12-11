-- Drogres server, part 2: quotas, device management, suggestions, the publisher's dashboard.  STATUS: draft, not yet run on a real database.
-- The dashboard shows WHO uses the service (label, city, contact the owner chose to give, plan, devices, volume, last seen), never what a shop sells.

-- ------------------------------------------------------------------ limits (edit the numbers any time: they are data, not code)
create table limits (plan text primary key, max_rows int not null, max_batches_per_day int not null);
insert into limits values ('trial', 30000, 3000), ('paid', 400000, 20000);   -- first guesses for the 10-shop pilot: measure, then tune
alter table limits enable row level security;

alter table shops add column label text, add column city text, add column contact text;
alter table shop_counters add column row_count bigint not null default 0, add column batches_day date, add column batches int not null default 0;

-- ------------------------------------------------------------------ the publisher (admin) and the suggestion box
create table admins (user_id uuid primary key);       -- Supabase Auth user ids allowed to open the dashboard (insert yours once, by SQL)
create table suggestions (
  id bigserial primary key,
  shop_id uuid not null references shops(id) on delete cascade,
  kind text not null check (kind in ('idea', 'problem', 'question')),
  body text not null check (length(body) between 3 and 1000),
  status text not null default 'new' check (status in ('new', 'read', 'planned', 'done', 'declined')),
  reply text check (length(reply) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on suggestions (status, created_at desc);
create index on suggestions (shop_id, created_at desc);
alter table admins enable row level security;
alter table suggestions enable row level security;
revoke all on admins, suggestions, limits, device_trials from anon, authenticated;

-- admin = a listed Supabase user who signed in WITH the second factor (aal2). Nobody else gets past drg_admin_guard().
create or replace function drg_is_admin() returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from admins where user_id = auth.uid()) and coalesce(auth.jwt() ->> 'aal', '') = 'aal2' $$;
create or replace function drg_admin_guard() returns void language plpgsql stable security definer set search_path = public as
$$ begin if not drg_is_admin() then raise exception 'FORBIDDEN'; end if; end $$;
create or replace function drg_plan(s shops) returns text language sql stable as
$$ select case when s.paid_until is not null and now() < s.paid_until then 'paid' else 'trial' end $$;
create or replace function drg_status_text(s shops) returns text language sql stable as
$$ select case when s.paid_until is not null and now() < s.paid_until then 'paid' when now() < s.trial_ends then 'trial' else 'expired' end $$;

-- ------------------------------------------------------------------ owner / device functions
create or replace function drg_status(p_shop uuid, p_device text, p_secret text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s shops; c shop_counters;
begin
  s := drg_auth(p_shop, p_device, p_secret);
  select * into c from shop_counters where shop_id = s.id;
  return jsonb_build_object('plan', drg_status_text(s), 'entitled', drg_entitled(s), 'trial_ends', s.trial_ends, 'paid_until', s.paid_until,
    'epoch', s.epoch, 'now', now(), 'rows', c.row_count, 'max_rows', (select max_rows from limits where plan = drg_plan(s)));
end $$;

create or replace function drg_set_profile(p_shop uuid, p_device text, p_secret text, p_label text, p_city text, p_contact text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s shops;
begin
  s := drg_auth(p_shop, p_device, p_secret, true);
  update shops set label = left(p_label, 80), city = left(p_city, 60), contact = left(p_contact, 60) where id = s.id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function drg_devices(p_shop uuid, p_device text, p_secret text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s shops;
begin
  s := drg_auth(p_shop, p_device, p_secret, true);
  return coalesce((select jsonb_agg(jsonb_build_object('id', device_id, 'name', name, 'revoked', revoked, 'is_main', device_id = s.main_device, 'last_seen', last_seen) order by joined_at)
                   from devices where shop_id = s.id), '[]'::jsonb);
end $$;

create or replace function drg_revoke(p_shop uuid, p_device text, p_secret text, p_target text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s shops;
begin
  s := drg_auth(p_shop, p_device, p_secret, true);
  if p_target = s.main_device or not exists (select 1 from devices where shop_id = s.id and device_id = p_target) then raise exception 'BAD_INPUT'; end if;
  update devices set revoked = true where shop_id = s.id and device_id = p_target;
  return jsonb_build_object('ok', true);
end $$;

create or replace function drg_new_epoch(p_shop uuid, p_device text, p_secret text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s shops;
begin
  s := drg_auth(p_shop, p_device, p_secret, true);
  delete from sync_rows where shop_id = s.id;
  update shop_counters set row_count = 0 where shop_id = s.id;
  update shops set epoch = epoch + 1 where id = s.id returning * into s;
  return jsonb_build_object('epoch', s.epoch);
end $$;

create or replace function drg_dissolve(p_shop uuid, p_device text, p_secret text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s shops;
begin
  s := drg_auth(p_shop, p_device, p_secret, true);
  delete from sync_rows where shop_id = s.id;                 -- partitioned table without FK: deleted explicitly
  delete from redeem_attempts where shop_id = s.id;
  delete from shops where id = s.id;                          -- devices, invitations, counters, suggestions go with it; device_trials stays
  return jsonb_build_object('ok', true);
end $$;

-- ------------------------------------------------------------------ push with quotas (PAID). Set-based; a batch is all-or-nothing.
create or replace function drg_push(p_shop uuid, p_device text, p_secret text, p_epoch int, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s shops; c shop_counters; lim limits; n int; fresh int; first_seq bigint; today date := (now() at time zone 'utc')::date;
        append_only text[] := array['invoice_lines','stock_movements','cash_ledger','debt_ledger','invoice_settlements','price_history','audit_log','sku_registry'];
        allowed text[] := array['app_users','settings','products','sku_registry','price_history','customers','suppliers','craftsmen','held_sales','invoices','invoice_lines','stock_movements','cash_ledger','debt_ledger','invoice_settlements','cash_sessions','audit_log'];
begin
  s := drg_auth(p_shop, p_device, p_secret); perform drg_require_paid(s);
  if p_epoch is distinct from s.epoch and s.main_device <> p_device then raise exception 'EPOCH_CHANGED'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then raise exception 'BAD_INPUT'; end if;
  n := jsonb_array_length(p_rows);
  if n = 0 then return jsonb_build_object('ok', true, 'epoch', s.epoch); end if;
  if n > 1000 or pg_column_size(p_rows) > 4000000 then raise exception 'BAD_INPUT'; end if;
  if exists (select 1 from jsonb_array_elements(p_rows) r
             where not ((r->>'t') = any (allowed)) or (r->>'k') is null or length(r->>'k') > 200 or (r->>'u') is null or jsonb_typeof(r->'d') <> 'object') then
    raise exception 'BAD_INPUT';
  end if;

  select * into c from shop_counters where shop_id = s.id for update;          -- one counter per shop: shops never wait for each other
  select * into lim from limits where plan = drg_plan(s);
  if c.batches_day is distinct from today then c.batches_day := today; c.batches := 0; end if;
  if c.batches + 1 > lim.max_batches_per_day then raise exception 'RATE_LIMITED'; end if;
  select count(*) into fresh from (select distinct x->>'t' t, x->>'k' k from jsonb_array_elements(p_rows) x) r
   where not exists (select 1 from sync_rows w where w.shop_id = s.id and w.t = r.t and w.k = r.k);
  if c.row_count + fresh > lim.max_rows then raise exception 'QUOTA_EXCEEDED'; end if;

  first_seq := c.seq;
  update shop_counters set seq = seq + n, row_count = row_count + fresh, batches_day = c.batches_day, batches = c.batches + 1 where shop_id = s.id;
  insert into sync_rows (shop_id, t, k, d, u, dev, seq)
    select s.id, r.t, r.k, r.d, least(r.u, now() + interval '5 minutes'), p_device, first_seq + r.rn        -- a forged future time is capped at 5 minutes
    from (select t, k, d, u, row_number() over (order by t, k) rn
          from (select distinct on (x->>'t', x->>'k') x->>'t' t, x->>'k' k, x->'d' d, (x->>'u')::timestamptz u
                from jsonb_array_elements(p_rows) x order by x->>'t', x->>'k', (x->>'u')::timestamptz desc) q) r
  on conflict (shop_id, t, k) do update
    set d = excluded.d, u = excluded.u, dev = excluded.dev, seq = excluded.seq
    where not (sync_rows.t = any (append_only)) and sync_rows.u <= excluded.u;
  return jsonb_build_object('ok', true, 'epoch', s.epoch);
end $$;

-- ------------------------------------------------------------------ suggestions (shop side)
create or replace function drg_suggest(p_shop uuid, p_device text, p_secret text, p_kind text, p_body text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s shops; v text := btrim(coalesce(p_body, '')); new_id bigint;
begin
  s := drg_auth(p_shop, p_device, p_secret); perform drg_require_paid(s);
  if p_kind not in ('idea', 'problem', 'question') or length(v) < 3 or length(v) > 1000 then raise exception 'BAD_INPUT'; end if;
  if (select count(*) from suggestions where shop_id = s.id and created_at > now() - interval '1 day') >= 5 then raise exception 'RATE_LIMITED'; end if;
  insert into suggestions (shop_id, kind, body) values (s.id, p_kind, v) returning id into new_id;
  return jsonb_build_object('id', new_id);
end $$;

create or replace function drg_my_suggestions(p_shop uuid, p_device text, p_secret text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s shops;
begin
  s := drg_auth(p_shop, p_device, p_secret);
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'body', body, 'status', status, 'reply', reply, 'created_at', created_at) order by id desc)
                   from suggestions where shop_id = s.id), '[]'::jsonb);
end $$;

-- ------------------------------------------------------------------ dashboard (every function starts with drg_admin_guard())
create or replace function drg_admin_overview() returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform drg_admin_guard();
  return jsonb_build_object(
    'shops', (select count(*) from shops),
    'trial', (select count(*) from shops s where drg_status_text(s) = 'trial'),
    'paid', (select count(*) from shops s where drg_status_text(s) = 'paid'),
    'expired', (select count(*) from shops s where drg_status_text(s) = 'expired'),
    'devices', (select count(*) from devices where not revoked),
    'rows', (select coalesce(sum(row_count), 0) from shop_counters),
    'suggestions_new', (select count(*) from suggestions where status = 'new'),
    'codes_unused', (select count(*) from license_codes where redeemed_at is null),
    'codes_redeemed', (select count(*) from license_codes where redeemed_at is not null));
end $$;

create or replace function drg_admin_shops(p_search text default '', p_limit int default 50, p_offset int default 0)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform drg_admin_guard();
  return coalesce((select jsonb_agg(x) from (
    select jsonb_build_object('id', s.id, 'label', s.label, 'city', s.city, 'contact', s.contact, 'created_at', s.created_at,
      'status', drg_status_text(s), 'trial_ends', s.trial_ends, 'paid_until', s.paid_until,
      'devices', (select count(*) from devices d where d.shop_id = s.id and not d.revoked),
      'rows', c.row_count, 'max_rows', (select max_rows from limits where plan = drg_plan(s)),
      'last_seen', (select max(last_seen) from devices d where d.shop_id = s.id)) x
    from shops s join shop_counters c on c.shop_id = s.id
    where coalesce(p_search, '') = '' or (coalesce(s.label, '') || ' ' || coalesce(s.city, '') || ' ' || coalesce(s.contact, '') || ' ' || s.id::text) ilike '%' || p_search || '%'
    order by s.created_at desc limit least(coalesce(p_limit, 50), 200) offset coalesce(p_offset, 0)) t), '[]'::jsonb);
end $$;

create or replace function drg_admin_issue_codes(p_days int, p_count int, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare alpha text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; i int; j int; b bytea; raw text; out jsonb := '[]'::jsonb;
begin
  perform drg_admin_guard();
  if p_days not between 1 and 3660 or p_count not between 1 and 200 then raise exception 'BAD_INPUT'; end if;
  for i in 1..p_count loop
    b := gen_random_bytes(15); raw := '';
    for j in 0..14 loop raw := raw || substr(alpha, 1 + (get_byte(b, j) % 32), 1); end loop;
    insert into license_codes (code_hash, days, note) values (drg_hash('DRG' || raw), p_days, left(p_note, 80));
    out := out || to_jsonb('DRG-' || substr(raw, 1, 5) || '-' || substr(raw, 6, 5) || '-' || substr(raw, 11, 5));   -- shown ONCE: only the hash is stored
  end loop;
  return out;
end $$;

create or replace function drg_admin_codes(p_limit int default 100)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform drg_admin_guard();
  return coalesce((select jsonb_agg(jsonb_build_object('prefix', left(code_hash, 6), 'days', days, 'note', note, 'created_at', created_at, 'redeemed_at', redeemed_at, 'redeemed_by', redeemed_by) order by created_at desc)
                   from (select * from license_codes order by created_at desc limit least(coalesce(p_limit, 100), 500)) q), '[]'::jsonb);
end $$;

create or replace function drg_admin_grant(p_shop uuid, p_days int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s shops;
begin
  perform drg_admin_guard();
  if p_days not between 1 and 3660 then raise exception 'BAD_INPUT'; end if;
  update shops set paid_until = greatest(now(), coalesce(paid_until, now())) + make_interval(days => p_days) where id = p_shop returning * into s;
  if s.id is null then raise exception 'BAD_INPUT'; end if;
  update device_trials set paid_until = s.paid_until where device_id = s.main_device;
  return jsonb_build_object('paid_until', s.paid_until);
end $$;

create or replace function drg_admin_suggestions(p_status text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform drg_admin_guard();
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'shop', x.shop_id, 'label', s.label, 'city', s.city, 'kind', x.kind, 'body', x.body,
                   'status', x.status, 'reply', x.reply, 'created_at', x.created_at) order by x.id desc)
                   from suggestions x join shops s on s.id = x.shop_id where p_status is null or x.status = p_status), '[]'::jsonb);
end $$;

create or replace function drg_admin_reply(p_id bigint, p_reply text, p_status text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform drg_admin_guard();
  if p_status not in ('new', 'read', 'planned', 'done', 'declined') then raise exception 'BAD_INPUT'; end if;
  update suggestions set status = p_status, reply = coalesce(left(p_reply, 1000), reply), updated_at = now() where id = p_id;
  if not found then raise exception 'BAD_INPUT'; end if;
  return jsonb_build_object('ok', true);
end $$;

-- ------------------------------------------------------------------ who may call what
grant execute on function drg_status, drg_set_profile, drg_devices, drg_revoke, drg_new_epoch, drg_dissolve, drg_push, drg_suggest, drg_my_suggestions to anon, authenticated;
grant execute on function drg_admin_overview, drg_admin_shops, drg_admin_issue_codes, drg_admin_codes, drg_admin_grant, drg_admin_suggestions, drg_admin_reply to authenticated;   -- and each one checks drg_admin_guard()
revoke execute on function drg_is_admin, drg_admin_guard, drg_plan, drg_status_text from anon, authenticated, public;
