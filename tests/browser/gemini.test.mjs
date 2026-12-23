/* Gemini as it is in late 2026: retired models, models closed to new keys, thinking
   models that can run out of room, and the key's own errors. Google is faked here. */
import { launch, open, go, ok, done, enableAI } from '../lib.mjs';

const { b, p, errs, url } = await launch();
const calls = [];
let script = () => null;
await p.route('**generativelanguage.googleapis.com/**', route => {
  const u = route.request().url();
  if (route.request().method() === 'GET'){
    calls.push({ list: true });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ models: [
      'gemini-2.0-flash', 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-3.8-flash-tts', 'gemini-embedding-2',
    ].map(n => ({ name: 'models/' + n, supportedGenerationMethods: /embedding/.test(n) ? ['embedContent'] : ['generateContent'] })) }) });
  }
  const model = /models\/([^:]+):/.exec(u)[1];
  const body = route.request().postDataJSON();
  calls.push({ model, gc: body.generationConfig, tools: body.tools });
  const r = script(model, body, calls.filter(c => c.model === model).length);
  if (r.status) return route.fulfill({ status: r.status, contentType: 'application/json', body: JSON.stringify({ error: { message: r.msg || 'x' } }) });
  return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ candidates: [r] }) });
});
await open(p, url);
await enableAI(p);
const ask = () => p.evaluate(async () => {
  const a = await import('./assets/js/core/ai.js');
  try{ const r = await a.ask({ prompt: 'meds please', maxTokens: 300 }); return { data: r.data, source: r.source, model: a.aiSettings().model }; }
  catch(e){ return { err: e.message }; }
});
const say = text => ({ content: { parts: [{ text: 'Let me think about this…', thought: true }, { text }] }, finishReason: 'STOP' });

// 1. The newest is closed to this key, the next one runs out of room once, then answers.
script = (model, body, n) => {
  if (model === 'gemini-3.8-flash') return { status: 403, msg: 'This model is not available to new users.' };
  if (model === 'gemini-3.6-flash' && n === 1) return { content: { parts: [{ text: '{"meds":[{"name":"Vy' }] }, finishReason: 'MAX_TOKENS' };
  return say('[{"name":"Vyvanse"},{"name":"Lexapro"}]');
};
let r = await ask();
ok(calls[0].list, 'it asks Google which models this key can use');
ok(!calls.some(c => c.model === 'gemini-2.0-flash') || calls.findIndex(c => c.model === 'gemini-2.0-flash') > calls.findIndex(c => c.model === 'gemini-3.6-flash'), 'retired 2.0 is not tried first');
ok(!calls.some(c => /tts|embedding/.test(c.model || '')), 'speech and embedding models are never asked');
ok(Array.isArray(r.data) && r.data.length === 2, 'a model closed to the key is skipped, a reply cut short is asked again, and the whole list comes back: ' + JSON.stringify(r).slice(0, 120));
ok(r.model === 'gemini-3.6-flash', 'the one that worked is remembered');
const g = calls.find(c => c.model === 'gemini-3.6-flash').gc;
ok(g.thinkingConfig?.thinkingLevel === 'low' && g.maxOutputTokens > 3000 && !('temperature' in g), 'thinking kept low, with room for it, default temperature');
const retry = calls.filter(c => c.model === 'gemini-3.6-flash')[1].gc;
ok(retry.maxOutputTokens > g.maxOutputTokens, 'the second go gets more room');

// 2. The remembered model gets retired: move on, and stop starting there.
calls.length = 0;
script = model => model === 'gemini-3.6-flash' ? { status: 404, msg: 'models/gemini-3.6-flash is not found' } : say('{"ok":true}');
r = await ask();
ok(r.data?.ok === true && r.model !== 'gemini-3.6-flash', 'a retired favourite is dropped for one that works: ' + r.model);

// 3. A model that does not take the thinking setting
calls.length = 0;
script = (model, body) => body.generationConfig.thinkingConfig ? { status: 400, msg: 'thinking_level is not supported for this model' } : say('{"ok":2}');
r = await ask();
ok(r.data?.ok === 2, 'asks again without the thinking setting');

// 4. A bad key stops at once with a plain message
calls.length = 0;
script = () => ({ status: 400, msg: 'API key not valid. Please pass a valid API key.' });
r = await ask();
ok(/rejected that key/.test(r.err || ''), 'a bad key says so: ' + r.err);
ok(calls.filter(c => c.model).length <= 3, 'and does not hammer every model with it');

// 5. Everything out of quota
script = () => ({ status: 429, msg: 'quota' });
r = await ask();
ok(/free quota/.test(r.err || ''), 'out of quota everywhere says so: ' + r.err);

// 5b. Search grounding refused (Gemini 3 free tier answers 429 to it), plain works: the food case
calls.length = 0;
script = (model, body) => body.tools?.some(t => t.google_search) ? { status: 429, msg: 'You exceeded your current quota' } : say('{"items":[{"name":"Weet-Bix"}]}');
const askSearch = () => p.evaluate(async () => {
  const a = await import('./assets/js/core/ai.js');
  try{ const r = await a.ask({ prompt: 'weet-bix with milk', maxTokens: 300, search: true }); return { data: r.data, allowed: a.searchAllowed() }; }
  catch(e){ return { err: e.message }; }
});
r = await askSearch();
ok(r.data?.items?.[0]?.name === 'Weet-Bix', 'a refused search is asked again without it, and the meal comes back: ' + JSON.stringify(r).slice(0, 90));
ok(r.allowed === false, 'the key is remembered as having no search');
const posted = calls.filter(c => c.model).length;
calls.length = 0;
r = await askSearch();
ok(r.data?.items && calls.filter(c => c.model).length === 1, 'next time it goes straight to the plain request: one call, not ' + calls.filter(c => c.model).length);
ok(posted <= 2, 'the first time it took two calls, not a sweep of every model: ' + posted);

// 6. Test it and Find a model in Settings
script = model => model === 'gemini-3.8-flash' ? { status: 429 } : say('{"ok":true}');
await go(p, 'home');
await p.evaluate(async () => (await import('./assets/js/shell/ai-setup.js')).openAISetup()); await p.waitForTimeout(400);
await p.click('.sheet.on [data-act="test"]'); await p.waitForTimeout(1200);
ok(/Working on gemini-/.test(await p.textContent('#test-out')), 'Test it works: ' + (await p.textContent('#test-out')).trim().slice(0, 80));
await p.click('.sheet.on [data-act="discover"]'); await p.waitForTimeout(1500);
const out = await p.textContent('#test-out');
ok(/Using gemini-3\.6-flash/.test(out) && /No free quota/.test(out), 'Find a model lists what works and picks one');
ok(errs.length === 0, 'no js errors ' + (errs[0] || ''));
await b.close();
done('gemini');
