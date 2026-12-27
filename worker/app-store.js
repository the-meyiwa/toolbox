/* Cloudflare Worker production adapter for the Toolbox Remote App Store (`/api/app-store/v1/*`).
   - Direct edge execution backed by Cloudflare D1 (`env.REGISTRY_DB`, reusing unified
     `loom_publishers` / `loom_signing_keys` / `loom_auth_tokens` + `0002_app_store.sql` tables)
     and Cloudflare R2 (`env.FILES`).
   - Verifies end-user sessions via Supabase Auth (`/auth/v1/user`) when `env.SUPABASE_URL` is configured.
   - Signs 24-hour tamper-evident Private App Offline Leases using `env.STORE_LEASE_SIGNING_KEY_PKCS8`
     + `env.STORE_LEASE_SIGNING_KEY_FINGERPRINT` (never exposed to clients; fails closed if absent).
   - Leaves all existing `/api/loom-registry/v1/*`, `/api/storage/*`, and `/api/*` routes untouched. */

import {
  AppStoreServer,
  D1AppStoreMetadataStore,
  R2AppStoreBlobStore,
} from '../packages/app-store-server/index.ts';

let cachedServer = null;
let cachedKey = null;

const JWT_FORMAT_RE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

function createSupabaseUserVerifier(env) {
  const supabaseUrl = (env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/+$/, '');
  const apiKey = env.SUPABASE_ANON_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY || env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!supabaseUrl || !apiKey) return undefined;

  return async (bearerToken) => {
    // Never forward opaque publisher PATs or malformed strings to Supabase Auth
    if (!JWT_FORMAT_RE.test(bearerToken)) return null;
    try {
      const res = await fetch(`${supabaseUrl}/auth/v1/user`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${bearerToken}`,
          apikey: apiKey,
        },
      });
      if (!res.ok) return null;
      const user = await res.json();
      if (!user || typeof user.id !== 'string') return null;
      if (user.banned_until && Date.parse(user.banned_until) > Date.now()) {
        return null;
      }
      const appMeta = user.app_metadata && typeof user.app_metadata === 'object' ? user.app_metadata : {};
      return {
        accountId: user.id,
        email: typeof user.email === 'string' ? user.email : '',
        isAdmin: appMeta.role === 'admin' || appMeta.is_store_admin === true,
        publisherHandle:
          typeof appMeta.publisher_handle === 'string' && appMeta.publisher_handle.trim()
            ? appMeta.publisher_handle.trim()
            : null,
      };
    } catch {
      return null;
    }
  };
}

function getEdgeStoreServer(env) {
  const key = [
    env.REGISTRY_ALLOWED_ORIGINS || '',
    env.STORE_LEASE_SIGNING_KEY_FINGERPRINT || '',
    env.SUPABASE_URL || '',
  ].join('|');
  if (cachedServer && cachedKey === key) return cachedServer;

  const allowedOrigins = (env.REGISTRY_ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const platformLeaseSigningKey =
    env.STORE_LEASE_SIGNING_KEY_PKCS8 && env.STORE_LEASE_SIGNING_KEY_FINGERPRINT
      ? {
          fingerprint: String(env.STORE_LEASE_SIGNING_KEY_FINGERPRINT).trim(),
          privateKeyPkcs8Base64: String(env.STORE_LEASE_SIGNING_KEY_PKCS8).trim(),
        }
      : null;

  cachedServer = new AppStoreServer({
    metadataStore: new D1AppStoreMetadataStore(env.REGISTRY_DB),
    blobStore: new R2AppStoreBlobStore(env.FILES),
    verifyUserToken: createSupabaseUserVerifier(env),
    platformLeaseSigningKey,
    allowedOrigins,
    onLog: (ev) => {
      console.log(JSON.stringify({ service: 'toolbox-app-store', ...ev }));
    },
  });
  cachedKey = key;
  return cachedServer;
}

export async function handleAppStoreRequest(request, env) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/api/app-store/v1')) {
    return null;
  }

  if (!env.REGISTRY_DB || !env.FILES) {
    return Response.json(
      {
        ok: false,
        code: 'STORE_NOT_CONFIGURED',
        error: 'Toolbox Remote App Store storage bindings are not configured.',
      },
      {
        status: 503,
        headers: {
          'X-Store-Api-Version': '1',
          'X-Content-Type-Options': 'nosniff',
        },
      },
    );
  }

  const rewrittenUrl = new URL(request.url);
  rewrittenUrl.pathname = url.pathname.slice('/api/app-store'.length);
  const internalReq = new Request(rewrittenUrl.toString(), request);
  const server = getEdgeStoreServer(env);
  return server.handleRequest(internalReq);
}
