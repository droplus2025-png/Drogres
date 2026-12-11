// Screen registry. Screens load on demand (dynamic import): the phone downloads only what it opens.
// A name that is not listed here opens the "under construction" screen, so the home never breaks.
const L = (path, fn) => async () => (await import(path))[fn];
export const ROUTES = {
  login: L('../ui/screens/login.js', 'renderLogin'),
  setup: L('../ui/screens/setup.js', 'renderSetup'),
  home: L('../ui/screens/home.js', 'renderHome'),
  soon: L('../ui/screens/home.js', 'renderSoon'),
  debts: L('../ui/screens/debts.js', 'renderDebts'),
  expenses: L('../ui/screens/expenses.js', 'renderExpenses'),
  cash: L('../ui/screens/cash.js', 'renderCash'),
  invoices: L('../ui/screens/invoices.js', 'renderInvoices'),
  purchase: L('../ui/screens/purchase.js', 'renderPurchase'),
  stock: L('../ui/screens/stock.js', 'renderStock'),
  calc: L('../ui/screens/calc.js', 'renderCalc'),
  sale: L('../ui/screens/sale.js', 'renderSale'),
  return: L('../ui/screens/returns.js', 'renderReturn'),
  craftsmen: L('../ui/screens/craftsmen.js', 'renderCraftsmen'),
  reports: L('../ui/screens/reports.js', 'renderReports'),
  admin: L('../ui/screens/admin.js', 'renderAdmin'),
  linkdevice: L('../ui/screens/link-device.js', 'renderLinkDevice'),
  adopting: L('../ui/screens/link-device.js', 'renderAdopting'),
};
