/* Groq as the first AI, Gemini behind it.
   - food goes to Groq (gpt-oss-120b, low reasoning, JSON mode), not Google
   - a model out of allowance hands over to the next; a refused setting is retried plainly
   - photos go to the vision model with data-URL images
   - a refused Groq key or a hang falls back to Gemini, not to the offline guess
   - Settings: Test Groq says which model answered
   - a set-up link stores the key, wipes it from the address and tests it */
import { launch, open, go, ok, done, tapEl } from '../lib.mjs';

const { b, p, errs, url } = await launch();
await open(p, url, {});
await go(p, 'fuel', 700);

const groq = [], gemini = [];
let groqScript = null;
const LIST = { data: ['openai/gpt-oss-120b', 'llama-3.3-70b-versatile', 'qwen/qwen3.8-27b', 'whisper-large-v3'].map(id => ({ id, active: true })) };
const FOOD = { items: [{ name: 'McChicken', brand: "McDonald's", amount: 160, unit: 'g', per_serve: { kcal: 420, p: 18, c: 41, f: 20 }, serve_g: 160, source: 'reference', confidence: 'high', reasoning: 'AU serve.' }] };
await p.route('**api.groq.com/**', route => {
  const req = route.request();
  if (req.method() === 'GET') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(LIST) });
  const body = req.postDataJSON();
  groq.push(body);
  const s = groqScript?.(body);
  if (s === 'hang') return;
  if (s) return route.fulfill({ status: s.status, contentType: 'application/json', body: JSON.stringify({ error: { message: s.msg, code: s.code } }) });
  const text = /\{"ok":true\}/.test(JSON.stringify(body.messages)) ? '{"ok":true}' : JSON.stringify(FOOD);
  route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ choices: [{ message: { content: text }, finish_reason: 'stop' }] }) });
});
await p.route('**generativelanguage.googleapis.com/**', route => {
  if (route.request().method() === 'GET') return route.fulfill({ status: 200, contentType: 'application/json', body: '{"models":[]}' });
  gemini.push(route.request().postDataJSON());
  route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(FOOD) }] } }] }) });
});
const settings = () => p.evaluate(() => JSON.parse(localStorage.getItem('alexhq:settings') || '{}'));
const sheet = () => p.$eval('.sheet.on', e => e.innerText).catch(() => '');
const addPanel = async () => { if (!(await p.$('#fuel-desc'))) await tapEl(p, '[data-act="showadd"]'); await p.waitForTimeout(250); };
const analyse = async (text, ms = 900) => { await addPanel(); await p.fill('#fuel-desc', text); await tapEl(p, '[data-act="analyse"]'); await p.waitForTimeout(ms); };
const cancel = async () => { await tapEl(p, '.sheet.on [data-act="cancel"]'); await p.waitForTimeout(300); };

// ---- 1. Settings: paste, test, save
await p.evaluate(async () => { const a = await import('./assets/js/core/ai.js'); await a.initAI(); a.setKey('AIzaFAKEKEYFAKEKEYFAKEKEYFAKEKEYFAKEKEY'); });
await p.evaluate(() => import('./assets/js/shell/ai-setup.js').then(m => m.openAISetup()));
await p.waitForTimeout(400);
ok(/Groq answers first/.test(await sheet()), 'the AI sheet leads with Groq');
await p.fill('#qk', 'gsk_testkeytestkeytestkeytestkey');
await tapEl(p, '[data-act="qtest"]'); await p.waitForTimeout(800);
const out = await p.$eval('#qtest-out', e => e.innerText);
ok(/Working: openai\/gpt-oss-120b answered in \d+\.\ds/.test(out) && /qwen\/qwen3\.8-27b/.test(out), 'Test Groq: ' + out.trim());
await tapEl(p, '[data-act="qsave"]'); await p.waitForTimeout(500);
ok((await settings()).groqKey === 'gsk_testkeytestkeytestkeytestkey', 'key saved on this device');
ok(/Groq/.test(await p.evaluate(async () => (await import('./assets/js/core/ai.js')).aiStatus().label)), 'AI status says Groq');

// ---- 2. food goes to Groq, fast settings
groq.length = 0;
await analyse("McDonald's McChicken");
ok(groq.length === 1 && gemini.length === 0, 'one Groq request, Google untouched');
const g0 = groq[0];
ok(g0.model === 'openai/gpt-oss-120b' && g0.reasoning_effort === 'low' && g0.response_format?.type === 'json_object' && g0.seed === 7, 'gpt-oss-120b, low reasoning, JSON, seed');
ok((await p.$eval('#rv-k-0', e => +e.value)) === 420, 'the review has the answer');
ok(/openai\/gpt-oss-120b · \d+\.\ds/.test(await p.$eval('#rv-via', e => e.textContent)), 'and says Groq answered');
await cancel();

// ---- 3. out of allowance on one model: the next one answers
groqScript = body => body.model === 'openai/gpt-oss-120b' ? { status: 429, msg: 'Rate limit reached' } : null;
groq.length = 0;
await analyse('a ham sandwich');
ok(groq.map(x => x.model).join() === 'openai/gpt-oss-120b,llama-3.3-70b-versatile', 'gpt-oss out, Llama 3.3 in: ' + groq.map(x => x.model).join());
ok(/Check the numbers/.test(await sheet()) && gemini.length === 0, 'answered by Groq');
await cancel();

// ---- 4. a refused setting: same model, plainly
groqScript = body => ('seed' in body || 'reasoning_effort' in body) ? { status: 400, msg: "property 'include_reasoning' is unsupported" } : null;
groq.length = 0;
await analyse('porridge with honey');
ok(groq.length === 2 && groq[0].model === groq[1].model && !('seed' in groq[1]), 'asked again plainly on the same model');
ok(/Check the numbers/.test(await sheet()), 'and it answered');
await cancel();

// ---- 5. photos go to the vision model
groqScript = null; groq.length = 0;
const r5 = await p.evaluate(async () => {
  const a = await import('./assets/js/core/ai.js');
  const res = await a.ask({ prompt: 'Return JSON', images: [{ media: 'image/jpeg', b64: 'AAAA' }], offline: () => null });
  return { model: res.model, source: res.source };
});
ok(r5.source === 'Groq' && r5.model === 'qwen/qwen3.8-27b', 'photo answered by ' + r5.model);
const parts = groq[0]?.messages?.[0]?.content || [];
ok(Array.isArray(parts) && parts.some(x => x.type === 'image_url' && x.image_url.url.startsWith('data:image/jpeg;base64,')), 'photo sent as a data URL');

// ---- 6. key refused: Gemini answers instead, no offline guess
groqScript = () => ({ status: 401, msg: 'Invalid API Key', code: 'invalid_api_key' });
groq.length = 0; gemini.length = 0;
await analyse('beef stir fry');
ok(groq.length === 1, 'a refused key is not tried on every model');
ok(gemini.length === 1 && /Check the numbers/.test(await sheet()), 'Gemini picked it up');
await cancel();

// ---- 7. Groq hangs: Gemini still gets its turn inside the limit
groqScript = () => 'hang';
gemini.length = 0;
const r7 = await p.evaluate(async () => {
  const a = await import('./assets/js/core/ai.js');
  const t0 = Date.now();
  const res = await a.ask({ prompt: 'Return JSON', timeoutMs: 12000, perCallMs: 3000, offline: () => null });
  return { source: res.source, ms: Date.now() - t0 };
});
ok(r7.source === 'Gemini' && r7.ms < 6000, `Groq hung, Gemini answered after ${r7.ms}ms`);
groqScript = null;

// ---- 8. the set-up link
await p.evaluate(async () => { const a = await import('./assets/js/core/ai.js'); a.setGroqKey(''); });
await p.waitForTimeout(400);
// A fresh page load, as tapping the link would be.
await p.evaluate(() => { history.replaceState(null, '', location.pathname + '#groq=gsk_linkkeylinkkeylinkkeylinkkey'); location.reload(); });
await p.waitForTimeout(1600);
ok((await settings()).groqKey === 'gsk_linkkeylinkkeylinkkeylinkkey', 'the link stored the key');
ok(!(await p.evaluate(() => location.href)).includes('gsk_'), 'and took it out of the address');
ok(/Groq is working/.test(await p.$eval('body', e => e.innerText)), 'then tested it');

ok(errs.length === 0, 'no page errors: ' + errs.join(' | '));
await b.close();
done('groq');
