// The three cloud cards of the administration screen: subscription, device sync, suggestions to the publisher.
import { $, esc } from '../kit/dom.js';
import { openModal, confirmBox } from '../kit/modal.js';
import { toast } from '../kit/toast.js';
import { errText } from '../kit/errors.js';
import { fmtWhen } from '../kit/format.js';

const PLAN = { paid: 'مشترك', unpaid: 'بلا اشتراك' };
const STATE = { off: 'غير مفعّلة', idle: 'متزامن ✓', syncing: 'جاري المزامنة…', offline: 'بدون اتصال (ستُرسل العمليات عند عودته)', locked: 'متوقفة: تحتاج اشتراكاً', limited: 'متوقفة: تجاوز الحد', error: 'خطأ' };
const daysLeft = (iso) => Math.max(0, Math.ceil((Date.parse(iso) - Date.now()) / 864e5));
const dayStr = (iso) => new Date(iso).toLocaleDateString('ar-MA-u-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' });

// ---------------------------------------------------------------- subscription: where the free month stands, activate a code
export async function renderSubscriptionCard(app, el) {
  const sync = app.sync;
  if (!sync.configured) { el.innerHTML = '<div class="grp" style="margin-top:0">الاشتراك</div><div class="muted">الخدمة السحابية غير مضبوطة في هذه النسخة.</div>'; return; }
  if (!sync.role) { el.innerHTML = '<div class="grp" style="margin-top:0">الاشتراك</div><div class="muted">المزامنة بين الأجهزة خدمة بالاشتراك. واتساب والإدخال الصوتي مجانيان في الشهر الأول من التثبيت.</div>'; return; }
  let s = null, err = '';
  try { s = await sync.subscription(); } catch (e) { err = errText(e); }
  const pct = s ? Math.min(100, Math.round((s.rows / s.max_rows) * 100)) : 0;
  el.innerHTML = `<div class="grp" style="margin-top:0">الاشتراك</div>${err ? `<div class="err">${esc(err)}</div>` : ''}${s ? `
    <div class="banner ${s.plan === 'paid' ? 'ok' : ''}">${s.plan === 'paid' ? `${s.founder ? '⭐ متجر مؤسِّس: ' : ''}اشتراك فعّال حتى ${dayStr(s.paid_until)} (${daysLeft(s.paid_until)} يوماً)` : 'لا يوجد اشتراك: المزامنة متوقفة. فعّل كود اشتراك. البيع والمخزون وواتساب والصوت (خلال الشهر المجاني) تعمل على هذا الجهاز.'}</div>
    <div class="kv"><span>الحالة</span><b>${PLAN[s.plan]}</b></div>
    <div class="kv"><span>حجم البيانات على الخادم</span><b dir="ltr">${s.rows} / ${s.max_rows}</b></div><div class="meter ${pct > 95 ? 'full' : pct > 80 ? 'warn' : ''}"><i style="width:${pct}%"></i></div>
    ${sync.role === 'main' ? '<button class="btn gold" id="redeem" style="width:100%;margin-top:8px">تفعيل كود اشتراك</button>' : '<div class="muted" style="margin-top:6px">تفعيل الكود من الجهاز الرئيسي.</div>'}` : ''}`;
  $('#redeem', el)?.addEventListener('click', () => openModal({ title: 'تفعيل كود اشتراك', html: '<div class="lbl">الكود (DRG-XXXXX-XXXXX-XXXXX)</div><input id="lc" class="inp" dir="ltr" style="text-align:center"><div class="err" id="e"></div>',
    buttons: [{ label: 'إلغاء' }, { label: 'تفعيل', cls: 'gold', onClick: async (_c, m) => {
      try { const r = await sync.redeem(m.querySelector('#lc').value); toast(`تم التفعيل حتى ${dayStr(r.paid_until)}`); sync.syncNow(); renderSubscriptionCard(app, el); }
      catch (e) { m.querySelector('#e').textContent = errText(e); return false; }
    } }], onOpen: (m) => m.querySelector('#lc').focus() }));
}

// ---------------------------------------------------------------- device sync
export async function renderSyncCard(app, el) {
  const sync = app.sync;
  const draw = async () => {
    const s = sync.status, role = sync.role;
    let body;
    if (!sync.configured) body = '<div class="muted">المزامنة غير مفعّلة في هذه النسخة: ضع رابط الخادم والمفتاح العام في src/cloud/config.js.</div>';
    else if (!role) body = `<div class="muted" style="margin-bottom:6px">اجعل هذا الجهاز هو الرئيسي. الأجهزة الأخرى تُربط به برمز، فتُمسح بياناتها وتعتمد بيانات هذا الجهاز. المزامنة تحتاج اشتراكاً (كود يُفعَّل من بطاقة الاشتراك).</div><button class="btn gold" id="syMain" style="width:100%">تفعيل المزامنة (هذا الجهاز رئيسي)</button>`;
    else {
      let devs = [], err = '';
      if (role === 'main') { try { devs = (await sync.devices()).filter((x) => !x.revoked); } catch (e) { err = errText(e); } }
      body = `<div class="kv"><span>الحالة</span><b>${STATE[s.state] || s.state}</b></div>
        <div class="kv"><span>دور هذا الجهاز</span><b>${role === 'main' ? 'رئيسي' : 'ثانوي'}</b></div>
        <div class="kv"><span>عمليات بانتظار الإرسال</span><b>${s.pending}</b></div>
        ${s.last ? `<div class="kv"><span>آخر مزامنة</span><b>${fmtWhen(s.last)}</b></div>` : ''}${err || (s.state === 'locked' || s.state === 'limited') ? `<div class="err">${esc(err || errText({ kind: s.state === 'locked' ? 'subscription' : 'quota' }))}</div>` : ''}
        ${role === 'main' ? `<div class="row" style="margin-top:8px"><button class="btn" id="syNow" style="flex:1">مزامنة الآن</button><button class="btn gold" id="syCode" style="flex:1">رمز ربط جهاز جديد</button></div>
          <div class="grp">الأجهزة المرتبطة</div>
          ${devs.filter((x) => !x.is_main).length ? devs.filter((x) => !x.is_main).map((x) => `<div class="sw"><span>${esc(x.name || 'جهاز')} <span class="muted" style="font-size:.78rem">${x.last_seen ? fmtWhen(x.last_seen) : ''}</span></span><button class="btn red" data-rv="${esc(x.id)}">فصل</button></div>`).join('') : '<div class="muted">لا توجد أجهزة مرتبطة بعد</div>'}
          <div class="muted" style="font-size:.78rem;margin:6px 0">عند فصل جهاز تُمسح كل بياناته وعملياته تلقائياً عند أول اتصال له بالإنترنت.</div>
          <button class="btn red" id="syOff" style="width:100%">إيقاف المزامنة نهائياً</button>` : ''}`;
    }
    el.innerHTML = `<div class="grp" style="margin-top:0">المزامنة بين الأجهزة</div>${body}`;
    $('#syMain', el)?.addEventListener('click', askProfileThenLink);
    $('#syNow', el)?.addEventListener('click', async () => { await sync.syncNow(); draw(); });
    $('#syCode', el)?.addEventListener('click', showInvite);
    el.querySelectorAll('[data-rv]').forEach((b) => b.addEventListener('click', async () => {
      if (!(await confirmBox('فصل الجهاز', 'ستُمسح كل بيانات هذا الجهاز وعملياته تلقائياً. متابعة؟', 'فصل ومسح', 'إلغاء'))) return;
      try { await sync.revokeDevice(b.dataset.rv); toast('تم فصل الجهاز'); draw(); } catch (e) { toast(errText(e), true, 3500); }
    }));
    $('#syOff', el)?.addEventListener('click', async () => {
      if (!(await confirmBox('إيقاف المزامنة', 'ستُفصل كل الأجهزة الأخرى وتُمسح بياناتها، وتبقى بيانات هذا الجهاز. متابعة؟', 'إيقاف', 'إلغاء'))) return;
      try { await sync.dissolve(); toast('أُوقفت المزامنة'); app.refreshCloudCards?.(); } catch (e) { toast(errText(e), true, 3500); }
    });
  };
  // The owner chooses what the publisher sees about his shop (shown in the publisher's dashboard; sales are never sent to the publisher).
  const askProfileThenLink = () => openModal({ title: 'تفعيل المزامنة',
    html: `<div class="muted">يرى الناشر هذه البيانات فقط (لتواصل الدعم والاشتراك). لا يرى مبيعاتك ولا زبناءك ولا مخزونك.</div>
      <div class="lbl">اسم المتجر</div><input id="pl" class="inp" value="${esc(app.cfg?.store_name || '')}">
      <div class="lbl">المدينة</div><input id="pc" class="inp"><div class="lbl">هاتف أو بريد للتواصل (اختياري)</div><input id="pt" class="inp" dir="ltr"><div class="err" id="e"></div>`,
    buttons: [{ label: 'إلغاء' }, { label: 'تفعيل', cls: 'gold', onClick: async (_c, m) => {
      const v = (s) => m.querySelector(s).value.trim();
      try { await sync.linkMain(); await sync.setProfile({ label: v('#pl'), city: v('#pc'), contact: v('#pt') }); toast('تم تفعيل المزامنة'); app.refreshCloudCards?.(); }
      catch (e) { m.querySelector('#e').textContent = errText(e); return false; }
    } }] });
  const showInvite = async () => {
    try {
      const inv = await sync.invite();
      openModal({ title: 'رمز ربط جهاز جديد', html: `<div class="muted">أدخله في الجهاز الجديد (شاشة الدخول ← ربط بجهاز رئيسي). يصلح لجهاز واحد فقط ولمدة 24 ساعة. لا تعطه إلا لمن تثق به.</div><div class="codebox">${esc(inv.code)}</div>`,
        buttons: [{ label: 'نسخ', onClick: () => { navigator.clipboard?.writeText(inv.code).then(() => toast('تم النسخ')).catch(() => {}); return false; } }, { label: 'إغلاق', cls: 'gold' }] });
    } catch (e) { toast(errText(e), true, 3500); }
  };
  sync.onStatus(() => { if (el.isConnected) draw(); });
}

// ---------------------------------------------------------------- suggestions to the publisher
const KIND = { idea: '💡 فكرة', problem: '🐞 مشكلة', question: '❓ سؤال' };
const ST = { new: 'أُرسل', read: 'قُرئ', planned: 'مخطط له', done: 'تم', declined: 'غير مناسب' };
export async function renderSuggestionsCard(app, el) {
  const sync = app.sync;
  if (!sync.configured || !sync.role) { el.innerHTML = '<div class="grp" style="margin-top:0">اقتراحات للناشر</div><div class="muted">تتاح بعد تفعيل المزامنة.</div>'; return; }
  let mine = [], err = '';
  try { mine = await sync.mySuggestions(); } catch (e) { err = errText(e); }
  el.innerHTML = `<div class="grp" style="margin-top:0">اقتراحات للناشر</div>
    <select id="sk" class="inp">${Object.entries(KIND).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select>
    <textarea id="sb" class="inp" placeholder="اكتب فكرتك أو مشكلتك أو سؤالك (حتى 1000 حرف)" maxlength="1000" style="margin-top:6px"></textarea>
    <div class="err" id="se">${esc(err)}</div><button class="btn gold" id="ss" style="width:100%">إرسال</button>
    ${mine.length ? `<div class="grp">اقتراحاتي</div>${mine.map((x) => `<div class="kv" style="display:block"><div style="display:flex;justify-content:space-between"><span>${KIND[x.kind]}</span><span class="pill ${x.status === 'new' ? 'amber' : ''}">${ST[x.status]}</span></div><div style="white-space:pre-wrap">${esc(x.body)}</div>${x.reply ? `<div class="say">${esc(x.reply)}</div>` : ''}</div>`).join('')}` : ''}`;
  $('#ss', el).onclick = async () => {
    try { await sync.suggest($('#sk', el).value, $('#sb', el).value); toast('وصل اقتراحك، شكراً'); renderSuggestionsCard(app, el); }
    catch (e) { $('#se', el).textContent = errText(e); }
  };
}
