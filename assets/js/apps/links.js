/* ============================================================
   Links — four groups of four.

   Sixteen words on the board. Pick four that share something, submit,
   and the group locks in with its name. Four mistakes and the day's
   puzzle is over; "one away" tells you three of your four were right.
   One puzzle a day from the hand-made bank (data/links.js), the same
   all day, and as many practice puzzles as you like, from the bank or
   made fresh by the AI. Rules live in core/links.js.
   ============================================================ */

import { Slice, today, shiftDay } from '../core/store.js';
import { esc, toast, bindActions, haptic, holdScroll } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { aiStatus } from '../core/ai.js';
import { PUZZLES, dailyIndex, dailyNumber } from '../data/links.js';
import { normalise, newState, guess, remaining, shuffle, shareText, MAX_MISTAKES, LEVEL_NAME } from '../core/links.js';
import { generatePuzzle } from '../core/links-ai.js';

const store = new Slice('links', {
  plays: {},          // dayKey -> game state
  practice: null,     // { puzzle, state, from }
  practiced: {},      // bank index -> true, so practice moves through the bank
  aiBank: [],         // AI puzzles that passed the check (newest first)
});

let root = null;
let tab = 'today';       // 'today' | 'practice'
let picks = [];
let order = null;        // board order for the puzzle on screen
let orderFor = '';
let msg = '';
let shake = false;
let busyAI = false;

const BANK = PUZZLES.map(normalise);

/* ---------------- the puzzle on screen ---------------- */
function current(){
  const s = store.get();
  if (tab === 'practice' && s.practice) return { puzzle: s.practice.puzzle, state: s.practice.state, key: 'p:' + s.practice.from };
  const d = today();
  return { puzzle: BANK[dailyIndex(d)], state: s.plays[d] || newState(), key: 'd:' + d };
}
function save(state){
  store.update(s => {
    if (tab === 'practice' && s.practice) s.practice.state = state;
    else s.plays[today()] = state;
  });
}
function boardOrder(puzzle, key){
  if (orderFor !== key || !order){
    // the same opening order all day, so reopening the app does not reshuffle
    let seed = 0; for (const ch of key) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
    order = shuffle(puzzle.groups.flatMap(g => g.words), seed);
    orderFor = key;
  }
  return order;
}

/* Days solved in a row. A day not played does not break it until it is over. */
const streak = () => {
  const plays = store.get().plays; let n = 0, d = today();
  if (!plays[d]?.won) d = shiftDay(d, -1);
  while (plays[d]?.won){ n++; d = shiftDay(d, -1); }
  return n;
};

function startPractice(fromAI = null){
  if (fromAI){
    store.update(s => { s.practice = { puzzle: fromAI, state: newState(), from: 'ai' + Date.now() }; });
  } else {
    const done = store.get().practiced || {}, todayI = dailyIndex(today());
    let pool = BANK.map((_, i) => i).filter(i => i !== todayI && !done[i]);
    if (!pool.length){ store.update(s => { s.practiced = {}; }); pool = BANK.map((_, i) => i).filter(i => i !== todayI); }
    const i = pool[Math.floor(Math.random() * pool.length)];
    store.update(s => { s.practice = { puzzle: BANK[i], state: newState(), from: 'b' + i }; s.practiced = { ...(s.practiced || {}), [i]: true }; });
  }
  tab = 'practice'; picks = []; msg = ''; order = null;
  render();
}

async function makeAI(){
  if (busyAI) return;
  busyAI = true; render();
  try{
    const avoid = [...BANK, ...(store.get().aiBank || [])].flatMap(p => p.groups.map(g => g.name));
    const p = await generatePuzzle({ avoid });
    store.update(s => { s.aiBank = [p, ...(s.aiBank || [])].slice(0, 30); });
    startPractice(p);
  }catch(e){ toast(e.message || 'Could not make one.'); }
  finally{ busyAI = false; render(); }
}

/* ---------------- summary for HQ ---------------- */
export async function summary(){
  await store.load();
  const p = store.get().plays[today()];
  const n = dailyNumber(today());
  if (p?.won) return { headline: 'Solved', detail: p.mistakes ? `${p.mistakes} mistake${p.mistakes === 1 ? '' : 's'}` : 'No mistakes', chips: [{ label: 'Practice one', act: 'links-practice' }] };
  if (p?.done) return { headline: 'Out of mistakes', detail: 'A fresh one tomorrow', chips: [{ label: 'Practice one', act: 'links-practice' }] };
  return {
    headline: `Links #${n}`, detail: 'Four groups of four', badge: p?.guesses?.length ? 'Going' : 'New',
    chips: [{ label: 'Play', act: 'links-go' }],
    next: { id: 'links', label: `Links #${n}`, sub: 'Four groups of four', act: 'links-go', icon: 'links', urgency: 20 },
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

function render(){ holdScroll(paint); }

function paint(){
  const { puzzle, state, key } = current();
  const board = remaining(puzzle, state, boardOrder(puzzle, key));
  const solved = state.solved.map(l => puzzle.groups.find(g => g.level === l));
  const missed = state.done && !state.won ? puzzle.groups.filter(g => !state.solved.includes(g.level)) : [];
  const title = tab === 'practice' ? (puzzle.ai ? 'Practice · made by AI' : 'Practice') : `Links #${dailyNumber(today())}`;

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

  <div class="lk-board ${shake ? 'shake' : ''}" id="lk-board">
    ${solved.map(g => groupHTML(g)).join('')}
    ${missed.map(g => groupHTML(g, true)).join('')}
    ${state.done ? '' : `<div class="lk-grid">${board.map(w => `
      <button class="lk-tile ${picks.includes(w) ? 'on' : ''} ${w.length > 10 ? 'xxs' : w.length > 8 ? 'xs' : w.length > 6 ? 'sm' : ''}" data-act="lkpick" data-w="${esc(w)}">${esc(w)}</button>`).join('')}</div>`}
  </div>

  ${state.done ? doneHTML(puzzle, state, title) : `
  <div class="row" style="justify-content:center;gap:7px;margin:16px 0 6px" aria-label="Mistakes left">
    <span class="tiny muted" style="margin-right:4px">Mistakes left</span>
    ${[...Array(MAX_MISTAKES)].map((_, i) => `<i class="lk-dot ${i < MAX_MISTAKES - state.mistakes ? '' : 'gone'}"></i>`).join('')}
  </div>
  <div class="lk-msg" id="lk-msg" role="status">${esc(msg)}</div>
  <div class="row" style="gap:8px">
    <button class="btn btn-plain grow" data-act="lkshuffle">${icon('repeat', 16)} Shuffle</button>
    <button class="btn btn-plain grow" data-act="lkclear" ${picks.length ? '' : 'disabled'}>Deselect</button>
    <button class="btn btn-primary grow" data-act="lksubmit" ${picks.length === 4 ? '' : 'disabled'}>Submit</button>
  </div>`}

  ${tab === 'practice' || state.done ? `
  <div class="row" style="gap:8px;margin-top:16px">
    <button class="btn btn-plain grow" data-act="lknew">${tab === 'practice' ? 'Another one' : 'Practice one'}</button>
    ${aiStatus().ok ? `<button class="btn btn-plain grow" data-act="lkai" ${busyAI ? 'disabled' : ''}>${busyAI ? '<span class="spin"></span> Making one…' : `${icon('spark', 16)} New from AI`}</button>` : ''}
  </div>` : ''}

  <details class="card tight sunk" style="margin-top:18px"><summary class="tiny" style="cursor:pointer;font-weight:700">How to play</summary>
    <div class="tiny muted" style="margin-top:8px;line-height:1.6">Tap four words that share something, then Submit. Groups get harder from
    ${LEVEL_NAME[1].toLowerCase()} to ${LEVEL_NAME[4].toLowerCase()}; the hardest is usually wordplay: hidden words, anagrams, a word that goes before or after.
    Watch for words that seem to fit two groups. “One away” means three of your four belong together. Four mistakes and it’s over.</div>
  </details>`;
  shake = false;
  bind();
}

function groupHTML(g, missed = false){
  return `<div class="lk-group lk-g${g.level} ${missed ? 'missed' : ''}">
    <b>${esc(g.name)}</b><span>${g.words.map(esc).join(', ')}</span></div>`;
}

function doneHTML(puzzle, state, title){
  const text = shareText(puzzle, state, title);
  const rows = text.split('\n').slice(2);
  return `
  <div class="card in" style="margin-top:16px;text-align:center">
    <div class="disp" style="font-size:20px">${state.won ? (state.mistakes ? `${state.mistakes} mistake${state.mistakes === 1 ? '' : 's'}` : 'Perfect') : 'Out of mistakes'}</div>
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
      // update the tiles in place: no redraw, no flicker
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
