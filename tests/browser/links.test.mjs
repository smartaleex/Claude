/* Links on a phone: today's puzzle, picking, one away, solving, the end card,
   it holding still across a reload, and practice. */
import { launch, open, go, ok, done, tapEl } from '../lib.mjs';
import { PUZZLES, dailyIndex } from '../../assets/js/data/links.js';
import { normalise } from '../../assets/js/core/links.js';

const { b, p, errs, url } = await launch();
await open(p, url, {});
const dayKey = await p.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
const pz = normalise(PUZZLES[dailyIndex(dayKey)]);
await go(p, 'links', 700);
const view = () => p.$eval('#view', e => e.innerText);
const tiles = () => p.$$eval('.lk-tile', es => es.map(e => e.dataset.w));
const pick = async ws => { for (const w of ws) await tapEl(p, `.lk-tile[data-w="${w}"]`); };

ok((await tiles()).length === 16, 'sixteen words on the board');
ok(/Links #\d+/.test(await view()), 'numbered daily');
ok(await p.$eval('[data-act="lksubmit"]', e => e.disabled), 'submit waits for four');
const order1 = await tiles();

// one away: three from group 1 and one from group 2
const [g1, g2, g3, g4] = pz.groups;
await pick([g1.words[0], g1.words[1], g1.words[2], g2.words[0]]);
ok((await p.$$('.lk-tile.on')).length === 4 && !(await p.$eval('[data-act="lksubmit"]', e => e.disabled)), 'four picked, submit ready');
await tapEl(p, '[data-act="lksubmit"]'); await p.waitForTimeout(300);
ok(/One away/.test(await view()) && (await p.$$('.lk-dot.gone')).length === 1, 'one away, one mistake used');

// solve the first group
await tapEl(p, '[data-act="lkclear"]');
await pick(g1.words);
await tapEl(p, '[data-act="lksubmit"]'); await p.waitForTimeout(300);
ok((await p.$$('.lk-group.lk-g1')).length === 1 && (await tiles()).length === 12, `"${g1.name}" locks in, twelve left`);

// it holds across a reload, same order
await p.reload({ waitUntil: 'domcontentloaded' }); await p.waitForTimeout(800);
await go(p, 'links', 600);
ok((await p.$$('.lk-group.lk-g1')).length === 1 && (await p.$$('.lk-dot.gone')).length === 1, 'progress kept after a reload');
ok(JSON.stringify(await tiles()) === JSON.stringify(order1.filter(w => !g1.words.includes(w))), 'and the board is in the same order');

await tapEl(p, '[data-act="lkshuffle"]'); await p.waitForTimeout(200);
ok((await tiles()).length === 12, 'shuffle keeps the words');

for (const g of [g2, g3, g4]){ await pick(g.words); await tapEl(p, '[data-act="lksubmit"]'); await p.waitForTimeout(250); }
let t = await view();
ok(/Got all four/.test(t) && /1 mistake/.test(t) && (await p.$$('.lk-group')).length === 4, 'solved with one mistake');
ok(/🟨🟨🟨🟦|🟨🟨🟨🟩/.test(t), 'the share grid shows the one-away guess');
ok(!!(await p.$('[data-act="lkshare"]')) && !!(await p.$('[data-act="lknew"]')), 'share and practice offered');

// practice is separate from the daily
await tapEl(p, '[data-act="lknew"]'); await p.waitForTimeout(500);
ok(/Practice/.test(await view()) && (await tiles()).length === 16, 'a practice puzzle, full board');
const prac = await tiles();
ok(!pz.groups[0].words.every(w => prac.includes(w)), 'and not today’s puzzle');
await tapEl(p, '[data-act="lktab"][data-v="today"]'); await p.waitForTimeout(300);
ok(/Got all four/.test(await view()), 'today is still done');

// HQ shows it
await go(p, 'home', 700);
ok(/Links/.test(await view()), 'HQ knows about Links');

ok(errs.length === 0, 'no script errors ' + (errs[0] || ''));
await b.close();
done('links: playing on a phone');
