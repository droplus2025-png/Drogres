// Product details of a quick sale. Same freedom as a normal sale (product, external product, price, quantity);
// the WHOLE paid total must be distributed over the real products. A line typed on the calculator ("produit 2") is a placeholder:
// choose its product from the stock (its quantity and INVOICE price are kept) or turn it into an external item.
// Layout: [customer | phone | difference | total] / [external | search + 🎤] / lines / [save | save and send] / stock list
import { sendWa } from '../kit/wa.js';
import { $, esc } from '../kit/dom.js';
import { toast } from '../kit/toast.js';
import { errText } from '../kit/errors.js';
import { confirmBox } from '../kit/modal.js';
import { showStrip } from '../kit/strip.js';
import { money, price4, qtyStr, priceShort } from '../kit/format.js';
import { bindMic, voiceSupported } from '../kit/mic.js';
import { partySuggest } from '../kit/party-suggest.js';
import { openExternal } from './external.js';
import { showInvoice } from './invoice-view.js';

// d = the invoice detail (reports.invoice), host = the element to fill, hooks = { done(), setBack(fn) }
export function openQuickDetail(app, d, host, hooks) {
  const eng = app.engine, can = app.session.permissions;
  const total = d.invoice.total, inv = d.invoice;
  const canPrice = !!can.edit_sale_price;                           // prices are those really charged; without the right to edit them the product's own price is used
  const cur = String(app.cfg?.currency || '').toLowerCase();
  // {kind:'product', id, sku, name, qty, price} | {kind:'ext', name, qty, price, cost} | {kind:'ph', name, qty, price}
  let lines = (d.lines || []).filter((l) => l.kind === 'quick' && l.name !== 'بيع سريع').map((l) => ({ kind: 'ph', name: l.name, qty: qtyStr(l.qty), price: price4(l.unit_price) }));
  let timer, query = '', rows = [];
  let vq = [], voiceHeard = [], voiceQty = 1;                       // voice: waiting phrases (guesses to pick from), what was heard, its quantity
  let sel = lines.findIndex((l) => l.kind === 'ph');                // the placeholder the next product replaces
  const nextPh = (from = 0) => { const k = lines.findIndex((l, i) => i >= from && l.kind === 'ph'); return k >= 0 ? k : lines.findIndex((l) => l.kind === 'ph'); };

  host.innerHTML = `<div class="det2">
    <div class="s-info" id="info">
      <div><span class="l">زبون</span>${d.party ? `<b>${esc(d.party.name)}</b>` : '<input id="dcn" class="s-mini" placeholder="اختياري">'}</div>
      <div><span class="l">هاتف</span>${d.party ? `<b dir="ltr">${esc(d.party.phone)}</b>` : '<input id="dcp" class="s-mini" inputmode="tel" placeholder="اختياري" dir="ltr">'}</div>
      <div><span class="l">الفرق</span><b id="diff" dir="ltr">${money(total)}</b></div>
      <div><span class="l">الإجمالي</span><b dir="ltr" style="color:var(--gold)">${money(total)}</b></div><div id="dsg" class="s-sg"></div></div>
    <div class="s-srow"><button class="s-ext" id="ext">🔦 منتج خارجي</button><div class="sbox"><input id="ps" class="s-srch" placeholder="🔍 بحث">${app.cfg?.voice_search !== false && voiceSupported() ? '<button class="s-mic mic-in" id="pmic" title="إدخال صوتي">🎤</button>' : ''}</div></div>
    <div class="s-cart" id="dl"></div><div class="err" id="derr"></div><div id="sum" class="s-note"></div>
    <div class="s-pay"><button class="s-paybtn" id="save" disabled>حفظ</button><button class="s-paybtn s-send" id="saveSend" disabled>حفظ وإرسال</button></div>
    <div class="s-list" id="dsl"></div></div>`;
  const dl = $('#dl', host), dsl = $('#dsl', host), ps = $('#ps', host), dcn = $('#dcn', host), dcp = $('#dcp', host);
  if (dcn) {                                                         // optional customer (only when the sale has none yet)
    partySuggest(app, 'customer', dcn, dcp, $('#dsg', host));
    dcn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); dcp.focus(); } });
    dcp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); ps.focus(); } });
  }

  function renderStock() {
    const q = query.toLowerCase();
    const bar = voiceHeard.length ? `<div class="muted s-heard">🎤 ${voiceQty > 1 ? `${esc(voiceQty)} × ` : ''}«${esc(voiceHeard[0].t)}» — المس المنتج الصحيح${vq.length > 1 ? ` · (+${vq.length - 1} بالانتظار)` : ''} <button class="btn" id="vskip" style="padding:2px 10px">تخطّي</button></div>` : '';
    const exact = (p) => !!q && (/^\d+$/.test(q) ? p.sku === q : p.name.toLowerCase() === q);
    dsl.innerHTML = bar + (rows.length ? rows.map((p) => `<button class="res rs ${exact(p) ? 'exact' : ''}" data-id="${p.id}"><span class="rn"><b class="sku">${p.sku}</b>- ${esc(p.name)}</span>
      <span class="rv">${priceShort(p.sale_price)}${esc(cur)}</span><span class="rc"><span class="ra">A${priceShort(p.purchase_price)}</span><span class="rq ${p.qty <= 0 ? 'neg' : ''}">Q${qtyStr(p.qty) || 0}</span></span></button>`).join('') : '<div class="muted s-none">لا نتائج</div>');
  }
  async function loadStock() { voiceHeard = []; try { rows = await eng.products.search(query, 60); } catch { rows = []; } renderStock(); }
  function addProduct(p, q = 1) {
    if (!p) return;
    if (sel >= 0 && lines[sel]?.kind === 'ph') {                    // replaces the selected calculator line: keeps its quantity and its invoice price
      const ph = lines[sel];
      lines[sel] = { kind: 'product', id: p.id, name: p.name, sku: p.sku, qty: ph.qty, price: ph.price };
      sel = nextPh(sel + 1); draw();
      if (document.activeElement === ps) ps.select(); else if (query) { query = ''; ps.value = ''; loadStock(); }
      return;
    }
    const ex = lines.find((l) => l.kind === 'product' && l.id === p.id);
    if (ex) ex.qty = String(Math.round(((Number(ex.qty) || 0) + Number(q)) * 1000) / 1000); else lines.push({ kind: 'product', id: p.id, name: p.name, sku: p.sku, qty: String(q), price: price4(p.sale_price) });
    draw(); dl.scrollTop = dl.scrollHeight;
    if (document.activeElement === ps) ps.select(); else if (query) { query = ''; ps.value = ''; loadStock(); }
  }
  dsl.addEventListener('pointerdown', (e) => { if (e.target.closest('.res') && document.activeElement === ps) e.preventDefault(); });
  dsl.addEventListener('click', (e) => {
    if (e.target.closest('#vskip')) { vq.shift(); return vq.length ? showPending() : loadStock(); }
    const b = e.target.closest('.res'); if (!b) return;
    const p = rows.find((r) => r.id === b.dataset.id);
    if (voiceHeard.length && p) { eng.products.voiceLearn(voiceHeard, p.id).catch(() => {}); addProduct(p, voiceQty); vq.shift(); return vq.length ? showPending() : loadStock(); }   // a correction is remembered
    addProduct(p);
  });

  // voice: "2 فيس 6" -> quantity 2 + product. A sure match goes in at once (with undo); otherwise the guesses wait, one tap picks.
  function showPending() { const it = vq[0]; if (!it) return loadStock(); rows = it.rows; voiceHeard = it.alts; voiceQty = it.qty; query = ''; ps.value = ''; renderStock(); }
  async function onVoice(alts) {
    const heard = (alts[0]?.t || '').trim(), digits = heard.replace(/\s/g, '').replace(/[٠-٩]/g, (c) => '٠١٢٣٤٥٦٧٨٩'.indexOf(c));
    if (/^\d+$/.test(digits)) { ps.value = digits; query = digits; return loadStock(); }            // a spoken code
    let r; try { r = await eng.products.voice(alts, 6); } catch { r = { items: [] }; }
    if (!r.items.length) return toast(`لا نتيجة لـ «${heard}»`, true, 2200);
    const item = { rows: r.items.map((x) => x.product), alts: r.alts, qty: Number(r.qty) || 1 };
    if (r.confident) {
      const p = item.rows[0], had = lines.find((l) => l.kind === 'product' && l.id === p.id), prevQty = had?.qty, nPrev = lines.length;
      addProduct(p, item.qty);
      showStrip({ ms: 4500, html: `🎤 أُضيف: ${item.qty > 1 ? `${esc(item.qty)} × ` : ''}<b>${esc(p.name)}</b>`, actions: [{ label: '↩ تراجع', cls: 'gold', onClick: () => {
        if (had) had.qty = prevQty; else if (lines.length > nPrev) lines.splice(lines.findIndex((l) => l.kind === 'product' && l.id === p.id), 1);
        draw(); vq.unshift(item); showPending();                                                    // wrong one: pick the right one from the guesses
      } }] });
      return;
    }
    vq.push(item); if (voiceHeard.length) renderStock(); else showPending();
  }
  bindMic($('#pmic', host), onVoice, () => app.cfg?.voice_lang, () => app.cfg?.voice_open !== false);
  app.__onVoice = onVoice;
  let ts; ps.addEventListener('input', () => { clearTimeout(ts); ts = setTimeout(() => { query = ps.value.trim(); loadStock(); }, 120); });
  ps.addEventListener('focus', () => setTimeout(() => ps.select(), 0));
  ps.addEventListener('keydown', async (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault(); clearTimeout(ts); query = ps.value.trim(); await loadStock();
    const q = query.toLowerCase();
    const hit = rows.find((p) => (/^\d+$/.test(q) ? p.sku === q : p.name.toLowerCase() === q)) || (rows.length === 1 ? rows[0] : null);
    if (hit) addProduct(hit);
  });
  $('#ext', host).onclick = () => openExternal(app, (v) => {
    if (sel >= 0 && lines[sel]?.kind === 'ph') { const ph = lines[sel]; lines[sel] = { kind: 'ext', name: v.name, qty: ph.qty, price: ph.price, cost: v.cost }; sel = nextPh(sel + 1); }
    else lines.push({ kind: 'ext', name: v.name, qty: v.qty, price: v.price, cost: v.cost });
    draw(); dl.scrollTop = dl.scrollHeight; loadStock();
  });

  const payload = (extra = {}) => ({ invoice: inv.id, ...extra,
    lines: lines.filter((l) => l.kind !== 'ph').map((l) => (l.kind === 'product' ? { productId: l.id, qty: l.qty, price: l.price } : { external: { name: l.name, cost: l.cost, price: l.price, qty: l.qty } })) });

  // lines, left to right: [Sku- product] [p=price] [Q=quantity] [X]
  function draw() {
    dl.innerHTML = lines.length ? lines.map((l, k) => `<div class="sline ${l.kind === 'ext' ? 'ext' : ''} ${l.kind === 'ph' ? 'ph' : ''} ${k === sel ? 'sel' : ''}" data-k="${k}">
      <div class="nm">${l.kind === 'product' ? `<b class="sku">${l.sku}</b>- ` : l.kind === 'ph' ? '❓ ' : '＋ '}${esc(l.name)}<span class="lt">${l.kind === 'ph' ? ' ← اختر المنتج من القائمة' : ''}</span></div>
      <label class="pf"><b>p=</b><input class="p" inputmode="decimal" value="${esc(l.price)}" ${canPrice ? '' : 'disabled'}></label><label class="pf"><b>Q=</b><input class="n" inputmode="decimal" value="${esc(l.qty)}"></label>
      <button class="x">✖</button></div>`).join('') : '<div class="muted s-none" style="direction:rtl">أضف المنتجات المباعة فعلاً بأسعارها الحقيقية، ويجب أن يساوي مجموعها المبلغ المدفوع تماماً</div>';
    dl.querySelectorAll('.sline').forEach((row) => {
      const l = lines[Number(row.dataset.k)], pi = row.querySelector('.p'), ni = row.querySelector('.n');
      if (l.kind === 'ph') row.querySelector('.nm').addEventListener('click', () => { sel = Number(row.dataset.k); draw(); });      // tap a calculator line: the next product fills it
      [pi, ni].forEach((i) => i.addEventListener('focus', () => i.select()));
      pi.addEventListener('input', () => { l.price = pi.value; schedule(); });
      ni.addEventListener('input', () => { l.qty = ni.value; schedule(); });
      pi.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); ni.focus(); } });
      ni.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); ps.focus(); } });
      row.querySelector('.x').addEventListener('click', () => { lines.splice(Number(row.dataset.k), 1); sel = nextPh(0); draw(); });
    });
    schedule();
  }
  const setSave = (on) => { $('#save', host).disabled = !on; $('#saveSend', host).disabled = !on; };
  function schedule() { clearTimeout(timer); timer = setTimeout(preview, 150); }
  async function preview() {
    $('#derr', host).textContent = ''; setSave(false);
    const left = lines.filter((l) => l.kind === 'ph').length, diff = $('#diff', host), sum = $('#sum', host);
    if (!lines.some((l) => l.kind !== 'ph')) { sum.innerHTML = left ? `<span style="color:var(--hot)">⚠ ${left} أسطر بانتظار تحديد المنتج</span>` : ''; diff.textContent = money(total); diff.style.color = left ? 'var(--hot)' : ''; return; }
    try {
      const p = await eng.previewQuickDetail(payload());
      dl.querySelectorAll('.sline').forEach((row, k) => { row.querySelector('.lt').textContent = ` = ${money(p.lines[k].line_total)}`; });
      const ok = p.remaining === 0;
      diff.textContent = ok ? '0 ✓' : money(p.remaining); diff.style.color = ok ? 'var(--ok)' : 'var(--red)';
      sum.innerHTML = [
        left ? `<span style="color:var(--hot)">⚠ ${left} أسطر بانتظار تحديد المنتج</span>` : '',
        can.view_cost_profit ? `الربح الحقيقي <b style="color:var(--gold)">${money(p.real_profit)}</b> <span class="muted">(بدل التقديري ${money(p.flat_profit)})</span>` : '',
        p.below_cost.length ? `<span style="color:var(--red)">⚠ بيع بأقل من التكلفة: ${p.below_cost.map((x) => esc(x.name)).join('، ')}</span>` : '',
        p.warnings.filter((w) => w.type === 'NEGATIVE_STOCK').length ? `<span style="color:var(--red)">⚠ مخزون سالب: ${p.warnings.filter((w) => w.type === 'NEGATIVE_STOCK').map((w) => esc(w.name)).join('، ')}</span>` : '',
      ].filter(Boolean).join('<br>');
      setSave(ok);
    } catch (e) { $('#derr', host).textContent = errText(e); }
  }
  async function save(send, allowBelowCost = false) {
    setSave(false);
    const cname = dcn ? dcn.value.trim() : '', cphone = dcp ? dcp.value.trim() : '', err = $('#derr', host);
    if (!!cname !== !!cphone) { err.textContent = cname ? 'أدخل هاتف الزبون أيضاً، أو امسح الاسم' : 'أدخل اسم الزبون أيضاً، أو امسح الهاتف'; setSave(true); return; }
    try {
      await app.withApproval(() => eng.detailQuickSale(payload({ allowBelowCost, customer: cname ? { name: cname, phone: cphone } : undefined }))); toast('تمت إضافة التفاصيل');
      if (send) {                                                   // save and send: the invoice goes to WhatsApp right away
        await sendWa(app, 'invoice', inv.id);
      }
      hooks.done();
    } catch (e) {
      if (e.code === 'BELOW_COST') { if (await confirmBox('بيع بأقل من التكلفة', `${e.details.items.map((i) => i.name).join('، ')} — هل تريد المتابعة؟`)) return save(send, true); }
      else err.textContent = errText(e);
      setSave(true);
    }
  }
  $('#save', host).onclick = () => save(false);
  $('#saveSend', host).onclick = () => save(true);
  draw(); loadStock();
}
