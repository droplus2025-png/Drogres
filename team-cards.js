// Owner's cards: approval code, employees and their permissions (allowed / forbidden / needs the manager's approval).
import { $, esc } from '../kit/dom.js';
import { openModal, confirmBox } from '../kit/modal.js';
import { toast } from '../kit/toast.js';
import { errText } from '../kit/errors.js';

const GRP = { sales: 'المبيعات', purchases: 'المشتريات', returns: 'المرتجعات', money: 'المال', stock: 'المخزون', other: 'أخرى' };

export async function renderApprovalCard(app, el) {
  const has = await app.auth.hasApprovalCode(app.session);
  el.innerHTML = `<div class="grp" style="margin-top:0">اعتماد المدير</div>
    <div class="muted" style="margin-bottom:8px">رمز خاص بك (غير رمز الدخول). حين يحتاج موظف إلى تصرف حساس (بيع بأقل من التكلفة مثلاً) تكتب أنت الرمز على شاشته فتمرّ هذه العملية الواحدة فقط.</div>
    <div class="kv"><span>الرمز</span><b>${has ? 'مضبوط ✓' : 'غير مضبوط'}</b></div>
    <button class="btn gold" id="apSet" style="width:100%;margin-top:8px">${has ? 'تغيير رمز الاعتماد' : 'ضبط رمز الاعتماد'}</button>`;
  $('#apSet', el).onclick = () => openModal({
    title: 'رمز الاعتماد', html: `<div class="lbl">الرمز الجديد (4 أحرف على الأقل، يختلف عن كل رموز الدخول)</div><input id="a1" class="inp secret" type="text"><div class="lbl">أعد كتابته</div><input id="a2" class="inp secret" type="text"><div class="err" id="e"></div>`,
    buttons: [{ label: 'إلغاء' }, { label: 'حفظ', cls: 'gold', onClick: async (_c, m) => {
      const v = (s) => m.querySelector(s).value;
      if (v('#a1') !== v('#a2')) { m.querySelector('#e').textContent = 'الرمزان غير متطابقين'; return false; }
      try { await app.auth.setApprovalCode(app.session, v('#a1')); toast('تم ضبط رمز الاعتماد'); renderApprovalCard(app, el); }
      catch (e) { m.querySelector('#e').textContent = errText(e); return false; }
    } }], onOpen: (m) => m.querySelector('#a1').focus() });
}

export async function renderTeamCard(app, el) {
  const list = await app.auth.listEmployees(app.session);
  el.innerHTML = `<div class="grp" style="margin-top:0">الموظفون والصلاحيات</div>
    ${list.length ? list.map((u) => `<div class="sw"><span>${esc(u.name)}${u.active ? '' : ' <span class="pill">موقوف</span>'}</span>
      <span class="row"><button class="btn" data-p="${u.id}">الصلاحيات</button><button class="btn" data-c="${u.id}">الرمز</button><button class="btn ${u.active ? 'red' : ''}" data-a="${u.id}" data-on="${u.active ? 1 : 0}">${u.active ? 'إيقاف' : 'تفعيل'}</button></span></div>`).join('') : '<div class="muted">لا يوجد موظفون بعد</div>'}
    <button class="btn gold" id="tmAdd" style="width:100%;margin-top:8px">إضافة موظف</button>`;
  $('#tmAdd', el).onclick = () => openModal({ title: 'إضافة موظف', html: '<div class="lbl">الاسم</div><input id="n" class="inp"><div class="lbl">رمز دخوله (4 أحرف على الأقل)</div><input id="c" class="inp secret" type="text"><div class="err" id="e"></div>',
    buttons: [{ label: 'إلغاء' }, { label: 'إضافة', cls: 'gold', onClick: async (_c, m) => {
      try { await app.auth.addEmployee(app.session, { name: m.querySelector('#n').value, code: m.querySelector('#c').value }); toast('تمت الإضافة'); renderTeamCard(app, el); }
      catch (e) { m.querySelector('#e').textContent = errText(e); return false; }
    } }], onOpen: (m) => m.querySelector('#n').focus() });
  el.querySelectorAll('[data-a]').forEach((b) => (b.onclick = async () => {
    const on = b.dataset.on === '1';
    if (on && !(await confirmBox('إيقاف الموظف', 'لن يستطيع الدخول حتى تعيد تفعيله.', 'إيقاف', 'إلغاء'))) return;
    await app.auth.setEmployeeActive(app.session, b.dataset.a, !on); renderTeamCard(app, el);
  }));
  el.querySelectorAll('[data-c]').forEach((b) => (b.onclick = () => openModal({ title: 'رمز دخول جديد', html: '<div class="lbl">الرمز الجديد</div><input id="c" class="inp secret" type="text"><div class="err" id="e"></div>',
    buttons: [{ label: 'إلغاء' }, { label: 'حفظ', cls: 'gold', onClick: async (_c, m) => {
      try { await app.auth.changeCode(app.session, b.dataset.c, m.querySelector('#c').value); toast('تم تغيير الرمز'); }
      catch (e) { m.querySelector('#e').textContent = errText(e); return false; }
    } }] })));
  el.querySelectorAll('[data-p]').forEach((b) => (b.onclick = () => openPermissions(app, b.dataset.p, list.find((u) => u.id === b.dataset.p)?.name)));
}

async function openPermissions(app, userId, name) {
  const rows = (await app.auth.listPermissions(app.session)).filter((r) => r.user_id === userId).sort((a, b) => a.sort - b.sort);
  const val = (r) => (r.allowed === 'approval' ? 'approval' : r.allowed ? 'true' : 'false');
  const groups = [...new Set(rows.map((r) => r.grp))];
  const { el } = openModal({ title: `صلاحيات ${name || ''}`, tall: true,
    html: groups.map((g) => `<div class="grp">${GRP[g] || g}</div>${rows.filter((r) => r.grp === g).map((r) => `<div class="sw"><span>${esc(r.label_ar)}${r.customized ? ' <span class="pill amber">مخصّص</span>' : ''}</span>
      <select class="inp" style="width:auto" data-k="${r.key}"><option value="true">مسموح</option><option value="false">ممنوع</option>${r.approvable ? '<option value="approval">باعتماد المدير</option>' : ''}</select></div>`).join('')}`).join(''),
    buttons: [{ label: 'إعادة الافتراضي', cls: 'red', onClick: async () => { await app.auth.resetUserPermissions(app.session, userId); toast('أُعيدت الصلاحيات الافتراضية'); } }, { label: 'إغلاق', cls: 'gold' }] });
  el.querySelectorAll('select[data-k]').forEach((s) => {
    s.value = val(rows.find((r) => r.key === s.dataset.k));
    s.onchange = async () => {
      try { await app.auth.setUserPermission(app.session, userId, s.dataset.k, s.value === 'approval' ? 'approval' : s.value === 'true'); toast('تم الحفظ', false, 900); }
      catch (e) { toast(errText(e), true, 3500); s.value = val(rows.find((r) => r.key === s.dataset.k)); }
    };
  });
}
