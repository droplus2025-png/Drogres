// Measures how well spoken invoices are understood: random invoices are "said" with the words sellers use (names + synonyms of the
// dictionary), optionally spoiled the way a recognizer spoils Arabic (ة/ه, أ/ا, dropped vowels, s/ṣ, k/q, t/ṭ...), then parsed.
// Deterministic (seeded). Run:  node tests/helpers/voice-bench.js 400 0.25
import { createEngine, createMemoryStore, createAuth } from '../../web/src/core/index.js';
import { DICTIONARY } from '../../web/src/core/catalog/dictionary-data.js';
import { splitSynonyms } from '../../web/src/core/catalog/voice-match.js';

const rng = (seed) => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const SWAPS = [['ة', 'ه'], ['ه', 'ة'], ['أ', 'ا'], ['إ', 'ا'], ['ص', 'س'], ['س', 'ص'], ['ق', 'ك'], ['ك', 'ق'], ['ط', 'ت'], ['ت', 'ط'], ['ض', 'د'], ['ذ', 'ز'], ['ى', 'ي']];

function spoil(word, r) {
  const a = [...word]; if (a.length < 3) return word;
  const roll = r();
  if (roll < 0.45) { const i = Math.floor(r() * a.length); for (const [x, y] of SWAPS) if (a[i] === x) { a[i] = y; break; } }
  else if (roll < 0.75) { const idx = a.map((c, i) => (/[اوي]/.test(c) && i > 0 ? i : -1)).filter((i) => i > 0); if (idx.length) a.splice(idx[Math.floor(r() * idx.length)], 1); }
  else if (roll < 0.9) { const i = 1 + Math.floor(r() * (a.length - 1)); a.splice(i, 0, a[i]); }
  else { const i = Math.floor(r() * (a.length - 1)); [a[i], a[i + 1]] = [a[i + 1], a[i]]; }
  return a.join('');
}

export async function runBench({ n = 300, noise = 0, seed = 7 } = {}) {
  const r = rng(seed);
  const store = createMemoryStore(), auth = createAuth({ store });
  const s = await auth.setupOwner({ name: 'Owner', code: '1234' });
  const eng = createEngine({ store, session: s });
  await eng.settings.init(); await eng.products.seedDictionary();
  const prices = {};
  for (const e of DICTIONARY.entries) { prices[e.sku] = [1, 2, 5, 10, 12, 15, 20, 25, 40][Math.floor(r() * 9)]; await eng.products.update(`dict-${e.sku}`, { salePrice: String(prices[e.sku]) }); }
  // what each seller would say for a product: its Arabic name and every synonym
  const says = DICTIONARY.entries.map((e) => ({ sku: e.sku, forms: splitSynonyms([e.ar, e.syn].join('\n')).filter((w) => /[\u0600-\u06FF]/.test(w)) })).filter((x) => x.forms.length);
  // a form that two products share (e.g. the bare word "سيما") is ambiguous BY THE DICTIONARY, not by the parser: it is not scored
  const owners = new Map(); for (const x of says) for (const f of x.forms) owners.set(f, (owners.get(f) || new Set()).add(x.sku));
  const pick = (arr) => arr[Math.floor(r() * arr.length)];
  const SEP = [' ', ' - ', ' و ', ' وزيد ', ' '];
  let lines = 0, lineOk = 0, sentences = 0, sentOk = 0, skuOk = 0; const fails = [];
  for (let k = 0; k < n; k++) {
    const count = 1 + Math.floor(r() * 4), truth = [], parts = [], used = new Set();
    while (truth.length < count) {
      const x = pick(says); if (used.has(x.sku)) continue;
      const form = pick(x.forms.filter((f) => owners.get(f).size === 1)); if (!form) continue;
      used.add(x.sku);
      const w = noise ? form.split(' ').map((t) => (r() < noise ? spoil(t, r) : t)).join(' ') : form;
      const price = prices[x.sku], kind = r();
      let say, qty;
      if (kind < 0.25) { qty = 1 + Math.floor(r() * 9); say = `${qty} ${pick(['كيلو', 'متر', 'لتر', ''])} ${w}`; }
      else if (kind < 0.45) { qty = 1; say = `${pick(['كيلو', 'متر', 'لتر'])} ${w}`; }
      else if (kind < 0.6) { qty = 0.5; say = `نص ${pick(['كيلو', 'متر', 'لتر'])} ${w}`; }
      else if (kind < 0.75) { qty = 2; say = `جوج ${w}`; }
      else if (kind < 0.9) { const amount = price * pick([1, 2, 3, 5]); qty = Math.round((amount / price) * 1000) / 1000; say = `${amount} دراهم ${w}`; }
      else { qty = 3 + Math.floor(r() * 5); say = `${qty} ${w}`; }
      truth.push({ sku: x.sku, qty }); parts.push(say.replace(/\s+/g, ' ').trim());
    }
    let said = parts[0]; for (let i = 1; i < parts.length; i++) said += pick(SEP) + parts[i];
    const out = await eng.products.voiceSale([said]);
    sentences++; lines += truth.length;
    const got = out.lines.map((l) => ({ sku: l.product.sku, qty: Number(l.qty) }));
    let all = got.length === truth.length;
    truth.forEach((t, i) => { const g = got[i]; const okSku = g && g.sku === t.sku, ok = okSku && Math.abs(g.qty - t.qty) < 0.0011; if (okSku) skuOk++; if (ok) lineOk++; else all = false; });
    if (all) sentOk++; else if (fails.length < 8) fails.push({ said, truth: truth.map((t) => `${t.sku}x${t.qty}`).join(' '), got: got.map((g) => `${g.sku}x${g.qty}`).join(' ') });
  }
  return { sentences, sentenceAccuracy: sentOk / sentences, lines, lineAccuracy: lineOk / lines, productAccuracy: skuOk / lines, fails };
}

if (process.argv[1]?.endsWith('voice-bench.js')) {
  const n = Number(process.argv[2]) || 300, noise = Number(process.argv[3]) || 0;
  const t0 = Date.now(), res = await runBench({ n, noise });
  console.log(JSON.stringify({ ...res, fails: undefined, ms: Date.now() - t0 }, null, 1)); console.table(res.fails);
}
