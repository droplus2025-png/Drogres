// One error type for everything that talks to the server. `kind` is what the app reacts to; `code` is the server's own code.
export class CloudError extends Error {
  constructor(kind, code, message = code) { super(message); this.kind = kind; this.code = code; }
}
const KINDS = [
  ['BAD_LINK_CODE', 'badcode'], ['UNAUTHORIZED', 'revoked'], ['EPOCH_CHANGED', 'epoch'], ['MAIN_ONLY', 'main_only'], ['IS_MAIN', 'is_main'],
  ['SUBSCRIPTION_REQUIRED', 'subscription'], ['QUOTA_EXCEEDED', 'quota'], ['RATE_LIMITED', 'rate'],
  ['BAD_LICENSE_CODE', 'badlicense'], ['TOO_MANY_ATTEMPTS', 'attempts'], ['FORBIDDEN', 'forbidden'], ['BAD_INPUT', 'input'],
];
// server text (or a thrown message) -> CloudError
export function toCloudError(text, status = 400) {
  const t = String(text || '');
  const hit = KINDS.find(([m]) => t.includes(m));
  if (hit) return new CloudError(hit[1], hit[0]);
  return new CloudError(status >= 500 || status === 0 ? 'network' : 'server', 'SERVER', `${status} ${t.slice(0, 200)}`);
}
