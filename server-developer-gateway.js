/* ============================================================
   TOOLBOX — Developer API & Managed AI Gateway (/api/developer/v1/*)

   Runtime data plane for applications registered on developers.tlbox.app.

   Endpoints:
     GET  /api/developer/v1/health                Gateway & provider readiness
     GET  /api/developer/v1/ai/models             Live configured model catalogue
     GET  /api/developer/v1/apps/me               Verify credential & app identity (scope: apps:read)
     GET  /api/developer/v1/usage                 Application usage summary (scope: usage:read)
     GET  /api/developer/v1/loom/packages         Authenticated Loom Registry lookup (scope: loom:read)
     GET  /api/developer/v1/store/app             Linked Toolbox App Store record (scope: apps:read)
     POST /api/developer/v1/ai/chat/completions   Three-Identity Managed AI proxy (scope: ai:invoke)

   Security & Architecture:
     * Single source of truth: validates SHA-256 hashes against Supabase
       public.developer_api_keys, public.developer_applications,
       public.developer_profiles, public.developer_ai_entitlements, and
       public.developer_app_ai_policies via service_role.
     * Enforces all six checks of the Three-Identity Entitlement Contract:
       1. Application identity & active lifecycle
       2. API key hash (constant-time), unrevoked, unexpired, scope, origin
       3. Developer AI platform entitlement (separate from ordinary access)
       4. Per-application AI policy, capability, and model allowlists
       5. Independent Toolbox end-user identity & subscription/credit entitlement
       6. Effective RPM rate limit & monthly request/token budgets
     * Records real API and AI telemetry into developer_api_usage_events
       and developer_ai_usage_events (never fabricated).
     * Never exposes provider secrets, service-role keys, or raw stack traces.
   ============================================================ */

import crypto, { randomUUID } from 'node:crypto';
import { developerAiProviders } from './server-assistant.js';
import { creditsEnabled } from './server-assistant-credits.js';
import { activePlan } from './server-lib/plans.js';
import { isTestAccountEmail } from './server-lib/account-policy.js';
import { isAllowedRequestOrigin, isLocalDevelopmentRequest, privateResponseHeaders } from './server-security.js';

const CANONICAL_SUPER_ADMIN_EMAIL = 'meyigbenee@icloud.com';
const API_KEY_FORMAT_RE = /^tlbox_(live|test)_[A-Za-z0-9]{6,16}_[A-Za-z0-9]{20,64}$/;
const ALLOWED_AI_CAPABILITIES = new Set(['text_generation', 'conversational', 'embeddings', 'classification']);
const MAX_AI_BODY_BYTES = 256 * 1024;
const MAX_AI_MESSAGES = 128;
const MAX_AI_OUTPUT_TOKENS = 4096;
const LAST_USED_TOUCH_INTERVAL_MS = 30_000;

const setting = (value) => String(value ?? '').trim().replace(/^(['"])(.*)\1$/, '$2').trim();

export function hashDeveloperApiKey(plaintextKey) {
  return crypto.createHash('sha256').update(String(plaintextKey || ''), 'utf8').digest('hex');
}

export function verifyDeveloperApiKeyHash(plaintextKey, storedHexHash) {
  if (!plaintextKey || !/^[a-f0-9]{64}$/.test(String(storedHexHash || ''))) {
    return false;
  }
  const actual = Buffer.from(hashDeveloperApiKey(plaintextKey), 'hex');
  const expected = Buffer.from(String(storedHexHash), 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

export function extractDeveloperApiKey(request) {
  const xKey = String(request.headers?.['x-toolbox-api-key'] || '').trim();
  if (xKey) return xKey;
  const auth = String(request.headers?.authorization || '').trim();
  if (/^Bearer\s+/i.test(auth)) {
    const token = auth.replace(/^Bearer\s+/i, '').trim();
    if (token.startsWith('tlbox_')) return token;
  }
  return null;
}

export function extractEndUserToken(request) {
  const raw = String(
    request.headers?.['x-toolbox-user-token'] ||
      request.headers?.['x-toolbox-end-user-token'] ||
      '',
  ).trim();
  if (!raw) return null;
  return /^Bearer\s+/i.test(raw) ? raw.replace(/^Bearer\s+/i, '').trim() : raw;
}

function estimatePromptTokens(messages, maxTokens = 512) {
  const bytes = Buffer.byteLength(JSON.stringify(messages || []), 'utf8');
  return Math.max(1, Math.ceil(bytes / 4) + Math.min(Math.max(0, Number(maxTokens) || 0), MAX_AI_OUTPUT_TOKENS));
}

function parseSafeNonNegativeInt(value) {
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= 0 && n <= 10_000_000 ? n : 0;
}

/**
 * Pure six-check Three-Identity AI Gateway Entitlement Verifier.
 * Mirrors developers.tlbox.app/src/lib/entitlements/ai-gateway.ts.
 */
export function verifyDeveloperAiEntitlement(input) {
  const nowMs = input.nowMs ?? Date.now();

  // 1. Application identity & active lifecycle
  if (input.application.status !== 'active') {
    return {
      allowed: false,
      httpStatus: 403,
      code: 'APP_INACTIVE',
      reason: 'The target application is paused or archived.',
    };
  }

  // 2. Application credential validity & scope
  if (input.apiKey.applicationId !== input.application.id) {
    return {
      allowed: false,
      httpStatus: 403,
      code: 'KEY_APPLICATION_MISMATCH',
      reason: 'The provided credential does not belong to this application.',
    };
  }
  if (input.apiKey.revokedAt) {
    return {
      allowed: false,
      httpStatus: 401,
      code: 'KEY_REVOKED',
      reason: 'This API key has been revoked.',
    };
  }
  if (input.apiKey.expiresAt && Date.parse(input.apiKey.expiresAt) <= nowMs) {
    return {
      allowed: false,
      httpStatus: 401,
      code: 'KEY_EXPIRED',
      reason: 'This API key has expired.',
    };
  }
  if (!Array.isArray(input.apiKey.scopes) || !input.apiKey.scopes.includes('ai:invoke')) {
    return {
      allowed: false,
      httpStatus: 403,
      code: 'KEY_SCOPE_MISSING',
      reason: 'This API key does not include the ai:invoke permission.',
    };
  }

  // 3. Developer AI platform entitlement (separate from ordinary developer access)
  if (!input.developerEntitlement || input.developerEntitlement.status !== 'active') {
    const status = input.developerEntitlement?.status || 'not_enabled';
    return {
      allowed: false,
      httpStatus: 403,
      code: 'DEVELOPER_AI_NOT_ENABLED',
      reason: `Developer AI platform access is currently ${status}.`,
    };
  }

  // 4. Per-application AI policy, capability, and model permissions
  if (!input.appPolicy || !input.appPolicy.enabled) {
    return {
      allowed: false,
      httpStatus: 403,
      code: 'APP_AI_DISABLED',
      reason: 'Toolbox AI is not enabled for this application.',
    };
  }
  if (
    Array.isArray(input.appPolicy.allowed_capabilities) &&
    input.appPolicy.allowed_capabilities.length > 0 &&
    !input.appPolicy.allowed_capabilities.includes(input.request.capability)
  ) {
    return {
      allowed: false,
      httpStatus: 403,
      code: 'CAPABILITY_NOT_ALLOWED',
      reason: `Capability "${input.request.capability}" is not permitted for this application.`,
    };
  }
  if (
    Array.isArray(input.developerEntitlement.allowed_models) &&
    input.developerEntitlement.allowed_models.length > 0 &&
    !input.developerEntitlement.allowed_models.includes(input.request.model)
  ) {
    return {
      allowed: false,
      httpStatus: 403,
      code: 'MODEL_NOT_ALLOWED',
      reason: `Model "${input.request.model}" is not included in the developer AI entitlement.`,
    };
  }
  if (
    Array.isArray(input.appPolicy.allowed_models) &&
    input.appPolicy.allowed_models.length > 0 &&
    !input.appPolicy.allowed_models.includes(input.request.model)
  ) {
    return {
      allowed: false,
      httpStatus: 403,
      code: 'MODEL_NOT_ALLOWED',
      reason: `Model "${input.request.model}" is not permitted by this application's AI policy.`,
    };
  }

  // 5. Independent end-user identity & subscription/credit entitlement
  if (input.appPolicy.require_end_user_entitlement !== false) {
    if (!input.endUser?.authenticated || !input.endUser.userId) {
      return {
        allowed: false,
        httpStatus: 401,
        code: 'END_USER_UNAUTHENTICATED',
        reason: 'A verified Toolbox end-user token (X-Toolbox-User-Token) is required for AI requests.',
      };
    }
    if (!input.endUser.hasAiCreditAllowance) {
      return {
        allowed: false,
        httpStatus: 403,
        code: 'END_USER_ENTITLEMENT_REQUIRED',
        reason: 'The end user does not hold an active Toolbox AI entitlement or credit allowance.',
      };
    }
  }

  // 6. Rate limits and monthly consumption budgets
  const effectiveRpm = Math.min(
    Number(input.apiKey.rateLimitRpm) || 60,
    Number(input.appPolicy.rate_limit_rpm) || 30,
    Number(input.developerEntitlement.rate_limit_rpm) > 0
      ? Number(input.developerEntitlement.rate_limit_rpm)
      : Number.MAX_SAFE_INTEGER,
  );
  if (input.request.currentMinuteRequests >= effectiveRpm) {
    return {
      allowed: false,
      httpStatus: 429,
      code: 'RATE_LIMIT_EXCEEDED',
      reason: `Rate limit of ${effectiveRpm} requests per minute reached.`,
      effectiveRateLimitRpm: effectiveRpm,
    };
  }
  if (
    Number(input.developerEntitlement.monthly_request_limit) > 0 &&
    input.request.currentMonthDeveloperRequests >= Number(input.developerEntitlement.monthly_request_limit)
  ) {
    return {
      allowed: false,
      httpStatus: 429,
      code: 'DEVELOPER_LIMIT_EXCEEDED',
      reason: 'Developer monthly AI request allowance has been reached.',
    };
  }
  if (
    Number(input.developerEntitlement.monthly_token_limit) > 0 &&
    input.request.currentMonthDeveloperTokens + input.request.estimatedTokens >
      Number(input.developerEntitlement.monthly_token_limit)
  ) {
    return {
      allowed: false,
      httpStatus: 429,
      code: 'DEVELOPER_LIMIT_EXCEEDED',
      reason: 'Developer monthly AI token allowance has been reached.',
    };
  }
  if (
    Number(input.appPolicy.monthly_token_budget) > 0 &&
    input.request.currentMonthAppTokens + input.request.estimatedTokens >
      Number(input.appPolicy.monthly_token_budget)
  ) {
    return {
      allowed: false,
      httpStatus: 429,
      code: 'APP_BUDGET_EXCEEDED',
      reason: 'Application monthly AI token budget has been reached.',
    };
  }

  return {
    allowed: true,
    effectiveRateLimitRpm: effectiveRpm,
  };
}

function buildLiveModelCatalogue(providers, env) {
  const overrideJson = setting(env.TOOLBOX_AI_MODELS_JSON);
  if (overrideJson) {
    try {
      const parsed = JSON.parse(overrideJson);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed
          .filter((item) => item && typeof item.id === 'string' && typeof item.provider === 'string')
          .map((item) => ({
            id: item.id,
            name: String(item.name || item.id),
            provider: String(item.provider),
            capability: ALLOWED_AI_CAPABILITIES.has(item.capability) ? item.capability : 'conversational',
            ...(Number.isInteger(item.contextWindow) && item.contextWindow > 0 ? { contextWindow: item.contextWindow } : {}),
            status: ['available', 'preview', 'restricted'].includes(item.status) ? item.status : 'available',
            ...(item.description ? { description: String(item.description) } : {}),
          }));
      }
    } catch {
      // Fall through to live configured server providers
    }
  }

  const seen = new Set();
  const models = [];
  for (const provider of providers) {
    for (const modelId of provider.models || []) {
      if (!modelId || seen.has(modelId)) continue;
      seen.add(modelId);
      models.push({
        id: modelId,
        name: modelId,
        provider: provider.label || provider.id,
        capability: 'conversational',
        status: 'available',
        description: provider.vision
          ? `Managed ${provider.label || provider.id} model with multimodal input support.`
          : `Managed ${provider.label || provider.id} text and conversational model.`,
      });
    }
  }
  return models;
}

function resolveModelProvider(requestedModel, providers) {
  for (const provider of providers) {
    if (Array.isArray(provider.models) && provider.models.includes(requestedModel)) {
      return { provider, model: requestedModel };
    }
  }
  return null;
}

export function createDeveloperGatewayHandler({
  env = process.env,
  fetcher = fetch,
  now = Date.now,
  getProviders = developerAiProviders,
} = {}) {
  const rateBuckets = new Map(); // bucketKey -> number[] timestamps within 60s
  const lastTouched = new Map(); // keyId -> ms

  const supabaseUrl = () => setting(env.SUPABASE_URL || env.VITE_SUPABASE_URL).replace(/\/+$/, '');
  const serviceKey = () => setting(env.SUPABASE_SERVICE_ROLE_KEY);
  const anonKey = () => setting(env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY || env.SUPABASE_SERVICE_ROLE_KEY);
  const dbConfigured = () => Boolean(supabaseUrl() && serviceKey());

  function sendJson(response, status, payload, extraHeaders = {}) {
    const body = JSON.stringify(payload);
    response.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': String(Buffer.byteLength(body, 'utf8')),
      ...extraHeaders,
    });
    response.end(body);
  }

  function applyPublicCors(request, response) {
    const origin = String(request.headers?.origin || '').trim();
    if (!origin) return true;
    const isPortalOrigin =
      origin === 'https://developers.tlbox.app' ||
      origin === 'https://tlbox.app' ||
      origin === 'https://admin.tlbox.app' ||
      isAllowedRequestOrigin(origin, request);
    if (isPortalOrigin) {
      response.setHeader('Access-Control-Allow-Origin', origin);
      response.setHeader('Vary', 'Origin');
      return true;
    }
    return false;
  }

  function checkAndRecordRateLimit(bucketKey, limitRpm, { record = true } = {}) {
    const currentMs = now();
    const windowMs = 60_000;
    const hits = (rateBuckets.get(bucketKey) || []).filter((ts) => currentMs - ts < windowMs);
    const currentCount = hits.length;
    if (currentCount >= limitRpm) {
      const oldest = hits[0] ?? currentMs;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - currentMs) / 1000));
      rateBuckets.set(bucketKey, hits);
      return { allowed: false, currentCount, retryAfterSec };
    }
    if (record) {
      hits.push(currentMs);
      rateBuckets.set(bucketKey, hits);
      if (rateBuckets.size > 5000) {
        const oldestKey = rateBuckets.keys().next().value;
        if (oldestKey !== undefined) rateBuckets.delete(oldestKey);
      }
    }
    return { allowed: true, currentCount, retryAfterSec: 0 };
  }

  async function dbRequest(path, { method = 'GET', body, profile = 'public', prefer } = {}) {
    const base = supabaseUrl();
    const key = serviceKey();
    if (!base || !key) {
      const err = new Error('Developer gateway database is not configured.');
      err.status = 503;
      err.code = 'GATEWAY_UNCONFIGURED';
      throw err;
    }
    const headers = {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
    };
    if (profile && profile !== 'public') {
      headers['Accept-Profile'] = profile;
      headers['Content-Profile'] = profile;
    }
    if (prefer) headers.Prefer = prefer;

    const res = await fetcher(`${base}/rest/v1/${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      const detail = typeof res.text === 'function' ? await res.text().catch(() => '') : '';
      const err = new Error(`Database request failed (${res.status}).`);
      err.status = res.status;
      err.detail = String(detail).slice(0, 240);
      throw err;
    }
    if (res.status === 204) return null;
    return res.json();
  }

  async function readJsonBody(request, maxBytes = MAX_AI_BODY_BYTES) {
    let total = 0;
    const chunks = [];
    for await (const chunk of request) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > maxBytes) {
        const err = new Error(`Request body exceeds the ${Math.round(maxBytes / 1024)} KB limit.`);
        err.status = 413;
        err.code = 'PAYLOAD_TOO_LARGE';
        throw err;
      }
      chunks.push(buf);
    }
    const raw = Buffer.concat(chunks).toString('utf8');
    if (!raw.trim()) return {};
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        const err = new Error('Request body must be a JSON object.');
        err.status = 400;
        err.code = 'INVALID_JSON';
        throw err;
      }
      return parsed;
    } catch (e) {
      if (e?.status) throw e;
      const err = new Error('Malformed JSON request body.');
      err.status = 400;
      err.code = 'INVALID_JSON';
      throw err;
    }
  }

  async function isApprovedDeveloper(userId, profileRow) {
    if (!profileRow || profileRow.status !== 'active') return false;
    if (profileRow.approved === true) return true;
    // Allow Super Administrators even if their developer_profiles.approved flag predates migration
    try {
      const adminRows = await dbRequest(
        `admin_accounts?user_id=eq.${encodeURIComponent(userId)}&role=eq.super_admin&status=eq.active&select=user_id&limit=1`,
        { profile: 'toolbox_private' },
      );
      if (Array.isArray(adminRows) && adminRows.length > 0) return true;
    } catch {
      // Fall back to canonical email verification via auth admin endpoint
    }
    try {
      const userRes = await fetcher(`${supabaseUrl()}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
        headers: { apikey: serviceKey(), Authorization: `Bearer ${serviceKey()}` },
        signal: AbortSignal.timeout(8_000),
      });
      if (userRes.ok) {
        const userJson = await userRes.json();
        if (String(userJson?.email || '').toLowerCase().trim() === CANONICAL_SUPER_ADMIN_EMAIL) {
          return true;
        }
      }
    } catch {
      // Ignore and fail closed
    }
    return false;
  }

  function recordApiUsageAsync({
    applicationId,
    apiKeyId,
    developerUserId,
    endUserId = null,
    requestType = 'api',
    endpoint,
    method,
    statusCode,
    latencyMs,
    errorCode = null,
  }) {
    if (!dbConfigured() || !applicationId || !developerUserId) return;
    dbRequest('developer_api_usage_events', {
      method: 'POST',
      prefer: 'return=minimal',
      body: {
        application_id: applicationId,
        api_key_id: apiKeyId || null,
        developer_user_id: developerUserId,
        end_user_id: endUserId || null,
        request_type: requestType,
        endpoint,
        method,
        status_code: statusCode,
        latency_ms: Math.max(0, Math.round(latencyMs)),
        error_code: errorCode || null,
      },
    }).catch((err) => {
      console.warn('[developer-gateway] Failed to record API usage event:', err?.message || err);
    });
  }

  function recordAiUsageAsync({
    applicationId,
    apiKeyId,
    developerUserId,
    endUserId = null,
    endUserPlan = null,
    provider,
    model,
    capability,
    promptTokens = 0,
    completionTokens = 0,
    latencyMs = 0,
    status,
    errorCode = null,
  }) {
    if (!dbConfigured() || !applicationId || !developerUserId) return;
    dbRequest('developer_ai_usage_events', {
      method: 'POST',
      prefer: 'return=minimal',
      body: {
        application_id: applicationId,
        api_key_id: apiKeyId || null,
        developer_user_id: developerUserId,
        end_user_id: endUserId || null,
        end_user_plan: ['free', 'plus', 'pro'].includes(endUserPlan) ? endUserPlan : null,
        provider: String(provider || 'unknown'),
        model: String(model || 'unknown'),
        capability: ALLOWED_AI_CAPABILITIES.has(capability) ? capability : 'conversational',
        prompt_tokens: parseSafeNonNegativeInt(promptTokens),
        completion_tokens: parseSafeNonNegativeInt(completionTokens),
        latency_ms: Math.max(0, Math.round(latencyMs)),
        status,
        error_code: errorCode || null,
      },
    }).catch((err) => {
      console.warn('[developer-gateway] Failed to record AI usage event:', err?.message || err);
    });
  }

  function touchKeyAndAppAsync(apiKeyId, applicationId) {
    const currentMs = now();
    const prev = lastTouched.get(apiKeyId) || 0;
    if (currentMs - prev < LAST_USED_TOUCH_INTERVAL_MS) return;
    lastTouched.set(apiKeyId, currentMs);
    if (lastTouched.size > 5000) {
      const oldest = lastTouched.keys().next().value;
      if (oldest !== undefined) lastTouched.delete(oldest);
    }
    const iso = new Date(currentMs).toISOString();
    dbRequest(`developer_api_keys?id=eq.${encodeURIComponent(apiKeyId)}`, {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: { last_used_at: iso },
    }).catch(() => {});
    dbRequest(`developer_applications?id=eq.${encodeURIComponent(applicationId)}`, {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: { last_active_at: iso },
    }).catch(() => {});
  }

  async function authenticateApiKey(request, response, { requiredScope = null } = {}) {
    const plaintextKey = extractDeveloperApiKey(request);
    if (!plaintextKey) {
      return {
        ok: false,
        status: 401,
        code: 'API_KEY_REQUIRED',
        error: 'Provide a Toolbox application API key via Authorization: Bearer tlbox_... or X-Toolbox-API-Key.',
      };
    }
    if (!API_KEY_FORMAT_RE.test(plaintextKey)) {
      return {
        ok: false,
        status: 401,
        code: 'API_KEY_INVALID_FORMAT',
        error: 'The provided API key format is invalid.',
      };
    }
    if (!dbConfigured()) {
      return {
        ok: false,
        status: 503,
        code: 'GATEWAY_UNCONFIGURED',
        error: 'The Developer Gateway database is not configured on this server.',
      };
    }

    const keyHash = hashDeveloperApiKey(plaintextKey);
    let keyRows;
    try {
      keyRows = await dbRequest(
        `developer_api_keys?key_hash=eq.${encodeURIComponent(keyHash)}&select=id,application_id,owner_user_id,name,environment,key_prefix,key_hash,scopes,rate_limit_rpm,allowed_origins,expires_at,revoked_at,created_at&limit=1`,
      );
    } catch {
      return {
        ok: false,
        status: 503,
        code: 'AUTH_LOOKUP_UNAVAILABLE',
        error: 'Credential verification is temporarily unavailable.',
      };
    }

    const keyRow = Array.isArray(keyRows) ? keyRows[0] : null;
    if (!keyRow || !verifyDeveloperApiKeyHash(plaintextKey, keyRow.key_hash)) {
      return {
        ok: false,
        status: 401,
        code: 'API_KEY_INVALID',
        error: 'Invalid API key.',
      };
    }

    // Fetch application and developer profile in parallel
    let appRow = null;
    let profileRow = null;
    try {
      const [apps, profiles] = await Promise.all([
        dbRequest(
          `developer_applications?id=eq.${encodeURIComponent(keyRow.application_id)}&select=id,owner_user_id,organization_id,name,slug,description,category,environment,status,capabilities,store_app_id,homepage_url,last_active_at,created_at,updated_at&limit=1`,
        ),
        dbRequest(
          `developer_profiles?user_id=eq.${encodeURIComponent(keyRow.owner_user_id)}&select=user_id,handle,display_name,status,approved,verified,loom_publisher_handle&limit=1`,
        ),
      ]);
      appRow = Array.isArray(apps) ? apps[0] : null;
      profileRow = Array.isArray(profiles) ? profiles[0] : null;
    } catch {
      return {
        ok: false,
        status: 503,
        code: 'AUTH_LOOKUP_UNAVAILABLE',
        error: 'Application verification is temporarily unavailable.',
      };
    }

    const ctx = { apiKey: keyRow, application: appRow, developerProfile: profileRow };

    if (keyRow.revoked_at) {
      return { ok: false, status: 401, code: 'KEY_REVOKED', error: 'This API key has been revoked.', ctx };
    }
    if (keyRow.expires_at && Date.parse(keyRow.expires_at) <= now()) {
      return { ok: false, status: 401, code: 'KEY_EXPIRED', error: 'This API key has expired.', ctx };
    }
    if (!appRow) {
      return { ok: false, status: 404, code: 'APP_NOT_FOUND', error: 'Registered application not found.', ctx };
    }
    if (appRow.status !== 'active') {
      return { ok: false, status: 403, code: 'APP_INACTIVE', error: 'The target application is paused or archived.', ctx };
    }

    const approved = await isApprovedDeveloper(keyRow.owner_user_id, profileRow);
    if (!approved) {
      return {
        ok: false,
        status: 403,
        code: 'DEVELOPER_NOT_APPROVED',
        error: 'The owning developer account is not active or approved for platform API access.',
        ctx,
      };
    }

    // Origin restriction check for browser-originated requests
    const origin = String(request.headers?.origin || '').trim();
    if (origin) {
      const allowedOrigins = Array.isArray(keyRow.allowed_origins)
        ? keyRow.allowed_origins.map((o) => String(o || '').trim().replace(/\/+$/, '')).filter(Boolean)
        : [];
      const normalizedOrigin = origin.replace(/\/+$/, '');
      const portalAllowed =
        normalizedOrigin === 'https://developers.tlbox.app' ||
        normalizedOrigin === 'https://tlbox.app' ||
        isLocalDevelopmentRequest(request);
      if (allowedOrigins.length > 0) {
        if (!allowedOrigins.includes(normalizedOrigin)) {
          return {
            ok: false,
            status: 403,
            code: 'ORIGIN_NOT_ALLOWED',
            error: 'This browser origin is not allowed for the supplied API key.',
            ctx,
          };
        }
        response.setHeader('Access-Control-Allow-Origin', origin);
        response.setHeader('Vary', 'Origin');
      } else if (portalAllowed) {
        response.setHeader('Access-Control-Allow-Origin', origin);
        response.setHeader('Vary', 'Origin');
      } else {
        return {
          ok: false,
          status: 403,
          code: 'ORIGIN_NOT_ALLOWED',
          error: 'Browser cross-origin requests require configuring allowed_origins on this API key.',
          ctx,
        };
      }
    }

    if (requiredScope && (!Array.isArray(keyRow.scopes) || !keyRow.scopes.includes(requiredScope))) {
      return {
        ok: false,
        status: 403,
        code: 'KEY_SCOPE_MISSING',
        error: `This API key does not include the "${requiredScope}" scope.`,
        ctx,
      };
    }

    return { ok: true, ctx };
  }

  async function verifyEndUserEntitlement(endUserToken) {
    if (!endUserToken) {
      return {
        authenticated: false,
        userId: null,
        activePlan: 'free',
        hasAiCreditAllowance: false,
      };
    }
    const base = supabaseUrl();
    const key = anonKey();
    if (!base || !key) {
      return {
        authenticated: false,
        userId: null,
        activePlan: 'free',
        hasAiCreditAllowance: false,
      };
    }
    let user = null;
    try {
      const res = await fetcher(`${base}/auth/v1/user`, {
        headers: { apikey: key, Authorization: `Bearer ${endUserToken}` },
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) {
        return { authenticated: false, userId: null, activePlan: 'free', hasAiCreditAllowance: false };
      }
      user = await res.json();
    } catch {
      return { authenticated: false, userId: null, activePlan: 'free', hasAiCreditAllowance: false };
    }

    if (!user?.id || isTestAccountEmail(user.email)) {
      return { authenticated: false, userId: null, activePlan: 'free', hasAiCreditAllowance: false };
    }

    const email = String(user.email || '').toLowerCase().trim();
    const isFounder = email === CANONICAL_SUPER_ADMIN_EMAIL;

    // 1. Resolve active Toolbox subscription plan from toolbox_private.subscriptions
    let userPlan = 'free';
    try {
      const subRows = await dbRequest(
        `subscriptions?user_id=eq.${encodeURIComponent(user.id)}&select=plan,status,current_period_end&limit=1`,
        { profile: 'toolbox_private' },
      );
      const sub = Array.isArray(subRows) ? subRows[0] : null;
      if (sub) {
        userPlan = activePlan(
          {
            plan: sub.plan,
            status: sub.status,
            currentPeriodEnd: sub.current_period_end,
          },
          now(),
        );
      }
    } catch {
      // Keep default 'free' if subscriptions table is absent
    }

    // 2. Independently verify AI credit allowance via assistant_credit_summary when enabled
    let hasAiCreditAllowance = isFounder || userPlan === 'plus' || userPlan === 'pro';
    if (!hasAiCreditAllowance && creditsEnabled()) {
      try {
        const creditRes = await fetcher(`${base}/rest/v1/rpc/assistant_credit_summary`, {
          method: 'POST',
          headers: {
            apikey: key,
            Authorization: `Bearer ${endUserToken}`,
            'Content-Type': 'application/json',
          },
          body: '{}',
          signal: AbortSignal.timeout(8_000),
        });
        if (creditRes.ok) {
          const summary = await creditRes.json();
          const remaining = Number(
            summary?.remaining ??
              summary?.remainingCredits ??
              summary?.creditsRemaining ??
              summary?.balance ??
              0,
          );
          if (summary?.unlimited === true || summary?.isUnlimited === true || (Number.isFinite(remaining) && remaining > 0)) {
            hasAiCreditAllowance = true;
          }
        }
      } catch {
        // Fail closed for free users if credits cannot be verified
      }
    }

    return {
      authenticated: true,
      userId: String(user.id),
      activePlan: userPlan,
      hasAiCreditAllowance,
    };
  }

  async function loadCurrentMonthAiUsage(developerUserId, applicationId) {
    const startOfMonth = new Date(now());
    startOfMonth.setUTCDate(1);
    startOfMonth.setUTCHours(0, 0, 0, 0);
    const isoStart = startOfMonth.toISOString();

    const rows = await dbRequest(
      `developer_ai_usage_events?developer_user_id=eq.${encodeURIComponent(developerUserId)}&status=eq.succeeded&created_at=gte.${encodeURIComponent(isoStart)}&select=application_id,total_tokens&limit=10000`,
    );
    const list = Array.isArray(rows) ? rows : [];
    let developerRequests = 0;
    let developerTokens = 0;
    let appTokens = 0;
    for (const row of list) {
      developerRequests += 1;
      const tokens = Number(row.total_tokens) || 0;
      developerTokens += tokens;
      if (row.application_id === applicationId) {
        appTokens += tokens;
      }
    }
    return { developerRequests, developerTokens, appTokens };
  }

  async function handleHealth(request, response) {
    applyPublicCors(request, response);
    const providers = getProviders();
    const models = buildLiveModelCatalogue(providers, env);
    sendJson(response, 200, {
      ok: true,
      service: 'toolbox-developer-gateway',
      version: 'v1',
      databaseConfigured: dbConfigured(),
      aiProvidersConfigured: providers.length,
      modelsCount: models.length,
    });
    return true;
  }

  async function handleAiModels(request, response) {
    const startedAt = now();
    const hasKey = Boolean(extractDeveloperApiKey(request));
    const providers = getProviders();
    let models = buildLiveModelCatalogue(providers, env);

    if (!hasKey) {
      applyPublicCors(request, response);
      sendJson(response, 200, {
        ok: true,
        configured: models.length > 0,
        models,
      });
      return true;
    }

    const auth = await authenticateApiKey(request, response, { requiredScope: 'apps:read' });
    if (!auth.ok) {
      if (auth.ctx?.application && auth.ctx?.apiKey) {
        recordApiUsageAsync({
          applicationId: auth.ctx.application.id,
          apiKeyId: auth.ctx.apiKey.id,
          developerUserId: auth.ctx.apiKey.owner_user_id,
          endpoint: '/api/developer/v1/ai/models',
          method: 'GET',
          statusCode: auth.status,
          latencyMs: now() - startedAt,
          errorCode: auth.code,
        });
      }
      sendJson(response, auth.status, { ok: false, code: auth.code, error: auth.error });
      return true;
    }

    const { apiKey, application } = auth.ctx;
    const rl = checkAndRecordRateLimit(`api:${apiKey.id}`, apiKey.rate_limit_rpm);
    if (!rl.allowed) {
      recordApiUsageAsync({
        applicationId: application.id,
        apiKeyId: apiKey.id,
        developerUserId: apiKey.owner_user_id,
        endpoint: '/api/developer/v1/ai/models',
        method: 'GET',
        statusCode: 429,
        latencyMs: now() - startedAt,
        errorCode: 'RATE_LIMIT_EXCEEDED',
      });
      sendJson(
        response,
        429,
        { ok: false, code: 'RATE_LIMIT_EXCEEDED', error: `Rate limit of ${apiKey.rate_limit_rpm} requests/min exceeded.` },
        { 'Retry-After': String(rl.retryAfterSec) },
      );
      return true;
    }

    let entitlementStatus = 'not_enabled';
    let appPolicyEnabled = false;
    try {
      const [entRows, polRows] = await Promise.all([
        dbRequest(`developer_ai_entitlements?developer_user_id=eq.${encodeURIComponent(apiKey.owner_user_id)}&select=status,allowed_models&limit=1`),
        dbRequest(`developer_app_ai_policies?application_id=eq.${encodeURIComponent(application.id)}&select=enabled,allowed_models,allowed_capabilities&limit=1`),
      ]);
      const ent = Array.isArray(entRows) ? entRows[0] : null;
      const pol = Array.isArray(polRows) ? polRows[0] : null;
      if (ent) {
        entitlementStatus = ent.status;
        if (Array.isArray(ent.allowed_models) && ent.allowed_models.length > 0) {
          models = models.filter((m) => ent.allowed_models.includes(m.id));
        }
      }
      if (pol) {
        appPolicyEnabled = Boolean(pol.enabled);
        if (Array.isArray(pol.allowed_models) && pol.allowed_models.length > 0) {
          models = models.filter((m) => pol.allowed_models.includes(m.id));
        }
      }
    } catch {
      // Keep full configured list if optional policy read fails
    }

    touchKeyAndAppAsync(apiKey.id, application.id);
    recordApiUsageAsync({
      applicationId: application.id,
      apiKeyId: apiKey.id,
      developerUserId: apiKey.owner_user_id,
      endpoint: '/api/developer/v1/ai/models',
      method: 'GET',
      statusCode: 200,
      latencyMs: now() - startedAt,
    });

    sendJson(response, 200, {
      ok: true,
      configured: models.length > 0,
      entitlementStatus,
      applicationAiEnabled: appPolicyEnabled,
      models,
    });
    return true;
  }

  async function handleAppsMe(request, response) {
    const startedAt = now();
    const auth = await authenticateApiKey(request, response, { requiredScope: 'apps:read' });
    if (!auth.ok) {
      if (auth.ctx?.application && auth.ctx?.apiKey) {
        recordApiUsageAsync({
          applicationId: auth.ctx.application.id,
          apiKeyId: auth.ctx.apiKey.id,
          developerUserId: auth.ctx.apiKey.owner_user_id,
          endpoint: '/api/developer/v1/apps/me',
          method: 'GET',
          statusCode: auth.status,
          latencyMs: now() - startedAt,
          errorCode: auth.code,
        });
      }
      sendJson(response, auth.status, { ok: false, code: auth.code, error: auth.error });
      return true;
    }

    const { apiKey, application, developerProfile } = auth.ctx;
    const rl = checkAndRecordRateLimit(`api:${apiKey.id}`, apiKey.rate_limit_rpm);
    if (!rl.allowed) {
      recordApiUsageAsync({
        applicationId: application.id,
        apiKeyId: apiKey.id,
        developerUserId: apiKey.owner_user_id,
        endpoint: '/api/developer/v1/apps/me',
        method: 'GET',
        statusCode: 429,
        latencyMs: now() - startedAt,
        errorCode: 'RATE_LIMIT_EXCEEDED',
      });
      sendJson(
        response,
        429,
        { ok: false, code: 'RATE_LIMIT_EXCEEDED', error: `Rate limit of ${apiKey.rate_limit_rpm} requests/min exceeded.` },
        { 'Retry-After': String(rl.retryAfterSec) },
      );
      return true;
    }

    touchKeyAndAppAsync(apiKey.id, application.id);
    recordApiUsageAsync({
      applicationId: application.id,
      apiKeyId: apiKey.id,
      developerUserId: apiKey.owner_user_id,
      endpoint: '/api/developer/v1/apps/me',
      method: 'GET',
      statusCode: 200,
      latencyMs: now() - startedAt,
    });

    sendJson(response, 200, {
      ok: true,
      application: {
        id: application.id,
        name: application.name,
        slug: application.slug,
        description: application.description,
        category: application.category,
        environment: application.environment,
        status: application.status,
        capabilities: application.capabilities,
        store_app_id: application.store_app_id ?? null,
        created_at: application.created_at,
      },
      developer: developerProfile
        ? {
            handle: developerProfile.handle,
            display_name: developerProfile.display_name,
            verified: Boolean(developerProfile.verified),
            loom_publisher_handle: developerProfile.loom_publisher_handle ?? null,
          }
        : null,
      credential: {
        id: apiKey.id,
        name: apiKey.name,
        key_prefix: apiKey.key_prefix,
        environment: apiKey.environment,
        scopes: apiKey.scopes,
        rate_limit_rpm: apiKey.rate_limit_rpm,
        expires_at: apiKey.expires_at,
      },
    });
    return true;
  }

  async function handleUsage(request, response, url) {
    const startedAt = now();
    const auth = await authenticateApiKey(request, response, { requiredScope: 'usage:read' });
    if (!auth.ok) {
      if (auth.ctx?.application && auth.ctx?.apiKey) {
        recordApiUsageAsync({
          applicationId: auth.ctx.application.id,
          apiKeyId: auth.ctx.apiKey.id,
          developerUserId: auth.ctx.apiKey.owner_user_id,
          endpoint: '/api/developer/v1/usage',
          method: 'GET',
          statusCode: auth.status,
          latencyMs: now() - startedAt,
          errorCode: auth.code,
        });
      }
      sendJson(response, auth.status, { ok: false, code: auth.code, error: auth.error });
      return true;
    }

    const { apiKey, application } = auth.ctx;
    const rl = checkAndRecordRateLimit(`api:${apiKey.id}`, apiKey.rate_limit_rpm);
    if (!rl.allowed) {
      recordApiUsageAsync({
        applicationId: application.id,
        apiKeyId: apiKey.id,
        developerUserId: apiKey.owner_user_id,
        endpoint: '/api/developer/v1/usage',
        method: 'GET',
        statusCode: 429,
        latencyMs: now() - startedAt,
        errorCode: 'RATE_LIMIT_EXCEEDED',
      });
      sendJson(
        response,
        429,
        { ok: false, code: 'RATE_LIMIT_EXCEEDED', error: `Rate limit of ${apiKey.rate_limit_rpm} requests/min exceeded.` },
        { 'Retry-After': String(rl.retryAfterSec) },
      );
      return true;
    }

    const rawDays = Number(url.searchParams.get('days') || 30);
    const days = [7, 30, 90].includes(rawDays) ? rawDays : 30;
    const sinceIso = new Date(now() - days * 86_400_000).toISOString();

    let apiRows = [];
    let aiRows = [];
    try {
      const [apiRes, aiRes] = await Promise.all([
        dbRequest(
          `developer_api_usage_events?application_id=eq.${encodeURIComponent(application.id)}&created_at=gte.${encodeURIComponent(sinceIso)}&select=endpoint,method,status_code,latency_ms,request_type,created_at&order=created_at.desc&limit=500`,
        ),
        dbRequest(
          `developer_ai_usage_events?application_id=eq.${encodeURIComponent(application.id)}&created_at=gte.${encodeURIComponent(sinceIso)}&select=provider,model,capability,prompt_tokens,completion_tokens,total_tokens,latency_ms,status,created_at&order=created_at.desc&limit=500`,
        ),
      ]);
      apiRows = Array.isArray(apiRes) ? apiRes : [];
      aiRows = Array.isArray(aiRes) ? aiRes : [];
    } catch {
      sendJson(response, 503, { ok: false, code: 'USAGE_UNAVAILABLE', error: 'Usage records are temporarily unavailable.' });
      return true;
    }

    const failedApiRequests = apiRows.filter((r) => Number(r.status_code) >= 400).length;
    const avgLatencyMs = apiRows.length
      ? Math.round(apiRows.reduce((sum, r) => sum + (Number(r.latency_ms) || 0), 0) / apiRows.length)
      : 0;
    const totalTokens = aiRows.reduce((sum, r) => sum + (Number(r.total_tokens) || 0), 0);

    touchKeyAndAppAsync(apiKey.id, application.id);
    recordApiUsageAsync({
      applicationId: application.id,
      apiKeyId: apiKey.id,
      developerUserId: apiKey.owner_user_id,
      endpoint: '/api/developer/v1/usage',
      method: 'GET',
      statusCode: 200,
      latencyMs: now() - startedAt,
    });

    sendJson(response, 200, {
      ok: true,
      application_id: application.id,
      window_days: days,
      summary: {
        api_requests: apiRows.length,
        api_failures: failedApiRequests,
        avg_latency_ms: avgLatencyMs,
        ai_requests: aiRows.length,
        ai_succeeded: aiRows.filter((r) => r.status === 'succeeded').length,
        total_tokens: totalTokens,
      },
      recent_api_events: apiRows.slice(0, 25),
      recent_ai_events: aiRows.slice(0, 25),
    });
    return true;
  }

  async function handleLoomPackages(request, response, url) {
    const startedAt = now();
    const auth = await authenticateApiKey(request, response, { requiredScope: 'loom:read' });
    if (!auth.ok) {
      if (auth.ctx?.application && auth.ctx?.apiKey) {
        recordApiUsageAsync({
          applicationId: auth.ctx.application.id,
          apiKeyId: auth.ctx.apiKey.id,
          developerUserId: auth.ctx.apiKey.owner_user_id,
          endpoint: '/api/developer/v1/loom/packages',
          method: 'GET',
          statusCode: auth.status,
          latencyMs: now() - startedAt,
          errorCode: auth.code,
        });
      }
      sendJson(response, auth.status, { ok: false, code: auth.code, error: auth.error });
      return true;
    }

    const { apiKey, application, developerProfile } = auth.ctx;
    const rl = checkAndRecordRateLimit(`api:${apiKey.id}`, apiKey.rate_limit_rpm);
    if (!rl.allowed) {
      recordApiUsageAsync({
        applicationId: application.id,
        apiKeyId: apiKey.id,
        developerUserId: apiKey.owner_user_id,
        endpoint: '/api/developer/v1/loom/packages',
        method: 'GET',
        statusCode: 429,
        latencyMs: now() - startedAt,
        errorCode: 'RATE_LIMIT_EXCEEDED',
      });
      sendJson(
        response,
        429,
        { ok: false, code: 'RATE_LIMIT_EXCEEDED', error: `Rate limit of ${apiKey.rate_limit_rpm} requests/min exceeded.` },
        { 'Retry-After': String(rl.retryAfterSec) },
      );
      return true;
    }

    const registryBase = setting(env.REGISTRY_PUBLIC_URL || 'https://tlbox.app/api/loom-registry').replace(/\/+$/, '');
    const query = (url.searchParams.get('q') || '').trim();
    const mine = url.searchParams.get('mine') === '1';
    const publisher = (
      url.searchParams.get('publisher') ||
      (mine ? developerProfile?.loom_publisher_handle || '' : '')
    ).trim();

    const params = new URLSearchParams();
    if (query) params.set('q', query);
    if (publisher) params.set('publisher', publisher);

    let registryPayload;
    try {
      const targetUrl = `${registryBase}/v1/packages${params.toString() ? `?${params.toString()}` : ''}`;
      const res = await fetcher(targetUrl, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(8_000),
      });
      if (!res.ok) throw new Error(`Registry HTTP ${res.status}`);
      registryPayload = await res.json();
    } catch {
      recordApiUsageAsync({
        applicationId: application.id,
        apiKeyId: apiKey.id,
        developerUserId: apiKey.owner_user_id,
        endpoint: '/api/developer/v1/loom/packages',
        method: 'GET',
        statusCode: 502,
        latencyMs: now() - startedAt,
        errorCode: 'REGISTRY_UNREACHABLE',
      });
      sendJson(response, 502, {
        ok: false,
        code: 'REGISTRY_UNREACHABLE',
        error: 'The Loom Package Registry could not be reached right now.',
      });
      return true;
    }

    touchKeyAndAppAsync(apiKey.id, application.id);
    recordApiUsageAsync({
      applicationId: application.id,
      apiKeyId: apiKey.id,
      developerUserId: apiKey.owner_user_id,
      endpoint: '/api/developer/v1/loom/packages',
      method: 'GET',
      statusCode: 200,
      latencyMs: now() - startedAt,
    });

    sendJson(response, 200, {
      ok: true,
      publisher_filter: publisher || null,
      linked_publisher_handle: developerProfile?.loom_publisher_handle ?? null,
      packages: Array.isArray(registryPayload?.packages) ? registryPayload.packages : [],
    });
    return true;
  }

  async function handleStoreApp(request, response) {
    const startedAt = now();
    const auth = await authenticateApiKey(request, response, { requiredScope: 'apps:read' });
    if (!auth.ok) {
      if (auth.ctx?.application && auth.ctx?.apiKey) {
        recordApiUsageAsync({
          applicationId: auth.ctx.application.id,
          apiKeyId: auth.ctx.apiKey.id,
          developerUserId: auth.ctx.apiKey.owner_user_id,
          endpoint: '/api/developer/v1/store/app',
          method: 'GET',
          statusCode: auth.status,
          latencyMs: now() - startedAt,
          errorCode: auth.code,
        });
      }
      sendJson(response, auth.status, { ok: false, code: auth.code, error: auth.error });
      return true;
    }

    const { apiKey, application } = auth.ctx;
    const rl = checkAndRecordRateLimit(`api:${apiKey.id}`, apiKey.rate_limit_rpm);
    if (!rl.allowed) {
      recordApiUsageAsync({
        applicationId: application.id,
        apiKeyId: apiKey.id,
        developerUserId: apiKey.owner_user_id,
        endpoint: '/api/developer/v1/store/app',
        method: 'GET',
        statusCode: 429,
        latencyMs: now() - startedAt,
        errorCode: 'RATE_LIMIT_EXCEEDED',
      });
      sendJson(
        response,
        429,
        { ok: false, code: 'RATE_LIMIT_EXCEEDED', error: `Rate limit of ${apiKey.rate_limit_rpm} requests/min exceeded.` },
        { 'Retry-After': String(rl.retryAfterSec) },
      );
      return true;
    }

    touchKeyAndAppAsync(apiKey.id, application.id);

    if (!application.store_app_id) {
      recordApiUsageAsync({
        applicationId: application.id,
        apiKeyId: apiKey.id,
        developerUserId: apiKey.owner_user_id,
        endpoint: '/api/developer/v1/store/app',
        method: 'GET',
        statusCode: 200,
        latencyMs: now() - startedAt,
      });
      sendJson(response, 200, {
        ok: true,
        linked: false,
        store_app_id: null,
        store_app: null,
      });
      return true;
    }

    const storeBase = setting(env.APP_STORE_PUBLIC_URL || 'https://tlbox.app/api/app-store').replace(/\/+$/, '');
    let matchedApp = null;
    try {
      const res = await fetcher(`${storeBase}/v1/apps/${encodeURIComponent(application.store_app_id)}`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(8_000),
      });
      if (res.ok) {
        const json = await res.json();
        matchedApp = json?.app || json || null;
      }
    } catch {
      matchedApp = null;
    }

    recordApiUsageAsync({
      applicationId: application.id,
      apiKeyId: apiKey.id,
      developerUserId: apiKey.owner_user_id,
      endpoint: '/api/developer/v1/store/app',
      method: 'GET',
      statusCode: 200,
      latencyMs: now() - startedAt,
    });

    sendJson(response, 200, {
      ok: true,
      linked: true,
      store_app_id: application.store_app_id,
      store_app: matchedApp,
    });
    return true;
  }

  async function handleAiChatCompletions(request, response) {
    const startedAt = now();
    const requestId = `tbx_${randomUUID().replace(/-/g, '').slice(0, 20)}`;

    // Step 1: Authenticate API key (without requiring ai:invoke yet so verifier can return exact code + log telemetry)
    const auth = await authenticateApiKey(request, response);
    if (!auth.ok) {
      if (auth.ctx?.application && auth.ctx?.apiKey) {
        recordApiUsageAsync({
          applicationId: auth.ctx.application.id,
          apiKeyId: auth.ctx.apiKey.id,
          developerUserId: auth.ctx.apiKey.owner_user_id,
          requestType: 'ai',
          endpoint: '/api/developer/v1/ai/chat/completions',
          method: 'POST',
          statusCode: auth.status,
          latencyMs: now() - startedAt,
          errorCode: auth.code,
        });
      }
      sendJson(response, auth.status, { ok: false, code: auth.code, error: auth.error });
      return true;
    }

    const { apiKey, application } = auth.ctx;

    // Step 2: Parse and validate request payload
    let body;
    try {
      body = await readJsonBody(request, MAX_AI_BODY_BYTES);
    } catch (err) {
      const status = err?.status || 400;
      const code = err?.code || 'INVALID_REQUEST';
      recordApiUsageAsync({
        applicationId: application.id,
        apiKeyId: apiKey.id,
        developerUserId: apiKey.owner_user_id,
        requestType: 'ai',
        endpoint: '/api/developer/v1/ai/chat/completions',
        method: 'POST',
        statusCode: status,
        latencyMs: now() - startedAt,
        errorCode: code,
      });
      sendJson(response, status, { ok: false, code, error: err?.message || 'Invalid request payload.' });
      return true;
    }

    const requestedModel = String(body.model || '').trim();
    const capability = ALLOWED_AI_CAPABILITIES.has(body.capability) ? body.capability : 'conversational';
    const messages = body.messages;
    const streamRequested = body.stream === true;

    if (!requestedModel) {
      sendJson(response, 400, { ok: false, code: 'MODEL_REQUIRED', error: 'Specify a model from /api/developer/v1/ai/models.' });
      return true;
    }
    if (
      !Array.isArray(messages) ||
      messages.length === 0 ||
      messages.length > MAX_AI_MESSAGES ||
      messages.some(
        (m) =>
          !m ||
          typeof m !== 'object' ||
          !['system', 'user', 'assistant'].includes(m.role) ||
          !(typeof m.content === 'string' || Array.isArray(m.content)),
      )
    ) {
      sendJson(response, 400, {
        ok: false,
        code: 'INVALID_MESSAGES',
        error: `messages must be a non-empty array of up to ${MAX_AI_MESSAGES} valid chat messages.`,
      });
      return true;
    }

    // Step 3: Load developer AI entitlement, per-app AI policy, and current-month usage
    let developerEntitlement = null;
    let appPolicy = null;
    let monthlyUsage = { developerRequests: 0, developerTokens: 0, appTokens: 0 };
    try {
      const [entRows, polRows, monthStats] = await Promise.all([
        dbRequest(
          `developer_ai_entitlements?developer_user_id=eq.${encodeURIComponent(apiKey.owner_user_id)}&select=status,tier,monthly_request_limit,monthly_token_limit,rate_limit_rpm,allowed_models&limit=1`,
        ),
        dbRequest(
          `developer_app_ai_policies?application_id=eq.${encodeURIComponent(application.id)}&select=enabled,allowed_capabilities,allowed_models,rate_limit_rpm,monthly_token_budget,require_end_user_entitlement&limit=1`,
        ),
        loadCurrentMonthAiUsage(apiKey.owner_user_id, application.id),
      ]);
      developerEntitlement = Array.isArray(entRows) ? entRows[0] || null : null;
      appPolicy = Array.isArray(polRows) ? polRows[0] || null : null;
      monthlyUsage = monthStats;
    } catch {
      sendJson(response, 503, {
        ok: false,
        code: 'ENTITLEMENT_LOOKUP_UNAVAILABLE',
        error: 'Unable to verify AI entitlements right now. Please try again shortly.',
      });
      return true;
    }

    // Step 4: Independently verify Toolbox end-user identity & entitlement when required
    const endUserToken = extractEndUserToken(request);
    const endUser =
      appPolicy?.require_end_user_entitlement === false
        ? { authenticated: false, userId: null, activePlan: 'free', hasAiCreditAllowance: false }
        : await verifyEndUserEntitlement(endUserToken);

    // Step 5: Compute current-minute request count (non-mutating peek first)
    const aiRateBucketKey = `ai:${apiKey.id}`;
    const peekRate = checkAndRecordRateLimit(aiRateBucketKey, Number.MAX_SAFE_INTEGER, { record: false });
    const maxTokens = Math.min(
      Math.max(1, Number(body.max_tokens ?? body.max_completion_tokens ?? 1024) || 1024),
      MAX_AI_OUTPUT_TOKENS,
    );
    const estimatedTokens = estimatePromptTokens(messages, maxTokens);

    // Step 6: Execute all six checks of the Three-Identity Entitlement Contract
    const verification = verifyDeveloperAiEntitlement({
      application: {
        id: application.id,
        status: application.status,
        ownerUserId: application.owner_user_id,
      },
      apiKey: {
        id: apiKey.id,
        applicationId: apiKey.application_id,
        scopes: apiKey.scopes,
        revokedAt: apiKey.revoked_at,
        expiresAt: apiKey.expires_at,
        rateLimitRpm: apiKey.rate_limit_rpm,
      },
      developerEntitlement: developerEntitlement || {
        status: 'not_enabled',
        monthly_request_limit: 0,
        monthly_token_limit: 0,
        rate_limit_rpm: 0,
        allowed_models: [],
      },
      appPolicy: appPolicy || {
        enabled: false,
        allowed_capabilities: [],
        allowed_models: [],
        rate_limit_rpm: 30,
        monthly_token_budget: 0,
        require_end_user_entitlement: true,
      },
      endUser,
      request: {
        model: requestedModel,
        capability,
        estimatedTokens,
        currentMinuteRequests: peekRate.currentCount,
        currentMonthAppTokens: monthlyUsage.appTokens,
        currentMonthDeveloperRequests: monthlyUsage.developerRequests,
        currentMonthDeveloperTokens: monthlyUsage.developerTokens,
      },
      nowMs: now(),
    });

    if (!verification.allowed) {
      const isRateLimit =
        verification.code === 'RATE_LIMIT_EXCEEDED' ||
        verification.code === 'DEVELOPER_LIMIT_EXCEEDED' ||
        verification.code === 'APP_BUDGET_EXCEEDED';
      const status = verification.httpStatus || (isRateLimit ? 429 : 403);
      const latencyMs = now() - startedAt;

      recordAiUsageAsync({
        applicationId: application.id,
        apiKeyId: apiKey.id,
        developerUserId: apiKey.owner_user_id,
        endUserId: endUser.userId,
        endUserPlan: endUser.authenticated ? endUser.activePlan : null,
        provider: 'gateway',
        model: requestedModel,
        capability,
        latencyMs,
        status: isRateLimit ? 'rate_limited' : 'entitlement_denied',
        errorCode: verification.code,
      });
      recordApiUsageAsync({
        applicationId: application.id,
        apiKeyId: apiKey.id,
        developerUserId: apiKey.owner_user_id,
        endUserId: endUser.userId,
        requestType: 'ai',
        endpoint: '/api/developer/v1/ai/chat/completions',
        method: 'POST',
        statusCode: status,
        latencyMs,
        errorCode: verification.code,
      });

      sendJson(response, status, {
        ok: false,
        code: verification.code,
        error: verification.reason,
      });
      return true;
    }

    // Step 7: Resolve configured upstream provider for requestedModel
    const providers = getProviders();
    const resolved = resolveModelProvider(requestedModel, providers);
    if (!resolved) {
      const latencyMs = now() - startedAt;
      recordApiUsageAsync({
        applicationId: application.id,
        apiKeyId: apiKey.id,
        developerUserId: apiKey.owner_user_id,
        endUserId: endUser.userId,
        requestType: 'ai',
        endpoint: '/api/developer/v1/ai/chat/completions',
        method: 'POST',
        statusCode: 400,
        latencyMs,
        errorCode: 'MODEL_NOT_AVAILABLE',
      });
      sendJson(response, 400, {
        ok: false,
        code: 'MODEL_NOT_AVAILABLE',
        error: `Model "${requestedModel}" is not currently configured on the Toolbox AI gateway. Query /api/developer/v1/ai/models for available models.`,
      });
      return true;
    }

    // Commit RPM rate-limit slot before upstream dispatch
    const rlCommit = checkAndRecordRateLimit(aiRateBucketKey, verification.effectiveRateLimitRpm || apiKey.rate_limit_rpm);
    if (!rlCommit.allowed) {
      sendJson(
        response,
        429,
        { ok: false, code: 'RATE_LIMIT_EXCEEDED', error: 'Rate limit exceeded.' },
        { 'Retry-After': String(rlCommit.retryAfterSec) },
      );
      return true;
    }

    touchKeyAndAppAsync(apiKey.id, application.id);

    // Step 8: Dispatch OpenAI-compatible request upstream using server-only provider credentials
    const { provider, model } = resolved;
    const upstreamPayload = {
      model,
      messages,
      stream: streamRequested,
    };
    if (provider.id === 'openai') {
      upstreamPayload.max_completion_tokens = maxTokens;
    } else {
      upstreamPayload.max_tokens = maxTokens;
    }
    if (typeof body.temperature === 'number' && Number.isFinite(body.temperature) && body.temperature >= 0 && body.temperature <= 2) {
      upstreamPayload.temperature = body.temperature;
    }
    if (streamRequested) {
      upstreamPayload.stream_options = { include_usage: true };
    }

    let upstreamResponse;
    try {
      upstreamResponse = await fetcher(provider.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${provider.apiKey}`,
          ...(provider.headers || {}),
        },
        body: JSON.stringify(upstreamPayload),
        signal: AbortSignal.timeout(60_000),
      });
    } catch {
      const latencyMs = now() - startedAt;
      recordAiUsageAsync({
        applicationId: application.id,
        apiKeyId: apiKey.id,
        developerUserId: apiKey.owner_user_id,
        endUserId: endUser.userId,
        endUserPlan: endUser.authenticated ? endUser.activePlan : null,
        provider: provider.id,
        model,
        capability,
        latencyMs,
        status: 'failed',
        errorCode: 'UPSTREAM_UNREACHABLE',
      });
      recordApiUsageAsync({
        applicationId: application.id,
        apiKeyId: apiKey.id,
        developerUserId: apiKey.owner_user_id,
        endUserId: endUser.userId,
        requestType: 'ai',
        endpoint: '/api/developer/v1/ai/chat/completions',
        method: 'POST',
        statusCode: 502,
        latencyMs,
        errorCode: 'UPSTREAM_UNREACHABLE',
      });
      sendJson(response, 502, {
        ok: false,
        code: 'UPSTREAM_UNREACHABLE',
        error: 'The upstream AI provider could not be reached. Please try again shortly.',
      });
      return true;
    }

    if (!upstreamResponse.ok) {
      await upstreamResponse.body?.cancel?.().catch(() => {});
      const latencyMs = now() - startedAt;
      const upstreamStatus = upstreamResponse.status === 429 ? 429 : 502;
      const errorCode = upstreamResponse.status === 429 ? 'UPSTREAM_RATE_LIMITED' : 'UPSTREAM_ERROR';
      recordAiUsageAsync({
        applicationId: application.id,
        apiKeyId: apiKey.id,
        developerUserId: apiKey.owner_user_id,
        endUserId: endUser.userId,
        endUserPlan: endUser.authenticated ? endUser.activePlan : null,
        provider: provider.id,
        model,
        capability,
        latencyMs,
        status: upstreamStatus === 429 ? 'rate_limited' : 'failed',
        errorCode,
      });
      recordApiUsageAsync({
        applicationId: application.id,
        apiKeyId: apiKey.id,
        developerUserId: apiKey.owner_user_id,
        endUserId: endUser.userId,
        requestType: 'ai',
        endpoint: '/api/developer/v1/ai/chat/completions',
        method: 'POST',
        statusCode: upstreamStatus,
        latencyMs,
        errorCode,
      });
      sendJson(response, upstreamStatus, {
        ok: false,
        code: errorCode,
        error:
          upstreamStatus === 429
            ? 'The upstream AI provider is temporarily rate-limited. Retry shortly.'
            : 'The upstream AI provider returned an error while processing this request.',
      });
      return true;
    }

    // Streaming SSE response path
    if (streamRequested && upstreamResponse.body) {
      response.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store, no-transform',
        Connection: 'keep-alive',
        'X-Toolbox-Request-Id': requestId,
      });
      const reader = upstreamResponse.body.getReader();
      const decoder = new TextDecoder();
      let pending = '';
      let promptTokens = 0;
      let completionTokens = 0;
      let failed = false;

      const observe = (chunk) => {
        pending += decoder.decode(chunk, { stream: true });
        const lines = pending.split('\n');
        pending = lines.pop() || '';
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const payloadStr = line.slice(5).trim();
          if (!payloadStr || payloadStr === '[DONE]') continue;
          try {
            const parsed = JSON.parse(payloadStr);
            if (parsed.usage) {
              promptTokens = parseSafeNonNegativeInt(parsed.usage.prompt_tokens ?? parsed.usage.input_tokens);
              completionTokens = parseSafeNonNegativeInt(parsed.usage.completion_tokens ?? parsed.usage.output_tokens);
            }
          } catch {
            // Ignore non-JSON SSE lines
          }
        }
      };

      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          observe(value);
          response.write(Buffer.from(value));
        }
      } catch {
        failed = true;
      } finally {
        const latencyMs = now() - startedAt;
        recordAiUsageAsync({
          applicationId: application.id,
          apiKeyId: apiKey.id,
          developerUserId: apiKey.owner_user_id,
          endUserId: endUser.userId,
          endUserPlan: endUser.authenticated ? endUser.activePlan : null,
          provider: provider.id,
          model,
          capability,
          promptTokens,
          completionTokens,
          latencyMs,
          status: failed ? 'failed' : 'succeeded',
          errorCode: failed ? 'STREAM_INTERRUPTED' : null,
        });
        recordApiUsageAsync({
          applicationId: application.id,
          apiKeyId: apiKey.id,
          developerUserId: apiKey.owner_user_id,
          endUserId: endUser.userId,
          requestType: 'ai',
          endpoint: '/api/developer/v1/ai/chat/completions',
          method: 'POST',
          statusCode: failed ? 502 : 200,
          latencyMs,
          errorCode: failed ? 'STREAM_INTERRUPTED' : null,
        });
        if (!response.destroyed) response.end();
      }
      return true;
    }

    // Standard JSON response path
    let completionJson;
    try {
      completionJson = await upstreamResponse.json();
    } catch {
      const latencyMs = now() - startedAt;
      recordAiUsageAsync({
        applicationId: application.id,
        apiKeyId: apiKey.id,
        developerUserId: apiKey.owner_user_id,
        endUserId: endUser.userId,
        endUserPlan: endUser.authenticated ? endUser.activePlan : null,
        provider: provider.id,
        model,
        capability,
        latencyMs,
        status: 'failed',
        errorCode: 'UPSTREAM_INVALID_JSON',
      });
      sendJson(response, 502, {
        ok: false,
        code: 'UPSTREAM_INVALID_JSON',
        error: 'The upstream AI provider returned an unreadable response.',
      });
      return true;
    }

    const promptTokens = parseSafeNonNegativeInt(
      completionJson?.usage?.prompt_tokens ?? completionJson?.usage?.input_tokens,
    );
    const completionTokens = parseSafeNonNegativeInt(
      completionJson?.usage?.completion_tokens ?? completionJson?.usage?.output_tokens,
    );
    const latencyMs = now() - startedAt;

    recordAiUsageAsync({
      applicationId: application.id,
      apiKeyId: apiKey.id,
      developerUserId: apiKey.owner_user_id,
      endUserId: endUser.userId,
      endUserPlan: endUser.authenticated ? endUser.activePlan : null,
      provider: provider.id,
      model,
      capability,
      promptTokens,
      completionTokens,
      latencyMs,
      status: 'succeeded',
    });
    recordApiUsageAsync({
      applicationId: application.id,
      apiKeyId: apiKey.id,
      developerUserId: apiKey.owner_user_id,
      endUserId: endUser.userId,
      requestType: 'ai',
      endpoint: '/api/developer/v1/ai/chat/completions',
      method: 'POST',
      statusCode: 200,
      latencyMs,
    });

    sendJson(
      response,
      200,
      {
        ...completionJson,
        toolbox: {
          request_id: requestId,
          application_id: application.id,
          provider: provider.id,
          capability,
          latency_ms: latencyMs,
        },
      },
      { 'X-Toolbox-Request-Id': requestId },
    );
    return true;
  }

  return async function handleDeveloperGatewayRequest(request, response, url) {
    if (!url.pathname.startsWith('/api/developer/v1')) return false;

    privateResponseHeaders(response);
    response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    response.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-Toolbox-API-Key, X-Toolbox-User-Token, X-Toolbox-End-User-Token',
    );

    if (request.method === 'OPTIONS') {
      const origin = String(request.headers?.origin || '').trim();
      if (origin && (/^https:\/\//i.test(origin) || isLocalDevelopmentRequest(request))) {
        response.setHeader('Access-Control-Allow-Origin', origin);
        response.setHeader('Vary', 'Origin');
      }
      response.writeHead(204);
      response.end();
      return true;
    }

    const pathname = url.pathname.replace(/\/+$/, '');
    if (request.method === 'GET' && pathname === '/api/developer/v1/health') {
      return handleHealth(request, response);
    }
    if (request.method === 'GET' && pathname === '/api/developer/v1/ai/models') {
      return handleAiModels(request, response);
    }
    if (request.method === 'GET' && pathname === '/api/developer/v1/apps/me') {
      return handleAppsMe(request, response);
    }
    if (request.method === 'GET' && pathname === '/api/developer/v1/usage') {
      return handleUsage(request, response, url);
    }
    if (request.method === 'GET' && pathname === '/api/developer/v1/loom/packages') {
      return handleLoomPackages(request, response, url);
    }
    if (request.method === 'GET' && pathname === '/api/developer/v1/store/app') {
      return handleStoreApp(request, response);
    }
    if (request.method === 'POST' && pathname === '/api/developer/v1/ai/chat/completions') {
      return handleAiChatCompletions(request, response);
    }

    sendJson(response, 404, {
      ok: false,
      code: 'ENDPOINT_NOT_FOUND',
      error: `Unknown Developer API route: ${request.method} ${pathname}`,
    });
    return true;
  };
}

export const handleDeveloperGatewayRequest = createDeveloperGatewayHandler();
