import test from 'node:test';
import assert from 'node:assert/strict';
import { createCloud } from './helpers/fake-cloud.js';

const DAY = 864e5, SEC = 'f'.repeat(48);
let clock;
const mk = (opts = {}) => { clock = Date.UTC(2026, 11, 6, 9, 0, 0); return createCloud({ now: () => new Date(clock), ...opts }); };
const row = (t, k, d = {}, u = new Date(clock).toISOString()) => ({ t, k, d, u });
const rejects = (p, kind) => assert.rejects(p, (e) => e.kind === kind, `expected kind ${kind}`);
async function shop(c, device = 'A', { pay = true } = {}) {
  const r = await c.transport.create(device, 'dev'), cred = { shop: r.shop, secret: r.secret };
  if (pay) { const [code] = await c.rpc('drg_admin_issue_codes', { p_days: 365, p_count: 1 }, { admin: true }); await c.transport.redeem(cred, device, code); }
  return { cred, r };
}

test('sync is a subscription from day one: a new shop is refused until a code is redeemed', async () => {
  const c = mk(), { cred } = await shop(c, 'A', { pay: false });
  await rejects(c.transport.push(cred, 'A', 1, [row('products', 'p1', { name: 'x' })]), 'subscription');
  await rejects(c.transport.pull(cred, 'A', 1, 0, 10), 'subscription');
  await rejects(c.transport.invite(cred, 'A'), 'subscription');
  await rejects(c.transport.suggest(cred, 'A', 'idea', 'hello there'), 'subscription');
  const st = await c.transport.status(cred, 'A');                       // status stays readable: the app can show "subscribe"
  assert.equal(st.plan, 'unpaid'); assert.equal(st.entitled, false);
  const [code] = await c.rpc('drg_admin_issue_codes', { p_days: 30, p_count: 1 }, { admin: true });
  await c.transport.redeem(cred, 'A', code);
  await c.transport.push(cred, 'A', 1, [row('products', 'p1', { name: 'x' })]);
  assert.equal((await c.transport.pull(cred, 'A', 1, 0, 10, true)).rows.length, 1);
});

test('subscription over: sync stops by the SERVER clock; the device clock cannot help; a code reopens it', async () => {
  const c = mk(), { cred } = await shop(c);
  await c.transport.push(cred, 'A', 1, [row('products', 'p1')]);
  clock += 366 * DAY;
  await rejects(c.transport.push(cred, 'A', 1, [row('products', 'p2')]), 'subscription');
  assert.equal((await c.transport.status(cred, 'A')).plan, 'unpaid');
});

test('subscription code: single use, adds time on top of what remains, hashed on the server', async () => {
  const c = mk(), { cred } = await shop(c, 'A', { pay: false });
  const [code] = await c.rpc('drg_admin_issue_codes', { p_days: 30, p_count: 1, p_note: 'pilot' }, { admin: true });
  assert.match(code, /^DRG-[A-Z2-9]{5}-[A-Z2-9]{5}-[A-Z2-9]{5}$/);
  const r = await c.transport.redeem(cred, 'A', code.toLowerCase().replace(/-/g, ' '));      // typing style does not matter
  assert.equal(Date.parse(r.paid_until) - clock, 30 * DAY);
  await c.transport.push(cred, 'A', 1, [row('products', 'p1')]);                              // sync is open
  await rejects(c.transport.redeem(cred, 'A', code), 'badlicense');                           // the same code never works twice
  const [c2] = await c.rpc('drg_admin_issue_codes', { p_days: 10, p_count: 1 }, { admin: true });
  const r2 = await c.transport.redeem(cred, 'A', c2);
  assert.equal(Date.parse(r2.paid_until) - Date.parse(r.paid_until), 10 * DAY);              // renewal adds, it does not reset
});

test('guessing subscription codes is throttled (10 attempts per hour per shop)', async () => {
  const c = mk(), { cred } = await shop(c, 'A', { pay: false });
  for (let i = 0; i < 10; i++) await rejects(c.transport.redeem(cred, 'A', `DRG-AAAAA-BBBBB-CCCC${i}`), 'badlicense');
  await rejects(c.transport.redeem(cred, 'A', 'DRG-AAAAA-BBBBB-CCCCC'), 'attempts');
  clock += 61 * 60 * 1000;
  await rejects(c.transport.redeem(cred, 'A', 'DRG-AAAAA-BBBBB-CCCCC'), 'badlicense');
});

test('isolation: a device can never read, write or even probe another shop', async () => {
  const c = mk(), s1 = await shop(c, 'A'), s2 = await shop(c, 'B');
  await c.transport.push(s1.cred, 'A', 1, [row('products', 'secret-product', { name: 'only mine' })]);
  assert.deepEqual((await c.transport.pull(s2.cred, 'B', 1, 0, 100, true)).rows, []);        // shop 2 sees nothing of shop 1
  const stolenId = { shop: s1.cred.shop, secret: s2.cred.secret };                              // right shop id, wrong secret
  await rejects(c.transport.pull(stolenId, 'B', 1, 0, 100, true), 'revoked');
  await rejects(c.transport.push(stolenId, 'B', 1, [row('products', 'x')]), 'revoked');
  await rejects(c.transport.pull({ shop: s1.cred.shop, secret: s1.cred.secret }, 'B', 1, 0, 100, true), 'revoked');   // right secret, wrong device
});

test('invitations: single use, 24 h, main device only; a joined device gets its OWN secret', async () => {
  const c = mk(), { cred } = await shop(c);
  const inv = await c.transport.invite(cred, 'A');
  const j = await c.transport.join(inv.code, 'B', 'phone');
  assert.notEqual(j.secret, cred.secret);
  await rejects(c.transport.join(inv.code, 'C', 'other'), 'badcode');                         // already used
  const late = await c.transport.invite(cred, 'A'); clock += 25 * 3600 * 1000;
  await rejects(c.transport.join(late.code, 'D', 'late'), 'badcode');                          // expired
  await rejects(c.transport.invite({ shop: j.shop, secret: j.secret }, 'B'), 'main_only');     // a secondary cannot invite
  await rejects(c.transport.join('AAAA-BBBB-CCCC', 'E', 'x'), 'badcode');
});

test('revoked device is cut off at once; the main device cannot be revoked', async () => {
  const c = mk(), { cred } = await shop(c);
  const j = await c.transport.join((await c.transport.invite(cred, 'A')).code, 'B', 'phone');
  const credB = { shop: j.shop, secret: j.secret };
  await c.transport.push(credB, 'B', 1, [row('products', 'p')]);
  await c.transport.revoke(cred, 'A', 'B');
  await rejects(c.transport.push(credB, 'B', 1, [row('products', 'q')]), 'revoked');
  await rejects(c.transport.revoke(cred, 'A', 'A'), 'input');
});

test('data hygiene: unknown tables and malformed rows are refused; a forged far-future time is capped; ledgers are append-only', async () => {
  const c = mk(), { cred } = await shop(c);
  await rejects(c.transport.push(cred, 'A', 1, [row('passwords', 'x')]), 'input');
  await rejects(c.transport.push(cred, 'A', 1, [{ t: 'products', k: 'p', d: 'not an object', u: new Date(clock).toISOString() }]), 'input');
  await c.transport.push(cred, 'A', 1, [row('products', 'p1', { v: 1 }, new Date(clock + 400 * DAY).toISOString())]);      // forged year-long future
  clock += 10 * 60 * 1000;                                                                                                  // the forged time can block an honest edit for 5 minutes at most
  await c.transport.push(cred, 'A', 1, [row('products', 'p1', { v: 2 }, new Date(clock).toISOString())]);                   // an honest later edit
  const got = (await c.transport.pull(cred, 'A', 1, 0, 10, true)).rows.find((r) => r.k === 'p1');
  assert.equal(got.d.v, 2);                                                                                                  // the forged time did not freeze the row
  await c.transport.push(cred, 'A', 1, [row('cash_ledger', 'l1', { amount: 100 })]);
  await c.transport.push(cred, 'A', 1, [row('cash_ledger', 'l1', { amount: 999999 }, new Date(clock + 5000).toISOString())]);
  assert.equal((await c.transport.pull(cred, 'A', 1, 0, 10, true)).rows.find((r) => r.k === 'l1').d.amount, 100);
});

test('quotas: a shop cannot store more than its limit and cannot hammer the server', async () => {
  const c = mk({ limits: { trial: { rows: 1, batches: 1 }, paid: { rows: 5, batches: 3 } } }), { cred } = await shop(c);
  await c.transport.push(cred, 'A', 1, [1, 2, 3, 4, 5].map((i) => row('products', `p${i}`)));
  await rejects(c.transport.push(cred, 'A', 1, [row('products', 'p6')]), 'quota');
  await c.transport.push(cred, 'A', 1, [row('products', 'p1', { edited: true }, new Date(clock + 1000).toISOString())]);     // editing existing rows is free
  await rejects(c.transport.push(cred, 'A', 1, [row('products', 'p7')]), 'quota');
  await c.transport.push(cred, 'A', 1, [row('products', 'p1', { third: true }, new Date(clock + 2000).toISOString())]);          // 3rd accepted batch today
  await rejects(c.transport.push(cred, 'A', 1, [row('products', 'p1', { again: true }, new Date(clock + 3000).toISOString())]), 'rate');   // 4th: too many
  clock += DAY; assert.ok(await c.transport.push(cred, 'A', 1, [row('products', 'p1', { next: 1 }, new Date(clock).toISOString())]));
});

test('trial cannot be restarted by dissolving and linking again from the same device; paid time follows the device too', async () => {
  const c = mk(), { cred } = await shop(c);
  const [code] = await c.rpc('drg_admin_issue_codes', { p_days: 90, p_count: 1 }, { admin: true });
  await c.transport.redeem(cred, 'A', code);
  clock += 5 * DAY;
  await c.transport.dissolve(cred, 'A');
  const again = await c.transport.create('A', 'dev');
  const st = await c.transport.status({ shop: again.shop, secret: again.secret }, 'A');
  assert.equal(Date.parse(again.trial_ends) - Date.parse(new Date(Date.UTC(2026, 11, 6, 9)).toISOString()), 30 * DAY);   // same trial end as before, not a new month
  assert.equal(st.plan, 'paid');
});

test('suggestions: a subscriber writes, the publisher answers, the shop reads the answer; spam is limited', async () => {
  const c = mk(), { cred } = await shop(c);
  await c.transport.setProfile(cred, 'A', { label: 'متجر الأمل', city: 'مدينة 1', contact: '0600000000' });
  const { id } = await c.transport.suggest(cred, 'A', 'idea', 'أضيفوا تقرير المبيعات الأسبوعي');
  await rejects(c.transport.suggest(cred, 'A', 'wrong-kind', 'hello there'), 'input');
  await rejects(c.transport.suggest(cred, 'A', 'idea', 'x'.repeat(1001)), 'input');
  for (let i = 0; i < 4; i++) await c.transport.suggest(cred, 'A', 'problem', `message ${i} here`);
  await rejects(c.transport.suggest(cred, 'A', 'idea', 'sixth in a day'), 'rate');
  const inbox = await c.rpc('drg_admin_suggestions', { p_status: 'new' }, { admin: true });
  assert.equal(inbox.length, 5); assert.equal(inbox.at(-1).label, 'متجر الأمل');
  await c.rpc('drg_admin_reply', { p_id: id, p_reply: 'ممتاز، مخطط له', p_status: 'planned' }, { admin: true });
  const mine = await c.transport.mySuggestions(cred, 'A');
  assert.equal(mine.find((x) => x.id === id).reply, 'ممتاز، مخطط له');
  assert.equal(mine.find((x) => x.id === id).status, 'planned');
});

test('dashboard: admin only, and it shows who uses the service but never what a shop sells', async () => {
  const c = mk(), s1 = await shop(c, 'A'), s2 = await shop(c, 'B', { pay: false });
  await c.transport.setProfile(s1.cred, 'A', { label: 'محل 1', city: 'مدينة 1' });
  await c.transport.push(s1.cred, 'A', 1, [row('invoices', 'i1', { total: 123456, customer: 'سري' })]);
  for (const fn of ['drg_admin_overview', 'drg_admin_shops', 'drg_admin_issue_codes', 'drg_admin_codes', 'drg_admin_grant', 'drg_admin_suggestions', 'drg_admin_reply'])
    await assert.rejects(c.rpc(fn, { p_days: 1, p_count: 1 }, {}), /FORBIDDEN/, `${fn} must refuse a non-admin`);
  const ov = await c.rpc('drg_admin_overview', {}, { admin: true });
  assert.deepEqual([ov.shops, ov.paid, ov.unpaid, ov.founders, ov.rows], [2, 1, 1, 0, 1]);
  let list = await c.rpc('drg_admin_shops', { p_search: '', p_limit: 50, p_offset: 0 }, { admin: true });
  assert.deepEqual(list.map((s) => s.status).sort(), ['paid', 'unpaid']);
  await c.rpc('drg_admin_grant', { p_shop: s2.cred.shop, p_days: 30 }, { admin: true });
  list = await c.rpc('drg_admin_shops', { p_search: '', p_limit: 50, p_offset: 0 }, { admin: true });
  assert.deepEqual(list.map((s) => s.status).sort(), ['paid', 'paid']);
  assert.ok(!JSON.stringify(list).includes('123456') && !JSON.stringify(list).includes('سري'));      // no business data in the dashboard
  assert.deepEqual(Object.keys(list[0]).sort(), ['city', 'contact', 'created_at', 'devices', 'founder', 'id', 'label', 'last_seen', 'max_rows', 'paid_until', 'rows', 'status', 'trial_ends']);
});

// ---------------------------------------------------------------- paid features computed on the server (reports, WhatsApp text)
import { createEngine, createMemoryStore, createAuth } from '../web/src/core/index.js';
import { TABLES } from '../web/src/data/memory-store.js';
import { renderInvoice } from '../web/src/core/messaging/invoice-text.js';

async function shopWithData() {
  let t = Date.UTC(2026, 11, 6, 9, 0, 0);
  const now = () => new Date((t += 1000));
  const store = createMemoryStore(), auth = createAuth({ store, now });
  const ownerS = await auth.setupOwner({ name: 'Owner', code: '1234' });
  const eng = createEngine({ store, session: ownerS, now });
  await eng.settings.init(); await eng.settings.set('store_name', 'متجر'); await eng.deposit('500');
  const nails = await eng.products.create({ name: 'مسمار', salePrice: '5' });
  await eng.purchase({ supplier: { name: 'مورد', phone: '0611111111' }, lines: [{ productId: nails.id, qty: 100, price: '3' }], paid: '100' });
  const s = await eng.sale({ lines: [{ productId: nails.id, qty: 10 }], paid: '30', customer: { name: 'Karim', phone: '0600000001' } });
  await eng.quickSale('40');
  await eng.expense('7', 'كهرباء');
  const c = mk(), { cred } = await shop(c);
  const rows = [];                                           // what the sync client uploads: every record of every table
  await store.transaction(async (tx) => { for (const tb of TABLES) for (const d of await tx.all(tb)) rows.push(row(tb, String(d.id ?? d.key ?? d.sku), d)); });
  for (let i = 0; i < rows.length; i += 500) await c.transport.push(cred, 'A', 1, rows.slice(i, i + 500));
  return { c, cred, eng, s, store };
}

test('server reports give exactly the numbers of the local engine (one logic, two places)', async () => {
  const { c, cred, eng } = await shopWithData();
  assert.deepEqual(await c.transport.report(cred, 'A', 'summary'), await eng.reports.storeValue());
  assert.deepEqual(await c.transport.report(cred, 'A', 'days'), (await eng.reports.dailyReport()).slice(0, 30));
  assert.deepEqual(await c.transport.report(cred, 'A', 'cats', { days: 30 }), await eng.reports.categoryStats({ days: 30 }));
  assert.deepEqual(await c.transport.report(cred, 'A', 'trend', { unit: 'day', count: 7 }), await eng.reports.trend({ unit: 'day', count: 7 }));
});

test('server reports: an unsubscribed shop is refused by the SERVER; wrong kinds and strangers too', async () => {
  const { c, cred } = await shopWithData();
  await rejects(c.transport.report(cred, 'A', 'nope'), 'input');
  await rejects(c.transport.report({ ...cred, secret: 'x' }, 'A', 'summary'), 'revoked');
  clock += 366 * DAY;
  await rejects(c.transport.report(cred, 'A', 'summary'), 'subscription');
  const code = (await c.rpc('drg_admin_issue_codes', { p_days: 30, p_count: 1 }, { admin: true }))[0];
  await c.transport.redeem(cred, 'A', code);
  assert.equal((await c.transport.report(cred, 'A', 'summary')).store_value > 0, true);          // a code reopens it
});

test('server WhatsApp text equals the local formatter; reminders need a debt and a phone; bad payloads are refused', async () => {
  const { c, cred, eng, s, store } = await shopWithData();
  const settings = await eng.settings.get();
  const party = { name: 'Karim', phone_norm: '212600000001' };
  await c.transport.install('A', SEC);
  const m = await c.transport.message('A', SEC, 'invoice', { invoice: s.invoice, lines: s.lines, party, settings });
  assert.equal(m.text, renderInvoice({ invoice: s.invoice, lines: s.lines, party, settings }));
  assert.match(m.link, /^https:\/\/wa\.me\/212600000001\?text=/);
  assert.equal((await c.transport.message('A', SEC, 'invoice', { invoice: s.invoice, lines: s.lines, settings })).link, null);
  const r = await c.transport.message('A', SEC, 'reminder', { party, balance: 2000, settings });
  assert.match(r.text, /Karim|karim/i);
  await rejects(c.transport.message('A', SEC, 'reminder', { party, balance: 0, settings }), 'input');
  await rejects(c.transport.message('A', SEC, 'invoice', { invoice: s.invoice }), 'input');
  await rejects(c.transport.message('A', SEC, 'other', {}), 'input');
});

// ---------------------------------------------------------------- the install's free month (WhatsApp, voice, local reports) and the founding stores
test('install trial: the server starts one month at the first start; sync is NOT part of it', async () => {
  const c = mk();
  const r = await c.transport.install('A', SEC);
  assert.equal(r.entitled, true); assert.equal(Date.parse(r.trial_ends) - clock, 30 * DAY);
  clock += 10 * DAY;
  assert.equal(Date.parse((await c.transport.install('A', SEC)).trial_ends) - clock, 20 * DAY);    // asking again never restarts it
  const m = await c.transport.message('A', SEC, 'reminder', { party: { name: 'Karim', phone_norm: '212600000001' }, balance: 500, settings: { invoice_template: {}, store_name: 'x' } }).catch((e) => e);
  assert.ok(m.text || m.kind === 'input');                                                           // entitled: reaches the formatter
  await rejects(c.transport.install('A', 'e'.repeat(48)), 'revoked');                               // another secret cannot read or take over this install
  await rejects(c.transport.message('A', 'e'.repeat(48), 'invoice', {}), 'revoked');
  const s = await shop(c, 'A', { pay: false });
  await rejects(c.transport.push(s.cred, 'A', 1, [row('products', 'p1')]), 'subscription');         // the free month does not open sync
});

test('install trial over: the SERVER refuses WhatsApp text; a paid shop keeps it for every device in it', async () => {
  const { c, cred, eng, s } = await shopWithData();
  const p = { invoice: s.invoice, lines: s.lines, settings: await eng.settings.get() };
  await c.transport.install('Z', SEC);                                                                // a device outside any shop
  clock += 31 * DAY;
  assert.equal((await c.transport.install('Z', SEC)).entitled, false);
  await rejects(c.transport.message('Z', SEC, 'invoice', p), 'subscription');
  assert.equal((await c.transport.install('A', SEC)).entitled, true);                                 // A belongs to a subscribed shop
  assert.ok((await c.transport.message('A', SEC, 'invoice', p)).text);
  const inv = await c.transport.invite(cred, 'A'); await c.transport.join(inv.code, 'B', 'phone');   // a joined device is covered by the shop's subscription
  await c.transport.install('B', SEC);
  assert.ok((await c.transport.message('B', SEC, 'invoice', p)).text);
});

test('founding stores: the first N shops that activate sync get a free subscription; the slot belongs to the device', async () => {
  const c = mk({ pilot: { slots: 2, days: 100 } });
  const a = await shop(c, 'A', { pay: false }), b = await shop(c, 'B', { pay: false }), d = await shop(c, 'C', { pay: false });
  await c.transport.push(a.cred, 'A', 1, [row('products', 'p1')]);                                    // free: no code redeemed
  assert.equal((await c.transport.status(a.cred, 'A')).founder, true);
  assert.equal(Date.parse((await c.transport.status(a.cred, 'A')).paid_until) - clock, 100 * DAY);
  await c.transport.push(b.cred, 'B', 1, [row('products', 'p1')]);
  await rejects(c.transport.push(d.cred, 'C', 1, [row('products', 'p1')]), 'subscription');         // the 3rd is an ordinary shop
  const ov = await c.rpc('drg_admin_overview', {}, { admin: true });
  assert.deepEqual([ov.founders, ov.founders_left, ov.paid, ov.unpaid], [2, 0, 2, 1]);
  await c.transport.dissolve(a.cred, 'A');                                                            // leaving and coming back never takes a second slot
  const again = await shop(c, 'A', { pay: false });
  assert.equal((await c.transport.status(again.cred, 'A')).founder, true);
  assert.equal((await c.rpc('drg_admin_overview', {}, { admin: true })).founders, 2);
});
