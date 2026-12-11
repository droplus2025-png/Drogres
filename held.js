// Held invoices ("تعليق فاتورة", 3 at most): park this cart, serve someone else, come back to it.
import { esc } from '../kit/dom.js';
import { openModal, confirmBox } from '../kit/modal.js';
import { toast } from '../kit/toast.js';
import { errText } from '../kit/errors.js';
import { money } from '../kit/format.js';

export async function holdCart(app, cart, totalCents) {
  try { await app.engine.held.hold({ lines: cart, total: totalCents }); toast('⏸ تم تعليق الفاتورة'); return true; }
  catch (e) { toast(errText(e), true, 3500); return false; }
}
// the label of the recall button: how many are waiting
export async function heldLabel(app) {
  const n = await app.engine.held.count().catch(() => 0);
  return { n, text: n ? `⏯ المعلّقة (${n})` : '⏯ المعلّقة' };
}
// a list of the held invoices (time, items, total): recall one (resolves its lines) or delete it. Resolves null when closed.
export function pickHeld(app) {
  const eng = app.engine;
  return new Promise((resolve) => {
    let picked = false;
    openModal({
      title: 'الفواتير المعلّقة', html: '<div id="hl" style="display:flex;flex-direction:column;gap:8px"></div>',
      buttons: [{ label: 'إغلاق', onClick: () => { if (!picked) resolve(null); } }],
      onOpen: (m, close) => {
        const draw = async () => {
          const rows = await eng.held.list();
          if (!rows.length) { m.querySelector('#hl').innerHTML = '<div class="muted">لا توجد فواتير معلّقة</div>'; return; }
          m.querySelector('#hl').innerHTML = rows.map((r) => `<div class="card" data-id="${r.id}" style="display:flex;flex-direction:column;gap:6px">
            <div style="display:flex;justify-content:space-between"><b>${new Date(r.created_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} · ${r.items} أصناف</b><b style="color:var(--gold)" dir="ltr">${money(r.total)}</b></div>
            <div class="muted" style="font-size:.85rem">${esc(r.lines.slice(0, 3).map((l) => l.name).join('، '))}${r.lines.length > 3 ? '…' : ''}</div>
            <div class="row"><button class="btn gold" data-a="recall" style="flex:2">استدعاء</button><button class="btn red" data-a="del" style="flex:1">حذف</button></div></div>`).join('');
          m.querySelectorAll('button[data-a]').forEach((b) => b.addEventListener('click', async () => {
            const id = b.closest('.card').dataset.id;
            try {
              if (b.dataset.a === 'del') { if (await confirmBox('حذف فاتورة معلّقة', 'ستُحذف هذه الفاتورة المعلّقة نهائياً', 'حذف', 'إلغاء')) { await eng.held.discard(id); draw(); } return; }
              const lines = await eng.held.recall(id), keep = [], gone = [];
              for (const l of lines) {                                   // a product deleted meanwhile cannot be sold: it is dropped and said
                if (l.kind !== 'product') { keep.push(l); continue; }
                const found = (await eng.products.search(String(l.sku || l.name), 5).catch(() => [])).some((p) => p.id === l.productId && !p.deleted_at);
                (found ? keep : gone).push(l);
              }
              picked = true; resolve(keep); close();
              if (gone.length) toast(`حُذفت من الفاتورة (المنتج لم يعد موجوداً): ${gone.map((l) => l.name).join('، ')}`, true, 5000);
            } catch (e) { toast(errText(e), true, 3500); }
          }));
        };
        draw();
      },
    });
  });
}
