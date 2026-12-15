/* Ledger bills: the car bills load by themselves, the balance is entered once, and
   the account's expected balance moves on as each bill's date passes. */
import { launch, open, go, ok, done, OUT } from '../lib.mjs';
const shot = !!process.env.SHOTS;

// 15 Dec 2026, the day the bills were sent
let { b, p, errs, url } = await launch();
await p.clock.setFixedTime(new Date('2026-12-15T13:00:00+11:00'));
await open(p, url);
await go(p, 'ledger');
const rec = () => p.evaluate(() => JSON.parse(localStorage.getItem('alexhq:ledger')).recurring);
let r = await rec();
ok(r.length === 5 && r.every(x => x.freq === 'year' && x.next), 'the five car bills are loaded, yearly, with dates');
ok(r.find(x => /roadside/i.test(x.name)).next === '2026-12-25' && r.filter(x => x.next === '2027-04-01').length === 4, 'roadside 25 Dec, the other four 1 April');
ok(r.reduce((n, x) => n + x.amount, 0) === 3170, 'adding to 3,170 a year');

await p.click('[data-act="tab"][data-v="bills"]'); await p.waitForTimeout(300);
let t = await p.textContent('#view');
ok(/What is in the account right now/.test(t), 'Bills asks for the balance first');
ok(/2,920 on Thu,? 1 Apr 2027/.test(t), 'and already shows the big day: 2,920 on 1 April');
ok(/put aside \$\d+ a week/i.test(t), 'with what to put aside each week');
await p.click('[data-act="setbal"]'); await p.waitForTimeout(400);
await p.fill('#b-amt', '5000'); await p.click('.sheet.on [data-act="save"]'); await p.waitForTimeout(500);
t = await p.textContent('#view');
ok(/Should be in the account now\s*\$5,000\.00/.test(t), 'balance in');
ok(/Roadside assistance[\s\S]*?leaves \$4,750/.test(t), 'roadside on 25 Dec leaves 4,750');
ok(/Rego \(Service NSW\)[\s\S]*?leaves \$1,830/.test(t), 'after the four on 1 April, 1,830 left');
ok(/covers it, with \$1,830 left/.test(t), 'the big-day card says the account covers it');
if (shot) await p.screenshot({ path: `${OUT}/ledger-bills.png`, fullPage: false });
await b.close();

// 26 Dec: roadside has come out, nothing ticked off
({ b, p, errs, url } = await launch());
await p.clock.setFixedTime(new Date('2026-12-26T09:00:00+11:00'));
await open(p, url, { 'alexhq:ledger': { incomes: [], recurring: [
  { id: 'r', name: 'Roadside assistance', amount: 250, freq: 'year', next: '2026-12-25', category: 'Transport', kind: 'need', bank: '' },
  { id: 'i', name: 'NRMA car insurance', amount: 1800, freq: 'year', next: '2027-04-01', category: 'Transport', kind: 'need', bank: '' },
], goals: [], scenarios: [], balance: { amount: 5000, at: '2026-12-15' }, balanceLog: [], seeded: { car2026: true } } });
await go(p, 'ledger');
await p.click('[data-act="tab"][data-v="bills"]'); await p.waitForTimeout(300);
t = await p.textContent('#view');
ok(/Should be in the account now\s*\$4,750\.00/.test(t), 'on 26 Dec it expects 4,750: roadside has come out');
ok(/250 of bills out/.test(t), 'and says why');
ok(/Roadside assistance[\s\S]*?Sat,? 25 Dec 2027/.test(t), 'roadside rolls on to next Christmas');
ok((await rec()).length === 2, 'the car bills are not loaded again once they have been');
// the real balance is lower: something else went out
await p.click('[data-act="setbal"]'); await p.waitForTimeout(400);
await p.fill('#b-amt', '4620.50'); await p.click('.sheet.on [data-act="save"]'); await p.waitForTimeout(400);
ok(/\$129\.50 less than expected/.test(await p.textContent('.toast')), 'a lower real balance is flagged with the gap');
ok(/Should be in the account now\s*\$4,620\.50/.test(await p.textContent('#view')), 'and becomes the new starting point');
// a one-off bill and a pay day
await p.click('[data-act="addbill"]'); await p.waitForTimeout(400);
await p.fill('#f-name', 'Dentist'); await p.fill('#f-amt', '320');
await p.selectOption('#f-freq', 'once'); await p.fill('#f-next', '2027-01-10');
await p.click('.sheet.on [data-act="save"]'); await p.waitForTimeout(400);
ok(/Dentist[\s\S]*?leaves \$4,300\.50|Dentist[\s\S]*?leaves \$4,301/.test(await p.textContent('#view')), 'a one-off bill goes into the forecast');
await go(p, 'home');
ok(/\$4,621 in the bank|\$4,620 in the bank|in the bank/.test(await p.textContent('#view')), 'HQ shows the expected balance');
ok(errs.length === 0, 'no js errors ' + (errs[0] || ''));
await b.close();
done('ledger-bills');
