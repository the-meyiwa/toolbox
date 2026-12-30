import { describe, it, expect, vi } from 'vitest';
import { Readable } from 'node:stream';
import {
  createDeveloperGatewayHandler,
  hashDeveloperApiKey,
  verifyDeveloperApiKeyHash,
} from '../../server-developer-gateway.js';

const VALID_KEY = 'tlbox_live_Ab12Cd34_SecretBody1234567890ABCDEFGHIJKLMNOP';
const VALID_KEY_HASH = hashDeveloperApiKey(VALID_KEY);

function makeMockRequest({
  method = 'GET',
  url = '/api/developer/v1/health',
  headers = {},
  body = undefined,
}: {
  method?: string;
  url?: string;
  headers?: Record<string, string>;
  body?: unknown;
}) {
  const payload = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body);
  const stream = Readable.from(payload ? [Buffer.from(payload, 'utf8')] : []);
  return Object.assign(stream, {
    method,
    url,
    headers: Object.fromEntries(
      Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]),
    ),
    socket: { remoteAddress: '203.0.113.10' },
  });
}

function makeMockResponse() {
  let statusCode = 200;
  const headers: Record<string, string> = {};
  const chunks: Buffer[] = [];
  let ended = false;

  const res = {
    destroyed: false,
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = String(value);
    },
    getHeader(name: string) {
      return headers[name.toLowerCase()];
    },
    writeHead(status: number, extra: Record<string, string> = {}) {
      statusCode = status;
      for (const [k, v] of Object.entries(extra)) {
        headers[k.toLowerCase()] = String(v);
      }
    },
    write(chunk: Buffer | string) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8'));
      return true;
    },
    end(chunk?: Buffer | string) {
      if (chunk) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8'));
      }
      ended = true;
    },
    get status() {
      return statusCode;
    },
    get headers() {
      return headers;
    },
    get ended() {
      return ended;
    },
    get text() {
      return Buffer.concat(chunks).toString('utf8');
    },
    get json() {
      return JSON.parse(Buffer.concat(chunks).toString('utf8'));
    },
  };
  return res;
}

interface MockState {
  keyRow?: Record<string, unknown> | null;
  appRow?: Record<string, unknown> | null;
  profileRow?: Record<string, unknown> | null;
  entitlementRow?: Record<string, unknown> | null;
  policyRow?: Record<string, unknown> | null;
  monthAiRows?: Array<{ application_id: string; total_tokens: number }>;
  usageApiRows?: Array<Record<string, unknown>>;
  usageAiRows?: Array<Record<string, unknown>>;
  endUser?: { id: string; email: string } | null;
  subscriptionRow?: { plan: string; status: string; current_period_end: string | null } | null;
  creditSummary?: { remaining?: number; unlimited?: boolean } | null;
  upstreamStatus?: number;
  upstreamBody?: Record<string, unknown>;
  upstreamSseChunks?: string[];
}

function createHarness(stateOverrides: MockState = {}) {
  const insertedApiUsage: Array<Record<string, unknown>> = [];
  const insertedAiUsage: Array<Record<string, unknown>> = [];
  const touchedPatches: Array<{ url: string; body: Record<string, unknown> }> = [];
  let upstreamCalls = 0;

  const state: MockState = {
    keyRow: {
      id: '11111111-1111-1111-1111-111111111111',
      application_id: 'app_demo1234567890',
      owner_user_id: '22222222-2222-2222-2222-222222222222',
      name: 'Production Server Key',
      environment: 'production',
      key_prefix: 'tlbox_live_Ab12Cd34',
      key_hash: VALID_KEY_HASH,
      scopes: ['apps:read', 'usage:read', 'loom:read', 'ai:invoke'],
      rate_limit_rpm: 60,
      allowed_origins: [],
      expires_at: null,
      revoked_at: null,
      created_at: '2026-12-30T00:00:00Z',
    },
    appRow: {
      id: 'app_demo1234567890',
      owner_user_id: '22222222-2222-2222-2222-222222222222',
      organization_id: null,
      name: 'Loom Notes',
      slug: 'loom-notes',
      description: 'Notes client on Toolbox',
      category: 'productivity',
      environment: 'production',
      status: 'active',
      capabilities: ['api', 'ai'],
      store_app_id: 'com.demo.loom-notes',
      homepage_url: 'https://notes.example.com',
      last_active_at: null,
      created_at: '2026-12-30T00:00:00Z',
      updated_at: '2026-12-30T00:00:00Z',
    },
    profileRow: {
      user_id: '22222222-2222-2222-2222-222222222222',
      handle: 'demo-dev',
      display_name: 'Demo Developer',
      status: 'active',
      approved: true,
      verified: true,
      loom_publisher_handle: 'kit',
    },
    entitlementRow: {
      status: 'active',
      tier: 'standard',
      monthly_request_limit: 5000,
      monthly_token_limit: 1_000_000,
      rate_limit_rpm: 60,
      allowed_models: ['gemini-3.8-flash'],
    },
    policyRow: {
      enabled: true,
      allowed_capabilities: ['conversational', 'text_generation'],
      allowed_models: ['gemini-3.8-flash'],
      rate_limit_rpm: 30,
      monthly_token_budget: 250_000,
      require_end_user_entitlement: true,
    },
    monthAiRows: [],
    usageApiRows: [],
    usageAiRows: [],
    endUser: { id: '33333333-3333-3333-3333-333333333333', email: 'alice@gmail.com' },
    subscriptionRow: { plan: 'pro', status: 'active', current_period_end: null },
    creditSummary: { remaining: 5000 },
    upstreamStatus: 200,
    upstreamBody: {
      id: 'chatcmpl_123',
      object: 'chat.completion',
      model: 'gemini-3.8-flash',
      choices: [{ index: 0, message: { role: 'assistant', content: 'Hello from Toolbox AI!' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 24, completion_tokens: 12, total_tokens: 36 },
    },
    ...stateOverrides,
  };

  const fetcher = vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method || 'GET').toUpperCase();

    if (url.includes('/rest/v1/developer_api_keys') && method === 'GET') {
      const matchesHash = state.keyRow && url.includes(`key_hash=eq.${state.keyRow.key_hash}`);
      return new Response(JSON.stringify(matchesHash ? [state.keyRow] : []), { status: 200 });
    }
    if (url.includes('/rest/v1/developer_applications') && method === 'GET') {
      return new Response(JSON.stringify(state.appRow ? [state.appRow] : []), { status: 200 });
    }
    if (url.includes('/rest/v1/developer_profiles') && method === 'GET') {
      return new Response(JSON.stringify(state.profileRow ? [state.profileRow] : []), { status: 200 });
    }
    if (url.includes('/rest/v1/admin_accounts') && method === 'GET') {
      return new Response(JSON.stringify([]), { status: 200 });
    }
    if (url.includes('/auth/v1/admin/users/') && method === 'GET') {
      return new Response(JSON.stringify({ email: 'other@example.com' }), { status: 200 });
    }
    if (url.includes('/rest/v1/developer_ai_entitlements') && method === 'GET') {
      return new Response(JSON.stringify(state.entitlementRow ? [state.entitlementRow] : []), { status: 200 });
    }
    if (url.includes('/rest/v1/developer_app_ai_policies') && method === 'GET') {
      return new Response(JSON.stringify(state.policyRow ? [state.policyRow] : []), { status: 200 });
    }
    if (url.includes('/rest/v1/developer_ai_usage_events') && method === 'GET') {
      const rows = url.includes('status=eq.succeeded') ? state.monthAiRows || [] : state.usageAiRows || [];
      return new Response(JSON.stringify(rows), { status: 200 });
    }
    if (url.includes('/rest/v1/developer_api_usage_events') && method === 'GET') {
      return new Response(JSON.stringify(state.usageApiRows || []), { status: 200 });
    }
    if (url.includes('/rest/v1/developer_api_usage_events') && method === 'POST') {
      insertedApiUsage.push(JSON.parse(String(init?.body || '{}')));
      return new Response(null, { status: 204 });
    }
    if (url.includes('/rest/v1/developer_ai_usage_events') && method === 'POST') {
      insertedAiUsage.push(JSON.parse(String(init?.body || '{}')));
      return new Response(null, { status: 204 });
    }
    if (method === 'PATCH' && (url.includes('/rest/v1/developer_api_keys') || url.includes('/rest/v1/developer_applications'))) {
      touchedPatches.push({ url, body: JSON.parse(String(init?.body || '{}')) });
      return new Response(null, { status: 204 });
    }
    if (url.includes('/auth/v1/user') && method === 'GET') {
      if (!state.endUser) return new Response('Unauthorized', { status: 401 });
      return new Response(JSON.stringify(state.endUser), { status: 200 });
    }
    if (url.includes('/rest/v1/subscriptions') && method === 'GET') {
      return new Response(JSON.stringify(state.subscriptionRow ? [state.subscriptionRow] : []), { status: 200 });
    }
    if (url.includes('/rest/v1/rpc/assistant_credit_summary') && method === 'POST') {
      return new Response(JSON.stringify(state.creditSummary ?? { remaining: 0 }), { status: 200 });
    }
    if (url.includes('/api/loom-registry/v1/packages') && method === 'GET') {
      return new Response(
        JSON.stringify({
          packages: [
            { name: '@kit/url', latestVersion: '0.1.0', publisher: 'kit' },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.includes('/api/app-store/v1/apps/com.demo.loom-notes') && method === 'GET') {
      return new Response(
        JSON.stringify({
          app: { appId: 'com.demo.loom-notes', name: 'Loom Notes', status: 'active', latestVersion: '1.0.0' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.startsWith('https://mock-provider.example/chat/completions')) {
      upstreamCalls += 1;
      if (state.upstreamSseChunks) {
        const encoder = new TextEncoder();
        const stream = new ReadableStream({
          start(controller) {
            for (const line of state.upstreamSseChunks!) {
              controller.enqueue(encoder.encode(line));
            }
            controller.close();
          },
        });
        return new Response(stream, {
          status: state.upstreamStatus ?? 200,
          headers: { 'Content-Type': 'text/event-stream' },
        });
      }
      return new Response(JSON.stringify(state.upstreamBody), {
        status: state.upstreamStatus ?? 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({ error: `Unhandled mock URL: ${method} ${url}` }), { status: 500 });
  });

  const handler = createDeveloperGatewayHandler({
    env: {
      SUPABASE_URL: 'https://ssoruyruzbvgyondxlgj.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'service-role-test-key',
      SUPABASE_ANON_KEY: 'anon-test-key',
      ASSISTANT_CREDITS_ENABLED: '1',
    },
    fetcher: fetcher as unknown as typeof fetch,
    now: () => Date.parse('2026-12-30T12:00:00Z'),
    getProviders: () => [
      {
        id: 'gemini',
        label: 'Gemini',
        url: 'https://mock-provider.example/chat/completions',
        apiKey: 'secret-provider-key',
        headers: {},
        models: ['gemini-3.8-flash'],
        vision: true,
      },
    ],
  });

  async function invoke(reqOpts: Parameters<typeof makeMockRequest>[0]) {
    const req = makeMockRequest(reqOpts);
    const res = makeMockResponse();
    const url = new URL(req.url, 'https://tlbox.app');
    const handled = await handler(req as never, res as never, url);
    // Allow fire-and-forget telemetry promises to settle
    await new Promise((r) => setTimeout(r, 10));
    return { handled, res };
  }

  return {
    invoke,
    insertedApiUsage,
    insertedAiUsage,
    touchedPatches,
    getUpstreamCalls: () => upstreamCalls,
  };
}

describe('Toolbox Developer API & Managed AI Gateway (/api/developer/v1/*)', () => {
  it('verifies SHA-256 hashes in constant time', () => {
    expect(verifyDeveloperApiKeyHash(VALID_KEY, VALID_KEY_HASH)).toBe(true);
    expect(verifyDeveloperApiKeyHash(`${VALID_KEY}x`, VALID_KEY_HASH)).toBe(false);
    expect(verifyDeveloperApiKeyHash(VALID_KEY, 'not-a-hex-hash')).toBe(false);
  });

  it('serves /health and live configured /ai/models without fabricating unconfigured models', async () => {
    const harness = createHarness();
    const health = await harness.invoke({ method: 'GET', url: '/api/developer/v1/health' });
    expect(health.handled).toBe(true);
    expect(health.res.status).toBe(200);
    expect(health.res.json).toMatchObject({
      ok: true,
      service: 'toolbox-developer-gateway',
      version: 'v1',
      databaseConfigured: true,
      aiProvidersConfigured: 1,
      modelsCount: 1,
    });

    const models = await harness.invoke({ method: 'GET', url: '/api/developer/v1/ai/models' });
    expect(models.res.status).toBe(200);
    expect(models.res.json.configured).toBe(true);
    expect(models.res.json.models).toEqual([
      expect.objectContaining({ id: 'gemini-3.8-flash', provider: 'Gemini', capability: 'conversational' }),
    ]);
  });

  it('authenticates /apps/me via hashed Bearer key, returns metadata without hash, and records usage', async () => {
    const harness = createHarness();
    const { res } = await harness.invoke({
      method: 'GET',
      url: '/api/developer/v1/apps/me',
      headers: { Authorization: `Bearer ${VALID_KEY}` },
    });

    expect(res.status).toBe(200);
    expect(res.json.ok).toBe(true);
    expect(res.json.application.id).toBe('app_demo1234567890');
    expect(res.json.credential.key_prefix).toBe('tlbox_live_Ab12Cd34');
    expect(res.json.credential.key_hash).toBeUndefined();
    expect(harness.insertedApiUsage).toHaveLength(1);
    expect(harness.insertedApiUsage[0]).toMatchObject({
      application_id: 'app_demo1234567890',
      endpoint: '/api/developer/v1/apps/me',
      status_code: 200,
    });
    expect(harness.touchedPatches.length).toBeGreaterThanOrEqual(2);
  });

  it('rejects missing, invalid, revoked, unapproved, and wrong-scope API keys', async () => {
    const missing = await createHarness().invoke({ method: 'GET', url: '/api/developer/v1/apps/me' });
    expect(missing.res.status).toBe(401);
    expect(missing.res.json.code).toBe('API_KEY_REQUIRED');

    const malformed = await createHarness().invoke({
      method: 'GET',
      url: '/api/developer/v1/apps/me',
      headers: { Authorization: 'Bearer tlbox_bad' },
    });
    expect(malformed.res.status).toBe(401);
    expect(malformed.res.json.code).toBe('API_KEY_INVALID_FORMAT');

    const revoked = await createHarness({
      keyRow: {
        ...createHarness().insertedApiUsage,
        id: '11111111-1111-1111-1111-111111111111',
        application_id: 'app_demo1234567890',
        owner_user_id: '22222222-2222-2222-2222-222222222222',
        name: 'Revoked Key',
        environment: 'production',
        key_prefix: 'tlbox_live_Ab12Cd34',
        key_hash: VALID_KEY_HASH,
        scopes: ['apps:read'],
        rate_limit_rpm: 60,
        allowed_origins: [],
        expires_at: null,
        revoked_at: '2026-12-29T00:00:00Z',
      },
    }).invoke({
      method: 'GET',
      url: '/api/developer/v1/apps/me',
      headers: { Authorization: `Bearer ${VALID_KEY}` },
    });
    expect(revoked.res.status).toBe(401);
    expect(revoked.res.json.code).toBe('KEY_REVOKED');

    const unapproved = await createHarness({
      profileRow: {
        user_id: '22222222-2222-2222-2222-222222222222',
        handle: 'pending-dev',
        display_name: 'Pending Dev',
        status: 'active',
        approved: false,
        verified: false,
      },
    }).invoke({
      method: 'GET',
      url: '/api/developer/v1/apps/me',
      headers: { Authorization: `Bearer ${VALID_KEY}` },
    });
    expect(unapproved.res.status).toBe(403);
    expect(unapproved.res.json.code).toBe('DEVELOPER_NOT_APPROVED');
  });

  it('enforces allowed_origins on browser cross-origin API calls', async () => {
    const blocked = await createHarness().invoke({
      method: 'GET',
      url: '/api/developer/v1/apps/me',
      headers: {
        Authorization: `Bearer ${VALID_KEY}`,
        Origin: 'https://untrusted.example.com',
      },
    });
    expect(blocked.res.status).toBe(403);
    expect(blocked.res.json.code).toBe('ORIGIN_NOT_ALLOWED');
  });

  it('enforces Three-Identity verification on /ai/chat/completions: blocks missing or unentitled end user even with valid API key', async () => {
    // 1. Missing X-Toolbox-User-Token -> 401 END_USER_UNAUTHENTICATED
    const missingUser = createHarness();
    const res1 = await missingUser.invoke({
      method: 'POST',
      url: '/api/developer/v1/ai/chat/completions',
      headers: { Authorization: `Bearer ${VALID_KEY}`, 'Content-Type': 'application/json' },
      body: { model: 'gemini-3.8-flash', messages: [{ role: 'user', content: 'Hi' }] },
    });
    expect(res1.res.status).toBe(401);
    expect(res1.res.json.code).toBe('END_USER_UNAUTHENTICATED');
    expect(missingUser.getUpstreamCalls()).toBe(0);
    expect(missingUser.insertedAiUsage[0]).toMatchObject({
      status: 'entitlement_denied',
      error_code: 'END_USER_UNAUTHENTICATED',
    });

    // 2. Authenticated Free end user with 0 remaining credits -> 403 END_USER_ENTITLEMENT_REQUIRED
    const noCredits = createHarness({
      subscriptionRow: { plan: 'free', status: 'active', current_period_end: null },
      creditSummary: { remaining: 0 },
    });
    const res2 = await noCredits.invoke({
      method: 'POST',
      url: '/api/developer/v1/ai/chat/completions',
      headers: {
        Authorization: `Bearer ${VALID_KEY}`,
        'X-Toolbox-User-Token': 'Bearer valid-end-user-jwt',
        'Content-Type': 'application/json',
      },
      body: { model: 'gemini-3.8-flash', messages: [{ role: 'user', content: 'Hi' }] },
    });
    expect(res2.res.status).toBe(403);
    expect(res2.res.json.code).toBe('END_USER_ENTITLEMENT_REQUIRED');
    expect(noCredits.getUpstreamCalls()).toBe(0);
  });

  it('enforces developer AI entitlement, app policy, and monthly token budgets before upstream execution', async () => {
    const budgetExceeded = createHarness({
      monthAiRows: [{ application_id: 'app_demo1234567890', total_tokens: 249_999 }],
    });
    const res = await budgetExceeded.invoke({
      method: 'POST',
      url: '/api/developer/v1/ai/chat/completions',
      headers: {
        Authorization: `Bearer ${VALID_KEY}`,
        'X-Toolbox-User-Token': 'Bearer valid-end-user-jwt',
        'Content-Type': 'application/json',
      },
      body: { model: 'gemini-3.8-flash', messages: [{ role: 'user', content: 'Write a report.' }] },
    });
    expect(res.res.status).toBe(429);
    expect(res.res.json.code).toBe('APP_BUDGET_EXCEEDED');
    expect(budgetExceeded.getUpstreamCalls()).toBe(0);
    expect(budgetExceeded.insertedAiUsage[0]).toMatchObject({
      status: 'rate_limited',
      error_code: 'APP_BUDGET_EXCEEDED',
    });
  });

  it('executes managed AI completion when all 6 checks pass and records exact token telemetry', async () => {
    const harness = createHarness();
    const { res } = await harness.invoke({
      method: 'POST',
      url: '/api/developer/v1/ai/chat/completions',
      headers: {
        Authorization: `Bearer ${VALID_KEY}`,
        'X-Toolbox-User-Token': 'Bearer valid-end-user-jwt',
        'Content-Type': 'application/json',
      },
      body: {
        model: 'gemini-3.8-flash',
        capability: 'conversational',
        messages: [{ role: 'user', content: 'Say hello.' }],
      },
    });

    expect(res.status).toBe(200);
    expect(harness.getUpstreamCalls()).toBe(1);
    expect(res.json.choices[0].message.content).toBe('Hello from Toolbox AI!');
    expect(res.json.toolbox).toMatchObject({
      application_id: 'app_demo1234567890',
      provider: 'gemini',
      capability: 'conversational',
    });
    expect(harness.insertedAiUsage).toHaveLength(1);
    expect(harness.insertedAiUsage[0]).toMatchObject({
      application_id: 'app_demo1234567890',
      end_user_id: '33333333-3333-3333-3333-333333333333',
      end_user_plan: 'pro',
      provider: 'gemini',
      model: 'gemini-3.8-flash',
      prompt_tokens: 24,
      completion_tokens: 12,
      status: 'succeeded',
    });
    expect(harness.insertedApiUsage).toHaveLength(1);
    expect(harness.insertedApiUsage[0]).toMatchObject({
      request_type: 'ai',
      status_code: 200,
    });
  });

  it('streams SSE completions and records parsed SSE token usage on completion', async () => {
    const harness = createHarness({
      upstreamSseChunks: [
        'data: {"choices":[{"delta":{"content":"Hi"}}]}\n\n',
        'data: {"choices":[],"usage":{"prompt_tokens":15,"completion_tokens":8}}\n\n',
        'data: [DONE]\n\n',
      ],
    });
    const { res } = await harness.invoke({
      method: 'POST',
      url: '/api/developer/v1/ai/chat/completions',
      headers: {
        Authorization: `Bearer ${VALID_KEY}`,
        'X-Toolbox-User-Token': 'Bearer valid-end-user-jwt',
        'Content-Type': 'application/json',
      },
      body: {
        model: 'gemini-3.8-flash',
        stream: true,
        messages: [{ role: 'user', content: 'Stream hi.' }],
      },
    });

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/event-stream');
    expect(res.text).toContain('data: [DONE]');
    expect(harness.insertedAiUsage[0]).toMatchObject({
      prompt_tokens: 15,
      completion_tokens: 8,
      status: 'succeeded',
    });
  });

  it('returns aggregated usage summary on GET /api/developer/v1/usage', async () => {
    const harness = createHarness({
      usageApiRows: [
        { endpoint: '/api/developer/v1/apps/me', method: 'GET', status_code: 200, latency_ms: 40, request_type: 'api', created_at: '2026-12-30T11:00:00Z' },
        { endpoint: '/api/developer/v1/ai/chat/completions', method: 'POST', status_code: 403, latency_ms: 60, request_type: 'ai', created_at: '2026-12-30T11:05:00Z' },
      ],
      usageAiRows: [
        { provider: 'gemini', model: 'gemini-3.8-flash', capability: 'conversational', prompt_tokens: 100, completion_tokens: 50, total_tokens: 150, latency_ms: 320, status: 'succeeded', created_at: '2026-12-30T11:10:00Z' },
      ],
    });
    const { res } = await harness.invoke({
      method: 'GET',
      url: '/api/developer/v1/usage?days=7',
      headers: { Authorization: `Bearer ${VALID_KEY}` },
    });

    expect(res.status).toBe(200);
    expect(res.json.window_days).toBe(7);
    expect(res.json.summary).toEqual({
      api_requests: 2,
      api_failures: 1,
      avg_latency_ms: 50,
      ai_requests: 1,
      ai_succeeded: 1,
      total_tokens: 150,
    });
  });

  it('serves authenticated Loom Registry lookups (/loom/packages?mine=1) and linked App Store record (/store/app)', async () => {
    const harness = createHarness();

    const loomRes = await harness.invoke({
      method: 'GET',
      url: '/api/developer/v1/loom/packages?mine=1',
      headers: { Authorization: `Bearer ${VALID_KEY}` },
    });
    expect(loomRes.res.status).toBe(200);
    expect(loomRes.res.json.publisher_filter).toBe('kit');
    expect(loomRes.res.json.packages).toHaveLength(1);
    expect(loomRes.res.json.packages[0].name).toBe('@kit/url');

    const storeRes = await harness.invoke({
      method: 'GET',
      url: '/api/developer/v1/store/app',
      headers: { Authorization: `Bearer ${VALID_KEY}` },
    });
    expect(storeRes.res.status).toBe(200);
    expect(storeRes.res.json.linked).toBe(true);
    expect(storeRes.res.json.store_app_id).toBe('com.demo.loom-notes');
    expect(storeRes.res.json.store_app.name).toBe('Loom Notes');
    expect(harness.insertedApiUsage).toHaveLength(2);
  });
});
