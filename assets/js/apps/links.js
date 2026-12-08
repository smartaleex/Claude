/* ============================================================
   Links — four groups of four, at three levels.

   Sixteen words. Pick four that share something, submit, and the group
   locks in with its name and, for the sneaky ones, how it works.
     · Standard, Hard and Expert, each with its own hand-made bank
       (data/links.js, data/links-hard.js). Expert also plays by harder
       rules: three mistakes, and no "one away".
     · Auto level, as in Cryptic: clean wins step it up, losses step it
       down. You can pin a level.
     · Theme hints if you want them; they are counted, not hidden.
     · Practice without limit, and AI puzzles that a second AI pass has
       tried to break before you see them (core/links-ai.js).
   Rules live in core/links.js.
   ============================================================ */

import { Slice, today, shiftDay } from '../core/store.js';
import { esc, toast, bindActions, haptic, paintApp } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { aiStatus } from '../core/ai.js';
import { PUZZLES, dailyIndex, dailyNumber } from '../data/links.js';
import { HARD, EXPERT } from '../data/links-hard.js';
import { normalise, newState, guess, hint, remaining, shuffle, shareText, rulesFor, recommendLevel, LEVELS } from '../core/links.js';
import { generatePuzzle } from '../core/links-ai.js';
/* Scratchies: loaded on first use so a tool never waits on them. */
const earn = src => import('../shell/scratchies.js').then(m => m.earnScratch(src)).catch(() => {});

const store = new Slice('links', {
  plays: {},          // dayKey -> game state (carries its level, so the day's puzzle never changes under you)
  practice: null,     // { puzzle, state, from }
  practiced: {},      // 'level:index' -> true, so practice moves through each bank
  aiBank: [],         // AI puzzles that passed both passes (newest first)
  perf: [],           // { level, won, mistakes, hints } for the auto level
  levelPref: 'auto',
});

const BANKS = { 1: PUZZLES.map(normalise), 2: HARD.map(normalise), 3: EXPERT.map(normalise) };

let root = null;
let tab = 'today';
let picks = [];
let order = null, orderFor = '';
let msg = '';
let shake = false;
let busyAI = false;

const autoLevel = () => recommendLevel(store.get().perf);
const effectiveLevel = () => { const p = store.get().levelPref; return p === 'auto' ? autoLevel() : (+p || 2); };
const dailyFor = (d, level) => { const bank = BANKS[level]; return bank[dailyIndex(d, bank.length)]; };

/* ---------------- the puzzle on screen ---------------- */
function current(){
  const s = store.get();
  if (tab === 'practice' && s.practice) return { puzzle: s.practice.puzzle, state: s.practice.state, key: 'p:' + s.practice.from };
  const d = today(), st = s.plays[d] || newState(effectiveLevel());
  return { puzzle: dailyFor(d, st.level || 1), state: st, key: `d:${d}:${st.level}` };
}
function save(state){
  const finished = state.done && !current().state.done;
  store.update(s => {
    if (tab === 'practice' && s.practice) s.practice.state = state;
    else s.plays[today()] = state;
    if (finished && state.won) earn('links');
    if (finished) s.perf = [...(s.perf || []), { level: state.level, won: state.won, mistakes: state.mistakes, hints: (state.hints || []).length, t: Date.now() }].slice(-30);
  });
}
function boardOrder(puzzle, key){
  if (orderFor !== key || !order){
    let seed = 0; for (const ch of key) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;   // same opening order all day
    order = shuffle(puzzle.groups.flatMap(g => g.words), seed);
    orderFor = key;
  }
  return order;
}
const streak = () => {
  const plays = store.get().plays; let n = 0, d = today();
  if (!plays[d]?.won) d = shiftDay(d, -1);
  while (plays[d]?.won){ n++; d = shiftDay(d, -1); }
  return n;
};

function startPractice(fromAI = null){
  const level = effectiveLevel();
  if (fromAI) store.update(s => { s.practice = { puzzle: fromAI, state: newState(fromAI.level || level), from: 'ai' + Date.now() }; });
  else {
    const bank = BANKS[level], todayI = dailyIndex(today(), bank.length), done = store.get().practiced || {};
    let pool = bank.map((_, i) => i).filter(i => i !== todayI && !done[`${level}:${i}`]);
    if (!pool.length){
      store.update(s => { s.practiced = Object.fromEntries(Object.entries(s.practiced || {}).filter(([k]) => !k.startsWith(level + ':'))); });
      pool = bank.map((_, i) => i).filter(i => i !== todayI);
    }
    const i = pool[Math.floor(Math.random() * pool.length)];
    store.update(s => { s.practice = { puzzle: bank[i], state: newState(level), from: `b${level}:${i}` }; s.practiced = { ...(s.practiced || {}), [`${level}:${i}`]: true }; });
  }
  tab = 'practice'; picks = []; msg = ''; order = null;
  render();
}

async function makeAI(){
  if (busyAI) return;
  busyAI = true; render();
  try{
    const avoid = [...Object.values(BANKS).flat(), ...(store.get().aiBank || [])].flatMap(p => p.groups.map(g => g.name));
    const p = await generatePuzzle({ level: effectiveLevel(), avoid });
    store.update(s => { s.aiBank = [p, ...(s.aiBank || [])].slice(0, 30); });
    startPractice(p);
  }catch(e){ toast(e.message || 'Could not make one.'); }
  finally{ busyAI = false; render(); }
}

/* ---------------- summary for HQ ---------------- */
export async function summary(){
  await store.load();
  const p = store.get().plays[today()], n = dailyNumber(today());
  const lv = LEVELS[p?.level || effectiveLevel()];
  if (p?.won) return { headline: 'Solved', detail: `${lv} · ${p.mistakes ? `${p.mistakes} mistake${p.mistakes === 1 ? '' : 's'}` : 'no mistakes'}`, chips: [{ label: 'Practice one', act: 'links-practice' }] };
  if (p?.done) return { headline: 'Out of mistakes', detail: `${lv} · a fresh one tomorrow`, chips: [{ label: 'Practice one', act: 'links-practice' }] };
  return {
    headline: `Links #${n}`, detail: `${lv} · four groups of four`, badge: p?.guesses?.length ? 'Going' : 'New',
    chips: [{ label: 'Play', act: 'links-go' }],
    next: { id: 'links', label: `Links #${n}`, sub: `${lv} · four groups of four`, act: 'links-go', icon: 'links', urgency: 20 },
  };
}

/* ---------------- mount ---------------- */
export async function mount(el, sub){
  root = el;
  await store.load();
  picks = []; msg = '';
  if (sub === 'practice'){ startPractice(); return; }
  render();
}

function render(){ paintApp('links', paint); }

function paint(){
  const { puzzle, state, key } = current();
  const rules = rulesFor(state.level);
  const board = remaining(puzzle, state, boardOrder(puzzle, key));
  const solved = state.solved.map(l => puzzle.groups.find(g => g.level === l));
  const missed = state.done && !state.won ? puzzle.groups.filter(g => !state.solved.includes(g.level)) : [];
  const hinted = (state.hints || []).filter(l => !state.solved.includes(l)).map(l => puzzle.groups.find(g => g.level === l));
  const lv = LEVELS[state.level] || 'Standard';
  const title = tab === 'practice' ? `Practice · ${lv}${puzzle.ai ? ' · made by AI, checked by a second pass' : ''}` : `Links #${dailyNumber(today())} · ${lv}`;
  const pref = String(store.get().levelPref);
  const hintsLeft = rules.hints - (state.hints || []).length;

  root.innerHTML = `
  <header class="in">
    <div class="eyebrow">Links</div>
    <h1 class="page-h1">${state.done ? (state.won ? 'Got all four' : 'Here’s how it went') : 'Find the four groups'}</h1>
  </header>
  <div class="seg sticky" style="margin:14px 0">
    <button class="${tab === 'today' ? 'on' : ''}" data-act="lktab" data-v="today">Today</button>
    <button class="${tab === 'practice' ? 'on' : ''}" data-act="lktab" data-v="practice">Practice</button>
  </div>

  <div class="tiny muted" style="margin:0 2px 10px">${esc(title)}${tab === 'today' && streak() > 1 ? ` · ${streak()} days running` : ''}</div>

  ${hinted.length && !state.done ? `<div class="card tight sunk lk-hints">${hinted.map(g => `<div><span class="tiny muted">One group is</span> <b>${esc(g.name)}</b></div>`).join('')}</div>` : ''}

  <div class="lk-board ${shake ? 'shake' : ''}" id="lk-board">
    ${solved.map(g => groupHTML(g)).join('')}
    ${missed.map(g => groupHTML(g, true)).join('')}
    ${state.done ? '' : `<div class="lk-grid">${board.map(w => `
      <button class="lk-tile ${picks.includes(w) ? 'on' : ''} ${w.length > 10 ? 'xxs' : w.length > 8 ? 'xs' : w.length > 6 ? 'sm' : ''}" data-act="lkpick" data-w="${esc(w)}">${esc(w)}</button>`).join('')}</div>`}
  </div>

  ${state.done ? doneHTML(puzzle, state, title) : `
  <div class="row" style="justify-content:center;gap:7px;margin:16px 0 6px" aria-label="Mistakes left">
    <span class="tiny muted" style="margin-right:4px">Mistakes left</span>
    ${[...Array(rules.mistakes)].map((_, i) => `<i class="lk-dot ${i < rules.mistakes - state.mistakes ? '' : 'gone'}"></i>`).join('')}
  </div>
  <div class="lk-msg" id="lk-msg" role="status">${esc(msg)}</div>
  <div class="row" style="gap:8px">
    <button class="btn btn-plain grow" data-act="lkshuffle" aria-label="Shuffle">${icon('repeat', 16)}</button>
    <button class="btn btn-plain grow" data-act="lkclear" ${picks.length ? '' : 'disabled'}>Deselect</button>
    <button class="btn btn-primary grow" data-act="lksubmit" ${picks.length === 4 ? '' : 'disabled'}>Submit</button>
  </div>
  ${hintsLeft > 0 ? `<button class="btn btn-ghost block" style="margin-top:6px;color:var(--muted)" data-act="lkhint">${icon('spark', 15)} Show a theme (${hintsLeft} left, counted)</button>` : ''}`}

  ${tab === 'practice' || state.done ? `
  <div class="row" style="gap:8px;margin-top:16px">
    <button class="btn btn-plain grow" data-act="lknew">${tab === 'practice' ? 'Another one' : 'Practice one'}</button>
    ${aiStatus().ok ? `<button class="btn btn-plain grow" data-act="lkai" ${busyAI ? 'disabled' : ''}>${busyAI ? '<span class="spin"></span> Making and testing…' : `${icon('spark', 16)} New from AI`}</button>` : ''}
  </div>` : ''}

  <div class="sec" style="margin-top:22px">Level</div>
  <div class="chips">
    ${[['auto', `Auto · ${LEVELS[autoLevel()]}`], ['1', 'Standard'], ['2', 'Hard'], ['3', 'Expert']].map(([v, l]) =>
      `<button class="chip ${pref === v ? 'on' : ''}" data-act="lklevel" data-v="${v}">${l}</button>`).join('')}
  </div>
  <div class="tiny muted" style="margin-top:8px;line-height:1.55">Auto steps up after four clean wins and down after three losses. Expert: three mistakes and no “one away”. A day already started keeps its level.</div>

  <details class="card tight sunk" style="margin-top:16px"><summary class="tiny" style="cursor:pointer;font-weight:700">How to play</summary>
    <div class="tiny muted" style="margin-top:8px;line-height:1.6">Tap four words that share something, then Submit. Every puzzle has words that seem to fit two groups, and only one way of splitting all sixteen works.
    From Hard up, expect “things with a ___”, words before or after another word, sound-alikes, anagrams and hidden words. Expert has a decoy: five or six words that look like one obvious group but are not.</div>
  </details>`;
  shake = false;
  bind();
}

function groupHTML(g, missed = false){
  return `<div class="lk-group lk-g${g.level} ${missed ? 'missed' : ''}">
    <b>${esc(g.name)}</b><span>${g.words.map(esc).join(', ')}</span>${g.why ? `<i>${esc(g.why)}</i>` : ''}</div>`;
}

function doneHTML(puzzle, state, title){
  const rows = shareText(puzzle, state, title).split('\n').slice(2);
  return `
  <div class="card in" style="margin-top:16px;text-align:center">
    <div class="disp" style="font-size:20px">${state.won ? (state.mistakes || state.hints?.length ? [state.mistakes ? `${state.mistakes} mistake${state.mistakes === 1 ? '' : 's'}` : '', state.hints?.length ? `${state.hints.length} hint${state.hints.length === 1 ? '' : 's'}` : ''].filter(Boolean).join(', ') : 'Perfect') : 'Out of mistakes'}</div>
    <div class="lk-share" aria-hidden="true">${rows.map(r => `<div>${r}</div>`).join('')}</div>
    <button class="btn btn-plain btn-sm" data-act="lkshare">Share result</button>
    ${tab === 'today' ? `<div class="tiny muted" style="margin-top:10px">A new one tomorrow.</div>` : ''}
  </div>`;
}

function bind(){
  bindActions(root, {
    lktab: d => {
      tab = d.v; picks = []; msg = ''; order = null;
      if (tab === 'practice' && !store.get().practice) return startPractice();
      render();
    },
    lkpick: d => {
      const w = d.w;
      if (picks.includes(w)) picks = picks.filter(x => x !== w);
      else if (picks.length < 4) picks = [...picks, w];
      msg = ''; haptic(4);
      // update in place: no redraw, no flicker
      root.querySelectorAll('.lk-tile').forEach(b => b.classList.toggle('on', picks.includes(b.dataset.w)));
      const sub = root.querySelector('[data-act="lksubmit"]'), clr = root.querySelector('[data-act="lkclear"]');
      if (sub) sub.disabled = picks.length !== 4;
      if (clr) clr.disabled = !picks.length;
      const m = root.querySelector('#lk-msg'); if (m) m.textContent = '';
    },
    lkclear: () => { picks = []; render(); },
    lkshuffle: () => { const { puzzle, state } = current(); order = shuffle(remaining(puzzle, state)); haptic(4); render(); },
    lksubmit: () => {
      const { puzzle, state } = current();
      const r = guess(puzzle, state, picks);
      if (r.result === 'invalid') return;
      if (r.result === 'repeat'){ msg = 'Already tried that one.'; render(); return; }
      save(r.state);
      if (r.result === 'correct'){ picks = []; msg = ''; haptic(); }
      else {
        shake = true; haptic(14);
        msg = r.state.done ? '' : r.result === 'oneaway' ? 'One away…' : 'Not a group.';
        if (r.state.done) picks = [];
      }
      render();
    },
    lkhint: () => {
      const { puzzle, state } = current();
      const h = hint(puzzle, state);
      if (!h) return;
      save(h.state); haptic(6); render();
    },
    lklevel: d => {
      store.update(s => { s.levelPref = d.v; });
      // a practice puzzle at the old level is swapped; today's keeps its level once started
      if (tab === 'practice') return startPractice();
      order = null; haptic(6); render();
    },
    lknew: () => startPractice(),
    lkai: makeAI,
    lkshare: async () => {
      const { puzzle, state } = current();
      const text = shareText(puzzle, state, tab === 'practice' ? 'Links practice' : `Links #${dailyNumber(today())}`);
      try{
        if (navigator.share) await navigator.share({ text });
        else { await navigator.clipboard.writeText(text); toast('Copied'); }
      }catch{ /* cancelled */ }
    },
  });
}
