/**
 * Provider-neutral Toolbox Remote App Store HTTP API Server (`/v1/*`).
 *
 * Portable across Cloudflare Workers, Node.js, and Vitest (Web-standard Request/Response & Web Crypto).
 *
 * Security Guarantees:
 * - Unified Publisher Identity (`loom_publishers`, `loom_signing_keys`, `loom_auth_tokens`) with
 *   strictly disjoint `app-store:*` capability scopes (Loom `loom:*` tokens are rejected).
 * - Mandatory Ed25519 `toolbox.app.sig.v1` signature (`scope: 'toolbox-app'`) on every remote publish;
 *   rejects `loom.sig.v1`, unknown keys, revoked keys (both rotation & compromise), and suspended publishers.
 * - Server-authoritative ownership, monotonic SemVer, immutable published versions, and R2 rollback on DB error.
 * - Private apps return `404 NOT_FOUND` to unauthorized callers (zero enumeration) and emit
 *   `Cache-Control: private, no-store`.
 * - Tamper-evident Ed25519-signed 24-hour Private App Offline Leases (`toolbox.private-lease.v1`).
 */

import {
  APP_SIGNATURE_SCHEMA,
  PRIVATE_LEASE_SCHEMA,
  sha256HexBytes,
  sha256Integrity,
  signPrivateAuthLease,
  verifyToolboxAppSignature,
  type Ed25519KeyPair,
  type PinnedPublicKey,
  type ToolboxAppSignatureRecord,
} from '../../src/runtime/app-signing';
import { compareSemver, ManifestValidationError } from '../../src/runtime/manifest';
import { MAX_PACKAGE_BYTES, parseAppPackage } from '../../src/runtime/packaging';
import { isReservedSystemNamespace } from '../../src/runtime/app-policy';
import { VersionImmutableConflictError } from './memory-store';
import type {
  AppStoreBlobStore,
  AppStoreMetadataStore,
  AppStoreScope,
  EndUserTokenVerifier,
  StoreAclEntry,
  StoreAppRecord,
  StoreInviteRecord,
  StoreOwnershipTransferRecord,
  StorePublisherRecord,
  StoreScreenshot,
  StoreVersionRecord,
  VerifiedEndUser,
} from './types';

export const STORE_API_VERSION = '1';
const REPORT_RATE_LIMIT_PER_HOUR = 5;
const TRANSFER_TTL_MS = 72 * 60 * 60 * 1000;

export interface AppStoreServerOptions {
  metadataStore: AppStoreMetadataStore;
  blobStore: AppStoreBlobStore;
  verifyUserToken?: EndUserTokenVerifier;
  platformLeaseSigningKey?: Pick<Ed25519KeyPair, 'fingerprint' | 'privateKeyPkcs8Base64'> | null;
  allowedOrigins?: string[];
  now?: () => number;
  onLog?: (event: Record<string, unknown>) => void;
}

function randomHex(byteCount: number): string {
  const bytes = new Uint8Array(byteCount);
  globalThis.crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function extractBearerToken(request: Request): string | null {
  const auth = request.headers.get('Authorization') || request.headers.get('authorization');
  if (!auth) return null;
  const m = /^Bearer\s+(.+)$/i.exec(auth.trim());
  return m && m[1] ? m[1].trim() : null;
}

function validateScreenshots(raw: unknown): StoreScreenshot[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    throw new Error('Screenshots must be an array.');
  }
  if (raw.length > 8) {
    throw new Error('At most 8 screenshots are allowed.');
  }
  const out: StoreScreenshot[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      throw new Error('Invalid screenshot entry.');
    }
    const obj = item as Record<string, unknown>;
    const urlStr = typeof obj.url === 'string' ? obj.url.trim() : '';
    const alt = typeof obj.alt === 'string' ? obj.alt.trim().slice(0, 140) : '';
    let parsed: URL;
    try {
      parsed = new URL(urlStr);
    } catch {
      throw new Error(`Invalid screenshot URL "${urlStr}".`);
    }
    if (parsed.protocol !== 'https:') {
      throw new Error('Screenshot URLs must use HTTPS.');
    }
    out.push({
      url: parsed.toString(),
      alt: alt || 'Application screenshot',
      ...(typeof obj.width === 'number' && obj.width > 0 ? { width: Math.round(obj.width) } : {}),
      ...(typeof obj.height === 'number' && obj.height > 0 ? { height: Math.round(obj.height) } : {}),
    });
  }
  return out;
}

function sanitizePublicKeys(keys: PinnedPublicKey[]): PinnedPublicKey[] {
  return keys.map((k) => ({
    fingerprint: k.fingerprint,
    publicKeySpkiBase64: k.publicKeySpkiBase64,
    revokedAt: k.revokedAt ?? null,
    revocationType: k.revocationType ?? null,
    revocationReason: k.revocationReason ?? null,
  }));
}

export class AppStoreServer {
  private readonly store: AppStoreMetadataStore;
  private readonly blobs: AppStoreBlobStore;
  private readonly verifyUserToken?: EndUserTokenVerifier;
  private readonly platformLeaseKey: Pick<Ed25519KeyPair, 'fingerprint' | 'privateKeyPkcs8Base64'> | null;
  private readonly allowedOrigins: Set<string>;
  private readonly nowFn: () => number;
  private readonly onLog?: (event: Record<string, unknown>) => void;

  constructor(options: AppStoreServerOptions) {
    this.store = options.metadataStore;
    this.blobs = options.blobStore;
    this.verifyUserToken = options.verifyUserToken;
    this.platformLeaseKey = options.platformLeaseSigningKey ?? null;
    this.allowedOrigins = new Set(options.allowedOrigins ?? []);
    this.nowFn = options.now ?? (() => Date.now());
    this.onLog = options.onLog;
  }

  private nowIso(): string {
    return new Date(this.nowFn()).toISOString();
  }

  private baseHeaders(request: Request, extra: Record<string, string> = {}): Headers {
    const h = new Headers({
      'X-Store-Api-Version': STORE_API_VERSION,
      'X-Content-Type-Options': 'nosniff',
      ...extra,
    });
    const origin = request.headers.get('Origin');
    if (origin && (this.allowedOrigins.size === 0 || this.allowedOrigins.has(origin))) {
      h.set('Access-Control-Allow-Origin', origin);
      h.set('Vary', 'Origin');
    }
    return h;
  }

  private json(
    request: Request,
    data: unknown,
    status = 200,
    extraHeaders: Record<string, string> = {},
  ): Response {
    const headers = this.baseHeaders(request, {
      'Content-Type': 'application/json; charset=utf-8',
      ...extraHeaders,
    });
    return new Response(JSON.stringify(data), { status, headers });
  }

  private error(
    request: Request,
    status: number,
    code: string,
    message: string,
    details?: Record<string, unknown>,
    extraHeaders: Record<string, string> = {},
  ): Response {
    return this.json(
      request,
      {
        ok: false,
        code,
        error: message,
        ...(details ? { details } : {}),
      },
      status,
      extraHeaders,
    );
  }

  private async authenticatePublisher(
    request: Request,
    requiredScope: AppStoreScope,
  ): Promise<
    | { ok: true; publisher: StorePublisherRecord; scopes: string[] }
    | { ok: false; response: Response }
  > {
    const bearer = extractBearerToken(request);
    if (!bearer) {
      return {
        ok: false,
        response: this.error(request, 401, 'AUTH_REQUIRED', 'Publisher bearer token is required.'),
      };
    }
    const tokenHash = await sha256HexBytes(new TextEncoder().encode(bearer));
    const tokenRec = await this.store.getAuthTokenByHash(tokenHash);
    if (!tokenRec) {
      return {
        ok: false,
        response: this.error(request, 401, 'INVALID_TOKEN', 'Invalid or unrecognized publisher token.'),
      };
    }
    if (tokenRec.revokedAt) {
      return {
        ok: false,
        response: this.error(request, 401, 'TOKEN_REVOKED', 'Publisher token has been revoked.'),
      };
    }
    if (Date.parse(tokenRec.expiresAt) <= this.nowFn()) {
      return {
        ok: false,
        response: this.error(request, 401, 'TOKEN_EXPIRED', 'Publisher token has expired.'),
      };
    }
    if (!tokenRec.scopes.includes(requiredScope)) {
      return {
        ok: false,
        response: this.error(
          request,
          403,
          'INSUFFICIENT_SCOPE',
          `Token lacks required scope "${requiredScope}". Loom registry scopes cannot authorize Toolbox Store operations.`,
        ),
      };
    }
    const publisher = await this.store.getPublisher(tokenRec.publisherHandle);
    if (!publisher) {
      return {
        ok: false,
        response: this.error(request, 401, 'PUBLISHER_NOT_FOUND', 'Publisher identity not found.'),
      };
    }
    if (publisher.status === 'suspended') {
      return {
        ok: false,
        response: this.error(
          request,
          403,
          'PUBLISHER_SUSPENDED',
          `Publisher "${publisher.handle}" is suspended.`,
        ),
      };
    }
    return { ok: true, publisher, scopes: tokenRec.scopes };
  }

  private async authenticateOptionalEndUser(request: Request): Promise<VerifiedEndUser | null> {
    if (!this.verifyUserToken) return null;
    const bearer = extractBearerToken(request);
    if (!bearer) return null;
    try {
      return await this.verifyUserToken(bearer);
    } catch {
      return null;
    }
  }

  private async canUserAccessApp(
    app: StoreAppRecord,
    user: VerifiedEndUser | null,
  ): Promise<boolean> {
    if (app.visibility === 'public') {
      if (app.status === 'unpublished') {
        return Boolean(
          user && (user.isAdmin || (user.publisherHandle && user.publisherHandle === app.ownerPublisher)),
        );
      }
      return true;
    }
    // Private app: strictly requires authenticated user with owner/admin or explicit ACL/org membership
    if (!user) return false;
    if (user.isAdmin) return true;
    if (user.publisherHandle && user.publisherHandle === app.ownerPublisher) return true;
    const orgIds = await this.store.getUserOrgIds(user.accountId);
    return this.store.hasAppAccess(app.appId, user.accountId, orgIds);
  }

  private pickLatestVersion(versions: StoreVersionRecord[]): StoreVersionRecord | null {
    const active = versions.filter((v) => !v.securityTakedown);
    const pool = active.length > 0 ? active : versions;
    if (pool.length === 0) return null;
    return [...pool].sort((a, b) => compareSemver(b.version, a.version))[0] ?? null;
  }

  async handleRequest(request: Request): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: this.baseHeaders(request, {
          'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
          'Access-Control-Allow-Headers': 'Authorization, Content-Type, If-None-Match, X-Toolbox-Sdk-Version, X-Has-Lease',
          'Access-Control-Max-Age': '600',
        }),
      });
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    const method = request.method.toUpperCase();

    try {
      // 1. GET /v1/health
      if (method === 'GET' && path === '/v1/health') {
        return this.json(request, {
          ok: true,
          apiVersion: STORE_API_VERSION,
          maxPackageBytes: MAX_PACKAGE_BYTES,
          signatureSchema: APP_SIGNATURE_SCHEMA,
          leaseSchema: PRIVATE_LEASE_SCHEMA,
          storeTime: this.nowIso(),
        });
      }

      // 2. GET /v1/apps
      if (method === 'GET' && path === '/v1/apps') {
        return await this.handleListApps(request, url);
      }

      // 3. POST /v1/invites/redeem
      if (method === 'POST' && path === '/v1/invites/redeem') {
        return await this.handleRedeemInvite(request);
      }

      // 4. GET /v1/publishers/:handle
      const pubMatch = /^\/v1\/publishers\/([^/]+)$/.exec(path);
      if (method === 'GET' && pubMatch) {
        return await this.handleGetPublisher(request, decodeURIComponent(pubMatch[1]!));
      }

      // 5. /v1/apps/:appId/versions/:version/package
      const pkgMatch = /^\/v1\/apps\/([^/]+)\/versions\/([^/]+)\/package$/.exec(path);
      if (method === 'GET' && pkgMatch) {
        return await this.handleDownloadPackage(
          request,
          decodeURIComponent(pkgMatch[1]!),
          decodeURIComponent(pkgMatch[2]!),
        );
      }

      // 6. /v1/apps/:appId/versions/:version
      const verMatch = /^\/v1\/apps\/([^/]+)\/versions\/([^/]+)$/.exec(path);
      if (method === 'GET' && verMatch) {
        return await this.handleGetVersion(
          request,
          decodeURIComponent(verMatch[1]!),
          decodeURIComponent(verMatch[2]!),
        );
      }

      // 7. GET /v1/apps/:appId/access/check
      const checkMatch = /^\/v1\/apps\/([^/]+)\/access\/check$/.exec(path);
      if (method === 'GET' && checkMatch) {
        return await this.handleAccessCheck(request, url, decodeURIComponent(checkMatch[1]!));
      }

      // 8. GET|PUT /v1/apps/:appId/access
      const aclMatch = /^\/v1\/apps\/([^/]+)\/access$/.exec(path);
      if (aclMatch) {
        const appId = decodeURIComponent(aclMatch[1]!);
        if (method === 'GET') return await this.handleGetAccess(request, appId);
        if (method === 'PUT') return await this.handlePutAccess(request, appId);
      }

      // 9. POST /v1/apps/:appId/publish
      const publishMatch = /^\/v1\/apps\/([^/]+)\/publish$/.exec(path);
      if (method === 'POST' && publishMatch) {
        return await this.handlePublish(request, decodeURIComponent(publishMatch[1]!));
      }

      // 10. POST /v1/apps/:appId/invites
      const inviteMatch = /^\/v1\/apps\/([^/]+)\/invites$/.exec(path);
      if (method === 'POST' && inviteMatch) {
        return await this.handleCreateInvite(request, decodeURIComponent(inviteMatch[1]!));
      }

      // 11. POST /v1/apps/:appId/transfers/:transferId/accept
      const acceptTransferMatch = /^\/v1\/apps\/([^/]+)\/transfers\/([^/]+)\/accept$/.exec(path);
      if (method === 'POST' && acceptTransferMatch) {
        return await this.handleAcceptTransfer(
          request,
          decodeURIComponent(acceptTransferMatch[1]!),
          decodeURIComponent(acceptTransferMatch[2]!),
        );
      }

      // 12. POST /v1/apps/:appId/transfers
      const transferMatch = /^\/v1\/apps\/([^/]+)\/transfers$/.exec(path);
      if (method === 'POST' && transferMatch) {
        return await this.handleInitiateTransfer(request, decodeURIComponent(transferMatch[1]!));
      }

      // 13. POST /v1/apps/:appId/reports
      const reportMatch = /^\/v1\/apps\/([^/]+)\/reports$/.exec(path);
      if (method === 'POST' && reportMatch) {
        return await this.handleCreateReport(request, decodeURIComponent(reportMatch[1]!));
      }

      // 14. POST /v1/apps/:appId/takedown
      const takedownMatch = /^\/v1\/apps\/([^/]+)\/takedown$/.exec(path);
      if (method === 'POST' && takedownMatch) {
        return await this.handleTakedown(request, decodeURIComponent(takedownMatch[1]!));
      }

      // 15. GET|PATCH /v1/apps/:appId
      const appMatch = /^\/v1\/apps\/([^/]+)$/.exec(path);
      if (appMatch) {
        const appId = decodeURIComponent(appMatch[1]!);
        if (method === 'GET') return await this.handleGetApp(request, appId);
        if (method === 'PATCH') return await this.handlePatchApp(request, appId);
      }

      return this.error(request, 404, 'NOT_FOUND', `Route "${method} ${path}" not found.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unexpected server error.';
      this.onLog?.({ level: 'error', method, path, error: msg });
      return this.error(request, 500, 'INTERNAL_ERROR', 'Internal Store server error.');
    }
  }

  // ── Route Implementations ────────────────────────────────────────────────

  private async handleListApps(request: Request, url: URL): Promise<Response> {
    const q = (url.searchParams.get('q') || '').trim().toLowerCase();
    const category = (url.searchParams.get('category') || '').trim().toLowerCase();
    const publisherFilter = (url.searchParams.get('publisher') || '').trim().toLowerCase();
    const visibilityParam = (url.searchParams.get('visibility') || 'public').trim().toLowerCase();
    const sort = (url.searchParams.get('sort') || 'updated').trim().toLowerCase();
    const limit = Math.max(1, Math.min(50, Number(url.searchParams.get('limit') || 20) || 20));
    const cursor = Math.max(0, Number(url.searchParams.get('cursor') || 0) || 0);

    const user = await this.authenticateOptionalEndUser(request);
    if (visibilityParam === 'private' && !user) {
      return this.error(
        request,
        401,
        'AUTH_REQUIRED',
        'Authentication is required to list private applications.',
        undefined,
        { 'Cache-Control': 'private, no-store' },
      );
    }

    const userOrgIds = user ? await this.store.getUserOrgIds(user.accountId) : [];
    const allApps = await this.store.listApps();
    const results: Array<{
      app: StoreAppRecord;
      latestVersion: StoreVersionRecord;
      publisher: { handle: string; displayName: string; verified: boolean; status: string };
      totalDownloads: number;
    }> = [];

    for (const app of allApps) {
      if (app.status !== 'active') continue;
      if (visibilityParam === 'public' && app.visibility !== 'public') continue;
      if (visibilityParam === 'private' && app.visibility !== 'private') continue;

      if (app.visibility === 'private') {
        if (!user) continue;
        const allowed =
          user.isAdmin ||
          (user.publisherHandle && user.publisherHandle === app.ownerPublisher) ||
          (await this.store.hasAppAccess(app.appId, user.accountId, userOrgIds));
        if (!allowed) continue;
      }

      if (publisherFilter && app.ownerPublisher.toLowerCase() !== publisherFilter) continue;

      const versions = await this.store.listVersions(app.appId);
      const latest = this.pickLatestVersion(versions);
      if (!latest || latest.securityTakedown) continue;

      if (category && latest.manifest.category.toLowerCase() !== category) continue;
      if (q) {
        const hay = `${app.appId} ${latest.manifest.name} ${latest.manifest.description} ${app.ownerPublisher}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }

      const pub = await this.store.getPublisher(app.ownerPublisher);
      if (!pub || pub.status === 'suspended') continue;

      const totalDownloads = versions.reduce((sum, v) => sum + v.downloads, 0);
      results.push({
        app,
        latestVersion: latest,
        publisher: {
          handle: pub.handle,
          displayName: pub.displayName,
          verified: pub.verified,
          status: pub.status,
        },
        totalDownloads,
      });
    }

    if (sort === 'name') {
      results.sort((a, b) => a.latestVersion.manifest.name.localeCompare(b.latestVersion.manifest.name));
    } else if (sort === 'downloads') {
      results.sort((a, b) => b.totalDownloads - a.totalDownloads);
    } else {
      results.sort((a, b) => b.app.updatedAt.localeCompare(a.app.updatedAt));
    }

    const page = results.slice(cursor, cursor + limit);
    const nextCursor = cursor + limit < results.length ? String(cursor + limit) : null;
    const includesPrivate =
      visibilityParam === 'private' ||
      visibilityParam === 'all' ||
      page.some((r) => r.app.visibility === 'private');

    const items = page.map(({ app, latestVersion, publisher, totalDownloads }) => ({
      appId: app.appId,
      visibility: app.visibility,
      status: app.status,
      version: latestVersion.version,
      manifest: latestVersion.manifest,
      minSdkVersion: latestVersion.minSdkVersion,
      packageSha256: latestVersion.packageSha256,
      manifestSha256: latestVersion.manifestSha256,
      packageBytes: latestVersion.packageBytes,
      signature: latestVersion.signature,
      changelog: latestVersion.changelog,
      publishedAt: latestVersion.publishedAt,
      updatedAt: app.updatedAt,
      downloads: totalDownloads,
      publisher,
      screenshots: app.screenshots,
      pricing: app.pricing,
      authorizedSuccessors: app.authorizedSuccessors,
      deprecation: app.deprecated
        ? {
            reason: app.deprecationReason || 'Deprecated by publisher',
            replacementAppId: app.replacementAppId ?? undefined,
            deprecatedAt: app.deprecatedAt ?? undefined,
          }
        : undefined,
    }));

    const etagHash = await sha256HexBytes(
      new TextEncoder().encode(JSON.stringify({ items, nextCursor })),
    );
    const etag = `"${etagHash.slice(0, 24)}"`;
    const cacheControl = includesPrivate ? 'private, no-store' : 'public, max-age=30';

    if (!includesPrivate && request.headers.get('If-None-Match') === etag) {
      return new Response(null, {
        status: 304,
        headers: this.baseHeaders(request, { ETag: etag, 'Cache-Control': cacheControl }),
      });
    }

    return this.json(
      request,
      {
        ok: true,
        items,
        nextCursor,
        syncedAt: this.nowIso(),
      },
      200,
      { ETag: etag, 'Cache-Control': cacheControl },
    );
  }

  private async handleGetApp(request: Request, appId: string): Promise<Response> {
    const app = await this.store.getApp(appId);
    if (!app) {
      return this.error(request, 404, 'NOT_FOUND', 'Application not found.');
    }
    const user = await this.authenticateOptionalEndUser(request);
    if (!(await this.canUserAccessApp(app, user))) {
      // Anti-enumeration: identical 404 for nonexistent and unauthorized private apps
      return this.error(request, 404, 'NOT_FOUND', 'Application not found.', undefined, {
        'Cache-Control': 'private, no-store',
      });
    }
    const [versions, publisher] = await Promise.all([
      this.store.listVersions(appId),
      this.store.getPublisher(app.ownerPublisher),
    ]);
    const sortedVersions = [...versions].sort((a, b) => compareSemver(b.version, a.version));
    const cacheControl =
      app.visibility === 'private' ? 'private, no-store' : 'public, max-age=30';

    return this.json(
      request,
      {
        ok: true,
        app: {
          ...app,
          publisher: publisher
            ? {
                handle: publisher.handle,
                displayName: publisher.displayName,
                verified: publisher.verified,
                status: publisher.status,
                keys: sanitizePublicKeys(publisher.keys),
              }
            : null,
          versions: sortedVersions.map((v) => ({
            version: v.version,
            minSdkVersion: v.minSdkVersion,
            packageSha256: v.packageSha256,
            manifestSha256: v.manifestSha256,
            packageBytes: v.packageBytes,
            signature: v.signature,
            publishedAt: v.publishedAt,
            changelog: v.changelog,
            securityTakedown: v.securityTakedown,
            yankedReason: v.yankedReason ?? null,
            downloads: v.downloads,
          })),
        },
      },
      200,
      { 'Cache-Control': cacheControl },
    );
  }

  private async handleGetVersion(
    request: Request,
    appId: string,
    version: string,
  ): Promise<Response> {
    const app = await this.store.getApp(appId);
    if (!app) {
      return this.error(request, 404, 'NOT_FOUND', 'Application version not found.');
    }
    const user = await this.authenticateOptionalEndUser(request);
    if (!(await this.canUserAccessApp(app, user))) {
      return this.error(request, 404, 'NOT_FOUND', 'Application version not found.', undefined, {
        'Cache-Control': 'private, no-store',
      });
    }
    const ver = await this.store.getVersion(appId, version);
    if (!ver) {
      return this.error(request, 404, 'NOT_FOUND', 'Application version not found.');
    }
    const publisher = await this.store.getPublisher(ver.publisher);
    const signingKey = publisher?.keys.find(
      (k) => k.fingerprint === ver.signature.keyFingerprint,
    );
    const cacheControl =
      app.visibility === 'private' ? 'private, no-store' : 'public, max-age=60';

    let privateAuthLease = undefined;
    if (
      app.visibility === 'private' &&
      user &&
      app.status === 'active' &&
      !ver.securityTakedown &&
      this.platformLeaseKey
    ) {
      privateAuthLease = await signPrivateAuthLease(
        {
          leaseId: `lease_${randomHex(12)}`,
          accountId: user.accountId,
          appId: app.appId,
          aclVersion: app.aclVersion,
          authorizedAt: this.nowFn(),
        },
        this.platformLeaseKey,
      );
    }

    return this.json(
      request,
      {
        ok: true,
        appId: app.appId,
        version: ver.version,
        visibility: app.visibility,
        appStatus: app.status,
        ownerPublisher: app.ownerPublisher,
        authorizedSuccessors: app.authorizedSuccessors,
        manifest: ver.manifest,
        minSdkVersion: ver.minSdkVersion,
        packageSha256: ver.packageSha256,
        manifestSha256: ver.manifestSha256,
        packageBytes: ver.packageBytes,
        signature: ver.signature,
        signingKey: signingKey ? sanitizePublicKeys([signingKey])[0] : null,
        publisher: publisher
          ? {
              handle: publisher.handle,
              displayName: publisher.displayName,
              verified: publisher.verified,
              status: publisher.status,
              keys: sanitizePublicKeys(publisher.keys),
            }
          : null,
        changelog: ver.changelog,
        publishedAt: ver.publishedAt,
        securityTakedown: ver.securityTakedown || app.status === 'takedown',
        yankedReason: ver.yankedReason ?? null,
        downloadUrl: `/v1/apps/${encodeURIComponent(appId)}/versions/${encodeURIComponent(version)}/package`,
        ...(privateAuthLease ? { privateAuthLease } : {}),
      },
      200,
      { 'Cache-Control': cacheControl },
    );
  }

  private async handleDownloadPackage(
    request: Request,
    appId: string,
    version: string,
  ): Promise<Response> {
    const app = await this.store.getApp(appId);
    if (!app) {
      return this.error(request, 404, 'NOT_FOUND', 'Application package not found.');
    }
    const user = await this.authenticateOptionalEndUser(request);
    if (!(await this.canUserAccessApp(app, user))) {
      return this.error(request, 404, 'NOT_FOUND', 'Application package not found.', undefined, {
        'Cache-Control': 'private, no-store',
      });
    }
    const ver = await this.store.getVersion(appId, version);
    if (!ver) {
      return this.error(request, 404, 'NOT_FOUND', 'Application package not found.');
    }
    if (app.status === 'takedown' || ver.securityTakedown) {
      return this.error(
        request,
        410,
        'SECURITY_TAKEDOWN',
        ver.yankedReason || 'This application version was removed due to a security takedown.',
        undefined,
        { 'Cache-Control': 'private, no-store' },
      );
    }

    const bytes = await this.blobs.get(ver.r2ObjectKey);
    if (!bytes) {
      return this.error(request, 404, 'PACKAGE_BLOB_MISSING', 'Application package payload is unavailable.');
    }

    await this.store.incrementVersionDownloads(appId, version).catch(() => {});

    const cacheControl =
      app.visibility === 'private'
        ? 'private, no-store'
        : 'public, max-age=31536000, immutable';

    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: this.baseHeaders(request, {
        'Content-Type': 'application/vnd.toolbox.app+json',
        'Cache-Control': cacheControl,
        'X-Package-SHA256': ver.packageSha256,
        'X-Signature-Key': ver.signature.keyFingerprint,
        'X-App-Visibility': app.visibility,
      }),
    });
  }

  private async handleAccessCheck(
    request: Request,
    url: URL,
    appId: string,
  ): Promise<Response> {
    const user = await this.authenticateOptionalEndUser(request);
    if (!user) {
      return this.error(
        request,
        401,
        'AUTH_REQUIRED',
        'Authenticated user session is required to check private application access.',
        undefined,
        { 'Cache-Control': 'private, no-store' },
      );
    }

    const hasLeaseHint =
      url.searchParams.get('hasLease') === '1' || request.headers.get('X-Has-Lease') === '1';
    const app = await this.store.getApp(appId);
    const allowed =
      app && app.visibility === 'private' && app.status === 'active'
        ? await this.canUserAccessApp(app, user)
        : false;

    if (!app || !allowed) {
      return this.error(
        request,
        404,
        hasLeaseHint ? 'PRIVATE_ACCESS_REVOKED' : 'NOT_FOUND',
        hasLeaseHint
          ? 'Your access to this private application is no longer active.'
          : 'Application not found.',
        undefined,
        { 'Cache-Control': 'private, no-store' },
      );
    }

    if (!this.platformLeaseKey) {
      return this.error(
        request,
        503,
        'LEASE_SIGNING_NOT_CONFIGURED',
        'Private application lease signing is not configured on this edge instance.',
        undefined,
        { 'Cache-Control': 'private, no-store' },
      );
    }

    const lease = await signPrivateAuthLease(
      {
        leaseId: `lease_${randomHex(12)}`,
        accountId: user.accountId,
        appId: app.appId,
        aclVersion: app.aclVersion,
        authorizedAt: this.nowFn(),
      },
      this.platformLeaseKey,
    );

    return this.json(
      request,
      {
        ok: true,
        authorized: true,
        accountId: user.accountId,
        aclVersion: app.aclVersion,
        leaseExpiresAt: lease.payload.expiresAt,
        lease,
      },
      200,
      { 'Cache-Control': 'private, no-store' },
    );
  }

  private async handlePublish(request: Request, appId: string): Promise<Response> {
    const auth = await this.authenticatePublisher(request, 'app-store:publish');
    if (!auth.ok) return auth.response;
    const { publisher } = auth;

    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return this.error(request, 400, 'INVALID_JSON', 'Request body must be valid JSON.');
    }

    const packageJson = typeof body.packageJson === 'string' ? body.packageJson : '';
    const signature = body.signature as ToolboxAppSignatureRecord | undefined;
    const changelog = typeof body.changelog === 'string' ? body.changelog.trim().slice(0, 2000) : '';

    if (!signature) {
      await this.store.appendAuditLog({
        action: 'store.publish',
        actor: publisher.handle,
        target: appId,
        outcome: 'denied',
        detail: 'Missing mandatory Ed25519 signature',
      });
      return this.error(
        request,
        400,
        'SIGNATURE_REQUIRED',
        'Every remote Store publication must include a valid Ed25519 toolbox.app.sig.v1 signature.',
      );
    }

    const rawBytes = new TextEncoder().encode(packageJson);
    if (rawBytes.byteLength === 0) {
      return this.error(request, 400, 'EMPTY_PACKAGE', 'packageJson is required.');
    }
    if (rawBytes.byteLength > MAX_PACKAGE_BYTES) {
      return this.error(
        request,
        413,
        'PACKAGE_TOO_LARGE',
        `Package exceeds ${MAX_PACKAGE_BYTES} byte limit.`,
      );
    }

    if (isReservedSystemNamespace(appId)) {
      return this.error(
        request,
        403,
        'NAMESPACE_RESERVED',
        'App ID prefix "com.toolbox." is reserved for built-in System applications.',
      );
    }

    let parsed: Awaited<ReturnType<typeof parseAppPackage>>;
    try {
      parsed = await parseAppPackage(packageJson);
    } catch (err) {
      const msg =
        err instanceof ManifestValidationError
          ? err.message
          : 'Application package failed validation.';
      return this.error(request, 400, 'INVALID_PACKAGE', msg);
    }

    if (parsed.manifest.id !== appId) {
      return this.error(
        request,
        400,
        'APP_ID_MISMATCH',
        `Route appId "${appId}" does not match manifest id "${parsed.manifest.id}".`,
      );
    }

    if (parsed.manifest.developer.id !== publisher.handle) {
      return this.error(
        request,
        403,
        'PUBLISHER_MISMATCH',
        `Manifest developer.id "${parsed.manifest.developer.id}" must match authenticated publisher "${publisher.handle}".`,
      );
    }

    const existingApp = await this.store.getApp(appId);
    if (existingApp && existingApp.ownerPublisher !== publisher.handle) {
      await this.store.appendAuditLog({
        action: 'store.publish',
        actor: publisher.handle,
        target: appId,
        outcome: 'denied',
        detail: `Ownership mismatch (owner=${existingApp.ownerPublisher})`,
      });
      return this.error(
        request,
        403,
        'OWNERSHIP_MISMATCH',
        `Application "${appId}" is owned by publisher "${existingApp.ownerPublisher}".`,
      );
    }
    if (existingApp && existingApp.status === 'takedown') {
      return this.error(
        request,
        403,
        'APP_TAKEDOWN_LOCKED',
        `Application "${appId}" is locked under an administrative security takedown.`,
      );
    }

    const requestedVisibility =
      body.visibility === 'private' || body.visibility === 'public'
        ? body.visibility
        : parsed.manifest.class === 'private'
          ? 'private'
          : 'public';

    if (parsed.manifest.class === 'private' && requestedVisibility !== 'private') {
      return this.error(
        request,
        400,
        'VISIBILITY_MISMATCH',
        'Private applications (manifest.class = "private") cannot be published to the public Store.',
      );
    }
    if (existingApp && existingApp.visibility !== requestedVisibility) {
      return this.error(
        request,
        409,
        'VISIBILITY_IMMUTABLE',
        `Cannot change application visibility from "${existingApp.visibility}" to "${requestedVisibility}" during publish.`,
      );
    }

    let screenshots: StoreScreenshot[] = existingApp?.screenshots ?? [];
    if (body.screenshots !== undefined) {
      try {
        screenshots = validateScreenshots(body.screenshots);
      } catch (err) {
        return this.error(
          request,
          400,
          'INVALID_SCREENSHOTS',
          err instanceof Error ? err.message : 'Invalid screenshots.',
        );
      }
    }

    // Cryptographically verify mandatory Ed25519 signature (strict domain separation + reject any revoked key)
    const packageSha256 = await sha256Integrity(rawBytes);
    const manifestSha256 = await sha256Integrity(JSON.stringify(parsed.manifest));
    const sigCheck = await verifyToolboxAppSignature({
      appId,
      version: parsed.manifest.version,
      publisher: publisher.handle,
      packageSha256,
      manifestSha256,
      minSdkVersion: parsed.manifest.runtime.minSdkVersion,
      visibility: requestedVisibility,
      signature,
      publisherKeys: publisher.keys,
      rejectRotatedKeys: true,
    });

    if (!sigCheck.ok) {
      const status =
        sigCheck.status === 'revoked-key' || sigCheck.status === 'unknown-key' ? 403 : 400;
      const code =
        sigCheck.status === 'revoked-key'
          ? 'SIGNING_KEY_REVOKED'
          : sigCheck.status === 'unknown-key'
            ? 'UNKNOWN_SIGNING_KEY'
            : 'SIGNATURE_INVALID';
      await this.store.appendAuditLog({
        action: 'store.publish',
        actor: publisher.handle,
        target: `${appId}@${parsed.manifest.version}`,
        outcome: 'denied',
        detail: `${code}: ${sigCheck.error}`,
      });
      return this.error(request, status, code, sigCheck.error || 'Signature verification failed.');
    }

    // Validate signature timestamp bounds after cryptographic domain/key validation
    // (prevents extreme backdating or future postdating of signedAt timestamps)
    const signedAtMs = Date.parse(signature.signedAt);
    const nowMsForSig = this.nowFn();
    if (
      !Number.isFinite(signedAtMs) ||
      signedAtMs < nowMsForSig - 24 * 3_600_000 ||
      signedAtMs > nowMsForSig + 5 * 60_000
    ) {
      return this.error(
        request,
        400,
        'SIGNATURE_TIMESTAMP_INVALID',
        'Signature signedAt timestamp must be a valid ISO-8601 UTC date within 24 hours of server time.',
      );
    }

    // Enforce immutable published versions & strictly monotonic SemVer
    const existingVersions = await this.store.listVersions(appId);
    if (existingVersions.some((v) => v.version === parsed.manifest.version)) {
      return this.error(
        request,
        409,
        'VERSION_EXISTS',
        `Published version "${appId}@${parsed.manifest.version}" is immutable and cannot be overwritten.`,
      );
    }
    const highest = this.pickLatestVersion(existingVersions);
    if (highest && compareSemver(parsed.manifest.version, highest.version) <= 0) {
      return this.error(
        request,
        409,
        'VERSION_DOWNGRADE',
        `Incoming version "${parsed.manifest.version}" must be strictly greater than latest version "${highest.version}".`,
      );
    }

    // Never allow client manifest to self-declare verified=true; bind class & verified to server publisher state
    const authoritativeManifest = {
      ...parsed.manifest,
      class: (requestedVisibility === 'private' ? 'private' : 'store') as 'private' | 'store',
      developer: {
        ...parsed.manifest.developer,
        id: publisher.handle,
        name: parsed.manifest.developer.name || publisher.displayName,
        verified: publisher.verified,
      },
    };

    const shaHex = packageSha256.replace(/^sha256-/, '');
    const r2ObjectKey = `app-store-packages/${appId}/${parsed.manifest.version}/${shaHex}.tbapp`;
    const now = this.nowIso();

    await this.blobs.put(r2ObjectKey, rawBytes, {
      contentType: 'application/vnd.toolbox.app+json',
      sha256: packageSha256,
    });

    const appRecord: StoreAppRecord = existingApp
      ? {
          ...existingApp,
          status: existingApp.status === 'unpublished' ? 'active' : existingApp.status,
          screenshots,
          updatedAt: now,
        }
      : {
          appId,
          ownerPublisher: publisher.handle,
          visibility: requestedVisibility,
          status: 'active',
          deprecated: false,
          deprecationReason: null,
          replacementAppId: null,
          deprecatedAt: null,
          deprecatedBy: null,
          aclVersion: 1,
          screenshots,
          pricing: { model: 'free' },
          authorizedSuccessors: [],
          createdAt: now,
          updatedAt: now,
        };

    const versionRecord: StoreVersionRecord = {
      appId,
      version: parsed.manifest.version,
      publisher: publisher.handle,
      manifest: authoritativeManifest,
      minSdkVersion: parsed.manifest.runtime.minSdkVersion,
      packageSha256,
      manifestSha256,
      packageBytes: rawBytes.byteLength,
      r2ObjectKey,
      signature: {
        schema: signature.schema,
        scope: signature.scope,
        publisher: publisher.handle,
        keyFingerprint: signature.keyFingerprint,
        signedAt: signature.signedAt,
        signatureBase64: signature.signatureBase64,
      },
      publishedAt: now,
      changelog,
      securityTakedown: false,
      yankedReason: null,
      yankedAt: null,
      downloads: 0,
    };

    try {
      await this.store.publishAppVersion(appRecord, versionRecord);
    } catch (err) {
      // Compensating delete ONLY if no committed version already owns this exact R2 object key
      // (prevents a racing duplicate publish from deleting an already-published immutable blob).
      const committed = await this.store.getVersion(appId, parsed.manifest.version).catch(() => null);
      if (!committed || committed.r2ObjectKey !== r2ObjectKey) {
        await this.blobs.delete(r2ObjectKey).catch(() => {});
      }
      if (err instanceof VersionImmutableConflictError) {
        return this.error(request, 409, 'VERSION_EXISTS', err.message);
      }
      throw err;
    }

    await this.store.appendAuditLog({
      action: 'store.publish',
      actor: publisher.handle,
      target: `${appId}@${parsed.manifest.version}`,
      outcome: 'success',
      detail: `visibility=${requestedVisibility} key=${signature.keyFingerprint} sha256=${packageSha256}`,
    });

    return this.json(
      request,
      {
        ok: true,
        appId,
        version: versionRecord.version,
        visibility: appRecord.visibility,
        packageSha256,
        manifestSha256,
        signatureKeyFingerprint: signature.keyFingerprint,
        publishedAt: now,
      },
      201,
    );
  }

  private async handlePatchApp(request: Request, appId: string): Promise<Response> {
    const auth = await this.authenticatePublisher(request, 'app-store:manage');
    if (!auth.ok) return auth.response;
    const { publisher } = auth;

    const app = await this.store.getApp(appId);
    if (!app) {
      return this.error(request, 404, 'NOT_FOUND', 'Application not found.');
    }
    if (app.ownerPublisher !== publisher.handle) {
      return this.error(request, 403, 'OWNERSHIP_MISMATCH', 'Only the owning publisher may modify this listing.');
    }

    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return this.error(request, 400, 'INVALID_JSON', 'Request body must be valid JSON.');
    }

    const action = typeof body.action === 'string' ? body.action : '';
    const now = this.nowIso();

    if (action === 'deprecate') {
      const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
      if (reason.length < 4) {
        return this.error(request, 400, 'INVALID_REASON', 'Deprecation reason must be at least 4 characters.');
      }
      let replacementAppId: string | null = null;
      if (body.replacementAppId !== undefined && body.replacementAppId !== null && body.replacementAppId !== '') {
        if (typeof body.replacementAppId !== 'string') {
          return this.error(request, 400, 'INVALID_REPLACEMENT', 'replacementAppId must be a string.');
        }
        const repId = body.replacementAppId.trim();
        if (repId === appId) {
          return this.error(request, 400, 'INVALID_REPLACEMENT', 'An application cannot deprecate in favor of itself.');
        }
        const repApp = await this.store.getApp(repId);
        if (!repApp || repApp.status !== 'active') {
          return this.error(
            request,
            400,
            'INVALID_REPLACEMENT',
            `Replacement application "${repId}" does not exist or is not active.`,
          );
        }
        if (app.visibility === 'public' && repApp.visibility !== 'public') {
          return this.error(
            request,
            400,
            'INVALID_REPLACEMENT',
            'Public applications cannot specify a private replacement application.',
          );
        }
        replacementAppId = repId;
      }

      const updated: StoreAppRecord = {
        ...app,
        deprecated: true,
        deprecationReason: reason,
        replacementAppId,
        deprecatedAt: now,
        deprecatedBy: publisher.handle,
        updatedAt: now,
      };
      await this.store.upsertApp(updated);
      await this.store.appendAuditLog({
        action: 'store.deprecate',
        actor: publisher.handle,
        target: appId,
        outcome: 'success',
        detail: replacementAppId ? `replacement=${replacementAppId}` : reason,
      });
      return this.json(request, { ok: true, app: updated });
    }

    if (action === 'clearDeprecation') {
      const updated: StoreAppRecord = {
        ...app,
        deprecated: false,
        deprecationReason: null,
        replacementAppId: null,
        deprecatedAt: null,
        deprecatedBy: null,
        updatedAt: now,
      };
      await this.store.upsertApp(updated);
      await this.store.appendAuditLog({
        action: 'store.clearDeprecation',
        actor: publisher.handle,
        target: appId,
        outcome: 'success',
      });
      return this.json(request, { ok: true, app: updated });
    }

    if (action === 'unpublish') {
      const updated: StoreAppRecord = {
        ...app,
        status: 'unpublished',
        updatedAt: now,
      };
      await this.store.upsertApp(updated);
      await this.store.appendAuditLog({
        action: 'store.unpublish',
        actor: publisher.handle,
        target: appId,
        outcome: 'success',
      });
      return this.json(request, { ok: true, app: updated });
    }

    if (action === 'updateScreenshots') {
      let screenshots: StoreScreenshot[];
      try {
        screenshots = validateScreenshots(body.screenshots);
      } catch (err) {
        return this.error(
          request,
          400,
          'INVALID_SCREENSHOTS',
          err instanceof Error ? err.message : 'Invalid screenshots.',
        );
      }
      const updated: StoreAppRecord = { ...app, screenshots, updatedAt: now };
      await this.store.upsertApp(updated);
      await this.store.appendAuditLog({
        action: 'store.updateScreenshots',
        actor: publisher.handle,
        target: appId,
        outcome: 'success',
      });
      return this.json(request, { ok: true, app: updated });
    }

    return this.error(request, 400, 'UNSUPPORTED_ACTION', `Unsupported PATCH action "${action}".`);
  }

  private async handleGetPublisher(request: Request, handle: string): Promise<Response> {
    const pub = await this.store.getPublisher(handle);
    if (!pub) {
      return this.error(request, 404, 'NOT_FOUND', 'Publisher not found.');
    }
    const allApps = await this.store.listApps();
    const publicApps = allApps
      .filter((a) => a.ownerPublisher === handle && a.visibility === 'public' && a.status === 'active')
      .map((a) => ({
        appId: a.appId,
        deprecated: a.deprecated,
        updatedAt: a.updatedAt,
      }));

    return this.json(
      request,
      {
        ok: true,
        publisher: {
          handle: pub.handle,
          displayName: pub.displayName,
          verified: pub.verified,
          status: pub.status,
          bio: pub.bio ?? null,
          website: pub.website ?? null,
          createdAt: pub.createdAt,
          keys: sanitizePublicKeys(pub.keys),
        },
        apps: publicApps,
      },
      200,
      { 'Cache-Control': 'public, max-age=30' },
    );
  }

  private async handleInitiateTransfer(request: Request, appId: string): Promise<Response> {
    const auth = await this.authenticatePublisher(request, 'app-store:transfer');
    if (!auth.ok) return auth.response;
    const { publisher } = auth;

    const app = await this.store.getApp(appId);
    if (!app) return this.error(request, 404, 'NOT_FOUND', 'Application not found.');
    if (app.ownerPublisher !== publisher.handle) {
      return this.error(request, 403, 'OWNERSHIP_MISMATCH', 'Only the current owner can transfer ownership.');
    }

    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return this.error(request, 400, 'INVALID_JSON', 'Request body must be valid JSON.');
    }
    const targetHandle =
      typeof body.targetPublisherHandle === 'string' ? body.targetPublisherHandle.trim() : '';
    if (!targetHandle || targetHandle === publisher.handle) {
      return this.error(request, 400, 'INVALID_TARGET', 'Valid targetPublisherHandle is required.');
    }
    const target = await this.store.getPublisher(targetHandle);
    if (!target || target.status !== 'active') {
      return this.error(request, 404, 'TARGET_NOT_FOUND', 'Target publisher does not exist or is suspended.');
    }

    const nowMs = this.nowFn();
    const existingPending = await this.store.getPendingTransferForApp(appId);
    if (existingPending) {
      if (Date.parse(existingPending.expiresAt) <= nowMs) {
        await this.store.updateTransfer({
          ...existingPending,
          status: 'expired',
          resolvedAt: new Date(nowMs).toISOString(),
        });
      } else {
        return this.error(
          request,
          409,
          'TRANSFER_ALREADY_PENDING',
          `An active ownership transfer (${existingPending.id}) is already pending for "${appId}".`,
        );
      }
    }

    const transfer: StoreOwnershipTransferRecord = {
      id: `xfer_${randomHex(12)}`,
      appId,
      fromPublisher: publisher.handle,
      toPublisher: target.handle,
      status: 'pending',
      expiresAt: new Date(nowMs + TRANSFER_TTL_MS).toISOString(),
      createdAt: new Date(nowMs).toISOString(),
      resolvedAt: null,
    };
    await this.store.createTransfer(transfer);
    await this.store.appendAuditLog({
      action: 'store.transfer.initiate',
      actor: publisher.handle,
      target: `${appId} -> ${target.handle}`,
      outcome: 'success',
      detail: `transferId=${transfer.id}`,
    });
    return this.json(request, { ok: true, transfer }, 201);
  }

  private async handleAcceptTransfer(
    request: Request,
    appId: string,
    transferId: string,
  ): Promise<Response> {
    const auth = await this.authenticatePublisher(request, 'app-store:transfer');
    if (!auth.ok) return auth.response;
    const { publisher } = auth;

    const transfer = await this.store.getTransfer(transferId);
    if (!transfer || transfer.appId !== appId) {
      return this.error(request, 404, 'TRANSFER_NOT_FOUND', 'Ownership transfer not found.');
    }
    if (transfer.toPublisher !== publisher.handle) {
      return this.error(
        request,
        403,
        'TRANSFER_FORBIDDEN',
        'Only the designated target publisher may accept this transfer.',
      );
    }
    if (transfer.status !== 'pending') {
      return this.error(
        request,
        409,
        'TRANSFER_NOT_PENDING',
        `Transfer is already "${transfer.status}".`,
      );
    }
    if (Date.parse(transfer.expiresAt) <= this.nowFn()) {
      await this.store.updateTransfer({
        ...transfer,
        status: 'expired',
        resolvedAt: this.nowIso(),
      });
      return this.error(request, 410, 'TRANSFER_EXPIRED', 'Ownership transfer has expired.');
    }

    const app = await this.store.getApp(appId);
    if (!app || app.ownerPublisher !== transfer.fromPublisher) {
      return this.error(
        request,
        409,
        'OWNERSHIP_CHANGED',
        'Application ownership changed before transfer acceptance.',
      );
    }

    const now = this.nowIso();
    const successors = new Set(app.authorizedSuccessors);
    successors.add(publisher.handle);

    const updatedApp: StoreAppRecord = {
      ...app,
      ownerPublisher: publisher.handle,
      authorizedSuccessors: [...successors],
      updatedAt: now,
    };
    const acceptedTransfer: StoreOwnershipTransferRecord = {
      ...transfer,
      status: 'accepted',
      resolvedAt: now,
    };

    await this.store.upsertApp(updatedApp);
    await this.store.updateTransfer(acceptedTransfer);
    await this.store.appendAuditLog({
      action: 'store.transfer.accept',
      actor: publisher.handle,
      target: `${appId} (${transfer.fromPublisher} -> ${publisher.handle})`,
      outcome: 'success',
      detail: `transferId=${transfer.id}`,
    });

    return this.json(request, { ok: true, transfer: acceptedTransfer, app: updatedApp });
  }

  private async handleGetAccess(request: Request, appId: string): Promise<Response> {
    const auth = await this.authenticatePublisher(request, 'app-store:private-acl');
    if (!auth.ok) return auth.response;
    const app = await this.store.getApp(appId);
    if (!app) return this.error(request, 404, 'NOT_FOUND', 'Application not found.');
    if (app.ownerPublisher !== auth.publisher.handle) {
      return this.error(request, 403, 'OWNERSHIP_MISMATCH', 'Only the app owner may inspect ACLs.');
    }
    const [entries, invites] = await Promise.all([
      this.store.listAppAcl(appId),
      this.store.listInvites(appId),
    ]);
    return this.json(
      request,
      {
        ok: true,
        appId,
        aclVersion: app.aclVersion,
        entries,
        invites: invites.map(({ tokenHash: _hash, ...safe }) => safe),
      },
      200,
      { 'Cache-Control': 'private, no-store' },
    );
  }

  private async handlePutAccess(request: Request, appId: string): Promise<Response> {
    const auth = await this.authenticatePublisher(request, 'app-store:private-acl');
    if (!auth.ok) return auth.response;
    const app = await this.store.getApp(appId);
    if (!app) return this.error(request, 404, 'NOT_FOUND', 'Application not found.');
    if (app.ownerPublisher !== auth.publisher.handle) {
      return this.error(request, 403, 'OWNERSHIP_MISMATCH', 'Only the app owner may modify ACLs.');
    }

    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return this.error(request, 400, 'INVALID_JSON', 'Request body must be valid JSON.');
    }
    if (!Array.isArray(body.entries)) {
      return this.error(request, 400, 'INVALID_ACL', 'entries must be an array.');
    }

    const now = this.nowIso();
    const entries: StoreAclEntry[] = [];
    for (const raw of body.entries) {
      if (!raw || typeof raw !== 'object') {
        return this.error(request, 400, 'INVALID_ACL', 'Each ACL entry must be an object.');
      }
      const obj = raw as Record<string, unknown>;
      const subjectType = obj.subjectType;
      const subjectId = typeof obj.subjectId === 'string' ? obj.subjectId.trim() : '';
      if ((subjectType !== 'account' && subjectType !== 'org') || !subjectId) {
        return this.error(
          request,
          400,
          'INVALID_ACL',
          'Each ACL entry requires subjectType ("account" | "org") and non-empty subjectId.',
        );
      }
      entries.push({
        appId,
        subjectType,
        subjectId,
        grantedBy: auth.publisher.handle,
        createdAt: now,
      });
    }

    const aclVersion = await this.store.replaceAppAcl(appId, entries);
    await this.store.appendAuditLog({
      action: 'store.acl.replace',
      actor: auth.publisher.handle,
      target: appId,
      outcome: 'success',
      detail: `count=${entries.length} aclVersion=${aclVersion}`,
    });

    return this.json(
      request,
      { ok: true, appId, aclVersion, entries },
      200,
      { 'Cache-Control': 'private, no-store' },
    );
  }

  private async handleCreateInvite(request: Request, appId: string): Promise<Response> {
    const auth = await this.authenticatePublisher(request, 'app-store:private-acl');
    if (!auth.ok) return auth.response;
    const app = await this.store.getApp(appId);
    if (!app) return this.error(request, 404, 'NOT_FOUND', 'Application not found.');
    if (app.ownerPublisher !== auth.publisher.handle) {
      return this.error(request, 403, 'OWNERSHIP_MISMATCH', 'Only the app owner may create invites.');
    }
    if (app.visibility !== 'private') {
      return this.error(request, 400, 'NOT_PRIVATE_APP', 'Invites are only valid for private applications.');
    }

    let body: Record<string, unknown> = {};
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      body = {};
    }
    const maxUses = Math.max(1, Math.min(1000, Number(body.maxUses ?? 1) || 1));
    const expiresInHours = Math.max(1, Math.min(720, Number(body.expiresInHours ?? 72) || 72));
    const targetEmail =
      typeof body.targetEmail === 'string' && body.targetEmail.trim()
        ? body.targetEmail.trim().toLowerCase()
        : null;

    const rawInviteToken = `tbi_${randomHex(24)}`;
    const tokenHash = await sha256HexBytes(new TextEncoder().encode(rawInviteToken));
    const nowMs = this.nowFn();
    const invite: StoreInviteRecord = {
      id: `inv_${randomHex(10)}`,
      appId,
      tokenHash,
      targetEmail,
      maxUses,
      usesCount: 0,
      expiresAt: new Date(nowMs + expiresInHours * 3_600_000).toISOString(),
      revokedAt: null,
      createdBy: auth.publisher.handle,
      createdAt: new Date(nowMs).toISOString(),
    };
    await this.store.createInvite(invite);
    await this.store.appendAuditLog({
      action: 'store.invite.create',
      actor: auth.publisher.handle,
      target: appId,
      outcome: 'success',
      detail: `inviteId=${invite.id} maxUses=${maxUses}`,
    });

    return this.json(
      request,
      {
        ok: true,
        invite: {
          id: invite.id,
          appId: invite.appId,
          targetEmail: invite.targetEmail,
          maxUses: invite.maxUses,
          expiresAt: invite.expiresAt,
        },
        inviteToken: rawInviteToken, // Returned once only; server persists SHA-256 hash
      },
      201,
      { 'Cache-Control': 'private, no-store' },
    );
  }

  private async handleRedeemInvite(request: Request): Promise<Response> {
    const user = await this.authenticateOptionalEndUser(request);
    if (!user) {
      return this.error(request, 401, 'AUTH_REQUIRED', 'Sign in to redeem a private application invite.');
    }
    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return this.error(request, 400, 'INVALID_JSON', 'Request body must be valid JSON.');
    }
    const rawToken = typeof body.inviteToken === 'string' ? body.inviteToken.trim() : '';
    if (!rawToken) {
      return this.error(request, 400, 'INVALID_INVITE', 'inviteToken is required.');
    }

    const tokenHash = await sha256HexBytes(new TextEncoder().encode(rawToken));
    const invite = await this.store.getInviteByTokenHash(tokenHash);
    if (!invite) {
      return this.error(request, 404, 'INVITE_NOT_FOUND', 'Invite token is invalid.');
    }
    if (invite.revokedAt) {
      return this.error(request, 410, 'INVITE_REVOKED', 'Invite token has been revoked.');
    }
    if (Date.parse(invite.expiresAt) <= this.nowFn()) {
      return this.error(request, 410, 'INVITE_EXPIRED', 'Invite token has expired.');
    }
    if (invite.usesCount >= invite.maxUses) {
      return this.error(request, 410, 'INVITE_EXHAUSTED', 'Invite token has already been used.');
    }
    if (invite.targetEmail && invite.targetEmail.toLowerCase() !== user.email.toLowerCase()) {
      return this.error(
        request,
        403,
        'INVITE_EMAIL_MISMATCH',
        'This invite is restricted to a different email address.',
      );
    }

    await this.store.incrementInviteUses(invite.id);
    const aclVersion = await this.store.addAppAclEntry({
      appId: invite.appId,
      subjectType: 'account',
      subjectId: user.accountId,
      grantedBy: `invite:${invite.id}`,
      createdAt: this.nowIso(),
    });
    await this.store.appendAuditLog({
      action: 'store.invite.redeem',
      actor: user.accountId,
      target: invite.appId,
      outcome: 'success',
      detail: `inviteId=${invite.id} aclVersion=${aclVersion}`,
    });

    return this.json(
      request,
      { ok: true, appId: invite.appId, aclVersion },
      200,
      { 'Cache-Control': 'private, no-store' },
    );
  }

  private async handleCreateReport(request: Request, appId: string): Promise<Response> {
    const user = await this.authenticateOptionalEndUser(request);
    if (!user) {
      return this.error(request, 401, 'AUTH_REQUIRED', 'Sign in to report an application.');
    }

    const app = await this.store.getApp(appId);
    if (!app || !(await this.canUserAccessApp(app, user))) {
      return this.error(request, 404, 'NOT_FOUND', 'Application not found.');
    }

    const sinceIso = new Date(this.nowFn() - 3_600_000).toISOString();
    const recentCount = await this.store.countRecentReportsByAccount(user.accountId, sinceIso);
    if (recentCount >= REPORT_RATE_LIMIT_PER_HOUR) {
      return this.error(
        request,
        429,
        'RATE_LIMITED',
        'You have reached the hourly limit for application reports. Try again later.',
      );
    }

    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return this.error(request, 400, 'INVALID_JSON', 'Request body must be valid JSON.');
    }
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    const category = typeof body.category === 'string' && body.category.trim()
      ? body.category.trim().slice(0, 40)
      : 'security';
    const version = typeof body.version === 'string' && body.version.trim()
      ? body.version.trim()
      : null;

    if (reason.length < 8 || reason.length > 2000) {
      return this.error(
        request,
        400,
        'INVALID_REASON',
        'Report reason must be between 8 and 2000 characters.',
      );
    }

    const reportId = `rpt_${randomHex(10)}`;
    await this.store.createReport({
      id: reportId,
      appId,
      version,
      reporterAccountId: user.accountId,
      category,
      reason,
      status: 'open',
      createdAt: this.nowIso(),
    });
    await this.store.appendAuditLog({
      action: 'store.report.create',
      actor: user.accountId,
      target: version ? `${appId}@${version}` : appId,
      outcome: 'success',
      detail: `reportId=${reportId} category=${category}`,
    });

    return this.json(request, { ok: true, reportId }, 201);
  }

  private async handleTakedown(request: Request, appId: string): Promise<Response> {
    let actor = '';
    const user = await this.authenticateOptionalEndUser(request);
    if (user?.isAdmin) {
      actor = `admin:${user.accountId}`;
    } else {
      const adminToken = await this.authenticatePublisher(request, 'app-store:admin');
      if (!adminToken.ok) {
        return this.error(
          request,
          403,
          'ADMIN_REQUIRED',
          'Platform administrator privileges are required for security takedowns.',
        );
      }
      actor = `admin-token:${adminToken.publisher.handle}`;
    }

    const app = await this.store.getApp(appId);
    if (!app) {
      return this.error(request, 404, 'NOT_FOUND', 'Application not found.');
    }

    let body: Record<string, unknown> = {};
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      body = {};
    }
    const reason =
      typeof body.reason === 'string' && body.reason.trim()
        ? body.reason.trim()
        : 'Removed due to security policy violation.';
    const version = typeof body.version === 'string' && body.version.trim() ? body.version.trim() : null;

    if (version) {
      const ver = await this.store.getVersion(appId, version);
      if (!ver) {
        return this.error(request, 404, 'NOT_FOUND', 'Application version not found.');
      }
      await this.store.markVersionTakedown(appId, version, reason);
    } else {
      await this.store.upsertApp({
        ...app,
        status: 'takedown',
        updatedAt: this.nowIso(),
      });
      const versions = await this.store.listVersions(appId);
      for (const v of versions) {
        await this.store.markVersionTakedown(appId, v.version, reason);
      }
    }

    await this.store.appendAuditLog({
      action: 'store.takedown',
      actor,
      target: version ? `${appId}@${version}` : appId,
      outcome: 'success',
      detail: reason,
    });

    return this.json(request, {
      ok: true,
      appId,
      ...(version ? { version } : { status: 'takedown' }),
      reason,
    });
  }
}
