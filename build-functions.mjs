// Copies the shared logic AND every file it imports (the app's own accounting / report code) next to the Edge Functions, keeping relative paths,
// so the functions run exactly the code the tests verified. Run before `supabase functions deploy`.
import { readFileSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, resolve, relative, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..'), OUT = join(ROOT, 'server/functions/_shared');
const seen = new Set();
function walk(file) {
  if (seen.has(file)) return;
  seen.add(file);
  const src = readFileSync(file, 'utf8');
  for (const m of src.matchAll(/(?:import|export)[^'"]*?from\s*['"](\.[^'"]+)['"]/g)) walk(resolve(dirname(file), m[1]));
}
walk(join(ROOT, 'server/shared/logic.js'));
rmSync(OUT, { recursive: true, force: true });
for (const f of seen) { const to = join(OUT, relative(ROOT, f)); mkdirSync(dirname(to), { recursive: true }); writeFileSync(to, readFileSync(f)); }
console.log(`copied ${seen.size} files to server/functions/_shared`);
