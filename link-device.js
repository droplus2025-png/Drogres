import { mount, $ } from '../kit/dom.js';
import { confirmBox } from '../kit/modal.js';
import { errText } from '../kit/errors.js';
import { NOTICE_KEY } from '../../app/notice.js';

// Login screen -> "link this device to the main device". The invitation is checked BEFORE anything is erased.
export function renderLinkDevice(app) {
  const d = app.store.export();
  const has = d.invoices.length + d.products.length + d.customers.length + d.suppliers.length;
  mount(`<div class="screen"><div class="center">
    <img src="assets/logo.png" alt=""><h2 style="margin:0;color:var(--gold)">ربط هذا الجهاز بالجهاز الرئيسي</h2>
    <div class="err" style="max-width:340px">⚠ سيتم مسح كل ما في هذا الجهاز (المنتجات، المخزون، الفواتير، الصندوق، الديون، الحسابات) واعتماد بيانات الجهاز الرئيسي بدلاً منها.</div>
    <div class="muted">أدخل رمز الربط الظاهر في الجهاز الرئيسي (الإدارة ← الأجهزة ← رمز ربط جديد)</div>
    <input id="code" class="inp" dir="ltr" placeholder="XXXX-XXXX-XXXX" style="text-align:center;max-width:300px">
    <div class="err" id="err"></div>
    <button class="btn gold big" id="go" style="min-width:200px">ربط ومسح بيانات هذا الجهاز</button>
    <button class="btn" id="back" style="min-width:200px">رجوع</button></div></div>`);
  $('#back').onclick = () => app.go('login');
  $('#go').onclick = async () => {
    const code = $('#code').value;
    if (!code.trim()) { $('#err').textContent = 'أدخل رمز الربط'; return; }
    const ok = await confirmBox('مسح بيانات هذا الجهاز', has ? `سيُحذف نهائياً: ${d.products.length} منتج و ${d.invoices.length} فاتورة وكل ما عليه. هل أنت متأكد؟` : 'سيُربط هذا الجهاز بالجهاز الرئيسي ويحمّل بياناته. متابعة؟', 'ربط ومسح', 'إلغاء');
    if (!ok) return;
    $('#go').disabled = true; $('#err').textContent = 'جاري التحقق من الرمز وتحميل البيانات…';
    try {
      await app.sync.linkSecondary(code);
      sessionStorage.setItem(NOTICE_KEY, 'تم ربط الجهاز واعتماد بيانات الجهاز الرئيسي');
      location.reload();
    } catch (e) {
      if (await app.sync.isAdopting()) { sessionStorage.setItem(NOTICE_KEY, 'سيكتمل تحميل البيانات تلقائياً عند توفر الاتصال'); return location.reload(); }
      $('#go').disabled = false; $('#err').textContent = `${errText(e)} — لم يُمسح شيء من هذا الجهاز`;
    }
  };
}

// Shown while a secondary device is still downloading the main device's data.
export function renderAdopting(app) {
  mount(`<div class="screen"><div class="center"><img src="assets/logo.png" alt=""><div class="muted" style="text-align:center">جاري تحميل بيانات الجهاز الرئيسي…<br>تأكد من الاتصال بالإنترنت</div></div></div>`);
  const t = setInterval(async () => { await app.sync.syncNow(); if (!(await app.sync.isAdopting())) { clearInterval(t); location.reload(); } }, 4000);
  app.sync.syncNow();
}
