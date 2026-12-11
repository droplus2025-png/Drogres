// A tiny HTTP server that speaks the parts of Supabase the app and the dashboard use (auth + RPC), backed by fake-cloud.js.
// Used for end-to-end checks and for looking at the dashboard with realistic data:  node tests/helpers/fake-supabase.js 8766
import http from 'node:http';
import { createCloud } from './fake-cloud.js';

const DAY = 864e5;
export function startFakeSupabase(port = 8766) {
  let clock = Date.now();
  const pilot = { slots: 1000, days: 365 };                              // generous while seeding; then PILOT_SLOTS (default 0) decides who is a founding store
  const cloud = createCloud({ now: () => new Date(clock), pilot });
  const t = cloud.transport;
  const seed = async () => {
    const people = [['متجر الأمل', 'مدينة 1', '0600000001', 0], ['بقالة النور', 'مدينة 1', '0600000002', 2], ['مكتبة السلام', 'مدينة 2', '0600000003', 10], ['متجر الفجر', 'مدينة 2', '0600000004', 20],
      ['محل الإتقان', 'مدينة 3', '0600000005', 40], ['سوبر ماركت الخير', 'مدينة 1', '0600000006', 45], ['أدوات البناء', 'مدينة 3', '0600000007', 5]];
    for (const [i, [label, city, contact, ageDays]] of people.entries()) {
      clock = Date.now() - ageDays * DAY;
      const r = await t.create(`device-${i}-aaaaaaaa`, 'main'), cred = { shop: r.shop, secret: r.secret };
      await t.setProfile(cred, `device-${i}-aaaaaaaa`, { label, city, contact });
      if (ageDays < 30) {
        const rows = Array.from({ length: 30 + i * 40 }, (_, k) => ({ t: 'products', k: `p${k}`, d: { n: k }, u: new Date(clock).toISOString() }));
        await t.push(cred, `device-${i}-aaaaaaaa`, 1, rows);
        if (i % 2 === 0) await t.join((await t.invite(cred, `device-${i}-aaaaaaaa`)).code, `phone-${i}-bbbbbbbb`, 'phone');
      }
      if (i === 0) { await t.suggest(cred, `device-${i}-aaaaaaaa`, 'idea', 'أضيفوا تقريراً أسبوعياً للمبيعات يُرسل تلقائياً'); await t.suggest(cred, `device-${i}-aaaaaaaa`, 'problem', 'الطابعة الحرارية تقطع آخر سطر من الفاتورة'); }
      if (i === 1) await t.suggest(cred, `device-${i}-aaaaaaaa`, 'question', 'هل يمكن استعمال البرنامج على أكثر من فرع؟');
      if (i === 5) { const [c] = await cloud.rpc('drg_admin_issue_codes', { p_days: 365, p_count: 1 }, { admin: true }); clock = Date.now(); await t.redeem(cred, `device-${i}-aaaaaaaa`, c); }
    }
    clock = Date.now();
    await cloud.rpc('drg_admin_issue_codes', { p_days: 30, p_count: 3, p_note: 'دفعة التجربة الأولى' }, { admin: true });
    pilot.slots = people.length + Number(process.env.PILOT_SLOTS || 0);   // the seeded shops already took their slots
  };
  const send = (res, code, body) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }); res.end(JSON.stringify(body)); };
  const server = http.createServer((req, res) => {
    if (req.method === 'OPTIONS') return send(res, 204, {});
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', async () => {
      const body = raw ? JSON.parse(raw) : {}, url = new URL(req.url, 'http://x');
      try {
        if (url.pathname === '/auth/v1/token') return body.password === 'pw' ? send(res, 200, { access_token: 'aal1', user: { factors: [{ id: 'f1', factor_type: 'totp', status: 'verified' }] } }) : send(res, 400, { msg: 'Invalid login credentials' });
        if (url.pathname === '/auth/v1/factors/f1/challenge') return send(res, 200, { id: 'c1' });
        if (url.pathname === '/auth/v1/factors/f1/verify') return body.code === '123456' ? send(res, 200, { access_token: 'aal2' }) : send(res, 400, { msg: 'Invalid TOTP code entered' });
        if (url.pathname === '/__clock') { clock += Number(url.searchParams.get('days') || 0) * DAY; return send(res, 200, { now: new Date(clock).toISOString() }); }    // test helper: move the SERVER clock
        const fn = url.pathname.match(/^\/functions\/v1\/(report|message)$/);               // the Edge Functions: same contract as the RPC of the same name
        const m = fn ? [null, `drg_${fn[1]}`] : url.pathname.match(/^\/rest\/v1\/rpc\/(\w+)$/);
        if (m) return send(res, 200, await cloud.rpc(m[1], body, { admin: req.headers.authorization === 'Bearer aal2' }));
        send(res, 404, { message: 'not found' });
      } catch (e) { send(res, 400, { message: e.message }); }
    });
  });
  return new Promise((ok) => seed().then(() => server.listen(port, () => ok({ server, cloud, port }))));
}
if (process.argv[1]?.endsWith('fake-supabase.js')) startFakeSupabase(Number(process.argv[2]) || 8766).then(({ port }) => console.log('fake supabase on', port));
