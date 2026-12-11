// The install's free month (WhatsApp invoices, voice entry, local reports). Anchored on the SERVER clock from the first online start;
// the app keeps only a random secret that proves "this is the same install". Sync is NOT part of it: sync needs a subscription from day one.
import { CloudError } from './errors.js';

const KEY = 'drogres.install';
const STATE_KEY = 'drogres.install.state';
const secretStore = {
  last: () => { try { return JSON.parse(localStorage.getItem(STATE_KEY) || 'null'); } catch { return null; } },
  saveLast: (st) => { try { localStorage.setItem(STATE_KEY, JSON.stringify(st)); } catch { /* ignore */ } },
  get: () => { try { return localStorage.getItem(KEY); } catch { return null; } },
  make: () => { const s = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, '0')).join(''); try { localStorage.setItem(KEY, s); } catch { /* private mode: asks again next time */ } return s; },
};

export function createInstall({ transport, deviceId, store = secretStore, now = () => Date.now(), ttlMs = 10 * 60 * 1000 }) {
  let cache = null;                                           // { at, state }
  const secret = () => store.get() || store.make();
  const need = () => { if (!transport) throw new CloudError('network', 'NO_CLOUD', 'cloud is not configured'); return transport; };

  // -> { entitled, trial_ends, paid_until }  (cached for ttlMs; force = ask again). Throws a CloudError when the server cannot be reached.
  async function status(force = false) {
    if (!force && cache && now() - cache.at < ttlMs) return cache.state;
    try {
      const state = await need().install(deviceId, secret());
      cache = { at: now(), state }; store.saveLast?.(state);
      return state;
    } catch (e) {
      // offline: trust the last answer of the server while its own end dates have not passed on this clock (the voice / WhatsApp calls need the internet anyway)
      const last = e.kind === 'network' ? store.last?.() : null;
      const open = last && [last.trial_ends, last.paid_until].some((d) => d && now() < Date.parse(d));
      if (open) return { ...last, entitled: true, offline: true };
      throw e;
    }
  }
  return {
    get configured() { return !!transport; },
    status,
    forget() { cache = null; },
    // WhatsApp text + link, formatted by the server for an entitled install
    async message(kind, payload) {
      try { return await need().message(deviceId, secret(), kind, payload); }
      catch (e) { if (e.kind === 'subscription') cache = null; throw e; }
    },
    // quiet start-up registration: the free month begins the first time the app reaches the server
    async ensure() { try { await status(true); } catch { /* offline: tried again at the next start */ } },
  };
}
