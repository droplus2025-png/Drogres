import test from 'node:test';
import assert from 'node:assert/strict';
import { createEngine, createMemoryStore, createAuth, EngineError } from '../web/src/core/index.js';

const rejects = (p, code, check = () => true) => assert.rejects(p, (e) => e instanceof EngineError && e.code === code && check(e), `expected ${code}`);
async function world() {
  let t = Date.UTC(2026, 11, 6, 9, 0, 0);
  const clock = { tick: (ms) => { t += ms; } };
  const now = () => { t += 1; return new Date(t); };
  const store = createMemoryStore(), auth = createAuth({ store, now });
  const ownerS = await auth.setupOwner({ name: 'Owner', code: '1234' });
  const owner = createEngine({ store, session: ownerS, now });
  await owner.settings.init();
  const nails = await owner.products.create({ name: 'مسامير', purchasePrice: '5', salePrice: '8', qty: 100 });
  await auth.addEmployee(ownerS, { name: 'Emp', code: '5678' });
  const login = async () => { const s = await auth.login('5678'); return { s, eng: createEngine({ store, session: s, now }) }; };
  return { store, auth, ownerS, owner, nails, login, clock, now };
}
const belowCost = (w) => ({ lines: [{ productId: w.nails.id, qty: 1, price: '2' }], allowBelowCost: true });

test('approval state: only approvable permissions, and only once the owner has set an approval code', async () => {
  const w = await world();
  await rejects(w.auth.setUserPermission(w.ownerS, (await w.login()).s.userId, 'sell_below_cost', 'approval'), 'NO_APPROVAL_CODE');
  await w.auth.setApprovalCode(w.ownerS, '9999');
  const id = (await w.login()).s.userId;
  await w.auth.setUserPermission(w.ownerS, id, 'sell_below_cost', 'approval');
  await rejects(w.auth.setUserPermission(w.ownerS, id, 'view_stock', 'approval'), 'NOT_APPROVABLE');            // viewing stock is not an approval matter
  const row = (await w.auth.listPermissions(w.ownerS)).find((r) => r.key === 'sell_below_cost');
  assert.equal(row.allowed, 'approval'); assert.equal(row.approvable, true);
  const { s } = await w.login();
  assert.deepEqual(s.approvalKeys, ['sell_below_cost']);
  assert.equal(s.permissions.sell_below_cost, true);                                                           // the button stays visible: the engine asks for the code
});

test('approval code must differ from every access code, and only the owner sets it', async () => {
  const w = await world();
  await rejects(w.auth.setApprovalCode(w.ownerS, '5678'), 'CODE_TAKEN');
  await rejects(w.auth.setApprovalCode(w.ownerS, '12'), 'WEAK_CODE');
  const { s } = await w.login();
  await rejects(w.auth.setApprovalCode(s, '9999'), 'PERMISSION_DENIED');
  await rejects(w.auth.hasApprovalCode(s), 'PERMISSION_DENIED');
});

test('employee needs the manager code: without it the engine says "approvable", with it the operation passes ONCE', async () => {
  const w = await world();
  await w.auth.setApprovalCode(w.ownerS, '9999');
  const { s, eng } = await w.login();
  await w.auth.setUserPermission(w.ownerS, s.userId, 'sell_below_cost', 'approval');
  const s2 = await w.auth.login('5678'), emp = createEngine({ store: w.store, session: s2, now: w.now });         // a fresh session sees the new permission
  await rejects(emp.sale(belowCost(w)), 'PERMISSION_DENIED', (e) => e.details.approvable === true && e.details.permission === 'sell_below_cost');
  await rejects(w.auth.approve(s2, '0000', 'sell_below_cost'), 'BAD_APPROVAL_CODE');
  await rejects(emp.sale(belowCost(w)), 'PERMISSION_DENIED');                                                   // a wrong code opens nothing
  await w.auth.approve(s2, '9999', 'sell_below_cost');
  const ok = await emp.sale(belowCost(w));
  assert.ok(ok.invoice);
  await rejects(emp.sale(belowCost(w)), 'PERMISSION_DENIED', (e) => e.details.approvable);                     // single use: the next one asks again
  assert.ok(eng);
});

test('a grant is for ONE permission, expires after two minutes, and does not leak to another session', async () => {
  const w = await world();
  await w.auth.setApprovalCode(w.ownerS, '9999');
  const id = (await w.login()).s.userId;
  await w.auth.setUserPermission(w.ownerS, id, 'sell_below_cost', 'approval');
  await w.auth.setUserPermission(w.ownerS, id, 'edit_sale_price', 'approval');
  const s = await w.auth.login('5678'), emp = createEngine({ store: w.store, session: s, now: w.now });
  await w.auth.approve(s, '9999', 'edit_sale_price');
  await rejects(emp.sale(belowCost(w)), 'PERMISSION_DENIED', (e) => e.details.permission === 'sell_below_cost');   // approving a price edit does not approve a below-cost sale
  await w.auth.approve(s, '9999', 'sell_below_cost');
  w.clock.tick(121000);
  await rejects(emp.sale(belowCost(w)), 'PERMISSION_DENIED', (e) => e.details.approvable);                      // too late
  const other = await w.auth.login('5678'), emp2 = createEngine({ store: w.store, session: other, now: w.now });
  await w.auth.approve(s, '9999', 'sell_below_cost');
  await rejects(emp2.sale(belowCost(w)), 'PERMISSION_DENIED', (e) => e.details.approvable);                    // the grant lives in the session that asked for it
});

test('5 wrong approval codes lock approvals for a minute; the lock is not synced to other devices', async () => {
  const w = await world();
  await w.auth.setApprovalCode(w.ownerS, '9999');
  const id = (await w.login()).s.userId;
  await w.auth.setUserPermission(w.ownerS, id, 'sell_below_cost', 'approval');
  const s = await w.auth.login('5678');
  for (let i = 0; i < 5; i++) await rejects(w.auth.approve(s, `000${i}`, 'sell_below_cost'), 'BAD_APPROVAL_CODE');
  await rejects(w.auth.approve(s, '9999', 'sell_below_cost'), 'LOGIN_LOCKED');                                  // even the right code waits
  w.clock.tick(61000);
  await w.auth.approve(s, '9999', 'sell_below_cost');
  const { isLocalOnly } = await import('../web/src/data/local-keys.js');
  assert.equal(isLocalOnly('settings', 'approval_guard'), true);
});

test('owner never needs approval; the approval is sealed in the audit log with the operation; the code never appears', async () => {
  const w = await world();
  await w.auth.setApprovalCode(w.ownerS, '9999');
  const ownerSale = await w.owner.sale(belowCost(w));
  assert.ok(ownerSale.invoice);
  const id = (await w.login()).s.userId;
  await w.auth.setUserPermission(w.ownerS, id, 'sell_below_cost', 'approval');
  const s = await w.auth.login('5678'), emp = createEngine({ store: w.store, session: s, now: w.now });
  await w.auth.approve(s, '9999', 'sell_below_cost');
  await emp.sale(belowCost(w));
  const log = w.store.export().audit_log;
  assert.ok(log.some((r) => r.action === 'approval_granted' && r.new_data.permission === 'sell_below_cost' && r.user_id === s.userId));
  assert.equal(log.filter((r) => r.new_data?.approved_permissions?.includes('sell_below_cost')).length, 1);        // attached to the sale that used it, and only to it
  assert.ok(!JSON.stringify(log).includes('9999'));
  assert.deepEqual(await w.owner.reports.integrityCheck(), []);
});

test('a failed operation burns the grant but never labels a later, unrelated operation as approved', async () => {
  const w = await world();
  await w.auth.setApprovalCode(w.ownerS, '9999');
  const id = (await w.login()).s.userId;
  await w.auth.setUserPermission(w.ownerS, id, 'sell_below_cost', 'approval');
  const s = await w.auth.login('5678'), emp = createEngine({ store: w.store, session: s, now: w.now });
  await w.auth.approve(s, '9999', 'sell_below_cost');
  await rejects(emp.sale({ lines: [{ productId: w.nails.id, qty: 1, price: '2' }] }), 'BELOW_COST');            // approval used, then the operation failed (no "continue anyway")
  w.clock.tick(5000);
  await emp.sale({ lines: [{ productId: w.nails.id, qty: 1, price: '9' }] });                                    // later, ordinary sale
  const labelled = w.store.export().audit_log.filter((r) => r.new_data?.approved_permissions);
  assert.equal(labelled.length, 0);
});
