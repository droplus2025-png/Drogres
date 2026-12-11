// Owner's cards: shop settings (identity, numbers, voice and sound, categories, invoice look) and backup / restore / resets.
import { $, $$, esc } from '../kit/dom.js';
import { openModal, confirmBox } from '../kit/modal.js';
import { toast } from '../kit/toast.js';
import { errText } from '../kit/errors.js';
import { fmtWhen } from '../kit/format.js';
import { beep } from '../kit/sound.js';

// ---------------------------------------------------------------- settings: every field saves by itself when it loses focus / changes
const TEXT = [['store_name', 'اسم المحل'], ['store_phone', 'هاتف المحل'], ['store_address', 'عنوان المحل'], ['thanks_text', 'عبارة الشكر في الفاتورة']];
const NUMS = [['currency', 'العملة', 'text'], ['wa_country_code', 'مفتاح الدولة لواتساب (212)', 'text'], ['timezone', 'المنطقة الزمنية', 'text'],
  ['quick_sale_profit_pct', 'نسبة الربح المقدَّرة للبيع السريع %', 'num'], ['low_stock_threshold', 'حد تنبيه نفاد المخزون', 'num']];
const SWITCH = [['voice_search', '🎤 زر البحث الصوتي في شاشة البيع'], ['voice_open', '🎤 الميكروفون المفتوح (يسمع الطلب كاملاً)'], ['sale_beep', '🔊 صوت الأزرار (نقرة، ونقرتان عند الدفع)'], ['hide_empty', 'إخفاء المنتجات غير الموجودة في المحل']];
const SELECT = [['voice_lang', 'لغة الميكروفون', [['ar-MA', 'الدارجة (عربي)'], ['fr-FR', 'الفرنسية']]], ['name_lang', 'لغة أسماء منتجات القاموس', [['fr', 'الفرنسية'], ['ar', 'العربية']]],
  ['letters_layout', 'حروف لوحة الحاسوب', [['latin', 'لاتينية'], ['ar', 'عربية']]]];
const TPL = [['show_phone', 'إظهار هاتف المحل'], ['show_address', 'إظهار العنوان'], ['show_customer', 'إظهار اسم الزبون'], ['bold_total', 'إبراز المبلغ الإجمالي']];

export async function renderSettingsCard(app, el) {
  const eng = app.engine, c = await eng.settings.get();
  const save = async (key, value, back) => {
    try { await eng.settings.set(key, value); await app.refreshCfg(); toast('تم الحفظ', false, 900); if (key === 'sale_beep' && value) beep(); }
    catch (e) { toast(errText(e), true, 3500); back?.(); }
  };
  el.innerHTML = `<div class="grp" style="margin-top:0">إعدادات المحل</div>
    ${TEXT.map(([k, l]) => `<div class="lbl">${l}</div><input class="inp" data-t="${k}" value="${esc(c[k])}">`).join('')}
    ${NUMS.map(([k, l, ty]) => `<div class="lbl">${l}</div><input class="inp" data-n="${k}" data-ty="${ty}" dir="ltr" inputmode="${ty === 'num' ? 'decimal' : 'text'}" value="${esc(c[k])}">`).join('')}
    <div class="grp">الصوت واللغة</div>
    ${SELECT.map(([k, l, o]) => `<div class="sw"><span>${l}</span><select class="inp" style="width:auto" data-s="${k}">${o.map(([v, t]) => `<option value="${v}" ${c[k] === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div>`).join('')}
    ${SWITCH.map(([k, l]) => `<label class="sw"><span>${l}</span><input type="checkbox" data-c="${k}" ${c[k] ? 'checked' : ''}></label>`).join('')}
    <div class="grp">أسماء الأصناف (الرقم الأول من كود المنتج)</div>
    ${Object.keys(c.categories).sort().map((d) => `<div class="sw"><span style="font-weight:800;color:var(--gold)">${d}</span><input class="inp" style="flex:1" maxlength="30" data-cat="${d}" value="${esc(c.categories[d])}"></div>`).join('')}
    <div class="grp">شكل الفاتورة المرسلة</div>
    ${TPL.map(([k, l]) => `<label class="sw"><span>${l}</span><input type="checkbox" data-tpl="${k}" ${c.invoice_template[k] ? 'checked' : ''}></label>`).join('')}`;
  $$('[data-t]', el).forEach((i) => i.addEventListener('change', () => save(i.dataset.t, i.value.trim(), () => { i.value = c[i.dataset.t]; })));
  $$('[data-n]', el).forEach((i) => i.addEventListener('change', () => {
    const v = i.value.trim(), key = i.dataset.n;
    save(key, i.dataset.ty === 'num' ? Number(v.replace(',', '.')) : v, () => { i.value = c[key]; });
  }));
  $$('[data-s]', el).forEach((i) => i.addEventListener('change', () => save(i.dataset.s, i.value)));
  $$('[data-c]', el).forEach((i) => i.addEventListener('change', () => save(i.dataset.c, i.checked)));
  $$('[data-cat]', el).forEach((i) => i.addEventListener('change', async () => {
    const cats = { ...(await eng.settings.get()).categories, [i.dataset.cat]: i.value.trim() };
    save('categories', cats);
  }));
  $$('[data-tpl]', el).forEach((i) => i.addEventListener('change', async () => {
    const t = (await eng.settings.get()).invoice_template;
    save('invoice_template', { ...t, [i.dataset.tpl]: i.checked });
  }));
}

// ---------------------------------------------------------------- backup, restore and resets (the data lives on this device)
const download = (file) => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(file)], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `drogres-backup-${new Date().toISOString().slice(0, 10)}.json` });
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
};

export async function renderBackupCard(app, el) {
  const eng = app.engine, last = await eng.admin.lastBackupAt();
  el.innerHTML = `<div class="grp" style="margin-top:0">النسخ الاحتياطي</div>
    <div class="muted" style="margin-bottom:8px">بياناتك محفوظة على هذا الجهاز. احفظ نسخة في ملف وضعها في مكان آمن (واتساب لنفسك، بريدك، فلاشة).</div>
    <div class="kv"><span>آخر نسخة</span><b>${last ? fmtWhen(last) : 'لا توجد'}</b></div>
    <div class="row" style="margin-top:8px"><button class="btn gold" id="bkSave" style="flex:1">حفظ نسخة الآن</button><button class="btn" id="bkLoad" style="flex:1">استرجاع من ملف</button></div>
    <input type="file" id="bkFile" accept=".json,application/json" hidden>
    <div class="grp">تصفير (للتجربة)</div>
    <div class="muted" style="font-size:.8rem;margin-bottom:6px">من الجهاز الرئيسي فقط. يُنصح بحفظ نسخة قبله.</div>
    <div class="row"><button class="btn red" id="rsOps" style="flex:1">تصفير العمليات</button><button class="btn red" id="rsStock" style="flex:1">تصفير المخزون</button></div>`;
  $('#bkSave', el).onclick = async () => { try { download(await eng.admin.backup()); toast('تم حفظ النسخة'); renderBackupCard(app, el); } catch (e) { toast(errText(e), true, 3500); } };
  $('#bkLoad', el).onclick = () => $('#bkFile', el).click();
  $('#bkFile', el).onchange = async (ev) => {
    const f = ev.target.files[0]; ev.target.value = ''; if (!f) return;
    let file, v;
    try { file = JSON.parse(await f.text()); v = await eng.admin.verifyBackup(file); } catch (e) { return toast(e instanceof SyntaxError ? errText({ code: 'BAD_BACKUP' }) : errText(e), true, 4000); }
    if (!v.ok) return toast(errText({ code: 'BACKUP_CORRUPT' }), true, 4500);
    const k = v.counts;
    if (!(await confirmBox('استرجاع نسخة', `الملف سليم ✓ (${fmtWhen(v.exported_at)}): ${k.products} منتج، ${k.invoices} فاتورة، ${k.customers} زبون. سيُستبدل كل ما في هذا الجهاز بمحتوى الملف، ثم تعيد الدخول.`, 'استرجاع', 'إلغاء'))) return;
    try { await eng.admin.restoreBackup(file); await app.sync?.noteBigChange?.().catch(() => {}); toast('تم الاسترجاع، أعد الدخول', false, 3500); app.logout(); } catch (e) { toast(errText(e), true, 4000); }
  };
  const reset = (id, title, text, run) => ($(id, el).onclick = () => openModal({ title, html: `<div>${esc(text)}</div><div class="lbl">اكتب كلمة «تصفير» للمتابعة</div><input id="w" class="inp"><div class="err" id="e"></div>`,
    buttons: [{ label: 'إلغاء' }, { label: 'تصفير', cls: 'red', onClick: async (_c, m) => {
      if (m.querySelector('#w').value.trim() !== 'تصفير') { m.querySelector('#e').textContent = 'اكتب الكلمة كما هي'; return false; }
      try { await run(); await app.sync?.noteBigChange?.().catch(() => {}); toast('تم التصفير'); renderBackupCard(app, el); } catch (e) { m.querySelector('#e').textContent = errText(e); return false; }
    } }] }));
  reset('#rsOps', 'تصفير العمليات', 'تُمحى الفواتير والزبناء والموردون والصندوق والديون. تبقى المنتجات وكمياتها وأسعار شرائها.', () => eng.admin.resetOperations());
  reset('#rsStock', 'تصفير المخزون', 'تصبح كل الكميات والأسعار 0. يبقى القاموس (الأسماء والأكواد والمرادفات). يُرفض إن وُجدت فواتير.', () => eng.admin.resetStock());
}
