// The computer shell: a side rail that stays on screen after login, so every section is one click (or Alt+number) away from anywhere.
// It wraps the existing screens and changes none of them. On a phone / narrow window the rail is hidden by CSS and nothing else differs.
import { $, $$, esc } from './kit/dom.js';
import { TILES, INVOICES, ADMIN, SETTINGS, isDisabled, openEntry, entryOfScreen } from './nav.js';

// order of the rail: the daily work first (Alt+1..9, Alt+0), then the rest
const ORDER = ['sell', 'quick', 'invoices', 'purchase', 'expenses', 'customers', 'suppliers', 'returns', 'craftsmen', 'stock', 'cash'];
const EXTRA = { sell: ['بيع بالفاتورة', '🛒'], quick: ['بيع سريع', '⚡'] };
const KEYS = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0'];

let onKey = null;

export function enableShell(app) {
  const root = document.getElementById('app'), owner = app.session.role === 'owner';
  const meta = new Map([...TILES, INVOICES, ADMIN, SETTINGS].map(([id, ar, , ico]) => [id, [ar, ico]]));
  for (const [id, v] of Object.entries(EXTRA)) meta.set(id, v);
  const ids = [...ORDER, owner ? 'admin' : 'settings'];
  const item = (id) => { const [ar, ico] = meta.get(id), k = ORDER.indexOf(id); return `<button class="ritem" data-id="${id}" ${isDisabled(app, id) ? 'disabled' : ''}>
    <span class="rico">${ico}</span><span class="rtxt">${ar}</span>${k >= 0 && k < 10 ? `<kbd>Alt+${(k + 1) % 10}</kbd>` : ''}</button>`; };
  root.classList.add('shelled');
  root.innerHTML = `<div id="shell"><nav id="rail" aria-label="الأقسام">
      <div class="rhead"><img src="assets/logo.png" alt=""><div class="rname">${esc(app.cfg.store_name)}</div></div>
      <button class="ritem home" data-id="home"><span class="rico">🏠</span><span class="rtxt">الرئيسية</span></button>
      <div class="rsep"></div>${ids.slice(0, 2).map(item).join('')}<div class="rsep"></div>${ids.slice(2, -1).map(item).join('')}<div class="rsep"></div>${item(ids[ids.length - 1])}
      <div class="rfoot"><div class="muted rwho">${esc(app.session.name || '')} · ${owner ? 'المدير' : 'موظف'}</div><button class="ritem out" id="rout"><span class="rico">⏻</span><span class="rtxt">خروج</span></button></div>
    </nav><div id="work"></div></div>`;
  $$('#rail .ritem[data-id]').forEach((b) => b.addEventListener('click', () => openEntry(app, b.dataset.id)));
  $('#rout').onclick = () => app.logout();

  const mark = async (name, params) => {
    const id = entryOfScreen(name, params);
    $$('#rail .ritem[data-id]').forEach((b) => b.classList.toggle('on', b.dataset.id === id));
    try {                                                              // the "waiting for details" counter lives on the invoices entry
      const r = await app.engine.reports.pendingQuickSales(); app.pendingCount = r.count;
      const b = $('#rail .ritem[data-id=invoices]'); b?.querySelector('.badge')?.remove();
      if (r.count && b) b.insertAdjacentHTML('beforeend', `<span class="badge">⏳ ${r.count}</span>`);
    } catch { /* the counter is a courtesy */ }
  };
  app.afterGo = mark;

  // keyboard: Alt+1..9,0 jump to a section; Esc goes back (never while typing or while a dialog is open)
  onKey = (e) => {
    if (document.querySelector('.sheet')) return;
    if (e.altKey && !e.ctrlKey && !e.metaKey) {
      const k = KEYS.indexOf(e.code); const id = k >= 0 ? ORDER[k] : null;
      if (id && !isDisabled(app, id)) { e.preventDefault(); openEntry(app, id); }
    } else if (e.key === 'Escape' && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '')) { const back = $('#hdrBack'); if (back) { e.preventDefault(); back.click(); } }
  };
  document.addEventListener('keydown', onKey);
}

export function disableShell(app) {
  if (onKey) document.removeEventListener('keydown', onKey);
  onKey = null; app.afterGo = null;
  const root = document.getElementById('app'); root.classList.remove('shelled'); root.innerHTML = '';
}
