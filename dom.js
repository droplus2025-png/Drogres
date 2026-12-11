// Tiny DOM helpers shared by every screen.
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const ENT = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ENT[c]);
// the screen area: #work when the computer shell is present, otherwise #app
export function mount(html) { const el = $('#work') || $('#app'); el.innerHTML = html; return el; }
