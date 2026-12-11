// Background synchronisation. Offline-first: the program never waits for the network.
//   push : rows waiting in the outbox -> server        pull : what other devices did -> merged here
// Runs by itself: when the connection comes back, when the app becomes visible, every 30 s, 2 s after a local change.
//
// Device rules (the server enforces them too, see server/migrations):
//   * the device that creates the shop is the MAIN device (the owner's). Every other device joins with a one-time invitation and is secondary.
//   * a secondary device that joins is WIPED first (operations, stock, accounts, everything) and takes the main device's data.
//   * a secondary device that is disconnected (or whose link is dissolved) WIPES itself at its next contact with the server.
//   * when the main device resets or restores its data, every secondary wipes itself and downloads the main data again.
//   * only the main device can disconnect a device, reset the shop or dissolve the link.
import { isLocalOnly } from '../data/local-keys.js';
import { CloudError } from '../cloud/errors.js';
export { CloudError as SyncError };

// ---------------------------------------------------------------- credentials: {shop, secret}, kept on THIS device only
// The server stores only a hash of the secret. A link code is just a one-time invitation (24 h): it is never a credential.
const CRED_KEY = 'drogres_cloud';
export const credentialStore = {
  get: () => { try { return JSON.parse(localStorage.getItem(CRED_KEY) || 'null'); } catch { return null; } },
  set: (c) => localStorage.setItem(CRED_KEY, JSON.stringify({ shop: c.shop, secret: c.secret })),
  clear: () => { try { localStorage.removeItem(CRED_KEY); } catch { /* nothing to clear */ } },
};

const PULL_PAGE = 500;
const OVERLAP = 0;            // no re-reading: the server hands out seq numbers under a per-shop lock held until commit (drg_push), so a row can never appear late with an older seq.
                              // (It was 100: every idle pull of a 2-device shop downloaded ~15 KB of rows already merged: ~800 GB/month of pointless egress at 1000 shops.)

export function createSync({ store, meta, transport, deviceId, credStore = credentialStore, deviceName = '', now = () => new Date(), intervalMs = 30000, onDetached = () => {} }) {
  let st = { state: 'off', pending: 0, last: null, error: null, role: null };
  const listeners = [];
  let running = null, again = false, timer = null, debounce = null, started = false;
  let activity = false, idle = 0;                // adaptive polling: after 10 empty cycles in a row the device asks 3x less often (1500 idle devices = 50 req/s otherwise)
  const set = (patch) => { st = { ...st, ...patch }; listeners.forEach((l) => l(st)); };
  const refreshPending = async () => { st.pending = await meta.outboxCount(); };
  const loadRole = async () => { const r = (await meta.get('linked', false)) ? await meta.get('role', null) : null; set({ role: r }); return r; };
  const needT = () => { if (!transport) throw new CloudError('server', 'SYNC_NOT_CONFIGURED'); return transport; };

  // everything this device holds goes into the outbox (main device: first link, and after a reset/restore)
  async function queueAll() {
    const all = store.export(), items = [], t0 = now().toISOString();
    for (const [table, rows] of Object.entries(all)) for (const row of rows) {
      if (isLocalOnly(table, row.key)) continue;
      items.push({ table, pk: table === 'settings' ? row.key : table === 'sku_registry' ? row.sku : row.id, u: row.updated_at || row.created_at || t0 });
    }
    await meta.markAll(items);
    await refreshPending();
  }

  // ---- secondary device: throw EVERYTHING away and take the main device's data
  async function downloadAll(cred) {
    await meta.set('cursor', 0);
    for (let i = 0; i < 4000; i++) {
      const cursor = await meta.get('cursor', 0);
      const res = await transport.pull(cred, deviceId, await meta.get('epoch', null), cursor, PULL_PAGE, true);
      const rows = res.rows || [];
      if (rows.length) await store.applyRemote(rows, new Map(), { deviceId, now });
      if (res.last > cursor) await meta.set('cursor', res.last);
      if (rows.length < PULL_PAGE) return;
    }
  }
  async function adopt(cred) {
    await meta.set('adopting', true);               // if the app closes now, the next start finishes the job
    const mine = await store.transaction((tx) => tx.get('settings', 'voice_stats')).catch(() => null);   // the voice counters belong to THIS device only
    await store.replaceAll(mine ? { settings: [mine] } : {});   // memory + disk + outbox: nothing of the old data (and nothing unsent) survives
    await downloadAll(cred);
    await meta.set('adopting', false);
  }
  // disconnected / dissolved: this device becomes an empty, unlinked device
  async function detach(why) {
    await store.replaceAll({});
    await meta.clearAll();
    credStore.clear();
    set({ state: 'off', pending: 0, error: null, role: null, last: null });
    await onDetached(why);
  }

  // ---- main device: after a reset / restore the server copy is replaced by this device's data
  async function resetEpoch(cred) {
    const r = await transport.newEpoch(cred, deviceId);
    await meta.set('epoch', r.epoch);
    await meta.set('cursor', 0);
    await queueAll();
    await meta.set('epoch_dirty', false);
  }

  async function pushAll(cred) {
    const epoch = await meta.get('epoch', null);
    for (let i = 0; i < 100; i++) {
      const ob = await meta.outbox(200);
      if (!ob.length) return;
      const rows = [];
      for (const e of ob) {
        const row = store.peek(e.table, e.pk);
        if (row) rows.push({ t: e.table, k: String(e.pk), d: row, u: e.u });
      }
      if (rows.length) { await transport.push(cred, deviceId, epoch, rows); activity = true; }
      await meta.ack(ob);
    }
  }
  async function pullAll(cred) {
    let local = 0;
    for (let i = 0; i < 400; i++) {
      const cursor = await meta.get('cursor', 0);
      const res = await transport.pull(cred, deviceId, await meta.get('epoch', null), Math.max(0, cursor - OVERLAP), PULL_PAGE, false);
      const rows = res.rows || [];
      if (rows.length) {
        activity = true;
        const r = await store.applyRemote(rows, await meta.outboxMap(), { deviceId, now });
        if (r.settled.length) await meta.drop(r.settled);
        local += r.local;
      }
      if (res.last > cursor) await meta.set('cursor', res.last);
      if (rows.length < PULL_PAGE) break;
    }
    return local;
  }

  async function cycle(cred) {
    const role = await meta.get('role', null);
    if (role === 'secondary' && await meta.get('adopting', false)) { await adopt(cred); return; }     // an interrupted download is redone
    if (role === 'main' && await meta.get('epoch_dirty', false)) await resetEpoch(cred);
    for (let round = 0; round < 5; round++) {
      await pushAll(cred);
      const fixes = await pullAll(cred);
      if (!fixes) break;                       // our own corrections (renamed duplicates) must go out too
    }
  }

  function syncNow() {
    if (running) { again = true; return running; }
    const cred = credStore.get();
    if (!transport || !cred) { set({ state: 'off', pending: st.pending }); return Promise.resolve(st); }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { refreshPending().then(() => set({ state: 'offline' })); return Promise.resolve(st); }
    running = (async () => {
      set({ state: 'syncing', error: null });
      try {
        await cycle(cred);
        idle = activity ? 0 : idle + 1; activity = false;
        await refreshPending();
        set({ state: 'idle', last: now().toISOString() });
      } catch (e) {
        const role = await meta.get('role', null).catch(() => null);
        if (role === 'secondary' && e.kind === 'revoked') await detach(e.kind);                                   // disconnected / link dissolved: wipe at once
        else if (role === 'secondary' && e.kind === 'epoch') {                                                    // main device reset its data
          try {
            const st2 = await transport.status(cred, deviceId);                                                        // the main device reset: take the new epoch
            await meta.set('epoch', st2.epoch);
            await adopt(cred);
            await refreshPending(); set({ state: 'idle', last: now().toISOString() });
          } catch (e2) {
            if (e2.kind === 'revoked') await detach(e2.kind);
            else set({ state: e2.kind === 'network' ? 'offline' : 'error', error: e2.kind === 'network' ? null : e2.message });
          }
        } else {
          await refreshPending().catch(() => {});
          if (e.kind === 'subscription') set({ state: 'locked', error: e.code });                                    // trial over: sync waits for a subscription code
          else if (e.kind === 'quota' || e.kind === 'rate') set({ state: 'limited', error: e.code });
          else if (e.kind === 'network') set({ state: 'offline', error: null });
          else set({ state: 'error', error: e.message });
        }
      } finally {
        running = null;
        if (again) { again = false; setTimeout(syncNow, 1500); }
      }
      return st;
    })();
    return running;
  }

  const wake = () => { idle = 0; return syncNow(); };
  const hidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';
  const nextDelay = () => Math.min(180000, intervalMs * (idle >= 10 ? 3 : 1) * (hidden() ? 2 : 1)) * (0.8 + Math.random() * 0.4);   // +-20 %: devices that started together do not stay in lockstep
  function schedule() { clearTimeout(timer); timer = setTimeout(async () => { await syncNow().catch(() => {}); if (started) schedule(); }, nextDelay()); }

  function onLocalChange() {                   // 2 s after the last local change, if something waits to be sent
    clearTimeout(debounce); idle = 0;
    debounce = setTimeout(async () => {
      const n = await meta.outboxCount().catch(() => 0);
      if (st.pending !== n) set({ pending: n });
      if (n && credStore.get()) syncNow();
    }, 2000);
  }
  const mainOnly = async () => { if ((await meta.get('role', null)) !== 'main') throw new CloudError('main_only', 'MAIN_ONLY'); return credStore.get(); };

  return {
    get status() { return st; },
    get role() { return st.role; },
    get configured() { return !!transport; },
    onStatus(fn) { listeners.push(fn); fn(st); },
    syncNow,
    async start() {
      if (started) return; started = true;
      await loadRole();
      store.onCommit(onLocalChange);
      if (typeof window !== 'undefined') {
        window.addEventListener('online', wake);
        window.addEventListener('offline', () => set({ state: credStore.get() ? 'offline' : 'off' }));
        document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') wake(); });
      }
      schedule();
      await refreshPending();
      syncNow();
    },
    stop() { clearTimeout(timer); clearTimeout(debounce); started = false; },
    // does this device still have to finish downloading the main device's data? (the app must not offer the first-setup screen then)
    async isAdopting() { return (await meta.get('role', null)) === 'secondary' && (await meta.get('adopting', false)); },

    // This device becomes the MAIN device: the server creates the shop (and starts its free month, by the SERVER clock). Everything here goes up.
    async linkMain() {
      if (await meta.get('linked', false)) throw new CloudError('server', 'ALREADY_LINKED');
      const r = await needT().create(deviceId, deviceName);
      credStore.set({ shop: r.shop, secret: r.secret });
      await meta.set('linked', true); await meta.set('role', 'main'); await meta.set('epoch', r.epoch); await meta.set('cursor', 0); await meta.set('epoch_dirty', false);
      await loadRole();
      await queueAll();
      return syncNow();
    },
    // This device becomes a SECONDARY device. A wrong invitation is refused BEFORE anything is erased.
    // After the invitation is accepted, all of this device's data is erased and replaced by the main device's data.
    async linkSecondary(invite) {
      if (await meta.get('linked', false)) throw new CloudError('server', 'ALREADY_LINKED');
      const j = await needT().join(String(invite || '').trim(), deviceId, deviceName);
      credStore.set({ shop: j.shop, secret: j.secret });
      await meta.set('linked', true); await meta.set('role', 'secondary'); await meta.set('epoch', j.epoch);
      await loadRole();
      await adopt({ shop: j.shop, secret: j.secret });
      await refreshPending();
      set({ state: 'idle', last: now().toISOString() });
      return st;
    },

    // ---- main device only
    cred: () => credStore.get(),
    async invite() { return needT().invite(await mainOnly(), deviceId); },                       // one-time code, valid 24 h
    async devices() { return needT().devices(await mainOnly(), deviceId); },
    async revokeDevice(id) { return needT().revoke(await mainOnly(), deviceId, id); },
    async setProfile(profile) { return needT().setProfile(await mainOnly(), deviceId, profile); },   // name / city / contact the owner agrees to give the publisher
    // subscription: what the server says (trial end, paid until, quota use) and activating a code
    async subscription() { const c = credStore.get(); if (!c) return null; return needT().status(c, deviceId); },
    async redeem(code) { return needT().redeem(await mainOnly(), deviceId, String(code || '').trim()); },
    // suggestions to the publisher (any linked device)
    // paid features that live on the server. The pending operations are pushed first so the report sees this very minute.
    async report(kind, params) { const c = credStore.get(); if (!c) throw new CloudError('revoked', 'UNAUTHORIZED'); await syncNow().catch(() => {}); return needT().report(c, deviceId, kind, params); },
    async suggest(kind, body) { const c = credStore.get(); if (!c) throw new CloudError('revoked', 'UNAUTHORIZED'); return needT().suggest(c, deviceId, kind, body); },
    async mySuggestions() { const c = credStore.get(); if (!c) return []; return needT().mySuggestions(c, deviceId); },
    // main device: leave the link for good. Secondary devices wipe themselves at their next contact. This device keeps its data.
    async dissolve() {
      await needT().dissolve(await mainOnly(), deviceId);
      await meta.clearAll(); credStore.clear();
      set({ state: 'off', pending: 0, error: null, role: null });
    },
    // called by the app when this device cleared tables or restored a backup (see app.js): the server copy must follow
    async noteBigChange() {
      if ((await meta.get('role', null)) !== 'main') return;
      await meta.set('epoch_dirty', true);
      syncNow();
    },
  };
}
