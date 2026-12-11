// Sale screen ("بيع بالفاتورة"): the normal sale with a cart. Same layout, buttons and behaviour as BuyN; the quick sale is the calculator screen.
//   cart : [Sku- product] [p=price] [Q=quantity] [X]      stock list : [Sku- product] [price] [A<purchase> Q<quantity>]   (both read left to right)
// A product is found by its NUMBER (sku), by its NAME, or by VOICE. Voice takes a whole sentence in Moroccan Darija
// ("كيلو سيما 4 مترو جعبة اوفال كحلة 10 دراهم مسمار 4"): the sure items go straight to the cart (with undo), the doubtful ones wait for one tap.
import { sendWa } from '../kit/wa.js';
import { mount, $, esc } from '../kit/dom.js';
import { header } from '../kit/header.js';
import { toast } from '../kit/toast.js';
import { errText } from '../kit/errors.js';
import { confirmBox } from '../kit/modal.js';
import { showStrip } from '../kit/strip.js';
import { money, price4, qtyStr, priceShort } from '../kit/format.js';
import { beep } from '../kit/sound.js';
import { bindMic, voiceSupported } from '../kit/mic.js';
import { payWindow, afterSale } from '../flows/pay-window.js';
import { holdCart, heldLabel, pickHeld } from '../flows/held.js';
import { openExternal } from '../flows/external.js';
import { money as M } from '../../core/index.js';

export async function renderSale(app) {
  const eng = app.engine;
  const cur = String(app.cfg?.currency || '').toLowerCase();
  let cart = [];            // {kind:'product', productId, sku, name, qty, price} | {kind:'ext', name, qty, price, cost}
  let quick = '';           // amount typed on the keypad (kept for the shared layout; the quick sale itself is the calculator screen)
  let query = '';           // search text
  let normal = true;
  let busy = false;
  let rows = [];            // stock list shown (filtered by the search)
  let voiceHeard = [], voiceQty = 1, voiceT0 = 0, voiceFromUndo = false;   // while the list shows voice guesses: what was heard (kept to learn the correction)
  const vq = [];            // phrases the program was NOT sure about, waiting for the seller (the sure ones went straight to the cart)
  const wide = () => window.matchMedia('(min-width: 900px)').matches;
  const stat = (kind, extra = {}) => eng.products.voiceStat({ lang: app.cfg?.voice_lang || 'ar-MA', kind, ...extra }).catch(() => {});   // counters never slow or break a sale

  mount(`<div class="screen">${header('بيع')}
    <div class="body sale2 q" id="sale">
      <div class="colB">
        <div class="s-kpad" id="kpad">${['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '.', '⌫'].map((k) => `<button class="key ${k === '⌫' ? 'fn' : ''}" data-k="${k}">${k}</button>`).join('')}</div>
        <div class="s-cart" id="cartwrap"></div>
        <div class="s-hold"><button class="btn" id="holdb">⏸ تعليق</button><button class="btn" id="recallb">⏯ المعلّقة</button></div>
        <div class="s-pay" id="paybar"><button class="s-paybtn" id="pay" data-dbl="1">دفع</button><div class="s-tot"><span class="l">الإجمالي :</span><b id="tot">0</b></div></div>
      </div>
      <div class="colA">
        <div class="s-srow" id="srow"><button class="s-ext" id="ext">🔦 منتج خارجي</button>
          <div class="sbox"><input id="q" class="s-srch" placeholder="🔍 بحث">${app.cfg?.voice_search !== false && voiceSupported() ? '<button class="s-mic" id="mic" title="بحث صوتي">🎤</button>' : ''}</div>
          <button class="s-toq" id="toQuick" title="بيع سريع">⌨</button></div>
        <div class="s-list" id="list"></div>
      </div>
    </div></div>`);

  const root = $('#sale'), list = $('#list'), cartEl = $('#cartwrap'), qIn = $('#q');
  const isNormal = () => normal || cart.length > 0;

  // ---- totals (display only: the engine recomputes everything with exact arithmetic)
  const safe = (fn, d = 0) => { try { return fn(); } catch { return d; } };
  const lineTotal = (l) => safe(() => M.lineCents(M.parseQty(l.qty || 0), M.parsePrice(l.price || 0)));
  const cartTotal = () => cart.reduce((a, l) => a + lineTotal(l), 0);
  const quickCents = () => safe(() => M.parseMoney(quick || 0));
  const total = () => (cart.length ? cartTotal() : quickCents());
  function refreshTotals() {
    $('#tot').textContent = isNormal() ? money(cartTotal()) : (quick || '0');
    $('#pay').disabled = busy || total() <= 0;
    $('#holdb').disabled = busy || !cart.length;
  }
  function draw() {
    const n = isNormal();
    root.classList.toggle('q', !n); root.classList.toggle('n', n); root.classList.toggle('empty', !cart.length);
    refreshTotals();
    if (n) drawCart();
    renderList();
  }

  // ---- keypad (empty cart + quick mode): 1 2 3 4 / 5 6 7 8 / 9 0 . ⌫ ; long press on ⌫ clears everything
  const press = (k) => {
    if (k === '⌫') quick = quick.slice(0, -1);
    else if (k === 'C') quick = '';
    else if (k === '.') { if (!quick.includes('.')) quick = `${quick || '0'}.`; }
    else {
      if (quick.includes('.') && quick.split('.')[1].length + k.length > 2) return;
      if (quick.length + k.length > 9) return;
      quick = quick === '0' && !quick.includes('.') ? k : quick + k;
    }
    refreshTotals();
  };
  document.querySelectorAll('#kpad .key').forEach((b) => {
    let t = null, longed = false;
    const stop = () => clearTimeout(t);
    b.addEventListener('pointerdown', () => { longed = false; if (b.dataset.k === '⌫') t = setTimeout(() => { longed = true; press('C'); }, 600); });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => b.addEventListener(ev, stop));
    b.addEventListener('click', () => { if (longed) { longed = false; return; } press(b.dataset.k); });
  });
  const onKey = (e) => {                                                // physical keyboard: only in quick mode, outside the fields
    if (!document.contains(root)) { document.removeEventListener('keydown', onKey); return; }
    if (isNormal() || document.querySelector('.modal') || /INPUT|TEXTAREA/.test(document.activeElement?.tagName || '')) return;
    if (/^[0-9]$/.test(e.key)) press(e.key); else if (e.key === '.' || e.key === ',') press('.');
    else if (e.key === 'Backspace') press('⌫'); else if (e.key === 'Delete' || e.key === 'Escape') press('C');
    else if (e.key === 'Enter') onPay(); else return;
    if (app.cfg?.sale_beep !== false) beep(e.key === 'Enter');
    e.preventDefault();
  };
  document.addEventListener('keydown', onKey);
  // a bip on every button of the sale screen (and its windows), a double bip on pay
  const onBeep = (e) => {
    if (!document.contains(root)) { document.removeEventListener('pointerdown', onBeep, true); return; }
    if (app.cfg?.sale_beep === false) return;
    const b = e.target.closest('button, .key');
    if (!b || b.disabled) return;
    beep(!!b.closest('[data-dbl]'));
  };
  document.addEventListener('pointerdown', onBeep, true);

  // ---- cart
  function drawCart() {
    cartEl.innerHTML = cart.map((l, i) => `
      <div class="sline ${l.kind === 'ext' ? 'ext' : ''}" data-i="${i}">
        <div class="nm">${l.kind === 'product' ? `<b class="sku">${esc(l.sku)}</b>- ` : '＋ '}${esc(l.name)}</div>
        <label class="pf"><b>p=</b><input class="p" inputmode="decimal" value="${esc(l.price)}"></label>
        <label class="pf"><b>Q=</b><input class="n" inputmode="decimal" value="${esc(l.qty)}"></label>
        <button class="x">✖</button></div>`).join('');
    cartEl.querySelectorAll('.sline').forEach((row) => {
      const l = cart[Number(row.dataset.i)];
      const pi = row.querySelector('.p'), ni = row.querySelector('.n');
      [pi, ni].forEach((inp) => inp.addEventListener('focus', () => inp.select()));
      pi.addEventListener('input', () => { l.price = pi.value; refreshTotals(); });
      ni.addEventListener('input', () => { l.qty = ni.value; refreshTotals(); });
      ni.addEventListener('change', renderList);
      pi.enterKeyHint = 'next'; ni.enterKeyHint = 'done';
      pi.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); ni.focus(); } });
      ni.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); qIn.focus(); } });       // quantity typed -> straight back to the search
      row.querySelector('.x').addEventListener('click', () => {
        const i = Number(row.dataset.i), [gone] = cart.splice(i, 1); draw();
        showStrip({ warn: true, ms: 5000, html: `حُذف: ${esc(gone.name)}`, actions: [{ label: '↩ تراجع', cls: 'gold', onClick: () => { cart.splice(i, 0, gone); normal = true; draw(); } }] });
      });
    });
  }

  // ---- stock list. Exact match (number or name) in green.
  function renderList() {
    const q = query.toLowerCase();
    const exact = (p) => !!q && (/^\d+$/.test(q) ? p.sku === q : p.name.toLowerCase() === q);
    const inCart = (p) => { const l = cart.find((x) => x.kind === 'product' && x.productId === p.id); return l ? `<span class="inc">×${esc(l.qty)}</span>` : ''; };
    const bar = voiceHeard.length ? `<div class="muted s-heard">🎤 ${voiceQty > 1 ? `${esc(voiceQty)} × ` : ''}«${esc(voiceHeard[0].t)}» — المس المنتج الصحيح${vq.length > 1 ? ` · (+${vq.length - 1} بالانتظار)` : ''} <button class="btn" id="vskip" style="padding:2px 10px">تخطّي</button></div>`
      : vq.length ? `<button class="btn" id="pendgo" style="width:100%;margin:4px 0">🎤 ${vq.length} بالانتظار — المس للمراجعة</button>` : '';
    list.innerHTML = bar + (rows.length ? rows.map((p) => `
      <button class="res rs ${exact(p) ? 'exact' : ''}" data-id="${p.id}"><span class="rn"><b class="sku">${esc(p.sku)}</b>- ${esc(p.name)}${inCart(p)}</span>
        <span class="rv">${priceShort(p.sale_price)}${esc(cur)}</span>
        <span class="rc"><span class="ra">A${priceShort(p.purchase_price)}</span><span class="rq ${p.qty <= 0 ? 'neg' : ''}">Q${qtyStr(p.qty) || 0}</span></span></button>`).join('')
      : '<div class="muted s-none">لا نتائج</div>');
  }
  async function loadRows() {
    voiceHeard = [];
    try { rows = await eng.products.search(query, wide() ? 100 : 60); } catch { rows = []; }
    renderList();
  }
  list.addEventListener('pointerdown', (e) => { if (e.target.closest('.res') && document.activeElement === qIn) e.preventDefault(); });   // keep the keyboard open between two products
  list.addEventListener('click', (e) => {
    if (e.target.closest('#pendgo')) return showPending();
    if (e.target.closest('#vskip')) { vq.shift(); return vq.length ? showPending() : loadRows(); }
    const b = e.target.closest('.res');
    if (b) {
      const p = rows.find((r) => r.id === b.dataset.id), heard = voiceHeard;
      if (heard.length && p) {                                                       // a correction is remembered; then the next waiting phrase
        eng.products.voiceLearn(heard, p.id).catch(() => {});
        stat(voiceFromUndo ? 'pickU' : 'pick', { rank: rows.findIndex((r) => r.id === p.id) + 1, ms: performance.now() - voiceT0 });
        addProduct(p, voiceQty); vq.shift(); return vq.length ? showPending() : loadRows();
      }
      return addProduct(p);
    }
    if (!isNormal()) { normal = true; draw(); }
  });
  function addProduct(p, q = 1) {
    if (!p) return;
    const ex = cart.find((l) => l.kind === 'product' && l.productId === p.id);
    if (ex) ex.qty = String(Math.round((safe(() => M.parseQty(ex.qty || 0) / 1000, 0) + Number(q)) * 1000) / 1000);
    else cart.push({ kind: 'product', productId: p.id, sku: p.sku, name: p.name, qty: String(q), price: price4(p.sale_price) });
    normal = true; draw();
    cartEl.scrollTop = cartEl.scrollHeight;                                          // the newest line is always visible
    if (document.activeElement === qIn) qIn.select();                                // search stays open: type the next product
    else if (query) { query = ''; qIn.value = ''; loadRows(); }
  }

  // ---- voice. A whole spoken sentence = several items. Sure items -> cart (one undo for the sentence); doubtful ones -> queue, one tap each.
  function showPending() {
    const it = vq[0]; if (!it) return loadRows();
    rows = it.rows; voiceHeard = it.alts; voiceQty = it.qty; voiceT0 = it.t0; voiceFromUndo = !!it.undo;
    qIn.value = ''; query = ''; renderList();
  }
  const rowOf = (l) => (l.candidates.find((c) => c.id === l.product.id) || l.candidates[0]).row;
  function applySentence(parsed, t0) {
    const added = [], waiting = [];
    for (const l of parsed.lines) {
      const sure = l.confident && l.qty != null && !l.flags.includes('needs_price');
      const item = { rows: l.candidates.map((c) => c.row), alts: [{ t: l.text, c: 0.8 }], qty: Number(l.qty) || 1, t0 };
      if (!sure) { waiting.push(item); stat('listed'); continue; }
      const p = rowOf(l), had = cart.find((x) => x.kind === 'product' && x.productId === p.id);
      added.push({ p, had, prevQty: had?.qty, item });
      addProduct(p, Number(l.qty)); stat('auto', { ms: performance.now() - t0 });
    }
    if (added.length) {
      const one = added.length === 1 ? added[0] : null;
      showStrip({ ms: 5500, html: one ? `🎤 أُضيف: ${one.item.qty > 1 ? `${esc(one.item.qty)} × ` : ''}<b>${esc(one.p.name)}</b>` : `🎤 أُضيفت <b>${added.length}</b> أصناف`,
        actions: [{ label: '↩ تراجع', cls: 'gold', onClick: () => {
          for (const a of added.slice().reverse()) {
            if (a.had) a.had.qty = a.prevQty; else { const i = cart.findIndex((x) => x.kind === 'product' && x.productId === a.p.id); if (i >= 0) cart.splice(i, 1); }
            vq.unshift({ ...a.item, undo: true });                                   // wrong ones: pick the right ones from the guesses
          }
          stat('undo'); normal = true; draw(); showPending();
        } }] });
    }
    if (parsed.skipped.length) toast(`لم أفهم: «${parsed.skipped.join(' ')}»`, true, 3000);
    vq.push(...waiting);
    if (waiting.length) { if (voiceHeard.length) renderList(); else showPending(); }
  }
  async function onVoice(alts, t0 = performance.now()) {
    const heard = (alts[0]?.t || '').trim(), digits = heard.replace(/[\s٠-٩]/g, (c) => (c === ' ' ? '' : String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))));
    if (/^\d+$/.test(digits)) { qIn.value = digits; query = digits; return loadRows(); }                       // a spoken code
    let parsed = null; try { parsed = await eng.products.voiceSale(alts); } catch { /* fall back to the single-product search below */ }
    if (parsed?.lines.length) return applySentence(parsed, t0);
    let r; try { r = await eng.products.voice(alts, wide() ? 8 : 6); } catch { r = { items: [] }; }
    if (!r.items.length) { stat('none'); return toast(`لا نتيجة لـ «${heard}»`, true, 2200); }
    stat('listed'); vq.push({ rows: r.items.map((x) => x.product), alts: r.alts, qty: Number(r.qty) || 1, t0 });
    if (voiceHeard.length) renderList(); else showPending();
  }
  bindMic($('#mic'), onVoice, () => app.cfg?.voice_lang, () => app.cfg?.voice_open !== false);
  app.__onVoice = onVoice;                                                                // for tests and for a future wake-word button

  // ---- search: number or name
  let t;
  qIn.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { query = qIn.value.trim(); loadRows(); }, 120); });
  qIn.enterKeyHint = 'go';
  qIn.addEventListener('focus', () => { if (!isNormal()) { normal = true; draw(); } setTimeout(() => qIn.select(), 0); });
  qIn.addEventListener('keydown', async (e) => {                                          // Enter: add the exact match (number or name), or the only result
    if (e.key !== 'Enter') return;
    e.preventDefault(); clearTimeout(t); query = qIn.value.trim();
    await loadRows();
    const q = query.toLowerCase();
    const hit = rows.find((p) => (/^\d+$/.test(q) ? p.sku === q : p.name.toLowerCase() === q)) || (rows.length === 1 ? rows[0] : null);
    if (hit) addProduct(hit); else if (!rows.length) toast('لا نتائج', true, 1200);
  });
  $('#toQuick').onclick = () => app.go('calc');                                           // only offered while the cart is empty: the quick sale = the calculator
  $('#hdrBack').onclick = async () => { if (cart.length && !(await confirmBox('السلة غير فارغة', 'الخروج دون حفظ؟', 'خروج', 'بقاء'))) return; app.go('home'); };
  $('#ext').onclick = () => openExternal(app, (v) => { normal = true; cart.push({ kind: 'ext', name: v.name, qty: v.qty, price: v.price, cost: v.cost }); draw(); cartEl.scrollTop = cartEl.scrollHeight; loadRows(); });

  // ---- hold / recall (3 at most)
  const paintHeld = async () => { const h = await heldLabel(app); $('#recallb').textContent = h.text; $('#recallb').disabled = !h.n; };
  $('#holdb').onclick = async () => {
    if (busy || !cart.length) return;
    if (await holdCart(app, cart, cartTotal())) { cart = []; quick = ''; normal = true; query = ''; qIn.value = ''; loadRows(); draw(); paintHeld(); }
  };
  $('#recallb').onclick = async () => {
    if (cart.length) return toast('علّق الفاتورة الحالية أو أفرغها أولاً', true, 3000);
    const lines = await pickHeld(app);
    if (lines?.length) { cart = lines; normal = true; draw(); }
    paintHeld();
  };
  paintHeld();

  // ---- pay: one window for every sale
  const onPay = async () => {
    if (busy || total() <= 0) return;
    if (!cart.length) return payQuick();
    const w = await payWindow(app, { total: cartTotal() });
    if (w) confirmSale(w);
  };
  $('#pay').onclick = onPay;
  async function payQuick() {
    const w = await payWindow(app, { total: quickCents(), canDebt: false });
    if (!w) return;
    busy = true; refreshTotals();
    try {
      const r = await app.withApproval(() => eng.quickSale(quick, w.customer));
      showStrip({ ms: 3500, html: `✔ ${esc(r.invoice.invoice_no)} · <b>${money(r.invoice.total)}</b>` }); quick = '';
      afterSale(app, r, w.act);
    } catch (e) { toast(errText(e), true, 3500); }
    busy = false; draw();
  }
  async function confirmSale(w, allowBelowCost = false) {
    const input = { paid: w.paid, allowBelowCost,
      lines: cart.map((l) => (l.kind === 'product' ? { productId: l.productId, qty: l.qty, price: l.price } : { external: { name: l.name, cost: l.cost, price: l.price, qty: l.qty } })) };
    if (w.customer) input.customer = w.customer;
    busy = true; refreshTotals();
    try {
      const r = await app.withApproval(() => eng.sale(input));                              // a sensitive action asks for the manager's code, then goes on
      const msg = w.act === 'ok' ? { invoice_id: r.invoice.id } : null;
      cart = []; quick = ''; query = ''; qIn.value = ''; normal = true; loadRows();
      busy = false; draw();
      done(r, msg);
      afterSale(app, r, w.act);
    } catch (e) {
      busy = false; refreshTotals();
      if (e.code === 'BELOW_COST') {
        const names = e.details.items.map((i) => i.name).join('، ');
        if (await confirmBox('بيع بأقل من التكلفة', `${names} — هل تريد المتابعة؟`)) return confirmSale(w, true);
        return;
      }
      toast(errText(e), true, 3500);
    }
  }
  function done(r, msg) {
    const notes = r.warnings.filter((w) => w.type === 'NEGATIVE_STOCK').map((w) => `⚠ مخزون سالب: ${esc(w.name)}`).join(' · ');
    const first = r.change ? `الباقي للزبون <b>${money(r.change)}</b>` : r.invoice.credit_amount ? `دين <b>${money(r.invoice.credit_amount)}</b>` : `✔ <b>${money(r.invoice.total)}</b>`;
    showStrip({ warn: !!notes, ms: 20000, html: `${esc(r.invoice.invoice_no)} · ${first}${notes ? `<br>${notes}` : ''}`,
      actions: msg ? [{ label: 'واتساب', cls: 'gold', onClick: () => sendWa(app, 'invoice', msg.invoice_id) }] : [] });
  }

  draw();
  loadRows();
}
