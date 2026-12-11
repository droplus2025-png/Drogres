// Settings rows that belong to ONE device: they are never sent to the other devices (no outbox, ignored when received).
const LOCAL = new Set(['login_guard', 'approval_guard', 'voice_stats']);   // wrong-code counters, voice-search counters
export const isLocalOnly = (table, key) => table === 'settings' && LOCAL.has(key);
