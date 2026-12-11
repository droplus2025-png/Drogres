// Fill these two values after creating the Supabase project (Project Settings > API).
// The anon key is PUBLIC by design: every table is closed to it (RLS), only the drg_* functions answer, and each one checks the caller itself.
// NEVER put the service_role key anywhere in this repository.
export const CLOUD = globalThis.__DROGRES_CLOUD__ || { url: '', key: '' };
export const cloudConfigured = () => !!(CLOUD.url && CLOUD.key);
