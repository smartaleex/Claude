/* ============================================================
   groq.js — Groq, the first AI the app asks.

   Groq runs open models on its own chips: answers come back in a
   second or two, and the free plan (no card) is far above what one
   person logs in a day. Its API is OpenAI's chat format, called
   straight from the browser with the key stored on this device.

   Models change, so the app asks Groq which ones the key can use
   (cached three days) and picks from these, best first:
     words   openai/gpt-oss-120b, llama-3.3-70b-versatile, ...
     photos  qwen/qwen3.8-27b (up to 3 photos), then Llama 4

   Limits on the free plan are per model, so a model that is out of
   allowance (429) or retired (404) just hands over to the next.
   ============================================================ */

export const GROQ_TEXT = [
  'openai/gpt-oss-120b',
  'llama-3.3-70b-versatile',
  'openai/gpt-oss-20b',
  'qwen/qwen3.8-27b',
  'llama-3.1-8b-instant',
];
export const GROQ_VISION = [
  'qwen/qwen3.8-27b',
  'meta-llama/llama-4-scout-17b-16e-instruct',
  'meta-llama/llama-4-maverick-17b-128e-instruct',
];
const MAX_IMAGES = { 'qwen/qwen3.8-27b': 3 };
const URL_CHAT = 'https://api.groq.com/openai/v1/chat/completions';
const URL_MODELS = 'https://api.groq.com/openai/v1/models';
const LIST_TTL = 3 * 864e5;
export const GROQ_SLOW = 'Groq took too long to answer.';

/** Which of our picks this key can use, in our order. Unknown list: all of them. */
export function groqOrder(listed, images){
  const want = images ? GROQ_VISION : GROQ_TEXT;
  if (!listed?.length) return want;
  const have = new Set(listed);
  const ok = want.filter(m => have.has(m));
  return ok.length ? ok : want;
}

/** The request body. extras: reasoning and seed, dropped if a model refuses them. */
export function groqBody({ model, prompt, images = [], maxTokens, json = true, extras = true, seed = null }){
  const pics = images.slice(0, MAX_IMAGES[model] || 5);
  const content = pics.length
    ? [{ type: 'text', text: prompt }, ...pics.map(im => ({ type: 'image_url', image_url: { url: `data:${im.media};base64,${im.b64}` } }))]
    : prompt;
  const body = {
    model,
    messages: [{ role: 'user', content }],
    max_completion_tokens: maxTokens,
    temperature: 0.2,
    ...(json ? { response_format: { type: 'json_object' } } : {}),
  };
  if (extras){
    if (seed != null) body.seed = seed;
    // Reasoning models think before answering; for lookups a little is plenty.
    if (/^openai\/gpt-oss/.test(model)){ body.reasoning_effort = 'low'; body.include_reasoning = false; }
    else if (/^qwen\//.test(model)) body.reasoning_effort = 'none';
  }
  return body;
}

export function groqError(status, data){
  const m = data?.error?.message || `HTTP ${status}`;
  const code = data?.error?.code || '';
  let msg;
  if (status === 401 || code === 'invalid_api_key') msg = 'Groq refused that key. Copy it again from console.groq.com/keys.';
  else if (status === 429) msg = "Groq's free allowance for this model is used up for now.";
  else if (status === 404 || /model_not_found|decommissioned|does not exist/i.test(m + code)) msg = 'That Groq model is not available.';
  else if (status >= 500) msg = 'Groq had a server error.';
  else msg = m.slice(0, 140);
  const e = new Error(msg);
  e.status = status; e.keyProblem = status === 401 || code === 'invalid_api_key';
  e.refused = status === 400;    // the shape of the request, not the model
  return e;
}

async function post(body, key, timeoutMs){
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const t = ctl ? setTimeout(() => ctl.abort(), Math.max(1000, timeoutMs)) : 0;
  try{
    const res = await fetch(URL_CHAT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
      signal: ctl?.signal,
    });
    const data = await res.json().catch(() => null);
    return { res, data };
  }catch(err){
    const slow = ctl?.signal.aborted || err?.name === 'AbortError';
    const online = typeof navigator === 'undefined' || navigator.onLine !== false;
    // Online but the request never got an answer: a browser block (CORS) looks exactly like this.
    const e = new Error(slow ? GROQ_SLOW : online ? 'Could not reach Groq from this page (connection or browser block).' : 'Could not reach Groq. You are offline.');
    e.status = slow ? 504 : 0;
    throw e;
  }finally{ clearTimeout(t); }
}

/** One model. A 400 about the request's extras or JSON mode is asked again plainly. */
export async function groqModel({ model, prompt, images, maxTokens, key, seed, timeoutMs }){
  const tries = [{ extras: true, json: true }, { extras: false, json: true }, { extras: false, json: false }];
  let last = null;
  for (const t of tries){
    const { res, data } = await post(groqBody({ model, prompt, images, maxTokens, seed, ...t }), key, timeoutMs);
    if (res.ok && data?.choices?.length){
      const ch = data.choices[0];
      const text = ch.message?.content || '';
      if (!text.trim()){ const e = new Error('Groq sent an empty reply.'); e.status = 204; throw e; }
      return { text, cut: ch.finish_reason === 'length', model };
    }
    last = groqError(res.status, data);
    // JSON mode can fail when the model's JSON was off ("json_validate_failed"): plain text is parsed by us.
    if (!last.refused) throw last;
  }
  throw last;
}

/** The models list, cached in the settings slice by the caller. */
export async function groqList(key){
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const t = ctl ? setTimeout(() => ctl.abort(), 6000) : 0;
  try{
    const res = await fetch(URL_MODELS, { headers: { Authorization: `Bearer ${key}` }, signal: ctl?.signal });
    if (!res.ok) return null;
    const data = await res.json();
    return (data?.data || []).filter(m => m.active !== false).map(m => m.id);
  }catch{ return null; }
  finally{ clearTimeout(t); }
}
export const GROQ_LIST_TTL = LIST_TTL;
