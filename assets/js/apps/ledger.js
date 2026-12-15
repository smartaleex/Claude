/* ============================================================
   Ledger — money: what comes in, what goes out, what is in Up.

   Deliberately NOT a transaction logger. The question worth answering
   each month is "what should move where", not "what did I spend on
   coffee". So it models income, fixed costs and savings goals, then
   produces a transfer plan you can action in your banking app.

   Catch-up: from next month, one fixed amount into Up covers every Up
   bill for good. Ledger works out that amount, and what it takes to get
   there from what is in Up today: a top-up now, or a bit extra on the
   first few transfers (core/bills.js catchUp). Bills can have a start
   date (a mortgage that starts next month) and yearly ones are ticked
   off when paid.

   All arithmetic is local and deterministic. No AI here.
   ============================================================ */

import { Slice, uid, today } from '../core/store.js';
import { catchUp, steadyMonthly, tickable, dueFor, isPaid } from '../core/bills.js';
import {
  esc, money, round, toast, openSheet, closeSheet, sheetVal, sheetNum,
  bindActions, empty, paintApp } from '../core/ui.js';
import { icon } from '../core/icons.js';

const DEFAULT_BANKS = ['CommBank', 'Up', 'NAB', 'UBank', 'ING'];
const DEFAULT_CATEGORIES = [
  'Housing', 'Utilities', 'Groceries', 'Transport', 'Health & fitness',
  'Subscriptions', 'Insurance', 'Debt', 'Social', 'Other',
];

const store = new Slice('ledger', {
  incomes: [],       // { id, name, amount, freq, bank }
  recurring: [],     // { id, name, amount, freq, kind, category, bank, next?, start?, paidLog? }
  goals: [],         // { id, name, target, saved, monthly, bank, note }
  scenarios: [],     // the old house tab; kept so nothing is lost, no longer shown
  banks: DEFAULT_BANKS,
  categories: DEFAULT_CATEGORIES,
  income: { amount: 0, freq: 'month' },   // legacy single income, migrated
  spends: [],
  cats: [],
  balance: null,     // { amount, at (day key) }: what was in Up that day
  balanceLog: [],    // { at, amount, expected }: each time it was checked
  seeded: {},        // one-off loads already done, so a deleted item stays deleted
  spreadOver: 0,     // catch-up: 0 = top up now, n = spread over the first n transfers
  catchBank: 'Up',   // the account the catch-up is for (bills from it, or with no bank)
  catchDay: 1,       // day of the month the transfer into it lands
  catchStart: '',    // YYYY-MM the steady transfers start; '' = next month
  hidden: {},        // tabs switched off in settings: { goals: true }
});

/* The car bills from Alex's notes (15 Dec 2026), loaded once. */
const CAR_BILLS = [
  { name:'Roadside assistance', amount:250,  next:'2026-12-25' },
  { name:'NRMA car insurance',  amount:1800, next:'2027-04-01' },
  { name:'Green slip (CTP)',    amount:602,  next:'2027-04-01' },
  { name:'Pink slip (mechanic)', amount:55,  next:'2027-04-01' },
  { name:'Rego (Service NSW)',  amount:463,  next:'2027-04-01' },
];

let tab = 'plan';
let root = null;

/* ---------------- money maths ----------------
   Weekly to monthly is 52/12 (4.333), NOT x4. A year has 52 weeks, not
   48, so $400/week is $1,733/month rather than $1,600 — budget the
   naive figure and you're $1,600 short by December. */
const PER_MONTH = { week: 52/12, fortnight: 26/12, month: 1, quarter: 1/3, year: 1/12, once: 0 };
const toMonthly = (amt, freq) => (amt || 0) * (PER_MONTH[freq] ?? 1);

const FREQ_LABEL = { week:'week', fortnight:'fortnight', month:'month', quarter:'quarter', year:'year', once:'one-off' };

/** Human-readable working, so the conversion doesn't look like a bug. */
const conversionNote = (amt, freq) => {
  if (freq === 'month') return '';
  if (freq === 'week')      return `${money(amt)} × 52 ÷ 12`;
  if (freq === 'fortnight') return `${money(amt)} × 26 ÷ 12`;
  if (freq === 'quarter')   return `${money(amt)} ÷ 3`;
  if (freq === 'year')      return `${money(amt)} ÷ 12`;
  if (freq === 'once')      return 'One-off: in the Up projection, not the monthly total';
  return '';
};

/* One-time migration off the old single-income field. */
function migrate(){
  const s = store.get();
  if (s.income?.amount > 0 && !s.incomes.length){
    store.update(st => {
      st.incomes.push({ id:uid(), name:'Salary', amount:st.income.amount, freq:st.income.freq, bank:st.banks[0] });
      st.income = { amount:0, freq:'month' };
    });
  }
  if (!s.banks?.length)      store.update(st => { st.banks = [...DEFAULT_BANKS]; });
  if (!s.categories?.length) store.update(st => { st.categories = [...DEFAULT_CATEGORIES]; });
  if (!store.get().seeded?.car2026) store.update(st => {
    st.seeded = { ...(st.seeded || {}), car2026: true };
    for (const b of CAR_BILLS){
      if (st.recurring.some(r => r.name.toLowerCase() === b.name.toLowerCase())) continue;
      st.recurring.push({ id:uid(), ...b, freq:'year', kind:'need', category:'Transport', bank:'' });
    }
  });
  // 15 Dec, later: the mortgage comes out of NAB; no savings goals yet, so Goals is hidden.
  if (!store.get().seeded?.dec15b) store.update(st => {
    st.seeded = { ...(st.seeded || {}), dec15b: true };
    if (!st.banks.includes('NAB')) st.banks.push('NAB');
    for (const r of st.recurring) if (/mortgage/i.test(r.name) && (!r.bank || r.bank === 'Up')) r.bank = 'NAB';
    if (!st.goals.length) st.hidden = { ...(st.hidden || {}), goals: true };
    if (typeof st.spreadOver !== 'number' || st.catchMode === 'now') st.spreadOver = 0;
  });
  // What Alex said on 15 Dec: roadside is paid; the mortgage and home insurance start next month.
  if (!store.get().seeded?.dec15) store.update(st => {
    st.seeded = { ...(st.seeded || {}), dec15: true };
    for (const r of st.recurring){
      if (/roadside/i.test(r.name) && r.next === '2026-12-25' && !(r.paidLog || []).length)
        r.paidLog = [{ due: '2026-12-25', on: '2026-12-15' }];
      if (/mortgage|home( and contents)? insurance|home & contents/i.test(r.name) && !r.start)
        r.start = '2027-01-01';
    }
  });
}

const monthlyIncome = () => store.get().incomes.reduce((n,i) => n + toMonthly(i.amount, i.freq), 0);
// The steady monthly cost of every bill: the same each month once caught up.
const monthlyFixed  = () => steadyMonthly(store.get().recurring);
const monthlyGoals  = () => store.get().goals.reduce((n,g) => n + (g.monthly || 0), 0);
const leftover      = () => monthlyIncome() - monthlyFixed() - monthlyGoals();

/* ---------------- catch-up ---------------- */
const acct = () => store.get().catchBank || 'Up';
const inUp = x => !x.bank || x.bank === acct();
const fmtDay = k => {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-AU', { day:'numeric', month:'short', ...(y !== new Date().getFullYear() ? { year:'numeric' } : {}) });
};
const monthName = k => { const [y, m] = k.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('en-AU', { month:'short' }); };
const MAX_SPREAD = 6;
const calc = (over) => {
  const s = store.get();
  if (!s.balance) return null;
  return catchUp({ balance: s.balance.amount, bills: s.recurring.filter(inUp), today: today(),
    day: s.catchDay || 1, startMonth: s.catchStart || '', spreadOver: over ?? (s.spreadOver || 0) });
};
const up = n => money(Math.ceil(n - 0.004));

/* The plan to get there, as a short schedule: today, the catch-up months, then steady. */
function scheduleHTML(c){
  const p = c.plan, A = esc(acct());
  const rows = [];
  if (p.now > 0.5 || !p.over) rows.push(['Today', p.now > 0.5 ? up(p.now) : '$0', p.now > 0.5 ? `into ${A}` : 'nothing to add']);
  if (p.over) rows.push([p.over === 1 ? monthName(c.start) : `${monthName(c.start)} to ${monthName(nthMonth(c.start, p.over - 1))}`, up(p.first), 'a month']);
  rows.push([`From ${p.over ? monthName(p.then) : monthName(c.start)}`, up(c.monthly), 'a month, for good']);
  return rows.map(([l, v, sub]) => `<div class="sched-row"><span>${l}</span><span><b class="mono">${v}</b> <small>${sub}</small></span></div>`).join('');
}
const nthMonth = (k, n) => { const [y, m] = k.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`; };

function catchHTML(){
  const s = store.get(), A = esc(acct());
  const balCard = `
  <div class="card in">
    <label class="label" style="margin:0" for="up-bal">In ${A} right now</label>
    <div class="row" style="gap:8px;margin-top:8px">
      <input class="input grow" id="up-bal" type="number" inputmode="decimal" step="0.01" style="min-width:0"
        value="${s.balance ? s.balance.amount : ''}" placeholder="Balance from your banking app">
      <button class="btn btn-primary" data-act="upsave">Save</button>
    </div>
    ${s.balance && s.balance.at !== today() ? `<div class="tiny muted" style="margin-top:6px">Entered ${fmtDay(s.balance.at)}. Update it before you move money.</div>` : ''}
  </div>`;
  const c = calc();
  if (!c) return balCard;
  const short = c.gap > 0.5;
  const max = Math.min(MAX_SPREAD, c.maxSpread), val = Math.min(max, s.spreadOver || 0);
  return `
  ${balCard}
  <div class="card in" style="margin-top:12px">
    ${rowLine(`${A} should have now`, `<b>${up(c.should)}</b>`)}
    ${rowLine('It has', money(c.have, 2))}
    <div class="spread" style="padding-top:10px">
      <b style="color:${short ? 'var(--bad)' : 'var(--good)'}">${short ? 'Short by' : 'Ahead by'}</b>
      <b class="mono" style="font-size:18px;color:${short ? 'var(--bad)' : 'var(--good)'}">${short ? up(c.gap) : money(Math.floor(c.ahead))}</b>
    </div>
  </div>
  ${short && max > 0 ? `<div class="card in" style="margin-top:12px">
    <div class="spread"><b>Catch up over</b><b id="sp-label">${spreadLabel(val)}</b></div>
    <input type="range" class="range" id="sp-range" min="0" max="${max}" step="1" value="${val}" aria-label="Months to catch up over">
    <div class="spread tiny muted" style="margin-top:-2px"><span>Today</span><span>${max} month${max > 1 ? 's' : ''}, the most before it is needed</span></div>
    <div id="sp-out" style="margin-top:12px">${scheduleHTML(c)}</div>
  </div>` : `<div class="card in" style="margin-top:12px">${scheduleHTML(c)}</div>`}
  <div class="tiny muted" style="margin:12px 2px 0;line-height:1.5">Bills from ${A} or with no bank. Transfers on the ${ordinal(s.catchDay || 1)}. Change these in settings.</div>`;
}
const spreadLabel = n => n ? `${n} month${n > 1 ? 's' : ''}` : 'Today, in one go';
const ordinal = n => n + (n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th');

/* The slider redraws only the schedule while it moves; it saves when let go. */
function bindSlider(){
  const r = root.querySelector('#sp-range');
  if (!r) return;
  const show = () => {
    const n = +r.value, c = calc(n);
    root.querySelector('#sp-label').textContent = spreadLabel(n);
    if (c) root.querySelector('#sp-out').innerHTML = scheduleHTML(c);
  };
  r.addEventListener('input', show);
  r.addEventListener('change', () => { store.update(s => { s.spreadOver = +r.value; }); show(); });
}

function saveBalance(){
  const raw = (document.getElementById('up-bal')?.value || '').replace(/[$,\s]/g, '');
  if (raw === '' || isNaN(+raw)){ toast('Type the balance in'); return; }
  const amount = round(+raw, 2);
  store.update(st => {
    st.balance = { amount, at: today(), ts: Date.now() };
    st.balanceLog = [{ at: today(), amount }, ...(st.balanceLog || [])].slice(0, 30);
  });
  toast('Saved'); render();
}

/* ---------------- summary ---------------- */
export async function summary(){
  await store.load();
  migrate();
  const c = !store.get().hidden?.catch && calc();
  if (c) return {
    headline: c.gap > 0.5 ? `${acct()} short ${up(c.gap)}` : `${acct()} on track`,
    detail: `${up(c.monthly)} a month into ${acct()}`,
    badge: c.gap > 0.5 ? 'Catch up' : null,
  };
  if (!store.get().incomes.length) return { headline:'Not set up', detail:'Add your income to get started' };
  const left = leftover();
  return {
    headline: money(left) + ' spare',
    detail: `${money(monthlyFixed())} bills · ${money(monthlyGoals())} to goals`,
    badge: left < 0 ? 'Over' : null,
  };
}

/* ---------------- mount ---------------- */
export async function mount(el){
  root = el;
  await store.load();
  migrate();
  render();
}

const TABS = [['plan','Plan'],['fixed','Bills'],['goals','Goals'],['catch','Catch-up']];
const shownTabs = () => TABS.filter(([v]) => v === 'plan' || v === 'fixed' || !store.get().hidden?.[v]);

function paintView(){
  if (!shownTabs().some(([v]) => v === tab)) tab = 'plan';
  root.innerHTML = `
  <header class="in">
    <div class="spread">
      <div>
        <div class="eyebrow">Money · Ledger</div>
        <h1 class="page-h1">${
          tab==='plan' ? 'The plan' : tab==='fixed' ? 'Bills' : tab==='catch' ? 'Catch-up' : 'Goals'}</h1>
      </div>
      <button class="chip" data-act="settings">${icon('settings',18)}</button>
    </div>
  </header>

  <div class="seg sticky" style="margin:16px 0">
    ${shownTabs().map(([v,l]) =>
      `<button class="${tab===v?'on':''}" data-act="tab" data-v="${v}">${l}</button>`).join('')}
  </div>

  ${tab==='plan' ? planHTML() : tab==='fixed' ? fixedHTML() : tab==='catch' ? catchHTML() : goalsHTML()}`;

  bind();
  bindSlider();
}

/* Re-rendering swaps the whole view via innerHTML. For a moment the page
   has no height, so the browser clamps scrollY to 0 and you get thrown to
   the top — which is what happened every time a set or a number was
   logged. Capture the offset, repaint, put it back. */
function render(){
  paintApp('ledger', paintView);
}

/* ---------------- plan (the money flow) ---------------- */
function planHTML(){
  const s = store.get();
  if (!s.incomes.length){
    return `<div class="card in">
      <div class="card-title">Start here</div>
      <p class="card-note" style="margin:8px 0 14px">
        Add what comes in and what goes out automatically. This app doesn't want every coffee —
        it works out what should move where each month.
      </p>
      <button class="btn btn-primary block" data-act="addincome">Add an income source</button>
    </div>`;
  }

  const inc = monthlyIncome(), fixed = monthlyFixed(), goalsM = monthlyGoals();
  const goalsOn = !s.hidden?.goals || goalsM > 0;
  const left = leftover();
  const pct = x => inc > 0 ? Math.max(0, Math.min(100, x / inc * 100)) : 0;

  return `
  <div class="hero in">
    <div class="spread" style="align-items:flex-start">
      <div><div class="hero-num">${money(Math.max(0,left))}</div>
        <div class="hero-cap">spare each month, after everything</div></div>
    </div>
    <div class="bar" style="display:flex;gap:2px;background:color-mix(in srgb, currentColor 22%, transparent)">
      <i style="width:${pct(fixed)}%;background:currentColor;border-radius:var(--r-bar) 0 0 var(--r-bar)"></i>
      <i style="width:${pct(goalsM)}%;background:color-mix(in srgb, currentColor 62%, transparent);border-radius:0"></i>
      <i style="width:${pct(Math.max(0,left))}%;background:color-mix(in srgb, currentColor 34%, transparent);border-radius:0 var(--r-bar) var(--r-bar) 0"></i>
    </div>
    <div class="hero-cap" style="margin-top:9px;font-size:12.5px">
      ${money(fixed)} bills${goalsOn ? ` · ${money(goalsM)} to goals` : ''} · ${money(Math.max(0,left))} spare
    </div>
  </div>

  ${left < 0 ? `
  <div class="card in in-2" style="margin-top:14px;background:var(--bad-tint);border-color:transparent">
    <div class="card-title" style="color:var(--bad)">You're over by ${money(-left)}</div>
    <div class="card-note" style="margin-top:4px">
      Bills${goalsOn ? ' and goals' : ''} add up to more than comes in.
    </div>
  </div>` : ''}

  <div class="sec">Money in</div>
  <div class="stack" style="gap:8px">
    ${s.incomes.map(i => {
      const note = conversionNote(i.amount, i.freq);
      return `<button class="rowcard" data-act="editincome" data-id="${i.id}" style="width:100%;text-align:left">
        <div class="grow"><b>${esc(i.name)}</b>
          <span class="sub">${money(i.amount)} / ${esc(FREQ_LABEL[i.freq]||i.freq)}${i.bank ? ' → ' + esc(i.bank) : ''}</span>
          ${note ? `<span class="sub" style="font-size:11.5px;opacity:.75">${note}</span>` : ''}</div>
        <span class="mono" style="font-weight:700">${money(toMonthly(i.amount,i.freq))}</span>
        <span class="caret">›</span>
      </button>`;
    }).join('')}
    <button class="btn btn-plain btn-sm block" data-act="addincome">+ Add income</button>
  </div>


  <div class="sec">Where it goes</div>
  <div class="card in">
    ${rowLine('Income', money(inc))}
    ${rowLine('Bills', '−' + money(fixed))}
    ${byAccount().map(([bank, amt]) => `<div class="spread" style="padding:5px 0 5px 14px;border-bottom:1px solid var(--line-soft)">
      <span class="tiny muted">from ${esc(bank)}</span><span class="mono tiny">${money(amt)}</span></div>`).join('')}
    ${goalsOn ? rowLine('Savings goals', '−' + money(goalsM)) : ''}
    ${rowLine('<b>Spare to spend</b>',
      `<b style="color:${left<0?'var(--bad)':'var(--good)'}">${money(left)}</b>`)}
    <div class="tiny muted" style="margin-top:12px;line-height:1.55">
      About <b>${money(Math.max(0,left) / 4.333)}</b> a week to spend.
    </div>
  </div>`;
}

/** Monthly bills per account, biggest first. Bills with no bank set count toward the catch-up account. */
const byAccount = () => {
  const acc = {};
  for (const r of store.get().recurring) acc[r.bank || acct()] = (acc[r.bank || acct()] || 0) + monthlyOf(r);
  return Object.entries(acc).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
};
const monthlyOf = r => r.freq === 'once' ? 0 : toMonthly(r.amount, r.freq);

const rowLine = (l, v) => `<div class="spread" style="padding:8px 0;border-bottom:1px solid var(--line-soft)">
  <span class="card-note">${l}</span><span class="mono" style="font-size:14.5px">${v}</span></div>`;

/* ---------------- bills ----------------
   By category, biggest first. Each bill says how often and when; yearly,
   quarterly and one-off bills with a date have a tick for when they are paid. */
const FREQ_WORD = { week:'weekly', fortnight:'fortnightly', month:'monthly', quarter:'quarterly', year:'yearly', once:'one-off' };
function fixedHTML(){
  const rs = store.get().recurring, t = today();
  const byCat = {};
  rs.forEach(r => { (byCat[r.category || 'Other'] ||= []).push(r); });
  const sum = list => list.reduce((n, r) => n + monthlyOf(r), 0);
  const cats = Object.entries(byCat).sort((a, b) => sum(b[1]) - sum(a[1]));
  const row = r => {
    const tick = tickable(r), due = tick ? dueFor(r) : null, paid = tick && isPaid(r, t), late = due && due < t && !paid;
    const bits = [`${money(r.amount)} ${FREQ_WORD[r.freq] || r.freq}`];
    if (r.start && r.start > t) bits.push(`starts ${fmtDay(r.start)}`);
    if (tick) bits.push(paid ? (due ? `paid, next ${fmtDay(due)}` : 'paid') : late ? `<span style="color:var(--bad);font-weight:700">due ${fmtDay(due)}</span>` : `due ${fmtDay(due)}`);
    else if (TICK_FREQ.has(r.freq)) bits.push('no due date');
    if (r.bank) bits.push(esc(r.bank));
    return `<div class="bill-row" style="${paid ? 'opacity:.6' : ''}">
      ${tick ? `<button class="tick ${paid ? 'on' : ''}" data-act="paid" data-id="${r.id}" aria-label="${paid ? 'Mark not paid' : 'Mark paid'}: ${esc(r.name)}">${paid ? '✓' : ''}</button>` : ''}
      <button class="grow" data-act="editfixed" data-id="${r.id}">
        <span class="bill-name">${esc(r.name)}</span><span class="bill-sub">${bits.join(' · ')}</span>
      </button>
      <span class="mono">${r.freq === 'once' ? '' : money(monthlyOf(r)) + '<small class="muted">/mo</small>'}</span>
    </div>`;
  };
  return `
  <div class="card in">
    <div class="spread">
      <div><div class="card-note">Bills, each month</div>
        <div class="disp" style="font-size:30px;margin-top:2px">${money(monthlyFixed())}</div></div>
      <button class="btn btn-soft btn-sm" data-act="addfixed">+ Add</button>
    </div>
  </div>
  ${!rs.length ? empty(icon('note',34),'No bills yet.') : ''}
  ${cats.map(([cat, items]) => `<div class="sec">${esc(cat)} · ${money(sum(items))}/mo</div>
    <div class="card in bill-list">${items.sort((a, b) => monthlyOf(b) - monthlyOf(a)).map(row).join('')}</div>`).join('')}`;
}
const TICK_FREQ = new Set(['year', 'quarter', 'once']);

/** Tick a yearly bill off (or undo the last tick). */
function togglePaid(id){
  const t = today();
  store.update(s => {
    const r = s.recurring.find(x => x.id === id);
    if (!r || !tickable(r)) return;
    if (isPaid(r, t)) r.paidLog = (r.paidLog || []).slice(0, -1);
    else { const due = dueFor(r); if (due) r.paidLog = [...(r.paidLog || []), { due, on: t, ts: Date.now() }].slice(-6); }
  });
  render();
}

/* ---------------- goals ---------------- */
function goalsHTML(){
  const gs = store.get().goals;
  if (!gs.length){
    return `<div class="card in">
      <div class="card-title">Savings goals</div>
      <p class="card-note" style="margin:8px 0 14px">
        A buffer, a trip, the renovation. Set a target and a monthly amount, and the Plan tab
        turns it into a list of transfers.
      </p>
      <button class="btn btn-primary block" data-act="addgoal">Add a goal</button>
    </div>`;
  }
  return `
  <button class="btn btn-primary block in" data-act="addgoal">+ New goal</button>
  <div class="stack" style="margin-top:14px;gap:10px">
    ${gs.map(g => {
      const pct = g.target > 0 ? Math.min(100, (g.saved||0) / g.target * 100) : 0;
      const remain = Math.max(0, g.target - (g.saved||0));
      const months = g.monthly > 0 ? Math.ceil(remain / g.monthly) : null;
      return `<button class="card in" data-act="editgoal" data-id="${g.id}" style="width:100%;text-align:left">
        <div class="spread" style="align-items:baseline">
          <b style="font-size:15.5px">${esc(g.name)}</b>
          ${g.bank ? `<span class="badge accent">${esc(g.bank)}</span>` : ''}
        </div>
        <div class="spread" style="align-items:baseline;margin-top:6px">
          <span class="disp" style="font-size:22px">${money(g.saved||0)}</span>
          <span class="tiny muted">of ${money(g.target)}</span>
        </div>
        <div class="meter-track" style="background:var(--bg-sunk);margin-top:8px">
          <div class="meter-fill" style="width:${pct}%;background:var(--accent-1)"></div>
        </div>
        <div class="spread tiny muted" style="margin-top:8px">
          <span>${g.monthly > 0 ? money(g.monthly) + '/month' : 'No monthly amount set'}</span>
          <span>${months !== null
            ? (months === 0 ? 'Done ✓' : `${months} month${months>1?'s':''} to go`)
            : remain > 0 ? money(remain) + ' to go' : 'Done ✓'}</span>
        </div>
      </button>`;
    }).join('')}
  </div>
  <div class="card in" style="margin-top:14px">
    ${rowLine('Committed monthly', money(monthlyGoals()))}
    ${rowLine('<b>Left to spend</b>',
      `<b style="color:${leftover()<0?'var(--bad)':'var(--good)'}">${money(leftover())}</b>`)}
  </div>`;
}

/* ---------------- income / fixed / goal editors ---------------- */
const freqOptions = (sel, withQuarter, withOnce) =>
  [['week','Weekly'],['fortnight','Fortnightly'],['month','Monthly'],
   ...(withQuarter ? [['quarter','Quarterly']] : []),['year','Yearly'], ...(withOnce ? [['once','Just once']] : [])]
  .map(([v,l]) => `<option value="${v}" ${sel===v?'selected':''}>${l}</option>`).join('');

const bankChips = (sel, act) => store.get().banks
  .map(b => `<button class="chip ${sel===b?'on':''}" data-act="${act}" data-v="${esc(b)}">${esc(b)}</button>`).join('');

function editIncome(inc){
  const isNew = !inc;
  const d = inc || { name:'', amount:0, freq:'month', bank:store.get().banks[0] };
  openSheet(`
    <h2>${isNew ? 'Add income' : 'Edit income'}</h2>
    <p class="sub">Take-home, after tax. Add a separate line for anything irregular — family help, side work.</p>
    <label class="label">What is it</label>
    <input class="input" id="i-name" value="${esc(d.name)}" placeholder="Salary, freelance, a refund…">
    <div class="grid2" style="margin-top:12px">
      <div><label class="label">Amount</label>
        <input class="input" type="number" inputmode="decimal" id="i-amt" value="${d.amount||''}" placeholder="0"></div>
      <div><label class="label">How often</label>
        <select class="select" id="i-freq">${freqOptions(d.freq)}</select></div>
    </div>
    <label class="label" style="margin-top:12px">Next pay day <span class="muted" style="font-weight:400">(optional, lands it on the day in the Up projection)</span></label>
    <input class="input" type="date" id="i-next" value="${esc(d.next || '')}">
    <label class="label" style="margin-top:16px">Lands in</label>
    <div class="chips">${bankChips(d.bank,'bank')}</div>
    <button class="btn btn-primary block" style="margin-top:18px" data-act="save">${isNew?'Add':'Save'}</button>
    ${!isNew ? `<button class="btn btn-ghost block" style="color:var(--bad)" data-act="rm">Delete</button>` : ''}
    <button class="btn btn-ghost block" data-act="close">Cancel</button>
  `);
  let bank = d.bank;
  bindActions(document.querySelector('.sheet'), {
    bank: (dd, el) => { bank = dd.v; el.parentElement.querySelectorAll('.chip').forEach(c => c.classList.toggle('on', c===el)); },
    save: () => {
      const name = sheetVal('i-name').trim(), amt = sheetNum('i-amt');
      if (!name || amt <= 0){ toast('Name and amount, please'); return; }
      const obj = { id: inc?.id || uid(), name, amount:amt, freq:sheetVal('i-freq'), bank, next:sheetVal('i-next') || '' };
      store.update(s => {
        const i = s.incomes.findIndex(x => x.id === obj.id);
        if (i >= 0) s.incomes[i] = obj; else s.incomes.push(obj);
      });
      closeSheet(); toast('Saved'); render();
    },
    rm: () => {
      store.update(s => { s.incomes = s.incomes.filter(x => x.id !== inc.id); });
      closeSheet(); toast('Deleted'); render();
    },
    close: closeSheet,
  });
}

function editFixed(r){
  const isNew = !r;
  const s0 = store.get();
  const d = r || { name:'', amount:0, freq:'month', kind:'need', category:s0.categories[0], bank:s0.banks[0] };
  openSheet(`
    <h2>${isNew ? 'Add a bill' : 'Edit bill'}</h2>
    <p class="sub">Anything that leaves your account without you deciding each time.</p>
    <label class="label">What is it</label>
    <input class="input" id="f-name" value="${esc(d.name)}" placeholder="Rent, gym, Spotify…">
    <div class="grid2" style="margin-top:12px">
      <div><label class="label">Amount</label>
        <input class="input" type="number" inputmode="decimal" id="f-amt" value="${d.amount||''}"></div>
      <div><label class="label">How often</label>
        <select class="select" id="f-freq">${freqOptions(d.freq, true, true)}</select></div>
    </div>
    <div class="grid2" style="margin-top:12px">
      <div><label class="label">Next due</label>
        <input class="input" type="date" id="f-next" value="${esc(d.next || '')}"></div>
      <div><label class="label">Starts <span class="muted" style="font-weight:400">(if not yet)</span></label>
        <input class="input" type="date" id="f-start" value="${esc(d.start || '')}"></div>
    </div>

    <label class="label" style="margin-top:16px">Category</label>
    <div class="chips">${s0.categories.map(c =>
      `<button class="chip ${d.category===c?'on':''}" data-act="cat" data-v="${esc(c)}">${esc(c)}</button>`).join('')}</div>

    <label class="label" style="margin-top:16px">Comes out of</label>
    <div class="chips">${bankChips(d.bank,'bank')}</div>

    <label class="label" style="margin-top:16px">Type</label>
    <div class="chips">
      ${[['need','Need'],['want','Want'],['save','Savings']].map(([v,l]) =>
        `<button class="chip ${d.kind===v?'on':''}" data-act="kind" data-v="${v}">${l}</button>`).join('')}
    </div>

    <button class="btn btn-primary block" style="margin-top:18px" data-act="save">${isNew?'Add':'Save'}</button>
    ${!isNew ? `<button class="btn btn-ghost block" style="color:var(--bad)" data-act="rm">Delete</button>` : ''}
    <button class="btn btn-ghost block" data-act="close">Cancel</button>
  `);
  let kind = d.kind, cat = d.category, bank = d.bank;
  const pick = (el) => el.parentElement.querySelectorAll('.chip').forEach(c => c.classList.toggle('on', c===el));
  bindActions(document.querySelector('.sheet'), {
    kind: (dd, el) => { kind = dd.v; pick(el); },
    cat:  (dd, el) => { cat  = dd.v; pick(el); },
    bank: (dd, el) => { bank = dd.v; pick(el); },
    save: () => {
      const name = sheetVal('f-name').trim(), amt = sheetNum('f-amt');
      if (!name || amt <= 0){ toast('Name and amount, please'); return; }
      const freq = sheetVal('f-freq'), next = sheetVal('f-next') || '';
      if (freq === 'once' && !next){ toast('A one-off needs its date'); return; }
      const start = sheetVal('f-start') || '';
      const obj = { id: r?.id || uid(), name, amount:amt, freq, kind, category:cat, bank, next, ...(start ? { start } : {}),
        ...(r?.paidLog && r.next === next ? { paidLog: r.paidLog } : {}) };   // a new date starts fresh
      store.update(s => {
        const i = s.recurring.findIndex(x => x.id === obj.id);
        if (i >= 0) s.recurring[i] = obj; else s.recurring.push(obj);
      });
      closeSheet(); toast('Saved'); render();
    },
    rm: () => {
      store.update(s => { s.recurring = s.recurring.filter(x => x.id !== r.id); });
      closeSheet(); toast('Deleted'); render();
    },
    close: closeSheet,
  });
}

function editGoal(g){
  const isNew = !g;
  const d = g || { name:'', target:0, saved:0, monthly:0, bank:store.get().banks[0], note:'' };
  openSheet(`
    <h2>${isNew ? 'New goal' : 'Edit goal'}</h2>
    <p class="sub">Where your leftover money should go, and how much each month.</p>
    <label class="label">Goal</label>
    <input class="input" id="g-name" value="${esc(d.name)}" placeholder="Emergency buffer, holiday, renovation…">
    <div class="grid2" style="margin-top:12px">
      <div><label class="label">Target</label>
        <input class="input" type="number" inputmode="numeric" id="g-target" value="${d.target||''}"></div>
      <div><label class="label">Saved so far</label>
        <input class="input" type="number" inputmode="numeric" id="g-saved" value="${d.saved||''}"></div>
    </div>
    <label class="label" style="margin-top:16px">Transfer each month</label>
    <input class="input" type="number" inputmode="numeric" id="g-monthly" value="${d.monthly||''}" placeholder="0">
    <div class="tiny muted" style="margin-top:6px">This is what appears in the transfer plan on the Plan tab.</div>

    <label class="label" style="margin-top:16px">Held in</label>
    <div class="chips">${bankChips(d.bank,'bank')}</div>

    <button class="btn btn-primary block" style="margin-top:18px" data-act="save">${isNew?'Add':'Save'}</button>
    ${!isNew ? `<button class="btn btn-ghost block" style="color:var(--bad)" data-act="rm">Delete</button>` : ''}
    <button class="btn btn-ghost block" data-act="close">Cancel</button>
  `);
  let bank = d.bank;
  bindActions(document.querySelector('.sheet'), {
    bank: (dd, el) => { bank = dd.v; el.parentElement.querySelectorAll('.chip').forEach(c => c.classList.toggle('on', c===el)); },
    save: () => {
      const name = sheetVal('g-name').trim();
      if (!name){ toast('Name it'); return; }
      const obj = { id: g?.id || uid(), name, target:sheetNum('g-target'), saved:sheetNum('g-saved'),
                    monthly:sheetNum('g-monthly'), bank, note:'' };
      store.update(s => {
        const i = s.goals.findIndex(x => x.id === obj.id);
        if (i >= 0) s.goals[i] = obj; else s.goals.push(obj);
      });
      closeSheet(); toast('Saved'); render();
    },
    rm: () => {
      store.update(s => { s.goals = s.goals.filter(x => x.id !== g.id); });
      closeSheet(); toast('Deleted'); render();
    },
    close: closeSheet,
  });
}

/* ---------------- settings: banks & categories ---------------- */
function openSettings(){
  const s = store.get(), hid = s.hidden || {};
  const toggle = (k, label) => `<button class="chip ${hid[k] ? '' : 'on'}" data-act="tabtoggle" data-v="${k}">${hid[k] ? '' : '✓ '}${label}</button>`;
  openSheet(`
    <h2>Ledger settings</h2>

    <label class="label">Tabs</label>
    <div class="chips"><span class="chip on" aria-disabled="true">✓ Plan</span><span class="chip on" aria-disabled="true">✓ Bills</span>${toggle('goals', 'Goals')}${toggle('catch', 'Catch-up')}</div>

    ${hid.catch ? '' : `<label class="label" style="margin-top:20px">Catch-up account</label>
    <div class="chips">${s.banks.map(b => `<button class="chip ${acct() === b ? 'on' : ''}" data-act="cbank" data-v="${esc(b)}">${esc(b)}</button>`).join('')}</div>
    <div class="grid2" style="margin-top:12px">
      <div><label class="label">Transfer lands on the</label>
        <select class="select" id="c-day">${Array.from({ length: 28 }, (_, i) => i + 1).map(n => `<option value="${n}" ${(s.catchDay || 1) === n ? 'selected' : ''}>${ordinal(n)}</option>`).join('')}</select></div>
      <div><label class="label">Starting</label>
        <input class="input" type="month" id="c-start" value="${esc(s.catchStart || '')}" placeholder="Next month"></div>
    </div>
    <div class="tiny muted" style="margin-top:6px">Leave Starting empty for next month. Bills with no bank count toward this account.</div>`}

    <label class="label" style="margin-top:20px">Bank accounts</label>
    <div class="chips">
      ${s.banks.map(b => `<button class="chip" data-act="rmbank" data-v="${esc(b)}">${esc(b)} ✕</button>`).join('')}
    </div>
    <div class="row" style="margin-top:10px;gap:8px">
      <input class="input grow" id="new-bank" placeholder="Add an account">
      <button class="btn btn-soft btn-sm" data-act="addbank">Add</button>
    </div>

    <label class="label" style="margin-top:20px">Categories</label>
    <div class="chips">
      ${s.categories.map(c => `<button class="chip" data-act="rmcat" data-v="${esc(c)}">${esc(c)} ✕</button>`).join('')}
    </div>
    <div class="row" style="margin-top:10px;gap:8px">
      <input class="input grow" id="new-cat" placeholder="Add a category">
      <button class="btn btn-soft btn-sm" data-act="addcat">Add</button>
    </div>
    <div class="tiny muted" style="margin-top:8px">Removing an account or category leaves existing bills as they are.</div>

    <button class="btn btn-primary block" style="margin-top:20px" data-act="close">Done</button>
  `);
  const reopen = () => { saveCatch(); closeSheet(); setTimeout(openSettings, 160); render(); };
  const saveCatch = () => {
    const day = +(document.getElementById('c-day')?.value || 0), start = document.getElementById('c-start')?.value;
    store.update(st => {
      if (day) st.catchDay = day;
      if (start !== undefined) st.catchStart = /^\d{4}-\d{2}$/.test(start || '') ? start : '';
    });
  };
  bindActions(document.querySelector('.sheet'), {
    tabtoggle: d => { store.update(st => { st.hidden = { ...(st.hidden || {}), [d.v]: !st.hidden?.[d.v] }; }); reopen(); },
    cbank: d => { store.update(st => { st.catchBank = d.v; }); reopen(); },
    addbank: () => {
      const v = sheetVal('new-bank').trim();
      if (!v) return;
      store.update(st => { if (!st.banks.includes(v)) st.banks.push(v); });
      reopen();
    },
    rmbank: d => {
      if (d.v === acct()){ toast(`${d.v} is the catch-up account. Pick another first.`); return; }
      store.update(st => { st.banks = st.banks.filter(b => b !== d.v); }); reopen();
    },
    addcat: () => {
      const v = sheetVal('new-cat').trim();
      if (!v) return;
      store.update(st => { if (!st.categories.includes(v)) st.categories.push(v); });
      reopen();
    },
    rmcat: d => { store.update(st => { st.categories = st.categories.filter(c => c !== d.v); }); reopen(); },
    close: () => { saveCatch(); closeSheet(); render(); },
  });
}

/* ---------------- bind ---------------- */
function bind(){
  bindActions(root, {
    tab: d => { tab = d.v; render(); },
    settings: openSettings,
    addincome: () => editIncome(null),
    editincome: d => editIncome(store.get().incomes.find(x => x.id === d.id)),
    addfixed: () => editFixed(null),
    upsave: saveBalance,
    paid: d => togglePaid(d.id),
    editfixed: d => editFixed(store.get().recurring.find(x => x.id === d.id)),
    addgoal: () => editGoal(null),
    editgoal: d => editGoal(store.get().goals.find(x => x.id === d.id)),
  });
}
