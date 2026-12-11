import { esc } from './dom.js';
import { money } from './format.js';
// Suggestions of KNOWN customers / suppliers while typing a name or a phone: tap one to fill both fields.
// Nobody is ever forgotten (even when everything is paid), so the program completes names and phones by itself.
export function partySuggest(app, kind, nameEl, phoneEl, box) {
  let parties = null;
  const load = async () => (parties ||= await (kind === 'customer' ? app.engine.reports.customers() : app.engine.reports.suppliers()));
  const strip0 = (s) => s.replace(/^0+/, '');
  async function render() {
    const list = await load();
    const qn = nameEl.value.trim().toLowerCase(), qp = strip0(phoneEl.value.replace(/\D/g, ''));
    const byPhone = document.activeElement === phoneEl;
    if (byPhone ? qp.length < 2 : qn.length < 1) { box.innerHTML = ''; return; }
    const hits = list.filter((p) => (byPhone ? p.phone_norm.includes(qp) : p.name.toLowerCase().includes(qn)) && !(p.name === nameEl.value.trim() && p.phone === phoneEl.value.trim())).slice(0, 5);
    box.innerHTML = hits.length ? `<div class="results" style="max-height:none">${hits.map((p, i) => `
      <button class="res sg" data-i="${i}" style="grid-template-columns:1fr auto;padding:9px 12px"><span><b>${esc(p.name)}</b> <span class="muted" dir="ltr">${esc(p.phone)}</span></span>
      ${p.balance > 0 ? `<span class="pill amber">${kind === 'customer' ? 'دين' : 'مستحق'} ${money(p.balance)}</span>` : '<span class="pill">معروف</span>'}</button>`).join('')}</div>` : '';
    box.querySelectorAll('.sg').forEach((b) => b.addEventListener('click', () => {
      const p = hits[Number(b.dataset.i)];
      nameEl.value = p.name; phoneEl.value = p.phone; box.innerHTML = '';
      nameEl.dispatchEvent(new Event('input')); phoneEl.dispatchEvent(new Event('input'));
    }));
  }
  for (const el of [nameEl, phoneEl]) { el.addEventListener('input', render); el.addEventListener('focus', render); }
}
