/* ============================================================
   food-ai.js — how a meal turns into numbers.

   The method, in the order a dietitian would work:
     1. Name every component, hidden ones included (oil, butter, sauce,
        milk in the coffee).
     2. Pin down the amount of each in grams or ml: what was said first,
        then the pack or serve, then a typical Australian portion, with
        raw versus cooked kept straight.
     3. Find per-100 values from the most trusted source available:
        your foods > a panel in the photo > the brand or a retailer via
        web search > standard reference values.
     4. The app multiplies, not the model, and checks the calories agree
        with the macros.
   Any nutrition panel read along the way is handed back to be saved.

   Pure: builds the prompt and turns the reply into loggable items.
   ============================================================ */

import { scale, checkMacros, matchFoods, norm } from './foodlib.js';

const foodLine = f => `- id ${f.id}: ${f.brand ? f.brand + ' ' : ''}${f.name}, per 100${f.unit}: ${f.per100.kcal} kcal, P ${f.per100.p}, C ${f.per100.c}, F ${f.per100.f}${f.serve ? `, serve ${f.serve.g}${f.unit}` : ''}`;

/** The prompt. known: library foods that may be in this meal (sent with exact values).
    before: components he has logged before, with the values he kept (same idea, for consistency). */
export function mealPrompt({ desc, meal, hasPhoto, known = [], before = [], search = false }){
  const lib = known.length ? `
YOUR FOODS (his own saved values, exact). If a component is one of these, use its numbers unchanged and set "lib" to its id:
${known.map(foodLine).join('\n')}
` : '';
  const prev = before.length ? `
LOGGED BEFORE (values he kept last time). If a component is one of these, use its per-100 values unchanged and set "lib" to its id; only the amount may differ:
${before.map(foodLine).join('\n')}
` : '';
  return `You are the nutrition engine of an Australian macro tracker. Work like a dietitian.
What he said (may include amounts): "${desc || 'nothing, go by the photo'}"
Meal: ${meal}
${hasPhoto ? 'Photo(s) attached.' : 'No photo; work from the words.'}
${lib}${prev}
METHOD
1. Components: list everything actually eaten or drunk, including hidden extras: cooking oil or butter, sauces, dressings, cheese, milk and sugar in coffee. Up to 8 components; merge trivia (herbs, spices). A named menu item (a McChicken, a Big Mac, a burrito bowl) is one component: do not break it into bun, patty and sauce.
2. Amount: grams (ml for drinks) of each, as eaten.
   - Stated amounts win ("180g", "2 eggs", "ate 4/5"). Scale a pack or serve by the fraction eaten.
   - Otherwise the label's serve or pack size, else a typical Australian portion. In photos, size things against the plate (about 26 cm), cutlery, hands or packaging.
   - Keep raw and cooked straight: per-100 values must match the state the amount is in (cooked white rice about 130 kcal/100g, dry about 360).
   - Pan-fried, roasted or stir-fried with no oil mentioned: add about 1 teaspoon (5 g) of oil per serve as its own component.
   - Café coffee in Australia: small about 220 ml, regular about 350 ml, large about 450 ml of drink, mostly milk for milk coffees; full cream milk unless he says otherwise.
   - Alcohol: put the grams of pure alcohol in "alcohol_g" (a standard drink is 10 g). Its energy is in kcal but not in P, C or F.
3. Per 100 g or ml, from the most trusted source you have:
   a. YOUR FOODS above, exactly.
   b. A nutrition panel in the photo: read the per-100 column (Australian panels show per serve and per 100). Energy in kJ: kcal = kJ / 4.184.
   c. Chain food (McDonald's, KFC, Hungry Jack's, Guzman y Gomez, Subway, Nando's, Starbucks and the like) and packaged products: the chain's or brand's published Australian nutrition information for that exact item and size. Give it as "per_serve" (one serve as sold) with "serve_g" (its weight, ml for drinks), and set "amount" to serve_g times the number of serves eaten. "Small chips" at McDonald's means their small fries; a soft drink size means that chain's cup size.${search ? `
      Search for the chain's Australian nutrition guide, the brand's panel or a major Australian retailer listing (Woolworths, Coles) when you are not sure.` : ''}
   d. Standard Australian reference values (Australian Food Composition Database) for generic food.
4. Do not multiply. Give per-100 (or per-serve) values and the amount; the app does the maths.
5. Same words, same answer: always pick the standard published figure, never a random estimate in a range.
6. If a nutrition panel is readable in a photo, also return it in "panels" so it can be saved, with the barcode digits if they are visible.

Reply with ONLY this JSON, no markdown. Keep "reasoning" under 15 words:
{"items":[{"name":"short name","brand":null,"amount":0,"unit":"g","state":"raw|cooked|as sold","per100":{"kcal":0,"p":0,"c":0,"f":0},"per_serve":null,"serve_g":null,"alcohol_g":0,"source":"library|label|web|reference","lib":null,"confidence":"high|medium|low","reasoning":"where the amount and values came from"}],
 "panels":[{"name":"","brand":null,"barcode":null,"unit":"g","per100":{"kcal":0,"p":0,"c":0,"f":0},"serve_g":null,"serve_label":""}]}`;
}

/** Library foods worth sending with the prompt: matches for the text, best first. */
export const knownFor = (list, desc) => desc ? matchFoods(list, desc, { limit: 8, min: 0.5 }) : [];

const n = v => (v != null && isFinite(+v) ? +v : 0);
const r1 = v => Math.round(v * 10) / 10;

/** The same order typed twice should give the same key, whatever the order or punctuation:
    "McChicken, small chips" and "small chips and mcchicken" match. */
export function mealKey(desc){
  const parts = String(desc || '').toLowerCase().replace(/[’']/g, '')
    .split(/,|\+|&|\n|;|\band\b|\bwith\b|\bplus\b/).map(x => norm(x)).filter(Boolean);
  return [...new Set(parts)].sort().join(' | ');
}

/** Turn the model's reply into items to review: library values swapped in, the maths done
    here, and calories reconciled with the macros. */
export function resolveItems(reply, library = []){
  return (reply?.items || []).filter(it => it && it.name).map(it => {
    const lib = it.lib ? library.find(f => f.id === it.lib) : null;
    const unit = lib?.unit || (it.unit === 'ml' ? 'ml' : 'g');
    // A published per-serve figure is the accurate one: per-100 comes from it, so a serve
    // logs exactly the published numbers whatever the serve weighs.
    const sg = n(it.serve_g), ps = it.per_serve;
    const fromServe = !lib && ps && sg > 0 && n(ps.kcal) > 0;
    const per100 = lib ? lib.per100
      : fromServe ? { kcal: r1(n(ps.kcal) * 100 / sg), p: r1(n(ps.p) * 100 / sg), c: r1(n(ps.c) * 100 / sg), f: r1(n(ps.f) * 100 / sg) }
      : { kcal: n(it.per100?.kcal), p: n(it.per100?.p), c: n(it.per100?.c), f: n(it.per100?.f) };
    const amount = Math.max(0, Math.round(n(it.amount) || (fromServe ? sg : 0)));
    const alcohol = n(it.alcohol_g);
    let m = scale(per100, amount);
    const chk = checkMacros(m, alcohol);
    let note = '';
    if (!chk.ok && !lib){
      // The macros are what gets tracked, so the calories follow them.
      note = ` Calories set to ${chk.expected} to match the macros${alcohol ? ' and alcohol' : ''} (the estimate said ${m.kcal}).`;
      m = { ...m, kcal: chk.expected };
    }
    const mem = lib?.source === 'memory';
    const source = mem ? 'memory' : lib ? 'library' : (['label', 'web', 'reference', 'library'].includes(it.source) ? it.source : 'reference');
    return {
      name: String(lib?.name || it.name).slice(0, 60), brand: lib?.brand || it.brand || null,
      amount, unit, per100, alcohol, ...m,
      source, libId: lib && !mem ? lib.id : null,
      confidence: ['high', 'medium', 'low'].includes(it.confidence) ? it.confidence : 'medium',
      reasoning: (String(it.reasoning || '').slice(0, 220) + note).trim(),
    };
  });
}

/** Old-style replies ({kcal,p,c,f} totals, no amount) and the offline matcher's output still log. */
export function legacyItems(items){
  return (items || []).map(it => ({
    name: it.name, brand: null, amount: 0, unit: 'g', per100: null, alcohol: 0,
    kcal: Math.round(n(it.kcal)), p: n(it.p), c: n(it.c), f: n(it.f),
    source: 'reference', libId: null, confidence: 'low', reasoning: it.reasoning || '',
  }));
}
