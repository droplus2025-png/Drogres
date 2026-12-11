import { $, esc } from './dom.js';
import { toast } from './toast.js';
// Non-blocking result strip laid OVER the header (no layout shift, nothing to tap to continue); it hides itself.
export function showStrip({ html, actions = [], ms = 12000, warn = false }) {
  document.querySelector('.strip')?.remove();
  const hdr = $('.hdr');
  if (!hdr) { toast(html.replace(/<[^>]+>/g, ' '), warn, 3500); return null; }
  const s = document.createElement('div');
  s.className = `strip${warn ? ' warn' : ''}`;
  s.innerHTML = `<div class="sm">${html}</div>${actions.map((a, i) => `<button class="btn ${a.cls || ''}" data-i="${i}">${esc(a.label)}</button>`).join('')}<button class="btn sx">✕</button>`;
  hdr.appendChild(s);
  const t = setTimeout(() => s.remove(), ms);
  s.querySelector('.sx').onclick = () => { clearTimeout(t); s.remove(); };
  actions.forEach((a, i) => { s.querySelector(`[data-i="${i}"]`).onclick = () => { a.onClick?.(s); if (a.close !== false) { clearTimeout(t); s.remove(); } }; });
  return s;
}
