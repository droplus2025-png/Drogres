// Craftsmen directory (plumbers, electricians...): search, call, WhatsApp, add / edit / hide / restore.
import { mount, $, $$, esc } from '../kit/dom.js';
import { header } from '../kit/header.js';
import { toast } from '../kit/toast.js';
import { errText } from '../kit/errors.js';
import { openModal, confirmBox } from '../kit/modal.js';

export async function renderCraftsmen(app) {
  const eng = app.engine;
  let hidden = false, open = null, t;
  mount(`<div class="screen">${header('الحرفيين')}<div class="body col">
    <div class="dbt-top"><input id="q" class="inp" placeholder="🔍 بحث بالاسم أو الحرفة أو الهاتف"></div>
    <div class="dbt-tabs"><button class="dbt-tab on" data-h="0">الحرفيون</button><button class="dbt-tab" data-h="1">المحذوفون</button><button class="dbt-tab add" id="add">+ حرفي</button></div>
    <div id="list" style="flex:1;overflow:auto;min-height:0;display:flex;flex-direction:column;gap:8px"></div></div></div>`);
  $('#hdrBack').onclick = () => app.go('home');

  async function load() {
    const all = await eng.craftsmen.list({ deleted: hidden });
    const q = $('#q').value.trim().toLowerCase(), digits = q.replace(/\D/g, '').replace(/^0+/, '');
    const rows = all.filter((r) => !q || r.name.toLowerCase().includes(q) || r.trade.toLowerCase().includes(q) || (r.district || '').toLowerCase().includes(q) || (digits.length >= 3 && r.phone_norm.includes(digits)));
    $('#list').innerHTML = rows.length ? rows.map((r) => `<div class="card cft" data-id="${r.id}" style="padding:0;overflow:hidden">
      <button class="res phead" style="grid-template-columns:1fr auto;padding:12px"><span><b>${esc(r.name)}</b><br><span class="muted" style="font-size:.85rem">${esc(r.trade)}${r.district ? ' · ' + esc(r.district) : ''}</span></span>
        <span dir="ltr" class="muted">${esc(r.phone)}</span></button>
      ${open === r.id ? `<div class="row" style="padding:0 10px 10px">${hidden ? '<button class="btn teal" data-a="restore" style="flex:1">استرجاع</button>'
        : `<a class="btn teal" href="tel:${esc(r.phone_norm ? '+' + r.phone_norm : r.phone)}" style="flex:1;text-align:center">اتصال</a><a class="btn gold" target="_blank" rel="noopener" href="https://wa.me/${esc(r.phone_norm)}" style="flex:1;text-align:center">واتساب</a>
           <button class="btn" data-a="edit" style="flex:1">تعديل</button><button class="btn" data-a="del" style="flex:1">حذف</button>`}</div>` : ''}</div>`).join('')
      : `<div class="muted" style="padding:14px">${hidden ? 'لا يوجد محذوفون' : 'لا يوجد حرفيون بعد'}</div>`;
    $$('.cft .phead').forEach((b) => b.addEventListener('click', () => { const id = b.closest('.cft').dataset.id; open = open === id ? null : id; load(); }));
    $$('.cft [data-a]').forEach((b) => b.addEventListener('click', () => act(b.dataset.a, rows.find((r) => r.id === b.closest('.cft').dataset.id))));
  }
  $('#q').addEventListener('input', () => { clearTimeout(t); t = setTimeout(load, 150); });
  $$('.dbt-tab[data-h]').forEach((b) => b.addEventListener('click', () => { hidden = b.dataset.h === '1'; open = null; $$('.dbt-tab[data-h]').forEach((x) => x.classList.toggle('on', x === b)); load(); }));
  $('#add').onclick = () => form(null);

  async function act(a, r) {
    try {
      if (a === 'edit') return form(r);
      if (a === 'del') { if (!await confirmBox('حذف الحرفي', `إخفاء «${r.name}» من القائمة؟ يمكن استرجاعه لاحقاً.`, 'حذف')) return; await eng.craftsmen.remove(r.id); toast('تم الحذف'); }
      if (a === 'restore') { await eng.craftsmen.restore(r.id); toast('تم الاسترجاع'); }
      open = null; load();
    } catch (e) { toast(errText(e), true); }
  }

  async function form(r) {
    const trades = await eng.craftsmen.trades();
    openModal({
      title: r ? 'تعديل حرفي' : 'حرفي جديد',
      html: `<input id="n" class="inp" placeholder="الاسم" value="${esc(r?.name)}"><input id="tr" class="inp" list="trl" placeholder="الحرفة (سباك، كهربائي…)" value="${esc(r?.trade)}">
        <datalist id="trl">${trades.map((x) => `<option value="${esc(x)}">`).join('')}</datalist>
        <input id="ph" class="inp" inputmode="tel" placeholder="الهاتف" value="${esc(r?.phone)}"><input id="di" class="inp" placeholder="الحي (اختياري)" value="${esc(r?.district)}"><div class="err" id="perr"></div>`,
      buttons: [{ label: 'إلغاء' }, { label: 'حفظ', cls: 'gold', onClick: async (_c, m) => {
        const v = { name: m.querySelector('#n').value, trade: m.querySelector('#tr').value, phone: m.querySelector('#ph').value, district: m.querySelector('#di').value };
        try { await (r ? eng.craftsmen.update(r.id, v) : eng.craftsmen.add(v)); toast('تم الحفظ'); await load(); }
        catch (e) { m.querySelector('#perr').textContent = errText(e) + (e.details?.name ? ` (${e.details.name})` : ''); return false; }
      } }],
      onOpen: (m) => m.querySelector('#n').focus(),
    });
  }
  load();
}
