// Returns (customer / supplier): find the original invoice, choose what comes back, confirm.
// The screen only chooses; the engine values the return at the ORIGINAL price, reduces the debt first and refunds the rest.
import { mount, $, $$, esc } from '../kit/dom.js';
import { header } from '../kit/header.js';
import { toast } from '../kit/toast.js';
import { errText } from '../kit/errors.js';
import { openModal } from '../kit/modal.js';
import { money, qtyStr, priceShort, TYPE_AR, fmtWhen } from '../kit/format.js';
import { showInvoice } from '../flows/invoice-view.js';
import { money as M } from '../../core/index.js';

export async function renderReturn(app, { mode = 'customer', invoice = null } = {}) {
  const eng = app.engine, cust = mode === 'customer';
  const types = cust ? ['sale', 'quick_sale'] : ['purchase'];
  let back = () => app.go('home'), t;
  mount(`<div class="screen">${header(cust ? 'إرجاع من زبون' : 'إرجاع للمورد')}<div class="body col">
    <input id="q" class="inp" placeholder="🔍 رقم الفاتورة أو اسم / هاتف ${cust ? 'الزبون' : 'المورد'}">
    <div id="main" style="flex:1;overflow:auto;min-height:0;display:flex;flex-direction:column;gap:8px"></div></div></div>`);
  $('#hdrBack').onclick = () => back();
  const main = () => $('#main');

  async function list() {
    back = () => app.go('home'); $('#q').style.display = '';
    const rows = await eng.reports.searchInvoices({ text: $('#q').value, types, limit: 60 });
    main().innerHTML = rows.length ? `<div class="results" style="max-height:none">${rows.map((i) => `
      <button class="res inv-row" data-id="${i.id}"><span class="sku">${i.invoice_no}</span>
        <span class="inv-t"><b class="inv-op">${TYPE_AR[i.type] || i.type}</b>${i.party_name ? `<span class="inv-dot">·</span><span class="inv-cu">${esc(i.party_name)}</span>` : ''}</span>
        ${i.is_modified ? '<span class="pill">معدلة</span>' : ''}
        <span class="inv-tm">${fmtWhen(i.created_at)}</span><span class="p">${money(i.total)}</span></button>`).join('')}</div>`
      : '<div class="muted" style="padding:14px">لا توجد فواتير مطابقة</div>';
    $$('#main .res').forEach((b) => b.addEventListener('click', () => pick(b.dataset.id)));
  }
  $('#q').addEventListener('input', () => { clearTimeout(t); t = setTimeout(list, 150); });

  async function pick(id) {
    const d = await eng.reports.invoice(id);
    if (!d) return toast(errText({ code: 'INVOICE_NOT_FOUND' }), true);
    if (d.quick_pending) return toast('هذه فاتورة سريعة بلا تفاصيل: أضف تفاصيلها من الفواتير أولاً', true, 3500);
    back = () => { list(); }; $('#q').style.display = 'none';
    const inv = d.invoice;
    main().innerHTML = `<div class="card ret-head"><div><b class="sku">${inv.invoice_no}</b> · ${TYPE_AR[inv.type] || inv.type}${d.party ? ` · <span class="inv-cu">${esc(d.party.name)}</span>` : ''}</div>
      <div class="muted" style="font-size:.85rem">${fmtWhen(inv.created_at)} · الإجمالي <b>${money(inv.total)}</b>${d.remaining > 0 ? ` · <span class="pill amber">متبقي ${money(d.remaining)}</span>` : ''}</div></div>
      ${d.lines.map((l, i) => { const left = l.qty - (l.returned || 0); return `<div class="card ret-line" data-i="${i}">
        <div class="ret-name"><b>${esc(l.name)}</b><span class="muted" dir="ltr">${qtyStr(l.qty)} × ${priceShort(l.unit_price)}</span></div>
        <div class="muted" style="font-size:.8rem">${l.returned ? `أُرجع سابقاً ${qtyStr(l.returned)} · ` : ''}المتاح للإرجاع ${qtyStr(left)}</div>
        ${left > 0 ? `<div class="row"><input class="inp rq" inputmode="decimal" placeholder="الكمية" style="flex:1"><button class="btn rall">الكل (${qtyStr(left)})</button></div>` : '<span class="pill">أُرجعت كاملة</span>'}</div>`; }).join('')}
      <div class="ret-sum card"><span>قيمة الإرجاع</span><b id="rt">0</b></div><div class="err" id="rerr"></div>
      <button class="btn gold" id="go" style="width:100%">تأكيد الإرجاع</button>`;
    const read = () => {                                   // chosen lines; a blank field means "not returned"
      const out = []; let total = 0;
      $$('.ret-line').forEach((el) => {
        const v = el.querySelector('.rq')?.value.trim(); if (!v) return;
        const l = d.lines[Number(el.dataset.i)], qty = M.parseQty(v, 'qty');
        if (qty <= 0) throw Object.assign(new Error(), { code: 'BAD_NUMBER' });
        out.push({ originLineId: l.id, qty: v }); total += M.lineCents(qty, l.unit_price);
      });
      return { out, total };
    };
    const refresh = () => { try { $('#rt').textContent = money(read().total); $('#rerr').textContent = ''; } catch (e) { $('#rt').textContent = '—'; $('#rerr').textContent = errText(e); } };
    $$('.rq').forEach((el) => el.addEventListener('input', refresh));
    $$('.rall').forEach((b) => b.addEventListener('click', () => {
      const el = b.closest('.ret-line'), l = d.lines[Number(el.dataset.i)];
      el.querySelector('.rq').value = qtyStr(l.qty - (l.returned || 0)); refresh();
    }));
    $('#go').onclick = async () => {
      let sel; try { sel = read(); } catch (e) { return toast(errText(e), true); }
      if (!sel.out.length) return toast('اختر كمية لإرجاعها', true);
      $('#go').disabled = true;
      try {
        const input = { invoice: inv.id, lines: sel.out };
        const r = await app.withApproval(() => (cust ? eng.customerReturn(input) : eng.supplierReturn(input)));
        done(r);
      } catch (e) { toast(errText(e), true, 3500); $('#go').disabled = false; }
    };
  }

  function done(r) {
    openModal({
      title: `تم الإرجاع · فاتورة ${r.invoice.invoice_no}`,
      html: `<div class="col" style="gap:6px">${r.debt_reduced > 0 ? `<div>خُصم من ${cust ? 'دين الزبون' : 'مستحق المورد'}: <b>${money(r.debt_reduced)}</b></div>` : ''}
        ${r.refunded > 0 ? `<div>${cust ? 'يُدفع للزبون من الصندوق' : 'يُقبض من المورد إلى الصندوق'}: <b style="color:var(--gold)">${money(r.refunded)}</b></div>` : ''}
        ${r.warnings?.length ? '<div class="pill amber">⚠ الصندوق سالب</div>' : ''}</div>`,
      buttons: [{ label: 'عرض الفاتورة', onClick: () => { showInvoice(app, r.invoice.id); app.go('home'); } }, { label: 'تم', cls: 'gold', onClick: () => app.go('home') }],
    });
  }
  invoice ? pick(invoice) : list();
}
