// What the SERVER computes for the paid features. The device never receives this code's results unless the shop is entitled.
// Pure and dependency-light: the same file runs inside the Supabase Edge Functions (server/functions/*), in the in-memory fake server
// used by the tests, and is checked against the app's own engine (tests/cloud.test.js), so the two can never drift apart.
import { createMemoryStore } from '../../web/src/data/memory-store.js';
import { queriesApi } from '../../web/src/core/reports/queries.js';
import { renderInvoice, renderReminder, waLink } from '../../web/src/core/messaging/invoice-text.js';

export const REPORT_TABLES = ['settings', 'products', 'invoices', 'invoice_lines', 'cash_ledger', 'debt_ledger'];
export const REPORT_KINDS = ['summary', 'trend', 'days', 'cats'];
const ownerAccess = { requireOwner() {}, require() {}, can: () => true };      // the server only answers an authenticated shop device; role checks are listed in docs/ARCHITECTURE.md

// rows = [{ t, k, d }] exactly as stored in sync_rows (d is the whole record)
export async function runReport(rows, kind, params = {}, now = () => new Date()) {
  if (!REPORT_KINDS.includes(kind)) throw new Error('BAD_INPUT');
  const state = Object.fromEntries(REPORT_TABLES.map((t) => [t, []]));
  for (const r of rows) if (state[r.t]) state[r.t].push(r.d);
  const q = queriesApi({ store: createMemoryStore(state), access: ownerAccess, now });
  if (kind === 'summary') return q.storeValue();
  if (kind === 'trend') {
    const unit = ['day', 'week', 'month'].includes(params.unit) ? params.unit : 'day';
    return q.trend({ unit, count: Math.min(12, Math.max(1, Math.floor(Number(params.count)) || 7)) });
  }
  if (kind === 'days') return (await q.dailyReport()).slice(0, 30);
  return q.categoryStats({ days: [0, 7, 30, 90].includes(Number(params.days)) ? Number(params.days) : 30 });
}

// WhatsApp texts. payload comes from the device (its own invoice / customer / settings); the server only formats it, and only for a paying shop.
export function renderMessage(kind, p) {
  if (!p || typeof p !== 'object') throw new Error('BAD_INPUT');
  if (kind === 'invoice') {
    if (!p.invoice || !p.settings?.invoice_template || !Array.isArray(p.lines || [])) throw new Error('BAD_INPUT');
    const text = renderInvoice({ invoice: p.invoice, lines: p.lines || [], party: p.party || null, parentNo: p.parentNo || null, settings: p.settings });
    return { text, link: p.party?.phone_norm ? waLink(p.party.phone_norm, text) : null };
  }
  if (kind === 'reminder') {
    if (!p.party?.phone_norm || !(p.balance > 0) || !p.settings?.invoice_template) throw new Error('BAD_INPUT');
    const text = renderReminder({ party: p.party, balance: p.balance, settings: p.settings });
    return { text, link: waLink(p.party.phone_norm, text) };
  }
  throw new Error('BAD_INPUT');
}
