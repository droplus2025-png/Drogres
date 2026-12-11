// Entry point.   const engine = createEngine({ store, session, deviceId })
// `session` comes from auth.login(code): the code decides the role, the role decides what is possible.
import { productsApi } from './catalog/products.js';
import { salesApi } from './trade/sales.js';
import { purchasesApi } from './trade/purchases.js';
import { returnsApi } from './trade/returns.js';
import { quickDetailApi } from './trade/quick-detail.js';
import { paymentsApi } from './trade/payments.js';
import { cashApi } from './trade/cash.js';
import { queriesApi } from './reports/queries.js';
import { settingsApi } from './admin/settings.js';
import { shareApi } from './messaging/share.js';
import { adminApi } from './admin/admin.js';
import { craftsmenApi } from './parties/craftsmen.js';
import { heldApi } from './trade/held.js';

export { createMemoryStore } from '../data/memory-store.js';
export { createAuth } from './security/auth.js';
export { EngineError } from './common/errors.js';
export { CATALOG } from './security/permissions.js';
export * as money from './common/money.js';

export function createEngine({ store, session, deviceId = null, mainOnly = () => true, now = () => new Date(), ids = () => globalThis.crypto.randomUUID() }) {
  const ctx = { store, access: session.access, userId: session.userId, deviceId, mainOnly, now, ids };       // mainOnly(): false on a linked secondary device
  return {
    permissions: session.permissions,                         // hide what is not allowed
    products: productsApi(ctx),
    ...salesApi(ctx),
    ...purchasesApi(ctx),
    ...returnsApi(ctx),
    ...quickDetailApi(ctx),
    ...paymentsApi(ctx),
    cash: cashApi(ctx),
    reports: queriesApi(ctx),
    settings: settingsApi(ctx),
    share: shareApi(ctx),
    admin: adminApi(ctx),
    craftsmen: craftsmenApi(ctx),
    held: heldApi(ctx),
  };
}
