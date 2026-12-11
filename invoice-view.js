// The invoice as text with its WhatsApp button (used by several screens).
import { sendWa } from '../kit/wa.js';
import { esc } from '../kit/dom.js';
import { openModal } from '../kit/modal.js';
import { toast } from '../kit/toast.js';
import { errText } from '../kit/errors.js';

export async function showInvoice(app, idOrNo) {
  const eng = app.engine;
  let msg;
  try { msg = await eng.share.invoiceMessage(idOrNo); } catch (e) { return toast(errText(e), true); }
  openModal({
    title: 'الفاتورة', tall: true,
    html: `<pre dir="auto" style="white-space:pre-wrap;margin:0;font:inherit;line-height:1.6;user-select:text">${esc(msg.text)}</pre>`,
    buttons: [{ label: 'إغلاق' }, { label: 'واتساب', cls: 'gold', onClick: () => {
      sendWa(app, 'invoice', msg.invoice_id); } }],
  });
}
