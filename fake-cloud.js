// An in-memory server that behaves like server/migrations (001 + 002): the EXECUTABLE SPECIFICATION of the cloud contract.
// The app tests run against it. It does not prove the SQL is right: the SQL is tested against a real database (see docs).
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { toCloudError } from '../../web/src/cloud/errors.js';
import { makeTransport } from '../../web/src/cloud/transport.js';
import { runReport, renderMessage } from '../../server/shared/logic.js';

const sha = (s) => createHash('sha256').update(String(s ?? '')).digest('hex');
const norm = (s) => String(s ?? '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
// subscription codes are hashed in their full form DRG + 15 characters; the user may type them with or without the DRG prefix, dashes, spaces, any case
const normLicense = (s) => { const n = norm(s); return n.length === 15 ? `DRG${n}` : n; };
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const rnd = (n) => [...randomBytes(n)].map((b) => ALPHA[b % 32]).join('');
const APPEND = new Set(['invoice_lines', 'stock_movements', 'cash_ledger', 'debt_ledger', 'invoice_settlements', 'price_history', 'audit_log', 'sku_registry']);
const ALLOWED = new Set(['app_users', 'settings', 'products', 'sku_registry', 'price_history', 'customers', 'suppliers', 'craftsmen', 'held_sales', 'invoices', 'invoice_lines', 'stock_movements', 'cash_ledger', 'debt_ledger', 'invoice_settlements', 'cash_sessions', 'audit_log']);
export const LIMITS = { trial: { rows: 30000, batches: 3000 }, paid: { rows: 400000, batches: 20000 } };
const DAY = 864e5, TRIAL_DAYS = 30;
const fail = (m) => { throw new Error(m); };
const iso = (ms) => (ms == null ? null : new Date(ms).toISOString());

// syncFree: TEST ONLY (tests/sync.test.js exercises the sync mechanics, not the subscription). The real rule: sync needs a paid subscription from day one.
// pilot: the first `slots` shops that activate sync get a free subscription of `days` (founding stores). Real defaults live in the config table (004).
export function createCloud({ now = () => new Date(), limits = LIMITS, syncFree = false, pilot = { slots: 0, days: 365 } } = {}) {
  const shops = new Map(), trials = new Map(), invites = new Map(), codes = new Map(), suggestions = [], attempts = new Map();
  let sugSeq = 0;
  const T = () => now().getTime();
  const paidNow = (s) => !!s.paid_until && T() < s.paid_until;
  const entitled = (s) => syncFree || paidNow(s);                       // SYNC: subscription only (the free month covers WhatsApp, voice and local reports, per install: see drg_install)
  const lim = (s) => limits[paidNow(s) ? 'paid' : 'trial'];
  const status = (s) => (paidNow(s) ? 'paid' : 'unpaid');

  function auth(p, needMain = false) {
    const s = shops.get(p.p_shop), d = s?.devices.get(p.p_device);
    if (!s || !d || d.revoked || d.secret !== sha(p.p_secret)) fail('UNAUTHORIZED');
    if (needMain && s.main !== p.p_device) fail('MAIN_ONLY');
    d.last_seen = T();
    return s;
  }
  const paid = (s) => { if (!entitled(s)) fail('SUBSCRIPTION_REQUIRED'); };
  const admin = (ctx) => { if (!ctx.admin) fail('FORBIDDEN'); };
  const touchTrial = (s) => { const t = trials.get(s.main); if (t) t.paid_until = s.paid_until; };

  // install trial (WhatsApp, voice, local reports): per device, anchored on the server clock, survives deleting the shop
  const installOf = (p) => { const t = trials.get(p.p_device); if (!t || !t.sec || t.sec !== sha(String(p.p_secret || ''))) fail('UNAUTHORIZED'); return t; };
  const featureOk = (p, t) => T() < t.trial_ends || (!!t.paid_until && T() < t.paid_until)
    || [...shops.values()].some((s) => { const d = s.devices.get(p.p_device); return d && !d.revoked && paidNow(s); });

  const fns = {
    drg_install(p) {
      const secret = String(p.p_secret || ''); if (secret.length < 32 || !p.p_device) fail('BAD_INPUT');
      let t = trials.get(p.p_device);
      if (!t) { t = { trial_ends: T() + TRIAL_DAYS * DAY, paid_until: null, sec: sha(secret) }; trials.set(p.p_device, t); }
      else if (!t.sec) t.sec = sha(secret);                              // a trial created before installs registered (older app)
      else if (t.sec !== sha(secret)) fail('UNAUTHORIZED');
      return { trial_ends: iso(t.trial_ends), paid_until: iso(t.paid_until), entitled: featureOk(p, t), now: iso(T()) };
    },
    drg_create_shop(p) {
      const tr = trials.get(p.p_device) || (trials.set(p.p_device, { trial_ends: T() + TRIAL_DAYS * DAY, paid_until: null }), trials.get(p.p_device));
      if (!tr.founder && !tr.paid_until && [...trials.values()].filter((x) => x.founder).length < pilot.slots) { tr.founder = true; tr.paid_until = T() + pilot.days * DAY; }     // founding store: the slot belongs to the DEVICE, so dissolving and re-linking never takes a second one
      const secret = rnd(32), s = { id: randomUUID(), main: p.p_device, epoch: 1, trial_ends: tr.trial_ends, paid_until: tr.paid_until, created: T(),
        label: null, city: null, contact: null, devices: new Map(), rows: new Map(), seq: 0, rowCount: 0, day: '', batches: 0, redeems: [] };
      s.devices.set(p.p_device, { secret: sha(secret), name: p.p_name, revoked: false, last_seen: T() });
      shops.set(s.id, s);
      return { shop: s.id, secret, epoch: 1, trial_ends: iso(s.trial_ends) };
    },
    drg_set_profile(p) {
      const s = auth(p, true);
      const cut = (v, n) => (v == null ? null : String(v).slice(0, n));
      s.label = cut(p.p_label, 80); s.city = cut(p.p_city, 60); s.contact = cut(p.p_contact, 60);
      return { ok: true };
    },
    drg_invite(p) {
      const s = auth(p, true); paid(s);
      const code = rnd(12);
      invites.set(sha(code), { shop: s.id, expires: T() + DAY, used: false });
      return { code: `${code.slice(0, 4)}-${code.slice(4, 8)}-${code.slice(8)}`, expires_at: iso(T() + DAY) };
    },
    drg_join(p) {
      const inv = invites.get(sha(norm(p.p_code)));
      if (!inv || inv.used || inv.expires < T() || !shops.has(inv.shop)) fail('BAD_LINK_CODE');
      const s = shops.get(inv.shop);
      if (s.main === p.p_device) fail('IS_MAIN');
      inv.used = true;
      const secret = rnd(32);
      s.devices.set(p.p_device, { secret: sha(secret), name: p.p_name, revoked: false, last_seen: T() });
      return { shop: s.id, secret, epoch: s.epoch };
    },
    drg_status(p) {
      const s = auth(p);
      return { plan: status(s), entitled: entitled(s), trial_ends: iso(s.trial_ends), paid_until: iso(s.paid_until), founder: !!trials.get(s.main)?.founder, epoch: s.epoch, now: iso(T()), rows: s.rowCount, max_rows: lim(s).rows };
    },
    drg_redeem(p) {
      const s = auth(p, true);
      s.redeems = s.redeems.filter((t) => t > T() - 36e5);
      if (s.redeems.length >= 10) return { error: 'TOO_MANY_ATTEMPTS' };
      s.redeems.push(T());
      const c = codes.get(sha(normLicense(p.p_code)));
      if (!c || c.redeemed_at) return { error: 'BAD_LICENSE_CODE' };
      s.paid_until = Math.max(T(), s.paid_until || 0) + c.days * DAY;
      c.redeemed_by = s.id; c.redeemed_at = T(); touchTrial(s);
      return { paid_until: iso(s.paid_until) };
    },
    drg_push(p) {
      const s = auth(p); paid(s);
      if (p.p_epoch !== s.epoch && s.main !== p.p_device) fail('EPOCH_CHANGED');
      const rows = p.p_rows || [];
      if (!rows.length) return { ok: true, epoch: s.epoch };
      if (rows.length > 1000) fail('BAD_INPUT');
      if (rows.some((r) => !ALLOWED.has(r.t) || r.k == null || typeof r.d !== 'object' || r.d === null || Array.isArray(r.d))) fail('BAD_INPUT');
      const day = now().toISOString().slice(0, 10);
      if (s.day !== day) { s.day = day; s.batches = 0; }
      if (s.batches + 1 > lim(s).batches) fail('RATE_LIMITED');
      const fresh = rows.filter((r) => !s.rows.has(`${r.t}|${r.k}`));
      if (s.rowCount + new Set(fresh.map((r) => `${r.t}|${r.k}`)).size > lim(s).rows) fail('QUOTA_EXCEEDED');
      s.batches += 1;
      for (const r of rows) {
        const k = `${r.t}|${r.k}`, cur = s.rows.get(k), u = Math.min(Date.parse(r.u), T() + 5 * 60 * 1000);   // a forged future time is capped
        if (!cur) { s.rows.set(k, { t: r.t, k: r.k, d: r.d, u, dev: p.p_device, seq: ++s.seq }); s.rowCount++; }
        else if (!APPEND.has(r.t) && cur.u <= u) s.rows.set(k, { t: r.t, k: r.k, d: r.d, u, dev: p.p_device, seq: ++s.seq });
      }
      return { ok: true, epoch: s.epoch };
    },
    drg_pull(p) {
      const s = auth(p); paid(s);
      if (p.p_epoch !== s.epoch && s.main !== p.p_device) fail('EPOCH_CHANGED');
      const out = [...s.rows.values()].filter((r) => r.seq > p.p_since && (p.p_all || r.dev !== p.p_device)).sort((a, b) => a.seq - b.seq).slice(0, Math.max(1, Math.min(p.p_limit || 500, 1000)));
      return { rows: out.map((r) => ({ t: r.t, k: r.k, d: r.d, u: iso(r.u), s: r.seq })), last: out.length ? out[out.length - 1].seq : p.p_since, epoch: s.epoch };
    },
    // paid features computed on the SERVER (the real ones are the Edge Functions in server/functions, which call the same logic.js)
    async drg_report(p) { const s = auth(p); paid(s); return runReport([...s.rows.values()], p.p_kind, p.p_params || {}, now); },
    drg_message(p) { const t = installOf(p); if (!featureOk(p, t)) fail('SUBSCRIPTION_REQUIRED'); try { return renderMessage(p.p_kind, p.p_payload); } catch { fail('BAD_INPUT'); } },
    drg_devices(p) { const s = auth(p, true); return [...s.devices].map(([id, d]) => ({ id, name: d.name, revoked: d.revoked, is_main: id === s.main, last_seen: iso(d.last_seen) })); },
    drg_revoke(p) { const s = auth(p, true); const d = s.devices.get(p.p_target); if (!d || p.p_target === s.main) fail('BAD_INPUT'); d.revoked = true; return { ok: true }; },
    drg_new_epoch(p) { const s = auth(p, true); s.rows.clear(); s.rowCount = 0; s.epoch++; return { epoch: s.epoch }; },
    drg_dissolve(p) { const s = auth(p, true); shops.delete(s.id); return { ok: true }; },
    drg_suggest(p) {
      const s = auth(p); paid(s);
      const body = String(p.p_body || '').trim();
      if (!['idea', 'problem', 'question'].includes(p.p_kind) || body.length < 3 || body.length > 1000) fail('BAD_INPUT');
      if (suggestions.filter((x) => x.shop === s.id && x.at > T() - DAY).length >= 5) fail('RATE_LIMITED');
      const x = { id: ++sugSeq, shop: s.id, kind: p.p_kind, body, status: 'new', reply: null, at: T() };
      suggestions.push(x);
      return { id: x.id };
    },
    drg_my_suggestions(p) { const s = auth(p); return suggestions.filter((x) => x.shop === s.id).map((x) => ({ id: x.id, kind: x.kind, body: x.body, status: x.status, reply: x.reply, created_at: iso(x.at) })).reverse(); },

    // ---- dashboard (admin only; never exposes what a shop sells, only who it is and how it uses the service)
    drg_admin_overview(_p, ctx) {
      admin(ctx);
      const all = [...shops.values()], st = (k) => all.filter((s) => status(s) === k).length;
      const founders = [...trials.values()].filter((x) => x.founder).length;
      return { shops: all.length, paid: st('paid'), unpaid: st('unpaid'), founders, founders_left: Math.max(0, pilot.slots - founders), devices: all.reduce((a, s) => a + s.devices.size, 0), rows: all.reduce((a, s) => a + s.rowCount, 0),
        suggestions_new: suggestions.filter((x) => x.status === 'new').length, codes_unused: [...codes.values()].filter((c) => !c.redeemed_at).length, codes_redeemed: [...codes.values()].filter((c) => c.redeemed_at).length };
    },
    drg_admin_shops(p, ctx) {
      admin(ctx);
      const q = String(p.p_search || '').toLowerCase();
      return [...shops.values()].filter((s) => !q || `${s.label} ${s.city} ${s.contact} ${s.id}`.toLowerCase().includes(q))
        .sort((a, b) => b.created - a.created).slice(p.p_offset || 0, (p.p_offset || 0) + Math.min(p.p_limit || 50, 200))
        .map((s) => ({ id: s.id, label: s.label, city: s.city, contact: s.contact, created_at: iso(s.created), status: status(s), founder: !!trials.get(s.main)?.founder, trial_ends: iso(s.trial_ends), paid_until: iso(s.paid_until),
          devices: [...s.devices.values()].filter((d) => !d.revoked).length, rows: s.rowCount, max_rows: lim(s).rows, last_seen: iso(Math.max(...[...s.devices.values()].map((d) => d.last_seen))) }));
    },
    drg_admin_issue_codes(p, ctx) {
      admin(ctx);
      if (!(p.p_days >= 1 && p.p_days <= 3660 && p.p_count >= 1 && p.p_count <= 200)) fail('BAD_INPUT');
      const out = [];
      for (let i = 0; i < p.p_count; i++) { const raw = rnd(15); codes.set(sha(`DRG${raw}`), { days: p.p_days, note: p.p_note || null, created: T() }); out.push(`DRG-${raw.slice(0, 5)}-${raw.slice(5, 10)}-${raw.slice(10)}`); }
      return out;
    },
    drg_admin_codes(p, ctx) { admin(ctx); return [...codes.entries()].slice(-(p.p_limit || 100)).reverse().map(([h, c]) => ({ prefix: h.slice(0, 6), days: c.days, note: c.note, created_at: iso(c.created), redeemed_at: iso(c.redeemed_at), redeemed_by: c.redeemed_by || null })); },
    drg_admin_grant(p, ctx) {
      admin(ctx); const s = shops.get(p.p_shop); if (!s || !(p.p_days >= 1 && p.p_days <= 3660)) fail('BAD_INPUT');
      s.paid_until = Math.max(T(), s.paid_until || 0) + p.p_days * DAY; touchTrial(s); return { paid_until: iso(s.paid_until) };
    },
    drg_admin_suggestions(p, ctx) {
      admin(ctx);
      return suggestions.filter((x) => !p.p_status || x.status === p.p_status).slice().reverse().map((x) => ({ id: x.id, shop: x.shop, label: shops.get(x.shop)?.label || null, city: shops.get(x.shop)?.city || null,
        kind: x.kind, body: x.body, status: x.status, reply: x.reply, created_at: iso(x.at) }));
    },
    drg_admin_reply(p, ctx) {
      admin(ctx); const x = suggestions.find((y) => y.id === p.p_id);
      if (!x || !['new', 'read', 'planned', 'done', 'declined'].includes(p.p_status)) fail('BAD_INPUT');
      x.status = p.p_status; if (p.p_reply != null) x.reply = String(p.p_reply).slice(0, 1000); return { ok: true };
    },
  };
  const rpc = async (fn, params = {}, ctx = {}) => { if (!fns[fn]) fail(`NO_SUCH_FUNCTION ${fn}`); return structuredClone(await fns[fn](structuredClone(params), ctx)); };
  const call = async (fn, body) => { try { return await rpc(fn, body); } catch (e) { throw toCloudError(e.message); } };
  return { rpc, shops, transport: makeTransport(call), inspect: { entitled, status, TRIAL_DAYS } };
}
