/**
 * Official Loom Package Registry `/v1` HTTP API Server (Phase 6 Production-Hardened).
 *
 * Designed around standard Web Fetch API (`Request` -> `Response`) and async
 * `RegistryMetadataStore` + `RegistryArchiveBlobStore`, so the EXACT same server runs on:
 * - Cloudflare Workers (`worker/loom-registry.js` -> Supabase PostgreSQL + Cloudflare R2)
 * - Standalone Node.js HTTP servers
 * - In-process tests & local sandboxes (`server.createFetch()`)
 *
 * Production Hardening (Phase 6):
 * - Transactional publish with per-`name@version` concurrency mutex and compensating R2 blob cleanup on DB failure.
 * - Strict active-publisher check on EVERY authenticated request (suspended accounts blocked immediately).
 * - Cryptographic Ed25519 SPKI validation on key registration.
 * - Strict Content-Type validation on JSON mutations (`415`), CORS allowlist, `X-Request-Id` correlation IDs.
 * - Structured redacted operational logging (`redactForLogs`) + live `/v1/metrics` counters.
 */

import {
  decodeBase64,
  MAX_ARCHIVE_SERIALIZED_BYTES,
  sha256Hex,
  unpackAndVerifyArchive,
} from './archive';
import { redactForLogs, type RegistryEnvironment } from './config-validator';
import {
  type RegisteredPublicKey,
  validateEd25519PublicKeySpki,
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
import {
  InMemoryArchiveBlobStore,
  InMemoryRegistryMetadataStore,
  PublisherExistsError,
  type RegistryArchiveBlobStore,
  type RegistryMetadataStore,
  type StoredPackageRecord,
  type StoredPublisherRecord,
  type StoredSessionRecord,
  VersionConflictError,
} from './store';

export interface RateLimitConfig {
  windowMs: number;
  maxRequests: number;
  maxAuthFailures: number;
  maxPublishesPerWindow: number;
  maxPublisherCreationsPerWindow: number;
}

export interface RegistryLogEvent {
  at: string;
  level: 'info' | 'warn' | 'error';
  requestId: string;
  event: string;
  method?: string;
  path?: string;
  status?: number;
  latencyMs?: number;
  actor?: string;
  detail?: unknown;
}

export interface RegistryMetricsSnapshot {
  environment: RegistryEnvironment;
  requestsTotal: number;
  errorsTotal: number;
  publishSuccessTotal: number;
  publishFailureTotal: number;
  downloadsTotal: number;
  authFailuresTotal: number;
  rateLimitEventsTotal: number;
  storageErrorsTotal: number;
  dbErrorsTotal: number;
  avgLatencyMs: number;
}

export interface LoomRegistryServerOptions {
  metadataStore?: RegistryMetadataStore;
  blobStore?: RegistryArchiveBlobStore;
  environment?: RegistryEnvironment;
  allowedOrigins?: string[];
  rateLimits?: Partial<RateLimitConfig>;
  onLog?: (event: RegistryLogEvent) => void;
  now?: () => number;
}

const VALID_TARGETS = new Set<PackageTargetCompatibility>(['toolbox', 'script', 'library']);

function generateRequestId(): string {
  const bytes = new Uint8Array(8);
  globalThis.crypto.getRandomValues(bytes);
  return `req_${Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')}`;
}

function randomTokenHex(): string {
  const bytes = new Uint8Array(24);
  globalThis.crypto.getRandomValues(bytes);
  return `ltok_${Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')}`;
}

export class LoomRegistryServer {
  private readonly store: RegistryMetadataStore;
  private readonly blobs: RegistryArchiveBlobStore;
  private readonly environment: RegistryEnvironment;
  private readonly allowedOrigins: string[];
  private readonly rateBuckets = new Map<string, number[]>();
  private readonly inFlightPublishes = new Set<string>();
  private readonly rateLimits: RateLimitConfig;
  private readonly onLog?: (event: RegistryLogEvent) => void;
  private readonly now: () => number;
  private readonly recentAuditMirror: RegistryAuditLogEntry[] = [];

  // Real observed operational metrics (never fabricated)
  private metrics = {
    requestsTotal: 0,
    errorsTotal: 0,
    publishSuccessTotal: 0,
    publishFailureTotal: 0,
    downloadsTotal: 0,
    authFailuresTotal: 0,
    rateLimitEventsTotal: 0,
    storageErrorsTotal: 0,
    dbErrorsTotal: 0,
    totalLatencyMs: 0,
  };

  constructor(options: LoomRegistryServerOptions = {}) {
    this.store = options.metadataStore ?? new InMemoryRegistryMetadataStore();
    this.blobs = options.blobStore ?? new InMemoryArchiveBlobStore();
    this.environment = options.environment ?? 'development';
    this.allowedOrigins = options.allowedOrigins ?? [];
    this.onLog = options.onLog;
    this.now = options.now ?? (() => Date.now());
    this.rateLimits = {
      windowMs: options.rateLimits?.windowMs ?? 60_000,
      maxRequests: options.rateLimits?.maxRequests ?? 200,
      maxAuthFailures: options.rateLimits?.maxAuthFailures ?? 10,
      maxPublishesPerWindow: options.rateLimits?.maxPublishesPerWindow ?? 30,
      maxPublisherCreationsPerWindow: options.rateLimits?.maxPublisherCreationsPerWindow ?? 10,
    };
  }

  getMetrics(): RegistryMetricsSnapshot {
    return {
      environment: this.environment,
      requestsTotal: this.metrics.requestsTotal,
      errorsTotal: this.metrics.errorsTotal,
      publishSuccessTotal: this.metrics.publishSuccessTotal,
      publishFailureTotal: this.metrics.publishFailureTotal,
      downloadsTotal: this.metrics.downloadsTotal,
      authFailuresTotal: this.metrics.authFailuresTotal,
      rateLimitEventsTotal: this.metrics.rateLimitEventsTotal,
      storageErrorsTotal: this.metrics.storageErrorsTotal,
      dbErrorsTotal: this.metrics.dbErrorsTotal,
      avgLatencyMs:
        this.metrics.requestsTotal > 0
          ? Number((this.metrics.totalLatencyMs / this.metrics.requestsTotal).toFixed(2))
          : 0,
    };
  }

  /**
   * Programmatically registers a publisher account with a hashed secret (bootstrap & tests).
   */
  async seedPublisher(input: {
    handle: string;
    displayName: string;
    secret: string;
    verified?: boolean;
    status?: 'active' | 'suspended';
    bio?: string;
    website?: string;
    publicKeys?: RegisteredPublicKey[];
  }): Promise<RegistryPublisherProfile> {
    const check = validatePublisherHandle(input.handle);
    if (!check.ok) throw new Error(check.error);
    const secretHash = await sha256Hex(`loom-pub-secret:${check.handle}:${input.secret}`);
    const createdAt = new Date(this.now()).toISOString();
    const record: StoredPublisherRecord = {
      handle: check.handle,
      displayName: input.displayName.trim() || check.handle,
      verified: Boolean(input.verified),
      status: input.status ?? 'active',
      bio: input.bio,
      website: input.website,
      secretHash,
      createdAt,
      keys: input.publicKeys ? [...input.publicKeys] : [],
    };
    const saved = await this.store.createPublisher(record);
    return this.toPublisherProfile(saved, 0);
  }

  async setPublisherStatus(handle: string, status: 'active' | 'suspended'): Promise<boolean> {
    return this.store.setPublisherStatus(handle, status);
  }

  async addAdvisory(advisory: SecurityAdvisory): Promise<void> {
    await this.store.addAdvisory({ ...advisory });
  }

  getAuditLogs(): RegistryAuditLogEntry[] {
    return [...this.recentAuditMirror];
  }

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

  private emitLog(event: RegistryLogEvent): void {
    if (!this.onLog) return;
    this.onLog(redactForLogs(event) as RegistryLogEvent);
  }

  private async recordAudit(
    action: string,
    actor: string,
    outcome: 'success' | 'denied' | 'error',
    target?: string,
    detail?: string,
  ): Promise<void> {
    const cleanDetail = detail ? String(redactForLogs(detail)) : undefined;
    try {
      const entry = await this.store.appendAuditLog({
        at: new Date(this.now()).toISOString(),
        action,
        actor,
        outcome,
        ...(target ? { target } : {}),
        ...(cleanDetail ? { detail: cleanDetail } : {}),
      });
      this.recentAuditMirror.push(entry);
      if (this.recentAuditMirror.length > 500) {
        this.recentAuditMirror.splice(0, this.recentAuditMirror.length - 500);
      }
    } catch {
      this.metrics.dbErrorsTotal += 1;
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

  private corsHeadersFor(req: Request): Record<string, string> {
    const origin = req.headers.get('Origin');
    if (!origin) return {};
    if (this.allowedOrigins.length === 0) {
      // Allow same-origin / development calls cleanly without wildcarding credentials
      if (this.environment === 'development') {
        return {
          'Access-Control-Allow-Origin': origin,
          Vary: 'Origin',
        };
      }
      return {};
    }
    if (this.allowedOrigins.includes('*') || this.allowedOrigins.includes(origin)) {
      return {
        'Access-Control-Allow-Origin': origin,
        Vary: 'Origin',
      };
    }
    return {};
  }

  private makeJson(
    req: Request,
    requestId: string,
    body: unknown,
    status = 200,
    extraHeaders: Record<string, string> = {},
  ): Response {
    return new Response(JSON.stringify(body), {
      status,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'X-Loom-Registry-API': 'v1',
        'X-Request-Id': requestId,
        'X-Content-Type-Options': 'nosniff',
        ...this.corsHeadersFor(req),
        ...extraHeaders,
      },
    });
  }

  private makeError(req: Request, requestId: string, status: number, code: string, error: string): Response {
    if (status >= 500) this.metrics.errorsTotal += 1;
    return this.makeJson(req, requestId, { ok: false, code, error, requestId }, status);
  }

  private async authenticate(
    req: Request,
  ): Promise<{ session: StoredSessionRecord; publisher: StoredPublisherRecord } | { errorCode: 'UNAUTHORIZED' | 'PUBLISHER_INACTIVE' }> {
    const auth = req.headers.get('Authorization') ?? '';
    if (!auth.startsWith('Bearer ')) return { errorCode: 'UNAUTHORIZED' };
    const rawToken = auth.slice('Bearer '.length).trim();
    if (!rawToken) return { errorCode: 'UNAUTHORIZED' };
    const tokenHash = await sha256Hex(rawToken);
    const session = await this.store.getSession(tokenHash);
    if (!session || session.revokedAt) return { errorCode: 'UNAUTHORIZED' };
    if (Date.parse(session.expiresAt) <= this.now()) {
      await this.store.revokeSession(tokenHash, new Date(this.now()).toISOString()).catch(() => {});
      return { errorCode: 'UNAUTHORIZED' };
    }
    const publisher = await this.store.getPublisher(session.publisher);
    if (!publisher || publisher.status !== 'active') {
      return { errorCode: 'PUBLISHER_INACTIVE' };
    }
    return { session, publisher };
  }

  private toPublisherProfile(pub: StoredPublisherRecord, packageCount: number): RegistryPublisherProfile {
    return {
      handle: pub.handle,
      displayName: pub.displayName,
      verified: pub.verified,
      status: pub.status,
      bio: pub.bio,
      website: pub.website,
      createdAt: pub.createdAt,
      keys: pub.keys.map((k) => ({ ...k })),
      packageCount,
    };
  }

  private async toPackageSummary(
    pkg: StoredPackageRecord,
    pubMap?: Map<string, StoredPublisherRecord>,
    allAdvisories?: SecurityAdvisory[],
  ): Promise<RegistryPackageSummary> {
    const allVersions = [...pkg.versions.values()];
    const activeVersions = allVersions.filter((v) => !v.yanked);
    const ordered = sortSemverDescending(
      (activeVersions.length > 0 ? activeVersions : allVersions).map((v) => v.version),
    );
    const latest = pkg.versions.get(ordered[0]!) ?? allVersions[0]!;
    const pub = pubMap ? pubMap.get(pkg.ownerPublisher) : await this.store.getPublisher(pkg.ownerPublisher);
    const totalDownloads = allVersions.reduce((sum, v) => sum + v.downloads, 0);
    const advisories = allAdvisories
      ? allAdvisories.filter((a) => a.packageName === pkg.name)
      : await this.store.listAdvisories(pkg.name);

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
      advisoryCount: advisories.length,
    };
  }

  private async toPackageDetail(pkg: StoredPackageRecord): Promise<RegistryPackageDetail> {
    const [pub, advisories] = await Promise.all([
      this.store.getPublisher(pkg.ownerPublisher),
      this.store.listAdvisories(pkg.name),
    ]);
    const pubMap = pub ? new Map([[pub.handle, pub]]) : new Map<string, StoredPublisherRecord>();
    const summary = await this.toPackageSummary(pkg, pubMap, advisories);
    const orderedVersions = sortSemverDescending([...pkg.versions.keys()]).map(
      (v) => pkg.versions.get(v)!,
    );
    return {
      ...summary,
      versions: orderedVersions,
      advisories,
      publisherKeys: pub ? pub.keys.map((k) => ({ ...k })) : [],
    };
  }

  private async readJsonBody<T>(
    req: Request,
    requestId: string,
    maxBytes = 256 * 1024,
  ): Promise<{ ok: true; data: T } | { ok: false; response: Response }> {
    const ct = (req.headers.get('Content-Type') ?? '').toLowerCase();
    if (ct && !ct.includes('application/json')) {
      return {
        ok: false,
        response: this.makeError(
          req,
          requestId,
          415,
          'UNSUPPORTED_MEDIA_TYPE',
          'Content-Type must be application/json.',
        ),
      };
    }
    const text = await req.text();
    const byteLen = new TextEncoder().encode(text).byteLength;
    if (byteLen > maxBytes) {
      return {
        ok: false,
        response: this.makeError(
          req,
          requestId,
          413,
          'PAYLOAD_TOO_LARGE',
          `Request body exceeds maximum allowed size (${maxBytes} bytes).`,
        ),
      };
    }
    try {
      const parsed = text ? JSON.parse(text) : {};
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return {
          ok: false,
          response: this.makeError(req, requestId, 400, 'INVALID_JSON', 'Request body must be a JSON object.'),
        };
      }
      return { ok: true, data: parsed as T };
    } catch {
      return {
        ok: false,
        response: this.makeError(req, requestId, 400, 'INVALID_JSON', 'Request body must be valid JSON.'),
      };
    }
  }

  async handleRequest(req: Request): Promise<Response> {
    const startedAt = this.now();
    const requestId = req.headers.get('X-Request-Id')?.trim() || generateRequestId();
    const url = new URL(req.url);
    const pathname = url.pathname.replace(/\/+$/, '') || '/';
    const method = req.method.toUpperCase();
    const clientIp = req.headers.get('CF-Connecting-IP') || req.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() || 'local';

    this.metrics.requestsTotal += 1;

    // Handle CORS preflight cleanly
    if (method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          ...this.corsHeadersFor(req),
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Request-Id',
          'Access-Control-Max-Age': '86400',
          'X-Request-Id': requestId,
        },
      });
    }

    const finalize = (res: Response, actor?: string): Response => {
      const latencyMs = Math.max(0, this.now() - startedAt);
      this.metrics.totalLatencyMs += latencyMs;
      this.emitLog({
        at: new Date(this.now()).toISOString(),
        level: res.status >= 500 ? 'error' : res.status >= 400 ? 'warn' : 'info',
        requestId,
        event: 'http.request',
        method,
        path: pathname,
        status: res.status,
        latencyMs,
        ...(actor ? { actor } : {}),
      });
      return res;
    };

    if (!this.checkRateLimit(`req:${clientIp}`, this.rateLimits.maxRequests)) {
      this.metrics.rateLimitEventsTotal += 1;
      await this.recordAudit('rate_limit', clientIp, 'denied', pathname);
      return finalize(
        this.makeError(req, requestId, 429, 'RATE_LIMITED', 'Too many registry requests. Please slow down.'),
      );
    }

    try {
      // GET /v1/health
      if (method === 'GET' && pathname === '/v1/health') {
        const [pkgs, pubs] = await Promise.all([
          this.store.listPackages(),
          this.store.listPublishers(),
        ]);
        return finalize(
          this.makeJson(req, requestId, {
            ok: true,
            service: 'loom-registry',
            version: 'v1',
            environment: this.environment,
            packages: pkgs.length,
            publishers: pubs.length,
          }),
        );
      }

      // GET /v1/metrics (operational observability)
      if (method === 'GET' && pathname === '/v1/metrics') {
        return finalize(this.makeJson(req, requestId, this.getMetrics()));
      }

      // POST /v1/auth/login
      if (method === 'POST' && pathname === '/v1/auth/login') {
        const bodyRes = await this.readJsonBody<{ handle?: string; secret?: string }>(req, requestId, 16 * 1024);
        if (!bodyRes.ok) return finalize(bodyRes.response);
        const handle = (bodyRes.data.handle ?? '').trim().toLowerCase();
        const secret = bodyRes.data.secret ?? '';

        if (!this.checkRateLimit(`auth-fail:${clientIp}:${handle}`, this.rateLimits.maxAuthFailures)) {
          this.metrics.rateLimitEventsTotal += 1;
          this.metrics.authFailuresTotal += 1;
          await this.recordAudit('auth.login', handle || clientIp, 'denied', undefined, 'Throttled repeated auth attempts');
          return finalize(
            this.makeError(req, requestId, 429, 'AUTH_THROTTLED', 'Too many authentication attempts. Try again later.'),
          );
        }

        const pub = await this.store.getPublisher(handle);
        if (pub && pub.status === 'suspended') {
          this.metrics.authFailuresTotal += 1;
          await this.recordAudit('auth.login', handle, 'denied', undefined, 'Account suspended');
          return finalize(
            this.makeError(req, requestId, 403, 'PUBLISHER_INACTIVE', 'Publisher account is suspended.'),
          );
        }

        const candidateHash = await sha256Hex(`loom-pub-secret:${handle}:${secret}`);
        if (!pub || pub.secretHash !== candidateHash) {
          this.metrics.authFailuresTotal += 1;
          await this.recordAudit('auth.login', handle || 'unknown', 'denied', undefined, 'Invalid credentials');
          return finalize(
            this.makeError(req, requestId, 401, 'INVALID_CREDENTIALS', 'Invalid publisher handle or secret.'),
          );
        }

        const rawToken = randomTokenHex();
        const tokenHash = await sha256Hex(rawToken);
        const expiresAt = new Date(this.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
        const session: StoredSessionRecord = {
          tokenHash,
          publisher: pub.handle,
          expiresAt,
          scopes: ['publish', 'manage:keys', 'manage:packages'],
          revokedAt: null,
        };
        await this.store.createSession(session);
        await this.recordAudit('auth.login', pub.handle, 'success');
        const payload: RegistryAuthSession = {
          token: rawToken,
          publisher: pub.handle,
          expiresAt,
          scopes: session.scopes,
        };
        return finalize(
          this.makeJson(req, requestId, payload, 200, { 'Cache-Control': 'no-store' }),
          pub.handle,
        );
      }

      // POST /v1/auth/logout
      if (method === 'POST' && pathname === '/v1/auth/logout') {
        const auth = req.headers.get('Authorization') ?? '';
        if (auth.startsWith('Bearer ')) {
          const rawToken = auth.slice('Bearer '.length).trim();
          if (rawToken) {
            const tokenHash = await sha256Hex(rawToken);
            const existing = await this.store.getSession(tokenHash);
            await this.store.revokeSession(tokenHash, new Date(this.now()).toISOString());
            if (existing) {
              await this.recordAudit('auth.logout', existing.publisher, 'success');
            }
          }
        }
        return finalize(this.makeJson(req, requestId, { ok: true }, 200, { 'Cache-Control': 'no-store' }));
      }

      // GET /v1/auth/whoami
      if (method === 'GET' && pathname === '/v1/auth/whoami') {
        const authRes = await this.authenticate(req);
        if ('errorCode' in authRes) {
          const status = authRes.errorCode === 'PUBLISHER_INACTIVE' ? 403 : 401;
          return finalize(
            this.makeError(
              req,
              requestId,
              status,
              authRes.errorCode,
              status === 403 ? 'Publisher account is suspended.' : 'Authentication required.',
            ),
          );
        }
        return finalize(
          this.makeJson(
            req,
            requestId,
            {
              publisher: authRes.publisher.handle,
              verified: authRes.publisher.verified,
              expiresAt: authRes.session.expiresAt,
            },
            200,
            { 'Cache-Control': 'no-store' },
          ),
          authRes.publisher.handle,
        );
      }

      // GET /v1/audit-logs (authenticated publisher's own events only)
      if (method === 'GET' && pathname === '/v1/audit-logs') {
        const authRes = await this.authenticate(req);
        if ('errorCode' in authRes) {
          return finalize(this.makeError(req, requestId, 401, authRes.errorCode, 'Authentication required.'));
        }
        const own = await this.store.listAuditLogs(authRes.publisher.handle);
        return finalize(
          this.makeJson(req, requestId, { logs: own }, 200, { 'Cache-Control': 'no-store' }),
          authRes.publisher.handle,
        );
      }

      // GET /v1/advisories
      if (method === 'GET' && pathname === '/v1/advisories') {
        const pkgFilter = url.searchParams.get('package') ?? undefined;
        const items = await this.store.listAdvisories(pkgFilter);
        return finalize(this.makeJson(req, requestId, { advisories: items }));
      }

      // GET /v1/publishers
      if (method === 'GET' && pathname === '/v1/publishers') {
        const [pubs, pkgs] = await Promise.all([
          this.store.listPublishers(),
          this.store.listPackages(),
        ]);
        const counts = new Map<string, number>();
        for (const pkg of pkgs) {
          counts.set(pkg.ownerPublisher, (counts.get(pkg.ownerPublisher) ?? 0) + 1);
        }
        const profiles = pubs
          .map((p) => this.toPublisherProfile(p, counts.get(p.handle) ?? 0))
          .sort((a, b) => a.handle.localeCompare(b.handle));
        return finalize(this.makeJson(req, requestId, { publishers: profiles }));
      }

      // POST /v1/publishers
      if (method === 'POST' && pathname === '/v1/publishers') {
        if (!this.checkRateLimit(`pub-create:${clientIp}`, this.rateLimits.maxPublisherCreationsPerWindow)) {
          this.metrics.rateLimitEventsTotal += 1;
          return finalize(this.makeError(req, requestId, 429, 'RATE_LIMITED', 'Too many publisher registration attempts.'));
        }
        const bodyRes = await this.readJsonBody<{
          handle?: string;
          displayName?: string;
          secret?: string;
          bio?: string;
          website?: string;
        }>(req, requestId, 32 * 1024);
        if (!bodyRes.ok) return finalize(bodyRes.response);
        const check = validatePublisherHandle(bodyRes.data.handle ?? '');
        if (!check.ok) return finalize(this.makeError(req, requestId, 400, 'INVALID_HANDLE', check.error));

        const providedSecret = bodyRes.data.secret?.trim();
        if (providedSecret !== undefined && providedSecret.length < 12) {
          return finalize(
            this.makeError(req, requestId, 400, 'WEAK_SECRET', 'Publisher secret must be at least 12 characters.'),
          );
        }

        const secret = providedSecret || randomTokenHex();
        try {
          const profile = await this.seedPublisher({
            handle: check.handle,
            displayName: bodyRes.data.displayName?.trim() || check.handle,
            secret,
            bio: bodyRes.data.bio,
            website: bodyRes.data.website,
          });
          await this.recordAudit('publisher.create', check.handle, 'success', check.handle);
          return finalize(this.makeJson(req, requestId, profile, 201), check.handle);
        } catch (err) {
          if (err instanceof PublisherExistsError) {
            return finalize(this.makeError(req, requestId, 409, 'PUBLISHER_EXISTS', err.message));
          }
          throw err;
        }
      }

      // /v1/publishers/:name[/...]
      const pubMatch = pathname.match(/^\/v1\/publishers\/([^/]+)(?:\/(.*))?$/);
      if (pubMatch) {
        const handle = decodeURIComponent(pubMatch[1]!);
        const sub = pubMatch[2] ?? '';

        if (method === 'GET' && sub === '') {
          const pub = await this.store.getPublisher(handle);
          if (!pub) return finalize(this.makeError(req, requestId, 404, 'PUBLISHER_NOT_FOUND', `Publisher "${handle}" not found.`));
          const pkgs = await this.store.listPackages();
          const count = pkgs.filter((p) => p.ownerPublisher === handle).length;
          const cacheHdr = req.headers.get('Authorization')
            ? { 'Cache-Control': 'no-store' }
            : { 'Cache-Control': 'public, max-age=15, stale-while-revalidate=60' };
          return finalize(this.makeJson(req, requestId, this.toPublisherProfile(pub, count), 200, cacheHdr));
        }

        if (method === 'GET' && sub === 'packages') {
          const pub = await this.store.getPublisher(handle);
          if (!pub) return finalize(this.makeError(req, requestId, 404, 'PUBLISHER_NOT_FOUND', `Publisher "${handle}" not found.`));
          const [pkgs, advs] = await Promise.all([
            this.store.listPackages(),
            this.store.listAdvisories(),
          ]);
          const pubMap = new Map([[pub.handle, pub]]);
          const summaries = await Promise.all(
            pkgs
              .filter((p) => p.ownerPublisher === handle)
              .map((p) => this.toPackageSummary(p, pubMap, advs)),
          );
          summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
          const cacheHdr = req.headers.get('Authorization')
            ? { 'Cache-Control': 'no-store' }
            : { 'Cache-Control': 'public, max-age=15, stale-while-revalidate=60' };
          return finalize(this.makeJson(req, requestId, { packages: summaries }, 200, cacheHdr));
        }

        if (method === 'POST' && sub === 'keys') {
          const authRes = await this.authenticate(req);
          if ('errorCode' in authRes) {
            const st = authRes.errorCode === 'PUBLISHER_INACTIVE' ? 403 : 401;
            return finalize(this.makeError(req, requestId, st, authRes.errorCode, 'Authentication required.'));
          }
          if (authRes.publisher.handle !== handle) {
            await this.recordAudit('key.register', authRes.publisher.handle, 'denied', handle);
            return finalize(
              this.makeError(req, requestId, 403, 'FORBIDDEN', 'You can only manage keys for your own publisher account.'),
              authRes.publisher.handle,
            );
          }
          const bodyRes = await this.readJsonBody<{ publicKeySpkiBase64?: string; label?: string }>(req, requestId, 16 * 1024);
          if (!bodyRes.ok) return finalize(bodyRes.response);
          const spki = bodyRes.data.publicKeySpkiBase64?.trim();
          if (!spki) return finalize(this.makeError(req, requestId, 400, 'INVALID_KEY', 'publicKeySpkiBase64 is required.'));

          // Cryptographic validation: must be a real importable Ed25519 SPKI public key!
          const keyValidation = await validateEd25519PublicKeySpki(spki);
          if (!keyValidation.ok) {
            return finalize(this.makeError(req, requestId, 400, 'INVALID_KEY', keyValidation.error));
          }

          const registered = await this.store.registerSigningKey(handle, {
            fingerprint: keyValidation.fingerprint,
            publicKeySpkiBase64: spki,
            label: bodyRes.data.label?.trim() || 'signing-key',
            createdAt: new Date(this.now()).toISOString(),
            revokedAt: null,
            revocationReason: null,
          });
          await this.recordAudit('key.register', authRes.publisher.handle, 'success', registered.fingerprint);
          return finalize(this.makeJson(req, requestId, registered, 201), authRes.publisher.handle);
        }

        const revokeMatch = sub.match(/^keys\/([^/]+)\/revoke$/);
        if (method === 'POST' && revokeMatch) {
          const authRes = await this.authenticate(req);
          if ('errorCode' in authRes) {
            const st = authRes.errorCode === 'PUBLISHER_INACTIVE' ? 403 : 401;
            return finalize(this.makeError(req, requestId, st, authRes.errorCode, 'Authentication required.'));
          }
          if (authRes.publisher.handle !== handle) {
            await this.recordAudit('key.revoke', authRes.publisher.handle, 'denied', handle);
            return finalize(
              this.makeError(req, requestId, 403, 'FORBIDDEN', 'You can only revoke keys for your own publisher account.'),
              authRes.publisher.handle,
            );
          }
          const fp = decodeURIComponent(revokeMatch[1]!);
          const bodyRes = await this.readJsonBody<{ reason?: string }>(req, requestId, 8 * 1024);
          if (!bodyRes.ok) return finalize(bodyRes.response);
          const reason = bodyRes.data.reason?.trim() || 'Revoked by publisher';
          const revoked = await this.store.revokeSigningKey(
            handle,
            fp,
            new Date(this.now()).toISOString(),
            reason,
          );
          if (!revoked) {
            return finalize(this.makeError(req, requestId, 404, 'KEY_NOT_FOUND', `Signing key "${fp}" not found.`));
          }
          await this.recordAudit('key.revoke', authRes.publisher.handle, 'success', fp, reason);
          return finalize(this.makeJson(req, requestId, revoked, 200), authRes.publisher.handle);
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

        const [allPkgs, allPubs, allAdvs] = await Promise.all([
          this.store.listPackages(),
          this.store.listPublishers(),
          this.store.listAdvisories(),
        ]);
        const pubMap = new Map(allPubs.map((p) => [p.handle, p]));
        let summaries = await Promise.all(allPkgs.map((p) => this.toPackageSummary(p, pubMap, allAdvs)));

        if (q) {
          summaries = summaries.filter(
            (s) =>
              s.name.toLowerCase().includes(q) ||
              s.description.toLowerCase().includes(q) ||
              s.publisher.toLowerCase().includes(q),
          );
        }
        if (publisherFilter) summaries = summaries.filter((s) => s.publisher === publisherFilter);
        if (targetFilter) summaries = summaries.filter((s) => s.target === targetFilter);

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
        const cacheHdr = req.headers.get('Authorization')
          ? { 'Cache-Control': 'no-store' }
          : { 'Cache-Control': 'public, max-age=15, stale-while-revalidate=60' };
        return finalize(this.makeJson(req, requestId, res, 200, cacheHdr));
      }

      // POST /v1/packages
      if (method === 'POST' && pathname === '/v1/packages') {
        return finalize(await this.handlePublish(req, requestId, undefined, clientIp));
      }

      // /v1/packages/:name[/...]
      const pkgMatch = pathname.match(/^\/v1\/packages\/([^/]+)(?:\/(.*))?$/);
      if (pkgMatch) {
        const pkgName = decodeURIComponent(pkgMatch[1]!);
        const sub = pkgMatch[2] ?? '';

        if (method === 'POST' && sub === 'versions') {
          return finalize(await this.handlePublish(req, requestId, pkgName, clientIp));
        }

        const pkg = await this.store.getPackage(pkgName);
        if (!pkg) {
          return finalize(this.makeError(req, requestId, 404, 'PACKAGE_NOT_FOUND', `Package "${pkgName}" was not found.`));
        }

        if (method === 'GET' && sub === '') {
          return finalize(this.makeJson(req, requestId, await this.toPackageDetail(pkg)));
        }

        if (method === 'GET' && sub === 'versions') {
          const ordered = sortSemverDescending([...pkg.versions.keys()]).map(
            (v) => pkg.versions.get(v)!,
          );
          return finalize(this.makeJson(req, requestId, { versions: ordered }));
        }

        if (method === 'POST' && sub === 'deprecate') {
          const authRes = await this.authenticate(req);
          if ('errorCode' in authRes) {
            const st = authRes.errorCode === 'PUBLISHER_INACTIVE' ? 403 : 401;
            return finalize(this.makeError(req, requestId, st, authRes.errorCode, 'Authentication required.'));
          }
          if (pkg.ownerPublisher !== authRes.publisher.handle) {
            await this.recordAudit('package.deprecate', authRes.publisher.handle, 'denied', pkgName);
            return finalize(
              this.makeError(req, requestId, 403, 'FORBIDDEN', 'Only the package owner can deprecate this package.'),
              authRes.publisher.handle,
            );
          }
          const bodyRes = await this.readJsonBody<{ message?: string }>(req, requestId, 8 * 1024);
          if (!bodyRes.ok) return finalize(bodyRes.response);
          const msg = bodyRes.data.message?.trim() || 'This package has been deprecated.';
          const updated = await this.store.deprecatePackage(pkgName, msg, new Date(this.now()).toISOString());
          await this.recordAudit('package.deprecate', authRes.publisher.handle, 'success', pkgName, msg);
          return finalize(this.makeJson(req, requestId, await this.toPackageSummary(updated!)), authRes.publisher.handle);
        }

        if (method === 'POST' && sub === 'yank') {
          const authRes = await this.authenticate(req);
          if ('errorCode' in authRes) {
            const st = authRes.errorCode === 'PUBLISHER_INACTIVE' ? 403 : 401;
            return finalize(this.makeError(req, requestId, st, authRes.errorCode, 'Authentication required.'));
          }
          if (pkg.ownerPublisher !== authRes.publisher.handle) {
            await this.recordAudit('version.yank', authRes.publisher.handle, 'denied', pkgName);
            return finalize(
              this.makeError(req, requestId, 403, 'FORBIDDEN', 'Only the package owner can yank a version.'),
              authRes.publisher.handle,
            );
          }
          const bodyRes = await this.readJsonBody<{ version?: string; reason?: string }>(req, requestId, 8 * 1024);
          if (!bodyRes.ok) return finalize(bodyRes.response);
          const reason = bodyRes.data.reason?.trim() || 'Yanked by publisher';
          const yanked = await this.store.yankVersion(
            pkgName,
            bodyRes.data.version ?? '',
            reason,
            new Date(this.now()).toISOString(),
          );
          if (!yanked) {
            return finalize(
              this.makeError(req, requestId, 404, 'VERSION_NOT_FOUND', `Version "${bodyRes.data.version}" not found.`),
            );
          }
          await this.recordAudit('version.yank', authRes.publisher.handle, 'success', `${pkgName}@${yanked.version}`, reason);
          return finalize(this.makeJson(req, requestId, yanked), authRes.publisher.handle);
        }

        // GET /v1/packages/:name/:version/download
        const dlMatch = sub.match(/^([^/]+)\/download$/);
        if (method === 'GET' && dlMatch) {
          const version = decodeURIComponent(dlMatch[1]!);
          const ver = pkg.versions.get(version);
          if (!ver) {
            return finalize(this.makeError(req, requestId, 404, 'VERSION_NOT_FOUND', `Version "${version}" not found.`));
          }
          const etag = `"${ver.integrity}"`;
          const ifNoneMatch = req.headers.get('If-None-Match');
          if (ifNoneMatch && (ifNoneMatch.trim() === etag || ifNoneMatch.trim() === `W/${etag}`)) {
            return finalize(
              new Response(null, {
                status: 304,
                headers: {
                  ETag: etag,
                  'X-Loom-Integrity': ver.integrity,
                  'X-Loom-Publisher': ver.publisher,
                  'X-Request-Id': requestId,
                  'Cache-Control': 'public, max-age=31536000, immutable',
                  ...this.corsHeadersFor(req),
                },
              }),
            );
          }
          let blob: Uint8Array | null;
          try {
            blob = await this.blobs.get(`${pkg.name}@${ver.version}`);
          } catch {
            this.metrics.storageErrorsTotal += 1;
            return finalize(this.makeError(req, requestId, 503, 'STORAGE_UNAVAILABLE', 'Package archive storage is temporarily unavailable.'));
          }
          if (!blob) {
            return finalize(this.makeError(req, requestId, 404, 'ARCHIVE_MISSING', 'Archive blob missing from storage.'));
          }
          this.metrics.downloadsTotal += 1;
          await this.store.incrementDownload(pkg.name, ver.version).catch(() => {});
          const copy = new Uint8Array(blob.byteLength);
          copy.set(blob);
          return finalize(
            new Response(copy.buffer, {
              status: 200,
              headers: {
                'Content-Type': 'application/vnd.loom.archive+json',
                ETag: etag,
                'X-Loom-Integrity': ver.integrity,
                'X-Loom-Publisher': ver.publisher,
                'X-Request-Id': requestId,
                'X-Content-Type-Options': 'nosniff',
                'Cache-Control': 'public, max-age=31536000, immutable',
                ...this.corsHeadersFor(req),
              },
            }),
          );
        }

        // GET /v1/packages/:name/:version
        if (method === 'GET' && !sub.includes('/')) {
          const version = decodeURIComponent(sub);
          const ver = pkg.versions.get(version);
          if (!ver) {
            return finalize(this.makeError(req, requestId, 404, 'VERSION_NOT_FOUND', `Version "${version}" not found.`));
          }
          return finalize(this.makeJson(req, requestId, ver));
        }
      }

      return finalize(this.makeError(req, requestId, 404, 'NOT_FOUND', `Unknown registry endpoint: ${method} ${pathname}`));
    } catch (err) {
      this.metrics.dbErrorsTotal += 1;
      await this.recordAudit('server.error', clientIp, 'error', pathname);
      this.emitLog({
        at: new Date(this.now()).toISOString(),
        level: 'error',
        requestId,
        event: 'server.error',
        method,
        path: pathname,
        detail: err instanceof Error ? err.name : 'UnknownError',
      });
      return finalize(this.makeError(req, requestId, 500, 'INTERNAL_ERROR', 'The registry could not complete the request.'));
    }
  }

  private async handlePublish(
    req: Request,
    requestId: string,
    routePkgName: string | undefined,
    clientIp: string,
  ): Promise<Response> {
    const authRes = await this.authenticate(req);
    if ('errorCode' in authRes) {
      this.metrics.publishFailureTotal += 1;
      const st = authRes.errorCode === 'PUBLISHER_INACTIVE' ? 403 : 401;
      return this.makeError(
        req,
        requestId,
        st,
        authRes.errorCode,
        st === 403 ? 'Publisher account is suspended.' : 'Authentication is required to publish packages.',
      );
    }
    const pub = authRes.publisher;

    if (!this.checkRateLimit(`publish:${pub.handle}:${clientIp}`, this.rateLimits.maxPublishesPerWindow)) {
      this.metrics.rateLimitEventsTotal += 1;
      this.metrics.publishFailureTotal += 1;
      await this.recordAudit('version.publish', pub.handle, 'denied', routePkgName, 'Publish rate limit exceeded');
      return this.makeError(req, requestId, 429, 'PUBLISH_RATE_LIMITED', 'Publish rate limit exceeded.');
    }

    const bodyRes = await this.readJsonBody<PublishVersionRequest>(
      req,
      requestId,
      MAX_ARCHIVE_SERIALIZED_BYTES + 256 * 1024,
    );
    if (!bodyRes.ok) {
      this.metrics.publishFailureTotal += 1;
      return bodyRes.response;
    }
    const payload = bodyRes.data;

    const targetName = routePkgName ?? payload.name;
    if (!targetName || (routePkgName && payload.name && routePkgName !== payload.name)) {
      this.metrics.publishFailureTotal += 1;
      return this.makeError(req, requestId, 400, 'NAME_MISMATCH', 'Package name in URL does not match payload.');
    }

    const idCheck = validatePackageName(targetName);
    if (!idCheck.ok || !idCheck.identity) {
      this.metrics.publishFailureTotal += 1;
      return this.makeError(req, requestId, 400, 'INVALID_PACKAGE_NAME', idCheck.error ?? 'Invalid package name.');
    }
    const canonicalName = idCheck.identity.canonical;

    if (!isPublisherAuthorizedForScope(idCheck.identity, pub.handle)) {
      this.metrics.publishFailureTotal += 1;
      await this.recordAudit('version.publish', pub.handle, 'denied', canonicalName, 'Scope ownership mismatch');
      return this.makeError(
        req,
        requestId,
        403,
        'SCOPE_FORBIDDEN',
        `Publisher "@${pub.handle}" is not authorized to publish under scope "@${idCheck.identity.scope}".`,
      );
    }

    if (!isValidSemver(payload.version)) {
      this.metrics.publishFailureTotal += 1;
      return this.makeError(req, requestId, 400, 'INVALID_VERSION', `Invalid SemVer version "${payload.version}".`);
    }

    if (!VALID_TARGETS.has(payload.target)) {
      this.metrics.publishFailureTotal += 1;
      return this.makeError(req, requestId, 400, 'INVALID_TARGET', `Invalid target "${payload.target}".`);
    }

    if (!payload.description?.trim() || !payload.license?.trim() || !payload.entry?.trim()) {
      this.metrics.publishFailureTotal += 1;
      return this.makeError(req, requestId, 400, 'MISSING_METADATA', 'description, license, and entry are required.');
    }

    // Per-(name@version) concurrency lock prevents race conditions on parallel duplicate publishes
    const publishKey = `${canonicalName}@${payload.version}`;
    if (this.inFlightPublishes.has(publishKey)) {
      this.metrics.publishFailureTotal += 1;
      return this.makeError(
        req,
        requestId,
        409,
        'VERSION_IMMUTABLE',
        `A publication for ${publishKey} is already in progress.`,
      );
    }
    this.inFlightPublishes.add(publishKey);

    try {
      const existingPkg = await this.store.getPackage(canonicalName);
      if (existingPkg) {
        if (existingPkg.ownerPublisher !== pub.handle) {
          this.metrics.publishFailureTotal += 1;
          await this.recordAudit('version.publish', pub.handle, 'denied', canonicalName, 'Not package owner');
          return this.makeError(
            req,
            requestId,
            403,
            'OWNERSHIP_FORBIDDEN',
            `Package "${canonicalName}" is owned by "@${existingPkg.ownerPublisher}".`,
          );
        }
        if (existingPkg.versions.has(payload.version)) {
          this.metrics.publishFailureTotal += 1;
          await this.recordAudit('version.publish', pub.handle, 'denied', publishKey, 'Version already exists');
          return this.makeError(
            req,
            requestId,
            409,
            'VERSION_IMMUTABLE',
            `Version ${publishKey} already exists and cannot be overwritten. Publish a new SemVer version instead.`,
          );
        }
      }

      // 1. Validate archive structure & SHA-256 integrity
      let archiveBytes: Uint8Array;
      try {
        archiveBytes = decodeBase64(payload.archiveBase64);
      } catch {
        this.metrics.publishFailureTotal += 1;
        return this.makeError(req, requestId, 400, 'INVALID_ARCHIVE', 'archiveBase64 must be valid base64.');
      }

      const unpacked = await unpackAndVerifyArchive(archiveBytes, payload.integrity);
      if (!unpacked.ok) {
        this.metrics.publishFailureTotal += 1;
        await this.recordAudit('version.publish', pub.handle, 'denied', publishKey, unpacked.error);
        return this.makeError(req, requestId, 400, 'INVALID_ARCHIVE', unpacked.error);
      }
      if (unpacked.archive.name !== canonicalName || unpacked.archive.version !== payload.version) {
        this.metrics.publishFailureTotal += 1;
        return this.makeError(
          req,
          requestId,
          400,
          'ARCHIVE_IDENTITY_MISMATCH',
          'Archive embedded name/version does not match publication metadata.',
        );
      }

      // 2. Cryptographically verify Ed25519 signature against authenticated publisher's active keys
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
        this.metrics.publishFailureTotal += 1;
        await this.recordAudit(
          'version.publish',
          pub.handle,
          'denied',
          publishKey,
          sigCheck.error ?? 'Signature verification failed',
        );
        return this.makeError(
          req,
          requestId,
          400,
          'INVALID_SIGNATURE',
          sigCheck.error ?? 'Ed25519 signature verification failed.',
        );
      }

      // 3. Upload archive blob first; roll back cleanly if database commit fails!
      const blobKey = publishKey;
      try {
        await this.blobs.put(blobKey, archiveBytes, {
          integrity: unpacked.integrity,
          contentType: 'application/vnd.loom.archive+json',
        });
      } catch {
        this.metrics.storageErrorsTotal += 1;
        this.metrics.publishFailureTotal += 1;
        await this.recordAudit('version.publish', pub.handle, 'error', publishKey, 'Archive storage write failed');
        return this.makeError(req, requestId, 503, 'STORAGE_ERROR', 'Failed to store package archive.');
      }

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

      try {
        const committed = await this.store.publishPackageVersion({
          name: canonicalName,
          scope: idCheck.identity.scope,
          ownerPublisher: pub.handle,
          versionRecord,
          r2ObjectKey: `loom-packages/${blobKey}.loompkg`,
          nowIso,
        });
        this.metrics.publishSuccessTotal += 1;
        await this.recordAudit(
          'version.publish',
          pub.handle,
          'success',
          publishKey,
          `integrity=${unpacked.integrity} key=${payload.signature.keyFingerprint}`,
        );
        return this.makeJson(req, requestId, committed, 201);
      } catch (err) {
        // Compensating transaction: delete orphaned blob so storage never drifts from DB!
        try {
          await this.blobs.delete(blobKey);
          await this.recordAudit('storage.rollback', pub.handle, 'success', publishKey, 'Cleaned up orphaned archive blob after metadata failure');
        } catch {
          this.metrics.storageErrorsTotal += 1;
          await this.recordAudit('storage.rollback', pub.handle, 'error', publishKey, 'Failed to clean up orphaned archive blob');
        }
        this.metrics.publishFailureTotal += 1;
        if (err instanceof VersionConflictError) {
          return this.makeError(req, requestId, 409, 'VERSION_IMMUTABLE', err.message);
        }
        this.metrics.dbErrorsTotal += 1;
        return this.makeError(req, requestId, 503, 'DATABASE_ERROR', 'Failed to commit package publication metadata.');
      }
    } finally {
      this.inFlightPublishes.delete(publishKey);
    }
  }
}

export { InMemoryArchiveBlobStore, type RegistryArchiveBlobStore } from './store';
