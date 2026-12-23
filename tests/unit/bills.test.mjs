/* Bills against a bank balance: due dates, repeats, and the balance played forward. */
import { ok, done } from '../lib.mjs';
import { nthDue, dueDates, nextDue, forecast, byDay, nextBig, weeklyReserve, daysFrom, benchmark, dueFor, isPaid, monthlyFor, tickable, catchUp, steadyMonthly, firstOfNextMonth, firstTransfer } from '../../assets/js/core/bills.js';

ok(nthDue('2027-01-31', 'month', 1) === '2027-02-28' && nthDue('2027-01-31', 'month', 2) === '2027-03-31', 'monthly keeps the 31st, clamped in February');
ok(nthDue('2028-02-29', 'year', 1) === '2029-02-28', 'a leap-day yearly bill lands on 28 Feb');
ok(nthDue('2026-12-25', 'year', 1) === '2027-12-25', 'yearly');
ok(nthDue('2026-12-28', 'fortnight', 1) === '2027-01-11', 'fortnightly crosses the year');
ok(nthDue('2026-11-30', 'quarter', 1) === '2027-02-28', 'quarterly, clamped');
ok(JSON.stringify(dueDates({ next: '2026-12-25', freq: 'year' }, '2026-12-15', '2027-12-31')) === '["2026-12-25","2027-12-25"]', 'due dates in a window');
ok(dueDates({ next: '2027-04-01', freq: 'once' }, '2026-12-15', '2030-01-01').length === 1, 'a one-off happens once');
ok(dueDates({ freq: 'year' }, '2026-12-15', '2030-01-01').length === 0, 'no date, not in the forecast');
ok(nextDue({ next: '2025-04-01', freq: 'year' }, '2026-12-15') === '2027-04-01', 'an old anchor rolls on to the next one');

const car = [
  { id: 'r', name: 'Roadside assistance', amount: 250, freq: 'year', next: '2026-12-25' },
  { id: 'i', name: 'NRMA car insurance', amount: 1800, freq: 'year', next: '2027-04-01' },
  { id: 'g', name: 'Green slip (CTP)', amount: 602, freq: 'year', next: '2027-04-01' },
  { id: 'p', name: 'Pink slip (mechanic)', amount: 55, freq: 'year', next: '2027-04-01' },
  { id: 'n', name: 'Rego (Service NSW)', amount: 463, freq: 'year', next: '2027-04-01' },
];
let f = forecast({ balance: { amount: 5000, at: '2026-12-15' }, bills: car, today: '2026-12-15' });
ok(f.now === 5000, 'on the day it is entered, the balance is the balance');
ok(f.ahead[0].name === 'Roadside assistance' && f.ahead[0].after === 4750, 'roadside on 25 Dec leaves 4,750');
const apr = byDay(f.ahead).find(d => d.date === '2027-04-01');
ok(apr.items.length === 4 && -apr.out === 2920 && apr.after === 1830, '1 April: four bills, 2,920 out, leaves 1,830');
f = forecast({ balance: { amount: 5000, at: '2026-12-15' }, bills: car, today: '2026-12-26' });
ok(f.now === 5000 && f.ahead[0].name === 'Roadside assistance' && f.ahead[0].overdue && f.ahead[0].date === '2026-12-26', 'a yearly bill past its date and not ticked off is due now, not assumed paid');
f = forecast({ balance: { amount: 5000, at: '2026-12-25' }, bills: car, today: '2026-12-25' });
ok(f.now === 5000 && f.ahead[0].date === '2026-12-25', 'an unticked yearly bill on the day stays due until ticked');

// with pay
const pay = [{ id: 'sal', name: 'Salary', amount: 2000, freq: 'fortnight', next: '2026-12-18' }];
f = forecast({ balance: { amount: 1000, at: '2026-12-15' }, bills: car, incomes: pay, today: '2027-01-01' });
ok(f.now === 1000 + 2000 * 2, 'pay days count in, the unticked roadside does not come out by itself: ' + f.now);
const same = forecast({ balance: { amount: 0, at: '2026-12-15' }, bills: [{ id: 'b', name: 'B', amount: 100, freq: 'once', next: '2026-12-18' }], incomes: pay, today: '2026-12-15' });
ok(same.ahead[0].kind === 'pay', 'on the same day, pay lands before the bill');

// put aside
const big = nextBig(forecast({ balance: { amount: 500, at: '2026-12-15' }, bills: car, today: '2026-12-15' }).ahead, '2026-12-15');
ok(big.date === '2027-04-01' && big.total === 2920 && big.days === daysFrom('2026-12-15', '2027-04-01'), 'the next big day is 1 April, 2,920');
ok(Math.round(big.perWeek) === Math.round(2920 / (big.days / 7)), `put aside ${Math.round(big.perWeek)} a week`);
ok(big.after === 500 - 250 - 2920, 'and the balance after it shows the shortfall');
ok(Math.round(weeklyReserve(car)) === Math.round(3170 / 52), 'yearly bills cost 3,170 / 52 a week to keep aside');
ok(forecast({ balance: null, bills: car, today: '2026-12-15' }).now === null, 'no balance, no expected figure');

// what is in Up against the Up bills (no income)
{
  const bal = { amount: 5000, at: '2026-12-15' };
  let bm = benchmark({ balance: bal, bills: car, today: '2026-12-15' });
  ok(bm.start === 5000 && bm.rows[0].due === 250 && bm.rows[0].left === 4750, 'next 30 days: roadside, 4,750 left');
  ok(bm.rows[1].due === 250, 'next 3 months (to 16 Mar): still just roadside');
  ok(bm.rows[2].due === 3170 && bm.rows[2].left === 1830, 'next 12 months: all 3,170, 1,830 left');
  ok(bm.short === null, 'covered all year');
  bm = benchmark({ balance: { amount: 2000, at: '2026-12-15' }, bills: car, today: '2026-12-15' });
  ok(bm.short?.date === '2027-04-01' && bm.short.left === 2000 - 250 - 2920, 'with 2,000 in, short by 1,170 on 1 April');
  bm = benchmark({ balance: bal, bills: car, today: '2026-12-26' });
  ok(bm.start === 5000 && bm.rows[0].due === 250, 'after 25 Dec, unticked roadside is still due');
  const paidCar = car.map(c => c.id === 'r' ? { ...c, paidLog: [{ due: '2026-12-25', on: '2026-12-20' }] } : c);
  bm = benchmark({ balance: bal, bills: paidCar, today: '2026-12-26' });
  ok(bm.start === 4750 && bm.since === 250 && bm.sincePaid[0].name === 'Roadside assistance', 'ticked off on 20 Dec: it came out of what was entered');
  bm = benchmark({ balance: { amount: 4750, at: '2026-12-21' }, bills: paidCar, today: '2026-12-26' });
  ok(bm.start === 4750 && bm.since === 0, 'ticked before the balance was entered: already in the figure');
  const mortgage = [{ id: 'm', name: 'Mortgage', amount: 2400, freq: 'month' }];
  bm = benchmark({ balance: bal, bills: mortgage, today: '2026-12-15' });
  ok(Math.abs(bm.rows[0].due - 2400 * 12 * 30 / 365) < 0.01, 'an undated monthly bill counts about once in 30 days');
  ok(bm.short?.date === '2027-02-17', '5,000 runs out on day 64 at 2,400 a month: 17 Feb');
  ok(benchmark({ balance: null, bills: car, today: '2026-12-15' }) === null, 'no balance, nothing to compare');
}

// ticking off
const ins = { id: 'i', name: 'NRMA', amount: 1800, freq: 'year', next: '2027-04-01' };
ok(tickable(ins) && !tickable({ ...ins, freq: 'month' }) && !tickable({ ...ins, next: '' }), 'yearly, quarterly and one-offs with a date are ticked off by hand');
ok(dueFor(ins) === '2027-04-01' && !isPaid(ins, '2026-12-15'), 'not paid yet, due 1 April');
ok(Math.round(monthlyFor(ins, '2026-12-15')) === 450, 'four months out: 450 a month to find');
ok(Math.round(monthlyFor(ins, '2027-03-10')) === 1800, 'three weeks out: the lot this month');
ok(monthlyFor(ins, '2027-04-05') === 1800, 'past due and not ticked: all of it, now');
const paid = { ...ins, paidLog: [{ due: '2027-04-01', on: '2027-03-30' }] };
ok(dueFor(paid) === '2028-04-01' && isPaid(paid, '2027-04-02'), 'ticked: next one is 1 April 2028, shows as paid');
ok(monthlyFor(paid, '2027-04-02') === 150, 'and drops back to 150 a month');
ok(!isPaid(paid, '2027-06-15'), 'two months on, the tick clears and it just shows the next date');
const one = { id: 'o', name: 'Dentist', amount: 320, freq: 'once', next: '2027-01-10', paidLog: [{ due: '2027-01-10', on: '2027-01-10' }] };
ok(dueFor(one) === null && monthlyFor(one, '2027-02-01') === 0 && isPaid(one, '2027-06-01'), 'a paid one-off is done');
ok(Math.round(monthlyFor({ name: 'Rent', amount: 400, freq: 'week' }, '2026-12-15')) === Math.round(400 * 52 / 12), 'everything else is its plain monthly cost');
// a yearly or quarterly bill with no date (the Bills tab crashed on these)
for (const it of [{ name: 'Rates', amount: 1900, freq: 'year' }, { name: 'Power', amount: 450, freq: 'quarter', next: '' }, { name: 'X', amount: 9, freq: 'year', next: 'soon' }]){
  ok(dueFor(it) === null && !isPaid(it, '2026-12-15'), `no date, no due date: ${it.name}`);
  ok(Math.abs(monthlyFor(it, '2026-12-15') - it.amount * (it.freq === 'year' ? 1 / 12 : 1 / 3)) < 1e-9, `and it counts its plain monthly share: ${it.name}`);
}
ok(nthDue(undefined, 'year', 1) === null && dueDates({ freq: 'year' }, '2026-01-01', '2027-01-01').length === 0, 'no anchor date never throws');

// catch-up: one steady amount from next month, and what it takes to get there
{
  const carPaid = [
    { name: 'Roadside', amount: 250, freq: 'year', next: '2026-12-25', paidLog: [{ due: '2026-12-25', on: '2026-12-15' }] },
    { name: 'NRMA', amount: 1800, freq: 'year', next: '2027-04-01' }, { name: 'Green slip', amount: 602, freq: 'year', next: '2027-04-01' },
    { name: 'Pink slip', amount: 55, freq: 'year', next: '2027-04-01' }, { name: 'Rego', amount: 463, freq: 'year', next: '2027-04-01' },
  ];
  ok(firstOfNextMonth('2026-12-15') === '2027-01-01' && firstOfNextMonth('2027-01-31') === '2027-02-01', 'starts on the 1st of next month');
  let c = catchUp({ balance: 1000, bills: carPaid, today: '2026-12-15' });
  ok(Math.abs(c.monthly - 3170 / 12) < 1e-9, 'steady: 3,170 a year is 264.17 a month');
  // 1 April: four transfers (Jan to Apr, the 1st lands before the bills) = 1,056.67 against 2,920
  ok(Math.abs(c.topUp - (2920 - 4 * 3170 / 12 - 1000)) < 0.01, 'top up now: 863.33 so 1 April is covered');
  ok(Math.abs(c.spread.extra * 3 - c.topUp) < 0.05 && c.spread.now === 0, 'or spread: 287.78 extra on Jan, Feb, Mar');
  c = catchUp({ balance: 1000, bills: carPaid, today: '2026-12-15', spreadOver: 2 });
  ok(Math.abs(c.spread.extra * 2 - c.topUp) < 0.05, 'over 2 months: 431.67 extra each');
  c = catchUp({ balance: 5000, bills: carPaid, today: '2026-12-15' });
  ok(c.topUp === 0 && c.spare > 0, 'enough in already: nothing to top up');
  // a mortgage that starts in January is paid by the January transfer, not today's balance
  const withHome = [...carPaid, { name: 'Mortgage', amount: 2400, freq: 'month', start: '2027-01-01' }];
  c = catchUp({ balance: 1000, bills: withHome, today: '2026-12-15' });
  ok(Math.abs(c.monthly - (2400 + 3170 / 12)) < 1e-9 && Math.abs(c.topUp - 863.333) < 0.01, 'a mortgage starting next month raises the monthly, not the top-up');
  // a regular bill already running: the rest of this month comes from today's balance
  const groc = [...carPaid, { name: 'Groceries', amount: 250, freq: 'week' }];
  c = catchUp({ balance: 300, bills: groc, today: '2026-12-15' });
  const rest = 250 * 52 / 12 * 17 / 31;
  ok(Math.abs(c.restOfMonth - rest) < 0.01, 'groceries for the rest of December: 17 of 31 days');
  ok(Math.abs(c.spread.now - (rest - 300)) < 0.01, 'what cannot wait for January has to go in now even when spreading');
  ok(catchUp({ balance: 0, bills: [], today: '2026-12-15' }).topUp === 0, 'no bills, nothing to do');
  ok(steadyMonthly([{ amount: 320, freq: 'once' }]) === 0, 'a one-off is not part of the steady amount');
  // what the account should hold, and the slider
  c = catchUp({ balance: 1000, bills: carPaid, today: '2026-12-15', spreadOver: 0 });
  ok(Math.abs(c.should - (2920 - 4 * 3170 / 12)) < 0.01 && Math.abs(c.gap - (c.should - 1000)) < 1e-9, 'should have 1,863.33 now; short by the difference');
  ok(c.plan.over === 0 && Math.abs(c.plan.now - c.gap) < 1e-9, 'slider at 0: it all goes in today');
  for (const k of [1, 2, 3, 4]){
    c = catchUp({ balance: 1000, bills: carPaid, today: '2026-12-15', spreadOver: k });
    ok(c.plan.over === k && Math.abs(c.plan.extra * k - c.gap) < 0.05 && c.plan.now === 0, `slider at ${k}: ${Math.round(c.plan.extra)} extra a month for ${k}`);
  }
  c = catchUp({ balance: 1000, bills: carPaid, today: '2026-12-15', spreadOver: 6 });
  ok(c.maxSpread === 4 && c.plan.over === 4 && Math.abs(c.plan.extra * 4 - c.gap) < 0.05, 'it can only be spread up to the 1 April deadline: 4 transfers at most');
  c = catchUp({ balance: 3000, bills: carPaid, today: '2026-12-15' });
  ok(c.gap === 0 && Math.abs(c.ahead - (3000 - c.should)) < 0.01, 'ahead: by how much');
  ok(firstTransfer('2026-12-15', 15) === '2027-01-15' && firstTransfer('2026-12-15', 1, '2027-03') === '2027-03-01', 'transfer day and start month');
  ok(firstTransfer('2026-12-15', 20, '2026-12') === '2026-12-20' && firstTransfer('2026-12-25', 20, '2026-12') === '2027-01-20', 'a start already past rolls on');
  c = catchUp({ balance: 1000, bills: carPaid, today: '2026-12-15', day: 15 });
  ok(c.start === '2027-01-15' && Math.abs(c.should - (2920 - 3 * 3170 / 12)) < 0.01, 'transfers on the 15th: only three land before 1 April');
}
done('bills');