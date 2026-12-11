// Stock screen: products grouped by category, LTR table (code | product | purchase | sale | quantity).
// The owner taps a row to edit quantity, prices, number, name and synonyms. A row with 0 in number / purchase / sale / quantity is RED.
import { mount, $, $$, esc } from '../kit/dom.js';
import { header } from '../kit/header.js';
import { toast } from '../kit/toast.js';
import { errText } from '../kit/errors.js';
import { openModal, confirmBox } from '../kit/modal.js';
import { price4, qtyStr, priceShort } from '../kit/format.js';
import { bindMic, voiceSupported } from '../kit/mic.js';
import { catOf } from '../../core/catalog/products.js';
import { openProductForm } from '../flows/product-form.js';
import { openClean, openPasteDictionary, openTrash, openPasteProducts, exportCsv } from '../flows/stock-tools.js';

export async function renderStock(app) {
  const eng = app.engine, can = app.session.permissions;
  const editable = can.manage_stock || can.edit_purchase_price || can.edit_sale_price;
  const mic = app.cfg?.voice_search !== false && voiceSupported() ? '<button type="button" class="s-mic" id="qmic" title="بحث صوتي">🎤</button>' : '';
  mount(`<div class="screen">${header('المنتجات')}<div class="body">
    <div class="sbox"><input id="q" class="inp" placeholder="🔍 بحث: اسم المنتج أو رقمه">${mic}</div>
    <div class="row">${can.add_product ? '<button class="btn gold" id="add" style="flex:1">+ إضافة</button>' : ''}
      ${can.manage_stock ? '<button class="btn" id="paste" style="flex:1">لصق من Excel</button><button class="btn" id="csv" style="flex:1">⬇ تصدير CSV</button><button class="btn" id="pastesyn" style="flex:1">📖 لصق القاموس</button><button class="btn" id="clean" style="flex:1">🧹 غير الموجودة</button>' : ''}</div>
    <div class="muted" id="count"></div>
    <div id="list" style="overflow:auto;flex:1;min-height:0"></div>${can.manage_stock ? '<button class="btn" id="trash">المنتجات المحذوفة</button>' : ''}</div></div>`);
  $('#hdrBack').onclick = () => app.go('home');

  const isBad = (p) => !p.sku || !p.purchase_price || !p.sale_price || !p.qty || p.qty < 0;      // 0 in any of the four cells (or negative stock)
  const catName = (d) => (app.cfg.categories || {})[d] || '';
  const folded = (app.stockFolded ||= new Set());
  let syn = {};                                                                            // { productId: [synonyms] }
  let voiceIds = null;                                                                     // after a voice search: only these products are shown

  async function load() {
    const all = await eng.products.search(voiceIds ? '' : $('#q').value.trim(), 1500);
    const rows = voiceIds ? all.filter((p) => voiceIds.has(p.id)) : all;
    syn = await eng.products.allSynonyms().catch(() => ({}));
    const hidden = app.cfg?.hide_empty ? await eng.products.emptyCount().catch(() => 0) : 0;
    const bad = rows.filter(isBad).length;
    $('#count').innerHTML = `${rows.length} منتج${rows.length === 1500 ? ' (أول 1500)' : ''}${bad ? ` · <span style="color:var(--red)">${bad} سطر بقيمة صفر</span>` : ''}${hidden ? ` · <span class="muted">${hidden} مخفي</span>` : ''}${editable ? ' · المس سطراً لتعديله' : ' · المس سطراً لإضافة مرادفات'}`;
    const groups = new Map(); rows.forEach((p) => { const d = catOf(p.sku); if (!groups.has(d)) groups.set(d, []); groups.get(d).push(p); });
    const head = '<div class="trow h" style="direction:ltr"><div>الكود</div><div>المنتج</div><div class="num">شراء</div><div class="num">بيع</div><div class="num">الكمية</div></div>';
    const line = (p) => `<button class="trow ${isBad(p) ? 'bad' : ''}" data-id="${p.id}" style="direction:ltr">
        <div class="c0" style="font-weight:800">${p.sku}</div><div class="n" dir="auto">${esc(p.name)}${syn[p.id]?.length > 1 ? ` <span class="muted" style="font-size:.7rem">🎤${syn[p.id].length - 1}</span>` : ''}</div>
        <div class="num ${!p.purchase_price ? 'z' : ''}">${priceShort(p.purchase_price)}</div><div class="num ${!p.sale_price ? 'z' : ''}">${priceShort(p.sale_price)}</div>
        <div class="num ${p.qty <= 0 ? 'z' : ''}">${qtyStr(p.qty) || 0}</div></button>`;
    $('#list').innerHTML = [...groups].map(([d, ps]) => {
      const nb = ps.filter(isBad).length, open = !folded.has(d);
      return `<div class="cat-h" data-d="${d}" style="direction:ltr"><span>${open ? '▾' : '▸'}</span><b>${d}</b><span class="cn">${esc(catName(d) || 'بدون اسم')}</span><span class="cc">${ps.length}${nb ? ` · <i style="color:var(--red)">${nb}</i>` : ''}</span></div>${open ? head + ps.map(line).join('') : ''}`;
    }).join('') || '<div class="muted">لا منتجات بعد</div>';
    $$('#list .cat-h').forEach((h) => h.addEventListener('click', () => { const d = h.dataset.d; folded.has(d) ? folded.delete(d) : folded.add(d); load(); }));
    $$('#list .trow:not(.h)').forEach((r) => r.addEventListener('click', () => { const p = rows.find((x) => x.id === r.dataset.id); return editable ? edit(p) : synOnly(p); }));
    nextStep(rows, bad);
  }
  // the program points to the next step (pulsing target)
  function nextStep(rows, bad) {
    $$('.next').forEach((x) => x.classList.remove('next'));
    const searching = !!$('#q').value.trim();
    let target = null;
    if (!rows.length && !searching) target = '#add'; else if (rows.length && bad && editable) target = '#list .trow.bad';
    const el = target && document.querySelector(target); if (el) el.classList.add('next');
  }
  let t; $('#q').addEventListener('input', () => { voiceIds = null; clearTimeout(t); t = setTimeout(load, 120); });
  // microphone inside the search box: the products that sound like what was said
  bindMic($('#qmic'), async (alts) => {
    let r; try { r = await eng.products.voice(alts, 8); } catch { r = { items: [] }; }
    const heard = (alts[0]?.t || '').trim();
    if (!r.items.length) return toast(`لا نتيجة لـ «${heard}»`, true, 2200);
    voiceIds = new Set(r.items.map((x) => x.product.id)); $('#q').value = `🎤 ${r.alts?.[0]?.t || heard}`; load();
  }, () => app.cfg?.voice_lang, () => false);

  // ---- edit one product (owner): name, number, prices, quantity, synonyms. Every change is journaled.
  function edit(p) {
    openModal({
      title: `تعديل المنتج · ${p.sku}`, tall: true,
      html: `<div class="lbl">اسم المنتج</div><input id="n" class="inp" value="${esc(p.name)}">
        <div class="row"><div style="flex:1"><div class="lbl">الصنف (رقم المنتج يقترحه البرنامج)</div><input id="s" class="inp" inputmode="numeric" maxlength="1" dir="ltr" value="${catOf(p.sku)}" ${can.manage_stock ? '' : 'disabled'}><div class="muted" id="cpv" dir="ltr" style="font-size:.85rem;margin-top:2px">${p.sku}</div></div>
          <div style="flex:1"><div class="lbl">الكمية</div><input id="q" class="inp" inputmode="decimal" value="${qtyStr(p.qty) || 0}" ${can.manage_stock ? '' : 'disabled'}></div></div>
        <div class="row"><div style="flex:1"><div class="lbl">سعر الشراء</div><input id="pa" class="inp" inputmode="decimal" value="${price4(p.purchase_price) || 0}" ${can.edit_purchase_price ? '' : 'disabled'}></div>
          <div style="flex:1"><div class="lbl">سعر البيع</div><input id="pv" class="inp" inputmode="decimal" value="${price4(p.sale_price) || 0}" ${can.edit_sale_price ? '' : 'disabled'}></div></div>
        ${synBlock(syn[p.id])}<div class="err" id="err"></div>`,
      buttons: [{ label: 'إلغاء' },
        ...(can.manage_stock ? [{ label: 'حذف', cls: 'red', onClick: async (_c, m) => {
          if (!(await confirmBox('حذف المنتج', `حذف «${p.name}»؟ يبقى رقمه محجوزاً ولا يُعطى لمنتج آخر.`, 'حذف', 'إلغاء'))) return false;
          try { await eng.products.remove(p.id); toast('تم الحذف'); load(); } catch (e) { m.querySelector('#err').textContent = errText(e); return false; }
        } }] : []),
        { label: 'حفظ', cls: 'gold', onClick: async (_c, m) => {
          const v = (id) => m.querySelector(id).value.trim();
          try {
            const patch = {};
            if (v('#n') !== p.name) patch.name = v('#n');
            if (can.manage_stock && v('#s') !== catOf(p.sku)) {                          // only the category is asked: the number is the smallest free one of that category
              if (!/^[0-9]$/.test(v('#s'))) throw Object.assign(new Error('BAD_CATEGORY'), { code: 'BAD_CATEGORY' });
              patch.sku = await eng.products.nextCode(v('#s'));
            }
            if (can.edit_purchase_price && v('#pa') !== (price4(p.purchase_price) || '0')) patch.purchasePrice = v('#pa');
            if (can.edit_sale_price && v('#pv') !== (price4(p.sale_price) || '0')) patch.salePrice = v('#pv');
            if (Object.keys(patch).length) await app.withApproval(() => eng.products.update(p.id, patch));        // a price change may need the manager's code
            if (can.manage_stock && v('#q') !== (qtyStr(p.qty) || '0')) await eng.products.setQty(p.id, v('#q'));
            if (v('#syn') !== (syn[p.id] || []).join(' - ')) await eng.products.setSynonyms(p.id, v('#syn'));
            toast('تم الحفظ'); load();
          } catch (e) { m.querySelector('#err').textContent = errText(e) + (e.details?.sku ? ` (رقم ${e.details.sku})` : ''); return false; }
        } }],
      onOpen: (m) => {
        m.querySelectorAll('input').forEach((i) => i.addEventListener('focus', () => i.select())); bindSynMic(m);
        const s = m.querySelector('#s'), pv = m.querySelector('#cpv');                // the code that the category will give, shown while typing
        s.addEventListener('input', async () => {
          const c = s.value.trim();
          if (!/^[0-9]$/.test(c)) { pv.textContent = ''; return; }
          pv.textContent = c === catOf(p.sku) ? p.sku : await eng.products.nextCode(c).catch(() => '');
        });
      },
    });
  }

  // ---- synonyms: what the sellers really say (جبص = جبس = كبس). Typed or dictated; separated by - or a new line; "مسمار 5/6/7" = three words.
  const synBlock = (list = []) => `<div class="lbl">المرادفات (الأول هو اسم المنتج، ثم ما ينطقه البائع)</div>
    <textarea id="syn" class="inp" rows="3" dir="auto" placeholder="جبص - جبس - كبس">${esc(list.join(' - '))}</textarea>
    ${app.cfg?.voice_search !== false && voiceSupported() ? '<div class="row" style="align-items:center;gap:8px"><button type="button" class="s-mic" id="synmic">🎤</button><span class="muted" style="font-size:.8rem">اضغط وانطق كلمة، فتُضاف إلى القائمة</span></div>' : ''}`;
  function bindSynMic(m) {
    const ta = m.querySelector('#syn');
    bindMic(m.querySelector('#synmic'), (alts) => { const w = (alts[0]?.t || '').trim(); if (w) ta.value = ta.value.trim() ? `${ta.value.trim()} - ${w}` : w; }, () => app.cfg?.voice_lang, () => false);
  }
  // an employee (no right to edit the product) can still teach the program new words
  function synOnly(p) {
    openModal({ title: `مرادفات · ${p.name}`, tall: true, html: `${synBlock(syn[p.id])}<div class="err" id="err"></div>`,
      buttons: [{ label: 'إلغاء' }, { label: 'حفظ', cls: 'gold', onClick: async (_c, m) => {
        try { await eng.products.setSynonyms(p.id, m.querySelector('#syn').value); toast('تم الحفظ'); load(); }
        catch (e) { m.querySelector('#err').textContent = errText(e); return false; }
      } }],
      onOpen: (m) => bindSynMic(m) });
  }

  $('#add')?.addEventListener('click', () => openProductForm(app, { onDone: load }));
  $('#paste')?.addEventListener('click', () => openPasteProducts(app, load));
  $('#pastesyn')?.addEventListener('click', () => openPasteDictionary(app, load));
  $('#clean')?.addEventListener('click', () => openClean(app, load));
  $('#trash')?.addEventListener('click', () => openTrash(app, load));
  $('#csv')?.addEventListener('click', () => exportCsv(app));
  load();
}
