/* ============================================================
   links-ai.js — a fresh Links puzzle from the AI, checked before play.

   The model invents the groups; validate() in core/links.js checks the
   shape (four groups of four, sixteen different words, levels 1 to 4,
   no group naming its own words). A puzzle that fails is sent back with
   the problems listed, up to three tries. The shape can be proved; that
   every word fits only one group cannot, so AI puzzles are labelled.
   ============================================================ */

import { ask } from './ai.js';
import { normalise, validate } from './links.js';

function prompt({ avoid, feedback }){
  return `Write ONE word-grouping puzzle: 16 words that split into exactly 4 groups of 4.

Return ONLY JSON:
{"groups":[{"name":"what the four share","level":1,"words":["WORD","WORD","WORD","WORD"]},
           {"name":"...","level":2,"words":[...]},{"name":"...","level":3,"words":[...]},{"name":"...","level":4,"words":[...]}]}

RULES
- Level 1 is a direct category (types of something). Level 2 is a little less obvious. Level 3 needs a step of thinking. Level 4 is wordplay: hidden words, anagrams, "___ word" compounds, sounds-like, add or remove a letter.
- Include at least two red herrings: words that look like they belong in another group, but where only one way of splitting all 16 works. Check that the intended split is the ONLY one that works.
- Every word fits its own group without doubt. Words are common, in uppercase, one or two words, at most 14 characters, no punctuation except a space or hyphen.
- An Australian solver: Australian spelling, and Australian references are welcome (food, sport, slang, places) alongside general knowledge.
- Nothing about death, illness, hospitals, grief or family loss.
- No word appears in its own group's name.
- Do not reuse these group ideas: ${avoid.slice(0, 40).join('; ') || 'none'}.
${feedback ? `\nYOUR LAST ATTEMPT FAILED THE CHECK: ${feedback}. Fix exactly that.` : ''}`;
}

/** A validated puzzle, or throws with a plain reason. */
export async function generatePuzzle({ avoid = [] } = {}){
  let feedback = '';
  for (let tries = 0; tries < 3; tries++){
    const r = await ask({ prompt: prompt({ avoid, feedback }), maxTokens: 900, offline: () => null });
    if (!r.data) throw new Error(r.error ? `Could not reach the AI (${r.error}).` : 'AI is off. Turn it on in Settings.');
    const p = normalise(r.data);
    const v = validate(p);
    if (v.ok) return { ...p, ai: true };
    feedback = v.errors.slice(0, 4).join('; ');
  }
  const e = new Error('The AI kept making puzzles that did not check out. Try again in a bit.');
  e.rejected = true;
  throw e;
}
