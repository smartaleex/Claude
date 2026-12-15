/* ============================================================
   Shell: download and restore a backup. Everything lives on this device,
   so a file is the only copy that survives a lost phone.
   ============================================================ */

import { exportAll, importAll, today } from '../core/store.js';
import { toast, closeSheet, openSheet, bindActions, esc } from '../core/ui.js';
import { isNative, shareFile, saveBackup } from '../core/native.js';
import { exportPhotos, importPhotos } from '../core/photos.js';

/* Safari only lets a page open the share sheet straight from a tap. Building the
   file (photos included) can take a moment, which used to use up that tap, so the
   share never opened. Now: build first, then show one button whose tap goes
   straight to the share sheet (Save to Files, AirDrop, Mail). Browsers without
   file sharing get an ordinary download instead. */
let built = null;   // { file, url }

const mb = n => n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`;
const canShareFile = f => { try{ return !!navigator.canShare?.({ files: [f] }); }catch{ return false; } };

export async function buildBackup(){
  const data = await exportAll();
  try{ data._photos = await exportPhotos(); }catch{ data._photos = []; }
  const text = JSON.stringify(data);
  const name = `alex-hq-backup-${today()}.json`;
  return { data, text, name, photos: data._photos.length };
}

export async function doExport(){
  toast('Making the backup…', 1500);
  let b;
  try{ b = await buildBackup(); }
  catch(e){ console.error(e); toast('Could not read the data to back it up. Try again.'); return; }
  if (isNative()){
    // A web view cannot save a download; the share sheet offers Save to Files, AirDrop, Mail.
    if (await shareFile(b.name, b.text)) return;
  }
  if (built?.url) URL.revokeObjectURL(built.url);
  const file = new File([b.text], b.name, { type: 'application/json' });
  built = { file, url: URL.createObjectURL(file) };
  const share = canShareFile(file);
  const sheet = openSheet(`
    <h2>Backup ready</h2>
    <p class="sub">${mb(file.size)}, everything on this phone${b.photos ? ` including ${b.photos} photo${b.photos === 1 ? '' : 's'}` : ''}.</p>
    ${share ? `<button class="btn btn-primary block" data-act="share">Save to Files or send</button>
      <div class="tiny muted" style="margin-top:8px;line-height:1.5">Pick <b>Save to Files</b> and put it in iCloud Drive, so it survives losing the phone.</div>` : ''}
    <a class="btn ${share ? 'btn-plain' : 'btn-primary'} block" style="margin-top:10px" href="${built.url}" download="${esc(b.name)}" data-act="dl">Download the file</a>
    <button class="btn btn-ghost block" data-act="close">Done</button>`);
  bindActions(sheet, {
    share: async () => {
      try{ await navigator.share({ files: [built.file], title: 'Alex HQ backup' }); toast('Backup saved'); closeSheet(); }
      catch(e){ if (e?.name !== 'AbortError') toast('Sharing did not open. Use Download instead.'); }
    },
    dl: (_, el, e) => { e.preventDefault(); download(built); },
    close: closeSheet,
  });
}

function download({ url, file }){
  const a = document.createElement('a');
  a.href = url; a.download = file.name; a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => a.remove(), 0);
  toast('Backup downloaded');
}

/* iOS can drop the change event of a file input that is not in the page, so it is
   attached while the picker is open. Any file type is allowed: a backup saved
   through Files or Mail can lose its .json type and would otherwise be greyed out. */
export function doImport(){
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = '.json,application/json,text/plain,text/json';
  inp.style.cssText = 'position:fixed;left:-100px;top:0;width:1px;height:1px;opacity:0';
  document.body.appendChild(inp);
  const done = () => setTimeout(() => inp.remove(), 0);
  inp.addEventListener('cancel', done);
  inp.addEventListener('change', async () => {
    const f = inp.files?.[0];
    done();
    if (!f) return;
    let obj;
    try{ obj = JSON.parse(await f.text()); }
    catch{ toast('That file is not a backup (it is not readable JSON).'); return; }
    confirmRestore(obj);
  });
  inp.click();
}

function confirmRestore(obj){
  if (!obj || obj._app !== 'Alex HQ'){ toast('That file is not an Alex HQ backup.'); return; }
  const when = obj._exported ? new Date(obj._exported).toLocaleString('en-AU', { day:'numeric', month:'short', year:'numeric', hour:'numeric', minute:'2-digit' }) : 'an unknown date';
  const n = Array.isArray(obj._photos) ? obj._photos.length : 0;
  const sheet = openSheet(`
    <h2>Restore this backup?</h2>
    <p class="sub">Made ${esc(when)}${n ? `, with ${n} photo${n === 1 ? '' : 's'}` : ''}. It replaces what is on this phone now. Photos already here are kept.</p>
    <button class="btn btn-primary block" data-act="go">Restore</button>
    <button class="btn btn-ghost block" data-act="close">Cancel</button>`);
  bindActions(sheet, {
    go: async (_, el) => {
      el.disabled = true; el.textContent = 'Restoring…';
      try{
        await importAll(obj);
        let p = 0;
        try{ p = await importPhotos(obj._photos); }catch(e){ console.error(e); }
        closeSheet();
        toast(`Restored ✓${p ? ` (${p} photo${p === 1 ? '' : 's'})` : ''}`);
        setTimeout(() => location.reload(), 700);
      }catch(e){
        el.disabled = false; el.textContent = 'Restore';
        toast(e.message || 'Could not restore that file.');
      }
    },
    close: closeSheet,
  });
}

/* In the iPhone app a copy of everything is also saved on its own, at most once
   a day, to the app's Files folder (Files > On My iPhone > Alex HQ). That folder
   is included in an iPhone backup, so the data survives losing or resetting the
   app. Runs when the app goes to the background. */
const AUTO_KEY = 'alexhq:autoBackupAt';
const DAY = 20 * 3600 * 1000;
const WEEKDAYS = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];

export async function autoBackup(){
  if (!isNative()) return false;
  try{
    if (Date.now() - Number(localStorage.getItem(AUTO_KEY) || 0) < DAY) return false;
    const text = (await buildBackup()).text;
    await saveBackup('alex-hq-backup-latest.json', text);
    await saveBackup(`alex-hq-backup-${WEEKDAYS[new Date().getDay()]}.json`, text);   // a week of history
    localStorage.setItem(AUTO_KEY, String(Date.now()));
    return true;
  }catch{ return false; }
}

export function watchAutoBackup(){
  if (!isNative()) return;
  document.addEventListener('visibilitychange', () => { if (document.hidden) autoBackup(); });
}
