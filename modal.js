import { esc } from './dom.js';
// Modal pinned to the top of the visible area. buttons: [{label, cls, row2, onClick(close, modalEl)}]; onClick returning false keeps it open.
export function openModal({ title, html = '', buttons = [], tall = false, onOpen }) {
  const m = document.createElement('div');
  m.className = 'modal';
  const btn = (b, i) => `<button class="btn ${b.cls || ''}" data-i="${i}" style="flex:1">${esc(b.label)}</button>`;
  const rowOf = (pred) => buttons.map((b, i) => (pred(b) ? btn(b, i) : '')).join('');
  m.innerHTML = `<div class="sheet ${tall ? 'tall' : ''}">${title ? `<h3>${esc(title)}</h3>` : ''}<div class="mbody">${html}</div>
    <div class="row mbtns">${rowOf((b) => !b.row2)}</div>
    ${buttons.some((b) => b.row2) ? `<div class="row mbtns2">${rowOf((b) => b.row2)}</div>` : ''}</div>`;
  document.body.appendChild(m);
  const close = () => m.remove();
  m.querySelectorAll('.mbtns button, .mbtns2 button').forEach((el) => el.addEventListener('click', async () => {
    const r = await buttons[Number(el.dataset.i)].onClick?.(close, m);
    if (r !== false) close();
  }));
  // Enter: next visible field; on the last one it presses the gold (confirm) button, and the keyboard key is labelled to match
  const fields = () => [...m.querySelectorAll('input:not([type=hidden]):not([disabled]),textarea')].filter((el) => el.offsetParent !== null);
  m.addEventListener('focusin', (e) => { const f = fields(); if (e.target.tagName === 'INPUT') e.target.enterKeyHint = f[f.length - 1] === e.target ? 'done' : 'next'; });
  m.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') return;
    const f = fields(), i = f.indexOf(e.target);
    e.preventDefault();
    if (i >= 0 && i < f.length - 1) f[i + 1].focus(); else m.querySelector('.mbtns .gold')?.click();
  });
  onOpen?.(m, close);
  return { el: m, close };
}
export const confirmBox = (title, text, yes = 'متابعة', no = 'رجوع') => new Promise((res) => openModal({
  title, html: `<div>${esc(text)}</div>`,
  buttons: [{ label: no, onClick: () => res(false) }, { label: yes, cls: 'gold', onClick: () => res(true) }],
}));
