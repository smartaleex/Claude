/* ============================================================
   Bills against a bank balance. Pure date maths, no storage.

   You tell Ledger what is in the account on a day. Every dated bill and
   pay day after that day is played forward from it, so the app can say
   what the account should hold now, and what it will hold after each
   bill coming up. A bill keeps its first due date as an anchor and
   repeats from it (weekly, fortnightly, monthly, quarterly, yearly, or
   once), so nothing has to be ticked off for the forecast to move on.

   Dates are day keys (YYYY-MM-DD), local time, like the rest of the app.
   ============================================================ */

const pad = n => String(n).padStart(2, '0');
const key = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
const parts = k => { const [y, m, d] = k.split('-').map(Number); return [y, m - 1, d]; };
const daysIn = (y, m) => new Date(y, m + 1, 0).getDate();
const toDate = k => { const [y, m, d] = parts(k); return new Date(y, m, d); };
export const daysFrom = (a, b) => Math.round((toDate(b) - toDate(a)) / 864e5);

const MONTHS = { month: 1, quarter: 3, year: 12 };
const DAYS = { week: 7, fortnight: 14 };

/** The nth repeat of a due date. Months keep the anchor's day, clamped (31 Jan, 28 Feb, 31 Mar). */
export function nthDue(anchor, freq, n){
  if (!/^\d{4}-\d{2}-\d{2}$/.test(anchor || '')) return null;   // no date, no due dates
  const [y, m, d] = parts(anchor);
  if (DAYS[freq]){ const t = new Date(y, m, d + DAYS[freq] * n); return key(t.getFullYear(), t.getMonth(), t.getDate()); }
  if (MONTHS[freq]){
    const total = m + MONTHS[freq] * n, yy = y + Math.floor(total / 12), mm = ((total % 12) + 12) % 12;
    return key(yy, mm, Math.min(d, daysIn(yy, mm)));
  }
  return n === 0 ? anchor : null;   // once
}

/** Due dates of one item after `from` (not on it) up to and including `to`. */
export function dueDates(item, from, to){
  if (!item?.next || !/^\d{4}-\d{2}-\d{2}$/.test(item.next)) return [];
  const out = [];
  for (let n = 0; n < 2000; n++){
    const d = nthDue(item.next, item.freq, n);
    if (!d || d > to) break;
    if (d > from) out.push(d);
    if (item.freq === 'once') break;
  }
  return out;
}

/** The next due date on or after `day`, or null. */
export function nextDue(item, day){
  const d = dueDates(item, prevDay(day), '9999-12-31')[0];
  return d || null;
}
const prevDay = k => { const [y, m, d] = parts(k); const t = new Date(y, m, d - 1); return key(t.getFullYear(), t.getMonth(), t.getDate()); };
export const addDays = (k, n) => { const [y, m, d] = parts(k); const t = new Date(y, m, d + n); return key(t.getFullYear(), t.getMonth(), t.getDate()); };

/* ---------------- ticking off the big ones ----------------
   Yearly, quarterly and one-off bills with a date are ticked off by hand
   instead of assumed paid on the day: { paidLog: [{ due, on }] }, where
   `due` is the date the payment was for and `on` the day it was ticked.
   Until it is ticked, a bill whose date has passed stays due. */
export const TICK = new Set(['year', 'quarter', 'once']);
export const tickable = it => TICK.has(it?.freq) && /^\d{4}-\d{2}-\d{2}$/.test(it?.next || '');
const paidUntil = it => (it.paidLog || []).reduce((m, p) => (p.due > m ? p.due : m), '');

/** The date the next payment is for: the first one not yet ticked off (may be in the past). */
export function dueFor(it){
  if (!tickable(it)) return null;          // no date set: nothing to work out
  const done = paidUntil(it);
  for (let n = 0; n < 500; n++){
    const d = nthDue(it.next, it.freq, n);
    if (!d) return null;                     // a one-off already paid
    if (d > done) return d;
  }
  return null;
}

/** Ticked recently enough to show as paid: the payment was for a date no more than 60 days back. */
export function isPaid(it, today){
  const done = paidUntil(it);
  if (!done) return false;
  return it.freq === 'once' || daysFrom(done, today) <= 60;
}

/* What to put aside a month for a bill. A ticked-off bill is a steady
   amount ÷ 12 (or ÷ 3); one coming up is what is left to find over the
   months until it is due, so the figure rises as a date nears and drops
   back once it is paid. Everything else is its plain monthly cost. */
const PER_MONTH = { week: 52 / 12, fortnight: 26 / 12, month: 1, quarter: 1 / 3, year: 1 / 12, once: 0 };
export function monthlyFor(it, today){
  if (!tickable(it)) return (it.amount || 0) * (PER_MONTH[it.freq] ?? 1);
  const due = dueFor(it);
  if (!due) return 0;
  if (isPaid(it, today)) return it.amount * PER_MONTH[it.freq];   // paid: back to the steady share
  const days = daysFrom(today, due);
  if (days <= 0) return it.amount;
  return it.amount / Math.max(1, Math.ceil(days / 30.44));
}

/**
 * Play the balance forward.
 *   balance  { amount, at }   what was in the account on day `at` (bills due that day are already out)
 *   bills    [{ id, name, amount, freq, next }]   money out
 *   incomes  [{ id, name, amount, freq, next }]   money in (only ones with a pay date)
 * Returns the expected balance today, what moved since the balance was entered,
 * and every event over the horizon with the balance after it.
 */
export function forecast({ balance, bills = [], incomes = [], today, days = 365 }){
  const end = addDays(today, days);
  const evts = [];
  const from = balance?.at || today;
  const add = (list, sign, kind) => list.forEach(it => {
    if (!(it.amount > 0)) return;
    if (kind === 'bill' && tickable(it)){
      // Ticked off since the balance was entered: out on the day it was ticked.
      // (Same day as the balance: the tick's time decides which came first.)
      for (const p of it.paidLog || []) if ((p.ts && balance?.ts ? p.ts >= balance.ts : p.on > from) && p.on <= today)
        evts.push({ date: p.on, id: it.id, name: it.name, amount: -it.amount, kind });
      // Not ticked yet: on its date, or due now if that has passed.
      for (let d = dueFor(it), n = 0; d && d <= end && n < 400; n++){
        evts.push({ date: d < today ? today : d, id: it.id, name: it.name, amount: -it.amount, kind, overdue: d < today, unpaid: true });
        if (it.freq === 'once') break;
        d = nextAfter(it, d);
      }
      return;
    }
    for (const date of dueDates(it, from, end))
      evts.push({ date, id: it.id, name: it.name, amount: sign * it.amount, kind });
  });
  add(bills, -1, 'bill');
  add(incomes, 1, 'pay');
  // Same day: pay lands before bills, as banks usually process it.
  evts.sort((a, b) => a.date.localeCompare(b.date) || b.amount - a.amount);

  let run = balance ? balance.amount : 0;
  const past = [], ahead = [];
  for (const e of evts){
    run += e.amount;
    // An unticked bill is never assumed paid: it stays ahead until it is ticked off.
    (e.date <= today && !e.unpaid ? past : ahead).push({ ...e, after: run });
  }
  const now = balance ? balance.amount + past.reduce((n, e) => n + e.amount, 0) : null;
  const low = ahead.reduce((lo, e) => (!lo || e.after < lo.after ? e : lo), null);
  return { now, past, ahead, low, hasBalance: !!balance };
}

const nextAfter = (it, d) => { for (let n = 0; n < 500; n++){ const x = nthDue(it.next, it.freq, n); if (!x) return null; if (x > d) return x; } return null; };

/** Group events that land on the same day (1 April: insurance, green slip, rego, pink slip). */
export function byDay(events){
  const days = [];
  for (const e of events){
    const last = days[days.length - 1];
    if (last && last.date === e.date){ last.items.push(e); last.out += Math.min(0, e.amount); last.in += Math.max(0, e.amount); last.after = e.after; }
    else days.push({ date: e.date, items: [e], out: Math.min(0, e.amount), in: Math.max(0, e.amount), after: e.after });
  }
  return days;
}

/**
 * The next big day of bills within the horizon (at least `min` out on one day),
 * with how much to put aside each week from today to have it ready.
 */
export function nextBig(events, today, min = 300){
  const day = byDay(events.filter(e => e.kind === 'bill')).find(d => -d.out >= min);
  if (!day) return null;
  const weeks = Math.max(1, daysFrom(today, day.date) / 7);
  return { ...day, total: -day.out, days: daysFrom(today, day.date), perWeek: -day.out / weeks };
}

/** What yearly and quarterly bills cost per week, to keep aside for good. */
export function weeklyReserve(bills){
  const per = { year: 1 / 52, quarter: 4 / 52 };
  return bills.reduce((n, b) => n + (per[b.freq] ? b.amount * per[b.freq] : 0), 0);
}

/* ---------------- what is in Up, against the Up bills ----------------
   No income: the question is whether the money already in the account
   covers the bills that will come out of it. Bills with a due date land
   on their day (the yearly car bills); ones without a date are spread
   evenly (a monthly bill counts about once in any 30 days). */
const PER_YEAR = { week: 52, fortnight: 26, month: 12, quarter: 4, year: 1, once: 0 };
const dated = it => /^\d{4}-\d{2}-\d{2}$/.test(it?.next || '');

export function benchmark({ balance, bills = [], today, windows = [30, 91, 365] }){
  if (!balance) return null;
  const live = bills.filter(b => b.amount > 0);
  const perDay = live.filter(b => !dated(b)).reduce((n, b) => n + b.amount * (PER_YEAR[b.freq] ?? 12), 0) / 365;
  const end = addDays(today, Math.max(...windows));
  const f = forecast({ balance, bills: live.filter(dated), today, days: daysFrom(today, end) });
  // Dated bills since the balance was entered have come out; the rest is on you to update.
  const since = f.past.reduce((n, e) => n - e.amount, 0);
  const start = balance.amount - since;
  const dueBy = date => f.ahead.filter(e => e.date <= date).reduce((n, e) => n - e.amount, 0) + perDay * daysFrom(today, date);
  const rows = windows.map(days => { const date = addDays(today, days); const due = dueBy(date); return { days, date, due, left: start - due }; });
  const ahead = f.ahead.map(e => ({ ...e, left: start - dueBy(e.date) }));
  // When the money runs out, if it does. Bills only ever take money out, so what is
  // left only goes down: the first short day can be found by halving.
  let short = null;
  const span = daysFrom(today, end);
  if (start - dueBy(end) < 0){
    let lo = 0, hi = span;
    while (lo < hi){ const mid = (lo + hi) >> 1; if (start - dueBy(addDays(today, mid)) < 0) hi = mid; else lo = mid + 1; }
    const date = addDays(today, lo), bill = ahead.find(e => e.date === date);
    short = { date, left: start - dueBy(date), id: bill?.id || null, name: bill ? bill.name : 'your regular bills' };
  }
  return { start, since, sincePaid: f.past, rows, ahead, short, perDay };
}

/* ---------------- catch-up: get the account to a steady month ----------------
   The aim: from a start month (next month by default) put the same amount
   into the account every month and have every bill covered, for good.
   That amount is each bill's steady monthly share. What it takes to get
   there is worked out by playing the account forward day by day for two
   years: transfers land on the 1st, dated bills on their dates, undated
   ones take their monthly share on the 1st too (so they never drive the
   catch-up; what is left of this month comes out today), bills with a
   start date only from then, ticked-off yearly bills from their next date. The lowest point says how much
   has to be in the account today. That gap can go in now, or be spread
   over the first few transfers instead. */
const SHARE = { week: 52 / 12, fortnight: 26 / 12, month: 1, quarter: 1 / 3, year: 1 / 12, once: 0 };
const isDay = k => /^\d{4}-\d{2}-\d{2}$/.test(k || '');
export const steadyMonthly = bills => bills.reduce((n, b) => n + (b.amount > 0 ? b.amount * (SHARE[b.freq] ?? 1) : 0), 0);
export const firstOfNextMonth = today => { const [y, m] = parts(today); return key(m === 11 ? y + 1 : y, (m + 1) % 12, 1); };

/** Every dated payment from today (overdue unpaid ones land today) to `end`, plus the evenly spread rate. */
function outgoings(bills, today, end){
  const byDay = new Map(), spread = [];
  const put = (d, amt, name) => { const x = byDay.get(d) || { amt: 0, names: [] }; x.amt += amt; x.names.push(name); byDay.set(d, x); };
  for (const b of bills){
    if (!(b.amount > 0)) continue;
    const from = isDay(b.start) ? b.start : null;
    if (tickable(b)){
      for (let d = dueFor(b), n = 0; d && d <= end && n < 400; n++){
        if (!from || d >= from) put(d < today ? today : d, b.amount, b.name);
        if (b.freq === 'once') break;
        d = nextAfter(b, d);
      }
    } else if (isDay(b.next)){
      for (const d of dueDates(b, today, end)) if (!from || d >= from) put(d, b.amount, b.name);
    } else if (b.freq !== 'once'){
      spread.push({ from: from || today, monthly: b.amount * (SHARE[b.freq] ?? 1), name: b.name });
    }
  }
  return { byDay, spread };
}

/** The first transfer: day `day` of the month after today, or of `startMonth` (YYYY-MM) if given. */
export function firstTransfer(today, day = 1, startMonth = ''){
  const d = Math.min(28, Math.max(1, Math.round(day) || 1));
  let [y, m] = /^\d{4}-\d{2}$/.test(startMonth || '') ? startMonth.split('-').map(Number) : (() => { const [ty, tm] = parts(today); return tm === 11 ? [ty + 1, 1] : [ty, tm + 2]; })();
  let k = key(y, m - 1, d);
  while (k <= today){ m++; if (m > 12){ m = 1; y++; } k = key(y, m - 1, d); }   // never in the past
  return k;
}

/**
 *   balance     what is in the account today
 *   bills       the bills paid from it
 *   day         the day of the month the transfer lands (1 to 28)
 *   startMonth  the month transfers start (YYYY-MM); default next month
 *   spreadOver  0 = put the gap in now; n = spread it over the first n transfers
 * Returns the steady monthly amount, what the account should hold today,
 * and the plan to get there.
 */
export function catchUp({ balance, bills = [], today, day = 1, startMonth = '', spreadOver = 3, months = 24 }){
  const S = firstTransfer(today, day, startMonth);
  const tday = +S.slice(8);
  const isTransfer = d => +d.slice(8) === tday;
  const M = steadyMonthly(bills);
  const end = nthDue(S, 'month', months);
  const { byDay, spread } = outgoings(bills, today, end);
  const days = [];
  for (let d = today; d <= end; d = addDays(d, 1)) days.push(d);

  // Undated bills take a month's share on each transfer day, so they never drive the
  // catch-up; whatever is left until the first transfer comes out today.
  const regular = new Map();
  const charge = (d, amt) => regular.set(d, (regular.get(d) || 0) + amt);
  for (const sp of spread){
    const f = sp.from > today ? sp.from : today;
    let next = f >= S ? f : S;
    while (!isTransfer(next)) next = addDays(next, 1);
    if (f < next) charge(f, sp.monthly * Math.min(1, daysFrom(f, next) / daysIn(...parts(f).slice(0, 2))));
    for (let d = next, n = 0; d <= end; n++, d = nthDue(next, 'month', n)) charge(d, sp.monthly);
  }
  const run = (lump, extra = 0, k = 0) => {
    let bal = balance + lump, low = Infinity, lowPre = Infinity, i = 0, lowAt = 0;
    for (const d of days){
      if (d >= S && isTransfer(d)){ bal += M + (i < k ? extra : 0); i++; }
      const x = byDay.get(d); if (x) bal -= x.amt;
      bal -= regular.get(d) || 0;
      if (bal < low - 1e-9){ low = bal; lowAt = i; }          // lowAt: transfers in by the lowest point
      if (d < S && bal < lowPre) lowPre = bal;
    }
    return { low, lowPre, lowAt };
  };
  const base = run(0);
  const gap = Math.max(0, -base.low);                       // short by this much today
  const mustNow = Math.max(0, -base.lowPre);                // due before the first transfer, whatever
  // Spreading past the tightest day does not help: the money has to be there by then.
  const maxSpread = gap > mustNow + 0.005 ? base.lowAt : 0;
  const k = Math.min(maxSpread, Math.max(0, Math.round(spreadOver) || 0));
  let now = gap, extra = 0;
  if (k > 0 && gap > mustNow + 0.005){
    now = mustNow;
    let lo = 0, hi = gap;
    for (let n = 0; n < 50; n++){ const mid = (lo + hi) / 2; if (run(mustNow, mid, k).low >= -0.005) hi = mid; else lo = mid; }
    extra = hi;
  }
  const soon = [...byDay.entries()].filter(([d]) => d < S).sort(([a], [b]) => a.localeCompare(b))
    .map(([date, x]) => ({ date, amount: x.amt, names: x.names }));
  const restOfMonth = [...regular.entries()].filter(([d]) => d < S).reduce((n, [, a]) => n + a, 0);
  return {
    start: S, monthly: M, have: balance, maxSpread,
    should: balance - base.low,                              // what the account should hold today
    gap, ahead: Math.max(0, base.low), topUp: gap, mustNow,
    plan: { over: extra > 0 ? k : 0, now, extra, first: M + extra, then: extra > 0 ? nthDue(S, 'month', k) : S },
    spread: { over: k, now, extra, first: M + extra, until: nthDue(S, 'month', k) },   // older name, kept for tests
    spare: Math.max(0, base.low), need: balance + gap,
    soon, restOfMonth,
  };
}
