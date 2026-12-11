export const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
export const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
// the app maps these words to its own error kinds (web/src/cloud/errors.js): keep them in the body text
export const fail = (message: string, status: number) => new Response(message, { status, headers: CORS });
