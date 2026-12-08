/* ============================================================
   Shell: the moving light on Luminous Blue.

   The skin's hero has a holographic sheen whose centre sits at
   var(--tx) var(--ty). This moves it: from the phone's tilt when
   Safari has been given motion access (it asks once, from a tap), or
   from your finger otherwise. One write per frame at most, nothing at
   all when the skin is off or the phone asks for reduced motion.
   ============================================================ */

const root = document.documentElement;
let on = false, raf = 0, tx = 30, ty = 20, tilt = false;

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function paint(){ raf = 0; root.style.setProperty('--tx', `${tx.toFixed(1)}%`); root.style.setProperty('--ty', `${ty.toFixed(1)}%`); }
const queue = () => { if (!raf) raf = requestAnimationFrame(paint); };

function onOrient(e){
  if (e.gamma == null) return;
  tilt = true;
  tx = clamp(50 + e.gamma * 1.6, 0, 100);        // left-right
  ty = clamp(50 + (e.beta - 45) * 1.3, 0, 100);  // held at a normal reading angle = middle
  queue();
}
function onPointer(e){
  if (tilt) return;
  tx = clamp(e.clientX / innerWidth * 100, 0, 100);
  ty = clamp(e.clientY / innerHeight * 100, 0, 100);
  queue();
}

/** Turn the light on or off to match the skin being worn. */
export function syncHolo(skin = root.dataset.skin){
  const want = skin === 'luminous' && !reduced();
  if (want === on) return;
  on = want;
  if (on){
    addEventListener('deviceorientation', onOrient);
    addEventListener('pointermove', onPointer, { passive: true });
    addEventListener('pointerdown', onPointer, { passive: true });
  } else {
    removeEventListener('deviceorientation', onOrient);
    removeEventListener('pointermove', onPointer);
    removeEventListener('pointerdown', onPointer);
    root.style.removeProperty('--tx'); root.style.removeProperty('--ty');
    tilt = false;
  }
}

/** Safari needs a tap to grant motion access. Resolves true when tilt will work. */
export async function askTilt(){
  try{
    const DOE = window.DeviceOrientationEvent;
    if (!DOE) return false;
    if (typeof DOE.requestPermission === 'function') return (await DOE.requestPermission()) === 'granted';
    return true;
  }catch{ return false; }
}
