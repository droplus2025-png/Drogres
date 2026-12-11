// WhatsApp: invoice text + link in one call; reminder for a customer debt.
import { fail } from '../common/errors.js';
import { renderInvoice } from './invoice-text.js';
import { settingsApi } from '../admin/settings.js';
import { partyBalance } from '../reports/queries.js';

export function shareApi(ctx) {
  const { store } = ctx;
  const settings = () => settingsApi(ctx).get();
  return {
    // The invoice as the device sees it: text for the screen / printing (free) and the raw data the SERVER needs to format the WhatsApp message (paid).
    // No wa.me link is built here any more: the link comes from the server (see server/shared/logic.js).
    async invoiceData(idOrNo) {
      /* any invoice reader */ if (!['view_invoices', 'quick_sale', 'return_customer', 'return_supplier', 'collect_debt', 'pay_supplier'].some((k) => ctx.access.can(k))) ctx.access.require('view_invoices');
      const s = await settings();
      return store.transaction(async (tx) => {
        const inv = (await tx.find('invoices', i => i.id === idOrNo || i.invoice_no === idOrNo))[0];
        if (!inv) fail('INVOICE_NOT_FOUND', 'Invoice not found');
        const detail = inv.type === 'quick_sale' ? (await tx.find('invoices', d => d.type === 'quick_detail' && d.parent_invoice_id === inv.id))[0] : null;
        const lines = (await tx.find('invoice_lines', l => l.invoice_id === (detail || inv).id)).sort((a, b) => a.line_no - b.line_no);
        const custId = inv.customer_id || detail?.customer_id;
        const p = custId ? await tx.get('customers', custId) : inv.supplier_id ? await tx.get('suppliers', inv.supplier_id) : null;
        const parent = inv.parent_invoice_id ? await tx.get('invoices', inv.parent_invoice_id) : null;
        return { invoice: inv, lines, party: p ? { name: p.name, phone_norm: p.phone_norm || null } : null, parentNo: parent?.invoice_no || null, settings: s, invoice_id: inv.id };
      });
    },
    // -> { text, has_phone, invoice_id }
    async invoiceMessage(idOrNo) {
      const d = await this.invoiceData(idOrNo);
      return { text: renderInvoice({ invoice: d.invoice, lines: d.lines, party: d.party, parentNo: d.parentNo, settings: d.settings }), has_phone: !!d.party?.phone_norm, invoice_id: d.invoice_id };
    },
    async markSent(invoiceId) {
      return store.transaction(async (tx) => { await tx.update('invoices', invoiceId, { sent_at: ctx.now().toISOString(), updated_at: ctx.now().toISOString() }); });
    },
    // data for a debt reminder (the server formats it); markReminded records the date once it was opened
    async reminderData(customerId) {
      ctx.access.require('send_reminder');
      const s = await settings();
      return store.transaction(async (tx) => {
        const c = await tx.get('customers', customerId);
        if (!c) fail('PARTY_NOT_FOUND', 'Customer not found');
        const balance = await partyBalance(tx, 'customer_id', c.id);
        if (balance <= 0) fail('NO_DEBT', 'This customer owes nothing');
        return { party: { name: c.name, phone_norm: c.phone_norm || null }, balance, settings: s };
      });
    },
    async markReminded(customerId) {
      ctx.access.require('send_reminder');
      return store.transaction(async (tx) => { await tx.update('customers', customerId, { last_reminder_at: ctx.now().toISOString(), updated_at: ctx.now().toISOString() }); });
    },
  };
}
