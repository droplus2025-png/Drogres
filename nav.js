// The map of the program, shared by the home screen (tiles) and the computer shell (side rail): same entries, same permissions, same destinations.
import { openModal } from './kit/modal.js';
import { openChangeCode } from './screens/login.js';

// [id, Arabic title, English subtitle, icon]. Order = right column first, then left column (RTL).
export const TILES = [
  ['suppliers', 'مستحقات الموردين', 'Suppliers Receivables', '🚚'], ['customers', 'ديون الزبناء', 'Customers Debts', '👥'],
  ['expenses', 'مصاريف', 'Expenses', '💸'], ['purchase', 'شراء', 'Purchases', '📦'],
  ['returns', 'المرتجعات', 'Returns', '↩️'], ['craftsmen', 'الحرفيين', 'Craftsmen', '🛠️'],
  ['stock', 'المخزون', 'Inventory', '🏬'], ['cash', 'الصندوق', 'Cash Register', '🧮'],
];
export const INVOICES = ['invoices', 'الفواتير', 'Invoices', '🧾'];
export const ADMIN = ['admin', 'الإدارة والإعدادات', 'Administration & Settings', '⚙️'];       // owner
export const SETTINGS = ['settings', 'الإعدادات', 'Settings', '⚙️'];                           // employee: his own password
const PERM = { stock: 'view_stock', purchase: 'purchase', expenses: 'expense', customers: 'collect_debt', suppliers: 'pay_supplier', cash: 'cash_count', invoices: 'view_invoices' };
// where each entry leads (the others open the "under construction" screen)
const ROUTE = { sell: ['sale'], quick: ['calc'], purchase: ['purchase'], stock: ['stock'], admin: ['admin'], craftsmen: ['craftsmen'], invoices: ['invoices'],
  expenses: ['expenses'], cash: ['cash'], customers: ['debts', { mode: 'customer' }], suppliers: ['debts', { mode: 'supplier' }] };

export function isDisabled(app, id) {
  const p = app.session.permissions;
  if (app.session.role === 'owner') return false;
  return id === 'sell' ? !p.sell : id === 'quick' ? !p.quick_sale
    : id === 'invoices' ? !(p.view_invoices || p.quick_sale)
    : id === 'returns' ? !(p.return_customer || p.return_supplier)
    : !!PERM[id] && !p[PERM[id]];
}

export function openEntry(app, id) {
  const p = app.session.permissions, owner = app.session.role === 'owner';
  if (id === 'home') return app.go('home');
  if (id === 'returns') return chooseReturn();
  if (id === 'settings') return openChangeCode(app);
  if (id === 'invoices') return app.go('invoices', { filter: app.pendingCount > 0 ? 'pending' : 'all' });   // straight to what must be completed
  if (ROUTE[id]) return app.go(...ROUTE[id]);
  return app.go('soon', { title: [...TILES, INVOICES, ADMIN].find((t) => t[0] === id)?.[1] || 'قريباً' });
  // one entry for both returns: ask which one (only the allowed ones are offered; a single one opens at once)
  function chooseReturn() {
    const opts = [['customer', 'إرجاع من زبون', p.return_customer], ['supplier', 'إرجاع للمورد', p.return_supplier]].filter(([, , ok]) => ok || owner);
    if (opts.length === 1) return app.go('return', { mode: opts[0][0] });
    openModal({ title: 'المرتجعات', buttons: [...opts.map(([mode, label]) => ({ label, cls: 'gold', onClick: () => app.go('return', { mode }) })), { label: 'إلغاء' }] });
  }
}

// which entry a screen belongs to (to light it up in the rail)
export function entryOfScreen(name, params = {}) {
  return { sale: 'sell', calc: 'quick', purchase: 'purchase', stock: 'stock', invoices: 'invoices', expenses: 'expenses', cash: 'cash', craftsmen: 'craftsmen', return: 'returns',
    debts: params.mode === 'supplier' ? 'suppliers' : 'customers', admin: 'admin', reports: 'admin', home: 'home' }[name] || null;
}
