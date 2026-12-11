// The browser must offer nothing for our fields (no "save password", no autofill bar). Every input is hardened as it appears.
// Access codes are text fields drawn as dots (class "secret"): a type=password field is what makes browsers offer to save it.
const seen = new WeakSet();
let n = 0;
const ATTRS = { autocomplete: 'off', autocorrect: 'off', autocapitalize: 'off', spellcheck: 'false',
  'data-lpignore': 'true', 'data-1p-ignore': 'true', 'data-bwignore': 'true', 'data-form-type': 'other' };
function harden(el) {
  if (seen.has(el)) return;
  seen.add(el);
  for (const [k, v] of Object.entries(ATTRS)) el.setAttribute(k, v);
  el.setAttribute('name', `f${Date.now().toString(36)}${++n}`);      // no name like "phone" / "card" for the browser to recognise
  if (el.classList.contains('secret') && el.type === 'password') el.type = 'text';
}
function scan(node) {
  if (node.matches?.('input,textarea')) harden(node);
  node.querySelectorAll?.('input,textarea').forEach(harden);
}
new MutationObserver((muts) => { for (const m of muts) m.addedNodes.forEach((x) => x.nodeType === 1 && scan(x)); }).observe(document.documentElement, { childList: true, subtree: true });
scan(document.documentElement);
