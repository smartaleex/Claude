/* ============================================================
   Fuel: scan a barcode.

   Live camera scan, with the browser's own BarcodeDetector where there
   is one and the bundled ZXing decoder (assets/vendor) everywhere else,
   iPhone Safari included. Then, in order: your foods, Open Food Facts,
   and if neither knows it, a photo of the nutrition panel, read by the
   AI and saved under that barcode. Either way it ends in the food sheet
   to log by weight, and it is in your foods from then on.
   ============================================================ */

import { ask, fileToImage } from '../core/ai.js';
import { esc, openSheet, closeSheet, bindActions, toast } from '../core/ui.js';
import { eanValid, offToFood, panelToFood } from '../core/foodlib.js';
import { foods, saveFood, openFood } from './fuel-foods.js';

const OFF = code => `https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=product_name,generic_name,brands,quantity,serving_size,serving_quantity,nutriments`;
const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];

let stopFn = null;
function stopScan(){ try{ stopFn?.(); }catch{ /* already stopped */ } stopFn = null; }

let zx = null;
function loadZXing(){
  if (window.ZXing) return Promise.resolve(window.ZXing);
  return zx || (zx = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = './assets/vendor/zxing.min.js';
    s.onload = () => window.ZXing ? res(window.ZXing) : rej(new Error('Scanner did not load.'));
    s.onerror = () => { zx = null; rej(new Error('Scanner could not load. Are you offline?')); };
    document.head.appendChild(s);
  }));
}
const zxHints = Z => new Map([[Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.EAN_8, Z.BarcodeFormat.UPC_A, Z.BarcodeFormat.UPC_E]]]);

const say = t => { const m = document.getElementById('sc-msg'); if (m) m.textContent = t; };

export function openScanner(){
  openSheet(`
    <h2>Scan a barcode</h2>
    <p class="sub">Products found are saved to your foods, so next time they are one tap.</p>
    <div class="scan-box"><video id="sc-v" playsinline muted autoplay></video><i class="scan-line"></i></div>
    <div id="sc-msg" class="tiny muted" style="margin-top:10px;min-height:18px">Starting the camera…</div>
    <div class="row" style="margin-top:10px">
      <input class="input grow" id="sc-code" inputmode="numeric" autocomplete="off" placeholder="Or type the numbers">
      <button class="btn btn-plain btn-sm" data-act="sccode">Look up</button>
    </div>
    <button class="btn btn-plain btn-sm block" style="margin-top:9px" data-act="scphoto">Use a photo of the barcode</button>
    <button class="btn btn-ghost block" data-act="scclose">Close</button>`, { onClose: stopScan });
  bindActions(document.querySelector('.sheet'), {
    sccode: () => {
      const c = (document.getElementById('sc-code').value || '').replace(/\D/g, '');
      if (!eanValid(c)){ say('Those numbers are not a valid barcode. Check the digits under the bars.'); return; }
      found(c);
    },
    scphoto: () => pickImage(fromPhoto),
    scclose: () => { stopScan(); closeSheet(); },
  });
  startCamera();
}

async function startCamera(){
  const v = document.getElementById('sc-v');
  if (!navigator.mediaDevices?.getUserMedia){ say('No live camera here. Use a photo of the barcode or type the numbers.'); return; }
  const constraints = { video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false };
  try{
    const native = 'BarcodeDetector' in window && (await window.BarcodeDetector.getSupportedFormats?.() || []).includes('ean_13');
    if (native){
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      v.srcObject = stream; await v.play().catch(() => {});
      const det = new window.BarcodeDetector({ formats: FORMATS });
      let live = true;
      stopFn = () => { live = false; stream.getTracks().forEach(t => t.stop()); };
      const tick = async () => {
        if (!live) return;
        try{
          const hit = (await det.detect(v)).find(r => eanValid(r.rawValue));
          if (hit){ found(hit.rawValue); return; }
        }catch{ /* frame not ready */ }
        setTimeout(tick, 160);
      };
      tick();
    } else {
      const Z = await loadZXing();
      const reader = new Z.BrowserMultiFormatReader(zxHints(Z), 200);
      stopFn = () => reader.reset();
      await reader.decodeFromConstraints(constraints, v, res => {
        const t = res?.getText?.();
        if (t && eanValid(t)) found(t);
      });
    }
    say('Hold the barcode flat and steady, about a hand’s length away.');
  }catch(e){
    say(/denied|NotAllowed/i.test(e?.name + e?.message)
      ? 'Camera access is off for Alex HQ. Use a photo of the barcode, or type the numbers.'
      : `The camera did not start (${e?.message || 'unknown'}). Use a photo or type the numbers.`);
  }
}

function pickImage(then){
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'image/*'; inp.setAttribute('capture', 'environment');
  inp.onchange = async () => { const f = inp.files?.[0]; if (f) then(await fileToImage(f, 1600)); };
  inp.click();
}

/* A still photo: ZXing first; if the bars will not read, the AI reads the printed digits. */
async function fromPhoto(img){
  say('Reading the barcode…');
  try{
    const Z = await loadZXing();
    const t = (await new Z.BrowserMultiFormatReader(zxHints(Z)).decodeFromImageUrl(img.url)).getText();
    if (eanValid(t)) return found(t);
  }catch{ /* fall through to the digits */ }
  try{
    const r = await ask({ images: [img], maxTokens: 200, offline: () => null,
      prompt: 'Read the barcode number printed under the bars in this photo. Reply with ONLY JSON: {"barcode":"digits or empty"}' });
    const c = String(r.data?.barcode || '').replace(/\D/g, '');
    if (eanValid(c)) return found(c);
  }catch{ /* no AI */ }
  say('Could not read that barcode. Try closer, or type the numbers.');
}

let busy = false;
async function found(code){
  if (busy) return;
  busy = true; stopScan();
  try{ await lookup(code); } finally { busy = false; }
}

/** Your foods, then Open Food Facts (EAN-13 and the UPC form), then the panel. */
export async function lookup(code){
  const alt = code.length === 12 ? '0' + code : code.length === 13 && code.startsWith('0') ? code.slice(1) : null;
  const mine = foods().find(f => f.barcode === code || (alt && f.barcode === alt));
  if (mine){ toast('In your foods'); openFood(mine.id); return; }
  say(`Found ${code}. Looking it up…`);
  for (const c of [code, alt].filter(Boolean)){
    try{
      const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 8000);
      const res = await fetch(OFF(c), { signal: ctl.signal }); clearTimeout(to);
      const food = res.ok ? offToFood(await res.json(), code) : null;
      if (food){ const { food: f } = saveFood(food); toast('Saved to your foods'); openFood(f.id); return; }
    }catch{ /* offline or slow: fall through */ }
  }
  unknown(code);
}

function unknown(code){
  openSheet(`
    <h2>Not in the database yet</h2>
    <p class="sub">Barcode ${esc(code)} is not on Open Food Facts, or has no nutrition numbers there.
      Photograph the nutrition panel and it is saved under this barcode, so the next scan is instant.</p>
    <div id="sc-msg" class="tiny muted" style="min-height:18px"></div>
    <button class="btn btn-primary block" data-act="scpanel">Photograph the nutrition panel</button>
    <button class="btn btn-ghost block" data-act="scclose">Not now</button>`);
  bindActions(document.querySelector('.sheet'), {
    scpanel: () => pickImage(img => readPanel(img, code)),
    scclose: closeSheet,
  });
}

async function readPanel(img, code){
  say('Reading the panel…');
  try{
    const r = await ask({ images: [img], maxTokens: 600, offline: () => null, prompt:
`Read the Australian nutrition information panel in this photo.
Use the per 100 g (or per 100 mL) column. Energy in kJ: kcal = kJ / 4.184.
Name: the product name on the pack if visible, else a short description.
Reply with ONLY JSON: {"name":"","brand":null,"unit":"g or ml","per100":{"kcal":0,"p":0,"c":0,"f":0},"serve_g":null,"serve_label":""}` });
    const food = panelToFood({ ...r.data, barcode: code });
    if (!food) throw new Error('The panel numbers were not readable.');
    const { food: f } = saveFood({ ...food, barcode: code });
    toast('Saved to your foods'); openFood(f.id);
  }catch(e){
    say(`${e.message || 'That did not work.'} Try a sharper, straight-on photo of the panel.`);
  }
}
