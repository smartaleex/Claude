/* Scratchies: the rules. Caps, odds, pity, claiming, buying, and no reward for nicotine. */
import { ok, done } from '../lib.mjs';
import { SOURCES, DAILY_CAP, WALLET_CAP, PITY, ODDS, RARE_SKINS, LEGENDARY_SKINS, PRICE, newState, earn, claim, buy, owns, drawPrize, rarityOf, canEarn } from '../../assets/js/core/scratch.js';

ok(Math.abs(ODDS.reduce((a, o) => a + o.p, 0) - 1) < 1e-9, 'odds add up to 1');
ok(!Object.keys(SOURCES).some(k => /nic|pouch|smok|vape/i.test(k + SOURCES[k])), 'nothing earns a card for nicotine');
ok(earn(newState(), 'nicotine', '2026-12-08').card === null, 'and an unknown source earns nothing');

// caps
let s = newState(); const day = '2026-12-08';
let r = earn(s, 'food', day, 1); ok(!!r.card, 'food earns a card'); s = r.state;
ok(earn(s, 'food', day, 2).why === 'already', 'one per kind of thing per day');
s = earn(s, 'train', day, 3).state; s = earn(s, 'meds', day, 4).state;
ok(s.wallet.length === DAILY_CAP && earn(s, 'links', day, 5).why === 'cap', `${DAILY_CAP} a day at most`);
ok(!!earn(s, 'food', '2026-12-09', 6).card, 'and tomorrow is a new day');
let w = newState();
for (let i = 0; i < 9; i++){ const k = Object.keys(SOURCES)[i % 6]; w = earn(w, k, `2026-12-${String(10 + i).padStart(2, '0')}`, i).state; }
ok(w.wallet.length === WALLET_CAP && canEarn(w, 'food', '2026-12-30').why === 'full', `the wallet holds ${WALLET_CAP}`);

// a card's prize is fixed when earned
const c0 = s.wallet[0];
ok(c0.prize && c0.source === 'food' && c0.day === day, 'a card carries its prize, source and day');
ok(JSON.stringify(earn(newState(), 'food', day, 42).card.prize) === JSON.stringify(earn(newState(), 'food', day, 42).card.prize), 'the same seed gives the same prize');

// odds over many draws
const tally = { coins: 0, trophy: 0, skin: 0, legendary: 0 };
const N = 40000;
for (let i = 0; i < N; i++){ const p = drawPrize({ owned: {}, sinceRare: 0 }, i * 7919 + 13); tally[p.kind]++; if (p.rarity === 'legendary') tally.legendary++; }
ok(Math.abs(tally.coins / N - .74) < .015, `coins ~74% (${(tally.coins / N * 100).toFixed(1)}%)`);
ok(Math.abs(tally.trophy / N - .16) < .012, `trophies ~16% (${(tally.trophy / N * 100).toFixed(1)}%)`);
ok(Math.abs(tally.skin / N - .10) < .01, `skins ~10% (${(tally.skin / N * 100).toFixed(1)}%)`);
ok(tally.legendary / N > .008 && tally.legendary / N < .022, `legendary ~1.5% (${(tally.legendary / N * 100).toFixed(2)}%)`);

// pity
let pityHits = 0;
for (let i = 0; i < 2000; i++) if (drawPrize({ owned: {}, sinceRare: PITY - 1 }, i * 104729 + 7).kind === 'skin') pityHits++;
ok(pityHits === 2000, `the ${PITY}th card without a rare is always a rare (${pityHits}/2000)`);

// claim
const card = { id: 'x1', source: 'food', day, prize: { kind: 'skin', rarity: 'rare', skin: 'teal' } };
let st = { ...newState(), wallet: [card] };
r = claim(st, 'x1');
ok(r.card && r.state.wallet.length === 0 && r.state.owned.teal, 'claiming a skin puts it in the collection and empties the wallet slot');
ok(owns(r.state, 'teal') && !owns(r.state, 'clay') && owns(r.state, 'paper'), 'owning: won skins only once won, standard skins always');
ok(claim(r.state, 'x1').card === null, 'a card cannot be claimed twice');
st = claim({ ...newState(), wallet: [{ id: 'y', prize: { kind: 'coins', rarity: 'common', coins: 20 } }] }, 'y').state;
ok(st.coins === 20, 'coins add up');
st = claim({ ...newState(), trophies: { kettle: 1 }, wallet: [{ id: 't', prize: { kind: 'trophy', trophy: 'kettle', coins: 25 } }] }, 't').state;
ok(st.trophies.kettle === 2 && st.coins === 25, 'a double trophy counts and pays out');

// everything owned: rare and legendary fall back to coins
const all = Object.fromEntries([...RARE_SKINS, ...LEGENDARY_SKINS].map(k => [k, {}]));
let skins = 0; for (let i = 0; i < 3000; i++) if (drawPrize({ owned: all, sinceRare: 0 }, i * 31 + 1).kind === 'skin') skins++;
ok(skins === 0, 'with every skin owned, no skin is drawn again');

// buying
ok(buy({ ...newState(), coins: 100 }, 'teal').why === 'coins', 'not enough coins, not bought');
r = buy({ ...newState(), coins: PRICE.rare + 5 }, 'teal');
ok(r.ok && r.state.coins === 5 && r.state.owned.teal, 'a rare costs ' + PRICE.rare);
ok(buy(r.state, 'teal').why === 'owned', 'cannot buy twice');
ok(buy({ ...newState(), coins: 9999 }, 'paper').why === 'free', 'standard skins are free');
ok(rarityOf('luminous') === 'legendary' && rarityOf('clay') === 'rare' && rarityOf('lichen') === 'standard', 'rarity tiers');
done('scratch');
