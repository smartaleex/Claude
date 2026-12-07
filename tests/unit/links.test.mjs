/* Links: every puzzle in the bank is well formed, and the rules hold. */
import { ok, done } from '../lib.mjs';
import { PUZZLES, dailyIndex, dailyNumber } from '../../assets/js/data/links.js';
import { normalise, validate, newState, guess, remaining, shuffle, shareText, MAX_MISTAKES, hint, recommendLevel, rulesFor } from '../../assets/js/core/links.js';
import { HARD, EXPERT } from '../../assets/js/data/links-hard.js';
import { checkSetter } from '../../assets/js/core/links-ai.js';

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

// ---- Hard and Expert banks
for (const [name, bank, min] of [['Hard', HARD, 10], ['Expert', EXPERT, 6]]){
  ok(bank.length >= min, `${bank.length} ${name} puzzles`);
  for (const [i, raw] of bank.entries()){
    const q = normalise(raw), v = validate(q);
    ok(v.ok, `${name} ${i + 1} (${q.groups[0].name}) is well formed ${v.errors.join('; ')}`);
    ok(q.groups.filter(g => g.why).length >= 1, `${name} ${i + 1} explains its sneaky groups`);
  }
}
const allNames = [...PUZZLES, ...HARD, ...EXPERT].map(x => normalise(x).groups.map(g => g.name).join('|'));
ok(new Set(allNames).size === allNames.length, 'no puzzle repeated across levels');
ok(![...HARD, ...EXPERT].some(x => x.groups.some(g => grim.test(g.name.toUpperCase()) || g.words.some(w => grim.test(w)))), 'nothing grim in the hard banks either');
ok(normalise(HARD[1]).groups[2].why === 'I, Q, Y and R.', 'explanations survive normalise');

// ---- Expert rules
const e = normalise(EXPERT[0]);
let x = newState(3);
x = guess(e, x, [e.groups[0].words[0], e.groups[0].words[1], e.groups[0].words[2], e.groups[1].words[0]]).state;
ok(x.mistakes === 1, 'Expert: a wrong guess is a mistake');
const r1 = guess(normalise(EXPERT[0]), newState(3), [e.groups[0].words[0], e.groups[0].words[1], e.groups[0].words[2], e.groups[1].words[0]]);
ok(r1.result === 'wrong', 'Expert: three of four does not say "one away"');
const r2 = guess(e, newState(2), [e.groups[0].words[0], e.groups[0].words[1], e.groups[0].words[2], e.groups[1].words[0]]);
ok(r2.result === 'oneaway', 'Hard still does');
for (const w of [[e.groups[0].words[0], e.groups[1].words[0], e.groups[2].words[0], e.groups[3].words[0]], [e.groups[0].words[1], e.groups[1].words[1], e.groups[2].words[1], e.groups[3].words[1]]]) x = guess(e, x, w).state;
ok(x.done && !x.won && x.mistakes === 3, 'Expert ends at three mistakes');
ok(rulesFor(1).mistakes === 4 && rulesFor(3).hints === 1, 'rules per level');

// ---- hints
let h = newState(2);
const h1 = hint(e, h); h = h1.state;
ok(h1.group.level === 1 && h.hints.join() === '1', 'a hint names the most direct group');
ok(hint(e, h).group.level === 2, 'the next one, the next group');
h = hint(e, h).state;
ok(hint(e, h) === null, 'two hints at Hard, then no more');
ok(hint(e, newState(3)).state.hints.length === 1 && hint(e, hint(e, newState(3)).state) === null, 'one at Expert');
const solvedFirst = guess(e, newState(2), e.groups[0].words).state;
ok(hint(e, solvedFirst).group.level === 2, 'a solved group is skipped');
ok(/Hard · 1 hint/.test(shareText(e, { ...guess(e, hint(e, newState(2)).state, e.groups[0].words).state }, 'Links #9')), 'hints show in the share text');

// ---- auto level
ok(recommendLevel([]) === 2, 'starts at Hard');
const win = l => ({ level: l, won: true, mistakes: 0, hints: 0 }), loss = l => ({ level: l, won: false, mistakes: 4, hints: 0 });
ok(recommendLevel([win(2), win(2), win(2), win(2)]) === 3, 'four clean wins at Hard: Expert');
ok(recommendLevel([win(3), win(3), win(3), win(3), win(3)]) === 3, 'and it tops out');
ok(recommendLevel([loss(3), loss(3), win(3), loss(3)]) === 2, 'three losses: back down');
ok(recommendLevel([win(2), { ...win(2), hints: 1 }, win(2), { ...win(2), mistakes: 2 }]) === 2, 'wins with hints or two mistakes do not count as clean');

// ---- the AI setter's declared herrings are checked by code
const good = { ...EXPERT[0], herrings: [{ word: 'BEAR', also_fits: 'animals' }, { word: 'MARSUPIAL', also_fits: 'animals' }, { word: 'ELEPHANT', also_fits: 'animals' }, { word: 'CAR', also_fits: 'trunk' }] };
ok(!checkSetter(good, 3).errors.length, 'four real herrings pass at Expert');
ok(/at least 4 herrings/.test(checkSetter({ ...good, herrings: good.herrings.slice(0, 2) }, 3).errors.join()), 'too few: rejected');
ok(/has 3/.test(checkSetter({ ...good, herrings: [...good.herrings.slice(0, 3), { word: 'NOT IN IT', also_fits: 'x' }] }, 3).errors.join()), 'a herring that is not in the puzzle does not count');

done('links');
