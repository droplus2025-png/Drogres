import { mount, $, $$, esc } from '../kit/dom.js';
import { header } from '../kit/header.js';
import { TILES, INVOICES, ADMIN, SETTINGS, isDisabled, openEntry } from '../nav.js';

export function renderHome(app) {
  const p = app.session.permissions, owner = app.session.role === 'owner';
  const d = new Date().toLocaleDateString('ar-MA-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long' });
  const disabled = (id) => isDisabled(app, id);
  const tile = ([id, ar, en, ico]) => `<button class="tile ${id === 'admin' || id === 'settings' ? 'admin' : ''}" data-id="${id}" ${disabled(id) ? 'disabled' : ''}>
    <div class="ico">${ico}</div><div><div class="t1">${ar}</div><div class="t2">${en}</div></div></button>`;
  mount(`<div class="screen">
    <div class="homehead"><img src="assets/logo.png" alt=""><div><div class="name">${esc(app.cfg.store_name)}</div><div class="date">${esc(d)} <span class="yr">${new Date().getFullYear()}</span></div></div><button class="btn homeout" id="out">خروج</button></div>
    <div class="body">
      <div class="toprow">
        <button class="tile sell" data-id="sell" ${disabled('sell') ? 'disabled' : ''}><div class="ico">🛒</div><div><div class="t1">بيع بالفاتورة</div><div class="t2">اختيار المنتجات من المخزون</div></div></button>
        <button class="tile quick" data-id="quick" ${disabled('quick') ? 'disabled' : ''}><div class="ico">⚡</div><div><div class="t1">بيع سريع</div><div class="t2">آلة حاسبة تنتج فاتورة</div></div></button>
      </div>
      <div class="invrow">${tile(INVOICES)}</div>
      <div class="grid2">${TILES.map(tile).join('')}${tile(owner ? ADMIN : SETTINGS)}</div>
    </div></div>`);
  app.pendingCount = 0;
  $$('.tile').forEach((b) => b.addEventListener('click', () => open(b.dataset.id)));
  $('#out').onclick = () => app.logout();

  const open = (id) => openEntry(app, id);

  // owner: reminder when no recent backup exists (the data lives on this device)
  if (owner) app.engine.admin.lastBackupAt().then((t) => {
    if (t && Date.now() - new Date(t) < 3 * 864e5) return;
    $('.body')?.insertAdjacentHTML('afterbegin', `<button class="card" id="bk" style="border-color:var(--amber);color:var(--amber);font-weight:700;text-align:center">⚠ ${t ? 'مرّت أكثر من 3 أيام على آخر نسخة احتياطية' : 'لم تُحفظ أي نسخة احتياطية بعد'} — اضغط للحفظ</button>`);
    $('#bk')?.addEventListener('click', () => app.go('admin'));
  }).catch(() => {});
  // reminder: quick sales still waiting for their product details
  app.engine.reports.pendingQuickSales().then((r) => {
    app.pendingCount = r.count;
    const t = $('.tile[data-id=invoices]');
    if (r.count && t) t.insertAdjacentHTML('beforeend', `<span class="badge">⏳ ${r.count}</span>`);
  }).catch(() => {});
}

export function renderSoon(app, { title }) {
  mount(`<div class="screen">${header(title)}<div class="center"><div style="font-size:3rem">🛠️</div><div>هذه الشاشة قيد البناء</div></div></div>`);
  $('#hdrBack').onclick = () => app.go('home');
}
