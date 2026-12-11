// Invoices archive: search, filters, one invoice (looks exactly like the text sent to the customer), WhatsApp, and the details of quick sales.
import { sendWa } from '../kit/wa.js';
import { mount, $, $$, esc } from '../kit/dom.js';
import { header } from '../kit/header.js';
import { toast } from '../kit/toast.js';
import { errText } from '../kit/errors.js';
import { money, TYPE_AR, fmtTime } from '../kit/format.js';
import { openQuickDetail } from '../flows/quick-detail.js';
export { showInvoice } from '../flows/invoice-view.js';

const FILTERS = [
  ['all', 'الكل', null], ['sale', 'بيع', ['sale']], ['quick', 'سريع', ['quick_sale']], ['pending', '⏳ بدون تفاصيل', ['quick_sale']],
  ['purchase', 'شراء', ['purchase']], ['ret', 'إرجاع', ['return_customer', 'return_supplier']],
  ['pay', 'قبض/دفع', ['collect', 'pay_supplier']], ['other', 'أخرى', ['expense', 'deposit', 'withdrawal', 'cash_adjustment', 'opening_debt_customer', 'opening_debt_supplier']],
];

export async function renderInvoices(app, params = {}) {
  const eng = app.engine, can = app.session.permissions;
  let filter = params.filter || 'all', back = () => app.go('home'), t;
  mount(`<div class="screen">${header('الفواتير')}<div class="body col">
    <input id="q" class="inp" placeholder="🔍 رقم الفاتورة أو اسم / هاتف">
    <div class="chips" id="chips">${FILTERS.map(([k, l]) => `<button class="chip ${k === filter ? 'on' : ''}" data-k="${k}">${l}</button>`).join('')}</div>
    <div id="main" style="flex:1;overflow:auto;min-height:0;display:flex;flex-direction:column;gap:8px"></div></div></div>`);
  $('#hdrBack').onclick = () => back();
  const main = () => $('#main');

  async function list() {
    back = () => app.go('home'); $('#q').style.display = ''; $('#chips').style.display = '';
    const f = FILTERS.find((x) => x[0] === filter);
    let rows = await eng.reports.searchInvoices({ text: $('#q').value, types: f[2], limit: 150 });
    if (filter === 'pending') rows = rows.filter((i) => !i.has_detail);
    main().innerHTML = rows.length ? `<div class="results" style="max-height:none">${rows.map((i) => `
      <button class="res inv-row" data-id="${i.id}"><span class="sku">${i.invoice_no}</span>
        <span class="inv-t"><b class="inv-op">${TYPE_AR[i.type] || i.type}</b>${i.party_name ? `<span class="inv-dot">·</span><span class="inv-cu">${esc(i.party_name)}</span>` : ''}</span>
        ${i.type === 'quick_sale' && !i.has_detail ? '<span class="pill amber">بدون تفاصيل</span>' : ''}${i.is_modified ? '<span class="pill">معدلة</span>' : ''}
        <span class="inv-tm" dir="ltr">${fmtTime(i.created_at, app.cfg?.timezone)}</span><span class="p">${money(i.total)}</span></button>`).join('')}</div>`
      : '<div class="muted" style="padding:14px">لا توجد فواتير</div>';
    $$('#main .res').forEach((b) => b.addEventListener('click', async () => {
      const id = b.dataset.id, r = rows.find((x) => x.id === id);
      if (r && r.type === 'quick_sale' && !r.has_detail && can.quick_sale) {                // an invoice waiting for its details: straight to the details screen
        const d = await eng.reports.invoice(id);
        if (d?.quick_pending) { clearTimeout(t); return editDetails(d, true); }
      }
      detail(id);
    }));
  }
  $('#q').addEventListener('input', () => { clearTimeout(t); t = setTimeout(list, 150); });
  $('#chips').addEventListener('click', (e) => {
    const b = e.target.closest('.chip'); if (!b) return; filter = b.dataset.k;
    $$('.chip').forEach((c) => c.classList.toggle('on', c === b)); list();
  });

  // one invoice: the SAME text and template that is sent to the customer; internal figures (profit, returns) stay below it
  async function detail(id) {
    clearTimeout(t);
    const d = await eng.reports.invoice(id);
    if (!d) return toast('الفاتورة غير موجودة', true);
    back = list; $('#q').style.display = 'none'; $('#chips').style.display = 'none';
    const i = d.invoice;
    let msg; try { msg = await eng.share.invoiceMessage(id); } catch (e) { return toast(errText(e), true); }
    const inner = (d.returns.length ? d.returns.map((r) => `<div class="kv"><span class="muted">إرجاع ${r.invoice_no}</span><b>${money(r.total)}</b></div>`).join('') : '')
      + (can.view_cost_profit && i.profit !== undefined && ['sale', 'quick_sale', 'return_customer'].includes(i.type)
        ? `<div class="kv"><span>${d.has_detail ? 'الربح الحقيقي' : i.type === 'quick_sale' ? 'الربح (نسبة جزافية)' : 'الربح'}</span><b>${money(d.real_profit ?? i.profit)}</b></div>` : '');
    main().innerHTML = `<div class="inv-paper">${msg.text.split('\n').map((ln) => `<div dir="auto">${esc(ln) || '&nbsp;'}</div>`).join('')}</div>
      ${inner ? `<div class="card">${inner}</div>` : ''}
      <div class="row"><button class="btn gold big" id="wa" style="flex:1">واتساب</button>
        ${d.quick_pending && can.quick_sale ? '<button class="btn amber big" id="det" style="flex:1">إضافة التفاصيل</button>' : ''}</div>`;
    $('#wa').onclick = () => sendWa(app, 'invoice', msg.invoice_id);
    $('#det')?.addEventListener('click', () => editDetails(d));
  }
  function editDetails(d, direct = false) {
    back = direct ? list : () => detail(d.invoice.id);
    $('#q').style.display = 'none'; $('#chips').style.display = 'none';
    openQuickDetail(app, d, main(), { done: () => (direct ? list() : detail(d.invoice.id)) });
  }
  list();
  if (params.open) detail(params.open);
}
