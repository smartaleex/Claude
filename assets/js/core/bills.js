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
  const add = (list, sign, kind) => list.forEach(it => {
    if (!(it.amount > 0)) return;
    for (const date of dueDates(it, balance?.at || today, end))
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
    (e.date <= today ? past : ahead).push({ ...e, after: run });
  }
  const now = balance ? balance.amount + past.reduce((n, e) => n + e.amount, 0) : null;
  const low = ahead.reduce((lo, e) => (!lo || e.after < lo.after ? e : lo), null);
  return { now, past, ahead, low, hasBalance: !!balance };
}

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
