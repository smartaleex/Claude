/* Backup and restore as a person does it: make the file (with photos), save it
   through the share sheet or a download, wipe the phone, pick the file, restore. */
import { launch, open, go, ok, done, OUT, dayKey, PNG } from '../lib.mjs';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
mkdirSync(OUT, { recursive: true });

const { b, p, errs, url } = await launch({ acceptDownloads: true });
await open(p, url, { 'alexhq:day': { mood: { [dayKey(0)]: { m: 2, e: 1 } }, done: {}, sleep: {} } });
// a progress photo in IndexedDB
await p.evaluate(async b64 => {
  const m = await import('./assets/js/core/photos.js');
  const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  await m.addPhoto('physique', new Blob([bytes], { type: 'image/png' }), { note: 'front' });
}, PNG.toString('base64'));
// a change in the last moment, not yet written to storage
await p.evaluate(async () => { const s = await import('./assets/js/core/store.js'); const d = new s.Slice('day', {}); await d.load(); d.update(x => { x.mood['2026-01-02'] = { m: 1, e: 1 }; }); });

// make it
await go(p, 'home');
await p.click('[data-act="settings"]'); await p.waitForTimeout(500);
await p.click('.sheet.on [data-act="export"]'); await p.waitForTimeout(900);
const txt = await p.textContent('.sheet.on');
ok(/Backup ready/.test(txt), 'Download a backup builds the file first and says it is ready');
ok(/1 photo/.test(txt), 'photos are in it');
ok(!(await p.$('.sheet.on [data-act="share"]')), 'no share button where the browser cannot share files');
const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.sheet.on [data-act="dl"]')]);
const file = `${OUT}/backup-test.json`;
await dl.saveAs(file);
const data = JSON.parse(readFileSync(file, 'utf8'));
ok(data._app === 'Alex HQ' && data.day.mood[dayKey(0)].m === 2, 'the downloaded file holds the data');
ok(data.day.mood['2026-01-02']?.m === 1, 'including a change made a moment before');
ok(data._photos?.length === 1 && data._photos[0].data && data._photos[0].note === 'front', 'and the photo itself');
await p.click('.sheet.on [data-act="close"]').catch(() => {});

// lose everything
await p.goto(url + 'manifest.webmanifest');   // same origin, app closed
await p.evaluate(async () => { localStorage.clear(); await new Promise(r => { const q = indexedDB.deleteDatabase('alexhq-photos'); q.onsuccess = q.onerror = q.onblocked = r; }); });
await p.goto(url + 'index.html', { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(1000);
ok(!(await p.evaluate(() => localStorage.getItem('alexhq:day'))), 'wiped');

// restore it, as a file that lost its .json type on the way (Mail, Files)
const plain = `${OUT}/backup-test.txt`; writeFileSync(plain, readFileSync(file));
await p.click('[data-act="settings"]'); await p.waitForTimeout(500);
const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.click('.sheet.on [data-act="import"]')]);
ok(/json/.test(await chooser.element().getAttribute('accept')) && /text\/plain/.test(await chooser.element().getAttribute('accept')), 'the picker accepts a backup whatever type it came back as');
ok(await chooser.element().evaluate(e => document.body.contains(e)), 'the file input is in the page while picking (iOS drops it otherwise)');
await chooser.setFiles(plain); await p.waitForTimeout(600);
ok(/Restore this backup/.test(await p.textContent('.sheet.on')), 'it asks before replacing anything');
// something tries to write the old state while restoring
await p.evaluate(async () => { const s = await import('./assets/js/core/store.js'); const d = new s.Slice('day', { mood: {} }); await d.load(); d.update(x => { x.mood = { stale: 1 }; }); });
await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded' }), p.click('.sheet.on [data-act="go"]')]);
await p.waitForTimeout(1200);
const day = await p.evaluate(() => JSON.parse(localStorage.getItem('alexhq:day') || '{}'));
ok(day.mood?.[dayKey(0)]?.m === 2 && !day.mood.stale, 'restored, and nothing from before the restore wrote over it');
const n = await p.evaluate(async () => (await (await import('./assets/js/core/photos.js')).listPhotos('physique')).length);
ok(n === 1, 'the photo is back');

// a file that is not a backup
await p.click('[data-act="settings"]'); await p.waitForTimeout(500);
const bad = `${OUT}/not-backup.json`; writeFileSync(bad, '{"hello":1}');
const [ch2] = await Promise.all([p.waitForEvent('filechooser'), p.click('.sheet.on [data-act="import"]')]);
await ch2.setFiles(bad); await p.waitForTimeout(500);
ok(/not an Alex HQ backup/.test(await p.textContent('.toast')), 'a stranger file is refused, by name');
ok(errs.length === 0, 'no js errors ' + (errs[0] || ''));
await b.close();

// Safari: the share sheet, opened from a fresh tap
const s2 = await launch();
await s2.p.addInitScript(() => {
  window.__shared = null;
  navigator.canShare = o => !!o?.files?.length;
  navigator.share = async o => { if (!navigator.userActivation?.isActive) throw new DOMException('no activation', 'NotAllowedError'); window.__shared = o.files[0].name; };
});
await open(s2.p, s2.url, { 'alexhq:day': { mood: {}, done: {} } });
await s2.p.click('[data-act="settings"]'); await s2.p.waitForTimeout(500);
await s2.p.click('.sheet.on [data-act="export"]'); await s2.p.waitForTimeout(2500);   // longer than a tap's activation lasts
await s2.p.click('.sheet.on [data-act="share"]'); await s2.p.waitForTimeout(400);
ok(/^alex-hq-backup-\d{4}-\d{2}-\d{2}\.json$/.test(await s2.p.evaluate(() => window.__shared) || ''), 'Save to Files opens the share sheet with the file, from its own tap');
ok(s2.errs.length === 0, 'no js errors ' + (s2.errs[0] || ''));
await s2.b.close();
done('backup');
