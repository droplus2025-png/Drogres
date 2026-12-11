-- Drogres server, part 4: the commercial model.  STATUS: draft, not yet run on a real database (run after 001, 002, 003).
--   * SYNC is a subscription from day one (shops.paid_until). Nothing but a paid shop can push or pull.
--   * WhatsApp invoices, voice entry and local reports are FREE for one month from the INSTALL, then need a subscription.
--     The month is per install (device_trials), counted on the SERVER clock from the first time the app reaches the server.
--   * The first N shops that activate sync (default 100) are "founding stores": a free subscription of pilot_days (default 365).
--     The slot belongs to the device, so dissolving and re-linking never takes a second one.

alter table device_trials add column secret_hash text;
alter table device_trials add column founder boolean not null default false;

create table app_config (key text primary key, value int not null);
insert into app_config values ('pilot_slots', 100), ('pilot_days', 365);
alter table app_config enable row level security;
revoke all on app_config from anon, authenticated;

-- sync: paid only
create or replace function drg_entitled(s shops) returns boolean language sql stable as
$$ select s.paid_until is not null and now() < s.paid_until $$;
create or replace function drg_status_text(s shops) returns text language sql stable as
$$ select case when s.paid_until is not null and now() < s.paid_until then 'paid' else 'unpaid' end $$;

-- shop creation: founding-store slot (the device row is locked so two simultaneous first shops cannot both take the last slot)
create or replace function drg_create_shop(p_device text, p_name text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s shops; tr device_trials; secret text := encode(gen_random_bytes(32), 'hex');
begin
  if coalesce(length(p_device), 0) < 8 or length(p_device) > 80 then raise exception 'BAD_INPUT'; end if;
  perform pg_advisory_xact_lock(hashtext('drg_pilot'));
  insert into device_trials (device_id, trial_ends) values (p_device, now() + interval '30 days') on conflict (device_id) do nothing;
  select * into tr from device_trials where device_id = p_device for update;
  if not tr.founder and tr.paid_until is null
     and (select count(*) from device_trials where founder) < (select value from app_config where key = 'pilot_slots') then
    update device_trials set founder = true, paid_until = now() + make_interval(days => (select value from app_config where key = 'pilot_days'))
      where device_id = p_device returning * into tr;
  end if;
  insert into shops (main_device, trial_ends, paid_until) values (p_device, tr.trial_ends, tr.paid_until) returning * into s;
  insert into devices (shop_id, device_id, secret_hash, name) values (s.id, p_device, drg_hash(secret), left(p_name, 60));
  insert into shop_counters (shop_id) values (s.id);
  return jsonb_build_object('shop', s.id, 'secret', secret, 'epoch', s.epoch, 'trial_ends', s.trial_ends);
end $$;

-- status: add the founder flag
create or replace function drg_status(p_shop uuid, p_device text, p_secret text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s shops; c shop_counters;
begin
  s := drg_auth(p_shop, p_device, p_secret);
  select * into c from shop_counters where shop_id = s.id;
  return jsonb_build_object('plan', drg_status_text(s), 'entitled', drg_entitled(s), 'trial_ends', s.trial_ends, 'paid_until', s.paid_until,
    'founder', coalesce((select founder from device_trials where device_id = s.main_device), false),
    'epoch', s.epoch, 'now', now(), 'rows', c.row_count, 'max_rows', (select max_rows from limits where plan = 'paid'));
end $$;

-- is this install allowed to use WhatsApp / voice? its own free month, its own subscription, or a subscribed shop it belongs to
create or replace function drg_install_entitled(p_device text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select now() < t.trial_ends or (t.paid_until is not null and now() < t.paid_until) from device_trials t where t.device_id = p_device), false)
      or exists (select 1 from devices d join shops s on s.id = d.shop_id where d.device_id = p_device and not d.revoked and drg_entitled(s))
$$;

-- register this install (idempotent) and tell whether the features are open. The secret is random, kept only by the app, stored hashed.
create or replace function drg_install(p_device text, p_secret text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t device_trials;
begin
  if coalesce(length(p_device), 0) < 8 or length(p_device) > 80 or coalesce(length(p_secret), 0) < 32 or length(p_secret) > 200 then raise exception 'BAD_INPUT'; end if;
  insert into device_trials (device_id, trial_ends, secret_hash) values (p_device, now() + interval '30 days', drg_hash(p_secret)) on conflict (device_id) do nothing;
  select * into t from device_trials where device_id = p_device;
  if t.secret_hash is null then update device_trials set secret_hash = drg_hash(p_secret) where device_id = p_device returning * into t;   -- row made by an older app version
  elsif t.secret_hash <> drg_hash(p_secret) then raise exception 'UNAUTHORIZED'; end if;
  return jsonb_build_object('trial_ends', t.trial_ends, 'paid_until', t.paid_until, 'entitled', drg_install_entitled(p_device), 'now', now());
end $$;

-- gate of the "message" Edge Function (service role only): install identity + entitlement + rate limit
create or replace function drg_check_install(p_device text, p_secret text, p_max_per_hour int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t device_trials;
begin
  select * into t from device_trials where device_id = p_device;
  if t.device_id is null or t.secret_hash is null or t.secret_hash <> drg_hash(coalesce(p_secret, '')) then raise exception 'UNAUTHORIZED'; end if;
  if not drg_install_entitled(p_device) then raise exception 'SUBSCRIPTION_REQUIRED'; end if;
  delete from feature_calls where at < now() - interval '1 day';
  if (select count(*) from feature_calls where who = p_device and feature = 'message' and at > now() - interval '1 hour') >= greatest(1, p_max_per_hour) then raise exception 'RATE_LIMITED'; end if;
  insert into feature_calls (who, feature) values (p_device, 'message');
  return jsonb_build_object('ok', true);
end $$;

-- publisher dashboard: new counters (no more "trial" shops) and the founder flag
create or replace function drg_admin_overview() returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform drg_admin_guard();
  return jsonb_build_object(
    'shops', (select count(*) from shops),
    'paid', (select count(*) from shops s where drg_status_text(s) = 'paid'),
    'unpaid', (select count(*) from shops s where drg_status_text(s) = 'unpaid'),
    'founders', (select count(*) from device_trials where founder),
    'founders_left', greatest(0, (select value from app_config where key = 'pilot_slots') - (select count(*) from device_trials where founder)),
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
      'status', drg_status_text(s), 'founder', coalesce((select founder from device_trials t where t.device_id = s.main_device), false),
      'trial_ends', s.trial_ends, 'paid_until', s.paid_until,
      'devices', (select count(*) from devices d where d.shop_id = s.id and not d.revoked),
      'rows', c.row_count, 'max_rows', (select max_rows from limits where plan = 'paid'),
      'last_seen', (select max(last_seen) from devices d where d.shop_id = s.id)) x
    from shops s join shop_counters c on c.shop_id = s.id
    where coalesce(p_search, '') = '' or (coalesce(s.label, '') || ' ' || coalesce(s.city, '') || ' ' || coalesce(s.contact, '') || ' ' || s.id::text) ilike '%' || p_search || '%'
    order by s.created_at desc limit least(coalesce(p_limit, 50), 200) offset coalesce(p_offset, 0)) t), '[]'::jsonb);
end $$;

-- who may call what
grant execute on function drg_install to anon, authenticated;
revoke execute on function drg_install_entitled, drg_check_install from anon, authenticated, public;
grant execute on function drg_check_install to service_role;
