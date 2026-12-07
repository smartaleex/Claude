/* ============================================================
   links.js — the rules of Links.

   Sixteen words, four groups of four, four mistakes allowed. A guess
   is right, one away (three of the four belong together), wrong, or a
   repeat (which costs nothing). Pure: puzzles and states in, new
   states out, so the screen in apps/links.js only draws.
   ============================================================ */

export const MAX_MISTAKES = 4;
export const LEVEL_EMOJI = { 1: '🟨', 2: '🟩', 3: '🟦', 4: '🟪' };
export const LEVEL_NAME = { 1: 'Straightforward', 2: 'Fair', 3: 'Tricky', 4: 'Devious' };

const W = s => String(s || '').toUpperCase().replace(/[’']/g, '').replace(/\s+/g, ' ').trim();

/** Tidy a puzzle: uppercase words, groups in level order. */
export function normalise(p){
  return { ...p, groups: (p.groups || []).map((g, i) => ({ name: String(g.name || '').trim(), level: +g.level || i + 1, words: (g.words || []).map(W) }))
    .sort((a, b) => a.level - b.level) };
}

/** Is this a playable puzzle? Returns { ok, errors }. Used on the bank in tests and on every AI puzzle. */
export function validate(p){
  const errors = [];
  const gs = p?.groups || [];
  if (gs.length !== 4) errors.push(`needs 4 groups, has ${gs.length}`);
  const levels = gs.map(g => g.level).sort().join();
  if (levels !== '1,2,3,4') errors.push('levels must be 1, 2, 3 and 4');
  const all = gs.flatMap(g => g.words || []).map(W);
  if (all.length !== 16) errors.push(`needs 16 words, has ${all.length}`);
  const dup = all.filter((w, i) => all.indexOf(w) !== i);
  if (dup.length) errors.push('repeated: ' + [...new Set(dup)].join(', '));
  for (const g of gs){
    if (!g.name) errors.push('a group has no name');
    if ((g.words || []).length !== 4) errors.push(`${g.name || 'a group'} needs 4 words`);
    for (const w of g.words || []){
      if (!/^[A-Z][A-Z .&-]{0,13}$/.test(W(w))) errors.push(`odd word: ${w}`);
      if (W(g.name).split(/[^A-Z]+/).includes(W(w))) errors.push(`${w} gives away its own group`);
    }
  }
  return { ok: !errors.length, errors };
}

/** A repeatable shuffle (same seed, same order). */
export function shuffle(arr, seed = Math.random() * 2 ** 32){
  let a = seed >>> 0;
  const rnd = () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--){ const j = Math.floor(rnd() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

export const newState = () => ({ solved: [], guesses: [], mistakes: 0, done: false, won: false });
export const levelOf = (p, word) => p.groups.find(g => g.words.includes(W(word)))?.level || 0;

/** The words still on the board, in a given order. */
export const remaining = (p, state, order) => (order || p.groups.flatMap(g => g.words))
  .filter(w => !state.solved.some(l => p.groups.find(g => g.level === l).words.includes(w)));

/** Play four words. Returns { state, result, group } with result 'correct' | 'oneaway' | 'wrong' | 'repeat' | 'invalid'. */
export function guess(p, state, picks){
  const ws = [...new Set(picks.map(W))];
  if (ws.length !== 4 || state.done) return { state, result: 'invalid' };
  const key = [...ws].sort().join('|');
  if (state.guesses.some(g => [...g].sort().join('|') === key)) return { state, result: 'repeat' };
  const s = { ...state, guesses: [...state.guesses, ws], solved: [...state.solved] };
  const hit = p.groups.find(g => ws.every(w => g.words.includes(w)));
  if (hit){
    s.solved.push(hit.level);
    if (s.solved.length === 4){ s.done = true; s.won = true; }
    return { state: s, result: 'correct', group: hit };
  }
  s.mistakes = state.mistakes + 1;
  const best = Math.max(...p.groups.map(g => ws.filter(w => g.words.includes(w)).length));
  if (s.mistakes >= MAX_MISTAKES){ s.done = true; s.won = false; }
  return { state: s, result: best === 3 ? 'oneaway' : 'wrong' };
}

/** The result as squares, one row per guess. */
export function shareText(p, state, title){
  const rows = state.guesses.map(g => g.map(w => LEVEL_EMOJI[levelOf(p, w)] || '⬜').join(''));
  const verdict = state.won ? (state.mistakes ? `Solved, ${state.mistakes} mistake${state.mistakes === 1 ? '' : 's'}` : 'Solved, no mistakes') : 'Out of mistakes';
  return `${title}\n${verdict}\n${rows.join('\n')}`;
}
