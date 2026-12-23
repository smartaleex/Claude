/* ============================================================
   foodlib.js — the maths and matching behind "your foods".

   Your foods is a library that fills itself: every nutrition panel the
   AI reads, every barcode found on Open Food Facts, every number you
   correct is kept as per-100g (or per-100ml) values. Next time the same
   food comes up it is used exactly, and only the amount is estimated.

   The rule that makes logging accurate: the AI says WHAT and HOW MUCH;
   this file does the multiplying, from per-100g values, and checks the
   result adds up (4 kcal per g of protein and carbs, 9 per g of fat,
   7 per g of alcohol).

   Pure: no DOM, no storage.
   ============================================================ */

const STOP = new Set(['a', 'an', 'the', 'of', 'and', 'with', 'my', 'some', 'g', 'ml', 'x', 'in', 'on', 'for', 'to']);

export const norm = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9%.\s]/g, ' ').replace(/\s+/g, ' ').trim();
const words = s => norm(s).split(' ').filter(w => w && !STOP.has(w) && !/^\d+(\.\d+)?$/.test(w));

const r1 = n => Math.round(n * 10) / 10;

/** A GTIN (EAN-8, UPC-A, EAN-13, GTIN-14) with a correct check digit. */
export function eanValid(code){
  const c = String(code || '').replace(/\s/g, '');
  if (!/^(\d{8}|\d{12}|\d{13}|\d{14})$/.test(c)) return false;
  const d = [...c].map(Number), check = d.pop();
  const sum = d.reverse().reduce((s, n, i) => s + n * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - sum % 10) % 10 === check;
}

/** Macros for an amount, from per-100 values. */
export function scale(per100, amount){
  const k = (+amount || 0) / 100;
  return { kcal: Math.round(per100.kcal * k), p: r1(per100.p * k), c: r1(per100.c * k), f: r1(per100.f * k) };
}

/** Per-100 values from a total for an amount (how a corrected entry is learned). */
export function per100From(m, amount){
  const k = 100 / (+amount || 100);
  return { kcal: Math.round(m.kcal * k), p: r1(m.p * k), c: r1(m.c * k), f: r1(m.f * k) };
}

export const atwater = (m, alcohol = 0) => Math.round(4 * (+m.p || 0) + 4 * (+m.c || 0) + 9 * (+m.f || 0) + 7 * (+alcohol || 0));

/** Do the calories match the macros? Labels round and count fibre, so allow 15% or 40 kcal. */
export function checkMacros(m, alcohol = 0){
  const expected = atwater(m, alcohol), diff = (+m.kcal || 0) - expected;
  return { ok: Math.abs(diff) <= Math.max(40, expected * 0.15), expected, diff };
}

/** Grams in a serving string: "30 g", "250ml", "1 cup (240 ml)". null if none. */
export function servingGrams(str){
  const m = String(str || '').match(/(\d+(?:[.,]\d+)?)\s*(g|gram|grams|ml|millilitres?|milliliters?)\b/i);
  return m ? +m[1].replace(',', '.') : null;
}

/** An amount from what was typed, for a known food: "180g", "250 ml", "2 serves", "half", "1.5".
    A bare number is grams; "serve(s)" uses the food's serve size. null if it cannot tell. */
export function parseAmount(text, food){
  const t = norm(text);
  let m = t.match(/(\d+(?:\.\d+)?)\s*(g|gram|grams|ml|l|litre|litres)\b/);
  if (m) return /^l/.test(m[2]) ? +m[1] * 1000 : +m[1];
  const serve = food?.serve?.g;
  m = t.match(/(\d+(?:\.\d+)?)\s*(serve|serves|serving|servings|x)\b/);
  if (m && serve) return +m[1] * serve;
  if (/\bhalf\b/.test(t) && serve) return serve / 2;
  if (/\b(a|one) (serve|serving)\b/.test(t) && serve) return serve;
  m = t.match(/^(\d+(?:\.\d+)?)$/);
  if (m) return +m[1];
  return null;
}

/** How well a food matches some text, 0 to 1. Every word of the food's name (or an
    alias) has to appear; a brand that is named and missing counts against it. */
export function matchScore(food, text){
  const have = new Set(words(text));
  if (!have.size) return 0;
  const names = [food.name, ...(food.aliases || [])];
  let best = 0;
  for (const n of names){
    const need = words(n);
    if (!need.length) continue;
    const hit = need.filter(w => have.has(w) || have.has(w.replace(/s$/, '')) || have.has(w + 's')).length / need.length;
    best = Math.max(best, hit);
  }
  if (food.brand){
    const b = words(food.brand);
    const named = b.length && b.every(w => have.has(w));
    // Naming the brand and any word of the product is a strong hint ("the chobani yoghurt").
    best = named ? Math.min(1, Math.max(best + 0.2, best > 0 ? 0.65 : 0)) : best * 0.8;
  }
  return best;
}

/** Foods that match some text, best first. */
export function matchFoods(list, text, { limit = 4, min = 0.75 } = {}){
  return list.map(f => ({ f, s: matchScore(f, text) }))
    .filter(x => x.s >= min)
    .sort((a, b) => b.s - a.s || (b.f.uses || 0) - (a.f.uses || 0))
    .slice(0, limit).map(x => x.f);
}

/** Search the library from a search box: any word, by name, brand or barcode. */
export function searchFoods(list, q){
  const t = norm(q);
  if (!t) return [...list].sort((a, b) => (b.uses || 0) - (a.uses || 0) || (b.at || 0) - (a.at || 0));
  return list.filter(f => f.barcode === t.replace(/\s/g, '') ||
    words(q).every(w => norm(`${f.name} ${f.brand || ''} ${(f.aliases || []).join(' ')}`).includes(w)));
}

const sameFood = (a, b) => (a.barcode && b.barcode && a.barcode === b.barcode) ||
  (norm(a.name) === norm(b.name) && norm(a.brand) === norm(b.brand));

/** Add or refresh a food. Returns { list, food, added }. Newer values win; uses and aliases carry over. */
export function upsertFood(list, entry, now = Date.now()){
  const i = list.findIndex(f => sameFood(f, entry));
  if (i === -1){
    const food = { id: entry.id || 'f' + now.toString(36) + Math.random().toString(36).slice(2, 6), uses: 0, aliases: [], unit: 'g', serve: null, ...entry, at: now };
    return { list: [...list, food], food, added: true };
  }
  const old = list[i];
  const food = { ...old, ...entry, id: old.id, uses: old.uses || 0, at: now,
    barcode: entry.barcode || old.barcode || null, serve: entry.serve || old.serve || null,
    aliases: [...new Set([...(old.aliases || []), ...(entry.aliases || [])])] };
  const out = [...list]; out[i] = food;
  return { list: out, food, added: false };
}

const num = v => (v === '' || v == null || isNaN(+v)) ? null : +v;

/** A library entry from an Open Food Facts product response, or null if it has no usable numbers. */
export function offToFood(json, code){
  const p = json?.product;
  if (!p || json.status === 0) return null;
  const n = p.nutriments || {};
  let kcal = num(n['energy-kcal_100g']);
  if (kcal == null && num(n.energy_100g) != null) kcal = Math.round(num(n.energy_100g) / 4.184);   // kJ
  const pr = num(n.proteins_100g), c = num(n.carbohydrates_100g), f = num(n.fat_100g);
  if (kcal == null || pr == null || c == null || f == null) return null;
  const qty = String(p.quantity || '');
  const unit = /\d\s*(ml|l|cl)\b/i.test(qty) ? 'ml' : 'g';
  const sg = num(p.serving_quantity) || servingGrams(p.serving_size);
  return {
    name: String(p.product_name || p.generic_name || 'Product').trim(),
    brand: String(p.brands || '').split(',')[0].trim() || null,
    barcode: code, unit,
    per100: { kcal: Math.round(kcal), p: r1(pr), c: r1(c), f: r1(f) },
    serve: sg ? { g: sg, label: String(p.serving_size || `${sg}${unit}`) } : null,
    source: 'barcode',
  };
}

/** A library entry from a nutrition panel the AI read. null if the numbers are unusable. */
export function panelToFood(panel){
  const v = panel?.per100;
  if (!panel?.name || !v || [v.kcal, v.p, v.c, v.f].some(x => num(x) == null)) return null;
  const code = String(panel.barcode || '').replace(/\D/g, '');
  const sg = num(panel.serve_g);
  const unit = panel.unit === 'ml' ? 'ml' : 'g';
  return {
    name: String(panel.name).trim(), brand: panel.brand ? String(panel.brand).trim() : null,
    barcode: eanValid(code) ? code : null, unit,
    per100: { kcal: Math.round(+v.kcal), p: r1(+v.p), c: r1(+v.c), f: r1(+v.f) },
    serve: sg ? { g: sg, label: panel.serve_label || `${sg}${unit}` } : null,
    source: 'label',
  };
}

export const SOURCE_TEXT = {
  library: 'Your foods', label: 'Label', barcode: 'Barcode', web: 'Web search',
  reference: 'Reference values', manual: 'Entered', edited: 'Corrected', memory: 'Logged before',
};
