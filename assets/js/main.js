/* ============================================================
   Alex HQ: boot. The app shell lives in ./shell/ (registry of tools,
   router, home, more, settings); each tool is in ./apps/. This file only
   wires them together and starts the app.
   ============================================================ */

import { initAI, setGroqKey, testGroq } from './core/ai.js';
import { registerScreens, navigate, currentApp } from './shell/router.js';
import { homeScreen, pushGlance } from './shell/home.js';
import { onAnyChange } from './core/store.js';
import { moreScreen } from './shell/more.js';
import { applyStoredLook, checkSkin } from './shell/look.js';
import { loadScratch } from './shell/scratchies.js';
import { registerWorker } from './shell/worker.js';
import { watchAutoBackup } from './shell/backup.js';
import { syncMedReminders } from './apps/day-meds.js';
import { toast } from './core/ui.js';

(async function boot(){
  applyStoredLook();
  registerScreens({ home: homeScreen, more: moreScreen });

  await loadScratch().then(checkSkin).catch(() => {});
  await initAI();
  const groqLink = takeGroqLink();
  await navigate(location.hash.slice(1) || 'home');
  if (groqLink) groqLink();

  // Tell the boot watchdog in index.html we made it.
  window.__booted?.();

  /* After boot, an uncaught error should not leave a silent, half-working
     screen. Say so once in a while; the data is untouched. */
  let lastSnag = 0;
  const snag = () => { if (Date.now() - lastSnag > 8000){ lastSnag = Date.now(); toast('Something went wrong. Your data is saved.'); } };
  window.addEventListener('error', e => { console.error(e.error || e.message); snag(); });
  window.addEventListener('unhandledrejection', e => { console.error(e.reason); snag(); });

  // A scratchie earned, scratched or switched off: HQ's card shows the new count.
  let scT = 0;
  const refreshHQ = () => {
    clearTimeout(scT);
    scT = setTimeout(() => { if (currentApp() === 'home') navigate('home', { keepScroll:true }); }, 60);
  };
  window.addEventListener('scratch:changed', refreshHQ);
  window.addEventListener('hq:refresh', refreshHQ);   // a tool's sheet saved from HQ

  // iPhone app: keep the home-screen widget in step with every change, and once more on the way out.
  if (window.__NATIVE__){
    let t = 0;
    const push = () => pushGlance().catch(() => {});
    onAnyChange(() => { clearTimeout(t); t = setTimeout(push, 1200); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') push(); });
    window.addEventListener('native-active', push);
  }

  registerWorker();
  watchAutoBackup();     // iPhone app only: a daily copy to the Files app
  syncMedReminders();    // iPhone app only: keep the phone's reminders in step with the schedule
})();

/* A set-up link (…/index.html#groq=gsk_…) puts a Groq key in this browser in one tap.
   The key is taken out of the address straight away and never reaches a server: the
   part after # is not sent. Then the key is tested and the result shown. */
function takeGroqLink(){
  const m = /^#groq=([\w-]{20,})$/.exec(location.hash);
  if (!m) return null;
  setGroqKey(m[1]);
  history.replaceState(null, '', location.pathname + location.search);
  return async () => {
    toast('Groq key added. Testing…');
    const r = await testGroq(m[1]);
    if (r.ok) toast(`Groq is working ✓ ${r.model.split('/').pop()} in ${(r.ms / 1000).toFixed(1)}s`);
    else { toast('Groq: ' + r.message); import('./shell/ai-setup.js').then(x => x.openAISetup()).catch(() => {}); }
  };
}
