/* Ledger Bills: the Up balance as one line (tap to open), the yearly bills ticked
   off by hand, and the monthly figure moving as they are paid. */
import { launch, open, go, ok, done, OUT } from '../lib.mjs';
const shot = !!process.env.SHOTS;
const bills = [
  { id: 'm', name: 'Mortgage', amount: 2400, freq: 'month', bank: 'Up', category: 'Housing', kind: 'need' },
  { id: 'g', name: 'Gym', amount: 60, freq: 'month', bank: 'CommBank', category: 'Health & fitness', kind: 'want' },
  { id: 'r', name: 'Roadside assistance', amount: 250, freq: 'year', next: '2026-12-25', bank: '', category: 'Transport', kind: 'need' },
  { id: 'i', name: 'NRMA car insurance', amount: 1800, freq: 'year', next: '2027-04-01', bank: '', category: 'Transport', kind: 'need' },
];

const { b, p, errs, url } = await launch();
await p.clock.setFixedTime(new Date('2026-12-15T13:00:00+11:00'));
await open(p, url, { 'alexhq:ledger': { incomes: [{ id: 's', name: 'Salary', amount: 3000, freq: 'fortnight', bank: 'Up' }],
  recurring: bills, goals: [], seeded: { car2026: true } } });
await go(p, 'ledger');
ok((await p.$$eval('[data-act="tab"]', els => els.map(e => e.textContent.trim()))).join() === 'Plan,Bills,Goals', 'tabs: Plan, Bills, Goals');
ok(!(await p.$('#view #up-bal')), 'Plan has no balance card now');
await p.click('[data-act="tab"][data-v="fixed"]'); await p.waitForTimeout(300);
let t = await p.textContent('#view');
ok(/In Up\s*–\s*Add your balance/.test(t) && !(await p.$('#up-bal')), 'Up sits at the top of Bills, collapsed to one line');
ok(!/52 ÷ 12|By account/.test(t), 'no conversion notes or by-account breakdown');

// monthly: roadside due in 10 days counts in full, insurance 1,800 over 4 months, mortgage, gym
ok(/Bills this month\s*\$3,160/.test(t), 'bills this month: 2,400 + 60 + 250 + 450 = 3,160');
ok(/Yearly · \$700\/mo/.test(t), 'yearly: 250 now + 450 a month toward insurance');
ok(/NRMA car insurance\s*\$1,800\s*Due 1 Apr 2027\s*\$450\/mo/.test(t), 'insurance: due 1 Apr, 450 a month to find');

// open Up and enter a balance
await p.click('[data-act="uptoggle"]'); await p.waitForTimeout(250);
await p.fill('#up-bal', '4250'); await p.click('[data-act="upsave"]'); await p.waitForTimeout(300);
t = await p.textContent('#view');
ok(/In Up\s*\$4,250\.00/.test(t) && /Next 30 days · \$2,6\d\d due/.test(t), 'entered: next 30 days shows what is due');
await p.click('[data-act="uptoggle"]'); await p.waitForTimeout(250);
ok(!(await p.$('#up-bal')), 'tap again to fold it away');
if (shot) await p.screenshot({ path: `${OUT}/ledger-bills-tab.png` });

// tick roadside off
await p.click('[data-act="paid"][data-id="r"]'); await p.waitForTimeout(300);
t = await p.textContent('#view');
ok(/Roadside assistance\s*\$250\s*Paid · next 25 Dec 2027\s*\$21\/mo/.test(t), 'ticked: paid, next Christmas, 21 a month');
ok(/Bills this month\s*\$2,931/.test(t), 'and the monthly figure drops: 2,400 + 60 + 21 + 450');
ok(/In Up\s*\$4,000\.00/.test(t), 'ticking it off takes it out of Up');
const led = await p.evaluate(() => JSON.parse(localStorage.getItem('alexhq:ledger')));
ok(led.recurring.find(x => x.id === 'r').paidLog[0].due === '2026-12-25', 'saved against the 25 Dec payment');
if (shot) await p.screenshot({ path: `${OUT}/ledger-bills-paid.png` });
// undo
await p.click('[data-act="paid"][data-id="r"]'); await p.waitForTimeout(300);
ok(/Bills this month\s*\$3,160/.test(await p.textContent('#view')), 'tap again to undo');
// editing keeps the tick
await p.click('[data-act="paid"][data-id="r"]'); await p.waitForTimeout(200);
await p.click('[data-act="editfixed"][data-id="r"]'); await p.waitForTimeout(400);
await p.fill('#f-amt', '260'); await p.click('.sheet.on [data-act="save"]'); await p.waitForTimeout(400);
ok(/Roadside assistance\s*\$260\s*Paid/.test(await p.textContent('#view')), 'editing the amount keeps it ticked');
ok(errs.length === 0, 'no js errors ' + (errs[0] || ''));
await b.close();

// yearly and quarterly bills with no date used to crash the Bills tab
{
  const { b, p, errs, url } = await launch();
  await open(p, url, { 'alexhq:ledger': { incomes: [{ id: 's', name: 'Salary', amount: 8689, freq: 'month', bank: 'CommBank' }],
    recurring: [{ id: 'c', name: 'Council rates', amount: 1900, freq: 'year', category: 'Housing', kind: 'need' },
      { id: 'e', name: 'Electricity', amount: 450, freq: 'quarter', next: '', category: 'Utilities', kind: 'need' }],
    goals: [], seeded: { car2026: true } } });
  await go(p, 'ledger');
  await p.click('[data-act="tab"][data-v="fixed"]'); await p.waitForTimeout(400);
  const t = await p.textContent('#view');
  ok(/Council rates[\s\S]*Add a due date to tick it off/.test(t), 'a yearly bill without a date opens fine and asks for one');
  ok(!/did not go through/.test(await p.evaluate(() => document.querySelector('.toast')?.textContent || '')), 'no error toast');
  ok(errs.length === 0, 'no js errors ' + (errs[0] || ''));
  await b.close();
}
done('ledger-balance');
