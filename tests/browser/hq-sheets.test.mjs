/* Day's sheets opened from HQ (the sleep and mood check-ins) used to redraw Day after
   saving: into nothing on a fresh open ("Something went wrong"), or over HQ if Day had
   been visited earlier. Saving from HQ now refreshes HQ and nothing else. */
import { launch, open, go, ok, done } from '../lib.mjs';

for (const visitedDay of [false, true]){
  const { b, p, errs, url } = await launch();
  await open(p, url);
  const toasts = [];
  await p.exposeFunction('__toast', t => toasts.push(t));
  await p.evaluate(() => new MutationObserver(() => { const t = document.querySelector('.toast')?.textContent; if (t) window.__toast(t); }).observe(document.body, { subtree: true, childList: true, characterData: true }));
  if (visitedDay){ await go(p, 'day'); await go(p, 'home'); }
  const tag = visitedDay ? ' (after visiting Day)' : ' (fresh open)';
  for (const what of ['sleep', 'mood']){
    await p.evaluate(w => import('./assets/js/apps/day.js').then(m => m.openFromHome(w)), what); await p.waitForTimeout(450);
    await p.click(`.sheet.on [data-act="${what === 'sleep' ? 'q' : 'mo'}"]`);
    if (what === 'mood') await p.click('.sheet.on [data-act="en"]');
    await p.click('.sheet.on [data-act="save"]'); await p.waitForTimeout(500);
    ok(await p.evaluate(() => document.documentElement.dataset.app) === 'home' && !!(await p.$('[data-act="settings"]')) && !(await p.$('.seg.sticky')), `saving ${what} from HQ keeps HQ on screen${tag}`);
  }
  ok(!toasts.some(t => /went wrong|did not go through/.test(t)), 'no error toast' + tag + ': ' + toasts.join(' / '));
  ok(errs.length === 0, 'no js errors' + tag + ' ' + (errs[0] || ''));
  await b.close();
}
done('hq-sheets');
