// Publisher dashboard. Talks only to the server's drg_admin_* functions; the server refuses anyone who is not a listed admin signed in with the second factor.
import { CLOUD, cloudConfigured } from '../src/cloud/config.js';
import { $, $$, esc } from '../src/ui/kit/dom.js';
import { openModal } from '../src/ui/kit/modal.js';
import { toast } from '../src/ui/kit/toast.js';
import '../src/ui/kit/press.js';

let token = null, tab = 'overview', sugFilter = '';
const root = document.getElementById('app');
const MSG = { FORBIDDEN: 'هذا الحساب غير مصرّح له بلوحة الناشر', BAD_INPUT: 'مدخلات غير صالحة' };

async function http(path, { method = 'POST', body, auth = true } = {}) {
  const r = await fetch(`${CLOUD.url}${path}`, { method, headers: { apikey: CLOUD.key, 'Content-Type': 'application/json', ...(auth && token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* not JSON */ }
  if (!r.ok) { const m = String(j?.message || j?.msg || j?.error_description || t); throw new Error(Object.entries(MSG).find(([k]) => m.includes(k))?.[1] || m); }
  return j;
}
const rpc = (fn, body = {}) => http(`/rest/v1/rpc/${fn}`, { body });
const day = (iso) => (iso ? new Date(iso).toLocaleDateString('ar-MA-u-nu-latn', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const ago = (iso) => { if (!iso) return '—'; const m = Math.round((Date.now() - Date.parse(iso)) / 6e4); return m < 2 ? 'الآن' : m < 90 ? `منذ ${m} د` : m < 2880 ? `منذ ${Math.round(m / 60)} س` : `منذ ${Math.round(m / 1440)} يوم`; };

// ---------------------------------------------------------------- sign in: password, then the second factor (the server requires aal2)
function loginView(msg = '') {
  root.innerHTML = `<div class="login"><img src="../assets/logo.png" alt=""><h2 style="margin:0;text-align:center;color:var(--gold)">لوحة الناشر</h2>
    ${cloudConfigured() ? '' : '<div class="notice">لم يُضبط الخادم بعد: ضع الرابط والمفتاح العام في src/cloud/config.js</div>'}
    <input id="em" class="inp" type="email" placeholder="البريد" style="direction:ltr"><input id="pw" class="inp secret" type="text" placeholder="كلمة المرور">
    <div class="err" id="err">${esc(msg)}</div><button class="btn gold big" id="go">دخول</button></div>`;
  const go = async () => {
    try {
      const r = await http('/auth/v1/token?grant_type=password', { auth: false, body: { email: $('#em').value.trim(), password: $('#pw').value } });
      token = r.access_token;
      const f = (r.user?.factors || []).find((x) => x.factor_type === 'totp' && x.status === 'verified');
      f ? totpView(f.id) : enrollView();
    } catch (e) { $('#err').textContent = e.message; }
  };
  $('#go').onclick = go; $('#pw').addEventListener('keydown', (e) => e.key === 'Enter' && go());
}
function totpView(factorId, msg = '') {
  root.innerHTML = `<div class="login"><img src="../assets/logo.png" alt=""><div class="muted" style="text-align:center">أدخل رمز تطبيق المصادقة (6 أرقام)</div>
    <input id="code" class="inp mono" inputmode="numeric" maxlength="6" style="text-align:center;letter-spacing:.4em"><div class="err" id="err">${esc(msg)}</div><button class="btn gold big" id="go">تأكيد</button></div>`;
  const go = async () => {
    try {
      const ch = await http(`/auth/v1/factors/${factorId}/challenge`, { body: {} });
      const r = await http(`/auth/v1/factors/${factorId}/verify`, { body: { challenge_id: ch.id, code: $('#code').value.trim() } });
      token = r.access_token; await show();
    } catch (e) { $('#err').textContent = e.message; }
  };
  $('#go').onclick = go; $('#code').addEventListener('keydown', (e) => e.key === 'Enter' && go()); $('#code').focus();
}
async function enrollView() {                                  // first time: link an authenticator app, then verify
  const r = await http('/auth/v1/factors', { body: { factor_type: 'totp', friendly_name: `drogres-${Date.now()}` } });
  root.innerHTML = `<div class="login"><div class="muted" style="text-align:center">امسح الرمز بتطبيق المصادقة (أو أدخل المفتاح يدوياً) ثم اكتب الرمز</div>
    <img class="qr" src="${esc(r.totp?.qr_code || '')}" alt=""><div class="mono" style="text-align:center;font-size:.8rem;word-break:break-all">${esc(r.totp?.secret || '')}</div>
    <input id="code" class="inp mono" inputmode="numeric" maxlength="6" style="text-align:center;letter-spacing:.4em"><div class="err" id="err"></div><button class="btn gold big" id="go">تفعيل</button></div>`;
  $('#go').onclick = async () => {
    try {
      const ch = await http(`/auth/v1/factors/${r.id}/challenge`, { body: {} });
      const v = await http(`/auth/v1/factors/${r.id}/verify`, { body: { challenge_id: ch.id, code: $('#code').value.trim() } });
      token = v.access_token; await show();
    } catch (e) { $('#err').textContent = e.message; }
  };
}

// ---------------------------------------------------------------- shell
const TABS = [['overview', 'نظرة عامة'], ['shops', 'المتاجر'], ['codes', 'أكواد الاشتراك'], ['suggestions', 'الاقتراحات']];
async function show() {
  root.innerHTML = `<div class="top"><img src="../assets/logo.png" alt=""><div class="t">لوحة الناشر</div><div class="sp"></div><button class="btn" id="out">خروج</button></div>
    <div class="tabs">${TABS.map(([id, l]) => `<button data-t="${id}" class="${id === tab ? 'on' : ''}">${l}</button>`).join('')}</div><div class="page" id="page"></div>`;
  $$('.tabs button').forEach((b) => (b.onclick = () => { tab = b.dataset.t; show(); }));
  $('#out').onclick = () => { token = null; loginView(); };
  try { await ({ overview, shops, codes, suggestions })[tab](); } catch (e) { $('#page').innerHTML = `<div class="notice">${esc(e.message)}</div>`; }
}

async function overview() {
  const o = await rpc('drg_admin_overview');
  const S = (n, l, alert) => `<div class="stat ${alert ? 'alert' : ''}"><div class="n">${n}</div><div class="l">${l}</div></div>`;
  $('#page').innerHTML = `<div class="cards">${S(o.shops, 'متجر')}${S(o.paid, 'مزامنة فعّالة')}${S(o.unpaid, 'بلا اشتراك')}${S(o.founders, 'متاجر مؤسِّسة')}${S(o.founders_left, 'مقاعد مجانية متبقية')}${S(o.devices, 'جهاز نشط')}${S(o.rows, 'سجل مخزَّن')}${S(o.suggestions_new, 'اقتراح جديد', o.suggestions_new > 0)}${S(o.codes_unused, 'كود غير مستعمل')}</div>
    <div class="card muted">هذه اللوحة تُظهر من يستعمل الخدمة وبأي حجم، ولا تُظهر أي مبيعات أو أسماء زبناء أو مخزون: هذه البيانات لا تصل إلى الناشر.</div>`;
}

async function shops(q = '') {
  const list = await rpc('drg_admin_shops', { p_search: q, p_limit: 200, p_offset: 0 });
  const ST = { paid: 'مشترك', unpaid: 'بلا اشتراك' };
  $('#page').innerHTML = `<input id="q" class="inp" placeholder="بحث بالاسم أو المدينة أو الهاتف" value="${esc(q)}">
    <div class="tablewrap"><table><thead><tr><th>المتجر</th><th>المدينة</th><th>التواصل</th><th>الحالة</th><th>ينتهي</th><th>الأجهزة</th><th>الحجم</th><th>آخر ظهور</th><th></th></tr></thead><tbody>
    ${list.map((s) => `<tr><td><b>${esc(s.label || 'بدون اسم')}</b></td><td>${esc(s.city || '—')}</td><td class="mono">${esc(s.contact || '—')}</td>
      <td><span class="pill ${s.status}">${ST[s.status]}</span></td><td>${s.paid_until ? day(s.paid_until) : '—'}${s.founder ? ' ⭐' : ''}</td><td>${s.devices}</td>
      <td><div class="bar"><i style="width:${Math.min(100, Math.round((s.rows / s.max_rows) * 100))}%"></i></div><span class="muted">${s.rows}/${s.max_rows}</span></td><td>${ago(s.last_seen)}</td>
      <td><button class="btn" data-g="${s.id}" data-n="${esc(s.label || '')}">منح أيام</button></td></tr>`).join('') || '<tr><td colspan="9" class="muted">لا متاجر بعد</td></tr>'}</tbody></table></div>`;
  let t; $('#q').oninput = (e) => { clearTimeout(t); t = setTimeout(() => shops(e.target.value), 350); };
  $$('[data-g]').forEach((b) => (b.onclick = () => openModal({ title: `منح أيام اشتراك: ${b.dataset.n || ''}`, html: '<div class="lbl">عدد الأيام</div><input id="d" class="inp mono" inputmode="numeric" value="30">',
    buttons: [{ label: 'إلغاء' }, { label: 'منح', cls: 'gold', onClick: async (_c, m) => { try { await rpc('drg_admin_grant', { p_shop: b.dataset.g, p_days: Number(m.querySelector('#d').value) }); toast('تم المنح'); shops($('#q')?.value || ''); } catch (e) { toast(e.message, true); return false; } } }] })));
}

async function codes() {
  const list = await rpc('drg_admin_codes', { p_limit: 100 });
  $('#page').innerHTML = `<div class="card" style="display:flex;flex-direction:column;gap:8px"><b>إصدار أكواد جديدة</b>
    <div class="row"><input id="days" class="inp mono" inputmode="numeric" value="30" placeholder="الأيام"><input id="cnt" class="inp mono" inputmode="numeric" value="5" placeholder="العدد"></div>
    <input id="note" class="inp" placeholder="ملاحظة (اختياري): مثلاً دفعة التجربة الأولى"><button class="btn gold" id="mk">إصدار</button>
    <div id="out"></div><div class="muted">تظهر الأكواد مرة واحدة فقط هنا: الخادم يحفظ بصمتها لا الكود نفسه.</div></div>
    <div class="tablewrap"><table><thead><tr><th>بصمة</th><th>الأيام</th><th>ملاحظة</th><th>أُصدر</th><th>الحالة</th></tr></thead><tbody>
    ${list.map((c) => `<tr><td class="mono">${esc(c.prefix)}</td><td>${c.days}</td><td>${esc(c.note || '')}</td><td>${day(c.created_at)}</td><td>${c.redeemed_at ? `<span class="pill paid">استُعمل ${day(c.redeemed_at)}</span>` : '<span class="pill">غير مستعمل</span>'}</td></tr>`).join('')}</tbody></table></div>`;
  $('#mk').onclick = async () => {
    try {
      const out = await rpc('drg_admin_issue_codes', { p_days: Number($('#days').value), p_count: Number($('#cnt').value), p_note: $('#note').value.trim() || null });
      $('#out').innerHTML = `<textarea class="inp codes" id="txt" readonly>${esc(out.join('\n'))}</textarea><button class="btn" id="cp">نسخ</button>`;
      $('#cp').onclick = () => { navigator.clipboard?.writeText(out.join('\n')); toast('تم النسخ'); };
    } catch (e) { toast(e.message, true); }
  };
}

const KIND = { idea: '💡 فكرة', problem: '🐞 مشكلة', question: '❓ سؤال' };
const STATUS = { new: 'جديد', read: 'مقروء', planned: 'مخطط', done: 'منجز', declined: 'مرفوض' };
async function suggestions() {
  const list = await rpc('drg_admin_suggestions', { p_status: sugFilter || null });
  $('#page').innerHTML = `<div class="chips">${[['', 'الكل'], ...Object.entries(STATUS)].map(([k, l]) => `<button class="chip ${k === sugFilter ? 'on' : ''}" data-f="${k}">${l}</button>`).join('')}</div>
    ${list.map((x) => `<div class="card sug"><div class="meta"><b style="color:var(--text)">${esc(x.label || 'متجر بدون اسم')}</b><span>${esc(x.city || '')}</span><span>${KIND[x.kind]}</span><span class="pill ${x.status === 'new' ? 'amber' : ''}">${STATUS[x.status]}</span><span>${day(x.created_at)}</span></div>
      <div class="body">${esc(x.body)}</div>${x.reply ? `<div class="reply">${esc(x.reply)}</div>` : ''}<div><button class="btn" data-r="${x.id}">رد / تغيير الحالة</button></div></div>`).join('') || '<div class="muted">لا اقتراحات</div>'}`;
  $$('[data-f]').forEach((b) => (b.onclick = () => { sugFilter = b.dataset.f; suggestions(); }));
  $$('[data-r]').forEach((b) => (b.onclick = () => { const x = list.find((y) => String(y.id) === b.dataset.r);
    openModal({ title: 'الرد على الاقتراح', html: `<div class="lbl">الحالة</div><select id="st" class="inp">${Object.entries(STATUS).map(([k, l]) => `<option value="${k}" ${k === x.status ? 'selected' : ''}>${l}</option>`).join('')}</select><div class="lbl">الرد (يراه المشترك)</div><textarea id="rp" class="inp" rows="4">${esc(x.reply || '')}</textarea>`,
      buttons: [{ label: 'إلغاء' }, { label: 'حفظ', cls: 'gold', onClick: async (_c, m) => { try { await rpc('drg_admin_reply', { p_id: x.id, p_reply: m.querySelector('#rp').value, p_status: m.querySelector('#st').value }); toast('تم'); suggestions(); } catch (e) { toast(e.message, true); return false; } } }] }); }));
}

loginView();
