/* ============================================================
   Ledger — money, and specifically: can I buy this place?

   Deliberately NOT a transaction logger. The question worth answering
   each month is "what should move where", not "what did I spend on
   coffee". So it models income, fixed costs and savings goals, then
   produces a transfer plan you can action in your banking app.

   Bills: any fixed cost or income can carry its next due date. With the
   bank balance entered once, Ledger plays every dated bill and pay day
   forward (core/bills.js): what the account should hold now, and after
   each bill coming up, so the big yearly ones are not a surprise.

   All arithmetic is local and deterministic. AI is used only where a
   number genuinely has to be looked up — stamp duty and the government
   fees that go with it, which vary by state, price and buyer status.
   ============================================================ */

import { Slice, uid, today } from '../core/store.js';
import { forecast, nextBig, weeklyReserve, nextDue } from '../core/bills.js';
import { ask } from '../core/ai.js';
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
  recurring: [],     // { id, name, amount, freq, kind, category, bank }
  goals: [],         // { id, name, target, saved, monthly, bank, note }
  scenarios: [],
  banks: DEFAULT_BANKS,
  categories: DEFAULT_CATEGORIES,
  income: { amount: 0, freq: 'month' },   // legacy single income, migrated
  spends: [],
  cats: [],
  balance: null,     // { amount, at (day key), bank }: what was in the account that day
  balanceLog: [],    // { at, amount, expected }: each time it was checked
  seeded: {},        // one-off loads already done, so a deleted item stays deleted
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
  if (freq === 'once')      return 'One-off: in the bills forecast, not the monthly total';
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
}

/* ---------------- bills forecast ---------------- */
const fc = () => {
  const s = store.get();
  return forecast({ balance: s.balance, bills: s.recurring, incomes: s.incomes, today: today() });
};
const fmtDay = (k, withYear) => {
  const [y, m, d] = k.split('-').map(Number);
  const t = new Date(y, m - 1, d);
  return t.toLocaleDateString('en-AU', { weekday:'short', day:'numeric', month:'short', ...(withYear || y !== new Date().getFullYear() ? { year:'numeric' } : {}) });
};
const inDays = n => n === 0 ? 'today' : n === 1 ? 'tomorrow' : n < 14 ? `in ${n} days` : n < 70 ? `in ${Math.round(n / 7)} weeks` : `in ${Math.round(n / 30.4)} months`;

const monthlyIncome = () => store.get().incomes.reduce((n,i) => n + toMonthly(i.amount, i.freq), 0);
const monthlyFixed  = () => store.get().recurring.reduce((n,r) => n + toMonthly(r.amount, r.freq), 0);
const monthlyGoals  = () => store.get().goals.reduce((n,g) => n + (g.monthly || 0), 0);
const leftover      = () => monthlyIncome() - monthlyFixed() - monthlyGoals();

/* ---------------- mortgage maths ---------------- */
export function monthlyRepayment(principal, annualRatePct, years){
  const r = annualRatePct / 100 / 12;
  const n = years * 12;
  if (n <= 0) return 0;
  if (r === 0) return principal / n;
  return principal * r / (1 - Math.pow(1 + r, -n));
}

/** NSW transfer duty, residential, general rates. Indexed annually, so
    the AI lookup is the better path when it's available. */
export function stampDutyNSW(price){
  const bands = [
    [17000, 0, 1.25], [36000, 212, 1.50], [97000, 497, 1.75],
    [364000, 1564, 3.50], [1212000, 10909, 4.50],
    [3636000, 49027, 5.50], [Infinity, 182390, 7.00],
  ];
  for (let i = 0; i < bands.length; i++){
    if (price <= bands[i][0]){
      const lower = i === 0 ? 0 : bands[i-1][0];
      return bands[i][1] + (price - lower) * bands[i][2] / 100;
    }
  }
  return price * 0.07;
}

export function modelScenario(sc){
  const price   = sc.price || 0;
  const deposit = (sc.deposit || 0) + (sc.gift || 0);
  const loan    = Math.max(0, price - deposit);
  const lvr     = price > 0 ? loan / price * 100 : 0;

  // A looked-up duty wins over the built-in table when we have one.
  const duty = sc.dutyOverride != null ? sc.dutyOverride
             : sc.firstHome ? 0 : stampDutyNSW(price);
  const lmi  = lvr > 80 ? loan * 0.02 : 0;

  const govFees = (sc.transferFee || 0) + (sc.mortgageReg || 0);
  const buyCosts = (sc.legal || 0) + (sc.inspection || 0) + (sc.loanFee || 0) + (sc.moving || 0);
  const upfront = deposit + duty + lmi + govFees + buyCosts;

  const repay    = monthlyRepayment(loan, sc.rate ?? 6.0, sc.years ?? 30);

  // Property-specific costs
  const strataM  = toMonthly(sc.strata, sc.strataFreq || 'quarter');
  const councilM = toMonthly(sc.council, sc.councilFreq || 'year');
  const insureM  = toMonthly(sc.insurance, 'year');
  const contentsM= toMonthly(sc.contents, 'year');
  const maintM   = toMonthly(sc.maintenance, 'year');

  // Utilities — the bills that come with running the place
  const elecM    = toMonthly(sc.electricity, sc.utilFreq || 'quarter');
  const gasM     = toMonthly(sc.gas, sc.utilFreq || 'quarter');
  const waterM   = toMonthly(sc.water, sc.utilFreq || 'quarter');
  const netM     = toMonthly(sc.internet, 'month');
  const utilities = elecM + gasM + waterM + netM;

  const propertyCosts = strataM + councilM + insureM + contentsM + maintM;
  const housing = repay + propertyCosts + utilities;

  /* Costs that stop when you buy — rent above all, but often current
     utilities too, since the scenario now counts its own. Without this
     the model charges you rent AND a mortgage, making every scenario
     look worse than it is. */
  const replacedIds = sc.replaces || [];
  const replaced = store.get().recurring
    .filter(r => replacedIds.includes(r.id))
    .reduce((n,r) => n + toMonthly(r.amount, r.freq), 0);

  const income   = monthlyIncome();
  const fixedNow = monthlyFixed() - replaced;
  const afterAll = income - fixedNow - housing;
  const ratio    = income > 0 ? housing / income * 100 : 0;

  // +3% is roughly the serviceability buffer lenders must test against.
  const stressRepay = monthlyRepayment(loan, (sc.rate ?? 6.0) + 3, sc.years ?? 30);
  const stressLeft  = income - fixedNow - (stressRepay + propertyCosts + utilities);

  return {
    loan, lvr, duty, lmi, govFees, buyCosts, upfront, deposit,
    repay, strataM, councilM, insureM, contentsM, maintM,
    elecM, gasM, waterM, netM, utilities, propertyCosts,
    housing, replaced, fixedNow, afterAll, ratio, stressRepay, stressLeft,
    verdict: ratio > 45 ? 'stretched' : ratio > 33 ? 'tight' : 'comfortable',
  };
}

/* ---------------- summary ---------------- */
export async function summary(){
  await store.load();
  migrate();
  const f = fc(), next = f.ahead.find(e => e.kind === 'bill');
  const nextLine = next ? `Next: ${next.name} ${money(-next.amount)}, ${fmtDay(next.date)}` : '';
  if (f.hasBalance) return {
    headline: money(f.now) + ' in the bank',
    detail: nextLine || 'No bills dated yet',
    badge: f.low && f.low.after < 0 ? 'Short' : null,
  };
  if (!store.get().incomes.length) return { headline:'Not set up', detail: nextLine || 'Add your income to get started' };
  const left = leftover();
  return {
    headline: money(left) + ' spare',
    detail: `${money(monthlyFixed())} fixed · ${money(monthlyGoals())} to goals`,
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
          tab==='plan' ? 'The plan' : tab==='bills' ? 'Bills' : tab==='fixed' ? 'Fixed costs' :
          tab==='goals' ? 'Goals' : 'The house'}</h1>
      </div>
      <button class="chip" data-act="settings">${icon('settings',18)}</button>
    </div>
  </header>

  <div class="seg sticky" style="margin:16px 0">
    ${[['plan','Plan'],['bills','Bills'],['fixed','Fixed'],['goals','Goals'],['house','House']].map(([v,l]) =>
      `<button class="${tab===v?'on':''}" data-act="tab" data-v="${v}">${l}</button>`).join('')}
  </div>

  ${tab==='plan' ? planHTML() : tab==='bills' ? billsHTML() : tab==='fixed' ? fixedHTML()
   : tab==='goals' ? goalsHTML() : houseHTML()}`;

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
      ${money(fixed)} fixed · ${money(goalsM)} to goals · ${money(Math.max(0,left))} spare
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

  ${transferPlanHTML()}

  <div class="sec">Where it goes</div>
  <div class="card in">
    ${rowLine('Income', money(inc))}
    ${rowLine('Fixed costs', '−' + money(fixed))}
    ${rowLine('Savings goals', '−' + money(goalsM))}
    ${rowLine('<b>Spare to spend</b>',
      `<b style="color:${left<0?'var(--bad)':'var(--good)'}">${money(left)}</b>`)}
    <div class="tiny muted" style="margin-top:12px;line-height:1.55">
      That spare figure is your actual weekly spending money — about
      <b>${money(Math.max(0,left) / 4.333)}</b> a week — without touching goals.
    </div>
  </div>`;
}

/* The point of the app: what to actually move on payday. */
function transferPlanHTML(){
  const s = store.get();
  const funded = s.goals.filter(g => (g.monthly || 0) > 0);
  if (!funded.length){
    return `<div class="sec">Transfer plan</div>
    <div class="card in">
      <div class="card-note">
        Set a monthly amount on a savings goal and this becomes a list of transfers to action
        on payday — how much, and into which account.
      </div>
      <button class="btn btn-soft btn-sm block" style="margin-top:12px" data-act="gotogoals">Set up a goal</button>
    </div>`;
  }
  // Group by destination bank so it maps to actual transfers you'd make.
  const byBank = {};
  funded.forEach(g => { (byBank[g.bank || 'Unassigned'] ||= []).push(g); });

  return `
  <div class="sec">Transfer plan · every month</div>
  <div class="card in">
    <div class="card-note" style="margin-bottom:12px">Move these on payday and the rest is yours to spend.</div>
    ${Object.entries(byBank).map(([bank, gs]) => {
      const total = gs.reduce((n,g) => n + g.monthly, 0);
      return `<div style="padding:11px 0;border-bottom:1px solid var(--line-soft)">
        <div class="spread">
          <b style="font-size:14.5px">→ ${esc(bank)}</b>
          <span class="mono" style="font-weight:800;color:var(--accent-1)">${money(total)}</span>
        </div>
        ${gs.map(g => `<div class="spread tiny muted" style="margin-top:4px">
          <span>${esc(g.name)}</span><span class="mono">${money(g.monthly)}</span></div>`).join('')}
      </div>`;
    }).join('')}
    <div class="spread" style="padding-top:12px">
      <b>Total to move</b>
      <b class="mono">${money(monthlyGoals())}</b>
    </div>
  </div>`;
}

const rowLine = (l, v) => `<div class="spread" style="padding:8px 0;border-bottom:1px solid var(--line-soft)">
  <span class="card-note">${l}</span><span class="mono" style="font-size:14.5px">${v}</span></div>`;

/* ---------------- bills: the balance played forward ---------------- */
function billsHTML(){
  const s = store.get(), f = fc(), t = today();
  const big = nextBig(f.ahead, t);
  const dated = s.recurring.filter(r => r.next);
  const reserve = weeklyReserve(dated);
  const undated = s.recurring.filter(r => !r.next && r.freq !== 'once');
  const out = f.past.filter(e => e.amount < 0).reduce((n, e) => n - e.amount, 0);
  const inn = f.past.filter(e => e.amount > 0).reduce((n, e) => n + e.amount, 0);

  const balCard = f.hasBalance ? `
  <div class="card in">
    <div class="card-note">Should be in the account now</div>
    <div class="disp" style="font-size:34px;margin-top:2px;${f.now < 0 ? 'color:var(--bad)' : ''}">${money(f.now, 2)}</div>
    <div class="tiny muted" style="margin-top:6px;line-height:1.5">
      ${money(s.balance.amount, 2)} on ${fmtDay(s.balance.at)}${out || inn ? `, then ${out ? `${money(out)} of bills out` : ''}${out && inn ? ' and ' : ''}${inn ? `${money(inn)} pay in` : ''}` : ', nothing due since'}.
    </div>
    <button class="btn btn-plain btn-sm block" style="margin-top:12px" data-act="setbal">Check it against the real balance</button>
  </div>` : `
  <div class="card in">
    <div class="card-title">What is in the account right now?</div>
    <p class="card-note" style="margin:8px 0 14px">Enter it once. Each bill below then comes off on its date, so you can see what the account should hold before and after the big ones.</p>
    <button class="btn btn-primary block" data-act="setbal">Enter the balance</button>
  </div>`;

  const bigCard = big ? `
  <div class="card in" style="margin-top:12px">
    <div class="spread"><div class="card-note">Next big day</div><span class="badge">${inDays(big.days)}</span></div>
    <div class="disp" style="font-size:24px;margin-top:4px">${money(big.total)} on ${fmtDay(big.date)}</div>
    <div class="tiny muted" style="margin-top:4px;line-height:1.5">${[...big.items].sort((a, b) => a.amount - b.amount).map(e => esc(e.name)).join(', ')}</div>
    <div style="margin-top:12px;padding-top:12px;border-top:1px solid var(--line-soft);line-height:1.5">
      ${f.hasBalance
        ? (big.after >= 0
            ? `The account covers it, with <b>${money(big.after)}</b> left after.`
            : `<b style="color:var(--bad)">Short by ${money(-big.after)}</b> on the day. Put aside <b>${money(Math.ceil(-big.after / Math.max(1, big.days / 7)))} a week</b> from now to cover it.`)
        : `To have it ready, put aside <b>${money(Math.ceil(big.perWeek))} a week</b> from now.`}
    </div>
  </div>` : '';

  // the timeline, by month
  let month = '';
  const rows = f.ahead.map(e => {
    const [y, m] = e.date.split('-');
    const head = `${y}-${m}` !== month ? (month = `${y}-${m}`, `<div class="sec">${new Date(+y, +m - 1, 1).toLocaleDateString('en-AU', { month:'long', year:'numeric' })}</div>`) : '';
    const bill = e.kind === 'bill';
    return `${head}<button class="rowcard" data-act="${bill ? 'editfixed' : 'editincome'}" data-id="${e.id}" style="width:100%;text-align:left">
      <div class="grow">
        <div class="spread" style="align-items:baseline"><b>${esc(e.name)}</b>
          <span class="mono" style="color:${bill ? 'var(--ink)' : 'var(--good)'}">${bill ? '−' : '+'}${money(Math.abs(e.amount), 2)}</span></div>
        <div class="spread" style="align-items:baseline"><span class="sub">${fmtDay(e.date)}</span>
          ${f.hasBalance ? `<span class="sub" style="${e.after < 0 ? 'color:var(--bad);font-weight:700' : ''}">leaves ${money(e.after)}</span>` : ''}</div>
      </div>
    </button>`;
  }).join('');

  return `
  ${balCard}
  ${bigCard}
  ${reserve ? `<div class="tiny muted in" style="margin:12px 2px 0;line-height:1.5">Your yearly and quarterly bills come to <b>${money(Math.ceil(reserve))} a week</b> to keep aside for good, ${money(Math.round(reserve * 52))} a year.</div>` : ''}
  <div class="spread" style="margin-top:18px"><div class="sec" style="margin:0">Next 12 months</div>
    <button class="btn btn-soft btn-sm" data-act="addbill">+ Add a bill</button></div>
  ${f.ahead.length ? `<div class="stack" style="gap:8px">${rows}</div>`
    : empty(icon('note', 34), 'No dated bills yet.<br>Add one with its next due date.')}
  ${undated.length ? `<div class="tiny muted" style="margin-top:14px;line-height:1.5">${undated.length} fixed cost${undated.length === 1 ? ' has' : 's have'} no due date, so ${undated.length === 1 ? 'it is' : 'they are'} not in this forecast: ${undated.slice(0, 4).map(r => esc(r.name)).join(', ')}${undated.length > 4 ? '…' : ''}. Add a date in Fixed.</div>` : ''}
  ${!s.incomes.some(i => i.next) ? `<div class="tiny muted" style="margin-top:10px;line-height:1.5">Pay days are not in here yet, so the balance only goes down. Give your income a next pay day to count it in.</div>
    <button class="btn btn-plain btn-sm block" style="margin-top:8px" data-act="${s.incomes.length ? 'editincome' : 'addincome'}" ${s.incomes[0] ? `data-id="${s.incomes[0].id}"` : ''}>${s.incomes.length ? 'Add a pay day' : 'Add your income'}</button>` : ''}`;
}

/** Enter the real balance. Shows how far it is from what the app expected. */
function openBalance(){
  const f = fc();
  const expected = f.hasBalance ? f.now : null;
  openSheet(`
    <h2>What is in the account?</h2>
    <p class="sub">The figure in your banking app right now. Bills due today count as already out.</p>
    <label class="label">Balance today</label>
    <input class="input" type="number" inputmode="decimal" step="0.01" id="b-amt" value="" placeholder="${expected != null ? round(expected, 2) : '0'}">
    ${expected != null ? `<div class="tiny muted" style="margin-top:8px">Ledger expects ${money(expected, 2)}.</div>` : ''}
    <button class="btn btn-primary block" style="margin-top:18px" data-act="save">Save</button>
    <button class="btn btn-ghost block" data-act="close">Cancel</button>`);
  setTimeout(() => document.getElementById('b-amt')?.focus(), 250);
  bindActions(document.querySelector('.sheet'), {
    save: () => {
      const raw = sheetVal('b-amt').trim();
      if (raw === '' || isNaN(+raw)){ toast('Type the balance in'); return; }
      const amount = round(+raw, 2);
      store.update(st => {
        st.balance = { amount, at: today() };
        st.balanceLog = [{ at: today(), amount, expected }, ...(st.balanceLog || [])].slice(0, 30);
      });
      closeSheet();
      const diff = expected == null ? 0 : amount - expected;
      toast(expected == null || Math.abs(diff) < 1 ? 'Balance saved'
        : `${money(Math.abs(diff), 2)} ${diff > 0 ? 'more' : 'less'} than expected. Something ${diff > 0 ? 'came in' : 'went out'} that Ledger does not know about.`, 4200);
      render();
    },
    close: closeSheet,
  });
}

/* ---------------- fixed costs ---------------- */
function fixedHTML(){
  const s = store.get();
  const rs = s.recurring;
  const total = monthlyFixed();
  const hasWeekly = rs.some(r => r.freq === 'week' || r.freq === 'fortnight');

  // Group by category — that's the lens that shows where money leaks.
  const byCat = {};
  rs.forEach(r => { (byCat[r.category || 'Other'] ||= []).push(r); });
  const cats = Object.entries(byCat)
    .sort((a,b) => b[1].reduce((n,r)=>n+toMonthly(r.amount,r.freq),0)
                 - a[1].reduce((n,r)=>n+toMonthly(r.amount,r.freq),0));

  return `
  <div class="card in">
    <div class="spread">
      <div><div class="card-note">Total fixed, per month</div>
        <div class="disp" style="font-size:30px;margin-top:2px">${money(total)}</div></div>
      <button class="btn btn-soft btn-sm" data-act="addfixed">+ Add</button>
    </div>
    ${hasWeekly ? `<div class="tiny muted" style="margin-top:12px;padding-top:12px;border-top:1px solid var(--line-soft);line-height:1.55">
      Weekly costs convert at <b>× 52 ÷ 12</b>, not × 4 — a year is 52 weeks, so four months carry a
      fifth payment. ${money(400)}/week is ${money(toMonthly(400,'week'))}/month.
    </div>` : ''}
  </div>

  ${!rs.length ? empty(icon('note',34),'Nothing fixed yet.<br>Add rent, subscriptions, insurance — anything that leaves without you deciding.') :
    cats.map(([cat, items]) => {
      const sub = items.reduce((n,r) => n + toMonthly(r.amount, r.freq), 0);
      return `<div class="sec">${esc(cat)} · ${money(sub)}/mo</div>
      <div class="stack" style="gap:8px">${items.map(r => {
        const note = conversionNote(r.amount, r.freq);
        return `<button class="rowcard" data-act="editfixed" data-id="${r.id}" style="width:100%;text-align:left">
          <div class="grow">
            <div class="spread" style="align-items:baseline">
              <b>${esc(r.name)}</b>
              ${r.bank ? `<span class="badge neutral">${esc(r.bank)}</span>` : ''}
            </div>
            <span class="sub">${r.freq === 'once' ? `${money(r.amount)} one-off` : `${money(r.amount)} / ${esc(FREQ_LABEL[r.freq]||r.freq)} → <b>${money(toMonthly(r.amount,r.freq))}</b> a month`}${
              r.next && nextDue(r, today()) ? ` · next ${fmtDay(nextDue(r, today()))}` : ''}</span>
            ${note ? `<span class="sub" style="font-size:11.5px;opacity:.75">${note}</span>` : ''}
          </div>
          <span class="caret">›</span>
        </button>`;
      }).join('')}</div>`;
    }).join('')}

  ${rs.length ? `<div class="sec">By account</div>
  <div class="card in">
    ${Object.entries(rs.reduce((acc,r) => {
        acc[r.bank || 'Unassigned'] = (acc[r.bank || 'Unassigned'] || 0) + toMonthly(r.amount, r.freq);
        return acc;
      }, {})).sort((a,b) => b[1]-a[1]).map(([bank, amt]) =>
        rowLine(esc(bank), money(amt))).join('')}
    <div class="tiny muted" style="margin-top:10px">
      Useful for checking each account holds enough to cover what's drawn from it.
    </div>
  </div>` : ''}`;
}

/* ---------------- goals ---------------- */
function goalsHTML(){
  const gs = store.get().goals;
  if (!gs.length){
    return `<div class="card in">
      <div class="card-title">Savings goals</div>
      <p class="card-note" style="margin:8px 0 14px">
        A house deposit, a buffer, a trip. Set a target and a monthly amount, and the Plan tab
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

/* ---------------- house ---------------- */
function houseHTML(){
  const scs = store.get().scenarios;
  return `
  <div class="card in" style="background:var(--accent-tint);border-color:transparent">
    <div class="card-title">Property scenarios</div>
    <p class="card-note" style="margin-top:6px">
      Every cost of buying, not just the repayment: stamp duty, LMI, legals, inspections, strata,
      rates, insurance — plus what happens if rates rise 3%.
    </p>
    <button class="btn btn-primary block" style="margin-top:14px" data-act="addsc">+ New scenario</button>
  </div>

  ${!scs.length ? empty(icon('money',34),'No scenarios yet.<br>Add a place you\'re considering and see what it does to your month.') :
    `<div class="stack" style="margin-top:14px;gap:10px">${scs.map(sc => {
      const m = modelScenario(sc);
      const tone = m.verdict === 'comfortable' ? 'good' : m.verdict === 'tight' ? 'warn' : 'bad';
      return `<button class="card in" data-act="opensc" data-id="${sc.id}" style="width:100%;text-align:left">
        <div class="spread">
          <div class="grow">
            <b style="font-size:15.5px">${esc(sc.name)}</b>
            <div class="tiny muted" style="margin-top:2px">${money(sc.price)} · ${money(m.deposit)} down · ${round(m.lvr,0)}% LVR</div>
          </div>
          <span class="badge ${tone}">${m.verdict}</span>
        </div>
        <div class="hr" style="margin:12px 0"></div>
        <div class="grid3" style="gap:8px">
          <div><div class="tiny muted">Cash needed</div><b class="mono" style="font-size:14px">${money(m.upfront)}</b></div>
          <div><div class="tiny muted">All housing</div><b class="mono" style="font-size:14px">${money(m.housing)}</b></div>
          <div><div class="tiny muted">Left over</div>
            <b class="mono" style="font-size:14px;color:${m.afterAll<0?'var(--bad)':'var(--good)'}">${money(m.afterAll)}</b></div>
        </div>
      </button>`;
    }).join('')}</div>`}`;
}

function openScenario(id){
  const sc = store.get().scenarios.find(x => x.id === id);
  if (!sc) return;
  const m = modelScenario(sc);
  const tone = m.verdict === 'comfortable' ? 'good' : m.verdict === 'tight' ? 'warn' : 'bad';

  openSheet(`
    <h2>${esc(sc.name)}</h2>
    <p class="sub">${money(sc.price)} at ${sc.rate}% over ${sc.years} years${sc.suburb ? ' · ' + esc(sc.suburb) : ''}</p>

    <div class="card tight sunk" style="margin-bottom:14px">
      <div class="spread"><span class="card-note">Verdict</span><span class="badge ${tone}">${m.verdict}</span></div>
      <div class="tiny muted" style="margin-top:8px;line-height:1.6">
        Housing eats <b>${round(m.ratio,0)}%</b> of your income.
        Under 33% is comfortable, over 45% means most decisions get made for you.
      </div>
    </div>

    <label class="label">Cash needed upfront</label>
    ${rowLine('Deposit', money(sc.deposit || 0))}
    ${sc.gift ? rowLine('Family contribution', money(sc.gift)) : ''}
    ${rowLine('Stamp duty' + (sc.firstHome ? ' (exempt)' : '') + (sc.dutyOverride != null ? ' ·&nbsp;looked&nbsp;up' : ''), money(m.duty))}
    ${m.lmi ? rowLine('LMI (LVR over 80%)', money(m.lmi)) : ''}
    ${m.govFees ? rowLine('Transfer & mortgage registration', money(m.govFees)) : ''}
    ${m.buyCosts ? rowLine('Legals, inspection, loan fee, moving', money(m.buyCosts)) : ''}
    ${rowLine('<b>Total cash needed</b>', '<b>' + money(m.upfront) + '</b>')}

    <label class="label" style="margin-top:18px">The property, every month</label>
    ${rowLine('Mortgage', money(m.repay))}
    ${m.strataM ? rowLine('Strata', money(m.strataM)) : ''}
    ${m.councilM ? rowLine('Council rates', money(m.councilM)) : ''}
    ${m.insureM ? rowLine('Home / building insurance', money(m.insureM)) : ''}
    ${m.contentsM ? rowLine('Contents insurance', money(m.contentsM)) : ''}
    ${m.maintM ? rowLine('Maintenance allowance', money(m.maintM)) : ''}

    ${m.utilities ? `<label class="label" style="margin-top:18px">Running it</label>
      ${m.elecM ? rowLine('Electricity', money(m.elecM)) : ''}
      ${m.gasM ? rowLine('Gas', money(m.gasM)) : ''}
      ${m.waterM ? rowLine('Water', money(m.waterM)) : ''}
      ${m.netM ? rowLine('Internet', money(m.netM)) : ''}
      ${rowLine('<b>Utilities</b>', '<b>' + money(m.utilities) + '</b>')}` : ''}

    <label class="label" style="margin-top:18px">The bottom line</label>
    ${rowLine('<b>Total housing</b>', '<b>' + money(m.housing) + '</b>')}
    ${rowLine('Your other fixed costs', money(m.fixedNow))}
    ${m.replaced ? rowLine(`Costs that stop when you buy`, '−' + money(m.replaced)) : ''}
    ${rowLine('<b>Left to live on</b>',
      `<b style="color:${m.afterAll<0?'var(--bad)':'var(--good)'}">${money(m.afterAll)}</b>`)}

    ${!m.replaced ? `<div class="tiny muted" style="margin-top:10px;line-height:1.55">
      Nothing marked as replaced. If you're paying rent or utilities now, tick them under
      <b>Edit → What stops when you buy</b> — otherwise this charges you for both and every
      scenario looks worse than it is.
    </div>` : ''}

    <div class="card tight sunk" style="background:${m.stressLeft<0?'var(--bad-tint)':'var(--surface-2)'};margin-top:16px">
      <div class="card-title" style="font-size:14.5px">If rates rise 3%</div>
      <div class="tiny" style="margin-top:6px;line-height:1.6;color:${m.stressLeft<0?'var(--bad)':'var(--muted)'}">
        Repayment goes to <b>${money(m.stressRepay)}</b>, leaving <b>${money(m.stressLeft)}</b> a month.
        ${m.stressLeft < 0
          ? 'That does not work — you would be going backwards. This is the test lenders apply, and it is the one that matters.'
          : 'You would still be above water, which is the point of the test.'}
      </div>
    </div>

    <button class="btn btn-plain block" style="margin-top:16px" data-act="lookup">${icon('spark',17)} Look up stamp duty & fees</button>
    <button class="btn btn-plain block" style="margin-top:8px" data-act="talk">${icon('spark',17)} Talk through this scenario</button>
    <div id="sc-ai"></div>
    <button class="btn btn-plain block" style="margin-top:8px" data-act="edit">Edit</button>
    <button class="btn btn-ghost block" data-act="rm" style="color:var(--bad)">Delete scenario</button>
    <button class="btn btn-ghost block" data-act="close">Close</button>
  `);

  bindActions(document.querySelector('.sheet'), {
    close: closeSheet,
    edit: () => { closeSheet(); setTimeout(() => editScenario(sc), 200); },
    rm: () => {
      store.update(s => { s.scenarios = s.scenarios.filter(x => x.id !== id); });
      closeSheet(); toast('Deleted'); render();
    },
    lookup: (d, btn) => lookupDuty(sc, btn),
    talk: (d, btn) => talkScenario(sc, m, btn),
  });
}

/* ---------------- AI: stamp duty lookup ----------------
   Duty tables are indexed annually and concessions change with policy,
   so this is one of the few numbers genuinely worth looking up rather
   than hardcoding. The result is stored as an override. */
async function lookupDuty(sc, btn){
  btn.disabled = true;
  btn.innerHTML = `<span class="spin dark"></span> Looking up…`;
  try{
    const res = await ask({
      prompt: `You are an Australian conveyancing cost calculator. Work out the government costs for this purchase using the CURRENT published rates for the state.

State: ${sc.state || 'NSW'}
Purchase price: $${sc.price}
Property type: ${sc.propertyType || 'apartment'}
First home buyer: ${sc.firstHome ? 'yes' : 'no'}
Will live in it (owner-occupier): ${sc.ownerOccupier === false ? 'no, investment' : 'yes'}
${sc.suburb ? `Suburb: ${sc.suburb}` : ''}

Give the transfer (stamp) duty after any first-home concession or exemption that applies at this price, plus the separate title transfer fee and mortgage registration fee. Amounts in whole dollars.

Respond with ONLY this JSON:
{"duty":0,"transferFee":0,"mortgageReg":0,"concession":"what concession applied, or 'none'","notes":"one or two sentences on anything price-sensitive or about to change"}`,
      offline: () => ({
        duty: sc.firstHome ? 0 : Math.round(stampDutyNSW(sc.price)),
        transferFee: 178, mortgageReg: 178,
        concession: sc.firstHome ? 'First home buyer exemption assumed' : 'none',
        notes: 'Calculated from the built-in NSW general rate table. Thresholds are indexed annually — check Revenue NSW before relying on it for an offer.',
      }),
    });
    const a = res.data;
    store.update(s => {
      const x = s.scenarios.find(y => y.id === sc.id);
      if (x){
        x.dutyOverride = a.duty;
        x.transferFee = a.transferFee ?? x.transferFee;
        x.mortgageReg = a.mortgageReg ?? x.mortgageReg;
        x.dutyNote = a.notes || '';
        x.dutySource = res.tier === 3 ? 'Built-in NSW table' : 'Looked up';
      }
    });
    toast(`Stamp duty: ${money(a.duty)}`);
    closeSheet();
    setTimeout(() => openScenario(sc.id), 220);
  }catch(e){
    toast(e.message || 'Could not look that up');
    btn.disabled = false;
    btn.innerHTML = icon('spark',17) + ' Look up stamp duty & fees';
  }
}

async function talkScenario(sc, m, btn){
  btn.disabled = true;
  btn.innerHTML = `<span class="spin dark"></span> Thinking…`;
  try{
    const res = await ask({
      prompt: `You are a straight-talking Australian mortgage adviser. Assess this purchase.

Property: ${sc.name}${sc.suburb ? ', ' + sc.suburb : ''}, ${money(sc.price)}, ${sc.propertyType || 'apartment'}
Deposit: ${money(m.deposit)}${sc.gift ? ` (includes ${money(sc.gift)} family contribution)` : ''} — LVR ${round(m.lvr,1)}%
Loan: ${money(m.loan)} at ${sc.rate}% over ${sc.years} years
Monthly repayment: ${money(m.repay)}
Strata ${money(m.strataM)}/mo, council ${money(m.councilM)}/mo, water ${money(m.waterM)}/mo, insurance ${money(m.insureM)}/mo, maintenance ${money(m.maintM)}/mo
Total housing: ${money(m.housing)}/mo = ${round(m.ratio,1)}% of gross income
Monthly income: ${money(monthlyIncome())}
Other fixed commitments: ${money(monthlyFixed())}/mo
Left over: ${money(m.afterAll)}/mo
At +3% rates: repayment ${money(m.stressRepay)}, leaving ${money(m.stressLeft)}/mo
Cash needed at settlement: ${money(m.upfront)}
${m.lmi ? `LMI payable: ${money(m.lmi)}` : 'No LMI (LVR at or under 80%)'}

Be honest and specific, use the actual numbers, don't hedge everything.
Respond with ONLY this JSON:
{"verdict":"one blunt sentence","points":["3-5 specific observations about THIS deal"],"watch":["2-3 things that would change the answer"]}`,
      offline: () => ({
        verdict: m.verdict === 'comfortable' ? 'The numbers work on paper, with room to move.'
               : m.verdict === 'tight' ? 'It fits, but there is not much slack in it.'
               : 'This is a stretch — housing is taking too big a share.',
        points: [
          `Housing takes ${round(m.ratio,0)}% of income. Under 33% is comfortable, over 45% is stressed.`,
          `You need ${money(m.upfront)} in cash before you get the keys, not just the deposit.`,
          m.lmi ? `LVR above 80% adds ${money(m.lmi)} of LMI — money you never see again.`
                : 'LVR at or under 80%, so no LMI. That is the right side of the line.',
          `At +3% rates you'd be left with ${money(m.stressLeft)} a month.`,
        ],
        watch: ['Strata can rise sharply after a special levy.','Check the sinking fund before committing.','Rate movements over the first five years.'],
      }),
    });
    const a = res.data;
    document.getElementById('sc-ai').innerHTML = `
      <div class="card tight sunk" style="margin-top:12px">
        <b style="font-size:15px">${esc(a.verdict)}</b>
        <ul style="margin:10px 0 0;padding-left:18px;font-size:13.5px;line-height:1.7;color:var(--ink-2)">
          ${(a.points||[]).map(p => `<li>${esc(p)}</li>`).join('')}
        </ul>
        ${(a.watch||[]).length ? `<div class="hr"></div><div class="label">Watch</div>
          <ul style="margin:0;padding-left:18px;font-size:13px;line-height:1.7;color:var(--muted)">
            ${a.watch.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
      </div>`;
  }catch(e){ toast(e.message || 'Could not reach AI'); }
  finally{ btn.disabled = false; btn.innerHTML = icon('spark',17) + ' Talk through this scenario'; }
}

/* ---------------- scenario editor ---------------- */
function editScenario(sc){
  const isNew = !sc;
  const d = sc || {
    name:'', suburb:'', state:'NSW', propertyType:'apartment',
    price:900000, deposit:180000, gift:0, rate:6.0, years:30,
    firstHome:false, ownerOccupier:true,
    strata:1200, strataFreq:'quarter', council:1600, councilFreq:'year',
    insurance:0, contents:400, maintenance:1500,
    utilFreq:'quarter', electricity:350, gas:200, water:250, internet:80,
    replaces:[],
    legal:2000, inspection:600, loanFee:600, moving:1000,
    transferFee:178, mortgageReg:178,
  };
  const numField = (id, label, val, step) =>
    `<div><label class="label">${label}</label>
     <input class="input" type="number" inputmode="${step?'decimal':'numeric'}" ${step?`step="${step}"`:''} id="${id}" value="${val ?? 0}"></div>`;

  openSheet(`
    <h2>${isNew ? 'New scenario' : 'Edit scenario'}</h2>
    <p class="sub">Rough numbers are fine — refine as you learn more.</p>

    <label class="label">Name</label>
    <input class="input" id="sc-name" value="${esc(d.name)}" placeholder="e.g. 2BR Marrickville">
    <div class="grid2" style="margin-top:12px">
      <div><label class="label">Suburb</label><input class="input" id="sc-suburb" value="${esc(d.suburb||'')}" placeholder="Optional"></div>
      <div><label class="label">State</label>
        <select class="select" id="sc-state">
          ${['NSW','VIC','QLD','WA','SA','TAS','ACT','NT'].map(x =>
            `<option ${d.state===x?'selected':''}>${x}</option>`).join('')}
        </select></div>
    </div>

    <label class="label" style="margin-top:16px">Property type</label>
    <div class="chips" id="sc-type">
      ${['apartment','townhouse','house'].map(t =>
        `<button class="chip ${d.propertyType===t?'on':''}" data-act="ptype" data-v="${t}">${t}</button>`).join('')}
    </div>

    <div class="sec" style="margin-top:20px">The purchase</div>
    <div class="grid2">
      ${numField('sc-price','Price', d.price)}
      ${numField('sc-dep','Your deposit', d.deposit)}
      ${numField('sc-gift','Family contribution', d.gift)}
      ${numField('sc-rate','Rate %', d.rate, '0.05')}
      ${numField('sc-years','Term (years)', d.years)}
    </div>

    <label class="row" style="margin-top:14px;gap:10px;align-items:center">
      <input type="checkbox" id="sc-fh" ${d.firstHome?'checked':''} style="width:20px;height:20px">
      <span style="font-size:14.5px">First home buyer</span>
    </label>
    <label class="row" style="margin-top:10px;gap:10px;align-items:center">
      <input type="checkbox" id="sc-oo" ${d.ownerOccupier!==false?'checked':''} style="width:20px;height:20px">
      <span style="font-size:14.5px">I'll be living in it</span>
    </label>

    <div class="sec" style="margin-top:20px">Upfront costs</div>
    <div class="grid2">
      ${numField('sc-legal','Conveyancing', d.legal)}
      ${numField('sc-insp','Building & pest', d.inspection)}
      ${numField('sc-loanfee','Loan app fee', d.loanFee)}
      ${numField('sc-moving','Moving', d.moving)}
      ${numField('sc-transfer','Title transfer fee', d.transferFee)}
      ${numField('sc-mortreg','Mortgage registration', d.mortgageReg)}
    </div>
    <div class="tiny muted" style="margin-top:8px">
      Stamp duty is calculated automatically, or tap "Look up stamp duty" on the scenario for
      current rates and concessions.
    </div>

    <div class="sec" style="margin-top:20px">The property</div>
    <label class="label">Strata</label>
    <div class="grid2">
      <input class="input" type="number" inputmode="numeric" id="sc-strata" value="${d.strata ?? 0}">
      <select class="select" id="sc-sfreq">
        ${[['quarter','per quarter'],['month','per month'],['year','per year']].map(([v,l]) =>
          `<option value="${v}" ${d.strataFreq===v?'selected':''}>${l}</option>`).join('')}
      </select>
    </div>
    <div class="grid2" style="margin-top:12px">
      ${numField('sc-council','Council rates / yr', d.council)}
      ${numField('sc-ins','Building insurance / yr', d.insurance)}
      ${numField('sc-contents','Contents insurance / yr', d.contents)}
      ${numField('sc-maint','Maintenance / yr', d.maintenance)}
    </div>
    <div class="tiny muted" style="margin-top:8px;line-height:1.55">
      In a strata apartment the building is usually insured by the body corporate, so leave building
      insurance at 0 and keep contents. Maintenance of about 1% of the property value a year is the
      usual rule of thumb.
    </div>

    <div class="sec" style="margin-top:20px">Running it</div>
    <label class="label">Electricity, gas and water are billed</label>
    <select class="select" id="sc-ufreq">
      ${[['quarter','per quarter'],['month','per month'],['year','per year']].map(([v,l]) =>
        `<option value="${v}" ${(d.utilFreq||'quarter')===v?'selected':''}>${l}</option>`).join('')}
    </select>
    <div class="grid2" style="margin-top:12px">
      ${numField('sc-elec','Electricity', d.electricity)}
      ${numField('sc-gas','Gas', d.gas)}
      ${numField('sc-water','Water', d.water)}
      ${numField('sc-net','Internet / month', d.internet)}
    </div>
    <div class="tiny muted" style="margin-top:8px">
      Internet is billed monthly; the other three follow the setting above.
    </div>

    <div class="sec" style="margin-top:20px">What stops when you buy</div>
    <div class="tiny muted" style="margin:-4px 0 10px;line-height:1.55">
      Tick anything you pay now that this property replaces — rent especially, and any utilities
      you've entered above. Without this you're charged twice and every scenario looks unaffordable.
    </div>
    ${store.get().recurring.length ? `<div class="chips">
      ${store.get().recurring.map(r => `<button class="chip ${(d.replaces||[]).includes(r.id)?'on':''}"
        data-act="repl" data-v="${r.id}">${esc(r.name)} · ${money(toMonthly(r.amount,r.freq))}</button>`).join('')}
    </div>` : `<div class="tiny muted">No fixed costs added yet — add them on the Fixed tab first.</div>`}

    <button class="btn btn-primary block" style="margin-top:20px" data-act="save">${isNew?'Create':'Save'}</button>
    <button class="btn btn-ghost block" data-act="close">Cancel</button>
  `);

  let ptype = d.propertyType;
  const replaces = new Set(d.replaces || []);
  bindActions(document.querySelector('.sheet'), {
    ptype: (dd, el) => {
      ptype = dd.v;
      el.parentElement.querySelectorAll('.chip').forEach(c => c.classList.toggle('on', c === el));
    },
    repl: (dd, el) => {
      replaces.has(dd.v) ? replaces.delete(dd.v) : replaces.add(dd.v);
      el.classList.toggle('on', replaces.has(dd.v));
    },
    save: () => {
      const name = sheetVal('sc-name').trim();
      if (!name){ toast('Give it a name'); return; }
      const obj = {
        id: sc?.id || uid(), name,
        suburb: sheetVal('sc-suburb').trim(),
        state: sheetVal('sc-state'), propertyType: ptype,
        price: sheetNum('sc-price'), deposit: sheetNum('sc-dep'), gift: sheetNum('sc-gift'),
        rate: sheetNum('sc-rate', 6), years: sheetNum('sc-years', 30),
        firstHome: document.getElementById('sc-fh').checked,
        ownerOccupier: document.getElementById('sc-oo').checked,
        legal: sheetNum('sc-legal'), inspection: sheetNum('sc-insp'),
        loanFee: sheetNum('sc-loanfee'), moving: sheetNum('sc-moving'),
        transferFee: sheetNum('sc-transfer'), mortgageReg: sheetNum('sc-mortreg'),
        strata: sheetNum('sc-strata'), strataFreq: sheetVal('sc-sfreq'),
        council: sheetNum('sc-council'), councilFreq: 'year',
        insurance: sheetNum('sc-ins'), contents: sheetNum('sc-contents'),
        maintenance: sheetNum('sc-maint'),
        utilFreq: sheetVal('sc-ufreq'),
        electricity: sheetNum('sc-elec'), gas: sheetNum('sc-gas'),
        water: sheetNum('sc-water'), internet: sheetNum('sc-net'),
        replaces: [...replaces],
        // A price or status change invalidates any looked-up duty.
        dutyOverride: (sc && sc.price === sheetNum('sc-price')
                        && sc.firstHome === document.getElementById('sc-fh').checked)
                      ? sc.dutyOverride : null,
        dutyNote: sc?.dutyNote, dutySource: sc?.dutySource,
      };
      store.update(s => {
        const i = s.scenarios.findIndex(x => x.id === obj.id);
        if (i >= 0) s.scenarios[i] = obj; else s.scenarios.push(obj);
      });
      closeSheet(); toast(isNew ? 'Scenario added' : 'Saved'); render();
    },
    close: closeSheet,
  });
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
    <label class="label" style="margin-top:12px">Next pay day <span class="muted" style="font-weight:400">(optional, puts pay days in the bills forecast)</span></label>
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

function editFixed(r, preset){
  const isNew = !r;
  const s0 = store.get();
  const d = r || { name:'', amount:0, freq:'month', kind:'need', category:s0.categories[0], bank:s0.banks[0], ...(preset || {}) };
  openSheet(`
    <h2>${isNew ? (d.next !== undefined ? 'Add a bill' : 'Add fixed cost') : 'Edit fixed cost'}</h2>
    <p class="sub">Anything that leaves your account without you deciding each time.</p>
    <label class="label">What is it</label>
    <input class="input" id="f-name" value="${esc(d.name)}" placeholder="Rent, gym, Spotify…">
    <div class="grid2" style="margin-top:12px">
      <div><label class="label">Amount</label>
        <input class="input" type="number" inputmode="decimal" id="f-amt" value="${d.amount||''}"></div>
      <div><label class="label">How often</label>
        <select class="select" id="f-freq">${freqOptions(d.freq, true, true)}</select></div>
    </div>
    <label class="label" style="margin-top:12px">Next due <span class="muted" style="font-weight:400">(puts it in the bills forecast)</span></label>
    <input class="input" type="date" id="f-next" value="${esc(d.next || '')}">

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
      const obj = { id: r?.id || uid(), name, amount:amt, freq, kind, category:cat, bank, next };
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
    <input class="input" id="g-name" value="${esc(d.name)}" placeholder="House deposit, emergency buffer…">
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
    addbill: () => editFixed(null, { freq:'year', next:'' }),
    setbal: openBalance,
    gobills: () => { tab = 'bills'; render(); },
    editfixed: d => editFixed(store.get().recurring.find(x => x.id === d.id)),
    addgoal: () => editGoal(null),
    editgoal: d => editGoal(store.get().goals.find(x => x.id === d.id)),
    gotogoals: () => { tab = 'goals'; render(); },
    addsc: () => editScenario(null),
    opensc: d => openScenario(d.id),
  });
}
