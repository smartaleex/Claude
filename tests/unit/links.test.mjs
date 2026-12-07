/* Links: every puzzle in the bank is well formed, and the rules hold. */
import { ok, done } from '../lib.mjs';
import { PUZZLES, dailyIndex, dailyNumber } from '../../assets/js/data/links.js';
import { normalise, validate, newState, guess, remaining, shuffle, shareText, MAX_MISTAKES } from '../../assets/js/core/links.js';

ok(PUZZLES.length >= 24, `${PUZZLES.length} puzzles in the bank`);
const seen = new Set();
for (const [i, raw] of PUZZLES.entries()){
  const p = normalise(raw), v = validate(p);
  ok(v.ok, `puzzle ${i + 1} (${p.groups[0].name}) is well formed ${v.errors.join('; ')}`);
  const sig = p.groups.map(g => g.name).join('|');
  ok(!seen.has(sig), `puzzle ${i + 1} is not a repeat`); seen.add(sig);
}
const grim = /\b(DEATH|DEAD|DIES?|DYING|FUNERAL|GRAVE|COFFIN|CANCER|HOSPITAL|SICK|ILL|WIDOW|ORPHAN|FATHER|DAD|MUM|MOTHER)\b/;
ok(!PUZZLES.some(p => p.groups.some(g => grim.test(g.name.toUpperCase()) || g.words.some(w => grim.test(w)))), 'nothing about death, illness or parents in the bank');

// ---- the daily
ok(dailyIndex('2026-12-01') === 0 && dailyIndex('2026-12-02') === 1, 'one a day from 1 December');
ok(dailyIndex('2026-11-30') === PUZZLES.length - 1, 'and wraps backwards cleanly');
ok(dailyNumber('2026-12-08') === 8, 'numbered from 1');
const days = new Set([...Array(PUZZLES.length)].map((_, i) => dailyIndex(new Date(Date.UTC(2027, 0, 1) + i * 864e5).toISOString().slice(0, 10))));
ok(days.size === PUZZLES.length, 'a full run of days uses every puzzle once');

// ---- the rules
const p = normalise(PUZZLES[0]);   // citrus / greens / Sydney streets / hidden animals; LIME is the herring
let s = newState();
let r = guess(p, s, ['lemon', 'Lime', 'ORANGE', 'GRAPEFRUIT']);
ok(r.result === 'correct' && r.group.level === 1 && r.state.solved.join() === '1', 'a right group locks in, case does not matter');
s = r.state;
ok(remaining(p, s).length === 12 && !remaining(p, s).includes('LIME'), 'and leaves the board');
r = guess(p, s, ['OLIVE', 'JADE', 'EMERALD', 'GEORGE']);
ok(r.result === 'oneaway' && r.state.mistakes === 1, 'three of four: one away, and it costs a mistake');
s = r.state;
r = guess(p, s, ['JADE', 'OLIVE', 'GEORGE', 'EMERALD']);
ok(r.result === 'repeat' && r.state === s, 'the same four again, in any order: free, and nothing changes');
r = guess(p, s, ['OLIVE', 'PITT', 'BEARD', 'KING']);
ok(r.result === 'wrong' && r.state.mistakes === 2, 'two and two: just wrong');
ok(guess(p, s, ['OLIVE', 'PITT']).result === 'invalid', 'fewer than four does nothing');
s = r.state;
for (const w of [['OLIVE', 'PITT', 'BEARD', 'THEN'], ['MINT', 'KING', 'SCOWL', 'JADE']]) s = guess(p, s, w).state;
ok(s.done && !s.won && s.mistakes === MAX_MISTAKES, 'four mistakes ends it');
ok(guess(p, s, ['OLIVE', 'JADE', 'EMERALD', 'MINT']).result === 'invalid', 'nothing plays after the end');
let w = newState(); for (const g of p.groups) w = guess(p, w, g.words).state;
ok(w.done && w.won && w.mistakes === 0, 'all four groups: won');
const share = shareText(p, w, 'Links #1');
ok(share.split('\n').length === 6 && share.includes('🟨🟨🟨🟨') && share.includes('🟪🟪🟪🟪') && /no mistakes/.test(share), 'the share grid: ' + JSON.stringify(share));

// ---- the validator catches broken AI puzzles
ok(!validate(normalise({ groups: p.groups.slice(0, 3) })).ok, 'three groups: rejected');
const dupe = normalise({ groups: p.groups.map((g, i) => i === 1 ? { ...g, words: ['LIME', 'JADE', 'EMERALD', 'MINT'] } : g) });
ok(/repeated: LIME/.test(validate(dupe).errors.join()), 'a word in two groups: rejected');
const tell = normalise({ groups: p.groups.map((g, i) => i === 3 ? { ...g, name: 'Words with BEARD in', words: g.words } : g) });
ok(/gives away/.test(validate(tell).errors.join()), 'a group that names its own word: rejected');
ok(JSON.stringify(shuffle([1, 2, 3, 4, 5], 7)) === JSON.stringify(shuffle([1, 2, 3, 4, 5], 7)), 'shuffle repeats for a seed');

done('links');
