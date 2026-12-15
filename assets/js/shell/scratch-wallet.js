/* ============================================================
   Shell: your scratchies collection. Cards waiting, coins, the six
   skins you can win (or buy), the trophy shelf, how earning works,
   the odds, and the switches for sound and for scratchies as a whole.
   ============================================================ */

import { esc, haptic, toast, openSheet, closeSheet, bindActions, num } from '../core/ui.js';
import { SOURCES, TROPHIES, RARE_SKINS, LEGENDARY_SKINS, PRICE, DAILY_CAP, WALLET_CAP, oddsText, rarityOf } from '../core/scratch.js';
import { today } from '../core/store.js';
import { scratchStore, loadScratch, buySkin } from './scratchies.js';
import { SKINS, setSkin, checkSkin } from './look.js';
import { TROPHY_ICON } from './scratch-card.js';
import { setSound } from '../core/sfx.js';

const WON = [...LEGENDARY_SKINS, ...RARE_SKINS];
const nameOf = k => SKINS.find(x => x[0] === k)?.[1] || k;

function skinTile(k, s, theme){
  const owned = !!s.owned?.[k], tier = rarityOf(k), price = PRICE[tier];
  const wearing = document.documentElement.dataset.skin === k;
  const short = Math.max(0, price - (s.coins || 0));
  return `
  <div class="scw-skin ${owned ? 'owned' : 'locked'} ${tier}">
    <div class="skin-prev" data-skin="${k}" data-theme="${theme}">
      <span class="lbl">${tier === 'legendary' ? 'Legendary' : 'Rare'}${owned ? '' : ' · 🔒'}</span>
      <div class="disp" style="font-size:17px;margin-top:2px">${esc(nameOf(k))}</div>
      <div class="hero" style="padding:8px 10px;margin-top:7px"><div class="hero-num" style="font-size:20px">1,840</div>
        <div class="bar" style="margin-top:6px"><i style="width:62%"></i></div></div>
    </div>
    <div class="scw-skin-foot">
      ${owned
        ? (wearing ? `<span class="badge accent">Wearing</span>` : `<button class="btn btn-primary btn-sm" data-act="wear" data-v="${k}">Wear</button>`)
        : `<button class="btn btn-plain btn-sm" data-act="buy" data-v="${k}" ${short ? 'aria-disabled="true"' : ''}>
             <i class="sc-coin" aria-hidden="true"></i>${price}</button>
           ${short ? `<span class="tiny muted">${short} to go</span>` : ''}`}
    </div>
  </div>`;
}

function html(){
  const s = scratchStore.get(), theme = document.documentElement.dataset.theme || 'auto';
  const n = (s.wallet || []).length, earnedToday = s.earned?.[today()] || [];
  const nTrophies = Object.keys(s.trophies || {}).length;
  return `
    <h2>Scratchies</h2>
    <p class="sub">Earned for doing the things you already do. No money, no ads, fixed odds.</p>

    <div class="scw-top">
      <button class="scw-cards ${n ? 'has' : ''}" data-act="scratch" ${n ? '' : 'disabled'}>
        <span class="sc-stack ${n ? 'has' : ''}" aria-hidden="true">${[...Array(Math.min(n, 3) || 1)].map((_, i) => `<i style="--i:${i}"></i>`).join('')}</span>
        <span><b>${n || 'No'} card${n === 1 ? '' : 's'} waiting</b><small>${n ? 'Tap to scratch' : `Wallet holds ${WALLET_CAP}`}</small></span>
      </button>
      <div class="scw-coins"><i class="sc-coin" aria-hidden="true"></i><b>${num(s.coins || 0)}</b><small>coins</small></div>
    </div>

    <label class="label" style="margin-top:20px">Skins you can win</label>
    <div class="scw-skins">${WON.map(k => skinTile(k, s, theme)).join('')}</div>
    <div class="tiny muted" style="margin-top:8px;line-height:1.5">Rare ${PRICE.rare} coins, legendary ${PRICE.legendary}. Luck helps, but coins always get you there.</div>

    <label class="label" style="margin-top:20px">Trophy shelf · ${nTrophies} of ${TROPHIES.length}</label>
    <div class="scw-shelf">${TROPHIES.map(t => {
      const c = s.trophies?.[t.id] || 0;
      return `<div class="scw-trophy ${c ? 'got' : ''}" title="${esc(c ? `${t.name}. ${t.line}` : 'Not found yet')}">
        <span class="scw-ico" aria-hidden="true">${c ? TROPHY_ICON[t.id] : '?'}</span>
        <small>${c ? esc(t.name) : '???'}${c > 1 ? ` ×${c}` : ''}</small></div>`;
    }).join('')}</div>

    <label class="label" style="margin-top:20px">Today · ${earnedToday.length} of ${DAILY_CAP}</label>
    <div class="scw-earn">${Object.entries(SOURCES).map(([k, label]) =>
      `<span class="chip ${earnedToday.includes(k) ? 'on' : ''}">${earnedToday.includes(k) ? '✓ ' : ''}${esc(label)}</span>`).join('')}</div>
    <div class="tiny muted" style="margin-top:8px;line-height:1.5">One card per kind of thing, ${DAILY_CAP} a day. Odds: ${esc(oddsText())}.</div>

    <label class="label" style="margin-top:20px">Switches</label>
    <div class="stack" style="gap:8px">
      <button class="scw-row" data-act="sound"><span>Scratch sounds</span><span class="badge ${s.sound !== false ? 'accent' : ''}">${s.sound !== false ? 'On' : 'Off'}</span></button>
      <button class="scw-row" data-act="off"><span>Turn scratchies off<small>Hides them and puts your usual skin back. Nothing is deleted.</small></span><span class="badge">Off</span></button>
    </div>
    <button class="btn btn-ghost block" style="margin-top:16px" data-act="close">Done</button>`;
}

export async function openWallet(){
  await loadScratch();
  openSheet(html());
  const sheet = document.querySelector('.sheet');
  const again = () => { const y = sheet.scrollTop; openSheet(html()); document.querySelector('.sheet').scrollTop = y; };
  bindActions(sheet, {
    scratch: async () => {
      const c = (scratchStore.get().wallet || [])[0]; if (!c) return;
      closeSheet();
      const { openScratch } = await import('./scratch-card.js');
      openScratch(c.id);
    },
    wear: d => { if (setSkin(d.v)){ haptic(); toast(`Wearing ${nameOf(d.v)}`); again(); } },
    buy: d => {
      const r = buySkin(d.v);
      if (r.ok){ haptic(20); toast(`${nameOf(d.v)} is yours`); again(); }
      else if (r.why === 'coins') toast(`${r.short} more coins`);
    },
    sound: () => { scratchStore.update(s => { s.sound = s.sound === false; }); setSound(scratchStore.get().sound); haptic(6); again(); },
    off: () => { setScratchOn(false); closeSheet(); toast('Scratchies off. Back on in Settings.'); },
    close: closeSheet,
  });
}

/** The master switch, also used by Settings. Off hides everything and restores the usual skin. */
export function setScratchOn(on){
  scratchStore.update(s => { s.enabled = !!on; });
  checkSkin();
  window.dispatchEvent(new CustomEvent('scratch:changed'));
}
