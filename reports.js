// Reports and statistics (owner). Free for the first month (computed on this device); afterwards a subscription feature computed by the server. The integrity check is always local and free.
import { mount, $, $$, esc } from '../kit/dom.js';
import { header } from '../kit/header.js';
import { toast } from '../kit/toast.js';
import { errText } from '../kit/errors.js';
import { money, qtyStr } from '../kit/format.js';

const TABS = [['sum', 'الملخص'], ['trend', 'المنحنى'], ['days', 'الأيام'], ['cats', 'الأصناف'], ['check', 'فحص الأرقام']];
const UNITS = [['day', 'أيام'], ['week', 'أسابيع'], ['month', 'شهور']];

export async function renderReports(app) {
  const eng = app.engine;
  let tab = 'sum', unit = 'day', catDays = 30;
  mount(`<div class="screen">${header('التقارير والإحصائيات')}<div class="body col">
    <div class="chips" id="tabs">${TABS.map(([k, l]) => `<button class="chip ${k === tab ? 'on' : ''}" data-k="${k}">${l}</button>`).join('')}</div>
    <div id="main" style="flex:1;overflow:auto;min-height:0;display:flex;flex-direction:column;gap:8px"></div></div></div>`);
  $('#hdrBack').onclick = () => app.go('admin');
  const main = () => $('#main');

  // Where the figures come from:  subscribed + synced -> the SERVER computes them;  free month (no subscription) -> this device;  otherwise locked.
  let src = null;
  async function source() {
    try { if (app.sync?.cred?.() && (await app.sync.subscription())?.plan === 'paid') return 'server'; } catch { /* decided below */ }
    try { return (await app.install.status()).entitled ? 'local' : 'locked'; } catch (e) { return e.kind === 'network' ? 'offline' : 'locked'; }
  }
  const LOCAL = {
    summary: () => eng.reports.storeValue(), trend: (p) => eng.reports.trend(p), days: async () => (await eng.reports.dailyReport()).slice(0, 30), cats: (p) => eng.reports.categoryStats(p),
  };
  const rep = (k, p) => (src === 'server' ? app.sync.report(k, p) : LOCAL[k](p));
  const LOCK = { locked: 'انتهى الشهر المجاني: التقارير والإحصائيات تحتاج اشتراكاً (كود اشتراك من الإدارة) مع تفعيل المزامنة. البيع والمخزون يعملان كالمعتاد.', offline: 'اتصل بالإنترنت مرة واحدة لتأكيد حالة الاشتراك.' };
  const lockedMsg = (e) => (e.kind === 'subscription' ? LOCK.locked : e.kind === 'network' ? 'التقارير تحتاج اتصالاً بالإنترنت.' : errText(e));

  const bar = (v, max, cls = '') => `<div class="meter ${cls}"><i style="width:${max > 0 ? Math.max(0, Math.min(100, Math.round((v / max) * 100))) : 0}%"></i></div>`;
  const kv = (l, v, c = '') => `<div class="kv"><span>${l}</span><b ${c ? `style="color:${c}"` : ''}>${v}</b></div>`;

  async function draw() {
    const m = main();
    if (tab !== 'check') {
      src = src || await source();
      if (src === 'locked' || src === 'offline') { const k = src; src = null; m.innerHTML = `<div class="banner">${LOCK[k]}</div>`; return; }
    }
    try {
      if (tab === 'sum') {
        const v = await rep('summary');
        m.innerHTML = `<div class="card">${kv('الصندوق', money(v.cash))}${kv('قيمة المخزون (بسعر الشراء)', money(v.stock))}${kv('ديون الزبناء', money(v.customer_debts))}${kv('مستحقات الموردين', v.supplier_dues > 0 ? '-' + money(v.supplier_dues) : '0')}
          <div class="kv"><span style="font-weight:800">قيمة المحل</span><b style="color:var(--gold);font-size:1.3rem">${money(v.store_value)}</b></div></div>`;
      } else if (tab === 'trend') {
        const t = await rep('trend', { unit, count: unit === 'day' ? 7 : 8 });
        const max = Math.max(1, ...t.buckets.map((b) => b.sales));
        m.innerHTML = `<div class="chips">${UNITS.map(([k, l]) => `<button class="chip ${k === unit ? 'on' : ''}" data-u="${k}">${l}</button>`).join('')}</div>
          ${t.buckets.slice().reverse().map((b) => `<div class="card"><div class="kv" style="border:0;padding:0"><b>${b.label}${b.current ? ' · الآن' : ''}</b><span>مبيعات <b>${money(b.sales)}</b></span></div>${bar(b.sales, max)}
            <div class="muted" style="font-size:.82rem;display:flex;gap:10px;flex-wrap:wrap"><span>ربح صافٍ <b style="color:${b.net < 0 ? 'var(--red)' : 'var(--ok)'}">${money(b.net)}</b></span><span>مشتريات ${money(b.purchases)}</span><span>مصاريف ${money(b.expenses)}</span>${b.returns ? `<span>مرتجعات ${money(b.returns)}</span>` : ''}${b.estimated ? `<span>منه تقديري ${money(b.estimated)}</span>` : ''}</div></div>`).join('')}`;
        $$('[data-u]', m).forEach((b) => b.addEventListener('click', () => { unit = b.dataset.u; draw(); }));
      } else if (tab === 'days') {
        const d = await rep('days');
        m.innerHTML = d.length ? d.map((x) => `<div class="card"><div class="kv" style="border:0;padding:0"><b dir="ltr">${x.day}</b><span>مبيعات <b>${money(x.sales_total)}</b> (${x.sales_count})</span></div>
          <div class="muted" style="font-size:.82rem;display:flex;gap:10px;flex-wrap:wrap"><span>ربح <b style="color:var(--ok)">${money(x.gross_profit)}</b></span><span>مصاريف ${money(x.expenses)}</span><span>صافٍ <b style="color:${x.net_profit < 0 ? 'var(--red)' : 'var(--ok)'}">${money(x.net_profit)}</b></span>${x.returns_total ? `<span>مرتجعات ${money(x.returns_total)}</span>` : ''}</div>
          ${x.undetailed_count ? `<span class="pill amber" style="align-self:flex-start">${x.undetailed_count} بيع سريع بلا تفاصيل (ربح تقديري ${money(x.estimated_profit)})</span>` : ''}</div>`).join('') : '<div class="muted" style="padding:14px">لا توجد عمليات بعد</div>';
      } else if (tab === 'cats') {
        const r = await rep('cats', { days: catDays });
        const names = app.cfg.categories || {}, max = Math.max(1, ...r.cats.map((c) => c.revenue));
        m.innerHTML = `<div class="chips">${[[7, '7 أيام'], [30, '30 يوماً'], [0, 'الكل']].map(([k, l]) => `<button class="chip ${k === catDays ? 'on' : ''}" data-d="${k}">${l}</button>`).join('')}</div>
          ${r.cats.map((c) => `<div class="card"><div class="kv" style="border:0;padding:0"><b>${c.cat === 'x' ? 'خارج المخزون' : `${c.cat} · ${esc(names[c.cat] || '—')}`}</b><span>مبيعات <b>${money(c.revenue)}</b></span></div>${bar(c.revenue, max)}
            <div class="muted" style="font-size:.82rem;display:flex;gap:10px;flex-wrap:wrap"><span>ربح <b style="color:var(--ok)">${money(c.profit)}</b></span><span>مباع ${qtyStr(c.qty)}</span>${c.cat !== 'x' ? `<span>مخزون ${c.stock_count} منتج · ${money(c.stock_value)}</span>${c.zero_count ? `<span class="pill amber">${c.zero_count} ناقص</span>` : ''}` : ''}</div></div>`).join('')}`;
        $$('[data-d]', m).forEach((b) => b.addEventListener('click', () => { catDays = Number(b.dataset.d); draw(); }));
      } else {
        const p = await eng.reports.integrityCheck();
        m.innerHTML = p.length ? `<div class="banner">⚠ ${p.length} رقم لا يتطابق. احفظ نسخة احتياطية وراسل الدعم.</div>${p.slice(0, 30).map((x) => `<div class="card" dir="auto" style="font-size:.85rem">${esc(typeof x === 'string' ? x : JSON.stringify(x))}</div>`).join('')}`
          : '<div class="banner ok">كل الأرقام متوازنة ✓ (المخزون والصندوق والديون والفواتير)</div>';
      }
    } catch (e) { m.innerHTML = `<div class="banner">${esc(lockedMsg(e))}</div>`; }
  }
  $('#tabs').addEventListener('click', (e) => { const b = e.target.closest('.chip'); if (!b) return; tab = b.dataset.k; $$('#tabs .chip').forEach((c) => c.classList.toggle('on', c === b)); draw(); });
  draw();
}
