/* Ledger: Plan without a transfer plan, Bills as two compact lists, and Catch-up:
   the fixed monthly amount into Up from next month, and the top-up (or spread)
   to get there. Uses the bills as Alex described them on 15 Dec. */
import { launch, open, go, ok, done, OUT } from '../lib.mjs';
const shot = !!process.env.SHOTS;
const car = [
  { id: 'r', name: 'Roadside assistance', amount: 250, freq: 'year', next: '2026-12-25', bank: '', category: 'Transport', kind: 'need' },
  { id: 'i', name: 'NRMA car insurance', amount: 1800, freq: 'year', next: '2027-04-01', bank: '', category: 'Transport', kind: 'need' },
  { id: 'g', name: 'Green slip (CTP)', amount: 602, freq: 'year', next: '2027-04-01', bank: '', category: 'Transport', kind: 'need' },
  { id: 'p', name: 'Pink slip (mechanic)', amount: 55, freq: 'year', next: '2027-04-01', bank: '', category: 'Transport', kind: 'need' },
  { id: 'n', name: 'Rego (Service NSW)', amount: 463, freq: 'year', next: '2027-04-01', bank: '', category: 'Transport', kind: 'need' },
];
const mine = [...car,
  { id: 'm', name: 'Mortgage', amount: 2400, freq: 'month', bank: 'Up', category: 'Housing', kind: 'need' },
  { id: 'h', name: 'Home insurance', amount: 1500, freq: 'year', bank: 'Up', category: 'Housing', kind: 'need' },
  { id: 'c', name: 'Council rates', amount: 1900, freq: 'year', category: 'Housing', kind: 'need' },
  { id: 'gy', name: 'Gym', amount: 60, freq: 'month', bank: 'CommBank', category: 'Health & fitness', kind: 'want' }];

const { b, p, errs, url } = await launch();
await p.clock.setFixedTime(new Date('2026-12-15T14:40:00+11:00'));
await open(p, url, { 'alexhq:ledger': { incomes: [{ id: 's', name: 'Salary', amount: 8689, freq: 'month', bank: 'CommBank' }],
  recurring: mine, goals: [], seeded: { car2026: true } } });
await go(p, 'ledger');
let t = await p.textContent('#view');
ok((await p.$$eval('[data-act="tab"]', els => els.map(e => e.textContent.trim()))).join() === 'Plan,Bills,Goals,Catch-up', 'tabs: Plan, Bills, Goals, Catch-up');
ok(!/Transfer plan/i.test(t) && /spare each month/.test(t), 'Plan keeps the spare figure, no transfer plan');

// what Alex said: roadside paid, mortgage and home insurance start next month
const led = () => p.evaluate(() => JSON.parse(localStorage.getItem('alexhq:ledger')));
let L = await led();
ok(L.recurring.find(r => r.id === 'r').paidLog?.[0]?.due === '2026-12-25', 'roadside is ticked off');
ok(L.recurring.find(r => r.id === 'm').start === '2027-01-01' && L.recurring.find(r => r.id === 'h').start === '2027-01-01', 'mortgage and home insurance start 1 Jan');
ok(!L.recurring.find(r => r.id === 'c').start, 'nothing else is touched');

// Bills: compact, regular first, yearly after
await p.click('[data-act="tab"][data-v="fixed"]'); await p.waitForTimeout(300);
t = await p.textContent('#view');
ok(t.indexOf('Regular') < t.indexOf('Yearly') && t.indexOf('Regular') > 0, 'regular bills first, yearly ones after');
ok(/Mortgage\s*starts 1 Jan 2027\s*\$2,400/.test(t), 'the mortgage says when it starts');
ok(/Roadside assistance\s*paid · next 25 Dec 2027/.test(t), 'roadside shows as paid');
ok(/Council rates\s*add a due date/.test(t), 'an undated yearly bill asks for a date');
ok(!/Next 30 days|3 months|12 months/.test(t), 'no 30-day / 3-month / 12-month rows');
const rows = await p.$$eval('.bill-row', els => els.map(e => Math.round(e.getBoundingClientRect().height)));
ok(rows.every(h => h <= 64), 'rows are compact (' + Math.max(...rows) + 'px max)');
if (shot) await p.screenshot({ path: `${OUT}/ledger-bills-compact.png`, fullPage: true });

// Catch-up
await p.click('[data-act="tab"][data-v="catch"]'); await p.waitForTimeout(300);
ok(/In Up right now/.test(await p.textContent('#view')), 'Catch-up asks what is in Up');
await p.fill('#up-bal', '1000'); await p.click('[data-act="upsave"]'); await p.waitForTimeout(300);
t = await p.textContent('#view');
// Up bills: car 3,170/yr + mortgage 2,400/mo + home insurance 1,500/yr + council 1,900/yr (no bank). Gym is CommBank.
const M = 2400 + (3170 + 1500 + 1900) / 12;
ok(/From 1 Jan 2027, every month\s*\$/.test(t), 'shows the fixed monthly from 1 Jan');
ok(t.includes('$' + Math.ceil(M).toLocaleString('en-AU')), `the fixed amount: $${Math.ceil(M)} a month into Up`);
ok(/to put into Up now/.test(t) && /Up needs \$[\d,]+\. You have \$1,000\./.test(t), 'top up now: what to put in, and why');
if (shot) await p.screenshot({ path: `${OUT}/ledger-catchup-now.png` });
await p.click('[data-act="catchmode"][data-v="spread"]'); await p.waitForTimeout(250);
t = await p.textContent('#view');
ok(/a month\s*Jan to Mar, then \$[\d,]+/.test(t), 'spread: a bigger amount Jan to Mar, then the fixed one');
await p.click('[data-act="spreadover"][data-v="2"]'); await p.waitForTimeout(250);
ok(/Jan and Feb, then/.test(await p.textContent('#view')), 'spread over 2 months instead');
if (shot) await p.screenshot({ path: `${OUT}/ledger-catchup-spread.png` });
L = await led();
ok(L.catchMode === 'spread' && L.spreadOver === 2, 'the choice is remembered');
await go(p, 'home');
ok(/Top up \$[\d,]+|Up is on track/.test(await p.textContent('#view')), 'HQ shows the catch-up');
ok(errs.length === 0, 'no js errors ' + (errs[0] || ''));
await b.close();
done('ledger-balance');
