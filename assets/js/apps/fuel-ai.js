/* ============================================================
   Fuel: turning a photo or a description into logged food.

   Runs the method in core/food-ai.js: the AI names the components, the
   amounts and where the per-100 values came from; the app does the
   maths. The review sheet lets you change an amount and every number
   follows. Panels read off photos are saved to your foods, and so is
   anything you tick "save", so next time it is exact.

   Consistency: what you log is remembered. The same words again come
   back instantly with the numbers you kept (no AI call), and a part
   you have logged before ("small chips") is sent with the values you
   kept, so it does not drift from one day to the next.
   ============================================================ */

import { ask } from '../core/ai.js';
import { esc, num, openSheet, closeSheet, bindActions, toast, haptic } from '../core/ui.js';
import { mealPrompt, knownFor, resolveItems, legacyItems, mealKey } from '../core/food-ai.js';
import { panelToFood, SOURCE_TEXT, matchFoods, norm, per100From } from '../core/foodlib.js';
import { offlineMatch } from '../data/foods.js';
import { foodlib, foods, saveFood, learnFrom, foodById, fullName, bumpUse } from './fuel-foods.js';

/* ---------------- memory of what was logged ----------------
   Kept in the foodlib store (so it is in backups): meals[key] is the
   last thing logged for those words, seen[] the parts with the
   per-100 values that were kept. Both are capped, oldest out. */
const MAX_MEALS = 150, MAX_SEEN = 300;
const memo = () => foodlib.get() || {};
const seen = () => memo().seen || [];

export function rememberedMeal(desc){
  const k = mealKey(desc);
  const hit = k && memo().meals?.[k];
  return hit?.items?.length ? hit : null;
}

/** Called with what was actually logged (after any edits in the review). */
export function rememberMeal(desc, logged){
  const k = mealKey(desc);
  if (!k || !logged.length) return;
  const now = Date.now();
  foodlib.update(s => {
    s.meals = s.meals || {};
    s.meals[k] = { at: now, items: logged };
    const keys = Object.keys(s.meals);
    if (keys.length > MAX_MEALS) keys.sort((a, b) => s.meals[a].at - s.meals[b].at)
      .slice(0, keys.length - MAX_MEALS).forEach(x => { delete s.meals[x]; });
    s.seen = s.seen || [];
    for (const it of logged){
      if (!it.amount || !it.per100 || it.libId) continue;          // your own foods already hold theirs
      const id = 'mem:' + norm(it.name).replace(/\s+/g, '-').slice(0, 40);
      const entry = { id, name: it.name, brand: it.brand || null, unit: it.unit || 'g', per100: it.per100, source: 'memory', at: now };
      const i = s.seen.findIndex(f => f.id === id);
      if (i >= 0) s.seen[i] = entry; else s.seen.push(entry);
    }
    if (s.seen.length > MAX_SEEN) s.seen = s.seen.sort((a, b) => b.at - a.at).slice(0, MAX_SEEN);
  });
}

/** Ask, resolve, and save any nutrition panels. fresh: skip the remembered answer. */
export async function analyseMeal({ desc, photos, meal, fresh = false }){
  // Same words as before, no photo: the numbers you kept, at once.
  const prior = !photos.length && !fresh ? rememberedMeal(desc) : null;
  if (prior) return {
    items: prior.items.map(it => ({ ...it, source: it.source === 'edited' || it.libId ? it.source : 'memory' })),
    saved: [], sources: [], label: 'Logged before', aiError: null, cached: true, at: prior.at, desc,
  };

  const known = knownFor(foods(), desc);
  const before = desc ? matchFoods(seen(), desc, { limit: 8, min: 0.75 }).filter(f => !known.some(k => norm(k.name) === norm(f.name))) : [];
  /* No Google Search. It was added for branded food and photos, and it is what made
     "Working it out…" hang: a grounded request takes far longer, and free Gemini 3 keys
     refuse it after a wait. Chain figures come from the published per-serve values the
     model already knows, and anything you log is remembered exactly. */
  const res = await ask({
    prompt: mealPrompt({ desc, meal, hasPhoto: photos.length > 0, known, before }),
    images: photos, maxTokens: 1800,
    // Recall, not reasoning: minimal thinking answers in seconds. Photos keep a little more.
    think: photos.length ? 'low' : 'minimal', seed: 7,
    timeoutMs: photos.length ? 60000 : 30000, perCallMs: photos.length ? 35000 : 20000,
    offline: () => { const m = offlineMatch(desc); return m ? { items: m } : null; },
  });
  const data = res.data || {};
  const modern = (data.items || []).some(it => it && (it.per100 || it.per_serve));
  const items = res.tier === 3 || !modern ? legacyItems(data.items) : resolveItems(data, [...foods(), ...before]);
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
  // Only an AI answer from words alone is worth remembering against those words.
  return { items, saved, sources: res.sources || [], label, aiError: res.error || null, desc: photos.length || res.tier === 3 ? '' : desc,
    via: res.tier === 2 ? `${res.model} · ${(res.ms / 1000).toFixed(1)}s` : '' };
}

const BADGE = { library: 'good', label: 'good', barcode: 'good', web: 'accent', reference: 'neutral', edited: 'good', memory: 'good' };
const host = u => { try{ return new URL(u).hostname.replace(/^www\./, ''); }catch{ return ''; } };

/** The check-the-numbers sheet. onLog(entries) logs; the sheet handles saving to your foods.
    onFresh() asks the AI again, offered when the numbers are remembered ones. */
export function openReview(r, meal, onLog, onFresh = null){
  const items = r.items.map(it => ({ ...it, base: { kcal: it.kcal, p: it.p, c: it.c, f: it.f, amount: it.amount } }));
  const webs = [...new Set(r.sources.map(s => s.title || host(s.uri)).filter(Boolean))].slice(0, 3);
  openSheet(`
    <h2>Check the numbers</h2>
    <p class="sub">${r.cached ? 'Same as you logged last time. ' : ''}Change an amount and the rest follows. ${r.saved.length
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
    ${r.via ? `<div class="tiny muted" id="rv-via" style="margin:2px 0 12px">${esc(r.via)}</div>` : ''}
    <button class="btn btn-primary block" data-act="save">Log ${items.length > 1 ? items.length + ' items' : 'it'}</button>
    ${r.cached && onFresh ? `<button class="btn btn-ghost block" data-act="fresh">Work it out again</button>` : ''}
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
      const kept = [];
      const entries = items.map((it, i) => {
        const m = { kcal: val(`rv-k-${i}`), p: val(`rv-p-${i}`), c: val(`rv-c-${i}`), f: val(`rv-f-${i}`) };
        const amount = it.amount ? val(`rv-a-${i}`) : 0;
        // What gets remembered for next time: the numbers as logged, per-100 rebuilt if they were changed.
        const per100 = amount && (touched.has(i) || !it.per100) ? per100From(m, amount) : it.per100;
        const { base, savedNow, ...rest } = it;   // eslint-disable-line no-unused-vars
        kept.push({ ...rest, ...m, amount, per100, source: touched.has(i) ? 'edited' : it.source });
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
      if (r.desc) rememberMeal(r.desc, kept);
      onLog(entries, meal);
      closeSheet(); haptic(); toast('Logged ✓');
    },
    fresh: () => { closeSheet(); onFresh?.(); },
    cancel: closeSheet,
  });
}
