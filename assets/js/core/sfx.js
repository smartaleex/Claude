/* ============================================================
   sfx.js — small sounds, synthesised on the spot (no audio files).

   The scratch is filtered noise whose loudness follows how fast your
   finger moves; the reveal is a short chime, brighter for rarer
   prizes. Web Audio only starts after a touch, and on an iPhone it
   follows the silent switch, which is the right behaviour here.
   ============================================================ */

let ctx = null, noise = null, scratchGain = null, enabled = true;

export const setSound = on => { enabled = !!on; if (!on) scratchStop(); };

function ac(){
  if (!enabled) return null;
  try{
    if (!ctx){
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});   // Safari refuses outside a tap; a refusal is not an error
    return ctx;
  }catch{ return null; }
}

function noiseBuffer(c){
  const b = c.createBuffer(1, c.sampleRate * 1, c.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}

/** Start the scratch bed (silent until scratchLevel raises it). Call from a touch. */
export function scratchStart(){
  const c = ac(); if (!c || noise) return;
  const src = c.createBufferSource(); src.buffer = noiseBuffer(c); src.loop = true;
  const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1800;
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 4200; bp.Q.value = 0.7;
  scratchGain = c.createGain(); scratchGain.gain.value = 0;
  src.connect(hp).connect(bp).connect(scratchGain).connect(c.destination);
  src.start(); noise = src;
}
/** 0..1 from finger speed. */
export function scratchLevel(v){
  if (!scratchGain || !ctx) return;
  scratchGain.gain.setTargetAtTime(Math.min(0.22, v * 0.22), ctx.currentTime, 0.03);
}
export function scratchStop(){
  try{ scratchGain?.gain.setTargetAtTime(0, ctx.currentTime, 0.05); noise?.stop(ctx.currentTime + 0.2); }catch{}
  noise = null; scratchGain = null;
}

/** A short arpeggio. tier: 'common' | 'uncommon' | 'rare' | 'legendary'. */
export function chime(tier = 'common'){
  const c = ac(); if (!c) return;
  const sets = {
    common:    [659, 988],
    uncommon:  [523, 659, 988],
    rare:      [523, 659, 784, 1047, 1319],
    legendary: [392, 523, 659, 784, 1047, 1319, 1568, 2093],
  };
  const notes = sets[tier] || sets.common, t0 = c.currentTime + 0.02, step = tier === 'legendary' ? 0.07 : 0.085;
  notes.forEach((f, i) => {
    const o = c.createOscillator(), g = c.createGain();
    o.type = i % 2 ? 'triangle' : 'sine'; o.frequency.value = f;
    const t = t0 + i * step;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.12, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + (tier === 'legendary' ? 1.4 : 0.7));
    o.connect(g).connect(c.destination); o.start(t); o.stop(t + 1.5);
  });
}

/** A tiny tick, for the moment a card appears. */
export function tick(){
  const c = ac(); if (!c) return;
  const o = c.createOscillator(), g = c.createGain(), t = c.currentTime;
  o.frequency.value = 1400; o.type = 'square';
  g.gain.setValueAtTime(0.05, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
  o.connect(g).connect(c.destination); o.start(t); o.stop(t + 0.06);
}
