import '../ui/kit/viewport.js';
import '../ui/kit/inputs.js';
import '../ui/kit/press.js';
import { createMemoryStore, createAuth } from '../core/index.js';
import { openPersist } from '../data/idb-persist.js';
import { createSync } from '../sync/sync.js';
import { supabaseTransport } from '../cloud/transport.js';
import { CLOUD, cloudConfigured } from '../cloud/config.js';
import { toast } from '../ui/kit/toast.js';
import { errText } from '../ui/kit/errors.js';
import { setVoiceGate } from '../ui/kit/mic.js';
import { createInstall } from '../cloud/install.js';
import { NOTICE_KEY } from './notice.js';
import { APP_VERSION } from '../version.js';
import { app } from './app.js';

const DEVICE_KEY = 'drogres_device_id';
app.deviceId = localStorage.getItem(DEVICE_KEY) || (() => { const id = crypto.randomUUID(); localStorage.setItem(DEVICE_KEY, id); return id; })();

// updates are applied only from the home or login screen (never in the middle of a sale)
async function checkUpdate() {
  try {
    const v = (await (await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' })).json()).version;
    if (v && v !== APP_VERSION && (app.screen === 'home' || app.screen === 'login')) { app.updatePending = true; setTimeout(() => location.reload(), 600); }
  } catch { /* offline */ }
}

async function boot() {
  app.persist = await openPersist('drogres-db');
  const state = await app.persist.load();
  app.store = createMemoryStore(Object.keys(state).length ? state : undefined, { persist: (c, o) => app.persist.persist(c, o) });
  app.auth = createAuth({ store: app.store, deviceId: app.deviceId });
  app.sync = createSync({ store: app.store, meta: app.persist.meta, transport: cloudConfigured() ? supabaseTransport(CLOUD) : null, deviceId: app.deviceId,
    deviceName: `جهاز ${app.deviceId.slice(0, 4)}`,
    onDetached: () => { sessionStorage.setItem(NOTICE_KEY, 'تم فصل هذا الجهاز ومُسحت كل بياناته'); location.reload(); } });
  await app.sync.start();
  // WhatsApp invoices and voice entry: free for a month from the install, then a subscription (the server decides, per install)
  app.install = createInstall({ transport: cloudConfigured() ? supabaseTransport(CLOUD) : null, deviceId: app.deviceId });
  app.install.ensure();
  setVoiceGate(async () => {
    try {
      if ((await app.install.status()).entitled) return true;
      toast(errText({ code: 'FEATURE_LOCKED' }), true, 4500); return false;
    } catch (e) { toast(errText(e), true, 3500); return false; }
  });
  const notice = sessionStorage.getItem(NOTICE_KEY);
  if (notice) { sessionStorage.removeItem(NOTICE_KEY); setTimeout(() => toast(notice, false, 4500), 400); }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkUpdate(); });
  setInterval(checkUpdate, 60 * 60 * 1000);
  checkUpdate();
  if (await app.sync.isAdopting()) return app.go('adopting');       // a linked device that has not finished downloading the main device's data
  app.go((await app.auth.hasOwner()) ? 'login' : 'setup');
}
boot().catch((e) => { console.error(e); document.getElementById('app').innerHTML = `<div class="center"><div class="err">تعذّر تشغيل البرنامج: ${String(e.message).replace(/</g, '&lt;')}</div></div>`; });
window.__app = app;      // handy for debugging / tests
