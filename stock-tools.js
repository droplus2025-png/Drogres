// The owner's stock tools: products that do not exist in this shop, dictionary import, deleted products, Excel paste, CSV export.
import { esc } from '../kit/dom.js';
import { openModal, confirmBox } from '../kit/modal.js';
import { toast } from '../kit/toast.js';
import { errText } from '../kit/errors.js';

const lineCount = (ta, cnt) => ta.addEventListener('input', () => { const n = ta.value.split('\n').filter((l) => l.trim()).length; cnt.textContent = n ? `${n} سطر` : ''; });

// products with quantity 0 and both prices 0 (e.g. dictionary products this shop does not sell): hide them, or delete them (their codes stay reserved)
export async function openClean(app, reload) {
  const eng = app.engine, n = await eng.products.emptyCount();
  openModal({
    title: 'المنتجات غير الموجودة في محلك', tall: true,
    html: `<div class="muted" style="font-size:.9rem">هي المنتجات التي كميتها وسعراها صفر (مثل منتجات القاموس التي لا تبيعها).<br>عددها الآن: <b>${n}</b></div>
      <label class="sw"><span>إخفاؤها (من المخزون والبيع والبحث الصوتي)</span><input type="checkbox" id="hideE" ${app.cfg?.hide_empty ? 'checked' : ''}></label>
      <div class="muted" style="font-size:.8rem">الإخفاء لا يحذف شيئاً، وأي منتج تضع له سعراً أو كمية يظهر من جديد. أطفئه عندما تريد إكمال الجرد.</div><div class="err" id="err"></div>`,
    buttons: [{ label: 'إغلاق' }, ...(n ? [{ label: `حذف ${n} منتج`, cls: 'red', onClick: async (_c, m) => {
      if (!(await confirmBox('حذف المنتجات غير الموجودة', `حذف ${n} منتج كميتها وسعراها صفر؟ تبقى أرقامها محجوزة، ويمكن استرجاعها من «المنتجات المحذوفة».`, 'حذف', 'إلغاء'))) return false;
      try { const r = await eng.products.removeEmpty(); toast(`حُذف ${r.removed} منتج`); reload(); } catch (e) { m.querySelector('#err').textContent = errText(e); return false; }
    } }] : [])],
    onOpen: (m) => m.querySelector('#hideE').addEventListener('change', async (e) => {
      try { await eng.settings.set('hide_empty', e.target.checked); app.cfg.hide_empty = e.target.checked; reload(); }
      catch (er) { e.target.checked = !e.target.checked; m.querySelector('#err').textContent = errText(er); }
    }),
  });
}

// paste the dictionary table (2 columns from Excel: product name <- synonyms). Words are added, nothing is erased.
export function openPasteDictionary(app, reload) {
  openModal({
    title: 'لصق القاموس', tall: true,
    html: `<div class="muted" style="font-size:.85rem">الصق عمودين من Excel: الاسم (كما في المخزون) ← المرادفات.<br>الفاصل بين المرادفات: - أو فاصلة. و«مسمار 5/6/7» تصبح ثلاث كلمات.</div>
      <textarea id="ta" class="inp" rows="9" dir="auto" placeholder="الصق هنا…"></textarea><div class="muted" id="cnt" style="font-size:.8rem"></div><div class="err" id="err"></div>`,
    buttons: [{ label: 'إلغاء' }, { label: 'استيراد', cls: 'gold', onClick: async (_c, m) => {
      const rows = [];
      for (const line of m.querySelector('#ta').value.split('\n')) {
        const c = line.replace(/\r/g, '').split(/\t|;/).map((x) => x.trim());
        if (!c[0] || !c[1] || c[1] === 'المرادفات') continue;                                  // empty synonyms / header line
        rows.push({ name: c[0], synonyms: c.slice(1).join(' - ') });
      }
      if (!rows.length) { m.querySelector('#err').textContent = 'الصق جدول الاسم والمرادفات أولاً'; return false; }
      try {
        const r = await app.engine.products.importSynonyms(rows);
        toast(`حُدّث ${r.products} منتج · أُضيفت ${r.words} كلمة`, false, 3500); reload();
        if (r.missing.length) { m.querySelector('#err').textContent = `غير موجودة في المخزون (${r.missing.length}): ${r.missing.slice(0, 6).join('، ')}${r.missing.length > 6 ? '…' : ''}`; return false; }
      } catch (e) { m.querySelector('#err').textContent = errText(e); return false; }
    } }],
    onOpen: (m) => { lineCount(m.querySelector('#ta'), m.querySelector('#cnt')); m.querySelector('#ta').focus(); },
  });
}

// deleted products are never lost: their number stays reserved and they can be brought back
export async function openTrash(app, reload) {
  const rows = await app.engine.products.deleted();
  const { el } = openModal({ title: 'المنتجات المحذوفة', tall: true,
    html: rows.length ? rows.map((p) => `<div class="row" style="direction:ltr;align-items:center;gap:8px;margin:4px 0"><b>${p.sku}</b><span dir="auto" style="flex:1">${esc(p.name)}</span><button class="btn gold" data-id="${p.id}">استعادة</button></div>`).join('') + '<div class="err" id="err"></div>' : '<div class="muted">لا منتجات محذوفة</div>',
    buttons: [{ label: 'إغلاق' }] });
  el.querySelectorAll('button[data-id]').forEach((b) => b.addEventListener('click', async () => {
    try { await app.engine.products.restore(b.dataset.id); b.closest('.row').remove(); toast('تمت الاستعادة'); reload(); }
    catch (e) { const er = el.querySelector('#err'); if (er) er.textContent = errText(e); }
  }));
}

// Paste from Excel. ONE column (names only) is enough: the category is chosen here, prices and quantity are 0.
// Several columns still work: code ; name ; purchase price ; sale price ; quantity (a missing code takes the chosen category).
export function openPasteProducts(app, reload) {
  openModal({
    title: 'لصق من Excel', tall: true,
    html: `<div class="muted" style="font-size:.85rem">الصق عمود أسماء المنتجات فقط من Excel. سعر الشراء وسعر البيع والكمية = 0 تلقائياً، وتُعدَّل لاحقاً.<br>الأسطر الفارغة تُتجاهل، والمكرر يبقى مرة واحدة.</div>
      <div class="lbl">الصنف (إلزامي)</div>
      <select id="cat" class="inp"><option value="">— اختر الصنف —</option>${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<option value="${n}">${n}${(app.cfg?.categories || {})[n] ? ' · ' + esc(app.cfg.categories[n]) : ''}</option>`).join('')}</select>
      <textarea id="ta" class="inp" rows="7" dir="auto" placeholder="الصق هنا…"></textarea>
      <div class="muted" id="cnt" style="font-size:.8rem"></div><div class="err" id="err"></div>
      <div class="muted" style="font-size:.78rem">متقدم: يمكن لصق 5 أعمدة (الرقم ← المنتج ← الشراء ← البيع ← الكمية)، وملف التصدير يُعاد استيراده كما هو.</div>`,
    buttons: [{ label: 'إلغاء' }, { label: 'استيراد', cls: 'gold', onClick: async (_c, m) => {
      const cat = m.querySelector('#cat').value, rows = [];
      for (const line of m.querySelector('#ta').value.split('\n')) {
        const c = line.replace(/\r/g, '').split(/\t|;/).map((x) => x.trim());
        while (c.length > 1 && !c[c.length - 1]) c.pop();                                                                    // trailing empty cells
        if (!c[0] && !c[1]) continue;
        if (c.length === 1) { rows.push({ name: c[0], cat, purchasePrice: '0', salePrice: '0', qty: '0' }); continue; }       // names only
        if (!c[1]) continue;
        if (c[0] && !/^\d+$/.test(c[0])) continue;                                                                           // header line
        rows.push({ sku: c[0] || undefined, name: c[1], cat, purchasePrice: c[2] || '0', salePrice: c[3] || '0', qty: c[4] || '0' });
      }
      if (!rows.length) { m.querySelector('#err').textContent = 'الصق أسماء المنتجات أولاً'; return false; }
      if (!cat && rows.some((r) => !r.sku)) { m.querySelector('#err').textContent = 'اختر الصنف أولاً'; return false; }
      try { const r = await app.engine.products.import(rows); toast(`أُضيف ${r.created}${r.filled ? ` · عُبّئ ${r.filled}` : ''} · تُجوهل ${r.skipped.length}`, false, 3500); reload(); }
      catch (e) { m.querySelector('#err').textContent = errText(e); return false; }
    } }],
    onOpen: (m) => { lineCount(m.querySelector('#ta'), m.querySelector('#cnt')); m.querySelector('#ta').focus(); },
  });
}

// CSV for Excel (UTF-8 with BOM so Arabic names display correctly)
export async function exportCsv(app) {
  try {
    const csv = await app.engine.products.exportCsv();
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `stock-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    toast('تم تصدير المخزون');
  } catch (e) { toast(errText(e), true); }
}
