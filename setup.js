import { mount, $ } from '../kit/dom.js';
import { toast } from '../kit/toast.js';
import { errText } from '../kit/errors.js';

// First launch: the owner creates his password.
export function renderSetup(app) {
  mount(`<div class="screen"><div class="center">
    <img src="assets/logo.png" alt=""><h2 style="margin:0;color:var(--gold)">الإعداد الأول</h2>
    <div class="muted">أنشئ كلمة مرور المالك (4 أحرف على الأقل). احتفظ بها: لا توجد طريقة لاسترجاعها.</div>
    <input id="name" class="inp" placeholder="اسمك" style="max-width:300px">
    <input id="c1" class="inp secret" type="text" placeholder="كلمة المرور" style="max-width:300px">
    <input id="c2" class="inp secret" type="text" placeholder="أعد كلمة المرور" style="max-width:300px">
    <div class="err" id="err"></div>
    <button class="btn gold big" id="go" style="min-width:200px">إنشاء</button>
  ${app.sync.configured ? '<button class="btn" id="link" style="min-width:200px">ربط بجهاز رئيسي</button>' : ''}</div></div>`);
  $('#link')?.addEventListener('click', () => app.go('linkdevice'));
  $('#go').onclick = async () => {
    if ($('#c1').value !== $('#c2').value) { $('#err').textContent = 'كلمتا المرور غير متطابقتين'; return; }
    try {
      await app.startSession(await app.auth.setupOwner({ name: $('#name').value.trim() || 'المالك', code: $('#c1').value }));
      toast('مرحباً');
    } catch (e) { $('#err').textContent = errText(e); }
  };
}
