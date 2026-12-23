/* Scratchies end to end: earn from a real tool, the pill, scratching the
   foil off with a finger, the reveal, wearing a won skin (and its icon and
   moving light), buying one, locked skins in Settings, and the off switch
   putting everything back. Set SHOTS=1 for screenshots in tests/out/. */
import { launch, open, go, ok, done, OUT, dayKey } from '../lib.mjs';
import { mkdirSync } from 'node:fs';
const shot = !!process.env.SHOTS;
if (shot) mkdirSync(OUT, { recursive: true });
const { b, p, errs, url } = await launch();
const card = (id, prize) => ({ id, source: 'train', day: dayKey(0), prize });
await open(p, url, {
  'alexhq:skin': 'lichen',
  'alexhq:scratch': { wallet: [card('c1', { kind: 'skin', rarity: 'legendary', skin: 'luminous' }), card('c2', { kind: 'coins', rarity: 'common', coins: 20 })],
    coins: 240, owned: {}, trophies: {}, sinceRare: 0, earned: {}, history: [], seq: 2, enabled: true, sound: false },
});

const st = () => p.evaluate(() => JSON.parse(localStorage.getItem('alexhq:scratch')));
const skin = () => p.evaluate(() => document.documentElement.dataset.skin);

// HQ card
ok(/2 scratchies waiting/.test(await p.textContent('.sc-home')), 'HQ shows the cards waiting');
ok(/240 coins/.test(await p.textContent('.sc-home')), 'and the coins');

// earning from a real tool: Day's meds
await p.evaluate(() => import('./assets/js/apps/day.js').then(m => m.openFromHome('meds')));
await p.waitForTimeout(500);
ok(await p.$eval('.sc-pill', e => e.classList.contains('on')), 'logging meds earns a card and the pill slides up');
ok(/Took the meds/.test(await p.textContent('.sc-pill')), 'the pill says what earned it');
await p.evaluate(() => import('./assets/js/apps/day.js').then(m => m.openFromHome('meds')));
await p.waitForTimeout(400);
ok((await st()).wallet.length === 3, 'a second dose the same day does not earn another');

// scratch the legendary
await p.evaluate(() => import('./assets/js/shell/scratch-card.js').then(m => m.openScratch('c1')));
await p.waitForTimeout(600);
ok(!!(await p.$('.sc-over.on canvas.sc-foil')), 'the scratch screen opens with foil on top');
const box = await p.$eval('.sc-foil', e => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
// a few strokes, not enough to finish
await p.mouse.move(box.x + 20, box.y + 40); await p.mouse.down();
for (let i = 0; i <= 10; i++) await p.mouse.move(box.x + 20 + i * (box.w - 40) / 10, box.y + 40 + (i % 2) * 30);
await p.mouse.up(); await p.waitForTimeout(200);
ok(!(await p.$('.sc-over.revealed')), 'a few strokes do not reveal it yet');
const alpha = await p.$eval('.sc-foil', c => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let t = 0; for (let i = 3; i < d.length; i += 4) if (d[i] < 10) t++; return t / (d.length / 4); });
ok(alpha > 0.05 && alpha < 0.6, `the foil is actually wiped where the finger went (${(alpha * 100).toFixed(0)}% clear)`);
if (shot) await p.screenshot({ path: `${OUT}/scratch-mid.png` });
// scratch the rest, zigzag
await p.mouse.move(box.x + 10, box.y + 10); await p.mouse.down();
for (let row = 0; row < 14 && !(await p.$('.sc-over.revealed')); row++){
  const y = box.y + 10 + row * (box.h - 20) / 13;
  await p.mouse.move(row % 2 ? box.x + 10 : box.x + box.w - 10, y, { steps: 6 });
}
await p.mouse.up(); await p.waitForTimeout(900);
ok(!!(await p.$('.sc-over.revealed[data-r="legendary"]')), 'scratching past half reveals it, as a legendary');
ok((await st()).owned.luminous && (await st()).wallet.length === 2, 'the skin is claimed the moment it shows');
if (shot) await p.screenshot({ path: `${OUT}/scratch-legendary.png` });

// wear it
await p.click('[data-sc="wear"]'); await p.waitForTimeout(700);
ok(await skin() === 'luminous', 'Wear it now puts the skin on');
ok(await p.$eval('link[rel="apple-touch-icon"]', l => l.getAttribute('href')).then(h => h.includes('luminous')), 'and swaps the home-screen icon');
await p.mouse.move(300, 200); await p.waitForTimeout(100);
ok(await p.evaluate(() => document.documentElement.style.getPropertyValue('--tx')) !== '', 'the light follows the finger');
const holo = await p.$eval('.hero', e => getComputedStyle(e, '::after').backgroundImage);
ok(/gradient/.test(holo), 'the hero has its holographic layer');
if (shot) await p.screenshot({ path: `${OUT}/scratch-luminous-home.png` });

// the quick way, for a common card
await p.evaluate(() => import('./assets/js/shell/scratch-card.js').then(m => m.openScratch('c2')));
await p.waitForTimeout(400);
await p.click('.sc-just'); await p.waitForTimeout(500);
ok((await st()).coins === 260, 'Just reveal it claims coins too');
await p.click('[data-sc="collection"]'); await p.waitForTimeout(700);

// the collection: buy a rare
ok((await p.$$('.sheet.on .scw-skin')).length === 6, 'six skins to win in the collection');
ok((await p.$$('.sheet.on .scw-trophy')).length === 10, 'and a shelf of ten trophies');
if (shot) await p.screenshot({ path: `${OUT}/scratch-wallet.png`, fullPage: false });
await p.click('.sheet.on [data-act="buy"][data-v="teal"]'); await p.waitForTimeout(400);
ok((await st()).owned.teal && (await st()).coins === 10, 'buying Teal Hour spends 250 coins');
await p.click('.sheet.on [data-act="close"]'); await p.waitForTimeout(400);

// Settings: won skins in the list, locked until won
await go(p, 'home');
await p.click('[data-act="settings"]'); await p.waitForTimeout(500);
ok((await p.$$('.sheet.on .skin-opt')).length === 11, 'Settings lists all eleven looks');
ok((await p.$$('.sheet.on .skin-opt.locked')).length === 4, 'four still locked');
await p.click('.sheet.on .skin-opt[data-v="clay"]'); await p.waitForTimeout(400);
ok(await skin() === 'luminous', 'a locked skin cannot be put on');
await p.click('.sheet.on [data-act="close"]').catch(() => {}); await p.waitForTimeout(300);

// the off switch
await p.click('[data-act="settings"]'); await p.waitForTimeout(500);
await p.click('.sheet.on [data-act="sc-toggle"]'); await p.waitForTimeout(700);
ok(await skin() === 'lichen', 'turning scratchies off puts the usual skin back');
ok((await p.$$('.sheet.on .skin-opt')).length === 5, 'and Settings is back to the five');
await p.waitForTimeout(300);
await p.reload({ waitUntil: 'domcontentloaded' }); await p.waitForTimeout(1000);
ok(await skin() === 'lichen' && !(await p.$('.sc-home')), 'still off after a reload, no card on HQ');
const before = (await st()).wallet.length;
const got = await p.evaluate(() => import('./assets/js/shell/scratchies.js').then(m => m.earnScratch('food')));
await p.waitForTimeout(300);
ok(got === null && (await st()).wallet.length === before, 'and nothing is earned while off');
ok((await st()).owned.luminous && (await st()).owned.teal, 'nothing won is lost');
await p.click('[data-act="settings"]'); await p.waitForTimeout(500);
await p.click('.sheet.on [data-act="sc-toggle"]'); await p.waitForTimeout(700);
ok(await skin() === 'luminous', 'turning them back on brings the won skin back');
ok(errs.length === 0, 'no js errors ' + (errs[0] || ''));
await b.close();
done('scratchies');
