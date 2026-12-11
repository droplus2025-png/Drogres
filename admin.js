import { mount, $ } from '../kit/dom.js';
import { header } from '../kit/header.js';
import { renderSubscriptionCard, renderSyncCard, renderSuggestionsCard } from './cloud-cards.js';
import { renderApprovalCard, renderTeamCard } from './team-cards.js';
import { renderSettingsCard, renderBackupCard } from './admin-cards.js';

// Administration (owner): reports, shop settings, backup, employees and approvals, then the cloud cards.
export async function renderAdmin(app) {
  mount(`<div class="screen">${header('الإدارة')}<div class="body cards" id="b">
    <button class="card" id="cRep" style="text-align:center;font-weight:800;color:var(--gold)">📊 التقارير والإحصائيات</button><div class="card" id="cSet"></div><div class="card" id="cBack"></div><div class="card" id="cTeam"></div><div class="card" id="cApprove"></div><div class="card" id="cSub"></div><div class="card" id="cSync"></div><div class="card" id="cSug"></div></div></div>`);
  $('#hdrBack').onclick = () => app.go('home');
  const redraw = () => { renderSubscriptionCard(app, $('#cSub')); renderSuggestionsCard(app, $('#cSug')); };
  app.refreshCloudCards = () => { renderSyncCard(app, $('#cSync')); redraw(); };
  $('#cRep').onclick = () => app.go('reports');
  renderSettingsCard(app, $('#cSet')); renderBackupCard(app, $('#cBack'));
  renderTeamCard(app, $('#cTeam')); renderApprovalCard(app, $('#cApprove'));
  app.refreshCloudCards();
  app.sync.onStatus((s) => { if ($('#cSub') && s.state !== 'syncing') renderSubscriptionCard(app, $('#cSub')); });
}
