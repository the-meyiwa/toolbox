import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error -- server-mail.js is an untyped Node ESM server module
import { handleMail, listAccounts, saveAccount, __test as mailTest } from '../../server-mail.js';

function createMockRequest({
  method = 'GET',
  headers = {},
  body,
}: {
  method?: string;
  headers?: Record<string, string>;
  body?: unknown;
}) {
  const payload = body !== undefined ? JSON.stringify(body) : '';
  const req = Readable.from(payload ? [Buffer.from(payload)] : []) as Readable & {
    method: string;
    headers: Record<string, string>;
    socket: { remoteAddress: string };
  };
  req.method = method;
  req.headers = { host: 'localhost:4175', ...headers };
  req.socket = { remoteAddress: '127.0.0.1' };
  return req;
}

function createMockResponse() {
  const headers: Record<string, string | string[]> = {};
  let statusCode = 0;
  let body = '';
  return {
    headersSent: false,
    setHeader(name: string, value: string | string[]) {
      headers[name.toLowerCase()] = value;
    },
    writeHead(status: number, hdrs: Record<string, string> = {}) {
      statusCode = status;
      for (const [k, v] of Object.entries(hdrs)) {
        headers[k.toLowerCase()] = v;
      }
      this.headersSent = true;
    },
    end(chunk?: string | Buffer) {
      if (chunk) body += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
      this.headersSent = true;
    },
    get status() {
      return statusCode;
    },
    get headers() {
      return headers;
    },
    get text() {
      return body;
    },
    json() {
      return JSON.parse(body);
    },
  };
}

function signTestState(payload: Record<string, unknown>, secret: string): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

describe('Mail OAuth — Google-only policy & Microsoft removal regressions', () => {
  let prevCwd: string;
  let tmpDir: string;
  const envBackup: Record<string, string | undefined> = {};
  const ENV_KEYS = [
    'NODE_ENV',
    'SUPABASE_URL',
    'VITE_SUPABASE_URL',
    'SUPABASE_ANON_KEY',
    'VITE_SUPABASE_ANON_KEY',
    'SUPABASE_SERVICE_ROLE_KEY',
    'GOOGLE_CLIENT_ID',
    'GOOGLE_CLIENT_SECRET',
    'GOOGLE_REDIRECT_URI',
    'MAIL_OAUTH_STATE_SECRET',
    'MAIL_TOKEN_SECRET',
  ];

  const USER_ID = 'user-mail-regression-1';
  const AUTH_HEADER = { authorization: 'Bearer test-valid-session-token-12345' };

  beforeEach(() => {
    prevCwd = process.cwd();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'toolbox-mail-test-'));
    process.chdir(tmpDir);

    for (const k of ENV_KEYS) envBackup[k] = process.env[k];
    process.env.NODE_ENV = 'test';
    process.env.SUPABASE_URL = 'https://auth.example.test';
    process.env.SUPABASE_ANON_KEY = 'anon-test-key';
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    process.env.GOOGLE_CLIENT_ID = 'google-client-id-test';
    process.env.GOOGLE_CLIENT_SECRET = 'google-client-secret-test';
    process.env.GOOGLE_REDIRECT_URI = 'http://localhost:4175/api/mail/oauth/callback';
    process.env.MAIL_OAUTH_STATE_SECRET = 'mail-state-secret-test';
    process.env.MAIL_TOKEN_SECRET = 'mail-token-secret-test';

    mailTest.accountCache.clear();
    mailTest.authCache.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    mailTest.accountCache.clear();
    mailTest.authCache.clear();
    process.chdir(prevCwd);
    fs.rmSync(tmpDir, { recursive: true, force: true });
    for (const k of ENV_KEYS) {
      if (envBackup[k] === undefined) delete process.env[k];
      else process.env[k] = envBackup[k];
    }
  });

  function mockAuthAndGoogleFetch() {
    return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url === 'https://auth.example.test/auth/v1/user') {
        return new Response(JSON.stringify({ id: USER_ID, email: 'ada@madselkie.com' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === 'https://oauth2.googleapis.com/token') {
        return new Response(
          JSON.stringify({
            access_token: 'google-access-token',
            refresh_token: 'google-refresh-token',
            expires_in: 3600,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === 'https://www.googleapis.com/oauth2/v2/userinfo') {
        return new Response(JSON.stringify({ email: 'ada@gmail.com' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.startsWith('https://oauth2.googleapis.com/revoke')) {
        return new Response('', { status: 200 });
      }
      throw new Error(`Unexpected external fetch during test: ${url}`);
    });
  }

  it('supports Google OAuth init and callback end-to-end and reports Google-only status', async () => {
    mockAuthAndGoogleFetch();

    // 1. OAuth init for Google
    const initUrl = new URL('http://localhost:4175/api/mail/oauth/init?provider=google&origin=http://localhost:4175');
    const initRes = createMockResponse();
    await handleMail(createMockRequest({ headers: AUTH_HEADER }), initRes, initUrl);

    expect(initRes.status).toBe(200);
    const initBody = initRes.json();
    expect(initBody.success).toBe(true);
    expect(initBody.provider).toBe('google');
    const authRedirect = new URL(initBody.url);
    expect(authRedirect.origin).toBe('https://accounts.google.com');
    expect(authRedirect.pathname).toBe('/o/oauth2/v2/auth');
    const state = authRedirect.searchParams.get('state');
    expect(state).toBeTruthy();

    const setCookie = String(initRes.headers['set-cookie'] || '');
    const nonceMatch = setCookie.match(/toolbox_mail_nonce=([^;]+)/);
    expect(nonceMatch).not.toBeNull();
    const nonce = nonceMatch![1];

    // 2. OAuth callback for Google
    const cbUrl = new URL(
      `http://localhost:4175/api/mail/oauth/callback?code=auth-code-123&state=${encodeURIComponent(state!)}`,
    );
    const cbRes = createMockResponse();
    await handleMail(
      createMockRequest({ headers: { cookie: `toolbox_mail_nonce=${nonce}` } }),
      cbRes,
      cbUrl,
    );

    expect(cbRes.status).toBe(200);
    expect(cbRes.text).toContain('toolbox:mail-oauth-success');
    expect(cbRes.text).toContain('google:ada@gmail.com');

    // 3. Status exposes Google account & Google-only provider readiness
    const statusRes = createMockResponse();
    await handleMail(
      createMockRequest({ headers: AUTH_HEADER }),
      statusRes,
      new URL('http://localhost:4175/api/mail/status'),
    );
    expect(statusRes.status).toBe(200);
    const statusBody = statusRes.json();
    expect(statusBody.configured).toBe(true);
    expect(statusBody.accounts.map((a: { id: string }) => a.id)).toEqual(['google:ada@gmail.com']);
    expect(statusBody.providersReady).toEqual({ google: true });
    expect('microsoft' in statusBody.providersReady).toBe(false);
  });

  it('rejects Microsoft OAuth init and Microsoft OAuth callbacks with HTTP 400', async () => {
    const fetchSpy = mockAuthAndGoogleFetch();

    // 1. OAuth init?provider=microsoft must fail with 400
    const initRes = createMockResponse();
    await handleMail(
      createMockRequest({ headers: AUTH_HEADER }),
      initRes,
      new URL('http://localhost:4175/api/mail/oauth/init?provider=microsoft&origin=http://localhost:4175'),
    );
    expect(initRes.status).toBe(400);
    expect(initRes.json().success).toBe(false);
    expect(initRes.json().error).toMatch(/Only Google accounts are supported/i);
    expect(initRes.headers['set-cookie']).toBeUndefined();

    // 2. Even a validly signed callback state with provider='microsoft' must fail with 400 and never exchange tokens
    const nonce = 'nonce-ms-rejected';
    const forgedMsState = signTestState(
      {
        userId: USER_ID,
        provider: 'microsoft',
        nonce,
        expiresAt: Date.now() + 60_000,
        appOrigin: 'http://localhost:4175',
      },
      process.env.MAIL_OAUTH_STATE_SECRET!,
    );
    const cbRes = createMockResponse();
    await handleMail(
      createMockRequest({ headers: { cookie: `toolbox_mail_nonce=${nonce}` } }),
      cbRes,
      new URL(`http://localhost:4175/api/mail/oauth/callback?code=ms-code&state=${encodeURIComponent(forgedMsState)}`),
    );

    expect(cbRes.status).toBe(400);
    expect(cbRes.text).toContain('Only Google accounts are supported for Mail.');
    // Ensure no outbound token request was made (only the earlier Supabase user auth call happened)
    const tokenCalls = fetchSpy.mock.calls.filter(([u]) => String(u).includes('token'));
    expect(tokenCalls).toHaveLength(0);
  });

  it('hides legacy Microsoft accounts from active status/mail operations while still allowing disconnect cleanup', async () => {
    mockAuthAndGoogleFetch();

    // Seed both a Google mailbox and a legacy persisted Microsoft mailbox
    await saveAccount(USER_ID, {
      provider: 'google',
      email: 'ada@gmail.com',
      tokens: { access_token: 'g-tok', refresh_token: 'g-ref', expires_at: Date.now() + 3_600_000 },
    });
    await saveAccount(USER_ID, {
      provider: 'microsoft',
      email: 'legacy@outlook.com',
      tokens: { access_token: 'm-tok', refresh_token: 'm-ref', expires_at: Date.now() + 3_600_000 },
    });

    // Status exposes only Google
    const statusRes = createMockResponse();
    await handleMail(
      createMockRequest({ headers: AUTH_HEADER }),
      statusRes,
      new URL('http://localhost:4175/api/mail/status'),
    );
    expect(statusRes.status).toBe(200);
    expect(statusRes.json().accounts.map((a: { id: string }) => a.id)).toEqual(['google:ada@gmail.com']);

    // Direct folder request targeting legacy Microsoft mailbox is blocked
    const foldersRes = createMockResponse();
    await handleMail(
      createMockRequest({ headers: AUTH_HEADER }),
      foldersRes,
      new URL('http://localhost:4175/api/mail/folders?accountId=microsoft:legacy@outlook.com'),
    );
    expect(foldersRes.status).toBe(404);

    // Disconnect still cleans up the legacy Microsoft record cleanly without affecting Google
    const discRes = createMockResponse();
    await handleMail(
      createMockRequest({
        method: 'POST',
        headers: AUTH_HEADER,
        body: { accountId: 'microsoft:legacy@outlook.com' },
      }),
      discRes,
      new URL('http://localhost:4175/api/mail/disconnect'),
    );
    expect(discRes.status).toBe(200);
    expect(discRes.json()).toEqual({ success: true, removed: 'microsoft:legacy@outlook.com' });

    const remaining = await listAccounts(USER_ID, { fresh: true });
    expect(remaining.map((a: { id: string }) => a.id)).toEqual(['google:ada@gmail.com']);
  });

  it('removes Microsoft sign-in UI, menu options, and Assistant guidance while keeping Google/Gmail intact', () => {
    const root = prevCwd;
    const mailSetup = fs.readFileSync(path.join(root, 'legacy-toolbox/js/views/mail-setup.js'), 'utf8');
    const mailTool = fs.readFileSync(path.join(root, 'legacy-toolbox/js/tools/mail.js'), 'utf8');
    const mailTools = fs.readFileSync(path.join(root, 'legacy-toolbox/js/lib/assistant/mail-tools.js'), 'utf8');
    const aiProvider = fs.readFileSync(path.join(root, 'legacy-toolbox/js/lib/ai-provider.js'), 'utf8');
    const guide = fs.readFileSync(path.join(root, 'legacy-toolbox/js/lib/assistant/toolbox-guide.js'), 'utf8');
    const settingsUi = fs.readFileSync(path.join(root, 'legacy-toolbox/js/lib/settings-ui.js'), 'utf8');
    const settingsApp = fs.readFileSync(path.join(root, 'src/apps/settings/SettingsApp.tsx'), 'utf8');

    // No Microsoft / Outlook sign-in UI or account-menu entries
    expect(mailSetup).not.toMatch(/microsoft|outlook|hotmail|office365|ICON_MS/i);
    expect(mailSetup).toContain('Continue with Google');
    expect(mailTool).not.toMatch(/Add Microsoft account|provider === 'microsoft'/i);
    expect(mailTool).toContain('Add Google account');

    // No Microsoft / Outlook guidance in Assistant mail prompts or Settings mail copy
    expect(mailTools).not.toMatch(/Gmail or Outlook|Gmail\/Outlook/i);
    expect(aiProvider).not.toMatch(/Gmail\/Outlook/i);
    expect(guide).not.toMatch(/Gmail (and|or) Microsoft/i);
    expect(settingsUi).not.toMatch(/Gmail and Microsoft/i);
    expect(settingsApp).not.toMatch(/email gmail microsoft outlook/i);
  });
});
