// WhatsApp sending. The message (text + link) is formatted by the SERVER and only for a subscribed shop; the screens only ask for it.
import { toast } from './toast.js';
import { errText } from './errors.js';
import { openModal } from './modal.js';

const open = (link) => {
  if (window.open(link, '_blank')) return;                       // after a network wait the browser may refuse a pop-up: offer a real tap instead
  openModal({ title: 'واتساب', html: `<a class="btn gold" target="_blank" rel="noopener" href="${link}" style="display:block;text-align:center">فتح واتساب</a>`, buttons: [{ label: 'إغلاق' }] });
};

// kind: 'invoice' (id = invoice id or number) | 'reminder' (id = customer id). Returns true when WhatsApp was opened.
export async function sendWa(app, kind, id) {
  const eng = app.engine;
  if (!app.install?.configured) { toast('واتساب يحتاج اتصالاً بالخادم: الخدمة غير مضبوطة في هذه النسخة', true, 4000); return false; }
  try {
    let data, payload;
    if (kind === 'invoice') { data = await eng.share.invoiceData(id); payload = data; }
    else { data = await eng.share.reminderData(id); payload = data; }
    if (!data.party?.phone_norm) { toast('لا يوجد هاتف للزبون', true, 3000); return false; }
    const m = await app.install.message(kind, payload);
    open(m.link);
    if (kind === 'invoice') eng.share.markSent(data.invoice_id).catch(() => {}); else { eng.share.markReminded(id).catch(() => {}); toast('تم تجهيز التذكير'); }
    return true;
  } catch (e) { toast(e.kind === 'subscription' ? errText({ code: 'FEATURE_LOCKED' }) : errText(e), true, 4500); return false; }
}
