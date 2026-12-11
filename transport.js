// Everything the app can ask the server, as ONE interface. `call(fn, body)` is the only thing that touches the network:
// the real one posts to Supabase, the tests plug a fake server in. The credentials ({shop, secret}) and the device id
// travel with every request; the server decides what this device may do. Nothing on the device is trusted.
import { CloudError, toCloudError } from './errors.js';

export function makeTransport(call) {
  const id = (c, d) => ({ p_shop: c.shop, p_device: d, p_secret: c.secret });
  return {
    create: (device, name) => call('drg_create_shop', { p_device: device, p_name: name }),
    join: (code, device, name) => call('drg_join', { p_code: code, p_device: device, p_name: name }),
    invite: (c, d) => call('drg_invite', id(c, d)),
    setProfile: (c, d, p) => call('drg_set_profile', { ...id(c, d), p_label: p.label, p_city: p.city, p_contact: p.contact }),
    push: (c, d, epoch, rows) => call('drg_push', { ...id(c, d), p_epoch: epoch, p_rows: rows }),
    pull: (c, d, epoch, since, limit, all = false) => call('drg_pull', { ...id(c, d), p_epoch: epoch, p_since: since, p_limit: limit, p_all: all }),
    devices: (c, d) => call('drg_devices', id(c, d)),
    revoke: (c, d, target) => call('drg_revoke', { ...id(c, d), p_target: target }),
    newEpoch: (c, d) => call('drg_new_epoch', id(c, d)),
    dissolve: (c, d) => call('drg_dissolve', id(c, d)),
    status: (c, d) => call('drg_status', id(c, d)),
    redeem: async (c, d, code) => { const r = await call('drg_redeem', { ...id(c, d), p_code: code }); if (r?.error) throw toCloudError(r.error); return r; },   // the server RETURNS these errors so failed attempts are counted
    suggest: (c, d, kind, body) => call('drg_suggest', { ...id(c, d), p_kind: kind, p_body: body }),
    mySuggestions: (c, d) => call('drg_my_suggestions', id(c, d)),
    report: (c, d, kind, params) => call('drg_report', { ...id(c, d), p_kind: kind, p_params: params || {} }),          // paid: computed on the server from the shop's synced rows
    install: (device, secret) => call('drg_install', { p_device: device, p_secret: secret }),                         // starts / reads this install's free month
    message: (device, secret, kind, payload) => call('drg_message', { p_device: device, p_secret: secret, p_kind: kind, p_payload: payload }),   // WhatsApp text, formatted on the server for an entitled install
  };
}

// the two computed features are Edge Functions (server/functions); everything else is an RPC
const FUNCTIONS = { drg_report: 'report', drg_message: 'message' };

export function supabaseTransport({ url, key, fetchFn = (...a) => fetch(...a) }) {
  async function call(fn, body) {
    let r;
    try {
      r = await fetchFn(FUNCTIONS[fn] ? `${url}/functions/v1/${FUNCTIONS[fn]}` : `${url}/rest/v1/rpc/${fn}`, { method: 'POST',
        headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    } catch (e) { throw new CloudError('network', 'NETWORK', e.message || 'network'); }
    if (!r.ok) throw toCloudError(await r.text().catch(() => ''), r.status);
    return r.json();
  }
  return makeTransport(call);
}
