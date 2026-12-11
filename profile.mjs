// Measures what ONE shop really costs the server, using the real engine: rows and bytes at first link, and per operation.
// Usage: node tests/load/profile.mjs      (prints a JSON summary; tests/load/load.mjs and model.mjs read the same numbers)
import { createEngine, createMemoryStore, createAuth } from '../../web/src/core/index.js';
import { TABLES } from '../../web/src/data/memory-store.js';
import { isLocalOnly } from '../../web/src/data/local-keys.js';

const bytes = (o) => Buffer.byteLength(JSON.stringify(o));
function syncable(store) {                                           // exactly what queueAll() sends
  const out = [];
  for (const [table, rows] of Object.entries(store.export())) for (const row of rows) {
    if (isLocalOnly(table, row.key)) continue;
    out.push({ t: table, k: String(table === 'settings' ? row.key : table === 'sku_registry' ? row.sku : row.id), d: row });
  }
  return out;
}
const diff = (a, b) => { const seen = new Set(a.map((r) => r.t + '|' + r.k + '|' + (r.d.updated_at || ''))); return b.filter((r) => !seen.has(r.t + '|' + r.k + '|' + (r.d.updated_at || ''))); };

export async function profile() {
  let t = Date.UTC(2026, 11, 6, 9, 0, 0); const now = () => new Date((t += 1000));
  const store = createMemoryStore(), auth = createAuth({ store, now });
  const owner = await auth.setupOwner({ name: 'Owner', code: '1234' });
  const eng = createEngine({ store, session: owner, now });
  await eng.settings.init(); await eng.deposit('1000');
  const first = syncable(store);
  const byTable = {}; for (const r of first) { byTable[r.t] ??= { rows: 0, bytes: 0 }; byTable[r.t].rows++; byTable[r.t].bytes += bytes(r); }
  const prods = [];
  for (let i = 0; i < 30; i++) prods.push(await eng.products.create({ name: 'منتج ' + i, salePrice: '10' }));
  await eng.purchase({ supplier: { name: 'مورد', phone: '0611111111' }, lines: prods.map((p) => ({ productId: p.id, qty: 100, price: '5' })), paid: '1000' });
  const measure = async (fn) => { const before = syncable(store); await fn(); const d = diff(before, syncable(store)); const by = {}; for (const r of d) { by[r.t] ??= { rows: 0, bytes: 0 }; by[r.t].rows++; by[r.t].bytes += bytes(r); }
    return { rows: d.length, bytes: d.reduce((n, r) => n + bytes(r), 0), by_table: by }; };
  const ops = {};
  ops.sale_3_lines = await measure(() => eng.sale({ lines: prods.slice(0, 3).map((p) => ({ productId: p.id, qty: 2 })), paid: '60' }));
  ops.sale_credit_new_customer = await measure(() => eng.sale({ lines: [{ productId: prods[3].id, qty: 1 }], paid: '0', customer: { name: 'Karim', phone: '0600000001' } }));
  ops.quick_sale = await measure(() => eng.quickSale('40'));
  ops.expense = await measure(() => eng.expense('7', 'كهرباء'));
  ops.purchase_3_lines = await measure(() => eng.purchase({ supplier: { name: 'مورد', phone: '0611111111' }, lines: prods.slice(0, 3).map((p) => ({ productId: p.id, qty: 10, price: '5' })), paid: '150' }));
  const product_row_bytes = bytes((await store.transaction((tx) => tx.all('products')))[0]);
  return { product_row_bytes, first_link: { rows: first.length, bytes: first.reduce((n, r) => n + bytes(r), 0), by_table: byTable }, ops };
}
if (import.meta.url === `file://${process.argv[1]}`) console.log(JSON.stringify(await profile(), null, 1));
