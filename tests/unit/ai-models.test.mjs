/* The Gemini layer: which models to use, how to ask them, and reading what comes back. */
import { ok, done } from '../lib.mjs';
import { rankModels, thinkingFor, generationConfig, extractJSON, MODEL_CHAIN } from '../../assets/js/core/ai.js';

// Google's list, as it might come back: retired, specialist and preview models mixed in
const listed = ['models/gemini-2.5-flash', 'models/gemini-3.8-flash', 'models/gemini-3.6-flash', 'models/gemini-3.5-flash-lite',
  'models/gemini-3.8-flash-tts', 'models/gemini-3.8-live', 'models/gemini-3-flash-preview', 'models/gemini-flash-latest',
  'models/gemini-3.1-flash-lite', 'models/gemini-embedding-2', 'models/gemini-3.1-flash-image', 'models/gemini-4-argon', 'models/gemini-3.6-flash'];
const r = rankModels(listed);
ok(r[0] === 'gemini-3.8-flash' && r[1] === 'gemini-3.6-flash', 'newest stable Flash first: ' + r.slice(0, 3).join(', '));
ok(r.indexOf('gemini-3.5-flash-lite') < r.indexOf('gemini-flash-latest') && r.indexOf('gemini-flash-latest') < r.indexOf('gemini-3-flash-preview'), 'then Flash-Lite, then -latest, then previews');
ok(!r.some(m => /tts|live|image|embedding|argon/.test(m)), 'speech, live, image and other specialist models are left out');
ok(r.filter(m => m === 'gemini-3.6-flash').length === 1, 'no duplicates');
ok(!MODEL_CHAIN.some(m => /2\.0|1\.5/.test(m)), 'the fallback chain has no retired 2.0 or 1.5 models');

// thinking: kept low, with room for it
ok(thinkingFor('gemini-3.6-flash')?.thinkingLevel === 'low', 'Gemini 3 thinks at low');
ok(thinkingFor('gemini-flash-latest')?.thinkingLevel === 'low', 'so does the -latest alias');
ok(thinkingFor('gemini-2.5-flash')?.thinkingBudget === 0, '2.5 Flash has thinking off');
ok(thinkingFor('gemini-2.5-flash-lite') === null, '2.5 Flash-Lite is off already');
const g3 = generationConfig({ model: 'gemini-3.6-flash', maxTokens: 64 });
ok(g3.maxOutputTokens > 64 + 2000, 'Gemini 3 gets headroom over the answer budget, since thinking counts against it');
ok(!('temperature' in g3), 'Gemini 3 keeps its default temperature');
ok(g3.responseMimeType === 'application/json', 'JSON mode without search');
const g25 = generationConfig({ model: 'gemini-2.5-flash', maxTokens: 900 });
ok(g25.maxOutputTokens === 900 && g25.temperature === 0.4, '2.5 keeps its budget and temperature');
ok(!generationConfig({ model: 'gemini-3.6-flash', maxTokens: 9, search: true }).responseMimeType, 'no JSON mode with search');
ok(!generationConfig({ model: 'gemini-3.6-flash', maxTokens: 9, thinking: false }).thinkingConfig, 'thinking can be dropped for a model that refuses it');

// reading replies
ok(extractJSON('{"a":1}').a === 1, 'plain object');
ok(extractJSON('```json\n{"a":[1,2]}\n```').a.length === 2, 'fenced');
const arr = extractJSON('[{"name":"Vyvanse"},{"name":"Lexapro"}]');
ok(Array.isArray(arr) && arr.length === 2, 'a top-level array comes back whole, not just its first item');
ok(extractJSON('Here [is] the answer: {"ok":true}').ok === true, 'a stray bracket in prose does not sink the reply');
ok(extractJSON('{"s":"a } in a string","n":2}').n === 2, 'braces inside strings');
let threw = false; try{ extractJSON('{"items":[{"name":"x'); }catch{ threw = true; }
ok(threw, 'a reply cut short throws (so it is asked again)');
done('ai-models');
