/**
 * Official Loom Package Registry `/v1` HTTP API Server.
 *
 * Designed around standard Web Fetch API (`Request` -> `Response`) so the EXACT same
 * server core runs cleanly in:
 * - Cloudflare Workers (`worker/loom-registry.js` + R2 + Supabase)
 * - Node.js HTTP servers
 * - In-process tests & local Developer Studio sandboxes (via `server.createFetch()`)
 *
 * Security & Operational Guarantees:
 * - Immutable published versions (re-publishing an existing `name@version` returns `409 Conflict`).
 * - Strict package identity & publisher scope authorization.
 * - Full deterministic archive validation + SHA-256 verification + Ed25519 signature verification on publish.
 * - Sliding-window rate limiting + authentication throttling.
 * - Structured audit log (never records tokens or private secrets).
 */

import {
  decodeBase64,
  MAX_ARCHIVE_SERIALIZED_BYTES,
  sha256Hex,
  unpackAndVerifyArchive,
} from './archive';
import {
  computePublicKeyFingerprint,
  type RegisteredPublicKey,
  verifyPackageSignature,
} from './crypto';
import {
  isPublisherAuthorizedForScope,
  validatePackageName,
  validatePublisherHandle,
} from './identity';
import type {
  PackageTargetCompatibility,
  PublishVersionRequest,
  RegistryAuditLogEntry,
  RegistryAuthSession,
  RegistryPackageDetail,
  RegistryPackageSummary,
  RegistryPublisherProfile,
  RegistryVersionRecord,
  SearchPackagesResponse,
  SecurityAdvisory,
} from './provider';
import { isValidSemver, sortSemverDescending } from './semver';

export interface RegistryArchiveBlobStore {
  put(key: string, bytes: Uint8Array): Promise<void>;
  get(key: string): Promise<Uint8Array | null>;
}

export class InMemoryArchiveBlobStore implements RegistryArchiveBlobStore {
  private readonly blobs = new Map<string, Uint8Array>();

  async put(key: string, bytes: Uint8Array): Promise<void> {
    this.blobs.set(key, new Uint8Array(bytes));
  }

  async get(key: string): Promise<Uint8Array | null> {
    const found = this.blobs.get(key);
    return found ? new Uint8Array(found) : null;
  }
}

interface StoredPublisher {
  handle: string;
  displayName: string;
  verified: boolean;
  status: 'active' | 'suspended';
  bio?: string;
  website?: string;
  secretHash: string;
  createdAt: string;
  keys: RegisteredPublicKey[];
}

interface StoredPackage {
  name: string;
  scope: string | null;
  ownerPublisher: string;
  deprecated: boolean;
  deprecationMessage: string | null;
  createdAt: string;
  updatedAt: string;
  versions: Map<string, RegistryVersionRecord>;
}

interface StoredSession {
  tokenHash: string;
  publisher: string;
  expiresAt: string;
  scopes: string[];
}

export interface RateLimitConfig {
  windowMs: number;
  maxRequests: number;
  maxAuthFailures: number;
  maxPublishesPerWindow: number;
}

export interface LoomRegistryServerOptions {
  blobStore?: RegistryArchiveBlobStore;
  rateLimits?: Partial<RateLimitConfig>;
  now?: () => number;
}

const VALID_TARGETS = new Set<PackageTargetCompatibility>(['toolbox', 'script', 'library']);

function jsonResponse(body: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Loom-Registry-API': 'v1',
      ...extraHeaders,
    },
  });
}

function errorResponse(status: number, code: string, error: string): Response {
  return jsonResponse({ ok: false, code, error }, status);
}

function randomTokenHex(): string {
  const bytes = new Uint8Array(24);
  globalThis.crypto.getRandomValues(bytes);
  return `ltok_${Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')}`;
}

export class LoomRegistryServer {
  private readonly blobs: RegistryArchiveBlobStore;
  private readonly publishers = new Map<string, StoredPublisher>();
  private readonly packages = new Map<string, StoredPackage>();
  private readonly sessions = new Map<string, StoredSession>(); // tokenHash -> session
  private readonly advisories: SecurityAdvisory[] = [];
  private readonly auditLogs: RegistryAuditLogEntry[] = [];
  private readonly rateBuckets = new Map<string, number[]>();
  private readonly rateLimits: RateLimitConfig;
  private readonly now: () => number;

  constructor(options: LoomRegistryServerOptions = {}) {
    this.blobs = options.blobStore ?? new InMemoryArchiveBlobStore();
    this.now = options.now ?? (() => Date.now());
    this.rateLimits = {
      windowMs: options.rateLimits?.windowMs ?? 60_000,
      maxRequests: options.rateLimits?.maxRequests ?? 200,
      maxAuthFailures: options.rateLimits?.maxAuthFailures ?? 10,
      maxPublishesPerWindow: options.rateLimits?.maxPublishesPerWindow ?? 30,
    };
  }

  /**
   * Programmatically registers a publisher account with a hashed secret (used for seeding/bootstrap & tests).
   */
  async seedPublisher(input: {
    handle: string;
    displayName: string;
    secret: string;
    verified?: boolean;
    bio?: string;
    website?: string;
    publicKeys?: RegisteredPublicKey[];
  }): Promise<RegistryPublisherProfile> {
    const check = validatePublisherHandle(input.handle);
    if (!check.ok) throw new Error(check.error);
    const secretHash = await sha256Hex(`loom-pub-secret:${check.handle}:${input.secret}`);
    const createdAt = new Date(this.now()).toISOString();
    const record: StoredPublisher = {
      handle: check.handle,
      displayName: input.displayName.trim() || check.handle,
      verified: Boolean(input.verified),
      status: 'active',
      bio: input.bio,
      website: input.website,
      secretHash,
      createdAt,
      keys: input.publicKeys ? [...input.publicKeys] : [],
    };
    this.publishers.set(check.handle, record);
    return this.toPublisherProfile(record);
  }

  /**
   * Adds a security advisory (e.g. from registry maintainers / security response).
   */
  addAdvisory(advisory: SecurityAdvisory): void {
    this.advisories.push({ ...advisory });
  }

  getAuditLogs(): RegistryAuditLogEntry[] {
    return [...this.auditLogs];
  }

  /**
   * Returns a `fetch`-compatible function for direct integration with `HttpRegistryProvider`.
   */
  createFetch(): typeof fetch {
    return (async (input: RequestInfo | URL, init?: RequestInit) => {
      const req =
        input instanceof Request
          ? input
          : new Request(String(input), {
              method: init?.method,
              headers: init?.headers,
              body: init?.body,
            });
      return this.handleRequest(req);
    }) as typeof fetch;
  }

  private recordAudit(
    action: string,
    actor: string,
    outcome: 'success' | 'denied' | 'error',
    target?: string,
    detail?: string,
  ): void {
    this.auditLogs.push({
      id: `aud_${this.auditLogs.length + 1}`,
      at: new Date(this.now()).toISOString(),
      action,
      actor,
      outcome,
      ...(target ? { target } : {}),
      ...(detail ? { detail } : {}),
    });
    if (this.auditLogs.length > 500) {
      this.auditLogs.splice(0, this.auditLogs.length - 500);
    }
  }

  private checkRateLimit(bucketKey: string, limit: number): boolean {
    const now = this.now();
    const cutoff = now - this.rateLimits.windowMs;
    const prev = (this.rateBuckets.get(bucketKey) ?? []).filter((ts) => ts > cutoff);
    if (prev.length >= limit) {
      this.rateBuckets.set(bucketKey, prev);
      return false;
    }
    prev.push(now);
    this.rateBuckets.set(bucketKey, prev);
    return true;
  }

  private async authenticate(req: Request): Promise<StoredSession | null> {
    const auth = req.headers.get('Authorization') ?? '';
    if (!auth.startsWith('Bearer ')) return null;
    const rawToken = auth.slice('Bearer '.length).trim();
    if (!rawToken) return null;
    const tokenHash = await sha256Hex(rawToken);
    const session = this.sessions.get(tokenHash);
    if (!session) return null;
    if (Date.parse(session.expiresAt) <= this.now()) {
      this.sessions.delete(tokenHash);
      return null;
    }
    return session;
  }

  private toPublisherProfile(pub: StoredPublisher): RegistryPublisherProfile {
    let pkgCount = 0;
    for (const pkg of this.packages.values()) {
      if (pkg.ownerPublisher === pub.handle) pkgCount++;
    }
    return {
      handle: pub.handle,
      displayName: pub.displayName,
      verified: pub.verified,
      status: pub.status,
      bio: pub.bio,
      website: pub.website,
      createdAt: pub.createdAt,
      keys: pub.keys.map((k) => ({ ...k })),
      packageCount: pkgCount,
    };
  }

  private toPackageSummary(pkg: StoredPackage): RegistryPackageSummary {
    const allVersions = [...pkg.versions.values()];
    const activeVersions = allVersions.filter((v) => !v.yanked);
    const ordered = sortSemverDescending(
      (activeVersions.length > 0 ? activeVersions : allVersions).map((v) => v.version),
    );
    const latest = pkg.versions.get(ordered[0]!) ?? allVersions[0]!;
    const pub = this.publishers.get(pkg.ownerPublisher);
    const totalDownloads = allVersions.reduce((sum, v) => sum + v.downloads, 0);
    const advisoryCount = this.advisories.filter((a) => a.packageName === pkg.name).length;

    return {
      name: pkg.name,
      scope: pkg.scope,
      publisher: pkg.ownerPublisher,
      publisherVerified: Boolean(pub?.verified),
      latestVersion: latest.version,
      description: latest.description,
      license: latest.license,
      target: latest.target,
      repositoryUrl: latest.repositoryUrl,
      documentationUrl: latest.documentationUrl,
      totalDownloads,
      deprecated: pkg.deprecated,
      deprecationMessage: pkg.deprecationMessage,
      createdAt: pkg.createdAt,
      updatedAt: pkg.updatedAt,
      versionCount: allVersions.length,
      advisoryCount,
    };
  }

  private toPackageDetail(pkg: StoredPackage): RegistryPackageDetail {
    const summary = this.toPackageSummary(pkg);
    const orderedVersions = sortSemverDescending([...pkg.versions.keys()]).map(
      (v) => pkg.versions.get(v)!,
    );
    const pub = this.publishers.get(pkg.ownerPublisher);
    return {
      ...summary,
      versions: orderedVersions,
      advisories: this.advisories.filter((a) => a.packageName === pkg.name),
      publisherKeys: pub ? pub.keys.map((k) => ({ ...k })) : [],
    };
  }

  private async readJsonBody<T>(req: Request, maxBytes = 256 * 1024): Promise<{ ok: true; data: T } | { ok: false; response: Response }> {
    const text = await req.text();
    const byteLen = new TextEncoder().encode(text).byteLength;
    if (byteLen > maxBytes) {
      return {
        ok: false,
        response: errorResponse(413, 'PAYLOAD_TOO_LARGE', `Request body exceeds maximum allowed size (${maxBytes} bytes).`),
      };
    }
    try {
      return { ok: true, data: (text ? JSON.parse(text) : {}) as T };
    } catch {
      return { ok: false, response: errorResponse(400, 'INVALID_JSON', 'Request body must be valid JSON.') };
    }
  }

  async handleRequest(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const pathname = url.pathname.replace(/\/+$/, '') || '/';
    const method = req.method.toUpperCase();
    const clientIp = req.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() || 'local';

    if (!this.checkRateLimit(`req:${clientIp}`, this.rateLimits.maxRequests)) {
      this.recordAudit('rate_limit', clientIp, 'denied', pathname);
      return errorResponse(429, 'RATE_LIMITED', 'Too many registry requests. Please slow down.');
    }

    try {
      // GET /v1/health
      if (method === 'GET' && pathname === '/v1/health') {
        return jsonResponse({
          ok: true,
          service: 'loom-registry',
          version: 'v1',
          packages: this.packages.size,
          publishers: this.publishers.size,
        });
      }

      // POST /v1/auth/login
      if (method === 'POST' && pathname === '/v1/auth/login') {
        const bodyRes = await this.readJsonBody<{ handle?: string; secret?: string }>(req, 16 * 1024);
        if (!bodyRes.ok) return bodyRes.response;
        const handle = (bodyRes.data.handle ?? '').trim().toLowerCase();
        const secret = bodyRes.data.secret ?? '';

        if (!this.checkRateLimit(`auth-fail:${clientIp}:${handle}`, this.rateLimits.maxAuthFailures)) {
          this.recordAudit('auth.login', handle || clientIp, 'denied', undefined, 'Throttled repeated auth attempts');
          return errorResponse(429, 'AUTH_THROTTLED', 'Too many authentication attempts. Try again later.');
        }

        const pub = this.publishers.get(handle);
        const candidateHash = await sha256Hex(`loom-pub-secret:${handle}:${secret}`);
        if (!pub || pub.status !== 'active' || pub.secretHash !== candidateHash) {
          this.recordAudit('auth.login', handle || 'unknown', 'denied', undefined, 'Invalid credentials');
          return errorResponse(401, 'INVALID_CREDENTIALS', 'Invalid publisher handle or secret.');
        }

        const rawToken = randomTokenHex();
        const tokenHash = await sha256Hex(rawToken);
        const expiresAt = new Date(this.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
        const session: StoredSession = {
          tokenHash,
          publisher: pub.handle,
          expiresAt,
          scopes: ['publish', 'manage:keys', 'manage:packages'],
        };
        this.sessions.set(tokenHash, session);
        this.recordAudit('auth.login', pub.handle, 'success');
        const payload: RegistryAuthSession = {
          token: rawToken,
          publisher: pub.handle,
          expiresAt,
          scopes: session.scopes,
        };
        return jsonResponse(payload, 200);
      }

      // POST /v1/auth/logout
      if (method === 'POST' && pathname === '/v1/auth/logout') {
        const session = await this.authenticate(req);
        if (session) {
          this.sessions.delete(session.tokenHash);
          this.recordAudit('auth.logout', session.publisher, 'success');
        }
        return jsonResponse({ ok: true });
      }

      // GET /v1/auth/whoami
      if (method === 'GET' && pathname === '/v1/auth/whoami') {
        const session = await this.authenticate(req);
        if (!session) return errorResponse(401, 'UNAUTHORIZED', 'Authentication required.');
        const pub = this.publishers.get(session.publisher);
        return jsonResponse({
          publisher: session.publisher,
          verified: Boolean(pub?.verified),
          expiresAt: session.expiresAt,
        });
      }

      // GET /v1/audit-logs (authenticated publisher's own events)
      if (method === 'GET' && pathname === '/v1/audit-logs') {
        const session = await this.authenticate(req);
        if (!session) return errorResponse(401, 'UNAUTHORIZED', 'Authentication required.');
        const own = this.auditLogs.filter((l) => l.actor === session.publisher);
        return jsonResponse({ logs: own });
      }

      // GET /v1/advisories
      if (method === 'GET' && pathname === '/v1/advisories') {
        const pkgFilter = url.searchParams.get('package');
        const items = pkgFilter
          ? this.advisories.filter((a) => a.packageName === pkgFilter)
          : [...this.advisories];
        return jsonResponse({ advisories: items });
      }

      // GET /v1/publishers
      if (method === 'GET' && pathname === '/v1/publishers') {
        const profiles = [...this.publishers.values()]
          .map((p) => this.toPublisherProfile(p))
          .sort((a, b) => a.handle.localeCompare(b.handle));
        return jsonResponse({ publishers: profiles });
      }

      // POST /v1/publishers
      if (method === 'POST' && pathname === '/v1/publishers') {
        const bodyRes = await this.readJsonBody<{
          handle?: string;
          displayName?: string;
          secret?: string;
          bio?: string;
          website?: string;
        }>(req, 32 * 1024);
        if (!bodyRes.ok) return bodyRes.response;
        const check = validatePublisherHandle(bodyRes.data.handle ?? '');
        if (!check.ok) return errorResponse(400, 'INVALID_HANDLE', check.error);
        if (this.publishers.has(check.handle)) {
          return errorResponse(409, 'PUBLISHER_EXISTS', `Publisher "@${check.handle}" already exists.`);
        }
        const secret = bodyRes.data.secret?.trim() || randomTokenHex();
        const profile = await this.seedPublisher({
          handle: check.handle,
          displayName: bodyRes.data.displayName?.trim() || check.handle,
          secret,
          bio: bodyRes.data.bio,
          website: bodyRes.data.website,
        });
        this.recordAudit('publisher.create', check.handle, 'success', check.handle);
        return jsonResponse(profile, 201);
      }

      // /v1/publishers/:name[/...]
      const pubMatch = pathname.match(/^\/v1\/publishers\/([^/]+)(?:\/(.*))?$/);
      if (pubMatch) {
        const handle = decodeURIComponent(pubMatch[1]!);
        const sub = pubMatch[2] ?? '';
        const pub = this.publishers.get(handle);

        if (method === 'GET' && sub === '') {
          if (!pub) return errorResponse(404, 'PUBLISHER_NOT_FOUND', `Publisher "${handle}" not found.`);
          return jsonResponse(this.toPublisherProfile(pub));
        }

        if (method === 'GET' && sub === 'packages') {
          if (!pub) return errorResponse(404, 'PUBLISHER_NOT_FOUND', `Publisher "${handle}" not found.`);
          const pkgs = [...this.packages.values()]
            .filter((p) => p.ownerPublisher === handle)
            .map((p) => this.toPackageSummary(p))
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
          return jsonResponse({ packages: pkgs });
        }

        if (method === 'POST' && sub === 'keys') {
          const session = await this.authenticate(req);
          if (!session) return errorResponse(401, 'UNAUTHORIZED', 'Authentication required.');
          if (session.publisher !== handle || !pub) {
            this.recordAudit('key.register', session.publisher, 'denied', handle);
            return errorResponse(403, 'FORBIDDEN', 'You can only manage keys for your own publisher account.');
          }
          const bodyRes = await this.readJsonBody<{ publicKeySpkiBase64?: string; label?: string }>(req, 16 * 1024);
          if (!bodyRes.ok) return bodyRes.response;
          const spki = bodyRes.data.publicKeySpkiBase64?.trim();
          if (!spki) return errorResponse(400, 'INVALID_KEY', 'publicKeySpkiBase64 is required.');
          let fingerprint: string;
          try {
            fingerprint = await computePublicKeyFingerprint(spki);
          } catch {
            return errorResponse(400, 'INVALID_KEY', 'Invalid base64 SPKI public key.');
          }
          const existing = pub.keys.find((k) => k.fingerprint === fingerprint);
          if (existing) {
            return jsonResponse(existing, 200);
          }
          const keyRec: RegisteredPublicKey = {
            fingerprint,
            publicKeySpkiBase64: spki,
            label: bodyRes.data.label?.trim() || 'signing-key',
            createdAt: new Date(this.now()).toISOString(),
            revokedAt: null,
            revocationReason: null,
          };
          pub.keys.push(keyRec);
          this.recordAudit('key.register', session.publisher, 'success', fingerprint);
          return jsonResponse(keyRec, 201);
        }

        const revokeMatch = sub.match(/^keys\/([^/]+)\/revoke$/);
        if (method === 'POST' && revokeMatch) {
          const session = await this.authenticate(req);
          if (!session) return errorResponse(401, 'UNAUTHORIZED', 'Authentication required.');
          if (session.publisher !== handle || !pub) {
            this.recordAudit('key.revoke', session.publisher, 'denied', handle);
            return errorResponse(403, 'FORBIDDEN', 'You can only revoke keys for your own publisher account.');
          }
          const fp = decodeURIComponent(revokeMatch[1]!);
          const keyRec = pub.keys.find((k) => k.fingerprint === fp);
          if (!keyRec) return errorResponse(404, 'KEY_NOT_FOUND', `Signing key "${fp}" not found.`);
          const bodyRes = await this.readJsonBody<{ reason?: string }>(req, 8 * 1024);
          if (!bodyRes.ok) return bodyRes.response;
          keyRec.revokedAt = new Date(this.now()).toISOString();
          keyRec.revocationReason = bodyRes.data.reason?.trim() || 'Revoked by publisher';
          this.recordAudit('key.revoke', session.publisher, 'success', fp, keyRec.revocationReason);
          return jsonResponse(keyRec, 200);
        }
      }

      // GET /v1/packages (search + pagination + sort)
      if (method === 'GET' && pathname === '/v1/packages') {
        const q = (url.searchParams.get('q') ?? '').trim().toLowerCase();
        const publisherFilter = (url.searchParams.get('publisher') ?? '').trim().toLowerCase();
        const targetFilter = (url.searchParams.get('target') ?? '').trim().toLowerCase();
        const sort = url.searchParams.get('sort') ?? 'updated';
        const page = Math.max(1, Number(url.searchParams.get('page') ?? '1') || 1);
        const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit') ?? '20') || 20));

        let summaries = [...this.packages.values()].map((p) => this.toPackageSummary(p));
        if (q) {
          summaries = summaries.filter(
            (s) =>
              s.name.toLowerCase().includes(q) ||
              s.description.toLowerCase().includes(q) ||
              s.publisher.toLowerCase().includes(q),
          );
        }
        if (publisherFilter) {
          summaries = summaries.filter((s) => s.publisher === publisherFilter);
        }
        if (targetFilter) {
          summaries = summaries.filter((s) => s.target === targetFilter);
        }

        if (sort === 'popular') {
          summaries.sort((a, b) => b.totalDownloads - a.totalDownloads || a.name.localeCompare(b.name));
        } else if (sort === 'recent') {
          summaries.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.name.localeCompare(b.name));
        } else {
          summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.name.localeCompare(b.name));
        }

        const total = summaries.length;
        const start = (page - 1) * limit;
        const items = summaries.slice(start, start + limit);
        const res: SearchPackagesResponse = {
          items,
          total,
          page,
          limit,
          hasMore: start + items.length < total,
        };
        return jsonResponse(res);
      }

      // POST /v1/packages (alias to publish first version)
      if (method === 'POST' && pathname === '/v1/packages') {
        return this.handlePublish(req, undefined, clientIp);
      }

      // /v1/packages/:name[/...]
      const pkgMatch = pathname.match(/^\/v1\/packages\/([^/]+)(?:\/(.*))?$/);
      if (pkgMatch) {
        const pkgName = decodeURIComponent(pkgMatch[1]!);
        const sub = pkgMatch[2] ?? '';

        if (method === 'POST' && sub === 'versions') {
          return this.handlePublish(req, pkgName, clientIp);
        }

        const pkg = this.packages.get(pkgName);
        if (!pkg) {
          return errorResponse(404, 'PACKAGE_NOT_FOUND', `Package "${pkgName}" was not found.`);
        }

        if (method === 'GET' && sub === '') {
          return jsonResponse(this.toPackageDetail(pkg));
        }

        if (method === 'GET' && sub === 'versions') {
          const ordered = sortSemverDescending([...pkg.versions.keys()]).map(
            (v) => pkg.versions.get(v)!,
          );
          return jsonResponse({ versions: ordered });
        }

        if (method === 'POST' && sub === 'deprecate') {
          const session = await this.authenticate(req);
          if (!session) return errorResponse(401, 'UNAUTHORIZED', 'Authentication required.');
          if (pkg.ownerPublisher !== session.publisher) {
            this.recordAudit('package.deprecate', session.publisher, 'denied', pkgName);
            return errorResponse(403, 'FORBIDDEN', 'Only the package owner can deprecate this package.');
          }
          const bodyRes = await this.readJsonBody<{ message?: string }>(req, 8 * 1024);
          if (!bodyRes.ok) return bodyRes.response;
          pkg.deprecated = true;
          pkg.deprecationMessage = bodyRes.data.message?.trim() || 'This package has been deprecated.';
          pkg.updatedAt = new Date(this.now()).toISOString();
          this.recordAudit('package.deprecate', session.publisher, 'success', pkgName, pkg.deprecationMessage);
          return jsonResponse(this.toPackageSummary(pkg));
        }

        if (method === 'POST' && sub === 'yank') {
          const session = await this.authenticate(req);
          if (!session) return errorResponse(401, 'UNAUTHORIZED', 'Authentication required.');
          if (pkg.ownerPublisher !== session.publisher) {
            this.recordAudit('version.yank', session.publisher, 'denied', pkgName);
            return errorResponse(403, 'FORBIDDEN', 'Only the package owner can yank a version.');
          }
          const bodyRes = await this.readJsonBody<{ version?: string; reason?: string }>(req, 8 * 1024);
          if (!bodyRes.ok) return bodyRes.response;
          const ver = pkg.versions.get(bodyRes.data.version ?? '');
          if (!ver) return errorResponse(404, 'VERSION_NOT_FOUND', `Version "${bodyRes.data.version}" not found.`);
          ver.yanked = true;
          ver.yankedReason = bodyRes.data.reason?.trim() || 'Yanked by publisher';
          ver.yankedAt = new Date(this.now()).toISOString();
          pkg.updatedAt = new Date(this.now()).toISOString();
          this.recordAudit('version.yank', session.publisher, 'success', `${pkgName}@${ver.version}`, ver.yankedReason);
          return jsonResponse(ver);
        }

        // GET /v1/packages/:name/:version/download
        const dlMatch = sub.match(/^([^/]+)\/download$/);
        if (method === 'GET' && dlMatch) {
          const version = decodeURIComponent(dlMatch[1]!);
          const ver = pkg.versions.get(version);
          if (!ver) return errorResponse(404, 'VERSION_NOT_FOUND', `Version "${version}" not found.`);
          const blob = await this.blobs.get(`${pkg.name}@${ver.version}`);
          if (!blob) return errorResponse(404, 'ARCHIVE_MISSING', 'Archive blob missing from storage.');
          ver.downloads += 1;
          const copy = new Uint8Array(blob.byteLength);
          copy.set(blob);
          return new Response(copy.buffer, {
            status: 200,
            headers: {
              'Content-Type': 'application/vnd.loom.archive+json',
              'X-Loom-Integrity': ver.integrity,
              'X-Loom-Publisher': ver.publisher,
              'Cache-Control': 'public, max-age=31536000, immutable',
            },
          });
        }

        // GET /v1/packages/:name/:version
        if (method === 'GET' && !sub.includes('/')) {
          const version = decodeURIComponent(sub);
          const ver = pkg.versions.get(version);
          if (!ver) return errorResponse(404, 'VERSION_NOT_FOUND', `Version "${version}" not found.`);
          return jsonResponse(ver);
        }
      }

      return errorResponse(404, 'NOT_FOUND', `Unknown registry endpoint: ${method} ${pathname}`);
    } catch {
      this.recordAudit('server.error', clientIp, 'error', pathname);
      return errorResponse(500, 'INTERNAL_ERROR', 'The registry could not complete the request.');
    }
  }

  private async handlePublish(
    req: Request,
    routePkgName: string | undefined,
    clientIp: string,
  ): Promise<Response> {
    const session = await this.authenticate(req);
    if (!session) {
      return errorResponse(401, 'UNAUTHORIZED', 'Authentication is required to publish packages.');
    }

    if (!this.checkRateLimit(`publish:${session.publisher}:${clientIp}`, this.rateLimits.maxPublishesPerWindow)) {
      this.recordAudit('version.publish', session.publisher, 'denied', routePkgName, 'Publish rate limit exceeded');
      return errorResponse(429, 'PUBLISH_RATE_LIMITED', 'Publish rate limit exceeded.');
    }

    const pub = this.publishers.get(session.publisher);
    if (!pub || pub.status !== 'active') {
      return errorResponse(403, 'PUBLISHER_INACTIVE', 'Publisher account is suspended or inactive.');
    }

    const bodyRes = await this.readJsonBody<PublishVersionRequest>(
      req,
      MAX_ARCHIVE_SERIALIZED_BYTES + 256 * 1024,
    );
    if (!bodyRes.ok) return bodyRes.response;
    const payload = bodyRes.data;

    const targetName = routePkgName ?? payload.name;
    if (!targetName || (routePkgName && payload.name && routePkgName !== payload.name)) {
      return errorResponse(400, 'NAME_MISMATCH', 'Package name in URL does not match payload.');
    }

    const idCheck = validatePackageName(targetName);
    if (!idCheck.ok || !idCheck.identity) {
      return errorResponse(400, 'INVALID_PACKAGE_NAME', idCheck.error ?? 'Invalid package name.');
    }
    const canonicalName = idCheck.identity.canonical;

    if (!isPublisherAuthorizedForScope(idCheck.identity, pub.handle)) {
      this.recordAudit('version.publish', pub.handle, 'denied', canonicalName, 'Scope ownership mismatch');
      return errorResponse(
        403,
        'SCOPE_FORBIDDEN',
        `Publisher "@${pub.handle}" is not authorized to publish under scope "@${idCheck.identity.scope}".`,
      );
    }

    if (!isValidSemver(payload.version)) {
      return errorResponse(400, 'INVALID_VERSION', `Invalid SemVer version "${payload.version}".`);
    }

    if (!VALID_TARGETS.has(payload.target)) {
      return errorResponse(400, 'INVALID_TARGET', `Invalid target "${payload.target}".`);
    }

    if (!payload.description?.trim() || !payload.license?.trim() || !payload.entry?.trim()) {
      return errorResponse(400, 'MISSING_METADATA', 'description, license, and entry are required.');
    }

    const existingPkg = this.packages.get(canonicalName);
    if (existingPkg) {
      if (existingPkg.ownerPublisher !== pub.handle) {
        this.recordAudit('version.publish', pub.handle, 'denied', canonicalName, 'Not package owner');
        return errorResponse(
          403,
          'OWNERSHIP_FORBIDDEN',
          `Package "${canonicalName}" is owned by "@${existingPkg.ownerPublisher}".`,
        );
      }
      if (existingPkg.versions.has(payload.version)) {
        this.recordAudit('version.publish', pub.handle, 'denied', `${canonicalName}@${payload.version}`, 'Version already exists');
        return errorResponse(
          409,
          'VERSION_IMMUTABLE',
          `Version ${canonicalName}@${payload.version} already exists and cannot be overwritten. Publish a new SemVer version instead.`,
        );
      }
    }

    // 1. Decode and validate deterministic archive + SHA-256 integrity
    let archiveBytes: Uint8Array;
    try {
      archiveBytes = decodeBase64(payload.archiveBase64);
    } catch {
      return errorResponse(400, 'INVALID_ARCHIVE', 'archiveBase64 must be valid base64.');
    }

    const unpacked = await unpackAndVerifyArchive(archiveBytes, payload.integrity);
    if (!unpacked.ok) {
      this.recordAudit('version.publish', pub.handle, 'denied', `${canonicalName}@${payload.version}`, unpacked.error);
      return errorResponse(400, 'INVALID_ARCHIVE', unpacked.error);
    }
    if (unpacked.archive.name !== canonicalName || unpacked.archive.version !== payload.version) {
      return errorResponse(
        400,
        'ARCHIVE_IDENTITY_MISMATCH',
        'Archive embedded name/version does not match publication metadata.',
      );
    }

    // 2. Cryptographically verify Ed25519 publisher signature against active non-revoked registered key
    const sigCheck = await verifyPackageSignature({
      packageName: canonicalName,
      version: payload.version,
      expectedPublisher: pub.handle,
      integrity: unpacked.integrity,
      dependencies: payload.dependencies ?? {},
      signature: payload.signature,
      publisherKeys: pub.keys,
      trustPolicy: 'strict',
    });

    if (!sigCheck.ok || !sigCheck.verified) {
      this.recordAudit(
        'version.publish',
        pub.handle,
        'denied',
        `${canonicalName}@${payload.version}`,
        sigCheck.error ?? 'Signature verification failed',
      );
      return errorResponse(400, 'INVALID_SIGNATURE', sigCheck.error ?? 'Ed25519 signature verification failed.');
    }

    // 3. Persist archive blob and immutable version record
    await this.blobs.put(`${canonicalName}@${payload.version}`, archiveBytes);
    const nowIso = new Date(this.now()).toISOString();

    const versionRecord: RegistryVersionRecord = {
      packageName: canonicalName,
      version: payload.version,
      publisher: pub.handle,
      description: payload.description.trim(),
      entry: payload.entry.trim(),
      target: payload.target,
      license: payload.license.trim(),
      loomVersionRange: payload.loomVersionRange?.trim(),
      repositoryUrl: payload.repositoryUrl?.trim(),
      documentationUrl: payload.documentationUrl?.trim(),
      readme: payload.readme ?? unpacked.textFiles['README.md'],
      dependencies: { ...(payload.dependencies ?? {}) },
      integrity: unpacked.integrity,
      archiveBytes: archiveBytes.byteLength,
      extractedBytes: unpacked.extractedBytes,
      fileCount: unpacked.archive.files.length,
      signature: payload.signature,
      publishedAt: payload.signature.publishedAt || nowIso,
      downloads: 0,
      yanked: false,
      yankedReason: null,
      yankedAt: null,
    };

    if (!existingPkg) {
      const created: StoredPackage = {
        name: canonicalName,
        scope: idCheck.identity.scope,
        ownerPublisher: pub.handle,
        deprecated: false,
        deprecationMessage: null,
        createdAt: nowIso,
        updatedAt: nowIso,
        versions: new Map([[payload.version, versionRecord]]),
      };
      this.packages.set(canonicalName, created);
    } else {
      existingPkg.versions.set(payload.version, versionRecord);
      existingPkg.updatedAt = nowIso;
    }

    this.recordAudit(
      'version.publish',
      pub.handle,
      'success',
      `${canonicalName}@${payload.version}`,
      `integrity=${unpacked.integrity} key=${payload.signature.keyFingerprint}`,
    );

    return jsonResponse(versionRecord, 201);
  }
}
