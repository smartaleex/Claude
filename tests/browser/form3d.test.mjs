/* The exercise sheet shows a rendered 3D figure doing the rep, and falls back to
   the flat diagram where the phone cannot draw 3D. */
import { launch, open, go, ok, done, forgeSeed } from '../lib.mjs';

{
  const { b, p, errs, url } = await launch();
  await open(p, url, forgeSeed());
  await go(p, 'forge', 600);
  await p.evaluate(async () => (await import('./assets/js/apps/forge/form-sheet.js')).openForm('Bayesian cable curl', 'Bayesian cable curl', null));
  await p.waitForTimeout(1500);
  ok(!!(await p.$('.sheet.on #form3d canvas')), 'a rendered figure, not the stick diagram');
  ok(!(await p.$('.sheet.on #form3d svg')), 'the flat diagram is gone once it is ready');
  ok(/Drag to turn it/.test(await p.textContent('#form-cap')), 'says it can be turned');
  // it moves: two frames differ
  const shot = () => p.locator('#form3d').screenshot();
  const a = await shot(); await p.waitForTimeout(600); const c = await shot();
  ok(Buffer.compare(a, c) !== 0, 'it is animating');
  // drag to turn
  const box = await p.locator('#form3d canvas').boundingBox();
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await p.mouse.down();
  await p.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2, { steps: 6 }); await p.mouse.up();
  ok(errs.length === 0, 'no errors while turning ' + (errs[0] || ''));
  await p.click('.sheet.on [data-act="close"]'); await p.waitForTimeout(500);
  ok(!(await p.$('#form3d canvas')), 'closing the sheet removes it (and its graphics memory)');
  // open and close a few in a row: no leaks of WebGL contexts into errors
  for (const n of ['Face pull', 'Leg press', 'Wide-grip lat pulldown', 'Hip thrust (barbell or bench)', 'Pec deck fly']){
    await p.evaluate(async n => (await import('./assets/js/apps/forge/form-sheet.js')).openForm(n, n, null), n);
    await p.waitForTimeout(500);
    await p.evaluate(async () => (await import('./assets/js/core/ui.js')).closeSheet());
    await p.waitForTimeout(250);
  }
  ok(errs.length === 0, 'opening several in a row stays clean ' + (errs[0] || ''));
  await b.close();
}
{
  // no WebGL: the flat diagram stays, and still moves
  const { b, p, errs, url } = await launch();
  await p.addInitScript(() => {
    const g = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(t, ...r){ return /webgl/.test(t) ? null : g.call(this, t, ...r); };
  });
  await open(p, url, forgeSeed());
  await go(p, 'forge', 600);
  await p.evaluate(async () => (await import('./assets/js/apps/forge/form-sheet.js')).openForm('Incline DB curl', 'Incline DB curl', null));
  await p.waitForTimeout(1200);
  ok(!!(await p.$('.sheet.on #form3d svg')) && !(await p.$('.sheet.on #form3d canvas')), 'without 3D the flat diagram stays');
  ok(/Faint figure/.test(await p.textContent('#form-cap')), 'with its own caption');
  ok(errs.length === 0, 'no errors without 3D ' + (errs[0] || ''));
  await b.close();
}
done('form 3d');
