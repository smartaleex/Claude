/* ============================================================
   links-ai.js — a fresh Links puzzle from the AI, attacked before play.

   Two passes, the way Cryptic checks its clues:
     1. The setter writes the puzzle at a level, and must declare its
        herrings: which words look like they belong elsewhere, and why.
        The shape and the herrings are checked by code (validate, and
        every herring word must be in the puzzle, enough of them for the
        level).
     2. A separate breaker pass is shown the sixteen words and the
        intended answer and told to find a second valid split, a word
        that fits its group badly, or an obscure word. Any problem, or a
        difficulty score below the level's floor, and the setter is sent
        the problems and tries again (up to three times).
   The breaker is a model too, so AI puzzles stay labelled.
   ============================================================ */

import { ask } from './ai.js';
import { normalise, validate } from './links.js';

const BRIEF = {
  1: { herrings: 2, floor: 3, text: 'Standard: two direct categories, two that need a step of thought. Two or more herrings.' },
  2: { herrings: 3, floor: 6, text: 'Hard: at most one direct category. At least two groups are lateral ("things with a bridge", "words before DATE") or wordplay (homophones, anagrams, hidden words). Three or more herrings, each a word that genuinely fits a second group.' },
  3: { herrings: 4, floor: 8, text: 'Expert: every group is lateral or wordplay; no plain "types of X". Build a decoy: five or six words that look like one obvious category, only some of which belong together in the real answer. Four or more herrings.' },
};

function setterPrompt({ level, avoid, feedback }){
  const b = BRIEF[level] || BRIEF[2];
  return `You set word-grouping puzzles for a sharp solver who finds most of them too easy. Write ONE puzzle: 16 words in exactly 4 groups of 4.

DIFFICULTY: ${b.text}
Group level 1 is the most findable, level 4 the most devious.

Return ONLY JSON:
{"groups":[{"name":"what the four share","level":1,"words":["WORD","WORD","WORD","WORD"],"why":"one line explaining the link, especially for wordplay"}, ...4 groups],
 "herrings":[{"word":"A WORD FROM THE PUZZLE","also_fits":"the group or idea it seems to belong to instead"}]}

RULES
- Exactly one way to split the 16 works. Before answering, try to find a second split yourself, and change words until there is none.
- Every word fits its own group without argument. Common words a well-read Australian adult knows. Australian spelling; Australian references welcome.
- Words in uppercase, one or two words, at most 14 characters, letters only plus space or hyphen.
- No group name contains one of its own words.
- Nothing about death, illness, hospitals, grief or family loss.
- Do not reuse these group ideas: ${avoid.slice(0, 50).join('; ') || 'none'}.
${feedback ? `\nYOUR LAST PUZZLE WAS REJECTED: ${feedback}\nFix exactly those problems.` : ''}`;
}

function breakerPrompt(p){
  const words = p.groups.flatMap(g => g.words);
  return `You are testing a word-grouping puzzle before a player sees it. Be hard on it.

The 16 words: ${words.join(', ')}
Intended answer:
${p.groups.map(g => `- ${g.name}: ${g.words.join(', ')}`).join('\n')}

Look for:
1. A second complete split of all 16 words into 4 groups of 4 that a player could fairly defend.
2. Any word that does not truly fit its intended group, or fits it only with a stretch.
3. Any word that is obscure to an educated Australian adult.
4. Any group name that is wrong or misleading.
Then rate difficulty from 1 (trivial) to 10 (brutal but fair).

Return ONLY JSON: {"problems":["each problem, specific"],"difficulty":0}
If there are no problems, "problems" is an empty list.`;
}

/** Code checks on the setter's reply. */
export function checkSetter(raw, level){
  const p = normalise(raw || {});
  const v = validate(p);
  const errors = [...v.errors];
  const words = new Set(p.groups.flatMap(g => g.words));
  const herrings = (raw?.herrings || []).filter(h => words.has(String(h?.word || '').toUpperCase().trim()));
  const need = (BRIEF[level] || BRIEF[2]).herrings;
  if (herrings.length < need) errors.push(`needs at least ${need} herrings that are words in the puzzle, has ${herrings.length}`);
  return { puzzle: p, herrings, errors };
}

/** A puzzle that passed both passes, or throws with a plain reason. */
export async function generatePuzzle({ level = 2, avoid = [] } = {}){
  let feedback = '';
  const floor = (BRIEF[level] || BRIEF[2]).floor;
  for (let tries = 0; tries < 3; tries++){
    const r = await ask({ prompt: setterPrompt({ level, avoid, feedback }), maxTokens: 1400, offline: () => null });
    const { puzzle, herrings, errors } = checkSetter(r.data, level);
    if (errors.length){ feedback = errors.slice(0, 4).join('; '); continue; }
    const b = await ask({ prompt: breakerPrompt(puzzle), maxTokens: 700, offline: () => null });
    const problems = (b.data?.problems || []).map(String).filter(Boolean);
    const difficulty = +b.data?.difficulty || 0;
    if (!problems.length && difficulty >= floor) return { ...puzzle, level, herrings, ai: true, difficulty };
    feedback = [...problems.slice(0, 4), difficulty < floor ? `too easy (${difficulty}/10, needs ${floor}+)` : ''].filter(Boolean).join('; ');
  }
  const e = new Error('Three puzzles in a row failed the check, so none is shown. Try again in a bit.');
  e.rejected = true;
  throw e;
}
