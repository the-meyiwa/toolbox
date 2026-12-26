/* Cloudflare Worker production adapter for the Official Loom Package Registry (`/api/loom-registry/v1/*`).
   - Supports direct edge execution backed by Cloudflare D1 (`env.REGISTRY_DB`) OR Supabase PostgreSQL
     (`env.SUPABASE_URL` + `env.SUPABASE_SERVICE_ROLE_KEY`) paired with Cloudflare R2 (`env.FILES`).
   - Also supports optional forwarding when `env.LOOM_REGISTRY_BACKEND_URL` is configured.
   - Validates staging/production configuration before serving traffic and redacts all secrets from logs.
   - Leaves all existing Toolbox `/api/*` and `/storage/*` routes untouched. */

import {
  D1RegistryMetadataStore,
  LoomRegistryServer,
  SupabaseRegistryMetadataStore,
  validateRegistryConfig,
} from '../packages/lang-registry/index.ts';

export class R2ArchiveBlobStore {
  constructor(bucket, prefix = 'loom-packages/') {
    this.bucket = bucket;
    this.prefix = prefix;
  }

  async put(key, bytes, metadata = {}) {
    await this.bucket.put(`${this.prefix}${key}.loompkg`, bytes, {
      httpMetadata: {
        contentType: metadata.contentType || 'application/vnd.loom.archive+json',
        cacheControl: 'public, max-age=31536000, immutable',
      },
      customMetadata: {
        ...(metadata.integrity ? { integrity: metadata.integrity } : {}),
      },
    });
  }

  async get(key) {
    const obj = await this.bucket.get(`${this.prefix}${key}.loompkg`);
    if (!obj) return null;
    return new Uint8Array(await obj.arrayBuffer());
  }

  async head(key) {
    const obj = await this.bucket.head(`${this.prefix}${key}.loompkg`);
    return obj ? { size: obj.size } : null;
  }

  async delete(key) {
    await this.bucket.delete(`${this.prefix}${key}.loompkg`);
  }
}

let cachedEdgeServer = null;
let cachedEdgeKey = null;

function createEdgeRegistryServer(env) {
  const key = `${env.REGISTRY_ENVIRONMENT || 'production'}|${env.REGISTRY_ALLOWED_ORIGINS || ''}|${env.REGISTRY_DB ? 'd1' : env.SUPABASE_URL || ''}`;
  if (cachedEdgeServer && cachedEdgeKey === key) {
    return cachedEdgeServer;
  }
  const metadataStore = env.REGISTRY_DB
    ? new D1RegistryMetadataStore(env.REGISTRY_DB)
    : new SupabaseRegistryMetadataStore({
        supabaseUrl: env.SUPABASE_URL,
        serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY,
      });
  const blobStore = new R2ArchiveBlobStore(env.FILES);
  const allowedOrigins = (env.REGISTRY_ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  cachedEdgeServer = new LoomRegistryServer({
    metadataStore,
    blobStore,
    environment: env.REGISTRY_ENVIRONMENT || 'production',
    allowedOrigins,
    onLog: (ev) => {
      console.log(JSON.stringify({ service: 'loom-registry', ...ev }));
    },
  });
  cachedEdgeKey = key;
  return cachedEdgeServer;
}

export async function handleLoomRegistryRequest(request, env) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/api/loom-registry/v1')) {
    return null;
  }

  // Option A: Forward to dedicated external Loom Registry backend if explicitly configured
  if (env.LOOM_REGISTRY_BACKEND_URL) {
    const subPath = url.pathname.slice('/api/loom-registry'.length);
    const target = new URL(`${subPath}${url.search}`, env.LOOM_REGISTRY_BACKEND_URL);
    const forwarded = new Request(target, request);
    forwarded.headers.set('X-Forwarded-Host', url.host);
    forwarded.headers.set('X-Forwarded-Proto', url.protocol.replace(':', ''));
    try {
      return await fetch(forwarded, { redirect: 'manual' });
    } catch {
      return Response.json(
        { ok: false, code: 'REGISTRY_UNAVAILABLE', error: 'Loom package registry backend is unreachable.' },
        { status: 502 },
      );
    }
  }

  // Option B: Direct edge execution using Cloudflare D1 (or Supabase) + Cloudflare R2
  const validation = validateRegistryConfig({
    REGISTRY_ENVIRONMENT: env.REGISTRY_ENVIRONMENT || 'production',
    REGISTRY_PUBLIC_URL: env.REGISTRY_PUBLIC_URL || `${url.origin}/api/loom-registry`,
    REGISTRY_ALLOWED_ORIGINS: env.REGISTRY_ALLOWED_ORIGINS,
    SUPABASE_URL: env.SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: env.SUPABASE_SERVICE_ROLE_KEY,
    REGISTRY_DB: env.REGISTRY_DB,
    FILES: env.FILES,
  });

  if (!validation.ok) {
    return Response.json(
      {
        ok: false,
        code: 'REGISTRY_NOT_CONFIGURED',
        error: 'Loom Package Registry environment configuration is incomplete.',
        missing: validation.errors.length,
      },
      { status: 503 },
    );
  }

  // Rewrite `/api/loom-registry/v1/...` -> `/v1/...` for canonical LoomRegistryServer routing
  const rewrittenUrl = new URL(request.url);
  rewrittenUrl.pathname = url.pathname.slice('/api/loom-registry'.length);
  const internalReq = new Request(rewrittenUrl.toString(), request);
  const server = createEdgeRegistryServer(env);
  return server.handleRequest(internalReq);
}
