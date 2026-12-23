/* Food AI: quick, steady and never stuck.
   - asks for minimal thinking and a fixed seed when it is words only
   - the same order again comes back at once with what was logged (no AI call),
     including any number changed in the review; "Work it out again" asks afresh
   - a model that refuses minimal thinking is asked at low
   - a request that hangs gives up and falls back instead of spinning for good
   - the tab bar steps aside while typing, so it cannot cover the field */
import { launch, open, go, ok, done, enableAI, tapEl } from '../lib.mjs';

const { b, p, errs, url } = await launch();
await open(p, url, {});
await go(p, 'fuel', 700);
await enableAI(p);

const bodies = [];
let reply = () => ({ items: [
  { name: 'McChicken', brand: "McDonald's", amount: 160, unit: 'g', per_serve: { kcal: 420, p: 18, c: 41, f: 20 }, serve_g: 160, source: 'reference', confidence: 'high', reasoning: 'Published AU serve.' },
  { name: 'Small chips', brand: "McDonald's", amount: 80, unit: 'g', per100: { kcal: 310, p: 3.6, c: 39, f: 15 }, source: 'reference', confidence: 'high', reasoning: 'Small fries.' },
] });
let script = null;   // (body) => { status, msg } to fail a request instead
await p.route('**generativelanguage.googleapis.com/**', route => {
  if (route.request().method() === 'GET') return route.fulfill({ status: 200, contentType: 'application/json', body: '{"models":[]}' });
  const body = route.request().postDataJSON();
  bodies.push(body);
  const s = script?.(body);
  if (s === 'hang') return;   // never answers
  if (s) return route.fulfill({ status: s.status, contentType: 'application/json', body: JSON.stringify({ error: { message: s.msg } }) });
  route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply()) }] } }] }) });
});
const fuel = async () => JSON.parse(await p.evaluate(() => localStorage.getItem('alexhq:fuel')) || '{}');
const todays = async () => Object.values((await fuel()).days || {}).flat();
const sheet = () => p.$eval('.sheet.on', e => e.innerText).catch(() => '');
const addPanel = async () => { if (!(await p.$('#fuel-desc'))) await tapEl(p, '[data-act="showadd"]'); await p.waitForTimeout(250); };
const analyse = async (text, ms = 900) => { await addPanel(); await p.fill('#fuel-desc', text); await tapEl(p, '[data-act="analyse"]'); await p.waitForTimeout(ms); };

// ---- 1. first time: the AI, asked to be quick and steady
await analyse("McDonald's mcchicken, small chips");
ok(bodies.length === 1, 'one request');
ok(!bodies[0].tools, 'no Google Search on a branded order (that is what hung)');
ok(/gemini-[\w.-]+ · \d+\.\ds/.test(await p.$eval('#rv-via', e => e.textContent).catch(() => '')), 'the review says which model answered and how fast');
const gc = bodies[0]?.generationConfig || {};
ok(gc.thinkingConfig?.thinkingLevel === 'minimal' && gc.seed === 7, 'minimal thinking and a fixed seed: ' + JSON.stringify(gc));
let t = await sheet();
ok(/Check the numbers/.test(t) && !/Same as you logged/.test(t), 'the review opens');
ok((await p.$eval('#rv-k-0', e => +e.value)) === 420, 'the McChicken logs its published 420 kcal');
await tapEl(p, '.sheet.on [data-act="save"]'); await p.waitForTimeout(500);
ok((await todays()).length === 2, 'two items logged');

// ---- 2. the same order, said differently: instant, no AI
const t0 = Date.now();
await analyse('small chips and mcdonalds McChicken', 250);
ok(bodies.length === 1, 'no request the second time');
t = await sheet();
ok(/Same as you logged last time/.test(t) && /Logged before/i.test(t), 'it says the numbers are the ones you kept: ' + t.slice(0, 300).replace(/\n/g, ' / '));
ok(Date.now() - t0 < 1500, 'and it was quick (' + (Date.now() - t0) + 'ms incl. typing)');
ok((await p.$eval('#rv-k-0', e => +e.value)) === 420 && (await p.$eval('#rv-k-1', e => +e.value)) === 248, 'same numbers as before');
// change the chips and log: that is what is remembered now
await p.fill('#rv-k-1', '230'); await p.dispatchEvent('#rv-k-1', 'input');
await tapEl(p, '.sheet.on [data-act="save"]'); await p.waitForTimeout(500);
await analyse("mcdonald's mcchicken, small chips", 250);
ok(bodies.length === 1 && (await p.$eval('#rv-k-1', e => +e.value)) === 230, 'a number you changed is the one that comes back');

// ---- 3. "Work it out again" asks afresh, with the kept parts sent along
ok(await tapEl(p, '.sheet.on [data-act="fresh"]'), 'there is a way to ask again');
await p.waitForTimeout(900);
ok(bodies.length === 2, 'it asked the AI');
const prompt2 = JSON.stringify(bodies[1]);
ok(/LOGGED BEFORE/.test(prompt2) && /Small chips, per 100g/.test(prompt2), 'with the values kept last time');
ok(/Check the numbers/.test(await sheet()) && !/Same as you logged/.test(await sheet()), 'a fresh review');
await tapEl(p, '.sheet.on [data-act="cancel"]'); await p.waitForTimeout(300);

// ---- 4. a model that will not take minimal thinking is asked at low
script = body => body.generationConfig.thinkingConfig?.thinkingLevel === 'minimal' ? { status: 400, msg: 'thinking_level MINIMAL is not supported by this model' } : null;
const n0 = bodies.length;
await analyse('two boiled eggs and toast', 1000);
const levels = bodies.slice(n0).map(x => x.generationConfig.thinkingConfig?.thinkingLevel);
ok(levels.join() === 'minimal,low', 'minimal, then low: ' + levels.join());
ok(/Check the numbers/.test(await sheet()), 'and the answer arrives');
await tapEl(p, '.sheet.on [data-act="cancel"]'); await p.waitForTimeout(300);

// ---- 4b. a request refused for its settings (seed, thinking) is asked again plainly
script = body => ('seed' in body.generationConfig || body.generationConfig.thinkingConfig) ? { status: 400, msg: 'Invalid JSON payload received. Unknown name "seed"' } : null;
const n1 = bodies.length;
await analyse('a banana and a coffee', 1000);
const tried = bodies.slice(n1).map(x => 'seed' in x.generationConfig ? 'seeded' : 'plain');
ok(tried.join() === 'seeded,plain', 'seeded, then plain, same model: ' + tried.join());
ok(/Check the numbers/.test(await sheet()), 'and the answer arrives, not an offline estimate');
await tapEl(p, '.sheet.on [data-act="cancel"]'); await p.waitForTimeout(300);

// ---- 4c. Google really cannot answer: say why, offer another go, no fake estimate
script = () => ({ status: 503, msg: 'The model is overloaded.' });
await analyse('chicken and rice', 2500);
const errTxt = await p.$eval('#fuel-err', e => e.offsetParent ? e.innerText : '');
ok(/Gemini didn't answer/.test(errTxt) && /server error/i.test(errTxt), 'the reason is shown: ' + errTxt.replace(/\n/g, ' / '));
ok(!(await p.$('.sheet.on')), 'no offline estimate passed off as the answer');
script = null;
const n2 = bodies.length;
await tapEl(p, '#fuel-retry'); await p.waitForTimeout(1000);
ok(bodies.length > n2 && /Check the numbers/.test(await sheet()), 'Try again asks again and this time it answers');
await tapEl(p, '.sheet.on [data-act="cancel"]'); await p.waitForTimeout(300);

// ---- 5. a request that hangs gives up instead of spinning forever
script = () => 'hang';
const r = await p.evaluate(async () => {
  const a = await import('./assets/js/core/ai.js');
  const t1 = Date.now();
  const res = await a.ask({ prompt: 'x', timeoutMs: 3000, offline: () => ({ fallback: true }) });
  return { ms: Date.now() - t1, tier: res.tier, error: res.error };
});
ok(r.tier === 3 && /too long/i.test(r.error || '') && r.ms < 6000, 'gave up after ' + r.ms + 'ms with "' + r.error + '"');
script = null;

// ---- 6. typing: the tab bar steps aside, and comes back after
await go(p, 'fuel', 400); await addPanel();
const tabVis = () => p.$eval('.tabbar', e => getComputedStyle(e).visibility);
ok(await tabVis() === 'visible', 'tab bar showing');
await p.focus('#fuel-desc'); await p.waitForTimeout(100);
ok(await p.evaluate(() => document.documentElement.dataset.typing === '1') && await tabVis() === 'hidden', 'hidden while the field has focus');
await p.keyboard.type('flat white');
ok(await tabVis() === 'hidden', 'still hidden mid-typing');
await p.evaluate(() => document.activeElement.blur()); await p.waitForTimeout(600);
ok(await tabVis() === 'visible', 'back once you are done');

ok(errs.length === 0, 'no page errors: ' + errs.join(' | '));
await b.close();
done('fuel-speed');
