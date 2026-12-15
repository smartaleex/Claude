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
  catchMode: 'now',  // catch-up shown as a top-up now, or spread
  spreadOver: 3,     // months to spread a catch-up over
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
const ACCOUNT = 'Up';
const inUp = x => !x.bank || x.bank === ACCOUNT;
const fmtDay = k => {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-AU', { day:'numeric', month:'short', ...(y !== new Date().getFullYear() ? { year:'numeric' } : {}) });
};
const monthName = k => { const [y, m] = k.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('en-AU', { month:'short' }); };
const calc = () => {
  const s = store.get();
  if (!s.balance) return null;
  return catchUp({ balance: s.balance.amount, bills: s.recurring.filter(inUp), today: today(), spreadOver: s.spreadOver || 3 });
};

function catchHTML(){
  const s = store.get(), c = calc();
  const balCard = `
  <div class="card in">
    <label class="label" style="margin:0" for="up-bal">In ${ACCOUNT} right now</label>
    <div class="row" style="gap:8px;margin-top:8px">
      <input class="input grow" id="up-bal" type="number" inputmode="decimal" step="0.01" style="min-width:0"
        value="${s.balance ? s.balance.amount : ''}" placeholder="Balance from the ${ACCOUNT} app">
      <button class="btn btn-primary" data-act="upsave">Save</button>
    </div>
    ${s.balance && s.balance.at !== today() ? `<div class="tiny muted" style="margin-top:6px">Entered ${fmtDay(s.balance.at)}. Update it before you move money.</div>` : ''}
  </div>`;
  if (!c) return balCard;
  const mode = s.catchMode === 'spread' ? 'spread' : 'now';
  const sp = c.spread, until = nthMonthLabel(c.start, sp.over);
  const result = mode === 'now'
    ? (c.topUp > 0.5
        ? `<div class="disp" style="font-size:30px">${money(Math.ceil(c.topUp))}</div>
           <div class="card-note" style="margin-top:2px">to put into ${ACCOUNT} now</div>
           <div class="tiny muted" style="margin-top:8px">${ACCOUNT} needs ${money(Math.ceil(c.need))}. You have ${money(c.have)}.</div>`
        : `<div class="disp" style="font-size:30px">Nothing to top up</div>
           <div class="card-note" style="margin-top:2px">${money(Math.floor(c.spare))} more than it needs</div>`)
    : (c.topUp > 0.5
        ? `<div class="disp" style="font-size:30px">${money(Math.ceil(sp.first))}<span style="font-size:16px"> a month</span></div>
           <div class="card-note" style="margin-top:2px">${monthName(c.start)} ${sp.over === 2 ? 'and' : 'to'} ${until}, then ${money(Math.ceil(c.monthly))}</div>
           ${sp.now > 0.5 ? `<div class="tiny" style="margin-top:8px;color:var(--bad);font-weight:600">Plus ${money(Math.ceil(sp.now))} now, for what is due before ${fmtDay(c.start)}.</div>` : ''}
           <div class="chips" style="margin-top:12px">${[2, 3, 4].map(n =>
             `<button class="chip ${sp.over === n ? 'on' : ''}" data-act="spreadover" data-v="${n}">${n} months</button>`).join('')}</div>`
        : `<div class="disp" style="font-size:30px">Nothing to catch up</div>
           <div class="card-note" style="margin-top:2px">${money(Math.ceil(c.monthly))} a month from ${fmtDay(c.start)} covers it</div>`);
  return `
  ${balCard}
  <div class="card in" style="margin-top:12px">
    <div class="card-note">From ${fmtDay(c.start)}, every month</div>
    <div class="disp" style="font-size:34px;margin-top:2px">${money(Math.ceil(c.monthly))}</div>
    <div class="tiny muted" style="margin-top:4px">into ${ACCOUNT} covers every ${ACCOUNT} bill, for good</div>
  </div>
  <div class="card in" style="margin-top:12px">
    <div class="seg" style="margin-bottom:14px">
      <button class="${mode === 'now' ? 'on' : ''}" data-act="catchmode" data-v="now">Top up now</button>
      <button class="${mode === 'spread' ? 'on' : ''}" data-act="catchmode" data-v="spread">Spread it</button>
    </div>
    ${result}
  </div>
  <div class="tiny muted" style="margin:12px 2px 0;line-height:1.5">Bills paid from ${ACCOUNT} or with no bank. Transfers on the 1st.</div>`;
}
const nthMonthLabel = (start, n) => { const [y, m] = start.split('-').map(Number); return new Date(y, m - 1 + n - 1, 1).toLocaleDateString('en-AU', { month:'short' }); };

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
  const c = calc();
  if (c) return {
    headline: c.topUp > 0.5 ? `Top up ${money(Math.ceil(c.topUp))}` : 'Up is on track',
    detail: `${money(Math.ceil(c.monthly))} a month into Up from ${fmtDay(c.start)}`,
    badge: c.topUp > 0.5 ? 'Catch up' : null,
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

function paintView(){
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
    ${[['plan','Plan'],['fixed','Bills'],['goals','Goals'],['catch','Catch-up']].map(([v,l]) =>
      `<button class="${tab===v?'on':''}" data-act="tab" data-v="${v}">${l}</button>`).join('')}
  </div>

  ${tab==='plan' ? planHTML() : tab==='fixed' ? fixedHTML() : tab==='catch' ? catchHTML() : goalsHTML()}`;

  bind();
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
      ${money(fixed)} bills · ${money(goalsM)} to goals · ${money(Math.max(0,left))} spare
    </div>
  </div>

  ${left < 0 ? `
  <div class="card in in-2" style="margin-top:14px;background:var(--bad-tint);border-color:transparent">
    <div class="card-title" style="color:var(--bad)">You're over by ${money(-left)}</div>
    <div class="card-note" style="margin-top:4px">
      Fixed costs plus goal contributions exceed what comes in. Ease off a goal or trim a fixed cost.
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
    ${rowLine('Savings goals', '−' + money(goalsM))}
    ${rowLine('<b>Spare to spend</b>',
      `<b style="color:${left<0?'var(--bad)':'var(--good)'}">${money(left)}</b>`)}
    <div class="tiny muted" style="margin-top:12px;line-height:1.55">
      That spare figure is your actual weekly spending money — about
      <b>${money(Math.max(0,left) / 4.333)}</b> a week — without touching goals.
    </div>
  </div>`;
}

const rowLine = (l, v) => `<div class="spread" style="padding:8px 0;border-bottom:1px solid var(--line-soft)">
  <span class="card-note">${l}</span><span class="mono" style="font-size:14.5px">${v}</span></div>`;

/* ---------------- bills ----------------
   Two compact lists: regular ones, then the yearly ones you tick off. */
function fixedHTML(){
  const rs = store.get().recurring, t = today();
  const big = rs.filter(r => TICK_FREQ.has(r.freq)).sort((a, b) => (dueFor(a) || '9999').localeCompare(dueFor(b) || '9999'));
  const reg = rs.filter(r => !TICK_FREQ.has(r.freq)).sort((a, b) => toMonthly(b.amount, b.freq) - toMonthly(a.amount, a.freq));
  const line = (r, left, sub, right) => `<div class="bill-row">
      ${left}
      <button class="grow" data-act="editfixed" data-id="${r.id}">
        <span class="bill-name">${esc(r.name)}</span>${sub ? `<span class="bill-sub">${sub}</span>` : ''}
      </button>
      <span class="mono">${right}</span>
    </div>`;
  const notYet = r => r.start && r.start > t ? `starts ${fmtDay(r.start)}` : '';
  const regRow = r => line(r, '', [r.freq !== 'month' ? `${money(r.amount)} a ${esc(FREQ_LABEL[r.freq] || r.freq)}` : '', notYet(r)].filter(Boolean).join(' · '),
    money(toMonthly(r.amount, r.freq)));
  const bigRow = r => {
    const due = dueFor(r), paid = tickable(r) && isPaid(r, t), late = due && due < t && !paid;
    const sub = !tickable(r) ? 'add a due date'
      : paid ? (due ? `paid · next ${fmtDay(due)}` : 'paid')
      : late ? `<span style="color:var(--bad);font-weight:700">due ${fmtDay(due)}</span>` : `due ${fmtDay(due)}`;
    const tick = tickable(r) ? `<button class="tick ${paid ? 'on' : ''}" data-act="paid" data-id="${r.id}" aria-label="${paid ? 'Mark not paid' : 'Mark paid'}: ${esc(r.name)}">${paid ? '✓' : ''}</button>` : '<span class="tick-gap"></span>';
    return line(r, tick, [sub, notYet(r)].filter(Boolean).join(' · '), money(r.amount));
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
  ${reg.length ? `<div class="sec">Regular</div><div class="card in bill-list">${reg.map(regRow).join('')}</div>` : ''}
  ${big.length ? `<div class="sec">Yearly</div><div class="card in bill-list">${big.map(bigRow).join('')}</div>` : ''}`;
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
  const s = store.get();
  openSheet(`
    <h2>Ledger settings</h2>
    <p class="sub">Your accounts and categories. Removing one leaves existing items untouched.</p>

    <label class="label">Bank accounts</label>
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

    <button class="btn btn-ghost block" style="margin-top:20px" data-act="close">Done</button>
  `);
  const reopen = () => { closeSheet(); setTimeout(openSettings, 160); };
  bindActions(document.querySelector('.sheet'), {
    addbank: () => {
      const v = sheetVal('new-bank').trim();
      if (!v) return;
      store.update(st => { if (!st.banks.includes(v)) st.banks.push(v); });
      reopen();
    },
    rmbank: d => { store.update(st => { st.banks = st.banks.filter(b => b !== d.v); }); reopen(); },
    addcat: () => {
      const v = sheetVal('new-cat').trim();
      if (!v) return;
      store.update(st => { if (!st.categories.includes(v)) st.categories.push(v); });
      reopen();
    },
    rmcat: d => { store.update(st => { st.categories = st.categories.filter(c => c !== d.v); }); reopen(); },
    close: () => { closeSheet(); render(); },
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
    catchmode: d => { store.update(s => { s.catchMode = d.v; }); render(); },
    spreadover: d => { store.update(s => { s.spreadOver = +d.v; }); render(); },
    paid: d => togglePaid(d.id),
    editfixed: d => editFixed(store.get().recurring.find(x => x.id === d.id)),
    addgoal: () => editGoal(null),
    editgoal: d => editGoal(store.get().goals.find(x => x.id === d.id)),
  });
}
