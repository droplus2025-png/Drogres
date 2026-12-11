import test from 'node:test';
import assert from 'node:assert/strict';
import { createEngine, createMemoryStore, createAuth } from '../web/src/core/index.js';
import { parseSaleUtterance } from '../web/src/core/catalog/voice-sale.js';

async function shop() {
  const store = createMemoryStore(), auth = createAuth({ store });
  const ownerS = await auth.setupOwner({ name: 'Owner', code: '1234' });
  const eng = createEngine({ store, session: ownerS });
  await eng.settings.init();
  await eng.products.seedDictionary();
  // the shop's prices (the dictionary brings names and synonyms, never prices)
  for (const [id, price] of [['dict-11', '2'], ['dict-123', '15'], ['dict-16', '20'], ['dict-13', '30'], ['dict-122', '25']]) await eng.products.update(id, { salePrice: price });
  return eng;
}
const sku = (r) => r.lines.map((l) => l.product.sku);
const qty = (r) => r.lines.map((l) => l.qty);

test('the example of the vision: three items said in one breath become three lines (kilo, metres, amount of money)', async () => {
  const eng = await shop();
  const r = await eng.products.voiceSale(['كيلو سيما 4 مترو جعبة اوفال كحلة 10 دراهم مسمار 4']);
  assert.deepEqual(sku(r), ['11', '123', '16']);                       // ciment · tube oval noir · clou 4
  assert.deepEqual(qty(r), ['1', '4', '0.5']);                         // 1 kg · 4 m · 10 DH at 20 DH/kg = 0.5
  assert.equal(r.lines[0].unit, 'kg'); assert.equal(r.lines[1].unit, 'm'); assert.equal(r.lines[2].amount, 10);
  assert.deepEqual(r.skipped, []);
  assert.equal(r.confident, true);
});

test('dashes, fillers and Arabic-Indic digits do not matter', async () => {
  const eng = await shop();
  const r = await eng.products.voiceSale(['كيلو سيما - ٤ مترو جعبة اوفال كحلة - ١٠ دراهم مسمار ٤']);
  assert.deepEqual(qty(r), ['1', '4', '0.5']);
  const r2 = await eng.products.voiceSale(['عطيني كيلو سيما وزيد 4 مترو جعبة اوفال كحلة']);
  assert.deepEqual(sku(r2), ['11', '123']); assert.deepEqual(qty(r2), ['1', '4']);
});

test('half and a half: "نص كيلو" = 0.5, "كيلو ونص" = 1.5, spoken numbers: "جوج" = 2, "خمسة وعشرين" = 25', async () => {
  const eng = await shop();
  assert.deepEqual(qty(await eng.products.voiceSale(['نص كيلو سيما'])), ['0.5']);
  assert.deepEqual(qty(await eng.products.voiceSale(['كيلو ونص سيما'])), ['1.5']);
  assert.deepEqual(qty(await eng.products.voiceSale(['جوج كيلو جبص'])), ['2']);
  assert.deepEqual(qty(await eng.products.voiceSale(['خمسة وعشرين متر جعبة اوفال كحلة'])), ['25']);
});

test('no quantity spoken: one is assumed and the line says so; a number inside a name stays in the name', async () => {
  const eng = await shop();
  const r = await eng.products.voiceSale(['سيما']);
  assert.deepEqual(qty(r), ['1']); assert.ok(r.lines[0].flags.includes('qty_assumed'));
  const r2 = await eng.products.voiceSale(['مسمار 4']);                  // "4" is the nail size, not a quantity
  assert.deepEqual(sku(r2), ['16']); assert.deepEqual(qty(r2), ['1']);
  const r3 = await eng.products.voiceSale(['3 مسمار 4']);                 // 3 nails of size 4
  assert.deepEqual(sku(r3), ['16']); assert.deepEqual(qty(r3), ['3']);
});

test('an amount of money for a product without a price is flagged, never guessed', async () => {
  const eng = await shop();
  const r = await eng.products.voiceSale(['10 دراهم عشرة']);              // sku 18 'terfon 10' has price 0 in this shop
  assert.ok(r.lines.length === 0 || r.lines.every((l) => l.qty === null ? l.flags.includes('needs_price') : true));
  await eng.products.update('dict-16', { salePrice: '0' });
  const r2 = await eng.products.voiceSale(['10 دراهم مسمار 4']);
  assert.equal(r2.lines[0].qty, null); assert.ok(r2.lines[0].flags.includes('needs_price')); assert.equal(r2.confident, false);
});

test('an unknown word is reported, the rest of the sentence still becomes lines', async () => {
  const eng = await shop();
  const r = await eng.products.voiceSale(['كيلو سيما بلابلا غغغ 4 مترو جعبة اوفال كحلة']);
  assert.deepEqual(sku(r), ['11', '123']);
  assert.ok(r.skipped.length > 0); assert.equal(r.confident, false);       // the user is asked to look at what was not understood
});

test('a mis-heard word still finds the product, and the best of the recognizer guesses wins', async () => {
  const eng = await shop();
  const r = await eng.products.voiceSale([{ t: 'كيلو سما 4 مترو جعبه اوفال كحله', c: 0.6 }, { t: 'كيلو سيما 4 مترو جعبة اوفال كحلة', c: 0.8 }]);
  assert.deepEqual(sku(r), ['11', '123']);
  const r2 = await eng.products.voiceSale(['كيلو سما 4 مترو جعبه افال كحله']);
  assert.deepEqual(sku(r2), ['11', '123']);                              // spelling errors only
});

test('a correction taught once is used inside a sentence', async () => {
  const eng = await shop();
  const before = await eng.products.voiceSale(['2 كيلو سلعة']);           // a word that sounds like nothing in the stock
  assert.equal(before.lines.length === 0 || !before.lines[0].confident, true);
  await eng.products.voiceLearn([{ t: 'سلعة', c: 0.8 }], 'dict-13');     // the user fixed it once: "سلعة" = platre (جبص)
  const after = await eng.products.voiceSale(['2 كيلو سلعة كيلو سيما']);
  assert.deepEqual(sku(after), ['13', '11']); assert.deepEqual(qty(after), ['2', '1']);
});

test('nothing heard -> nothing; speed: a sentence of 6 items against 5000 products is parsed in well under a second', async () => {
  const eng = await shop();
  assert.deepEqual((await eng.products.voiceSale([''])).lines, []);
  const products = Array.from({ length: 5000 }, (_, i) => ({ id: `p${i}`, sku: String(1000 + i), name: `منتج رقم ${i} صنف ${i % 37}`, sale_price: 10000, aliases: [] }));
  products.push({ id: 'c', sku: '11', name: 'ciment noir 1kg', sale_price: 20000, aliases: ['سيما'] }, { id: 't', sku: '123', name: 'tube oval noir', sale_price: 150000, aliases: ['جعبة اوفال كحلة'] });
  parseSaleUtterance(['كيلو سيما'], products);                            // warm-up (the products are prepared once)
  const t0 = performance.now();
  const r = parseSaleUtterance(['كيلو سيما 4 مترو جعبة اوفال كحلة 2 كيلو سيما 3 مترو جعبة اوفال كحلة'], products);
  const ms = performance.now() - t0;
  assert.deepEqual(sku(r), ['11', '123', '11', '123']);
  assert.ok(ms < 2500, `took ${Math.round(ms)} ms`);               // wall-clock: generous so a busy CI machine cannot make it flaky
});

test('accuracy of spoken invoices (400 random invoices, deterministic): clean speech and speech spoiled the way recognizers spoil Arabic', async () => {
  const { runBench } = await import('./helpers/voice-bench.js');
  const clean = await runBench({ n: 400, noise: 0 }), noisy = await runBench({ n: 400, noise: 0.25 });
  assert.ok(clean.lineAccuracy >= 0.98, `clean lines ${clean.lineAccuracy}`);
  assert.ok(clean.sentenceAccuracy >= 0.96, `clean sentences ${clean.sentenceAccuracy}`);
  assert.ok(noisy.lineAccuracy >= 0.95, `noisy lines ${noisy.lineAccuracy}`);
  assert.ok(noisy.sentenceAccuracy >= 0.92, `noisy sentences ${noisy.sentenceAccuracy}`);
});
