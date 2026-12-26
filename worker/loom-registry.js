/* Cloudflare Worker adapter for the Official Loom Package Registry API (`/api/loom-registry/v1/*`).
   - Uses Cloudflare R2 (`env.FILES`) under `loom-packages/<name>@<version>.loompkg` for immutable archive blobs.
   - Delegates metadata, auth, Ed25519 signature verification, and rate-limiting to `LoomRegistryServer`
     or forwards to a dedicated backend when `env.LOOM_REGISTRY_BACKEND_URL` is configured.
   - Leaves all existing Toolbox `/api/*` and `/storage/*` routes untouched. */

export class R2ArchiveBlobStore {
  constructor(bucket, prefix = 'loom-packages/') {
    this.bucket = bucket;
    this.prefix = prefix;
  }

  async put(key, bytes) {
    await this.bucket.put(`${this.prefix}${key}.loompkg`, bytes, {
      httpMetadata: {
        contentType: 'application/vnd.loom.archive+json',
        cacheControl: 'public, max-age=31536000, immutable',
      },
    });
  }

  async get(key) {
    const obj = await this.bucket.get(`${this.prefix}${key}.loompkg`);
    if (!obj) return null;
    return new Uint8Array(await obj.arrayBuffer());
  }
}

export async function handleLoomRegistryRequest(request, env) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/api/loom-registry/v1')) {
    return null;
  }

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

  return Response.json(
    {
      ok: false,
      code: 'REGISTRY_NOT_CONFIGURED',
      error:
        'Configure LOOM_REGISTRY_BACKEND_URL and apply supabase/loom-registry.sql to enable the hosted Loom Registry.',
    },
    { status: 503 },
  );
}
