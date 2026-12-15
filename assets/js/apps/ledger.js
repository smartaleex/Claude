/* ============================================================
   Ledger — money: what comes in, what goes out, what is in Up.

   Deliberately NOT a transaction logger. The question worth answering
   each month is "what should move where", not "what did I spend on
   coffee". So it models income, fixed costs and savings goals, then
   produces a transfer plan you can action in your banking app.

   The Up balance: type in what is in the Up account and Ledger projects
   it forward (core/bills.js) from the income and fixed costs paid in or
   out of Up (or with no bank set). Ones with a due date land on their
   day, like the yearly car bills; the rest are spread evenly.

   All arithmetic is local and deterministic. No AI here.
   ============================================================ */

import { Slice, uid, today } from '../core/store.js';
import { benchmark, nextDue } from '../core/bills.js';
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
  scenarios: [],     // the old house tab; kept so nothing is lost, no longer shown
  banks: DEFAULT_BANKS,
  categories: DEFAULT_CATEGORIES,
  income: { amount: 0, freq: 'month' },   // legacy single income, migrated
  spends: [],
  cats: [],
  balance: null,     // { amount, at (day key) }: what was in Up that day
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
}

const monthlyIncome = () => store.get().incomes.reduce((n,i) => n + toMonthly(i.amount, i.freq), 0);
const monthlyFixed  = () => store.get().recurring.reduce((n,r) => n + toMonthly(r.amount, r.freq), 0);
const monthlyGoals  = () => store.get().goals.reduce((n,g) => n + (g.monthly || 0), 0);
const leftover      = () => monthlyIncome() - monthlyFixed() - monthlyGoals();

/* ---------------- the Up balance ---------------- */
const ACCOUNT = 'Up';
const inUp = x => !x.bank || x.bank === ACCOUNT;
const bench = () => {
  const s = store.get();
  return benchmark({ balance: s.balance, bills: s.recurring.filter(inUp), today: today() });
};
const fmtDay = k => {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-AU', { day:'numeric', month:'short', ...(y !== new Date().getFullYear() ? { year:'numeric' } : {}) });
};
const names = list => list.length > 2 ? `${esc(list[0])} and ${list.length - 1} more` : list.map(esc).join(' and ');

/* "I have $x in Up": checked against the bills that come out of Up. */
function balanceHTML(){
  const s = store.get(), bm = bench();
  const input = `<div class="row" style="gap:8px;margin-top:12px">
      <input class="input grow" id="up-bal" type="number" inputmode="decimal" step="0.01" placeholder="${bm ? 'New balance' : 'e.g. 4250'}" style="min-width:0">
      <button class="btn btn-primary" data-act="upsave">${bm ? 'Update' : 'Save'}</button>
    </div>`;
  if (!bm) return `
  <div class="card in">
    <div class="card-title">How much is in Up?</div>
    <p class="card-note" style="margin:6px 0 0">Type in the balance from the Up app. Ledger checks it against the bills that come out of Up.</p>
    ${input}
  </div>`;
  const label = d => d <= 31 ? 'Next 30 days' : d <= 92 ? 'Next 3 months' : 'Next 12 months';
  const verdict = bm.short
    ? `<div style="margin-top:12px;color:var(--bad);font-weight:700;line-height:1.45">Short by ${money(-bm.short.left)} on ${fmtDay(bm.short.date)}${bm.short.id ? `, when ${esc(bm.short.name)} comes out` : ', as your regular bills add up'}.</div>`
    : `<div style="margin-top:12px;font-weight:600;line-height:1.45">Covers every Up bill for the next 12 months, with ${money(bm.rows[bm.rows.length - 1].left)} to spare.</div>`;
  const dated = bm.ahead.slice(0, 8);
  return `
  <div class="card in">
    <div class="spread"><div class="card-note">In Up</div><span class="tiny muted">as of ${fmtDay(s.balance.at)}</span></div>
    <div class="disp" style="font-size:32px;margin-top:2px">${money(bm.start, 2)}</div>
    ${bm.since ? `<div class="tiny muted" style="margin-top:4px;line-height:1.5">You entered ${money(s.balance.amount, 2)}, less ${names(bm.sincePaid.map(e => e.name))} (${money(bm.since)}) since.</div>` : ''}
    ${input}
    ${verdict}
    <div style="margin-top:8px">
      ${bm.rows.map(r => rowLine(`${label(r.days)} · ${money(r.due)} of bills`,
        `<span style="${r.left < 0 ? 'color:var(--bad);font-weight:700' : ''}">${money(r.left)} left</span>`)).join('')}
    </div>
    ${dated.length ? `<div class="sec" style="margin-top:16px">Dated Up bills</div>
    ${dated.map(e => rowLine(`${fmtDay(e.date)} · ${esc(e.name)} ${money(-e.amount)}`,
      e.left < 0 ? `<b style="color:var(--bad)">short ${money(-e.left)}</b>` : `<span style="color:var(--good)">✓ ${money(e.left)}</span>`)).join('')}` : ''}
    <div class="tiny muted" style="margin-top:10px;line-height:1.5">Counts fixed costs paid from ${ACCOUNT} or with no bank set. Ones with a due date land on that day; the rest are spread evenly. Pay is not counted.</div>
  </div>`;
}

function saveBalance(){
  const raw = (document.getElementById('up-bal')?.value || '').replace(/[$,\s]/g, '');
  if (raw === '' || isNaN(+raw)){ toast('Type the balance in'); return; }
  const before = bench();
  const amount = round(+raw, 2);
  store.update(st => {
    st.balance = { amount, at: today() };
    st.balanceLog = [{ at: today(), amount, expected: before ? round(before.start, 2) : null }, ...(st.balanceLog || [])].slice(0, 30);
  });
  // Only dated bills are taken off between updates, so a gap is worth knowing about.
  const diff = before && before.since ? amount - before.start : 0;
  toast(Math.abs(diff) < 1 ? 'Saved'
    : `Saved. ${money(Math.abs(diff), 2)} ${diff > 0 ? 'more' : 'less'} than expected after the dated bills.`, 3600);
  render();
}

/* ---------------- summary ---------------- */
export async function summary(){
  await store.load();
  migrate();
  const bm = bench();
  if (bm) return {
    headline: money(bm.start) + ' in Up',
    detail: bm.short ? `Short ${money(-bm.short.left)} on ${fmtDay(bm.short.date)}` : 'Covers the Up bills for 12 months',
    badge: bm.short ? 'Short' : null,
  };
  if (!store.get().incomes.length) return { headline:'Not set up', detail:'Add your income to get started' };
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
          tab==='plan' ? 'The plan' : tab==='fixed' ? 'Fixed costs' : 'Goals'}</h1>
      </div>
      <button class="chip" data-act="settings">${icon('settings',18)}</button>
    </div>
  </header>

  <div class="seg sticky" style="margin:16px 0">
    ${[['plan','Plan'],['fixed','Fixed'],['goals','Goals']].map(([v,l]) =>
      `<button class="${tab===v?'on':''}" data-act="tab" data-v="${v}">${l}</button>`).join('')}
  </div>

  ${tab==='plan' ? planHTML() : tab==='fixed' ? fixedHTML() : goalsHTML()}`;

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
    return `${balanceHTML()}<div class="card in" style="margin-top:12px">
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
  ${balanceHTML()}
  <div class="hero in" style="margin-top:12px">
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
    <h2>${isNew ? 'Add fixed cost' : 'Edit fixed cost'}</h2>
    <p class="sub">Anything that leaves your account without you deciding each time.</p>
    <label class="label">What is it</label>
    <input class="input" id="f-name" value="${esc(d.name)}" placeholder="Rent, gym, Spotify…">
    <div class="grid2" style="margin-top:12px">
      <div><label class="label">Amount</label>
        <input class="input" type="number" inputmode="decimal" id="f-amt" value="${d.amount||''}"></div>
      <div><label class="label">How often</label>
        <select class="select" id="f-freq">${freqOptions(d.freq, true, true)}</select></div>
    </div>
    <label class="label" style="margin-top:12px">Next due <span class="muted" style="font-weight:400">(optional, lands it on the day in the Up projection)</span></label>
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
    editfixed: d => editFixed(store.get().recurring.find(x => x.id === d.id)),
    addgoal: () => editGoal(null),
    editgoal: d => editGoal(store.get().goals.find(x => x.id === d.id)),
    gotogoals: () => { tab = 'goals'; render(); },
  });
}
