// Keyboard-proof layout: --vvh / --vvt follow the VISIBLE area; body.kb = keyboard open on a phone; numeric fields select on focus.
const root = document.documentElement, vv = window.visualViewport;
let base = Math.max(window.innerHeight, vv ? vv.height : 0);
const NON_TEXT = ['checkbox', 'radio', 'button', 'file', 'submit'];
const isText = (el) => !!el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !NON_TEXT.includes(el.type)));
function sync() {
  const h = vv ? vv.height : window.innerHeight, focused = isText(document.activeElement);
  if (!focused) base = Math.max(h, window.innerHeight);
  root.style.setProperty('--vvh', `${Math.round(h)}px`);
  root.style.setProperty('--vvt', `${Math.round(vv ? vv.offsetTop : 0)}px`);
  document.body.classList.toggle('kb', focused && h < base - 120 && window.innerWidth < 900);
}
const reveal = (el) => el?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
if (vv) { vv.addEventListener('resize', sync); vv.addEventListener('scroll', sync); }
window.addEventListener('resize', sync);
window.addEventListener('orientationchange', () => { base = 0; setTimeout(sync, 300); });
document.addEventListener('focusin', (e) => {
  const el = e.target;
  if (!isText(el)) return;
  if (['decimal', 'numeric', 'tel'].includes(el.inputMode)) setTimeout(() => { try { el.select(); } catch { /* ignore */ } }, 0);
  sync(); setTimeout(() => { sync(); reveal(el); }, 120); setTimeout(() => reveal(el), 350);
});
document.addEventListener('focusout', () => setTimeout(sync, 80));
sync();
