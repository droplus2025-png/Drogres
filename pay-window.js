// THE pay window (every sale screen, phone and computer):
//   [ due | paid ] / [ remaining ] / [ name | phone ] / [ confirm + print | confirm + send ] / [ confirm ]
// Paid is pre-filled with the total and selected: typing replaces it at once (speed). Name + phone are mandatory only for a credit sale,
// for sending and for printing. canDebt=false (quick sale): the amount cannot be lower than the due amount.
// Resolves { paid, change, debt, customer|null, act: 'ok'|'print'|'send' } or null (cancelled).
import { sendWa } from '../kit/wa.js';
import { esc } from '../kit/dom.js';
import { openModal } from '../kit/modal.js';
import { toast } from '../kit/toast.js';
import { errText } from '../kit/errors.js';
import { money } from '../kit/format.js';
import { showStrip } from '../kit/strip.js';
import { partySuggest } from '../kit/party-suggest.js';
import { printText } from '../print.js';
import { validPhone } from '../../core/parties/phone.js';
import { money as M } from '../../core/index.js';

export function payWindow(app, { total, canDebt = true, name = '', phone = '' }) {
  const cc = app.cfg?.wa_country_code || '212';
  return new Promise((resolve) => {
    const act = (kind) => (_close, m) => {
      const err = m.querySelector('#pwerr'); err.textContent = '';
      let p;
      try { p = M.parseMoney(m.querySelector('#pwpaid').value.trim().replace(',', '.') || 0); } catch { err.textContent = 'مبلغ غير صحيح'; return false; }
      const debt = Math.max(0, total - p);
      const n = m.querySelector('#pwn').value.trim(), ph = m.querySelector('#pwp').value.trim();
      if (debt && !canDebt) { err.textContent = 'المبلغ أقل من الواجب دفعه (البيع السريع لا يقبل الدين)'; return false; }
      const need = debt > 0 || kind !== 'ok';
      if (need && !n) { err.textContent = debt ? 'الاسم والهاتف إلزاميان عند الدين' : 'الاسم والهاتف إلزاميان للإرسال والطباعة'; m.querySelector('#pwn').focus(); return false; }
      if (need && !validPhone(ph, cc)) { err.textContent = 'أدخل رقم هاتف صحيح'; m.querySelector('#pwp').focus(); return false; }
      if (!need && (n || ph) && !(n && validPhone(ph, cc))) { err.textContent = 'أدخل الاسم والهاتف معاً، أو امسحهما'; return false; }
      resolve({ paid: m.querySelector('#pwpaid').value.trim().replace(',', '.') || '0', change: Math.max(0, p - total), debt, customer: n && ph ? { name: n, phone: ph } : null, act: kind });
    };
    openModal({
      title: 'الدفع',
      html: `<div class="pw">
        <div class="pw-r"><div class="pw-c"><span class="l">الواجب دفعه</span><b>${money(total)}</b></div>
          <label class="pw-c"><span class="l">المدفوع</span><input id="pwpaid" class="pw-in" inputmode="decimal" value="${money(total)}"></label></div>
        <div class="pw-c pw-rem" id="pwrem"><span class="l" id="pwrl">الباقي</span><b id="pwr">0</b></div>
        <div class="s-cust pw-cust"><input id="pwn" class="s-in" placeholder="اسم" value="${esc(name)}"><input id="pwp" class="s-in" inputmode="tel" placeholder="هاتف" value="${esc(phone)}"><div id="pwsg" class="s-sg"></div></div>
        <div class="err" id="pwerr"></div><button class="pw-cancel" id="pwx">إلغاء</button></div>`,
      buttons: [{ label: 'تأكيد و طباعة', onClick: act('print') }, { label: 'تأكيد و ارسال', onClick: act('send') }, { label: 'تأكيد', cls: 'gold', row2: true, onClick: act('ok') }],
      onOpen: (m, close) => {
        m.querySelectorAll('.mbtns button, .mbtns2 button').forEach((b) => { b.dataset.dbl = '1'; });     // confirming = double bip
        const paid = m.querySelector('#pwpaid');
        const upd = () => {
          let p = 0; try { p = M.parseMoney(paid.value.trim().replace(',', '.') || 0); } catch { /* typing */ }
          const d = p - total, box = m.querySelector('#pwrem');
          box.classList.toggle('debt', d < 0);
          m.querySelector('#pwrl').textContent = d < 0 ? 'الباقي · دين' : 'الباقي';
          m.querySelector('#pwr').textContent = money(Math.abs(d));
        };
        partySuggest(app, 'customer', m.querySelector('#pwn'), m.querySelector('#pwp'), m.querySelector('#pwsg'));
        paid.addEventListener('input', upd);
        paid.addEventListener('focus', () => setTimeout(() => paid.select(), 0));                          // the suggestion is replaced by the first digit typed
        m.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target === paid) { e.preventDefault(); e.stopPropagation(); m.querySelector('.mbtns2 button').click(); } }, true);
        m.querySelector('#pwx').onclick = () => { resolve(null); close(); };
        upd(); paid.focus(); paid.select();
      },
    });
  });
}

// after the sale is posted: print the invoice or open WhatsApp
export async function afterSale(app, r, act) {
  if (act !== 'print' && act !== 'send') return;
  try {
    const msg = await app.engine.share.invoiceMessage(r.invoice.invoice_no);
    if (act === 'print') return printText(msg.text);
    await sendWa(app, 'invoice', msg.invoice_id);
  } catch (e) { toast(errText(e), true, 3500); }
}
