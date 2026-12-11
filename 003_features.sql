-- Drogres server, part 3: the paid features that are COMPUTED on the server (reports, WhatsApp text).  STATUS: draft, not yet run on a real database.
-- The computing itself is done by the Edge Functions in server/functions (report, message), which run server/shared/logic.js.
-- This file only gives them the one thing they need: a single gate that authenticates the device, checks the subscription and rate-limits.
-- Voice has no server computation (speech recognition runs in the browser): the app asks drg_install (entitled) before it listens.

create table feature_calls (who text not null, feature text not null, at timestamptz not null default now());      -- who = shop id (report) or install id (message)
create index on feature_calls (who, feature, at);
alter table feature_calls enable row level security;
revoke all on feature_calls from anon, authenticated;

-- REPORTS (subscribed shops only: the figures come from the shop's synced rows). Called ONLY by the report Edge Function (service role).
-- Raises UNAUTHORIZED / SUBSCRIPTION_REQUIRED / RATE_LIMITED. (WhatsApp text uses drg_check_install in 004: it works from the install's free month too.)
create or replace function drg_check_feature(p_shop uuid, p_device text, p_secret text, p_feature text, p_max_per_hour int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s shops;
begin
  if p_feature <> 'report' then raise exception 'BAD_INPUT'; end if;
  s := drg_auth(p_shop, p_device, p_secret);
  perform drg_require_paid(s);
  delete from feature_calls where at < now() - interval '1 day';
  if (select count(*) from feature_calls where who = s.id::text and feature = p_feature and at > now() - interval '1 hour') >= greatest(1, p_max_per_hour) then
    raise exception 'RATE_LIMITED';
  end if;
  insert into feature_calls (who, feature) values (s.id::text, p_feature);
  return jsonb_build_object('ok', true, 'shop', s.id);
end $$;

revoke execute on function drg_check_feature from anon, authenticated, public;
grant execute on function drg_check_feature to service_role;
grant select on sync_rows to service_role;                 -- the report function reads the shop's synced rows (tables listed in logic.js: REPORT_TABLES)
