/* Ledger: "I have $x in Up", checked against the bills that come out of Up.
   No Bills tab, no House tab. */
import { launch, open, go, ok, done, OUT } from '../lib.mjs';
const shot = !!process.env.SHOTS;
const fixed = [
  { id: 'm', name: 'Mortgage', amount: 2400, freq: 'month', bank: 'Up', category: 'Housing', kind: 'need' },
  { id: 'g', name: 'Gym', amount: 60, freq: 'month', bank: 'CommBank', category: 'Health & fitness', kind: 'want' },
  { id: 'r', name: 'Roadside assistance', amount: 250, freq: 'year', next: '2026-12-25', bank: '', category: 'Transport', kind: 'need' },
  { id: 'i', name: 'NRMA car insurance', amount: 1800, freq: 'year', next: '2027-04-01', bank: '', category: 'Transport', kind: 'need' },
];

let { b, p, errs, url } = await launch();
await p.clock.setFixedTime(new Date('2026-12-15T13:00:00+11:00'));
await open(p, url, { 'alexhq:ledger': { incomes: [{ id: 's', name: 'Salary', amount: 3000, freq: 'fortnight', bank: 'Up' }],
  recurring: fixed.filter(x => x.id !== 'm'), goals: [], scenarios: [{ id: 'old', name: 'Jannali' }], seeded: { car2026: true } } });
await go(p, 'ledger');
ok((await p.$$eval('[data-act="tab"]', els => els.map(e => e.dataset.v))).join() === 'plan,fixed,goals', 'tabs are Plan, Fixed, Goals: no Bills, no House');
ok(/How much is in Up\?/.test(await p.textContent('#view')), 'Plan asks how much is in Up');
await p.fill('#up-bal', '4250.50'); await p.click('[data-act="upsave"]'); await p.waitForTimeout(400);
let t = await p.textContent('#view');
ok(/In Up\s*as of 15 Dec\s*\$4,250\.50/.test(t), 'saved right on the card');
ok(/Next 30 days · \$250 of bills\s*\$4,001 left/.test(t), 'next 30 days: roadside, 4,001 left (pay not counted)');
ok(/Next 12 months · \$2,050 of bills\s*\$2,201 left/.test(t), 'next 12 months: roadside and insurance');
ok(!/Gym/.test(t) && !/3,000|Salary/.test(t.split('Spare')[0].split('Money in')[0]), 'CommBank bills and pay are left out of the Up check');
ok(/Covers every Up bill for the next 12 months, with \$2,201 to spare/.test(t), 'verdict: covered');
ok(/25 Dec · Roadside assistance \$250\s*✓ \$4,001/.test(t), 'dated Up bills listed, each ticked');
if (shot) await p.screenshot({ path: `${OUT}/ledger-up.png` });
await b.close();

// 26 Dec, with the mortgage coming out of Up as well
({ b, p, errs, url } = await launch());
await p.clock.setFixedTime(new Date('2026-12-26T09:00:00+11:00'));
await open(p, url, { 'alexhq:ledger': { incomes: [], recurring: fixed, goals: [], balance: { amount: 5000, at: '2026-12-15' }, balanceLog: [], seeded: { car2026: true } } });
await go(p, 'ledger');
t = await p.textContent('#view');
ok(/\$4,750\.00/.test(t) && /less Roadside assistance \(\$250\) since/.test(t), 'roadside came out on 25 Dec, and it says so');
ok(/Short by \$[\d,]+ on/.test(t), 'with a monthly mortgage and no pay counted, it says when it runs short');
if (shot) await p.screenshot({ path: `${OUT}/ledger-up-short.png` });
await p.fill('#up-bal', '4620.50'); await p.click('[data-act="upsave"]'); await p.waitForTimeout(300);
ok(/\$129\.50 less than expected/.test(await p.textContent('.toast')), 'a lower real balance shows the gap');
await go(p, 'home');
ok(/\$4,621 in Up/.test(await p.textContent('#view')), 'HQ shows what is in Up');
ok(errs.length === 0, 'no js errors ' + (errs[0] || ''));
await b.close();
done('ledger-balance');
