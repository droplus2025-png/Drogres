// The application object: session, engine, router. No screen logic here and no accounting.
import { createEngine } from '../core/index.js';
import { toast } from '../ui/kit/toast.js';
import { errText } from '../ui/kit/errors.js';
import { ROUTES } from './routes.js';
import { withApproval } from '../ui/kit/approval.js';
import { enableShell, disableShell } from '../ui/shell.js';

export const app = { screen: null, session: null, engine: null, cfg: null, store: null, auth: null, persist: null, deviceId: null, updatePending: false };

app.withApproval = (fn) => withApproval(app, fn);     // run an engine call; ask for the manager's code if it needs one
app.go = async (name, params = {}) => {
  app.screen = name;
  try {
    const render = await (ROUTES[name] || ROUTES.soon)();
    if (!ROUTES[name]) params = { title: params.title || 'قريباً' };
    await render(app, params);
    app.afterGo?.(name, params);
  } catch (e) { console.error(e); toast(errText(e), true, 4000); }
};

app.startSession = async (session) => {
  app.session = session;
  app.engine = createEngine({ store: app.store, session, deviceId: app.deviceId, mainOnly: () => true });
  await app.engine.settings.init();
  await app.engine.products.seedDictionary().catch(() => {});      // a new shop gets the dictionary products (owner only, once per dictionary version)
  app.cfg = await app.engine.settings.get();
  enableShell(app);                                                    // computer: the side rail (hidden by CSS on a phone)
  app.go('home');
};
app.refreshCfg = async () => { app.cfg = await app.engine.settings.get(); };
app.logout = () => {
  disableShell(app);
  app.session = null; app.engine = null; app.cfg = null;
  app.go('login');
  try { window.close(); } catch { /* a browser tab cannot close itself: the login screen stays and protects the data */ }
};
