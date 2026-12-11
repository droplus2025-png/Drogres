import { mount, $ } from '../kit/dom.js';
import { toast } from '../kit/toast.js';
import { errText } from '../kit/errors.js';
import { openModal } from '../kit/modal.js';

export function renderLogin(app) {
  mount(`<div class="screen"><div class="center">
    <img src="assets/logo.png" alt="">
    <div class="lbl">كلمة المرور</div>
    <input id="code" class="inp secret" type="text" inputmode="text" style="text-align:center;max-width:300px" autofocus>
    <div class="err" id="err"></div>
    <button class="btn gold big" id="go" style="min-width:200px">دخول</button>
  ${app.sync.configured && !app.sync.role ? '<button class="btn" id="link" style="min-width:200px">ربط بجهاز رئيسي</button>' : ''}</div></div>`);
  $('#link')?.addEventListener('click', () => app.go('linkdevice'));
  const submit = async () => {
    try { await app.startSession(await app.auth.login($('#code').value)); }
    catch (e) { $('#err').textContent = errText(e); $('#code').select(); }
  };
  $('#go').onclick = submit;
  $('#code').addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
}

// Change MY password (owner: Administration; employee: the settings tile of the home screen).
export function openChangeCode(app) {
  openModal({
    title: 'تغيير كلمة المرور',
    html: `<div class="lbl">كلمة المرور الحالية</div><input id="cur" class="inp secret" type="text">
      <div class="lbl">كلمة المرور الجديدة (4 أحرف على الأقل)</div><input id="n1" class="inp secret" type="text">
      <div class="lbl">أعد كتابة الجديدة</div><input id="n2" class="inp secret" type="text"><div class="err" id="err"></div>`,
    buttons: [{ label: 'إلغاء' }, { label: 'حفظ', cls: 'gold', onClick: async (close, m) => {
      const v = (s) => m.querySelector(s).value, err = m.querySelector('#err');
      if (v('#n1') !== v('#n2')) { err.textContent = 'الكلمتان غير متطابقتين'; return false; }
      try { await app.auth.changeOwnCode(app.session, v('#cur'), v('#n1')); toast('تم تغيير كلمة المرور'); }
      catch (e) { err.textContent = errText(e); return false; }
    } }],
    onOpen: (m) => m.querySelector('#cur').focus(),
  });
}
