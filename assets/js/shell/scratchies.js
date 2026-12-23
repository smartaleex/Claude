/* ============================================================
   Shell: scratchies. The store, earning, and the little "you earned
   one" pill that slides up from the bottom.

   Tools call earnScratch('food' | 'train' | 'meds' | 'day' | 'links' |
   'cryptic') after the thing is done. Whether a card is due, and what it
   holds, is decided by core/scratch.js. Everything here can be switched
   off in Settings, which also puts back the skin you wore before a rare
   one; nothing is deleted when it is off.
   ============================================================ */

import { Slice, today } from '../core/store.js';
import { esc, haptic } from '../core/ui.js';
import { newState, earn, claim, buy, owns, SOURCES } from '../core/scratch.js';
import { tick } from '../core/sfx.js';

export const scratchStore = new Slice('scratch', { ...newState(), enabled: true, sound: true });

export async function loadScratch(){ await scratchStore.load(); return scratchStore.get(); }
export const scratchOn = () => scratchStore.get()?.enabled !== false;
export const walletCount = () => (scratchStore.get()?.wallet || []).length;

const put = next => scratchStore.update(s => { Object.assign(s, next); });

/** Earn a card for something just done. Quietly does nothing when not due. */
export async function earnScratch(source){
  try{
    await scratchStore.load();
    if (!scratchOn() || !SOURCES[source]) return null;
    const r = earn(scratchStore.get(), source, today(), Date.now() ^ Math.floor(Math.random() * 1e9));
    if (!r.card) return null;
    put(r.state);
    showEarned(r.card);
    window.dispatchEvent(new CustomEvent('scratch:changed'));
    return r.card;
  }catch{ return null; }
}

export function claimCard(id){
  const r = claim(scratchStore.get(), id);
  if (r.card) put(r.state);
  return r.card;
}
export function buySkin(key){
  const r = buy(scratchStore.get(), key);
  if (r.ok) put(r.state);
  return r;
}
export const ownsSkin = key => owns(scratchStore.get(), key);

/* ---------------- the pill ---------------- */
let pill = null, hideT = 0;
function showEarned(card){
  if (!pill){
    pill = document.createElement('button');
    pill.className = 'sc-pill';
    pill.addEventListener('click', async () => {
      pill.classList.remove('on');
      const { openScratch } = await import('./scratch-card.js');
      openScratch(pill.dataset.id);
    });
    document.body.appendChild(pill);
  }
  pill.dataset.id = card.id;
  const n = walletCount();
  pill.innerHTML = `<i class="sc-foil-mini" aria-hidden="true"></i>
    <span><b>Scratchie earned</b><small>${esc(SOURCES[card.source])}${n > 1 ? ` · ${n} waiting` : ''}</small></span>
    <span class="sc-pill-go">Scratch</span>`;
  requestAnimationFrame(() => pill.classList.add('on'));
  haptic(6);
  if (scratchStore.get()?.sound !== false) setTimeout(tick, 120);
  clearTimeout(hideT);
  hideT = setTimeout(() => pill?.classList.remove('on'), 6500);
}

/* ---------------- HQ card ---------------- */
export async function scratchCardHTML(){
  await scratchStore.load();
  if (!scratchOn()) return '';
  const s = scratchStore.get(), n = (s.wallet || []).length;
  const skins = Object.keys(s.owned || {}).length;
  return `
  <button class="card in sc-home" data-act="sc-open" style="margin-top:12px">
    <span class="sc-stack ${n ? 'has' : ''}" aria-hidden="true">${[...Array(Math.min(n, 3) || 1)].map((_, i) => `<i style="--i:${i}"></i>`).join('')}</span>
    <span class="grow" style="min-width:0">
      <b>${n ? `${n} scratchie${n === 1 ? '' : 's'} waiting` : 'Scratchies'}</b>
      <small>${n ? 'Tap to scratch' : 'Earned by logging food, training, meds and puzzles'} · ${s.coins || 0} coins${skins ? ` · ${skins} rare skin${skins === 1 ? '' : 's'}` : ''}</small>
    </span>
  </button>`;
}
