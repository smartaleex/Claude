/* Food logging accuracy: the description survives a photo, saved foods log by weight,
   the AI method (library first, the app does the maths), panels and barcodes saved. */
import { launch, open, go, ok, done, enableAI, stubGemini, tapEl, PNG } from '../lib.mjs';

const chobani = { id: 'y1', name: 'Fit Greek yoghurt vanilla', brand: 'Chobani', unit: 'g', per100: { kcal: 66, p: 9.1, c: 6.4, f: 0.3 }, serve: { g: 170, label: '170g pot' }, aliases: [], source: 'label', uses: 0 };
const { b, p, errs, url } = await launch();
await open(p, url, { 'alexhq:foodlib': { foods: [chobani] } });
await go(p, 'fuel', 700);
const fuel = async () => JSON.parse(await p.evaluate(() => localStorage.getItem('alexhq:fuel')) || '{}');
const lib = async () => JSON.parse(await p.evaluate(() => localStorage.getItem('alexhq:foodlib')) || '{}').foods || [];
const todays = async () => { const f = await fuel(); return Object.values(f.days || {}).flat(); };
const typeCode = c => p.$eval('#sc-code', (e, v) => { e.value = v; }, c);
const sheet = () => p.$eval('.sheet.on', e => e.innerText);

if (!(await p.$('#fuel-desc'))) await tapEl(p, '[data-act="showadd"]');
await p.waitForTimeout(300);
ok(!!(await p.$('#fuel-desc')), 'the add panel is open');

// ---- the bug: text typed, then a photo added
await p.fill('#fuel-desc', 'ate 3/4 of this, the chobani fit yoghurt');
const [fc] = await Promise.all([p.waitForEvent('filechooser'), tapEl(p, '[data-act="lib"]')]);
await fc.setFiles({ name: 'a.png', mimeType: 'image/png', buffer: PNG }); await p.waitForTimeout(700);
ok((await p.$eval('#fuel-desc', e => e.value)) === 'ate 3/4 of this, the chobani fit yoghurt', 'adding a photo keeps what was typed');
await tapEl(p, '[data-act="meal"][data-v="Lunch"]'); await p.waitForTimeout(300);
ok((await p.$eval('#fuel-desc', e => e.value)).includes('chobani'), 'so does picking a meal');
ok((await p.$$('[data-act="rmphoto"]')).length === 1, 'and the photo is there');

// ---- a saved food shows up as you type, and logs by weight
ok(/Chobani Fit Greek yoghurt vanilla/.test(await p.$eval('#fuel-match', e => e.innerText)), 'your saved food is offered under the text');
await tapEl(p, '#fuel-match [data-act="foodopen"]'); await p.waitForTimeout(400);
ok(/66 kcal/.test(await sheet()) && (await p.$eval('#fl-amt', e => e.value)) === '170', 'it opens at one serve (170g)');
await p.fill('#fl-amt', '85'); await p.waitForTimeout(100);
ok(/56 kcal · P 8/.test(await p.$eval('#fl-prev', e => e.textContent)), 'half a pot: the numbers follow');
await tapEl(p, '.sheet.on [data-act="foodlog"]'); await p.waitForTimeout(500);
let es = await todays();
ok(es.length === 1 && es[0].kcal === 56 && es[0].source === 'Your foods', 'logged exactly: ' + JSON.stringify(es[0] || {}));
ok((await lib())[0].uses === 1, 'and counted as used');

// ---- the AI method
await enableAI(p);
const seen = await stubGemini(p, prompt => /barcode number printed/.test(prompt) ? { barcode: '' } : ({
  items: [
    { name: 'Chicken burrito bowl', brand: 'Guzman y Gomez', amount: 450, unit: 'g', per100: { kcal: 150, p: 9, c: 16, f: 5 }, source: 'web', confidence: 'medium', reasoning: 'GYG AU nutrition guide, regular bowl.' },
    { name: 'Corn chips', brand: null, amount: 40, unit: 'g', per100: { kcal: 800, p: 7, c: 60, f: 25 }, source: 'reference', confidence: 'low', reasoning: 'Typical side.' },
  ],
  panels: [{ name: 'Protein bar cookies and cream', brand: 'Musashi', barcode: '9300633603205', unit: 'g', per100: { kcal: 380, p: 33, c: 33, f: 11 }, serve_g: 60, serve_label: '1 bar' }],
}));
await go(p, 'fuel', 500);
if (!(await p.$('#fuel-desc'))) await tapEl(p, '[data-act="showadd"]');
await p.waitForTimeout(200);
await p.fill('#fuel-desc', 'GYG chicken burrito bowl and corn chips');
await tapEl(p, '[data-act="analyse"]'); await p.waitForTimeout(1200);
const body = seen.at(-1) || '';
ok(/Do not multiply/.test(body) && !/google_search/.test(body), 'the method prompt went out, without web search (it made food lookups hang)');
let t = await sheet();
ok(/Check the numbers/.test(t) && /Web search/i.test(t) && /Rough guess/i.test(t), 'the review shows where each number came from');
ok(/Saved to your foods:/.test(t) && /Musashi/.test(t), 'a panel read along the way is saved');
const chips = await p.$eval('#rv-k-1', e => +e.value);
ok(chips === Math.round(4 * 2.8 + 4 * 24 + 9 * 10), 'corn chips: calories reconciled with the macros (' + chips + ')');
await p.fill('#rv-a-0', '225'); await p.dispatchEvent('#rv-a-0', 'input'); await p.waitForTimeout(100);
ok((await p.$eval('#rv-k-0', e => +e.value)) === 338, 'half the bowl: calories halve (675 to 338)');
ok(await p.$eval('#rv-s-0', e => e.checked), 'a web-sourced food is ticked to save');
await tapEl(p, '.sheet.on [data-act="save"]'); await p.waitForTimeout(500);
es = await todays();
ok(es.length === 3 && es.some(e => /Guzman y Gomez Chicken burrito bowl \(225g\)/.test(e.name) && e.kcal === 338), 'logged with the amount in the name');
let L = await lib();
ok(L.some(f => f.brand === 'Musashi' && f.barcode === '9300633603205') && L.some(f => /burrito/i.test(f.name) && f.per100.kcal === 150),
  'your foods now holds the panel and the bowl: ' + L.map(f => f.name).join(', '));

// ---- next time: the bowl goes with the prompt as a known food
if (!(await p.$('#fuel-desc'))) await tapEl(p, '[data-act="showadd"]');
await p.waitForTimeout(200);
await p.fill('#fuel-desc', 'guzman y gomez chicken burrito bowl'); await p.waitForTimeout(100);
await tapEl(p, '[data-act="analyse"]'); await p.waitForTimeout(1000);
ok(/YOUR FOODS/.test(seen.at(-1)) && /Chicken burrito bowl, per 100g: 150 kcal/.test(seen.at(-1)), 'the saved bowl is sent with exact values');
await tapEl(p, '.sheet.on [data-act="cancel"]'); await p.waitForTimeout(300);

// ---- barcodes
await p.route('**world.openfoodfacts.org/**', route => {
  const u = route.request().url();
  if (u.includes('9300652806052')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 1, product: {
    product_name: 'Up&Go Choc', brands: 'Sanitarium', quantity: '250 ml', serving_size: '250ml',
    nutriments: { 'energy-kcal_100g': 76, proteins_100g: 3.4, carbohydrates_100g: 10.9, fat_100g: 1.6 } } }) });
  return route.fulfill({ status: 404, contentType: 'application/json', body: '{"status":0}' });
});
await tapEl(p, '[data-act="scan"]'); await p.waitForTimeout(1200);
ok(/Scan a barcode/.test(await sheet()) && !!(await p.$('.sheet.on video#sc-v')), 'the scanner opens with a camera view');
await typeCode('9300652806053'); await tapEl(p, '.sheet.on [data-act="sccode"]'); await p.waitForTimeout(200);
ok(/not a valid barcode/.test(await p.$eval('#sc-msg', e => e.textContent)), 'a mistyped barcode is caught by its check digit');
await typeCode('9300652806052'); await tapEl(p, '.sheet.on [data-act="sccode"]'); await p.waitForTimeout(900);
t = await sheet();
ok(/Sanitarium Up&Go Choc/.test(t) && /per 100ml/.test(t) && (await p.$eval('#fl-amt', e => e.value)) === '250', 'found on Open Food Facts, opens at one carton');
await tapEl(p, '.sheet.on [data-act="foodlog"]'); await p.waitForTimeout(400);
es = await todays();
ok(es.some(e => /Up&Go/.test(e.name) && e.kcal === 190), 'logged: 250ml at 76 kcal/100ml = 190');
ok((await lib()).some(f => f.barcode === '9300652806052'), 'and saved, so the next scan skips the lookup');
if (!(await p.$('[data-act="scan"]'))) await tapEl(p, '[data-act="showadd"]');
await p.waitForTimeout(200);
await tapEl(p, '[data-act="scan"]'); await p.waitForTimeout(600);
await typeCode('9300652806052'); await tapEl(p, '.sheet.on [data-act="sccode"]'); await p.waitForTimeout(500);
ok(/Up&Go/.test(await sheet()), 'second scan: straight from your foods');
await tapEl(p, '.sheet.on [data-act="foodback"]'); await p.waitForTimeout(300);
ok((await p.$$('.sheet.on [data-act="foodopen"]')).length === L.length + 1, 'Your foods lists everything saved');
if (!(await p.$('[data-act="scan"]'))) await tapEl(p, '[data-act="showadd"]');
await p.waitForTimeout(200);
await tapEl(p, '[data-act="scan"]'); await p.waitForTimeout(600);
await typeCode('4006381333931'); await tapEl(p, '.sheet.on [data-act="sccode"]'); await p.waitForTimeout(900);
ok(/Not in the database yet/.test(await sheet()) && !!(await p.$('.sheet.on [data-act="scpanel"]')), 'an unknown barcode asks for a photo of the panel');

ok(errs.length === 0, 'no script errors ' + (errs[0] || ''));
await b.close();
done('food: your foods, the meal method and barcodes');
