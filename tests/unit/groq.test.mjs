/* Groq request building and model choice. */
import { ok, done } from '../lib.mjs';
import { groqOrder, groqBody, groqError, GROQ_TEXT, GROQ_VISION } from '../../assets/js/core/groq.js';

ok(groqOrder([], false)[0] === 'openai/gpt-oss-120b', 'words: gpt-oss-120b first when the list is unknown');
ok(groqOrder(null, true)[0] === 'qwen/qwen3.8-27b', 'photos: Qwen 3.8 first');
ok(groqOrder(['llama-3.3-70b-versatile', 'whisper-large-v3'], false).join() === 'llama-3.3-70b-versatile', 'only models the key lists');
ok(groqOrder(['whisper-large-v3'], false).join() === GROQ_TEXT.join(), 'none of ours listed: try them all anyway');
ok(groqOrder(['qwen/qwen3.8-27b', 'openai/gpt-oss-120b'], true).join() === 'qwen/qwen3.8-27b', 'photos never go to a words-only model');
ok(GROQ_VISION.every(m => !GROQ_TEXT.slice(0, 2).includes(m)), 'vision list is its own');

const b = groqBody({ model: 'openai/gpt-oss-120b', prompt: 'Return JSON', maxTokens: 900, seed: 7 });
ok(b.messages[0].content === 'Return JSON' && b.max_completion_tokens === 900, 'plain words message');
ok(b.response_format?.type === 'json_object' && b.seed === 7 && b.reasoning_effort === 'low' && b.include_reasoning === false, 'JSON mode, seed, low reasoning on gpt-oss');
const plain = groqBody({ model: 'openai/gpt-oss-120b', prompt: 'x', maxTokens: 10, seed: 7, extras: false, json: false });
ok(!('seed' in plain) && !('reasoning_effort' in plain) && !('response_format' in plain), 'the plain retry drops every extra');
const l = groqBody({ model: 'llama-3.3-70b-versatile', prompt: 'x', maxTokens: 10 });
ok(!('reasoning_effort' in l), 'no reasoning setting on Llama');
const img = { media: 'image/jpeg', b64: 'AAAA' };
const v = groqBody({ model: 'qwen/qwen3.8-27b', prompt: 'look', images: [img, img, img, img], maxTokens: 10 });
const parts = v.messages[0].content;
ok(Array.isArray(parts) && parts[0].type === 'text' && parts.filter(p => p.type === 'image_url').length === 3, 'Qwen gets at most 3 photos');
ok(parts[1].image_url.url === 'data:image/jpeg;base64,AAAA', 'photos as data URLs');
ok(v.reasoning_effort === 'none', 'Qwen: no thinking');

const k = groqError(401, { error: { message: 'Invalid API Key', code: 'invalid_api_key' } });
ok(k.keyProblem && /refused that key/.test(k.message), 'bad key says so');
ok(/allowance/.test(groqError(429, {}).message) && !groqError(429, {}).keyProblem, '429: allowance, try another model');
ok(groqError(400, { error: { message: 'seed not supported' } }).refused, '400: the request shape');
ok(/not available/.test(groqError(404, { error: { code: 'model_not_found' } }).message), '404: model gone');

done('groq');
