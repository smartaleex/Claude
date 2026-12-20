/* ============================================================
   Fuel: turning a photo or a description into logged food.

   Runs the method in core/food-ai.js: the AI names the components, the
   amounts and where the per-100 values came from; the app does the
   maths. The review sheet lets you change an amount and every number
   follows. Panels read off photos are saved to your foods, and so is
   anything you tick "save", so next time it is exact.
   ============================================================ */

import { ask, searchAllowed } from '../core/ai.js';
import { esc, num, openSheet, closeSheet, bindActions, toast, haptic } from '../core/ui.js';
import { mealPrompt, knownFor, resolveItems, legacyItems } from '../core/food-ai.js';
import { panelToFood, SOURCE_TEXT } from '../core/foodlib.js';
import { looksBranded, offlineMatch } from '../data/foods.js';
import { foods, saveFood, learnFrom, foodById, fullName, bumpUse } from './fuel-foods.js';

/** Ask, resolve, and save any nutrition panels. */
export async function analyseMeal({ desc, photos, meal }){
  const known = knownFor(foods(), desc);
  // Search only where the key can use it (free Gemini 3 keys cannot): the prompt then leans on references.
  const search = (looksBranded(desc) || photos.length > 0) && searchAllowed();
  const res = await ask({
    prompt: mealPrompt({ desc, meal, hasPhoto: photos.length > 0, known, search }),
    images: photos, maxTokens: 2200, search,
    offline: () => { const m = offlineMatch(desc); return m ? { items: m } : null; },
  });
  const data = res.data || {};
  const modern = (data.items || []).some(it => it && it.per100);
  const items = res.tier === 3 || !modern ? legacyItems(data.items) : resolveItems(data, foods());
  if (!items.length) throw new Error('No items came back.');

  const saved = [];
  for (const p of (Array.isArray(data.panels) ? data.panels : [])){
    const f = panelToFood(p);
    if (f) saved.push(saveFood(f).food);
  }
  // A component read off a panel that was just saved now has a home in the library.
  for (const it of items){
    if (it.libId || it.source !== 'label') continue;
    const hit = saved.find(f => f.name.toLowerCase() === it.name.toLowerCase() || it.name.toLowerCase().includes(f.name.toLowerCase()));
    if (hit){ it.libId = hit.id; it.savedNow = true; }
  }
  const label = res.tier === 3 ? 'Offline estimate' : photos.length ? 'Photo' : 'Description';
  return { items, saved, sources: res.sources || [], label, aiError: res.error || null };
}

const BADGE = { library: 'good', label: 'good', barcode: 'good', web: 'accent', reference: 'neutral', edited: 'good' };
const host = u => { try{ return new URL(u).hostname.replace(/^www\./, ''); }catch{ return ''; } };

/** The check-the-numbers sheet. onLog(entries) logs; the sheet handles saving to your foods. */
export function openReview(r, meal, onLog){
  const items = r.items.map(it => ({ ...it, base: { kcal: it.kcal, p: it.p, c: it.c, f: it.f, amount: it.amount } }));
  const webs = [...new Set(r.sources.map(s => s.title || host(s.uri)).filter(Boolean))].slice(0, 3);
  openSheet(`
    <h2>Check the numbers</h2>
    <p class="sub">Change an amount and the rest follows. ${r.saved.length
      ? `<br><b style="color:var(--good)">Saved to your foods:</b> ${r.saved.map(f => esc(fullName(f))).join(', ')}.` : ''}</p>
    ${r.aiError ? `<div class="tiny" style="color:var(--warn);margin:-6px 0 12px">The AI did not answer (${esc(r.aiError.replace(/^\w+: /, ''))}), so this is the offline estimate.</div>` : ''}
    ${items.map((it, i) => {
      const inLib = it.libId && foodById(it.libId);
      const learn = !inLib && it.amount > 0 && ['label', 'web'].includes(it.source);
      return `
      <div class="card tight sunk" style="margin-bottom:10px">
        <div class="spread" style="align-items:flex-start">
          <b style="font-size:15px">${esc(it.brand && !it.name.toLowerCase().includes(String(it.brand).toLowerCase()) ? it.brand + ' ' + it.name : it.name)}</b>
          <span class="badge ${BADGE[it.source] || 'neutral'}" style="flex:none">${esc(SOURCE_TEXT[it.source] || r.label)}</span>
        </div>
        ${it.confidence === 'low' ? `<span class="badge warn" style="margin-top:6px">Rough guess: weigh it or add the amount</span>` : ''}
        ${it.reasoning ? `<div class="tiny muted" style="margin:7px 0 10px;line-height:1.5">${esc(it.reasoning)}</div>` : ''}
        ${it.amount ? `<div class="row" style="gap:8px;margin-bottom:8px">
          <div class="label" style="margin:0;font-size:11px">Amount</div>
          <input class="input" style="padding:8px 10px;width:96px;text-align:center;font-weight:700" type="number" inputmode="decimal" id="rv-a-${i}" value="${it.amount}">
          <span class="tiny muted">${it.unit}${it.per100 ? ` · ${num(it.per100.kcal)} kcal / 100${it.unit}` : ''}</span></div>` : ''}
        <div class="grid2" style="grid-template-columns:repeat(4,1fr);gap:7px">
          ${[['k', 'Kcal', 'kcal'], ['p', 'P', 'p'], ['c', 'C', 'c'], ['f', 'F', 'f']].map(([k, l, key]) => `
            <div><div class="label" style="font-size:10px;margin-bottom:4px">${l}</div>
            <input class="input" style="padding:9px 6px;text-align:center;font-weight:700;background:var(--surface)"
                   type="number" inputmode="decimal" id="rv-${k}-${i}" value="${Math.round(it[key])}"></div>`).join('')}
        </div>
        ${it.amount ? `<label class="row tiny" style="gap:8px;margin-top:10px;cursor:pointer">
          <input type="checkbox" id="rv-s-${i}" ${learn || it.savedNow ? 'checked' : ''}>
          ${inLib ? 'Update your foods with these numbers' : 'Save to your foods for next time'}</label>` : ''}
      </div>`;
    }).join('')}
    ${webs.length ? `<div class="tiny muted" style="margin:2px 0 12px">Looked up: ${webs.map(esc).join(', ')}</div>` : ''}
    <button class="btn btn-primary block" data-act="save">Log ${items.length > 1 ? items.length + ' items' : 'it'}</button>
    <button class="btn btn-ghost block" data-act="cancel">Discard</button>`);

  const sheet = document.querySelector('.sheet');
  const val = id => +(sheet.querySelector('#' + id)?.value) || 0;
  const touched = new Set();
  // An amount drives the numbers, scaled from what the AI resolved.
  sheet.addEventListener('input', e => {
    const m = e.target.id.match(/^rv-([akpcf])-(\d+)$/);
    if (!m) return;
    const i = +m[2], it = items[i];
    if (m[1] !== 'a'){ touched.add(i); return; }
    const k = it.base.amount ? val(e.target.id) / it.base.amount : 1;
    sheet.querySelector(`#rv-k-${i}`).value = Math.round(it.base.kcal * k);
    for (const x of ['p', 'c', 'f']) sheet.querySelector(`#rv-${x}-${i}`).value = Math.round(it.base[x] * k);
  });

  bindActions(sheet, {
    save: () => {
      const entries = items.map((it, i) => {
        const m = { kcal: val(`rv-k-${i}`), p: val(`rv-p-${i}`), c: val(`rv-c-${i}`), f: val(`rv-f-${i}`) };
        const amount = it.amount ? val(`rv-a-${i}`) : 0;
        if (it.libId && foodById(it.libId)) bumpUse(it.libId);
        if (amount && sheet.querySelector(`#rv-s-${i}`)?.checked){
          const inLib = it.libId && foodById(it.libId);
          // Only rewrite a saved food's values if its numbers (not just the amount) were changed.
          if (!inLib || touched.has(i)) learnFrom(it, m, amount);
        }
        const name = it.brand && !it.name.toLowerCase().includes(String(it.brand).toLowerCase()) ? `${it.brand} ${it.name}` : it.name;
        return { name: amount ? `${name} (${num(amount)}${it.unit})` : name, ...m,
          source: SOURCE_TEXT[it.source] || r.label, reasoning: it.reasoning || '' };
      });
      onLog(entries, meal);
      closeSheet(); haptic(); toast('Logged ✓');
    },
    cancel: closeSheet,
  });
}
