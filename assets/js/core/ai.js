/* ============================================================
   ai.js — one AI call, three ways to answer it, always free.

   TIER 1  Claude artifact runtime
           When this code runs inside a Claude artifact, fetch() to
           api.anthropic.com is proxied and billed to the chat, so no
           key is needed. This is how the original fuel.html worked.

   TIER 2  Groq, then Google Gemini (free tiers)
           Groq goes first when it has a key: it answers in a second or
           two (core/groq.js). Gemini is the backup, and the only one
           when there is no Groq key.
           On a real URL (GitHub Pages, home screen PWA) tier 1 is
           impossible: a public page cannot spend Anthropic's money
           anonymously, the call 401s. Gemini's free tier gives a key
           with no card and a daily quota far above personal use. The
           key is stored on-device only and never leaves the browser
           except to Google.

   TIER 3  Offline engines
           Deterministic local logic (food DB, macro solver, phrase
           bank). No network, no key, still useful. Every caller must
           supply one so the app degrades instead of breaking.
   ============================================================ */

import { Slice } from './store.js';
import { groqOrder, groqModel, groqList, GROQ_LIST_TTL, GROQ_SLOW } from './groq.js';

/* Models to try when Google's own list cannot be read. Google retires models every
   few months (2.0 Flash went in June 2026, 2.5 is closed to new users), so the app
   normally asks Google which models this key can use (liveModels) and keeps that
   list for a few days. This is only the fallback, newest stable first. */
export const MODEL_CHAIN = [
  'gemini-3.6-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
  'gemini-flash-latest',
  'gemini-flash-lite-latest',
  'gemini-3.1-flash-lite',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
];
const LIST_TTL = 3 * 864e5;

const settings = new Slice('settings', {
  geminiKey: '',
  aiEnabled: true,
  model: '',          // empty = auto-pick from MODEL_CHAIN
  callCount: 0,
  lastCallDay: '',
  tabOrder: null,     // null = registry default; see appOrder() in main.js
  models: [],         // what Google said this key can use, best first
  modelsAt: 0,
  noSearchAt: 0,      // when Google last refused Search grounding for this key
  groqKey: '',
  groqModels: [],     // what Groq said this key can use
  groqModelsAt: 0,
});

export function setTabOrder(order){ settings.update(s => { s.tabOrder = order; }); }

export function setModel(m){ settings.update(s => { s.model = m || ''; }); }

/** Preferred model first, then the live list (or the built-in chain) as fallbacks. */
function modelOrder(){
  const s = settings.get() || {};
  const base = s.models?.length ? s.models : MODEL_CHAIN;
  const pref = s.model;
  return pref ? [pref, ...base.filter(m => m !== pref)] : [...base];
}

/* Text models only, from Google's list: Flash and Flash-Lite, plus the -latest aliases.
   Leaves out speech, live, image, audio and the other specialist models. */
const TEXT_MODEL = /^gemini-(?:(\d+(?:\.\d+)?)-flash(-lite)?(-preview(?:-[\w-]+)?)?|flash(-lite)?-latest)$/;
export function rankModels(names){
  const seen = new Set(), rows = [];
  for (const raw of names){
    const n = String(raw).replace(/^models\//, '');
    const m = TEXT_MODEL.exec(n);
    if (!m || seen.has(n)) continue;
    seen.add(n);
    const latest = !m[1];
    rows.push({ n, v: latest ? 0 : parseFloat(m[1]), lite: !!(m[2] || m[4]), preview: !!m[3], latest });
  }
  // Stable Flash (newest first), stable Flash-Lite, the -latest aliases, then previews.
  const rank = r => (r.preview ? 3 : r.latest ? 2 : r.lite ? 1 : 0);
  rows.sort((a, b) => rank(a) - rank(b) || b.v - a.v || a.n.localeCompare(b.n));
  return rows.map(r => r.n);
}

/** Ask Google which models this key can use. Cached for a few days; [] if it cannot say. */
export async function liveModels(key, { force = false } = {}){
  const s = settings.get() || {};
  if (!force && s.models?.length && Date.now() - (s.modelsAt || 0) < LIST_TTL) return s.models;
  try{
    // A slow list must not hold up the question itself: the cached or built-in list will do.
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const t = ctl ? setTimeout(() => ctl.abort(), 6000) : 0;
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000',
      { headers:{ 'x-goog-api-key': key }, signal: ctl?.signal }).finally(() => clearTimeout(t));
    const data = await res.json().catch(() => null);
    const names = (data?.models || [])
      .filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map(m => m.name);
    const ranked = rankModels(names);
    if (ranked.length){
      settings.update(x => { x.models = ranked; x.modelsAt = Date.now(); });
      return ranked;
    }
  }catch{ /* offline or blocked: keep whatever we had */ }
  return s.models || [];
}

let ready = false;
export async function initAI(){ if (!ready){ await settings.load(); ready = true; } return settings; }
export const aiSettings = () => settings.get();
export function setKey(k){ settings.update(s => { s.geminiKey = (k||'').trim(); }); }
export function setGroqKey(k){ settings.update(s => { s.groqKey = (k||'').trim(); s.groqModels = []; s.groqModelsAt = 0; }); }
export const hasAIKey = () => { const s = settings.get(); return !!(s && s.aiEnabled && (s.groqKey || s.geminiKey)); };

/* Detect the artifact sandbox. The runtime injects window.claude or
   window.storage; a bare browser has neither. */
export const inArtifact = () =>
  typeof window !== 'undefined' &&
  (!!window.claude?.complete || (!!window.storage && location.protocol !== 'https:'));

export function aiStatus(){
  const s = settings.get() || {};
  if (inArtifact()) return { tier:1, ok:true,  label:'Claude (artifact)', detail:'Keyless — billed to the chat.' };
  if (s.groqKey)    return { tier:2, ok:true,  label:'Groq',  detail: s.geminiKey ? 'Gemini as backup. Keys stored on this device.' : 'Your key, stored on this device.' };
  if (s.geminiKey)  return { tier:2, ok:true,  label:'Gemini free tier',  detail:'Your key, stored on this device.' };
  return { tier:3, ok:false, label:'Offline mode', detail:'Add a free Groq or Gemini key to switch AI features on.' };
}

/* ---------------- JSON extraction ----------------
   Models wrap JSON in prose or ```json fences no matter how firmly
   you ask them not to. Strip both, then balance-scan for the object. */
export function extractJSON(text){
  if (!text) throw new Error('empty response');
  const t = String(text).trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/,'');
  // An object, or a top-level array (a list of meds or edits): try whichever opens
  // first, then the other, so a stray bracket in prose does not sink a good reply.
  const starts = [t.indexOf('{'), t.indexOf('[')].filter(i => i !== -1).sort((x, y) => x - y);
  if (!starts.length) throw new Error('no JSON found');
  let err = null;
  for (const start of starts){
    try{ return scanJSON(t, start); }catch(e){ err = err || e; }
  }
  throw err;
}
function scanJSON(t, start){
  const open = t[start], close = open === '[' ? ']' : '}';
  let depth = 0, inStr = false, escNext = false;
  for (let i = start; i < t.length; i++){
    const c = t[i];
    if (escNext){ escNext = false; continue; }
    if (c === '\\'){ escNext = true; continue; }
    if (c === '"'){ inStr = !inStr; continue; }
    if (inStr) continue;
    if (c === open) depth++;
    else if (c === close && --depth === 0) return JSON.parse(t.slice(start, i+1));
  }
  throw new Error('unterminated JSON');
}

/* ---------------- Tier 1: Claude ---------------- */
async function callClaude({ prompt, images, maxTokens }){
  const content = [
    ...(images||[]).map(im => ({ type:'image', source:{ type:'base64', media_type:im.media, data:im.b64 } })),
    { type:'text', text: prompt },
  ];
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method:'POST',
    headers:{ 'Content-Type':'application/json' },
    body: JSON.stringify({ model:'claude-sonnet-4-6', max_tokens:maxTokens, messages:[{ role:'user', content }] }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || data.type === 'error'){
    throw new Error(data?.error?.message?.slice(0,120) || `HTTP ${res.status}`);
  }
  return (data.content||[]).filter(b => b.type === 'text').map(b => b.text).join('\n');
}

/* ---------------- Tier 2: Gemini ----------------
   Do NOT validate the key by prefix. Google has issued at least two
   shapes of Gemini API key — the older "AIzaSy…" and the current
   "AQ.Ab8…" that AI Studio hands out today — and will presumably issue
   more. A prefix check here just locks the user out of their own valid
   key, which is exactly what happened.

   Auth: the current quickstart uses the x-goog-api-key header, which
   accepts both shapes. The ?key= query parameter is the older style and
   still works, so it's kept as a fallback; Bearer covers OAuth tokens. */

const AUTH_MODES = ['header', 'query', 'bearer'];

/* search: let the model look things up with Google Search (a brand's nutrition panel,
   a chain's menu). JSON mode cannot be combined with a tool, so the reply is parsed
   from text, as it already is for every tier. */
/* Every current Gemini model thinks before it answers, and the thinking counts
   against maxOutputTokens. Left alone, a model can spend the whole budget thinking
   and return nothing, or half a JSON object. So: keep thinking low, and give it room
   on top of the answer's own budget. Gemini 3 also asks for its default temperature;
   lower values can make it loop. */
/* level: 'minimal' for lookups that need recall, not reasoning (food); it answers in a
   few seconds where 'low' can take fifteen. Not every Gemini 3 model takes 'minimal';
   one that refuses it is asked again at 'low' (see callModel). */
export function thinkingFor(model, level = 'low'){
  if (/^gemini-2\.5-flash-lite/.test(model)) return null;                 // off by default
  if (/^gemini-2\.5/.test(model)) return { thinkingBudget: 0 };
  if (/^gemini-2\.0|^gemini-1/.test(model)) return null;
  return { thinkingLevel: level === 'minimal' ? 'minimal' : 'low' };      // Gemini 3 and the -latest aliases
}
const HEADROOM = { minimal: 1024, low: 3072 };
export function generationConfig({ model, maxTokens, search, thinking = true, level = 'low', seed = null }){
  const think = thinking ? thinkingFor(model, level) : null;
  const legacy = /^gemini-(1|2)\./.test(model);
  return {
    maxOutputTokens: maxTokens + (think?.thinkingLevel ? HEADROOM[think.thinkingLevel] : 0),
    ...(legacy ? { temperature: 0.4 } : {}),
    // A fixed seed makes the same question come back with the same answer (Google: best effort).
    ...(seed != null ? { seed } : {}),
    ...(think ? { thinkingConfig: think } : {}),
    ...(search ? {} : { responseMimeType:'application/json' }),
  };
}

function geminiRequest({ parts, maxTokens, model, key, mode, search, thinking = true, level, seed, signal }){
  const base = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  const headers = { 'Content-Type':'application/json' };
  let url = base;
  if (mode === 'header')      headers['x-goog-api-key'] = key;
  else if (mode === 'bearer') headers['Authorization'] = `Bearer ${key}`;
  else                        url = `${base}?key=${encodeURIComponent(key)}`;
  return fetch(url, {
    method:'POST',
    headers,
    signal,
    body: JSON.stringify({
      contents:[{ parts }],
      ...(search ? { tools:[{ google_search:{} }] } : {}),
      generationConfig: generationConfig({ model, maxTokens, search, thinking, level, seed }),
    }),
  });
}

/* Is this about the key itself (stop: no other model will help) or about one model
   (retired, not open to this key, out of quota, overloaded: try the next)? */
const keyProblem = (status, m) => status === 401 || /API[ _]?key|API_KEY/i.test(m || '');

function geminiError(status, data){
  const m = data?.error?.message || `HTTP ${status}`;
  let e;
  if (/API key not valid|API_KEY_INVALID/i.test(m))
    e = new Error('Google rejected that key. Copy it again from AI Studio, it may have been cut short.');
  else if (keyProblem(status, m))
    e = new Error('Google refused that key. Check it has not been deleted in AI Studio.');
  else if (status === 429)
    e = new Error('Every model your key can reach is out of free quota. It resets after midnight US Pacific (about 6pm Sydney).');
  else if (status >= 500) e = new Error('Google had a server error. Try again shortly.');
  else e = new Error(m.slice(0, 140));
  e.status = status; e.keyProblem = keyProblem(status, m);
  return e;
}

/** One model, cycling auth styles only when the key itself was refused. Throws with .status. */
let lastSources = [];
/* A request that hangs would leave "Working it out…" spinning for good, so each one
   has a limit. Running out is treated like a server error: the next model gets a go. */
const TOO_SLOW = 'Google took too long to answer.';
async function callModel({ parts, maxTokens, key, model, search = false, level = 'low', seed = null, timeoutMs = 30000 }){
  let firstErr = null, thinking = true, plain = false;

  for (let i = 0; i < AUTH_MODES.length; i++){
    const mode = AUTH_MODES[i];
    let res, data;
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), Math.max(1000, timeoutMs)) : 0;
    try{
      res = await geminiRequest({ parts, maxTokens, model, key, mode, search, thinking, level, seed, signal: ctl?.signal });
      data = await res.json().catch(() => null);
    }catch(err){
      const slow = ctl?.signal.aborted || err?.name === 'AbortError';
      const e = new Error(slow ? TOO_SLOW : 'Could not reach Google. Check your connection.');
      e.status = slow ? 504 : 0; throw e;
    }finally{ clearTimeout(timer); }

    if (res.ok && !data?.error){
      const cand = data?.candidates?.[0];
      // Thought summaries are never the answer.
      const text = cand?.content?.parts?.filter(p => !p.thought).map(p => p.text).filter(Boolean).join('\n');
      lastSources = (cand?.groundingMetadata?.groundingChunks || [])
        .map(c => c.web).filter(Boolean).map(w => ({ title:w.title || '', uri:w.uri || '' })).slice(0, 4);
      if (text) return { text, cut: cand?.finishReason === 'MAX_TOKENS' };
      const e = new Error(data?.promptFeedback?.blockReason
        ? `Google blocked that request (${data.promptFeedback.blockReason}).`
        : cand?.finishReason === 'MAX_TOKENS' ? 'The reply ran out of room.' : 'Google returned an empty response.');
      e.status = data?.promptFeedback?.blockReason ? 200 : 204;   // 204: worth another go
      throw e;
    }

    const msg = data?.error?.message || '';
    // A model that does not take this thinking setting: try 'low', then none, same auth.
    if (res.status === 400 && thinking && /thinking/i.test(msg)){
      if (level === 'minimal') level = 'low'; else thinking = false;
      i--; continue;
    }
    // Any other refusal of the request's shape: ask once more with the plainest settings
    // (no seed, no thinking setting) before giving up on this model.
    if (res.status === 400 && !plain && !keyProblem(res.status, msg) && (seed != null || thinking)){
      plain = true; seed = null; thinking = false;
      i--; continue;
    }
    const err = geminiError(res.status, data);
    if (!err.keyProblem) throw err;
    firstErr = firstErr || err;   // the first refusal is the meaningful one
  }
  throw firstErr || Object.assign(new Error('Gemini request failed.'), { status: 0 });
}

/* Google Search grounding is not part of the Gemini 3 free tier: Google answers
   429 "quota exceeded" (sometimes 400 or 403) to any request that asks for it,
   while the same request without it works. So a refused search is asked again
   without it, and the key is remembered as search-less for a week, so later
   requests go straight to the plain version instead of failing first. */
const SEARCH_RETRY = 7 * 864e5;
const PER_CALL = 30000;
export const searchAllowed = () => Date.now() - (settings.get()?.noSearchAt || 0) > SEARCH_RETRY;

async function callGemini({ prompt, images, maxTokens, key, search = false, level = 'low', seed = null, until = Infinity, perCall = PER_CALL }){
  const parts = [
    ...(images||[]).map(im => ({ inline_data:{ mime_type:im.media, data:im.b64 } })),
    { text: prompt },
  ];
  await liveModels(key);
  if (search && !searchAllowed()) search = false;
  let lastErr = null, quota = null, sawMissing = false;
  // Each request gets what is left of the overall limit, at most PER_CALL.
  const left = () => Math.min(perCall, until - Date.now());

  for (const model of modelOrder()){
    if (left() < 1500){ lastErr = lastErr || Object.assign(new Error(TOO_SLOW), { status: 504 }); break; }
    const opts = { parts, maxTokens, key, model, level, seed };
    try{
      let out;
      try{ out = await callModel({ ...opts, search, timeoutMs: left() }); }
      catch(e){
        if (!search || e.keyProblem || e.status === 0 || e.status === 200 || e.status === 504) throw e;
        out = await callModel({ ...opts, search:false, timeoutMs: left() });
        // The plain request worked, so it was the search that was refused.
        settings.update(x => { x.noSearchAt = Date.now(); });
        search = false;
      }
      // Stick with whatever worked so the next call goes straight there.
      if (settings.get().model !== model) setModel(model);
      return { ...out, model };
    }catch(e){
      lastErr = e;
      // The key, the connection or a safety block: no other model changes that.
      if (e.keyProblem || e.status === 0 || e.status === 200) throw e;
      if (e.status === 429) quota = quota || e;
      if (e.status === 404 || e.status === 400 || e.status === 403) sawMissing = true;
      // This model is out (retired, closed to this key, out of quota, busy): forget it as the
      // favourite unless it was only quota, and try the next.
      if (e.status !== 429 && settings.get().model === model) setModel('');
    }
  }
  // Every model failed and some had vanished: the cached list is stale, so refresh it next time.
  if (sawMissing) settings.update(x => { x.modelsAt = 0; });
  throw quota || lastErr || new Error('No Gemini model was available.');
}

/* ---------------- model discovery ----------------
   Asks Google which models this key can actually see, then sends a
   one-token probe to each so the user learns which are usable now
   rather than which merely exist. */
export async function discoverModels(key){
  const k = (key || settings.get().geminiKey || '').trim();
  if (!k) throw new Error('No key set.');

  const listed = await liveModels(k, { force: true });
  const candidates = (listed.length ? listed : MODEL_CHAIN).slice(0, 8);

  const results = [];
  for (const model of candidates){
    try{
      await callModel({ parts:[{ text:'Reply with only: {"ok":true}' }], maxTokens:64, key:k, model });
      results.push({ model, ok:true, note:'Working' });
    }catch(e){
      if (e.keyProblem){ results.push({ model, ok:false, note:'Key refused' }); break; }
      results.push({ model, ok:false,
        note: e.status === 429 ? 'No free quota' : e.status === 404 ? 'Retired' : e.status === 403 ? 'Not open to this key' : (e.message || 'Failed').slice(0,50) });
    }
  }
  const winner = results.find(r => r.ok);
  if (winner) setModel(winner.model);
  return { results, picked: winner?.model || null };
}

/** Cheap round-trip so the user finds out now, not mid-task. */
export async function testKey(key){
  await initAI();
  try{
    const { text } = await callGemini({
      prompt:'Reply with only this JSON: {"ok":true}',
      images:[], maxTokens:64, key:(key||'').trim(),
    });
    extractJSON(text);
    return { ok:true, message:`Working on ${settings.get().model}. AI features are on.` };
  }catch(e){
    return { ok:false, message:e.message };
  }
}

/* ---------------- Groq ----------------
   Every model in turn until one answers. A refused key stops at once; a model out of
   allowance, retired or slow hands over to the next. */
async function groqModels(key){
  const s = settings.get();
  if (s.groqModels?.length && Date.now() - (s.groqModelsAt || 0) < GROQ_LIST_TTL) return s.groqModels;
  const list = await groqList(key);
  if (list?.length) settings.update(x => { x.groqModels = list; x.groqModelsAt = Date.now(); });
  return list || [];
}
async function callGroq({ prompt, images = [], maxTokens, key, seed = null, until = Infinity, perCall = 15000 }){
  const order = groqOrder(await groqModels(key), images.length > 0);
  let lastErr = null;
  for (const model of order){
    const left = Math.min(perCall, until - Date.now());
    if (left < 1500){ lastErr = lastErr || Object.assign(new Error(GROQ_SLOW), { status: 504 }); break; }
    try{ return await groqModel({ model, prompt, images, maxTokens, key, seed, timeoutMs: left }); }
    catch(e){
      lastErr = e;
      // A bad key, no connection or a hang is Groq as a whole: over to Gemini, not the next model.
      if (e.keyProblem || e.status === 0 || e.status === 504) throw e;
    }
  }
  throw lastErr || new Error('No Groq model was available.');
}

/** Groq round-trip for the settings sheet: which model answered and how fast. */
export async function testGroq(key){
  await initAI();
  const k = (key || '').trim();
  if (!k) return { ok:false, message:'Paste a key first.' };
  const t0 = Date.now();
  try{
    settings.update(s => { s.groqModels = []; s.groqModelsAt = 0; });
    const { text, model } = await callGroq({ prompt:'Reply with only this JSON: {"ok":true}', maxTokens:256, key:k, until: Date.now() + 20000 });
    extractJSON(text);
    const vision = groqOrder(settings.get().groqModels, true)[0];
    return { ok:true, model, ms: Date.now() - t0,
      message:`Working: ${model} answered in ${((Date.now() - t0) / 1000).toFixed(1)}s. Photos go to ${vision}.` };
  }catch(e){
    return { ok:false, message:e.message };
  }
}

/* ---------------- public entry point ----------------
   ask({ prompt, images, offline, maxTokens })
     offline: () => value   required fallback, runs when no tier works
     search: true            let Gemini look things up with Google Search
     think: 'minimal'        Gemini 3 thinks as little as it can: fast, for lookups
     seed: n                 same question, same answer (as far as Google allows)
     timeoutMs               give up on the AI after this long and use offline
     perCallMs               the most any one request may take
   Returns { data, source, tier, error, sources }
*/
export async function ask({ prompt, images = [], offline = null, maxTokens = 1200, search = false,
                            think = 'low', seed = null, timeoutMs = 75000, perCallMs = PER_CALL }){
  await initAI();
  const s = settings.get();
  const errors = [];
  const t0 = Date.now(), until = t0 + timeoutMs;

  if (s.aiEnabled){
    // Tier 1
    if (inArtifact()){
      try{
        const txt = await callClaude({ prompt, images, maxTokens });
        return { data: extractJSON(txt), source:'Claude', tier:1 };
      }catch(e){ errors.push('Claude: ' + e.message); }
    }
    // Tier 2a: Groq. A reply cut short gets one more go with twice the room.
    if (s.groqKey){
      let budget = maxTokens;
      for (let attempt = 0; attempt < 2; attempt++){
        try{
          const { text, cut, model } = await callGroq({ prompt, images, maxTokens:budget, key:s.groqKey, seed, until, perCall:Math.min(perCallMs, 20000) });
          bumpCount();
          let data;
          try{ data = extractJSON(text); }
          catch(pe){ if (attempt === 0 && (cut || until - Date.now() > 5000)){ budget = Math.min(8192, budget * 2); continue; } throw pe; }
          return { data, source:'Groq', tier:2, sources:[], model, ms: Date.now() - t0 };
        }catch(e){
          errors.push('Groq: ' + e.message);
          break;
        }
      }
    }
    // Tier 2b: Gemini. A first call often fails for reasons that clear on their own: a cold or
    // overloaded model (5xx), a dropped connection, or a reply cut short so its JSON will
    // not parse. Try once more before falling back, so a question never needs sending twice.
    if (s.geminiKey){
      let budget = maxTokens;
      for (let attempt = 0; attempt < 2; attempt++){
        try{
          lastSources = [];
          const { text, cut, model } = await callGemini({ prompt, images, maxTokens:budget, key:s.geminiKey, search, level:think, seed, until, perCall:perCallMs });
          bumpCount();
          let data;
          try{ data = extractJSON(text); }
          catch(pe){ if (cut){ const e = new Error('The reply ran out of room.'); e.status = 204; throw e; } throw pe; }
          return { data, source:'Gemini', tier:2, sources:lastSources, model, ms: Date.now() - t0 };
        }catch(e){
          const st = e.status;
          // A reply cut short or unreadable gets one more go with twice the room.
          if (attempt === 0 && !e.keyProblem && st !== 0 && st !== 429 && st !== 504 && !(st >= 400 && st < 500) && until - Date.now() > 8000){
            budget = Math.min(8192, budget * 2);
            await new Promise(r => setTimeout(r, 600));
            continue;
          }
          errors.push('Gemini: ' + e.message);
          break;
        }
      }
    }
  }

  // Tier 3
  if (offline){
    const data = await offline();
    if (data) return { data, source:'Offline', tier:3, error: errors.join(' · ') || null };
  }

  const err = new Error(errors.join(' · ') || 'No AI available and nothing matched offline.');
  err.tiers = errors;
  throw err;
}

function bumpCount(){
  const d = new Date().toISOString().slice(0,10);
  settings.update(s => {
    if (s.lastCallDay !== d){ s.lastCallDay = d; s.callCount = 0; }
    s.callCount++;
  });
}

/* ---------------- image helper ---------------- */
/** Downscale before upload: a 12MP phone photo is ~4MB of base64 and
    adds seconds of latency for zero accuracy gain. */
export function fileToImage(file, maxDim = 1024){
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read that image.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Could not decode that image.'));
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.round(img.width*scale), hh = Math.round(img.height*scale);
        const cv = document.createElement('canvas');
        cv.width = w; cv.height = hh;
        cv.getContext('2d').drawImage(img, 0, 0, w, hh);
        const url = cv.toDataURL('image/jpeg', 0.82);
        resolve({ b64: url.split(',')[1], media:'image/jpeg', url });
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

/** Strip characters that upset strict JSON round-trips in prompts. */
export const clean = s => String(s||'')
  .replace(/[‘’]/g, "'").replace(/[“”]/g,'"')
  .replace(/[–—]/g,'-').replace(/½/g,'1/2')
  .replace(/\s+/g,' ').trim();
