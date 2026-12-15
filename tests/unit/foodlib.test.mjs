/* Your foods and the meal method: the app does the maths from per-100 values,
   checks calories against macros, matches saved foods, and reads Open Food Facts. */
import { ok, done } from '../lib.mjs';
import { eanValid, scale, per100From, checkMacros, parseAmount, matchFoods, matchScore, searchFoods, upsertFood,
  offToFood, panelToFood, servingGrams } from '../../assets/js/core/foodlib.js';
import { mealPrompt, knownFor, resolveItems, legacyItems } from '../../assets/js/core/food-ai.js';

// ---- barcodes
ok(eanValid('9300633603205') && eanValid('5000159407236'), 'valid EAN-13s pass');
ok(!eanValid('9300633603209') && !eanValid('12345') && !eanValid('abc'), 'a wrong check digit or length fails');
ok(eanValid('96385074') && eanValid('036000291452'), 'EAN-8 and UPC-A pass');

// ---- maths
const chobani = { id: 'y1', name: 'Fit Greek yoghurt vanilla', brand: 'Chobani', unit: 'g', per100: { kcal: 66, p: 9.1, c: 6.4, f: 0.3 }, serve: { g: 170, label: '170g pot' }, aliases: [] };
const m = scale(chobani.per100, 170);
ok(m.kcal === 112 && m.p === 15.5, '170g at 66 kcal/100g is 112 kcal, 15.5g protein: ' + JSON.stringify(m));
ok(JSON.stringify(per100From(m, 170).p) === '9.1', 'and back to per 100g');
ok(checkMacros({ kcal: 500, p: 30, c: 50, f: 20 }).ok, '500 kcal for 30/50/20 adds up (500)');
const bad = checkMacros({ kcal: 900, p: 30, c: 50, f: 20 });
ok(!bad.ok && bad.expected === 500, 'claiming 900 for the same macros is caught');
ok(checkMacros({ kcal: 150, p: 1, c: 12, f: 0 }, 14).ok, 'a beer: alcohol makes up the gap (52 + 98)');

// ---- amounts
ok(parseAmount('180g', chobani) === 180 && parseAmount('250 ml', chobani) === 250 && parseAmount('1.5 l', chobani) === 1500, 'grams, ml and litres');
ok(parseAmount('2 serves', chobani) === 340 && parseAmount('half', chobani) === 85 && parseAmount('120', chobani) === 120, 'serves, half, a bare number as grams');
ok(parseAmount('some', chobani) === null, 'vague: no guess');
ok(servingGrams('1 pot (170 g)') === 170 && servingGrams('250ml') === 250 && servingGrams('2 biscuits') === null, 'serving sizes from text');

// ---- matching
const lib = [chobani,
  { id: 'r1', name: 'Microwave rice basmati', brand: 'SunRice', unit: 'g', per100: { kcal: 160, p: 3.2, c: 34, f: 1.2 }, aliases: [] },
  { id: 'c1', name: 'Chicken breast', brand: null, unit: 'g', per100: { kcal: 165, p: 31, c: 0, f: 3.6 }, aliases: ['chook breast'] }];
ok(matchFoods(lib, 'had a chobani fit greek yoghurt vanilla')[0]?.id === 'y1', 'a brand and name in the text finds it');
ok(matchFoods(lib, '180g chicken breasts and rice').map(f => f.id).includes('c1'), 'plurals still match');
ok(!matchFoods(lib, 'greek salad').length, 'one shared word is not a match');
ok(matchFoods(lib, 'chobani yoghurt and a flat white', { min: 0.6 })[0]?.id === 'y1', 'the brand and one word of it is enough to suggest');
ok(matchScore(lib[1], 'basmati microwave rice') > matchScore(lib[1], 'sunrice basmati microwave rice') === false, 'naming the brand never lowers the score');
ok(searchFoods(lib, 'rice').length === 1 && searchFoods(lib, '').length === 3, 'library search');

// ---- saving
let r = upsertFood([], { name: 'Weet-Bix', brand: 'Sanitarium', per100: { kcal: 352, p: 12.4, c: 67, f: 1.4 } }, 1);
ok(r.added && r.list.length === 1, 'a new food is added');
r = upsertFood(r.list, { name: 'Weet-Bix', brand: 'Sanitarium', barcode: '9300652010114', per100: { kcal: 355, p: 12.3, c: 67, f: 1.4 } }, 2);
ok(!r.added && r.list.length === 1 && r.food.barcode === '9300652010114' && r.food.per100.kcal === 355, 'the same food refreshes, newer numbers win, barcode kept');

// ---- Open Food Facts
const off = { status: 1, product: { product_name: 'Up&Go Choc', brands: 'Sanitarium,Up&Go', quantity: '250 ml', serving_size: '250ml',
  nutriments: { 'energy-kcal_100g': 76, proteins_100g: 3.4, carbohydrates_100g: 10.9, fat_100g: 1.6 } } };
const of = offToFood(off, '9300652806052');
ok(of && of.unit === 'ml' && of.brand === 'Sanitarium' && of.serve.g === 250 && of.per100.kcal === 76, 'a product: ml, first brand, serve: ' + JSON.stringify(of));
ok(offToFood({ status: 1, product: { product_name: 'x', nutriments: { energy_100g: 1000, proteins_100g: 1, carbohydrates_100g: 1, fat_100g: 1 } } }, '1').per100.kcal === 239, 'kJ only: converted');
ok(offToFood({ status: 0 }) === null && offToFood({ status: 1, product: { nutriments: {} } }) === null, 'not found or no numbers: nothing');
ok(panelToFood({ name: 'Protein bar', per100: { kcal: 380, p: 33, c: 30, f: 12 }, barcode: '9300633603205', serve_g: 60 }).barcode === '9300633603205', 'a read panel keeps a valid barcode');
ok(panelToFood({ name: 'Protein bar', per100: { kcal: 380, p: 33, c: 30, f: 12 }, barcode: '123' }).barcode === null, 'and drops an invalid one');

// ---- the meal method
const known = knownFor(lib, 'chobani fit yoghurt vanilla with some berries');
ok(known[0]?.id === 'y1', 'saved foods that might be in the meal go with the prompt');
const pr = mealPrompt({ desc: '1 chobani', meal: 'Snack', hasPhoto: false, known, search: true });
ok(/id y1: Chobani Fit Greek yoghurt vanilla, per 100g: 66 kcal/.test(pr) && /Woolworths, Coles/.test(pr) && /Do not multiply/.test(pr), 'the prompt holds the library, the search step and the rule');
ok(/raw and cooked/.test(pr) && /alcohol_g/.test(pr) && /about 1 teaspoon/.test(pr), 'and the raw/cooked, alcohol and hidden-oil rules');
ok(!/Woolworths/.test(mealPrompt({ desc: 'eggs', meal: 'Snack', hasPhoto: false })), 'no search step when search is off');

const items = resolveItems({ items: [
  { name: 'Yoghurt', amount: 170, unit: 'g', per100: { kcal: 90, p: 5, c: 10, f: 3 }, lib: 'y1', source: 'library', confidence: 'high' },
  { name: 'Fried rice', amount: 300, unit: 'g', per100: { kcal: 300, p: 5, c: 25, f: 6 }, source: 'reference', confidence: 'low' },
  { name: 'Pale ale', amount: 375, unit: 'ml', per100: { kcal: 40, p: 0.3, c: 3, f: 0 }, alcohol_g: 13.5, source: 'web' },
] }, lib);
ok(items[0].kcal === 112 && items[0].source === 'library' && items[0].libId === 'y1', 'a library food uses the saved numbers, not the model\'s');
ok(items[1].kcal === Math.round(4 * 15 + 4 * 75 + 9 * 18) && /match the macros/.test(items[1].reasoning), 'numbers that do not add up are reconciled to the macros: ' + items[1].kcal);
ok(items[2].kcal === 150 && items[2].unit === 'ml', 'a beer with alcohol passes the check as is');
ok(legacyItems([{ name: 'Old', kcal: 300, p: 20, c: 30, f: 10 }])[0].kcal === 300, 'an old-style reply still logs');

done('your foods and the meal method');
