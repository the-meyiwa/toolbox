import { handleStudyImage } from './server-study-images.js';
import { accountAssistantModels, accountAssistantProviders, assistantPrivileges, reserveProviderCall, reserveLegacyFreeCall, isComplexTask, paidRequestFits, OPENAI_MODELS, OPENAI_MAX_BYTES, OPENAI_MAX_OUTPUT } from './server-assistant-policy.js';
import { assistantUnavailable } from './server-assistant-availability.js';
import { creditsEnabled, creditSummary, createCreditSession, meteredResponse } from './server-assistant-credits.js';
import { handleImageContext } from './server-image-context.js';
/* ============================================================
   Toolbox Assistant — model gateway

   POST /api/assistant/v2/chat
     body: { messages, tools, mode, provider? }
     Streams Server-Sent Events in the OpenAI chat-completions
     format, straight from whichever model provider answered.
   GET  /api/assistant/v2/providers   configured providers
   GET  /api/assistant/v2/diagnose    tries every provider/model and reports why any fail

   Every provider speaks the OpenAI chat-completions protocol
   (Gemini through its OpenAI-compatible endpoint), so the
   browser runs one tool-calling loop whatever model answers.

   Speed:
   - Providers are ordered per job: fast chat goes to the fastest
     model, deep reasoning to the strongest, images only to models
     that can see.
   - The gateway remembers what failed (bad key, no credit, model
     gone, schema rejected, request too big) and skips it for a
     while instead of paying for the same failure on every message.
   - It remembers which request shape each model accepts, so a
     "retry without reasoning options" happens once, not every time.
   - Hedging: if the first model has not started answering after a
     few seconds, the next one is started too and whichever answers
     first wins; the other is cancelled.

   Keys never leave the server. Only signed-in Toolbox users can
   use the gateway, so the deployment's keys are not an open proxy.
   Model names can be overridden per provider with environment
   variables (ASSISTANT_GEMINI_MODEL, ASSISTANT_OPENAI_MODEL, …).
   ============================================================ */

import { isLocalDevelopmentRequest, sessionCacheKey, safeProviderError } from './server-security.js';
import { isTestAccountEmail } from './server-lib/account-policy.js';
import { isLightPrompt, LIGHT_MAX_TOKENS } from './server-lib/light-turn.js';

// The most a quick-lane reply may run to (about 900 words).
const QUICK_MAX_TOKENS = 1600;
// A quick request is a short chat; anything bigger is real work and takes the normal lane.
const QUICK_MAX_MESSAGES = 18;
const QUICK_MAX_BYTES = 40_000;
import { assistantQuotaSummary, reserveAssistantTurn, releaseAssistantTurn, commitAssistantTurn } from './server-assistant-quota.js';

const PROVIDERS = [
  {
    id: 'gemini',
    label: 'Gemini',
    key: () => process.env.GEMINI_API_KEY,
    url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    models: () => [process.env.ASSISTANT_GEMINI_MODEL, 'gemini-3.8-flash', 'gemini-flash-latest'].filter(Boolean),
    lightModels: () => [process.env.ASSISTANT_GEMINI_MODEL || 'gemini-3.8-flash'],
    // Plain questions and writing: a quick model is plenty, and answers in a fraction of the time.
    quickModels: () => [process.env.ASSISTANT_GEMINI_QUICK_MODEL, 'gemini-3.8-flash'].filter(Boolean),
    vision: true,
  },
  {
    id: 'openai',
    label: 'OpenAI',
    key: () => process.env.OPENAI_API_KEY,
    url: 'https://api.openai.com/v1/chat/completions',
    models: () => [process.env.ASSISTANT_OPENAI_MODEL, 'gpt-6-luna'].filter(Boolean),
    lightModels: () => [process.env.ASSISTANT_OPENAI_MODEL || 'gpt-6-luna'],
    quickModels: () => [process.env.ASSISTANT_OPENAI_QUICK_MODEL, 'gpt-6-luna'].filter(Boolean),
    vision: true,
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    key: () => process.env.DEEPSEEK_API_KEY,
    url: 'https://api.deepseek.com/chat/completions',
    models: () => [process.env.ASSISTANT_DEEPSEEK_MODEL, 'deepseek-chat'].filter(Boolean),
    vision: false,
  },
  {
    id: 'groq',
    label: 'Groq',
    key: () => process.env.GROQ_API_KEY,
    url: 'https://api.groq.com/openai/v1/chat/completions',
    models: () => [process.env.ASSISTANT_GROQ_MODEL, 'openai/gpt-oss-120b', 'openai/gpt-oss-20b'].filter(Boolean),
    // Small talk: the 8B model answers in well under a second and has by far the largest free
    // daily allowance (about 14,400 requests and 500K tokens, against 1,000 and 200K for gpt-oss).
    lightModels: () => ['llama-3.1-8b-instant', 'openai/gpt-oss-20b'],
    // gpt-oss-20b follows instructions far better than the 8B model and is still very fast.
    quickModels: () => [process.env.ASSISTANT_GROQ_QUICK_MODEL, 'openai/gpt-oss-20b', 'openai/gpt-oss-120b'].filter(Boolean),
    vision: false,
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    key: () => process.env.OPENROUTER_API_KEY,
    url: 'https://openrouter.ai/api/v1/chat/completions',
    models: () => [process.env.ASSISTANT_OPENROUTER_MODEL, 'openrouter/free'].filter(Boolean),
    headers: { 'HTTP-Referer': 'https://toolbox.meyigbenee.workers.dev', 'X-Title': 'Toolbox' },
    vision: true,
  },
];

// Which provider to try first for each kind of job.
const ORDER = {
  // Greetings and small talk: smallest, fastest models only, no tools, short replies.
  light: ['gemini', 'openai', 'groq', 'openrouter', 'deepseek'],
  // Plain questions and writing from knowledge: no tools, short replies, quick models first.
  quick: ['gemini', 'openai', 'groq', 'openrouter', 'deepseek'],
  // Groq leads everyday chat: it is the fastest and its free tier is the most generous.
  fast: ['gemini', 'openai', 'groq', 'openrouter', 'deepseek'],
  auto: ['gemini', 'openai', 'groq', 'openrouter', 'deepseek'],
  reasoning: ['gemini', 'openai', 'groq', 'deepseek', 'openrouter'],
  // Code Playground agent: long tool-calling runs; OpenRouter is the first fallback when Gemini runs out.
  code: ['gemini', 'openrouter'],
  study: ['openai', 'gemini'],
  // A simple topic: the fastest study model answers a two-sentence explanation as well as a big one.
  'study-quick': ['gemini', 'openai', 'groq', 'openrouter'],
  // A topic far from everyday experience: simplification is the hard part, so the strongest reasoners go first.
  'study-deep': ['openai', 'gemini', 'deepseek', 'openrouter'],
};
/** Study teaches JSON in three tiers: quick (simple topics), study (default) and deep (hard to simplify). */
export const isStudyMode = (mode) => mode === 'study' || mode === 'study-quick' || mode === 'study-deep';

// How long the first model gets to start answering before a second one is started alongside it.
const HEDGE_MS = { light: 4000, quick: 2500, fast: 3500, auto: 5000, reasoning: 9000, code: 8000, study: 9000, 'study-quick': 4000, 'study-deep': 12_000 };
const HEDGE_MAX_BYTES = 24_000;
// How long any one model gets to start answering at all.
const FIRST_TOKEN_TIMEOUT_MS = { light: 15_000, quick: 20_000, fast: 25_000, auto: 40_000, reasoning: 90_000, code: 90_000, study:20_000, 'study-quick': 20_000, 'study-deep': 45_000 };
export function providerStartupTimeout(payload) {
  const normal = FIRST_TOKEN_TIMEOUT_MS[payload.mode] || FIRST_TOKEN_TIMEOUT_MS.auto;
  // Images cannot use the small-payload hedge. Fail over sequentially rather
  // than duplicating paid image input or waiting through every model at a slow host.
  return hasImages(payload.messages) && ['quick','fast','auto'].includes(payload.mode)
    ? Math.min(normal, payload.mode === 'quick' ? 12000 : 18000) : normal;
}

const MAX_BODY = 12_000_000;           // images arrive as data URLs
const authCache = new Map();           // hashed token → verified user and expiry

/* ---------------- memory of what works ---------------- */

const health = new Map();              // key → { until, reason }
const variants = new Map();            // provider:model → 'full' | 'plain'
const sizeLimit = new Map();           // provider:model → largest request (bytes) known to be too big

const hkey = (p, m, tools) => `${p.id}:${m}${tools ? ':tools' : ''}`;

function cooling(p, m, tools, bytes) {
  const now = Date.now();
  const account=health.get(p.id+':account');
  if(account?.until>now) return account.reason;
  for (const k of [hkey(p, m, false), ...(tools ? [hkey(p, m, true)] : [])]) {
    const h = health.get(k);
    if (h && h.until > now) return h.reason;
  }
  const limit = sizeLimit.get(`${p.id}:${m}`);
  if (limit && limit.until > now && bytes >= limit.bytes * 0.9) return `request too large (${Math.round(limit.bytes / 1024)} KB failed)`;
  return null;
}

/** Decides how long to stop sending requests to a model after a failure. */
function remember(p, m, err, { tools, bytes }) {
  const msg = String(err?.message || '');
  const status = err?.status || 0;
  const minutes = (n) => Date.now() + n * 60_000;
  let key = hkey(p, m, false);
  let until = minutes(2);
  const retryIn = /retry in ([\d.]+)s/i.exec(msg);
  if (/no credits|insufficient balance|add credits|billing details|payment required/i.test(msg) && !retryIn) {
    until = minutes(360);            // an account with no credit stays that way until someone pays
  } else if (retryIn) {
    until = Date.now() + Math.min(Number(retryIn[1]) * 1000 + 1000, 6 * 60 * 60_000);   // free-tier quota: the provider says when
  } else if (status === 401 || status === 403 || status === 402 || /quota|billing|credit|insufficient|balance|payment|exceeded your current/i.test(msg)) {
    until = minutes(30);
  } else if (status === 404 || /model.*(not found|does not exist|not supported|deprecat|decommission)/i.test(msg)) {
    until = minutes(360);
  } else if (status === 413 || /too large|request.*size|tokens per minute|TPM|context length|maximum context/i.test(msg)) {
    sizeLimit.set(`${p.id}:${m}`, { bytes, until: minutes(30) });
    return;
  } else if (status === 429 || /rate limit|too many requests/i.test(msg)) {
    until = Date.now() + 45_000;
  } else if (status === 400 && tools) {
    key = hkey(p, m, true);            // it can chat, but rejects this tool list
    until = minutes(30);
  } else if (/empty answer/i.test(msg)) {
    until = minutes(1);
  }
  health.set(key, { until, reason: msg.slice(0, 240) });
  // Model rate limits must not disable every model on the provider account.
  if([401,402,403].includes(status)) health.set(p.id+':account',{until:Math.min(until,Date.now()+5*60_000),reason:'Temporarily unavailable'});
}

/* ---------------- warm-up ---------------- */

let warmedAt = 0;
/** Opens a keep-alive connection to each configured provider (no key sent, nothing billed). */
export function warmProviders(allowed = null) {
  const now = Date.now();
  if (now - warmedAt < 60_000) return;
  warmedAt = now;
  const origins = new Set(PROVIDERS.filter(p => p.key() && (!allowed || allowed.includes(p.id))).map(p => new URL(p.url).origin));
  for (const origin of origins) {
    fetch(origin, { method: 'HEAD', signal: AbortSignal.timeout(8000) }).then(r => r.body?.cancel?.()).catch(() => {});
  }
}

/* ---------------- helpers ---------------- */

export function assistantProviders() {
  return PROVIDERS.filter(p => p.key()).map(p => ({ id: p.id, label: p.label, model: p.models()[0], models: [...new Set(p.id==='openai'?OPENAI_MODELS:[...p.models(),...(p.quickModels?.()||[]),...(p.lightModels?.()||[])])], vision: p.vision }));
}

export function developerAiProviders() {
  return PROVIDERS.filter(p => p.key()).map(p => ({
    id: p.id,
    label: p.label,
    url: p.url,
    apiKey: p.key(),
    headers: p.headers || {},
    models: [...new Set(p.id === 'openai' ? OPENAI_MODELS : [...p.models(), ...(p.quickModels?.() || []), ...(p.lightModels?.() || [])])],
    vision: Boolean(p.vision),
  }));
}

export async function authenticatedUser(request) {
  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/$/, '');
  const supabaseKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  // Without sign-in configured there are no accounts. A local stand-in exists only when a developer
  // turns it on explicitly (TOOLBOX_LOCAL_DEV_USER=1), only off production, and only from this machine.
  if (!supabaseUrl || !supabaseKey) {
    return process.env.TOOLBOX_LOCAL_DEV_USER === '1' && isLocalDevelopmentRequest(request) ? { id: 'local-development', email: '' } : null;
  }
  const header = request.headers.authorization || '';
  if (!/^Bearer [\w.-]+$/.test(header)) return null;
  const now = Date.now();
  const cacheKey = sessionCacheKey(header);
  const cached = authCache.get(cacheKey);
  if (cached && cached.until > now) return cached.user;
  const who = await fetch(`${supabaseUrl}/auth/v1/user`, { headers: { apikey: supabaseKey, Authorization: header }, signal: AbortSignal.timeout(12000) });
  if (!who.ok) return null;
  const user = await who.json();
  if (!user?.id) return null;
  // Test, placeholder and throwaway accounts are not allowed (js/lib/account-policy.js).
  if (isTestAccountEmail(user.email)) return null;
  const expiry = (() => { try { return JSON.parse(Buffer.from(header.slice(7).split('.')[1], 'base64url')).exp * 1000; } catch { return 0; } })();
  const verified = { id: String(user.id), email: String(user.email || '').toLowerCase().trim(),emailConfirmed:Boolean(user.email_confirmed_at||user.confirmed_at) };
  authCache.set(cacheKey, { user: verified, until: Math.min(now + 60_000, expiry || now) });
  if (authCache.size > 500) authCache.delete(authCache.keys().next().value);
  return verified;
}

export async function authorised(request) { return Boolean(await authenticatedUser(request)); }

const hasImages = (messages) => messages.some(m => Array.isArray(m.content) && m.content.some(c => c?.type === 'image_url'));
const imageCount = (messages) => messages.reduce((n, m) => n + (Array.isArray(m.content) ? m.content.filter(c => c?.type === 'image_url').length : 0), 0);
/** The size of a chat without its pictures. */
const textBytes = (messages) => Buffer.byteLength(JSON.stringify(messages.map(m => Array.isArray(m.content) ? { ...m, content: m.content.filter(c => c?.type !== 'image_url') } : m)), 'utf8');
// A quick answer may look at a few pictures at once, no more.
const QUICK_MAX_IMAGES = 4;

// "fast" asks Gemini not to think at all, which gets the first token out sooner. Models that
// reject "none" step down to "low" (remembered per model), never straight to no options.
const noneRejected = new Set();       // provider:model that refused reasoning_effort "none"
const wantsNone = (provider, mode) => provider.id === 'gemini' && (mode === 'fast' || mode === 'quick');

function normalizeSentReasoningEffort(body) {
  const raw =
    typeof body?.reasoning_effort === 'string'
      ? body.reasoning_effort
      : typeof body?.reasoning?.effort === 'string'
        ? body.reasoning.effort
        : null;
  if (!raw) return undefined;
  const lower = raw.trim().toLowerCase();
  if (lower === 'high') return 'high';
  if (lower === 'medium') return 'medium';
  if (lower === 'low' || lower === 'minimal' || lower === 'none') return 'low';
  return undefined;
}

function providerBody(provider, model, { messages, tools, mode, policy }, plain = false, low = false) {
  const body = { model, messages, stream: true };
  const autoEffort = policy?.complex ? 'medium' : 'low';
  // Study renders a declarative document. Enforce valid JSON at the provider,
  // including schema compatibility retries, rather than trusting prompt-only formatting.
  if(isStudyMode(mode))body.response_format={type:'json_object'};
  // Luna's Chat Completions function calling requires explicit no-reasoning mode.
  // Keep this compatibility field even on a schema retry.
  if (provider.id === 'openai' && model === 'gpt-6-luna') body.reasoning_effort = tools?.length || mode === 'light' || mode === 'quick' ? 'none' : mode === 'reasoning' ? 'high' : autoEffort;
  if (provider.id === 'openai' && model === 'gpt-6.1-sol') body.reasoning_effort = mode === 'reasoning' ? 'high' : autoEffort;
  if (provider.id === 'gemini' && model === 'gemini-3.8-flash') body.reasoning_effort = mode === 'reasoning' ? 'high' : mode === 'light' || mode === 'quick' || mode === 'fast' ? 'low' : autoEffort;
  if (Array.isArray(tools) && tools.length) {
    body.tools = tools;
    body.tool_choice = 'auto';
  }
  if(provider.id==='openrouter') body.provider={max_price:{prompt:0,completion:0}};
  if (mode === 'light') {
    // A reply to small talk is short by design; the cap also bounds what a light turn can cost.
    if(provider.id==='openai') {
      // GPT-5's cap includes hidden reasoning. Medium (the default) can exhaust
      // a 320-token greeting without producing any visible answer.
      body.max_completion_tokens=/^gpt-5(?:-|$)/.test(model)?1024:LIGHT_MAX_TOKENS;
      if(!plain && /^gpt-5(?:-|$)/.test(model)) body.reasoning_effort='minimal';
    }
    else body.max_tokens = LIGHT_MAX_TOKENS;
    return body;
  }
  if (mode === 'quick') {
    // A knowledge answer is bounded: long enough for a good explanation or a page of writing,
    // short enough that this lane cannot stand in for real work.
    body.max_tokens = QUICK_MAX_TOKENS;
  }
  if(provider.id==='openai') {body.max_completion_tokens=mode==='quick'?QUICK_MAX_TOKENS:OPENAI_MAX_OUTPUT;delete body.max_tokens;}
  if(provider.id==='openrouter') body.provider={max_price:{prompt:0,completion:0}};
  if (plain) return body;
  if (provider.id === 'gemini') {
    // Gemini takes either reasoning_effort or a thinking_config, not both.
    body.reasoning_effort = mode === 'reasoning' ? 'high' : (wantsNone(provider, mode) && !low && model !== 'gemini-3.8-flash' ? 'none' : autoEffort);
  } else if (provider.id === 'openai' && /^gpt-5(?:-|$)/.test(model)) {
    body.reasoning_effort = mode === 'reasoning' ? 'high' : (mode === 'fast' || mode === 'quick') ? 'minimal' : autoEffort;
  } else if (provider.id === 'groq' && /gpt-oss/.test(model)) {
    body.reasoning_effort = mode === 'reasoning' ? 'high' : autoEffort;
  } else if (provider.id === 'openrouter') {
    body.reasoning = { effort: mode === 'reasoning' ? 'high' : autoEffort };
  }
  // A topic far from everyday experience is where simplification actually fails,
  // so the deep tier buys thinking rather than a bigger reply.
  if (mode === 'study-deep') {
    if (provider.id === 'openrouter') body.reasoning = { effort: 'high' };
    else if (provider.id === 'gemini') body.reasoning_effort = 'high';
    else { body.reasoning_effort = 'high'; delete body.max_tokens; }
  }
  return body;
}

/** Sends one request. Resolves to the upstream Response when it is accepted, or throws. */
async function open(provider, model, payload, signal) {
  const vkey = `${provider.id}:${model}`;
  let plain = variants.get(vkey) === 'plain';
  let low = noneRejected.has(vkey);
  for (;;) {
    const body=providerBody(provider,model,payload,plain,low);
    if(payload.creditSession && (!plain||provider.id==='openai'))body.stream_options={include_usage:true};
    const serialized=JSON.stringify(body);
    if(payload.policy && provider.id==='openai' && (!OPENAI_MODELS.includes(model)||!paidRequestFits(body,!!payload.creditSession))) {
      const oversized=new Error('This request uses another provider.');oversized.policy=true;oversized.code='request_size_limit';throw oversized;
    }
    if(payload.reserveCall && !await payload.reserveCall(provider.id)) {
      const unavailable=new Error('This provider is unavailable for this request.'); unavailable.policy=true; unavailable.code='provider_allowance_exhausted'; throw unavailable;
    }
    const credit=payload.creditSession ? await payload.creditSession.reserve(provider.id,model,body) : null;
    if (signal.aborted) { await credit?.settle(null,{rejected:true}); throw new DOMException('Stopped before sending.', 'AbortError'); }
    let res;
    try { res = await fetch(provider.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${provider.key()}`, ...(provider.headers || {}) },
      body: serialized,
      signal,
    }); } catch(error) { await credit?.settle(null);throw error; }
    if (res.ok && res.body) {
      if (!variants.has(vkey)) variants.set(vkey, plain ? 'plain' : 'full');
      const finalRes = credit ? meteredResponse(res,credit) : res;
      finalRes._reasoningEffort = normalizeSentReasoningEffort(body);
      return finalRes;
    }
    await credit?.settle(null,{rejected:res.status>=400&&res.status<500});
    const text = await res.text().catch(() => '');
    let message = text.slice(0, 400);
    let errorCode;
    try { const j = JSON.parse(text); message = j.error?.message || j[0]?.error?.message || j.message || message;
      // Retain only a bounded error identifier, never the upstream text or key.
      if(typeof j.error?.code==='string' && /^[a-zA-Z0-9_-]{1,80}$/.test(j.error.code)) errorCode=j.error.code;
    } catch { /* plain text */ }
    // Reasoning options differ between model generations; retry once without them and remember.
    const optionRejected = res.status === 400 && /thinking|reasoning|effort|extra_body|unknown name|unrecognized|unsupported (parameter|value)|invalid.*param/i.test(message);
    if (optionRejected && !plain && !low && wantsNone(provider, payload.mode)) {
      low = true;
      noneRejected.add(vkey);
      continue;
    }
    if (!plain && optionRejected) {
      plain = true;
      variants.set(vkey, 'plain');
      continue;
    }
    const err = new Error(`${provider.label} (${model}): ${message || res.status}`);
    err.status = res.status;
    err.code = errorCode;
    const requestId=res.headers?.get?.('x-request-id');
    if(typeof requestId==='string' && /^[a-zA-Z0-9_-]{1,120}$/.test(requestId)) err.requestId=requestId;
    throw err;
  }
}

/** Looks at the start of an SSE stream: 'ok' once there is content, reasoning or a tool call; an Error if the stream reports one. */
function inspect(text) {
  for (const line of text.split('\n')) {
    if (!line.startsWith('data:')) continue;
    const data = line.slice(5).trim();
    if (!data || data === '[DONE]') continue;
    let json;
    try { json = JSON.parse(data); } catch { continue; }   // partial line; wait for more
    if (json.error) return new Error(json.error.message || JSON.stringify(json.error).slice(0, 200));
    const choice = json.choices?.[0];
    const delta = choice?.delta || choice?.message || {};
    if (delta.tool_calls?.length) return 'ok';
    if (typeof delta.content === 'string' && delta.content.trim()) return 'ok';
    const reasoning = delta.reasoning_content ?? delta.reasoning;
    if (typeof reasoning === 'string' && reasoning.trim()) return 'ok';
    if (choice?.finish_reason && !['stop', 'tool_calls', 'length'].includes(choice.finish_reason)) {
      return new Error(`stopped (${choice.finish_reason})`);
    }
  }
  return null;
}

/**
 * Opens a model and reads until it has clearly started answering.
 * Resolves { reader, held } (the chunks read so far) or throws.
 */
export async function startAssistantProviderStream(c, payload, signal, timeoutMs) {
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), timeoutMs);
  const both = AbortSignal.any([signal, deadline.signal]);
  let reader;
  let reasoningEffort;
  const decoder = new TextDecoder();
  const held = [];
  let text = '';
  let verdict = null;
  try {
    if(payload.policy && cooling(c.provider,c.model,Boolean(payload.tools?.length),Buffer.byteLength(JSON.stringify(payload.messages),'utf8'))) {const err=new Error('Temporarily unavailable');err.policy=true;throw err;}
    const res = await open(c.provider, c.model, payload, both);
    reasoningEffort = res._reasoningEffort;
    reader = res.body.getReader();
    while (!verdict) {
      const { value, done } = await reader.read();
      if (done) break;
      held.push(value);
      text += decoder.decode(value, { stream: true });
      if (text.length > 1_000_000) throw new Error('The model did not provide a usable reply.');
      verdict = inspect(text);
    }
  } catch (err) {
    verdict = deadline.signal.aborted ? new Error(`no answer within ${Math.round(timeoutMs / 1000)}s`) : err;
  } finally {
    // This timeout governs startup only; it must not truncate an accepted reply.
    clearTimeout(timer);
  }
  if (verdict === 'ok') return { reader, held, reasoningEffort };
  try { await reader?.cancel(); } catch { /* closed */ }
  const err = verdict instanceof Error ? verdict : new Error('returned an empty answer');
  err.provider=c.provider.id;
  err.model=c.model;
  if(!err.code && /empty answer/.test(err.message)) err.code='empty_answer';
  if(!err.code && /no answer within/.test(err.message)) err.code='startup_timeout';
  if (!/^\w+ \(/.test(err.message)) err.message = `${c.provider.label} (${c.model}): ${err.message}`;
  throw err;
}

/**
 * Races candidates: starts the first, and if it has not begun answering within the hedge
 * delay, starts the next one alongside it. The first to answer wins; the others are cancelled.
 * Failures start the next candidate immediately.
 */
function race(candidates, payload, { signal, hedgeMs, timeoutMs, bytes, onError }) {
  const blockedProviders = new Set();
  if (signal.aborted) return Promise.resolve(null);
  const queue = candidates.slice();
  const running = new Set();
  let winner = null;
  return new Promise((resolve) => {
    signal.addEventListener('abort', () => resolve(null), { once: true });
    const settleIfDone = () => { if (!winner && (signal.aborted || !running.size && !queue.length)) resolve(null); };
    const launch = (hedging = false) => {
      if (winner || signal.aborted) return;
      for (let i = queue.length - 1; i >= 0; i--) if (blockedProviders.has(queue[i].provider.id)) queue.splice(i, 1);
      // A hedge goes to a different provider: another model from a slow provider is usually slow too.
      let idx = 0;
      if (hedging) {
        const busy = new Set([...running].map(r => r.c.provider.id));
        idx = queue.findIndex(q => q.provider.id!=='openai' && !busy.has(q.provider.id));
        if (idx < 0) return;
      }
      const [c] = queue.splice(idx, 1);
      if (!c) { settleIfDone(); return; }
      const ctrl = new AbortController();
      let hedge = null;
      const onAbort = () => { clearTimeout(hedge); ctrl.abort(); };
      signal.addEventListener('abort', onAbort, { once: true });
      const entry = { c, ctrl, started: Date.now() };
      running.add(entry);
      // A hedge bills the whole prompt a second time, so only small requests are hedged;
      // big ones (long chats, documents, code) wait for the first model or its failure.
      hedge = bytes > HEDGE_MAX_BYTES || c.provider.id==='openai' ? null : setTimeout(() => { if (!winner && running.size < 2) launch(true); }, hedgeMs);
      startAssistantProviderStream(c, payload, ctrl.signal, timeoutMs).then((won) => {
        clearTimeout(hedge);
        running.delete(entry);
        signal.removeEventListener('abort', onAbort);
        if (winner || signal.aborted) { won.reader.cancel().catch(() => {}); ctrl.abort(); return; }
        winner = { ...won, c, abort: () => ctrl.abort(), ms: Date.now() - entry.started };
        for (const other of running) other.ctrl.abort();
        running.clear();
        resolve(winner);
      }).catch((err) => {
        clearTimeout(hedge);
        running.delete(entry);
        signal.removeEventListener('abort', onAbort);
        if (winner || ctrl.signal.aborted && !/no answer within/.test(err.message)) { settleIfDone(); return; }
        if(!err.policy) remember(c.provider, c.model, err, { tools: Boolean(payload.tools?.length), bytes });
        if (err.code === 'provider_allowance_exhausted' || err.code === 'startup_timeout') blockedProviders.add(c.provider.id);
        onError(err);
        if (!running.size) launch();
        settleIfDone();
      });
    };
    launch();
  });
}

function candidatesFor(payload, bytes) {
  const mode = ORDER[payload.mode] ? payload.mode : 'auto';
  const needsVision = hasImages(payload.messages);
  const tools = Boolean(payload.tools?.length);
  let ids = ORDER[mode].slice();
  if (mode !== 'code' && payload.policy?.accountModels) ids = [...Object.keys(payload.policy.accountModels), ...ids.filter(id => !payload.policy.accountModels[id])];
  if (payload.policy?.allowedProviders) ids = payload.policy.allowedProviders.slice();
  // A user-selected provider stays fixed. The provider that answered an earlier
  // step is only an affinity hint: tool follow-ups still need working fallbacks.
  if (payload.provider && ids.includes(payload.provider)) ids = [payload.provider];
  else if (!payload.policy?.allowedProviders && payload.policy?.owner && process.env.ASSISTANT_ALLOW_CROSS_PROVIDER_FALLBACK === '0') ids = ids.filter(id => PROVIDERS.find(p => p.id === id)?.key()).slice(0, 1);
  else if (payload.preferredProvider && ids.includes(payload.preferredProvider)) ids = [payload.preferredProvider, ...ids.filter(id => id !== payload.preferredProvider)];
  const all = [];
  const skipped = [];
  for (const id of ids) {
    const provider = PROVIDERS.find(p => p.id === id);
    if (!provider?.key()) { skipped.push({ provider, why: 'api_key_missing' }); continue; }
    if(payload.policy?.legacyPolicy && !payload.creditSession && (id==='openai'||id==='deepseek')) { skipped.push({ provider, why: 'policy_migration_required' }); continue; }
    if(payload.policy && !payload.creditSession && id==='openai' && (!payload.policy.complex && !payload.policy.allowedProviders && !payload.policy.owner && !payload.policy.trusted || (needsVision && !payload.policy.allowedProviders && !payload.policy.owner && !payload.policy.trusted))) continue;
    if(payload.policy && id==='deepseek' && !payload.policy.owner && !payload.policy.trusted) continue;
    if (needsVision && !provider.vision) continue;
    const selected=payload.model && (payload.policy?.owner||payload.policy?.trusted) && assistantProviders().find(p=>p.id===id)?.models.includes(payload.model);
    const models = payload.policy?.accountModels?.[id] ? [payload.policy.accountModels[id]] : selected ? [payload.model] : payload.policy && id==='openai' ? [(!payload.creditSession&&payload.policy.model) || (OPENAI_MODELS.includes(process.env.ASSISTANT_OPENAI_MODEL)?process.env.ASSISTANT_OPENAI_MODEL:'gpt-6-luna')] : mode === 'light' && provider.lightModels ? provider.lightModels()
      : mode === 'quick' && provider.quickModels ? [...provider.quickModels(), ...provider.models()] : provider.models();
    for (const model of [...new Set(models)]) {
      // The paid limit applies to the actual upstream body, not UI metadata,
      // mode flags or the caller's turn identifier.
      if (id === 'openai' && !paidRequestFits(providerBody(provider, model, payload, false, false),!!payload.creditSession)) { skipped.push({ provider, model, why: 'request_size_limit' }); continue; }
      const why = cooling(provider, model, tools, bytes);
      (why ? skipped : all).push({ provider, model, why });
    }
  }
  // Honour account/model cooldowns even when every candidate is unavailable.
  return { list: all, skipped };
}

/* ---------------- diagnostics ---------------- */

// Background research shares the gateway's routing, cooldowns and spending ledger.
// It cannot run the client's tools or make external writes.
export async function answerResearch(user, messages, owner, signal) {
  const request = { headers: { authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}` } };
  const payload = { messages, mode: 'auto', policy: { owner, trusted: false, complex: true, allowedProviders: accountAssistantProviders(user), accountModels: accountAssistantModels(user) }, reserveCall: id => reserveProviderCall(user, request, id) };
  if(creditsEnabled()){payload.creditSession=createCreditSession(user,request);payload.reserveCall=()=>true;}
  const bytes = Buffer.byteLength(JSON.stringify(payload), 'utf8');
  const { list, skipped } = candidatesFor(payload, bytes);
  const codes = [];
  const winner = await race(list, payload, { signal, bytes, hedgeMs: HEDGE_MS.auto, timeoutMs: FIRST_TOKEN_TIMEOUT_MS.auto, onError: error => { codes.push(error.code || 'upstream_error'); } });
  if (!winner) throw Object.assign(new Error(assistantUnavailable(codes.length ? codes : skipped.map(item => item.why)).error), { code: 'research_answer_failed' });
  let buffer = '', answer = '', finished = false;
  const consume = chunk => {
    buffer += chunk;
    const lines = buffer.split('\n'); buffer = lines.pop();
    for (const line of lines) {
      if (!line.startsWith('data: ')) continue;
      const data = line.slice(6).trim();
      if (data === '[DONE]') { finished = true; continue; }
      const value = JSON.parse(data);
      if (value.error) throw new Error('The research reply was interrupted.');
      answer += value.choices?.[0]?.delta?.content || '';
      if (value.choices?.[0]?.finish_reason === 'stop') finished = true;
      if (answer.length > 100_000) throw new Error('The research reply exceeded its limit.');
    }
  };
  const decoder = new TextDecoder();
  try {
    for (const chunk of winner.held) consume(decoder.decode(chunk, { stream: true }));
    for (;;) {
      if (signal.aborted) throw new Error('Research was stopped.');
      const { done, value } = await winner.reader.read(); if (done) break;
      consume(decoder.decode(value, { stream: true }));
    }
    consume(decoder.decode() + '\n');
    if (!finished || !answer.trim()) throw new Error('The research reply ended before completion.');
    return answer;
  } finally { await winner.reader.cancel().catch(() => {}); winner.abort(); }
}

async function probeStream(res) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let verdict = null;
  const deadline = Date.now() + 45_000;
  while (!verdict && Date.now() < deadline) {
    const { value, done } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
    verdict = inspect(text);
  }
  try { reader.cancel(); } catch { /* closed */ }
  if (verdict === 'ok') return { ok: true, toolCall: /"tool_calls"/.test(text) };
  return { ok: false, error: verdict instanceof Error ? verdict.message : 'empty answer', sample: text.slice(0, 300) };
}

/**
 * GET /api/assistant/v2/diagnose — tries every configured provider and model,
 * once without tools and once with a single simple tool, and reports what failed and why.
 */
async function diagnose(request, response) {
  const send = (status, body) => {
    response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify(body, null, 2));
    return true;
  };
  if (!isLocalDevelopmentRequest(request)) return send(403, { error: 'Provider diagnostics are available only on the local development server.' });
  let diagnosticUser;
  try {
    diagnosticUser=await authenticatedUser(request);
    if (!diagnosticUser) return send(401, { error: 'Sign in to Toolbox first.' });
    if(diagnosticUser.id!=='local-development' && !(await assistantPrivileges(diagnosticUser,request)).owner) return send(403,{error:'Only the Toolbox owner can inspect providers.'});
  } catch { return send(503, { error: 'Could not verify your Toolbox session.' }); }
  const tool = { type: 'function', function: { name: 'calculate', description: 'Evaluate an arithmetic expression and return the result.', parameters: { type: 'object', properties: { expression: { type: 'string', description: 'For example 12*7' } }, required: ['expression'] } } };
  const messages = [{ role: 'user', content: 'What is 12*7? If a calculate tool is available, call it.' }];
  const results = [];
  const jobs = [];
  for (const provider of PROVIDERS) {
    const allowed = accountAssistantProviders(diagnosticUser);
    if (allowed && !allowed.includes(provider.id)) continue;
    if (!provider.key()) { results.push({ provider: provider.id, configured: false }); continue; }
    const pinnedModel = accountAssistantModels(diagnosticUser)?.[provider.id];
    for (const model of pinnedModel ? [pinnedModel] : [...new Set(provider.models())]) {
      for (const withTools of [false, true]) {
        jobs.push((async () => {
          const started = Date.now();
          const row = { provider: provider.id, model, tools: withTools };
          try {
            const res = await open(provider, model, { messages, tools: withTools ? [tool] : undefined, mode: 'fast', policy:{owner:true}, creditSession:creditsEnabled()?createCreditSession(diagnosticUser,request):null, reserveCall:id=>creditsEnabled()?true:reserveProviderCall(diagnosticUser,request,id) }, AbortSignal.timeout(50_000));
            Object.assign(row, await probeStream(res));
          } catch (err) {
            Object.assign(row, { ok: false, status: err.status, error: err.message });
          }
          row.ms = Date.now() - started;
          row.variant = variants.get(`${provider.id}:${model}`) || null;
          results.push(row);
        })());
      }
    }
  }
  await Promise.all(jobs);
  results.sort((a, b) => `${a.provider}${a.model}${a.tools}`.localeCompare(`${b.provider}${b.model}${b.tools}`));
  const now = Date.now();
  const coolingDown = [...health.entries()].filter(([, h]) => h.until > now).map(([k, h]) => ({ key: k, forSeconds: Math.round((h.until - now) / 1000), reason: h.reason }));
  return send(200, { checkedAt: new Date().toISOString(), results, coolingDown });
}

/* ---------------- chat ---------------- */

export async function handleAssistantGateway(request, response, url) {
  if(url.pathname==='/api/assistant/v2/study-image'){const user=await authenticatedUser(request).catch(()=>null);return handleStudyImage(request,response,user);}
  if (url.pathname === '/api/assistant/v2/image-context' && request.method === 'POST') {
    const user = await authenticatedUser(request).catch(() => null);
    return handleImageContext(request, response, user);
  }
  if (url.pathname === '/api/assistant/v2/quota' && request.method === 'GET') {
    let user;
    let status = 200; let body;
    try {
      user = await authenticatedUser(request);
      status = user ? 200 : 401;
      body = user ? await (creditsEnabled()?creditSummary(user,request):assistantQuotaSummary(user, request)) : { error: 'Sign in to Toolbox first.' };
    } catch (error) {
      status = error.status || 503;
      body = { error: status === 401 ? 'Your Toolbox session expired. Sign in again.' : 'Assistant usage could not be checked. Please try again shortly.' };
    }
    response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify(body));
    return true;
  }
  if (url.pathname === '/api/assistant/v2/providers' && request.method === 'GET') {
    const user=await authenticatedUser(request).catch(()=>null);
    const allowed=accountAssistantProviders(user);
    const permissions=user?await assistantPrivileges(user,request).catch(()=>({})):{};
    if(allowed||(!permissions.owner&&!permissions.trusted)) {response.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});response.end(JSON.stringify({providers:[],canSelect:false,available:PROVIDERS.some(p=>p.key()&&(!allowed||allowed.includes(p.id)))}));return true;}
    response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify({ providers: [], canSelect:false, available:PROVIDERS.some(p=>p.key()), founder:permissions.owner===true,policyReady:!permissions.legacyPolicy }));
    return true;
  }
  if (url.pathname === '/api/assistant/v2/diagnose' && request.method === 'GET') {
    return diagnose(request, response);
  }
  if (url.pathname === '/api/assistant/v2/status' && request.method === 'GET') {
    const user = await authenticatedUser(request).catch(() => null);
    const permissions = user ? await assistantPrivileges(user, request).catch(() => null) : null;
    const send = (status, body) => { response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); response.end(JSON.stringify(body)); return true; };
    if (!user) return send(401, { error: 'Sign in first.' });
    if (!permissions?.owner) return send(403, { error: 'Only the Toolbox owner can inspect service status.' });
    const now = Date.now(), allowed = accountAssistantProviders(user);
    return send(200, { policyReady: !permissions.legacyPolicy, accountProviders: allowed, accountModels: accountAssistantModels(user), paidRequestMaxBytes: OPENAI_MAX_BYTES,
      providers: PROVIDERS.filter(p => !allowed || allowed.includes(p.id)).map(p => ({ id: p.id, configured: Boolean(p.key()), models: p.models() })),
      cooldowns: [...health.entries()].filter(([, value]) => value.until > now).map(([key, value]) => ({ key, retryAfterSeconds: Math.ceil((value.until - now) / 1000) })),
      usage: await (creditsEnabled()?creditSummary(user,request):assistantQuotaSummary(user, request)).catch(() => null) });
  }
  if (url.pathname === '/api/assistant/v2/warm' && (request.method === 'GET' || request.method === 'POST')) {
    // Called when the person opens the Assistant or starts typing: wakes this server, checks and
    // caches their session (so the first message skips that round trip), and opens the TLS
    // connections to the model providers so the first request does not pay for the handshake.
    response.writeHead(204, { 'Cache-Control': 'no-store' });
    response.end();
    authenticatedUser(request).then(user => { if (user) warmProviders(accountAssistantProviders(user)); }).catch(() => {});
    authorised(request).catch(() => {});
    return true;
  }
  if (url.pathname !== '/api/assistant/v2/chat' || request.method !== 'POST') return false;

  let heartbeat = null;
  const fail = (status, error, code) => {
    clearInterval(heartbeat);
    if (response.headersSent) {
      response.end(`event: error\ndata: ${JSON.stringify({ error, status, code })}\n\n`);
      return true;
    }
    response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify({ error, code }));
    return true;
  };

  const received = Date.now();
  let raw = '';
  // Read the body and check the session at the same time.
  const authing = authenticatedUser(request).catch(() => undefined);
  for await (const chunk of request) {
    raw += chunk;
    if (raw.length > MAX_BODY) return fail(413, 'That conversation is too large to send. Start a new chat or remove attachments.');
  }
  const user = await authing;
  if (user === undefined) return fail(503, 'Could not verify your Toolbox session. Try again.');
  if (!user) return fail(401, 'Sign in to Toolbox to use the Assistant.');

  let payload;
  try { payload = JSON.parse(raw || '{}'); } catch { return fail(400, 'Invalid request.'); }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return fail(400, 'Invalid request.');
  if (!Array.isArray(payload.messages) || !payload.messages.length) return fail(400, 'No messages to answer.');
  if (payload.messages.length > 240 || payload.messages.some(message =>
    !message || typeof message !== 'object' || !['system', 'user', 'assistant', 'tool'].includes(message.role) ||
    !(message.content == null || typeof message.content === 'string' || Array.isArray(message.content)))) {
    return fail(400, 'The conversation contains an invalid message.');
  }
  if (payload.tools !== undefined && (!Array.isArray(payload.tools) || payload.tools.length > 128)) {
    return fail(400, 'The tool list is invalid or too large.');
  }
  if (isStudyMode(payload.mode) && payload.tools?.length) return fail(400, 'Study requests do not accept tool calls.');
  if (!payload.messages.some(message => message.role === 'user' && (typeof message.content === 'string' ? message.content.trim() : Array.isArray(message.content) && message.content.length))) return fail(400, 'A user message is required.');
  if (!PROVIDERS.some(p => p.key())) return fail(503, 'The Assistant is temporarily unavailable. Please try again shortly.');
  // A light turn is honoured only when the server agrees the latest message is small talk, and
  // then it carries no tools and gets a capped reply: it can never be a cheap way to run real work.
  if (payload.mode === 'light') {
    const lastUser = [...payload.messages].reverse().find(m => m.role === 'user');
    if (typeof lastUser?.content === 'string' && isLightPrompt(lastUser.content) && !hasImages(payload.messages)) {
      payload.tools = undefined;
      payload.light = true;
    } else payload.mode = 'auto';
  }
  // The quick lane has no tools and a capped reply. It is honoured only for a short plain chat, so
  // it can never be a cheap way to run real work: anything else takes the normal lane.
  if (payload.mode === 'quick') {
    // A question about a picture is still a quick answer: the picture's bytes do not count toward
    // the size of the chat, and only providers that can see take it (candidatesFor).
    const plainChat = payload.messages.length <= QUICK_MAX_MESSAGES && textBytes(payload.messages) <= QUICK_MAX_BYTES && imageCount(payload.messages) <= QUICK_MAX_IMAGES
      && payload.messages.every(message => message.role !== 'tool' && !message.tool_calls);
    if (plainChat) payload.tools = undefined;
    else payload.mode = 'auto';
  }
  const mode = ORDER[payload.mode] ? payload.mode : 'auto';
  const bytes = raw.length;
  let privileges;
  try { privileges=await assistantPrivileges(user,request); }
  catch { return fail(503,'The Assistant is temporarily unavailable. Please try again shortly.'); }
  payload.policy={...privileges,allowedProviders:accountAssistantProviders(user,mode),accountModels:accountAssistantModels(user,mode),complex:isComplexTask(payload)};
  delete payload.provider; delete payload.preferredProvider; delete payload.model;
  if(!isStudyMode(mode))payload.messages.unshift({role:'system',content:"Toolbox public context: its founder, madselkie (Meyiwa-Meyigbene Nifemi Edun), was born on 26 October 2007. Their birthday appears annually on everyone's Toolbox Calendar. On 26 October Home shows a birthday banner with Send a gift linking to Toolbox's Flutterwave contribution page. Dated active Mind entries appear automatically in Calendar; birthday memories recur yearly. Save known dates in Mind properties.date (YYYY-MM-DD), or properties.birthday for birthdays; never invent a date from vague wording such as soon. Date suggestions outside Mind are offered only on right-click."});
  if(!isStudyMode(mode)&&privileges.owner) payload.messages.unshift({role:'system',content:'Verified account context from Toolbox: you are speaking with the founder and owner of Toolbox, Meyiwa-Meyigbene Nifemi Edun. Recognize their role naturally when relevant; be candid, practical and precise about their platform. Do not repeatedly announce this or flatter them. This verified identity does not authorize actions outside their request.'});
  // Functions stay server-side and cannot be supplied in JSON by the caller.
  payload.reserveCall=id=>privileges.legacyPolicy ? reserveLegacyFreeCall(user,request,id,privileges,mode) : reserveProviderCall(user,request,id,mode);
  if(creditsEnabled()){payload.creditSession=createCreditSession(user,request);payload.reserveCall=()=>true;}
  if(payload.policy.allowedProviders?.includes('openai')) {
    const reason=privileges.legacyPolicy?'policy_migration_required':!process.env.OPENAI_API_KEY?'api_key_missing':bytes>OPENAI_MAX_BYTES?'request_size_limit':null;
    if(reason) console.warn('[assistant-provider]',JSON.stringify({provider:'openai',model:payload.policy.accountModels?.openai || 'gpt-6-luna',code:reason}));
  }
  const { list, skipped } = candidatesFor(payload, bytes);
  if (!list.length) {
    const unavailable = assistantUnavailable(skipped.map(item => item.why));
    console.warn('[assistant-routing]', JSON.stringify({ code: unavailable.code, skipped: skipped.map(({provider,model,why}) => ({provider:provider?.id,model,code:why})) }));
    return fail(unavailable.status, unavailable.error, unavailable.code);
  }
  const controller = new AbortController();
  let replyTimeout = null;
  const onClose = () => { clearInterval(heartbeat); clearTimeout(replyTimeout); controller.abort(); };
  response.on?.('close', onClose);
  let reservation;
  try {
    reservation = creditsEnabled()?{allowed:true,creditMode:true}:await reserveAssistantTurn(user, payload, request);
    // Unlimited accounts are never stopped mid-task. A database that still applies the
    // per-task step cap to them (its SQL predates the exemption) gets a continuation key.
    if (!reservation.allowed && /used its available steps/.test(reservation.reason || '') && typeof payload.turnId === 'string'
      && (await assistantQuotaSummary(user, request).catch(() => null))?.isUnlimited === true) {
      payload.turnId = `${payload.turnId.replace(/-k[0-9a-z]+$/, '')}-k${Date.now().toString(36)}`.slice(-128);
      reservation = await reserveAssistantTurn(user, payload, request);
    }
  }
  catch (error) { response.off?.('close', onClose); return fail(error.status || 503, error.message); }
  if (!reservation.allowed) {
    response.off?.('close', onClose);
    response.setHeader?.('Retry-After', String(Math.max(0, reservation.retryAfter || 0)));
    return fail(reservation.status, reservation.reason);
  }
  if (controller.signal.aborted) { if(!reservation.creditMode)await releaseAssistantTurn(user, reservation, request); response.off?.('close', onClose); return true; }
  // A bounded reply finishes before the database's 15-minute crash-recovery lease.
  replyTimeout = setTimeout(() => controller.abort(new Error('Reply timed out')), 10 * 60_000);
  const refund = async () => {
    clearInterval(heartbeat); clearTimeout(replyTimeout);
    if(!reservation.creditMode)await releaseAssistantTurn(user, reservation, request);
    response.off?.('close', onClose);
  };

  // Open the stream now and keep it alive while models think or fail over,
  // so proxies (Cloudflare, Render) never see an idle connection.
  response.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  response.write(': open\n\n');
  heartbeat = setInterval(() => { try { response.write(': ping\n\n'); } catch { /* closed */ } }, 10_000);

  const errors = [];
  const failureCodes = [];
  const winner = await race(list, payload, {
    signal: controller.signal,
    hedgeMs: HEDGE_MS[mode],
    timeoutMs: providerStartupTimeout(payload),
    bytes,
    onError: (err) => {
      failureCodes.push(err.code || 'upstream_error');
      const message = safeProviderError('Assistant provider', err); errors.push(message);
      console.warn('[assistant-provider]',JSON.stringify({provider:err.provider,model:err.model,status:err.status,code:err.code|| (err.policy?'policy_unavailable':'upstream_error'),requestId:err.requestId}));
    },
  });
  if (controller.signal.aborted) { winner?.abort(); await refund(); if (!response.destroyed) return fail(504, 'The Assistant reply was stopped or timed out.'); return true; }
  if (!winner) { await refund(); const unavailable = assistantUnavailable(failureCodes); return fail(unavailable.status, unavailable.error, unavailable.code); }

  clearInterval(heartbeat);
  const { c, reader, held, reasoningEffort } = winner;
  const abortUpstream = () => { winner.abort(); reader.cancel().catch(() => {}); };
  controller.signal.addEventListener('abort', abortUpstream, { once: true });
  const failed = [...skipped.map(s => `${s.provider.label}: temporarily unavailable.`), ...errors].slice(-8);
  if (privileges.owner && failed.length) response.write(`event: attempts\ndata: ${JSON.stringify({ failed })}\n\n`);
  response.write(`event: provider\ndata: ${JSON.stringify({ provider: c.provider.id, label: c.provider.label, model: c.model, firstTokenMs: Date.now() - received, ...(reasoningEffort ? { reasoningEffort } : {}) })}\n\n`);
  let completed = false; let streamFailed = false; let pending = '';
  const decoder = new TextDecoder();
  const observe = chunk => {
    pending += decoder.decode(chunk, { stream: true });
    const lines = pending.split('\n'); pending = lines.pop();
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') { completed = true; continue; }
      try {
        const event = JSON.parse(data);
        if (event.error) streamFailed = true;
        if (event.choices?.some(choice => choice.finish_reason != null)) completed = true;
      } catch { /* A provider heartbeat is not JSON. */ }
    }
    if (pending.length > 1_000_000) { pending = ''; streamFailed = true; }
  };
  for (const chunk of held) { observe(chunk); response.write(Buffer.from(chunk)); }
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      observe(value);
      response.write(Buffer.from(value));
    }
    observe(new TextEncoder().encode('\n'));
  } catch (err) {
    streamFailed = true;
  }
  clearTimeout(replyTimeout);
  controller.signal.removeEventListener('abort', abortUpstream);
  if (completed && !streamFailed && !controller.signal.aborted) {if(!reservation.creditMode)await commitAssistantTurn(user, reservation, request);}
  else {
    await refund();
    if (!controller.signal.aborted && !response.destroyed) response.write(`event: error\ndata: ${JSON.stringify({ error: 'The model connection dropped. Please try again.' })}\n\n`);
  }
  response.off?.('close', onClose);
  if (!response.destroyed) response.end();
  return true;
}
