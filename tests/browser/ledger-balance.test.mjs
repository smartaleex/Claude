/* Ledger, as Alex set it out on 15 Dec: Plan with bills split by account, Bills by
   category with how often and a tick for the big ones, Goals hidden, Catch-up with
   what Up should hold and a slider, and every setting in Ledger settings. */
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
  { id: 'm', name: 'Mortgage', amount: 2400, freq: 'month', bank: 'Up', category: 'Housing', kind: 'need', start: '2027-01-01' },
  { id: 'c', name: 'Council rates', amount: 475, freq: 'quarter', bank: 'Up', category: 'Housing', kind: 'need' },
  { id: 'w', name: 'Water', amount: 280, freq: 'quarter', bank: 'Up', category: 'Utilities', kind: 'need' },
  { id: 'gy', name: 'Gym', amount: 60, freq: 'month', bank: 'CommBank', category: 'Health & fitness', kind: 'want' }];
const led = p => p.evaluate(() => JSON.parse(localStorage.getItem('alexhq:ledger')));

const { b, p, errs, url } = await launch();
await p.clock.setFixedTime(new Date('2026-12-15T15:10:00+11:00'));
await open(p, url, { 'alexhq:ledger': { incomes: [{ id: 's', name: 'Salary', amount: 8689, freq: 'month', bank: 'CommBank' }],
  recurring: mine, goals: [], seeded: { car2026: true, dec15: true } } });
await go(p, 'ledger');

// moved to NAB, goals hidden
let L = await led(p);
ok(L.recurring.find(r => r.id === 'm').bank === 'NAB' && L.banks.includes('NAB'), 'the mortgage comes out of NAB');
ok(L.hidden?.goals === true, 'Goals is hidden (no goals yet)');
ok((await p.$$eval('[data-act="tab"]', els => els.map(e => e.textContent.trim()))).join() === 'Plan,Bills,Catch-up', 'tabs: Plan, Bills, Catch-up');

// Plan: where it goes, by account
let t = await p.textContent('#view');
ok(/Where it goes[\s\S]*Bills[\s\S]*from NAB\s*\$2,400[\s\S]*from Up\s*\$[\d,]+[\s\S]*from CommBank\s*\$60/.test(t), 'bills split by account: NAB, Up, CommBank');
ok(!/Transfer plan|Savings goals|to goals/.test(t), 'no transfer plan, no goals while hidden');

// Bills: by category, frequency on each, ticks on the dated yearly ones
await p.click('[data-act="tab"][data-v="fixed"]'); await p.waitForTimeout(300);
t = await p.textContent('#view');
ok(/Housing · \$[\d,]+\/mo[\s\S]*Mortgage\s*\$2,400 monthly · starts 1 Jan 2027 · NAB/.test(t), 'Housing: mortgage, monthly, starts 1 Jan, NAB');
ok(/Council rates\s*\$475 quarterly · no due date · Up/.test(t), 'council says quarterly, under Housing, not "yearly"');
ok(/Transport · \$264\/mo/.test(t) && /NRMA car insurance\s*\$1,800 yearly · due 1 Apr 2027/.test(t), 'Transport: the car bills, yearly, due 1 Apr');
ok((await p.$$('[data-act="paid"]')).length === 5, 'a tick on each dated yearly bill');
await p.click('[data-act="paid"][data-id="r"]'); await p.waitForTimeout(250);
ok(/Roadside assistance\s*\$250 yearly · paid, next 25 Dec 2027/.test(await p.textContent('#view')), 'tick: paid, next 25 Dec 2027');
if (shot) await p.screenshot({ path: `${OUT}/ledger-bills-cat.png`, fullPage: true });

// Catch-up
await p.click('[data-act="tab"][data-v="catch"]'); await p.waitForTimeout(300);
await p.fill('#up-bal', '1000'); await p.click('[data-act="upsave"]'); await p.waitForTimeout(300);
t = await p.textContent('#view');
ok(/Up should have now\s*\$[\d,]+\s*It has\s*\$1,000\.00\s*Short by\s*\$[\d,]+/.test(t), 'what Up should have, what it has, short by');
const short = +t.match(/Short by\s*\$([\d,]+)/)[1].replace(/,/g, '');
ok(/Today\s*\$[\d,]+ into Up/.test(t) && new RegExp(`Today\\s*\\$${short.toLocaleString('en-AU')}`).test(t), 'slider at today: put the shortfall in now');
ok(/From Jan\s*\$[\d,]+ a month, for good/.test(t), 'then the steady amount');
const max = await p.$eval('#sp-range', r => +r.max);
ok(max === 4, 'the slider goes to 4 months: the car bills are due 1 April');
if (shot) await p.screenshot({ path: `${OUT}/ledger-catch-now.png` });
await p.$eval('#sp-range', r => { r.value = '3'; r.dispatchEvent(new Event('input', { bubbles: true })); });
t = await p.textContent('#view');
ok(/Catch up over\s*3 months/.test(t) && /Jan to Mar\s*\$[\d,]+ a month/.test(t) && /From Apr\s*\$[\d,]+ a month, for good/.test(t), 'slide to 3: Jan to Mar, then from Apr');
ok(!/Today\s*\$/.test(t), 'and nothing today');
await p.$eval('#sp-range', r => r.dispatchEvent(new Event('change', { bubbles: true }))); await p.waitForTimeout(400);
ok((await led(p)).spreadOver === 3, 'let go: it is saved');
if (shot) await p.screenshot({ path: `${OUT}/ledger-catch-spread.png` });

// Settings: everything in one place
await p.click('[data-act="settings"]'); await p.waitForTimeout(400);
t = await p.textContent('.sheet.on');
ok(/Tabs[\s\S]*Goals[\s\S]*Catch-up/.test(t) && /Catch-up account/.test(t) && /Transfer lands on the/.test(t) && /Bank accounts/.test(t) && /Categories/.test(t), 'settings: tabs, catch-up account, transfer day, start, accounts, categories');
await p.selectOption('#c-day', '15');
await p.click('.sheet.on [data-act="tabtoggle"][data-v="goals"]'); await p.waitForTimeout(400);
L = await led(p);
ok(L.catchDay === 15 && L.hidden.goals === false, 'transfer day saved, goals shown again');
await p.click('.sheet.on [data-act="close"]'); await p.waitForTimeout(400);
ok((await p.$$eval('[data-act="tab"]', els => els.map(e => e.textContent.trim()))).join() === 'Plan,Bills,Goals,Catch-up', 'Goals is back');
ok(/Transfers on the 15th/.test(await p.textContent('#view')), 'catch-up now uses the 15th');
await go(p, 'home');
ok(/Up short \$[\d,]+|Up on track/.test(await p.textContent('#view')), 'HQ shows where Up is');
ok(errs.length === 0, 'no js errors ' + (errs[0] || ''));
await b.close();
done('ledger-balance');
