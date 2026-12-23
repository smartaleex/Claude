/* The food engine: published per-serve figures log exactly, remembered parts go with
   the prompt, the same order typed differently gets the same key, and the AI is asked
   for speed (minimal thinking) and sameness (a fixed seed). */
import { ok, done } from '../lib.mjs';
import { mealPrompt, resolveItems, mealKey } from '../../assets/js/core/food-ai.js';
import { thinkingFor, generationConfig } from '../../assets/js/core/ai.js';

// ---- per-serve: the published numbers come out whatever the serve weighs
const [mc] = resolveItems({ items: [
  { name: 'McChicken', brand: "McDonald's", amount: 0, unit: 'g', per_serve: { kcal: 420, p: 18.5, c: 41.2, f: 19.8 }, serve_g: 160, source: 'web', confidence: 'high' },
] });
ok(mc.amount === 160, 'no amount given: one serve (' + mc.amount + 'g)');
ok(Math.abs(mc.kcal - 420) <= 1 && Math.abs(mc.p - 18.5) < 0.2 && Math.abs(mc.f - 19.8) < 0.2, 'one serve logs the published figures: ' + JSON.stringify([mc.kcal, mc.p, mc.c, mc.f]));
ok(mc.per100.kcal === 262.5, 'per-100 is worked out from the serve (' + mc.per100.kcal + ')');
const [two] = resolveItems({ items: [{ name: 'McDouble', amount: 300, unit: 'g', per_serve: { kcal: 400, p: 24, c: 30, f: 20 }, serve_g: 150 }] });
ok(Math.abs(two.kcal - 800) <= 1 && Math.abs(two.p - 48) < 0.3, 'two serves, twice the figures');
const [plain] = resolveItems({ items: [{ name: 'Rice', amount: 200, unit: 'g', per100: { kcal: 130, p: 2.7, c: 28, f: 0.3 } }] });
ok(plain.kcal === 260, 'per-100 items still work as before');
const [nulls] = resolveItems({ items: [{ name: 'Apple', amount: 150, unit: 'g', per100: { kcal: 52, p: 0.3, c: 14, f: 0.2 }, per_serve: null, serve_g: null }] });
ok(nulls.kcal === 78, 'null per_serve is ignored');

// ---- remembered parts
const before = [{ id: 'mem:small-chips', name: 'Small chips', brand: "McDonald's", unit: 'g', per100: { kcal: 310, p: 3.6, c: 39, f: 15 }, source: 'memory' }];
const pr = mealPrompt({ desc: 'small chips', meal: 'Lunch', hasPhoto: false, before });
ok(/LOGGED BEFORE/.test(pr) && /id mem:small-chips: McDonald's Small chips, per 100g: 310 kcal/.test(pr), 'parts logged before go with the prompt, exact');
const [chips] = resolveItems({ items: [{ name: 'Fries small', amount: 80, unit: 'g', lib: 'mem:small-chips', per100: { kcal: 999, p: 0, c: 0, f: 0 } }] }, before);
ok(chips.kcal === 248 && chips.source === 'memory' && chips.libId === null && chips.name === 'Small chips', 'and their values win over whatever the AI said: ' + JSON.stringify([chips.kcal, chips.source, chips.name]));
ok(!/LOGGED BEFORE/.test(mealPrompt({ desc: 'eggs', meal: 'Snack', hasPhoto: false })), 'no block when there is nothing remembered');
ok(/per_serve/.test(pr) && /Same words, same answer/.test(pr) && /under 15 words/.test(pr), 'the prompt asks for published serves, standard figures and short reasons');
ok(/one component/.test(pr), 'a menu item is not broken into bun and patty');

// ---- the key
const k = mealKey("McDonald's mcchicken, small chips, small Vanilla Coke, McDouble");
ok(k === mealKey('McDouble and small vanilla coke, small chips + mcdonalds McChicken'), 'same order, other words around it: same key (' + k + ')');
ok(k === mealKey("  mcdonald’s MCCHICKEN,small chips,small vanilla coke,mcdouble "), 'case, curly quotes and spacing do not matter');
ok(k !== mealKey("McDonald's mcchicken, medium chips, small Vanilla Coke, McDouble"), 'a different size is a different meal');
ok(mealKey('') === '' && mealKey('   ') === '', 'nothing typed, no key');

// ---- fast and steady
ok(thinkingFor('gemini-3.6-flash', 'minimal')?.thinkingLevel === 'minimal', 'food asks Gemini 3 for minimal thinking');
ok(thinkingFor('gemini-2.5-flash', 'minimal')?.thinkingBudget === 0, '2.5 stays at no thinking');
const g = generationConfig({ model: 'gemini-3.6-flash', maxTokens: 1800, level: 'minimal', seed: 7 });
ok(g.seed === 7 && g.maxOutputTokens === 1800 + 1024 && g.thinkingConfig.thinkingLevel === 'minimal', 'a fixed seed, and less headroom at minimal: ' + JSON.stringify(g));
ok(!('seed' in generationConfig({ model: 'gemini-3.6-flash', maxTokens: 64 })), 'no seed unless asked');

done('food-ai');
