// Manager approval at the counter: when the engine says "this needs the manager's code", ask for it and retry.
import { openModal } from './modal.js';
import { errText } from './errors.js';
import { CATALOG } from '../../core/index.js';
const LABEL = Object.fromEntries(CATALOG.map((p) => [p.key, p.label_ar]));

export function askApproval(app, permission) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    openModal({
      title: 'اعتماد المدير',
      html: `<div>هذه العملية تحتاج اعتماد المدير:</div><div style="color:var(--gold);font-weight:800">${LABEL[permission] || permission}</div>
        <div class="lbl">رمز الاعتماد</div><input id="ap" class="inp secret" type="text" style="text-align:center"><div class="err" id="e"></div>`,
      buttons: [
        { label: 'إلغاء', onClick: () => finish(false) },
        { label: 'اعتماد', cls: 'gold', onClick: async (_c, m) => {
          try { await app.auth.approve(app.session, m.querySelector('#ap').value, permission); finish(true); }
          catch (e) { m.querySelector('#e').textContent = errText(e); m.querySelector('#ap').select(); return false; }
        } },
      ],
      onOpen: (m) => m.querySelector('#ap').focus(),
    });
  });
}

// run an engine call; if it needs approval, ask for the code and run it again (at most 3 rounds)
export async function withApproval(app, fn) {
  for (let i = 0; ; i++) {
    try { return await fn(); }
    catch (e) {
      if (i >= 3 || e?.code !== 'PERMISSION_DENIED' || !e.details?.approvable) throw e;
      if (!(await askApproval(app, e.details.permission))) throw e;       // cancelled: the operation stays refused
    }
  }
}
