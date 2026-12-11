// Load test: many shops at once, each with a REAL engine, REAL sync clients and REAL sales, against the server contract.
//   node tests/load/load.mjs                        in-process against the executable spec (tests/helpers/fake-cloud.js)
//   TARGET=https://xxx.supabase.co KEY=anon node tests/load/load.mjs     against a real project (set app_config pilot_slots >= SHOPS first)
// Env: SHOPS=100  SECONDARY=0.5 (share of shops with a 2nd device)  SALES=40 (sales per shop per day)  PRODUCTS=60  RUN_SEC=60 (real seconds)  SIM_HOURS=10
// Time is compressed: RUN_SEC real seconds = SIM_HOURS of shop opening hours (sync intervals shrink by the same factor).
// What it proves: every shop converges (all its devices hold the same data), shops never see each other's rows, nothing is lost.
// What it measures: requests / bytes per RPC, per simulated hour and per device. In-process latency says nothing about Postgres: use TARGET for that.
import { createEngine, createMemoryStore, createAuth } from '../../web/src/core/index.js';
import { isLocalOnly } from '../../web/src/data/local-keys.js';
import { createSync } from '../../web/src/sync/sync.js';
import { createCloud } from '../helpers/fake-cloud.js';
import { supabaseTransport } from '../../web/src/cloud/transport.js';

const env = (k, d) => (process.env[k] !== undefined ? Number(process.env[k]) : d);
const SHOPS = env('SHOPS', 100), SEC = env('SECONDARY', 0.5), SALES = env('SALES', 40), PRODUCTS = env('PRODUCTS', 60), RUN_SEC = env('RUN_SEC', 60), SIM_HOURS = env('SIM_HOURS', 10);
const SCALE = (SIM_HOURS * 3600) / RUN_SEC, T0 = Date.UTC(2026, 11, 14, 8, 0, 0), real0 = Date.now();
const simNow = () => T0 + (Date.now() - real0) * SCALE;
const rand = (n) => Math.floor(Math.random() * n), sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- transport + counters
const remote = !!process.env.TARGET;
const cloud = remote ? null : createCloud({ now: () => new Date(simNow()), pilot: { slots: SHOPS + 10, days: 365 } });
const base = remote ? supabaseTransport({ url: process.env.TARGET, key: process.env.KEY }) : cloud.transport;
const stats = {}, minutes = {};
const transport = new Proxy(base, { get(t, name) {
  const f = t[name]; if (typeof f !== 'function') return f;
  return async (...a) => {
    const s = (stats[name] ??= { n: 0, ms: 0, up: 0, down: 0, errors: 0, max: 0 }), t0 = performance.now();
    s.n++; s.up += JSON.stringify(a).length; (minutes[name] ??= {}); const m = Math.floor((simNow() - T0) / 60000); minutes[name][m] = (minutes[name][m] || 0) + 1;
    try { const r = await f(...a); s.down += JSON.stringify(r ?? null).length; return r; } catch (e) { s.errors++; throw e; }
    finally { const d = performance.now() - t0; s.ms += d; s.max = Math.max(s.max, d); }
  };
} });

// ---- a device = store + outbox + sync (same fake disk as tests/sync.test.js)
function memPersist() {
  const ob = new Map(), m = new Map(), pkOf = (t, r) => (t === 'settings' ? r.key : t === 'sku_registry' ? r.sku : r.id);
  return { persist: async (ch, { remote = false } = {}) => { for (const c of ch) { if (c.op === 'wipe') ob.clear(); else if (c.op === 'put' && !remote) { const pk = pkOf(c.table, c.row); ob.set(`${c.table}|${pk}`, { k: '', table: c.table, pk, u: c.row.updated_at || c.row.created_at || new Date(simNow()).toISOString() }); } } },
    meta: { async outbox(n = 200) { return [...ob.values()].slice(0, n); }, async outboxMap() { return new Map([...ob.values()].map((e) => [`${e.table}|${e.pk}`, e.u])); }, async outboxCount() { return ob.size; },
      async ack(es) { for (const e of es) if (ob.get(`${e.table}|${e.pk}`)?.u === e.u) ob.delete(`${e.table}|${e.pk}`); }, async drop(ks) { ks.forEach((k) => ob.delete(k)); },
      async markAll(items) { for (const i of items) ob.set(`${i.table}|${i.pk}`, { ...i, k: '' }); }, async clearAll() { ob.clear(); m.clear(); },
      async get(k, d = null) { return m.has(k) ? m.get(k) : d; }, async set(k, v) { m.set(k, v); } } };
}
function makeDevice(id) {
  const disk = memPersist(), now = () => new Date(simNow()), d = { id, now, cred: null };
  d.store = createMemoryStore(undefined, { persist: async (ch, o) => { await disk.persist(ch, o); if (!o?.remote && ch.some((c) => c.op === 'wipe' || c.op === 'clear')) d.sync?.noteBigChange(); } });
  d.auth = createAuth({ store: d.store, now });
  d.sync = createSync({ store: d.store, meta: disk.meta, transport, deviceId: id, now, intervalMs: Math.max(20, Math.round(30000 / SCALE)),
    credStore: { get: () => d.cred, set: (c) => { d.cred = c; }, clear: () => { d.cred = null; } } });
  return d;
}
const syncable = (store) => { const o = {}; for (const [t, rows] of Object.entries(store.export())) for (const r of rows) { if (isLocalOnly(t, r.key)) continue; o[`${t}|${t === 'settings' ? r.key : t === 'sku_registry' ? r.sku : r.id}`] = r; } return o; };

async function openShop(i) {
  const main = makeDevice(`M${String(i).padStart(5, '0')}-${Math.random().toString(36).slice(2, 10)}`);
  const s = await main.auth.setupOwner({ name: 'O' + i, code: '1234' });
  main.eng = createEngine({ store: main.store, session: s, deviceId: main.id, now: main.now });
  await main.eng.settings.init(); await main.eng.deposit('500');
  main.products = [];
  for (let p = 0; p < PRODUCTS; p++) main.products.push(await main.eng.products.create({ name: `منتج ${i}-${p}`, salePrice: String(5 + (p % 20)), purchasePrice: '3', qty: '500' }));
  await main.sync.linkMain();
  const devices = [main];
  if (Math.random() < SEC) {
    const b = makeDevice(`S${String(i).padStart(5, '0')}-${Math.random().toString(36).slice(2, 10)}`);
    await b.sync.linkSecondary((await main.sync.invite()).code);
    b.eng = createEngine({ store: b.store, session: await b.auth.login('1234'), deviceId: b.id, now: b.now });
    b.products = null;
    devices.push(b);
  }
  return { i, devices };
}

console.log(`load test: ${SHOPS} shops, ~${Math.round(SHOPS * (1 + SEC))} devices, ${SALES} sales/shop/day, ${PRODUCTS} products, ${SIM_HOURS} h in ${RUN_SEC} s (x${Math.round(SCALE)})${remote ? ', TARGET ' + process.env.TARGET : ', in-process spec'}`);
const tOpen = Date.now(); const shops = [];
for (let i = 0; i < SHOPS; i += 25) { shops.push(...await Promise.all(Array.from({ length: Math.min(25, SHOPS - i) }, (_, k) => openShop(i + k)))); }
console.log(`opened + linked in ${((Date.now() - tOpen) / 1000).toFixed(1)} s (first upload: ${stats.push?.n || 0} pushes, ${((stats.push?.up || 0) / 1e6).toFixed(1)} MB)`);
for (const k of Object.keys(stats)) stats[k] = { ...stats[k], n: 0, ms: 0, up: 0, down: 0, errors: 0, max: 0 }; for (const k of Object.keys(minutes)) delete minutes[k];    // measure the working day only
for (const sh of shops) for (const d of sh.devices) d.sync.start();          // the clients start polling only now: opening 1000 shops must not distort the measurement
const setup = { at: simNow() };
// the working day: Poisson sales per shop, from a random device of the shop
let sold = 0, failed = 0; const why = {}; const t1 = Date.now();
const jobs = shops.flatMap((sh) => Array.from({ length: SALES }, () => ({ sh, at: rand(RUN_SEC * 1000) })));
const sellers = jobs.map(async (j) => { await sleep(j.at); const d = j.sh.devices[rand(j.sh.devices.length)];
  if (!d.eng) return; try {
    const ps = j.sh.devices[0].products, lines = Array.from({ length: 1 + rand(3) }, () => { const k = rand(ps.length); return { productId: ps[k].id, qty: 1 + rand(3), price: 5 + (k % 20) }; });
    const total = lines.reduce((n, l) => n + l.qty * l.price, 0);                       // paid in full: no debt, no customer needed
    await d.eng.sale({ lines: lines.map(({ productId, qty }) => ({ productId, qty })), paid: String(total) }); sold++; } catch (e) { failed++; const k = e.code || e.message; why[k] = (why[k] || 0) + 1; } });
await Promise.all(sellers);
const day = { real: (Date.now() - t1) / 1000, sim_s: (simNow() - setup.at) / 1000 };
// settle: everyone syncs until the outboxes are empty and nothing new arrives
for (let r = 0; r < 4; r++) { await Promise.all(shops.flatMap((s) => s.devices.map((d) => d.sync.syncNow().catch(() => {})))); await sleep(200); }
for (const s of shops) for (const d of s.devices) d.sync.stop();

// ---- verdicts
let diverged = 0, missingUp = 0, foreign = 0, checked = 0;
for (const sh of shops) {
  const [m, ...others] = sh.devices, ref = syncable(m.store);
  for (const o of others) { const got = syncable(o.store); checked++; const a = Object.keys(ref), b = Object.keys(got); if (a.length !== b.length || a.some((k) => !got[k] || got[k].updated_at !== ref[k].updated_at)) diverged++; }
  if (cloud) {                                                                 // the server holds exactly this shop's rows, no one else's
    const srv = [...cloud.shops.values()].find((x) => x.main === m.id), rows = [...srv.rows.values()];
    if (rows.length !== Object.keys(ref).length) missingUp++;
    const mine = new Set(sh.devices.map((d) => d.id)); foreign += rows.filter((r) => r.d && r.d.shop_marker && r.d.shop_marker !== sh.i).length + (mine.size ? 0 : 1);
  }
}
const hours = day.sim_s / 3600, devs = shops.reduce((n, s) => n + s.devices.length, 0), total = Object.values(stats).reduce((n, s) => n + s.n, 0);
const peak = (name) => Math.max(0, ...Object.values(minutes[name] || {})) / 60;
console.log(`\nsales made ${sold} (failed ${failed} ${JSON.stringify(why)}) in ${day.real.toFixed(0)} s real = ${hours.toFixed(1)} simulated hours`);
console.log(`\nRPC          calls   per device·h   avg/s   peak/s(1 sim-min)   KB up/call  KB down/call  avg ms  max ms  errors`);
for (const [k, s] of Object.entries(stats).sort((a, b) => b[1].n - a[1].n)) if (s.n) console.log(`${k.padEnd(11)} ${String(s.n).padStart(7)}   ${(s.n / devs / hours).toFixed(1).padStart(8)}   ${(s.n / (hours * 3600)).toFixed(1).padStart(6)}   ${peak(k).toFixed(1).padStart(8)}   ${(s.up / s.n / 1024).toFixed(2).padStart(8)}   ${(s.down / s.n / 1024).toFixed(2).padStart(10)}   ${(s.ms / s.n).toFixed(1).padStart(6)}  ${s.max.toFixed(0).padStart(6)}  ${s.errors}`);
const sync = { devices: devs, requests_per_device_hour: +(total / devs / hours).toFixed(1), total_requests: total };
console.log(`\ndevices ${devs} | ${JSON.stringify(sync)}`);
console.log(`\nVERDICT  diverged secondaries: ${diverged}/${checked} | shops whose server rows differ from the main device: ${missingUp}/${SHOPS} | failed sales: ${failed}`);
const ok = diverged === 0 && missingUp === 0 && failed === 0 && !Object.values(stats).some((s) => s.errors > 0);
console.log(ok ? 'PASS: all shops converged, nothing lost, no errors' : 'FAIL');
process.exit(ok ? 0 : 1);
