// Edge Function "message": formats the WhatsApp invoice / reminder text for an entitled INSTALL (its free month, or a subscription). The device sends its own data; only the formatting is the paid part.
// Body = the same fields as the RPC: p_device, p_secret (the install's), p_kind, p_payload.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { renderMessage } from '../_shared/server/shared/logic.js';
import { CORS, json, fail } from '../_cors.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  let b: any; try { b = await req.json(); } catch { return fail('BAD_INPUT', 400); }
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const gate = await sb.rpc('drg_check_install', { p_device: b.p_device, p_secret: b.p_secret, p_max_per_hour: 600 });
  if (gate.error) return fail(gate.error.message, 403);
  try { return json(renderMessage(b.p_kind, b.p_payload)); } catch { return fail('BAD_INPUT', 400); }
});
