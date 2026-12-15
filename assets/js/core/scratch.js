/* ============================================================
   scratch.js — the rules of scratchies.

   You earn a card for doing what you already do: logging food, a
   training session, the day's meds, a Day check-in, solving Links or
   Cryptic. Never for nicotine: a reward for logging a pouch would be a
   reward for the pouch. One card per kind of thing per day, three cards a day
   at most, and a wallet that holds five, so it stays a treat rather
   than a slot machine.

   Odds are fixed and shown on the card. No money, no fake near-misses,
   nothing that costs you anything to play. Coins from common cards add
   up and buy any skin outright, so luck never locks you out. A rare is
   guaranteed by the 12th card without one.

   Pure: state in, state out. The prize is decided when the card is
   earned (from a stored seed), so scratching cannot be gamed by
   reopening the app.
   ============================================================ */

export const SOURCES = {
  food:    'Logged food',
  train:   'Trained',
  meds:    'Took the meds',
  links:   'Solved Links',
  cryptic: 'Solved Cryptic',
  day:     'Checked in',
};
export const DAILY_CAP = 3;
export const WALLET_CAP = 5;
export const PITY = 12;

/* Skins you can win. The five built-in skins are always yours. */
export const RARE_SKINS = ['teal', 'cloud', 'glow', 'photocopy', 'clay'];
export const LEGENDARY_SKINS = ['luminous'];
export const PRICE = { rare: 250, legendary: 600 };
export const rarityOf = key => LEGENDARY_SKINS.includes(key) ? 'legendary' : RARE_SKINS.includes(key) ? 'rare' : 'standard';

/* Silly trophies: collectible, no use, all good. */
export const TROPHIES = [
  { id: 'spatula',  name: 'The Golden Spatula',   line: 'For services to protein.' },
  { id: 'kettle',   name: 'Kettlebell of Destiny', line: 'Heavier than it looks.' },
  { id: 'thong',    name: 'The Lone Thong',       line: 'Its partner is still out there.' },
  { id: 'sausage',  name: 'Democracy Sausage',    line: 'Onions on top, like a pro.' },
  { id: 'pigeon',   name: 'Bin Chicken Medal',    line: 'Ibis approved.' },
  { id: 'scroll',   name: 'Scroll of Small Wins', line: 'Unrolls a bit further every day.' },
  { id: 'crown',    name: 'Cardboard Crown',      line: 'Ruler of nothing in particular.' },
  { id: 'trophy',   name: 'Participation Trophy', line: 'Showing up is the whole trick.' },
  { id: 'dice',     name: 'Lucky Dice',           line: 'Always land on four.' },
  { id: 'cactus',   name: 'Unkillable Cactus',    line: 'Has never once been watered.' },
];

/* The odds, as shown on every card. Rare and legendary fall back to
   coins once every skin of that tier is owned. */
export const ODDS = [
  { kind: 'coins',     p: 0.62, amounts: [10, 15, 20, 30] },
  { kind: 'bigcoins',  p: 0.12, amounts: [60, 80, 100] },
  { kind: 'trophy',    p: 0.16 },
  { kind: 'rare',      p: 0.085 },
  { kind: 'legendary', p: 0.015 },
];
export const oddsText = () => 'Coins 74% · Trophy 16% · Rare skin 8.5% · Legendary 1.5% · a rare guaranteed within 12 cards';

export const newState = () => ({ wallet: [], coins: 0, owned: {}, trophies: {}, sinceRare: 0, earned: {}, history: [], seq: 0 });

/** A small seeded random number generator (mulberry32). */
export function rng(seed){
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Can this source earn a card today? Returns a reason when it cannot. */
export function canEarn(state, source, day){
  if (!SOURCES[source]) return { ok: false, why: 'unknown' };
  const today = state.earned?.[day] || [];
  if (today.includes(source)) return { ok: false, why: 'already' };
  if (today.length >= DAILY_CAP) return { ok: false, why: 'cap' };
  if ((state.wallet || []).length >= WALLET_CAP) return { ok: false, why: 'full' };
  return { ok: true };
}

/** Decide what a card holds. Pure, from a seed. */
export function drawPrize(state, seed){
  const r = rng(seed);
  const unowned = list => list.filter(k => !state.owned?.[k]);
  let roll = r();
  // pity: the 12th card without a rare is a rare (or better)
  if ((state.sinceRare || 0) + 1 >= PITY && roll < 0.9) roll = 0.9 + r() * 0.0849;
  let acc = 0, pick = ODDS[0];
  for (const o of ODDS){ acc += o.p; if (roll < acc){ pick = o; break; } }
  if (pick.kind === 'legendary'){
    const left = unowned(LEGENDARY_SKINS);
    if (left.length) return { kind: 'skin', rarity: 'legendary', skin: left[Math.floor(r() * left.length)] };
    pick = { kind: 'bigcoins', amounts: [200] };
  }
  if (pick.kind === 'rare'){
    const left = unowned(RARE_SKINS);
    if (left.length) return { kind: 'skin', rarity: 'rare', skin: left[Math.floor(r() * left.length)] };
    pick = { kind: 'bigcoins', amounts: [120] };
  }
  if (pick.kind === 'trophy'){
    const t = TROPHIES[Math.floor(r() * TROPHIES.length)];
    return { kind: 'trophy', rarity: 'uncommon', trophy: t.id, coins: state.trophies?.[t.id] ? 25 : 0 };
  }
  const amt = pick.amounts[Math.floor(r() * pick.amounts.length)];
  return { kind: 'coins', rarity: pick.kind === 'bigcoins' ? 'uncommon' : 'common', coins: amt };
}

/** Earn a card. Returns { state, card } or { state, card: null, why }. */
export function earn(state, source, day, seed = Date.now()){
  const c = canEarn(state, source, day);
  if (!c.ok) return { state, card: null, why: c.why };
  const s = { ...state, earned: { ...(state.earned || {}), [day]: [...(state.earned?.[day] || []), source] }, seq: (state.seq || 0) + 1 };
  const prize = drawPrize(s, (seed ^ (s.seq * 2654435761)) >>> 0);
  const card = { id: `c${day.replace(/-/g, '')}${s.seq}`, source, day, prize };
  s.wallet = [...(state.wallet || []), card];
  s.sinceRare = prize.kind === 'skin' ? 0 : (state.sinceRare || 0) + 1;
  // keep a fortnight of earning history, no more
  s.earned = Object.fromEntries(Object.entries(s.earned).sort().slice(-14));
  return { state: s, card };
}

/** Claim a scratched card: its prize goes into the collection. */
export function claim(state, cardId){
  const card = (state.wallet || []).find(c => c.id === cardId);
  if (!card) return { state, card: null };
  const p = card.prize;
  const s = { ...state, wallet: state.wallet.filter(c => c.id !== cardId), owned: { ...(state.owned || {}) }, trophies: { ...(state.trophies || {}) } };
  s.coins = (state.coins || 0) + (p.coins || 0);
  if (p.kind === 'skin') s.owned[p.skin] = { at: Date.now(), how: 'scratch' };
  if (p.kind === 'trophy') s.trophies[p.trophy] = (s.trophies[p.trophy] || 0) + 1;
  s.history = [...(state.history || []), { id: card.id, prize: p, at: Date.now() }].slice(-60);
  return { state: s, card };
}

/** Buy a skin with coins. */
export function buy(state, skin){
  const tier = rarityOf(skin);
  if (tier === 'standard') return { state, ok: false, why: 'free' };
  if (state.owned?.[skin]) return { state, ok: false, why: 'owned' };
  const price = PRICE[tier];
  if ((state.coins || 0) < price) return { state, ok: false, why: 'coins', short: price - (state.coins || 0) };
  return { state: { ...state, coins: state.coins - price, owned: { ...(state.owned || {}), [skin]: { at: Date.now(), how: 'bought' } } }, ok: true };
}

export const owns = (state, skin) => rarityOf(skin) === 'standard' || !!state?.owned?.[skin];
