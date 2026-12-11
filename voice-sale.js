// Spoken invoice -> invoice lines.  "كيلو سيما 4 مترو جعبة اوفال كحلة 10 دراهم مسمار 4"  ->
//   1 kg ciment · 4 m tube oval noir · 10 DH of clou 4 (= 0.5 at 20 DH/kg).
// One dynamic program cuts the sentence into items (quantity phrase + product phrase) so that the WHOLE sentence is explained best.
// A number after a product word is read as part of the name ("مسمار 4"); a number that starts an item is its quantity.
import { normText, matchVoice, detail, SPEECH } from './voice-match.js';

const { NUMW, WORDS, UNITS, FRACTION, FILLERS } = SPEECH;
const UNITX = { ...UNITS, مترو: 'm', ميترو: 'm', متروا: 'm', كيلوا: 'kg', كيلوات: 'kg', لتر: 'l', ليتر: 'l', litro: 'l' };
const MONEY = new Set(['دراهم', 'درهم', 'دره', 'dh', 'dhs', 'dirham', 'dirhams', 'mad']);
const FILL = new Set([...FILLERS, 'و', 'مع', 'ثم', 'و زيد', 'وزيد', 'وعطيني', 'ومعاهم', 'معاهم', 'et', 'avec', 'puis']);
const ARDIGITS = '٠١٢٣٤٥٦٧٨٩';
const MAX_PHRASE = 6, ITEM_COST = 0.65, MIN_QUALITY = 0.7, SKIP_COST = 0.5, AUTO_Q = 0.85, AUTO_GAP = 0.07;
const TENS = new Set([20, 30, 40, 50, 60, 70, 80, 90]);

function lex(text) {
  const t = String(text ?? '').replace(/[٠-٩]/g, (c) => ARDIGITS.indexOf(c)).replace(/(\d)[,،٫](\d)/g, '$1.$2').replace(/[-–—،,;؛.]/g, ' ');
  const spaced = t.replace(/(\d)(\p{L})/gu, '$1 $2').replace(/(\p{L})(\d)/gu, '$1 $2');
  return spaced.split(/\s+/).filter(Boolean).map((raw) => {
    const n = normText(raw);
    const num = /^\d+(\.\d+)?$/.test(n) ? Number(n) : (WORDS[n] ?? NUMW[n] ?? null);
    return { raw, n, num, unit: UNITX[n] || null, money: MONEY.has(n), frac: FRACTION[n] ?? null, fill: FILL.has(n),
      andFrac: n.length > 2 && n[0] === 'و' && FRACTION[n.slice(1)] != null ? FRACTION[n.slice(1)] : null,
      andTens: n.length > 3 && n[0] === 'و' && TENS.has(NUMW[n.slice(1)]) ? NUMW[n.slice(1)] : null };
  });
}
const isName = (k) => !k.fill && !k.unit && !k.money;

// the quantity phrases that can start at token i: [{ len, qty, unit, amount, explicit }]; always includes "no quantity" (len 0)
function qtyOptions(T, i) {
  const out = [{ len: 0, qty: 1, unit: null, amount: null, explicit: false }];
  const a = T[i]; if (!a) return out;
  const tail = (j, base) => {                                              // after a quantity or a unit: "ونص" / "و نص" adds a half
    if (T[j]?.andFrac != null) return { len: 1, add: T[j].andFrac };
    if (T[j]?.n === 'و' && T[j + 1]?.frac != null) return { len: 2, add: T[j + 1].frac };
    return { len: 0, add: 0 };
  };
  if (a.num != null) {
    let value = a.num, j = i + 1;
    if (T[j]?.andTens != null && a.num < 10) { value += T[j].andTens; j++; }                         // "خمسة وعشرين" = 25
    if (T[j]?.money) out.push({ len: j + 1 - i, qty: null, unit: 'MAD', amount: value, explicit: true });            // "10 دراهم مسمار" = 10 DH worth
    else {
      const unit = T[j]?.unit ? T[j].unit : null, k = unit ? j + 1 : j, t = tail(k, value);
      out.push({ len: k + t.len - i, qty: value + t.add, unit, amount: null, explicit: true });
      if (unit) out.push({ len: j - i, qty: value, unit: null, amount: null, explicit: true });                       // the unit word may belong to nothing else: keep both readings
    }
  } else if (a.frac != null && T[i + 1]?.unit) {                                                       // "نص كيلو"
    out.push({ len: 2, qty: a.frac, unit: T[i + 1].unit, amount: null, explicit: true });
  } else if (a.unit) {                                                                                  // "كيلو سيما" = 1 kg ; "كيلو ونص" = 1.5
    const t = tail(i + 1, 1);
    out.push({ len: 1 + t.len, qty: 1 + t.add, unit: a.unit, amount: null, explicit: true });
  }
  return out;
}

function spanMatch(words, products, learned) {
  const phrase = words.map((k) => k.raw).join(' ');
  const r = matchVoice([{ t: phrase, c: 1 }], products, learned, 6);
  const cands = r.items.map((it) => {
    const d = detail(phrase, it.product);
    const sure = it.exact || it.learned;
    let q = sure ? Math.max(it.score, 1) : it.score * (0.55 + 0.45 * d.coverage);
    if (!sure && d.coverage < 0.6) q *= 0.7;                                                          // one word of a longer name is not a product on its own ("كحلة" of "سيما كحلة")
    return { product: it.product, q, sure };
  }).sort((x, y) => y.q - x.q);
  return { phrase, cands };
}

function parseOne(text, products, learned) {
  const T = lex(text), n = T.length, memo = new Map();
  const span = (i, j) => { const k = `${i}:${j}`; if (!memo.has(k)) memo.set(k, spanMatch(T.slice(i, j), products, learned)); return memo.get(k); };
  const best = new Array(n + 1).fill(-Infinity), how = new Array(n + 1).fill(null);
  best[0] = 0;
  for (let i = 0; i < n; i++) {
    if (best[i] === -Infinity) continue;
    const skip = T[i].fill ? 0 : SKIP_COST;                                                            // fillers cost nothing, noise costs something
    if (best[i] - skip > best[i + 1]) { best[i + 1] = best[i] - skip; how[i + 1] = { from: i, skip: true }; }
    for (const q of qtyOptions(T, i)) {
      const s0 = i + q.len;
      for (let L = 1; L <= MAX_PHRASE && s0 + L <= n; L++) {
        const words = T.slice(s0, s0 + L);
        if (!isName(words[0]) || words[0].num != null) break;                                           // a name never starts with a unit, money, filler or a number (a leading number is the quantity)
        if (words.some((k) => k.fill || k.money || k.unit)) break;               // units and money words belong to the quantity, never to a name
        if (words.every((k) => k.num != null || k.frac != null)) continue;
        if (words[L - 1].frac != null && T[s0 + L]?.unit) continue;                                      // "... نص كيلو ...": the half starts the NEXT item's quantity                                                 // a lone number or fraction word ("نص") is a quantity or a size, never a product
        const m = span(s0, s0 + L), top = m.cands[0];
        if (!top || top.q < MIN_QUALITY) continue;
        const gain = top.q + 0.03 * L + (q.explicit ? 0.04 : 0) - ITEM_COST;
        if (best[i] + gain > best[s0 + L]) { best[s0 + L] = best[i] + gain; how[s0 + L] = { from: i, q, s0, L, m }; }
      }
    }
  }
  const lines = [], skipped = []; let j = n;
  while (j > 0) {
    const h = how[j];
    if (!h) { skipped.unshift(T[j - 1].raw); j--; continue; }
    if (h.skip) { if (!T[h.from].fill) skipped.unshift(T[h.from].raw); j = h.from; continue; }
    const [a, b] = h.m.cands, flags = [];
    const price = Number(a.product.sale_price) / 10000;
    let qty = h.q.qty;
    if (h.q.amount != null) {                                                                          // "10 دراهم مسمار 4": the amount buys a quantity at the product's price
      if (price > 0) qty = Math.round((h.q.amount / price) * 1000) / 1000; else { qty = null; flags.push('needs_price'); }
    }
    const confident = (a.sure ? !b?.sure : a.q >= AUTO_Q && (!b || a.q - b.q >= AUTO_GAP));
    if (!confident) flags.push('check_product');
    if (!h.q.explicit) flags.push('qty_assumed');
    lines.unshift({ text: h.m.phrase, qty: qty == null ? null : String(qty), unit: h.q.unit === 'MAD' ? null : h.q.unit, amount: h.q.amount, quality: Math.round(a.q * 1000) / 1000, confident,
      product: { id: a.product.id, sku: a.product.sku, name: a.product.name, sale_price: a.product.sale_price },
      candidates: h.m.cands.slice(0, 5).map((c) => ({ id: c.product.id, sku: c.product.sku, name: c.product.name, q: Math.round(c.q * 1000) / 1000, row: c.product })), flags });
    j = h.from;
  }
  return { lines, skipped, total: best[n], heard: text };
}

// alts: what the recognizer heard (several guesses). The reading that explains the most of the sentence wins.
export function parseSaleUtterance(alts, products, learned = {}) {
  const list = (alts || []).map((a) => (typeof a === 'string' ? a : a?.t)).filter((t) => normText(t)).slice(0, 4);
  if (!list.length) return { lines: [], skipped: [], total: 0, heard: '', confident: false };
  let best = null;
  for (const t of list) { const r = parseOne(t, products, learned); if (!best || r.total > best.total) best = r; }
  const confident = best.lines.length > 0 && !best.skipped.length && best.lines.every((l) => l.confident && !l.flags.some((f) => f !== 'qty_assumed'));
  return { ...best, confident };
}
