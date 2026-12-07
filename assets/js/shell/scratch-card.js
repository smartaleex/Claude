/* ============================================================
   Shell: scratching a card.

   A full-screen layer with one card. The prize is drawn first; brushed
   foil is painted over it on a canvas, and your finger wipes the foil
   away (destination-out strokes). Flakes peel off and fall. A coarse
   grid tracks how much is cleared without reading pixels back, and at
   55% the rest dissolves and the prize lands: quiet for coins, a
   shimmer for rare, a light sweep and a cascade for legendary. Sound
   (core/sfx.js) and taps (core/ui.js haptic) follow along.

   The prize was decided when the card was earned; this only reveals it.
   It is claimed the moment it shows, so closing early loses nothing.
   ============================================================ */

import { esc, haptic, toast } from '../core/ui.js';
import { SOURCES, TROPHIES, oddsText } from '../core/scratch.js';
import { scratchStore, claimCard } from './scratchies.js';
import { setSkin, SKINS } from './look.js';
import { scratchStart, scratchLevel, scratchStop, chime, setSound } from '../core/sfx.js';
import { askTilt } from './holo.js';

export const TROPHY_ICON = { spatula: '🍳', kettle: '🏋️', thong: '🩴', sausage: '🌭', pigeon: '🐦', scroll: '📜', crown: '👑', trophy: '🏆', dice: '🎲', cactus: '🌵' };
const GRID_W = 24, GRID_H = 30, REVEAL_AT = 0.55;
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

let over = null;

export function openScratch(id){
  const s = scratchStore.get();
  const card = (s.wallet || []).find(c => c.id === id) || (s.wallet || [])[0];
  if (!card){ toast('No scratchies waiting'); return; }
  setSound(s.sound !== false);
  close();
  document.querySelector('.sc-pill')?.classList.remove('on');
  over = document.createElement('div');
  over.className = 'sc-over';
  over.innerHTML = `
    <div class="sc-top">
      <span class="tiny">${esc(SOURCES[card.source] || 'Scratchie')}</span>
      <button class="sc-x" aria-label="Close">✕</button>
    </div>
    <div class="sc-stage">
      <div class="sc-card" data-r="hidden">
        <div class="sc-prize" ${card.prize.kind === 'skin' ? `data-skin="${card.prize.skin}" data-theme="${document.documentElement.dataset.theme || 'auto'}"` : ''}>${prizeHTML(card.prize)}</div>
        <canvas class="sc-foil" aria-label="Scratch to reveal"></canvas>
        <canvas class="sc-flakes" aria-hidden="true"></canvas>
        <i class="sc-glint" aria-hidden="true"></i>
      </div>
      <div class="sc-hint">Scratch with your finger</div>
      <div class="sc-after" hidden></div>
    </div>
    <div class="sc-foot">
      <button class="sc-just tiny">Just reveal it</button>
      <div class="tiny sc-odds">${esc(oddsText())}</div>
    </div>`;
  document.body.appendChild(over);
  requestAnimationFrame(() => over.classList.add('on'));
  over.querySelector('.sc-x').addEventListener('click', close);
  over.querySelector('.sc-just').addEventListener('click', () => reveal(card));
  setupFoil(card);
}

export function close(){
  scratchStop();
  if (!over) return;
  const o = over; over = null;
  o.classList.remove('on');
  setTimeout(() => o.remove(), 260);
  window.dispatchEvent(new CustomEvent('scratch:changed'));
}

function prizeHTML(p){
  if (p.kind === 'skin'){
    const name = SKINS.find(x => x[0] === p.skin)?.[1] || p.skin;
    const theme = document.documentElement.dataset.theme || 'auto';
    return `<div class="sc-tier ${p.rarity}">${p.rarity === 'legendary' ? 'Legendary skin' : 'Rare skin'}</div>
      <div class="sc-skin skin-prev" data-skin="${p.skin}" data-theme="${theme}">
        <span class="lbl">Yours now</span>
        <div class="disp" style="font-size:20px;margin-top:2px">${esc(name)}</div>
        <div class="hero" style="padding:10px 12px;margin-top:8px"><div class="hero-num" style="font-size:26px">1,840</div>
          <div class="bar" style="margin-top:8px"><i style="width:62%"></i></div></div>
        <div style="display:flex;gap:6px;margin-top:8px"><span class="btn btn-primary btn-sm" style="padding:6px 11px;font-size:12px">Log</span><span class="chip on" style="padding:6px 10px;font-size:12px">Today</span></div>
      </div>`;
  }
  if (p.kind === 'trophy'){
    const t = TROPHIES.find(x => x.id === p.trophy) || TROPHIES[0];
    return `<div class="sc-tier uncommon">Trophy${p.coins ? ' · a double' : ''}</div>
      <div class="sc-big">${TROPHY_ICON[t.id] || '🏆'}</div>
      <div class="sc-name">${esc(t.name)}</div><div class="sc-line">${esc(t.line)}${p.coins ? ` Already had one, so +${p.coins} coins.` : ''}</div>`;
  }
  return `<div class="sc-tier ${p.rarity}">${p.rarity === 'uncommon' ? 'Big win' : 'Coins'}</div>
    <div class="sc-big sc-coins"><i class="sc-coin" aria-hidden="true"></i>+${p.coins}</div>
    <div class="sc-line">Coins add up. Any skin can be bought outright.</div>`;
}

/* ---------------- the foil ---------------- */
function paintFoil(ctx, w, h){
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, '#b9bec6'); g.addColorStop(.25, '#eef1f4'); g.addColorStop(.5, '#a7adb5');
  g.addColorStop(.72, '#e4e7eb'); g.addColorStop(1, '#9aa1aa');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  // brushed lines
  ctx.globalAlpha = .18;
  for (let y = 0; y < h; y += 2){ ctx.fillStyle = Math.random() < .5 ? '#ffffff' : '#7d848d'; ctx.fillRect(0, y, w, 1); }
  // speckle
  ctx.globalAlpha = .22;
  for (let i = 0; i < w * h / 90; i++){ ctx.fillStyle = Math.random() < .5 ? '#ffffff' : '#5f666f'; ctx.fillRect(Math.random() * w, Math.random() * h, 1.4, 1.4); }
  // tiled marks
  ctx.globalAlpha = .16; ctx.fillStyle = '#4a5058';
  ctx.font = `700 ${Math.round(w / 16)}px system-ui, sans-serif`; ctx.textAlign = 'center';
  for (let y = w / 10; y < h; y += w / 5) for (let x = (y / (w / 5)) % 2 ? w / 10 : w / 5; x < w; x += w / 5) ctx.fillText('✦', x, y);
  ctx.globalAlpha = .55; ctx.fillStyle = '#3d434b';
  ctx.font = `800 ${Math.round(w / 9)}px system-ui, sans-serif`;
  ctx.fillText('SCRATCH', w / 2, h / 2);
  ctx.font = `600 ${Math.round(w / 22)}px system-ui, sans-serif`;
  ctx.fillText('ALEX HQ · ONE CARD, ONE PRIZE', w / 2, h / 2 + w / 11);
  ctx.globalAlpha = 1;
}

function setupFoil(card){
  const box = over.querySelector('.sc-card');
  const foil = over.querySelector('.sc-foil'), flakesC = over.querySelector('.sc-flakes'), glint = over.querySelector('.sc-glint');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const rect = box.getBoundingClientRect();
  const W = Math.round(rect.width), H = Math.round(rect.height);
  for (const c of [foil, flakesC]){ c.width = W * dpr; c.height = H * dpr; }
  const ctx = foil.getContext('2d'), fx = flakesC.getContext('2d');
  ctx.scale(dpr, dpr); fx.scale(dpr, dpr);
  paintFoil(ctx, W, H);
  ctx.globalCompositeOperation = 'destination-out';
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const R = Math.max(20, W / 13);
  ctx.lineWidth = R * 2;

  const grid = new Uint8Array(GRID_W * GRID_H);
  let cleared = 0, lastTick = 0, last = null, lastT = 0, done = false, started = false;
  const flakes = [];
  let raf = 0;

  const mark = (x, y) => {
    const cw = W / GRID_W, ch = H / GRID_H;
    for (let gy = Math.max(0, Math.floor((y - R) / ch)); gy <= Math.min(GRID_H - 1, Math.floor((y + R) / ch)); gy++)
      for (let gx = Math.max(0, Math.floor((x - R) / cw)); gx <= Math.min(GRID_W - 1, Math.floor((x + R) / cw)); gx++){
        const cx = (gx + .5) * cw, cy = (gy + .5) * ch;
        if ((cx - x) ** 2 + (cy - y) ** 2 <= R * R && !grid[gy * GRID_W + gx]){ grid[gy * GRID_W + gx] = 1; cleared++; }
      }
  };
  const spawn = (x, y, n) => {
    if (reduced()) return;
    for (let i = 0; i < n && flakes.length < 220; i++) flakes.push({
      x, y, vx: (Math.random() - .5) * 3.2, vy: -Math.random() * 2.2, r: Math.random() * Math.PI, vr: (Math.random() - .5) * .4,
      s: 2 + Math.random() * 4, life: 1, c: Math.random() < .5 ? '#d9dde2' : Math.random() < .5 ? '#9ea5ae' : '#f6f7f9',
    });
    if (!raf) raf = requestAnimationFrame(step);
  };
  function step(){
    fx.clearRect(0, 0, W, H);
    for (let i = flakes.length - 1; i >= 0; i--){
      const f = flakes[i];
      f.vy += .18; f.x += f.vx; f.y += f.vy; f.r += f.vr; f.life -= .012;
      if (f.life <= 0 || f.y > H + 20){ flakes.splice(i, 1); continue; }
      fx.save(); fx.globalAlpha = Math.max(0, f.life); fx.translate(f.x, f.y); fx.rotate(f.r);
      fx.fillStyle = f.c; fx.fillRect(-f.s / 2, -f.s / 4, f.s, f.s / 2); fx.restore();
    }
    raf = flakes.length ? requestAnimationFrame(step) : 0;
  }

  const pos = e => { const r = foil.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const down = e => {
    if (done) return;
    e.preventDefault(); foil.setPointerCapture?.(e.pointerId);
    if (!started){ started = true; scratchStart(); over.querySelector('.sc-hint').classList.add('gone'); }
    last = pos(e); lastT = performance.now();
    ctx.beginPath(); ctx.arc(last.x, last.y, R, 0, Math.PI * 2); ctx.fill();
    mark(last.x, last.y); spawn(last.x, last.y, 6); haptic(4);
  };
  const move = e => {
    if (!last || done) return;
    e.preventDefault();
    const p = pos(e), t = performance.now();
    const dist = Math.hypot(p.x - last.x, p.y - last.y);
    ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke();
    const steps = Math.max(1, Math.ceil(dist / (R / 2)));
    for (let i = 1; i <= steps; i++) mark(last.x + (p.x - last.x) * i / steps, last.y + (p.y - last.y) * i / steps);
    spawn(p.x, p.y, Math.min(6, Math.ceil(dist / 6)));
    scratchLevel(Math.min(1, dist / Math.max(1, t - lastT) / 1.2));
    glint.style.setProperty('--gx', `${(p.x / W) * 100}%`); glint.style.setProperty('--gy', `${(p.y / H) * 100}%`); glint.classList.add('on');
    last = p; lastT = t;
    const frac = cleared / grid.length;
    if (frac - lastTick > .06){ lastTick = frac; haptic(4); }
    if (frac >= REVEAL_AT){ done = true; reveal(card, { x: p.x, y: p.y }); }
  };
  const up = () => { last = null; scratchLevel(0); glint.classList.remove('on'); };
  foil.addEventListener('pointerdown', down);
  foil.addEventListener('pointermove', move);
  foil.addEventListener('pointerup', up); foil.addEventListener('pointercancel', up); foil.addEventListener('pointerleave', up);
  over._spawn = spawn; over._size = { W, H };
}

/* ---------------- the reveal ---------------- */
function reveal(card, at){
  if (!over || over.classList.contains('revealed')) return;
  over.classList.add('revealed');
  scratchStop();
  const p = card.prize;
  const tier = p.kind === 'skin' ? p.rarity : p.rarity || 'common';
  const box = over.querySelector('.sc-card');
  box.dataset.r = tier;
  over.dataset.r = tier;
  claimCard(card.id);
  if (scratchStore.get()?.sound !== false) chime(tier);
  const taps = { common: [0], uncommon: [0, 90], rare: [0, 80, 180], legendary: [0, 70, 150, 260, 400, 560] }[tier] || [0];
  taps.forEach(ms => setTimeout(() => haptic(tier === 'legendary' ? 22 : 12), ms));
  const { W, H } = over._size || { W: 300, H: 380 };
  if (over._spawn){
    const n = tier === 'legendary' ? 6 : tier === 'rare' ? 4 : 2;
    for (let k = 0; k < n; k++) setTimeout(() => over?._spawn((at?.x ?? W / 2) + (Math.random() - .5) * 120, (at?.y ?? H / 2) + (Math.random() - .5) * 120, 24), k * 70);
  }
  const left = (scratchStore.get().wallet || []).length;
  const after = over.querySelector('.sc-after');
  after.hidden = false;
  after.innerHTML = `
    ${p.kind === 'skin' ? `<button class="btn btn-primary block" data-sc="wear">Wear ${esc(SKINS.find(x => x[0] === p.skin)?.[1] || 'it')} now</button>
      ${p.skin === 'luminous' ? `<button class="btn btn-plain block" style="margin-top:8px" data-sc="tilt">Let the light follow tilt</button>
        <div class="tiny" style="margin-top:8px;opacity:.8;line-height:1.5">Bonus: remove Alex HQ from your home screen and add it again from Safari while wearing it, and the icon turns Luminous too.</div>` : ''}` : ''}
    <div class="row" style="gap:8px;margin-top:10px">
      ${left ? `<button class="btn btn-plain grow" data-sc="next">Next card (${left})</button>` : ''}
      <button class="btn ${p.kind === 'skin' ? 'btn-plain' : 'btn-primary'} grow" data-sc="collection">Your collection</button>
    </div>`;
  after.addEventListener('click', async e => {
    const a = e.target.closest('[data-sc]')?.dataset.sc;
    if (a === 'wear'){ setSkin(p.skin); haptic(); toast(`Wearing ${SKINS.find(x => x[0] === p.skin)?.[1]}`); close(); }
    if (a === 'tilt'){ const ok = await askTilt(); toast(ok ? 'Tilt the phone' : 'It will follow your finger instead'); }
    if (a === 'next'){ const nxt = (scratchStore.get().wallet || [])[0]; if (nxt) openScratch(nxt.id); }
    if (a === 'collection'){ close(); const { openWallet } = await import('./scratch-wallet.js'); openWallet(); }
  });
}
