// Edge Function "report": the shop's reports, computed here from its synced rows. Body = the same fields as the RPC (p_shop, p_device, p_secret, p_kind, p_params).
// Deploy: node server/build-functions.mjs && supabase functions deploy report message
import { createClient } from 'npm:@supabase/supabase-js@2';
import { runReport, REPORT_TABLES, REPORT_KINDS } from '../_shared/server/shared/logic.js';
import { CORS, json, fail } from '../_cors.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  let b: any; try { b = await req.json(); } catch { return fail('BAD_INPUT', 400); }
  if (!REPORT_KINDS.includes(b.p_kind)) return fail('BAD_INPUT', 400);
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const gate = await sb.rpc('drg_check_feature', { p_shop: b.p_shop, p_device: b.p_device, p_secret: b.p_secret, p_feature: 'report', p_max_per_hour: 60 });
  if (gate.error) return fail(gate.error.message, 403);                                   // UNAUTHORIZED / SUBSCRIPTION_REQUIRED / RATE_LIMITED
  const rows: { t: string; k: string; d: unknown }[] = [];
  for (let from = 0; ; from += 1000) {                                                    // page through the shop's rows (PostgREST caps a page at 1000)
    const r = await sb.from('sync_rows').select('t,k,d').eq('shop_id', b.p_shop).in('t', REPORT_TABLES).order('t').order('k').range(from, from + 999);
    if (r.error) return fail('SERVER ' + r.error.message, 500);
    rows.push(...r.data);
    if (r.data.length < 1000) break;
  }
  try { return json(await runReport(rows, b.p_kind, b.p_params || {})); } catch { return fail('BAD_INPUT', 400); }
});
