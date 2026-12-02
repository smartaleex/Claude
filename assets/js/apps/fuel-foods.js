/* ============================================================
   Fuel: your foods.

   A library that fills itself. Panels the AI reads, barcodes found on
   Open Food Facts and numbers you correct are saved here as per-100g
   (or per-100ml) values, and used exactly the next time. Matches show
   under the description as you type; tap one and log it by weight.
   Pure logic lives in core/foodlib.js.
   ============================================================ */

import { Slice } from '../core/store.js';
import { esc, num, openSheet, closeSheet, bindActions, toast, haptic } from '../core/ui.js';
import { scale, searchFoods, matchFoods, upsertFood, parseAmount, per100From, SOURCE_TEXT } from '../core/foodlib.js';

export const foodlib = new Slice('foodlib', { foods: [] });
export const foods = () => foodlib.get()?.foods || [];

/* fuel.js hands over how to log and what to do after: { log(items, source), after() } */
let ctx = { log(){}, after(){} };
export function initFoods(c){ ctx = c; return foodlib.load(); }

/** Add or refresh a food. Returns { food, added }. */
export function saveFood(entry){
  let out = null;
  foodlib.update(s => { const r = upsertFood(s.foods || [], entry); s.foods = r.list; out = r; });
  return out;
}
export const foodById = id => foods().find(f => f.id === id) || null;
export function bumpUse(id){
  foodlib.update(s => { const f = (s.foods || []).find(x => x.id === id); if (f){ f.uses = (f.uses || 0) + 1; f.at = Date.now(); } });
}

export const fullName = f => f.brand && !f.name.toLowerCase().includes(f.brand.toLowerCase()) ? `${f.brand} ${f.name}` : f.name;
const per = f => `per 100${f.unit}`;
const macroLine = m => `${num(m.kcal)} kcal · P ${num(m.p)} · C ${num(m.c)} · F ${num(m.f)}`;

/* ---------------- matches under the description ---------------- */
export const matchesFor = text => matchFoods(foods(), text, { limit: 3, min: 0.6 });   // a suggestion you confirm, so looser than an exact match

export function matchChipsHTML(text){
  const m = text && text.trim().length > 2 ? matchesFor(text) : [];
  if (!m.length) return '';
  return `<div class="tiny muted" style="margin:10px 0 6px">From your foods, exact numbers:</div>
    <div class="chips">${m.map(f => `<button class="chip" data-act="foodopen" data-id="${f.id}" style="font-size:13px;padding:8px 12px">
      ${esc(fullName(f))}<span class="muted" style="font-weight:500"> · ${num(f.per100.kcal)}/100${f.unit}</span></button>`).join('')}</div>`;
}

/* ---------------- the library ---------------- */
function listHTML(q){
  const list = searchFoods(foods(), q);
  if (!list.length) return `<div class="empty" style="padding:26px 10px">${foods().length
    ? 'Nothing matches that.'
    : 'Nothing saved yet. Photograph a nutrition panel or scan a barcode and it lands here, exact, for next time.'}</div>`;
  return list.map(f => `
    <button class="card tight sunk swap-row" data-act="foodopen" data-id="${f.id}" style="width:100%;text-align:left;margin-bottom:8px">
      <div class="grow" style="min-width:0">
        <b style="font-size:14.5px">${esc(fullName(f))}</b>
        <div class="tiny muted" style="margin-top:3px">${macroLine(f.per100)} ${per(f)}</div>
      </div>
      <span class="badge neutral" style="flex:none">${esc(SOURCE_TEXT[f.source] || 'Saved')}</span>
    </button>`).join('');
}

export function openLibrary(q = ''){
  openSheet(`
    <h2>Your foods</h2>
    <p class="sub">Saved from labels, barcodes and your corrections. These numbers are used exactly; only the amount is estimated.</p>
    <input class="input" id="fl-q" placeholder="Search by name, brand or barcode" value="${esc(q)}" autocomplete="off">
    <div id="fl-list" style="margin-top:12px">${listHTML(q)}</div>
    <button class="btn btn-ghost block" data-act="close">Close</button>`);
  const sheet = document.querySelector('.sheet');
  const inp = sheet.querySelector('#fl-q');
  inp.addEventListener('input', () => { sheet.querySelector('#fl-list').innerHTML = listHTML(inp.value); });
  bindActions(sheet, { foodopen: d => openFood(d.id), close: closeSheet });
}

/* ---------------- one food: log it by weight, or fix it ---------------- */
export function openFood(id, typed = ''){
  const f = foodById(id);
  if (!f) return;
  const guess = parseAmount(typed, f) || f.serve?.g || 100;
  const chips = [...(f.serve ? [[f.serve.g, `1 serve (${f.serve.label})`], [f.serve.g * 2, '2 serves']] : []), [100, `100${f.unit}`]];
  openSheet(`
    <h2>${esc(fullName(f))}</h2>
    <p class="sub">${macroLine(f.per100)} ${per(f)}<br><span class="badge neutral" style="margin-top:6px">${esc(SOURCE_TEXT[f.source] || 'Saved')}</span>
      ${f.barcode ? `<span class="tiny muted"> · ${esc(f.barcode)}</span>` : ''}</p>
    <label class="label">How much (${f.unit})</label>
    <input class="input" id="fl-amt" type="number" inputmode="decimal" value="${guess}">
    <div class="chips" style="margin-top:9px">${chips.map(([g, l]) => `<button class="chip" data-act="foodamt" data-g="${g}" style="font-size:12.5px;padding:7px 12px">${esc(l)}</button>`).join('')}</div>
    <div class="card tight sunk" style="margin-top:12px"><b id="fl-prev" style="font-size:15px">${macroLine(scale(f.per100, guess))}</b></div>
    <button class="btn btn-primary block" style="margin-top:14px" data-act="foodlog">Log it</button>
    <details style="margin-top:14px"><summary class="tiny muted" style="cursor:pointer">Fix the numbers</summary>
      <div class="grid2" style="grid-template-columns:repeat(4,1fr);gap:7px;margin-top:10px">
        ${[['kcal', 'Kcal'], ['p', 'P'], ['c', 'C'], ['f', 'F']].map(([k, l]) => `<div><div class="label" style="font-size:10px;margin-bottom:4px">${l} / 100${f.unit}</div>
          <input class="input" style="padding:9px 6px;text-align:center" type="number" inputmode="decimal" id="fl-${k}" value="${f.per100[k]}"></div>`).join('')}
      </div>
      <label class="label" style="margin-top:10px">Serve size (${f.unit})</label>
      <input class="input" id="fl-serve" type="number" inputmode="decimal" value="${f.serve?.g || ''}" placeholder="optional">
      <div class="row" style="margin-top:10px"><button class="btn btn-plain btn-sm grow" data-act="foodsave">Save numbers</button>
        <button class="btn btn-danger btn-sm" data-act="fooddel">Delete</button></div>
    </details>
    <button class="btn btn-ghost block" data-act="foodback">All your foods</button>`);

  const sheet = document.querySelector('.sheet');
  const amt = () => +sheet.querySelector('#fl-amt').value || 0;
  const prev = () => { sheet.querySelector('#fl-prev').textContent = macroLine(scale(f.per100, amt())); };
  sheet.querySelector('#fl-amt').addEventListener('input', prev);
  bindActions(sheet, {
    foodamt: d => { sheet.querySelector('#fl-amt').value = d.g; prev(); },
    foodlog: () => {
      const a = amt();
      if (!a){ toast('Say how much'); return; }
      const m = scale(f.per100, a);
      ctx.log([{ name: fullName(f), ...m, reasoning: `${num(a)}${f.unit} at ${num(f.per100.kcal)} kcal ${per(f)}, from your foods.` }], 'Your foods');
      bumpUse(f.id);
      closeSheet(); haptic(); toast('Logged ✓'); ctx.after();
    },
    foodsave: () => {
      const v = k => +sheet.querySelector('#fl-' + k).value;
      const sg = +sheet.querySelector('#fl-serve').value;
      foodlib.update(s => {
        const x = s.foods.find(y => y.id === f.id);
        Object.assign(x, { per100: { kcal: v('kcal'), p: v('p'), c: v('c'), f: v('f') }, source: 'edited', at: Date.now(),
          serve: sg ? { g: sg, label: `${sg}${x.unit}` } : null });
      });
      toast('Saved'); openFood(f.id, String(amt()));
    },
    fooddel: () => {
      foodlib.update(s => { s.foods = s.foods.filter(y => y.id !== f.id); });
      toast('Deleted'); openLibrary();
    },
    foodback: () => openLibrary(),
  });
}

/** Learn from the review sheet: what was logged, as per-100 values for next time. */
export function learnFrom(item, m, amount){
  if (!amount) return null;
  return saveFood({ name: item.name, brand: item.brand || null, unit: item.unit === 'ml' ? 'ml' : 'g',
    per100: per100From(m, amount), source: item.libId ? 'edited' : (item.source || 'manual') });
}
