import type { PackageSignatureRecord, RegisteredPublicKey } from './crypto';
import { encodePackageNameForUrl } from './identity';

export type PackageTargetCompatibility = 'toolbox' | 'script' | 'library';

export interface SecurityAdvisory {
  id: string;
  packageName: string;
  affectedRange: string;
  severity: 'low' | 'moderate' | 'high' | 'critical';
  title: string;
  description: string;
  patchedVersion?: string;
  publishedAt: string;
  url?: string;
}

export interface RegistryVersionRecord {
  packageName: string;
  version: string;
  publisher: string;
  description: string;
  entry: string;
  target: PackageTargetCompatibility;
  license: string;
  loomVersionRange?: string;
  repositoryUrl?: string;
  documentationUrl?: string;
  readme?: string;
  dependencies: Record<string, string>;
  integrity: string; // "sha256-<hex>"
  archiveBytes: number;
  extractedBytes: number;
  fileCount: number;
  signature: PackageSignatureRecord;
  publishedAt: string;
  downloads: number;
  yanked: boolean;
  yankedReason?: string | null;
  yankedAt?: string | null;
}

export interface RegistryPackageSummary {
  name: string;
  scope: string | null;
  publisher: string;
  publisherVerified: boolean;
  latestVersion: string;
  description: string;
  license: string;
  target: PackageTargetCompatibility;
  repositoryUrl?: string;
  documentationUrl?: string;
  totalDownloads: number;
  deprecated: boolean;
  deprecationMessage?: string | null;
  createdAt: string;
  updatedAt: string;
  versionCount: number;
  advisoryCount: number;
}

export interface RegistryPackageDetail extends RegistryPackageSummary {
  versions: RegistryVersionRecord[];
  advisories: SecurityAdvisory[];
  publisherKeys: RegisteredPublicKey[];
}

export interface RegistryPublisherProfile {
  handle: string;
  displayName: string;
  verified: boolean;
  status: 'active' | 'suspended';
  bio?: string;
  website?: string;
  createdAt: string;
  keys: RegisteredPublicKey[];
  packageCount: number;
}

export interface SearchPackagesOptions {
  query?: string;
  publisher?: string;
  target?: PackageTargetCompatibility;
  sort?: 'recent' | 'popular' | 'updated';
  page?: number;
  limit?: number;
}

export interface SearchPackagesResponse {
  items: RegistryPackageSummary[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
}

export interface PublishVersionRequest {
  name: string;
  version: string;
  description: string;
  entry: string;
  target: PackageTargetCompatibility;
  license: string;
  loomVersionRange?: string;
  repositoryUrl?: string;
  documentationUrl?: string;
  readme?: string;
  dependencies: Record<string, string>;
  integrity: string;
  archiveBase64: string;
  signature: PackageSignatureRecord;
}

export interface RegistryAuthSession {
  token: string;
  publisher: string;
  expiresAt: string;
  scopes: string[];
}

export interface RegistryAuditLogEntry {
  id: string;
  at: string;
  action: string;
  actor: string;
  target?: string;
  outcome: 'success' | 'denied' | 'error';
  detail?: string;
}

export interface RegistryProvider {
  readonly id: string;
  readonly baseUrl: string;
  searchPackages(opts?: SearchPackagesOptions): Promise<SearchPackagesResponse>;
  getPackage(name: string): Promise<RegistryPackageDetail | null>;
  listVersions(name: string): Promise<RegistryVersionRecord[]>;
  getVersion(name: string, version: string): Promise<RegistryVersionRecord | null>;
  downloadArchive(name: string, version: string): Promise<{ bytes: Uint8Array; integrity: string }>;
  publishVersion(req: PublishVersionRequest, token: string): Promise<RegistryVersionRecord>;
  deprecatePackage(name: string, message: string, token: string): Promise<RegistryPackageSummary>;
  yankVersion(name: string, version: string, reason: string, token: string): Promise<RegistryVersionRecord>;
  getPublisher(handle: string): Promise<RegistryPublisherProfile | null>;
  listPublishers(): Promise<RegistryPublisherProfile[]>;
  listPublisherPackages(handle: string): Promise<RegistryPackageSummary[]>;
  createPublisher(
    input: { handle: string; displayName: string; secret?: string; bio?: string; website?: string },
    token: string,
  ): Promise<RegistryPublisherProfile>;
  registerPublicKey(
    handle: string,
    key: { publicKeySpkiBase64: string; label?: string },
    token: string,
  ): Promise<RegisteredPublicKey>;
  revokePublicKey(
    handle: string,
    fingerprint: string,
    reason: string,
    token: string,
  ): Promise<RegisteredPublicKey>;
  listAdvisories(packageName?: string): Promise<SecurityAdvisory[]>;
  login(credentials: { handle: string; secret: string }): Promise<RegistryAuthSession>;
  logout(token: string): Promise<void>;
  whoami(token: string): Promise<{ publisher: string; verified: boolean; expiresAt: string } | null>;
}

export class RegistryHttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'RegistryHttpError';
  }
}

export interface HttpRegistryProviderOptions {
  baseUrl: string;
  id?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

/**
 * Remote HTTPS Registry Provider communicating with any Loom Registry `/v1/*` API.
 * - Never includes bearer tokens in error messages or logs.
 * - Supports custom `fetchImpl` for deterministic testing and Cloudflare Worker service bindings.
 */
export class HttpRegistryProvider implements RegistryProvider {
  readonly id: string;
  readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: HttpRegistryProviderOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.id = options.id ?? this.baseUrl;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.timeoutMs = options.timeoutMs ?? 15_000;
  }

  private async requestJson<T>(
    method: string,
    route: string,
    opts: { body?: unknown; token?: string; allow404?: boolean } = {},
  ): Promise<T> {
    const useAbortSignal = !(typeof window !== 'undefined' && typeof process !== 'undefined' && process.versions?.node);
    const controller = useAbortSignal ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), this.timeoutMs) : null;
    try {
      const headers: Record<string, string> = {
        Accept: 'application/json',
      };
      if (opts.body !== undefined) {
        headers['Content-Type'] = 'application/json';
      }
      if (opts.token) {
        headers.Authorization = `Bearer ${opts.token}`;
      }
      const res = await this.fetchImpl(`${this.baseUrl}${route}`, {
        method,
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        ...(controller ? { signal: controller.signal } : {}),
      });

      if (res.status === 404 && opts.allow404) {
        return null as T;
      }

      const text = await res.text();
      let json: unknown = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        // non-JSON response
      }

      if (!res.ok) {
        const errObj = (json && typeof json === 'object' ? json : {}) as {
          code?: string;
          error?: string;
        };
        throw new RegistryHttpError(
          res.status,
          errObj.code ?? `HTTP_${res.status}`,
          errObj.error ?? `Registry request failed (${res.status}).`,
        );
      }
      return json as T;
    } catch (err) {
      if (err instanceof RegistryHttpError) throw err;
      throw new RegistryHttpError(
        0,
        'NETWORK_ERROR',
        `Unable to reach Loom registry at ${this.baseUrl}: ${err instanceof Error ? err.message : 'Network error'}`,
      );
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async searchPackages(opts: SearchPackagesOptions = {}): Promise<SearchPackagesResponse> {
    const params = new URLSearchParams();
    if (opts.query) params.set('q', opts.query);
    if (opts.publisher) params.set('publisher', opts.publisher);
    if (opts.target) params.set('target', opts.target);
    if (opts.sort) params.set('sort', opts.sort);
    if (opts.page) params.set('page', String(opts.page));
    if (opts.limit) params.set('limit', String(opts.limit));
    const qs = params.toString();
    return this.requestJson<SearchPackagesResponse>('GET', `/v1/packages${qs ? `?${qs}` : ''}`);
  }

  async getPackage(name: string): Promise<RegistryPackageDetail | null> {
    return this.requestJson<RegistryPackageDetail | null>(
      'GET',
      `/v1/packages/${encodePackageNameForUrl(name)}`,
      { allow404: true },
    );
  }

  async listVersions(name: string): Promise<RegistryVersionRecord[]> {
    const res = await this.requestJson<{ versions: RegistryVersionRecord[] } | null>(
      'GET',
      `/v1/packages/${encodePackageNameForUrl(name)}/versions`,
      { allow404: true },
    );
    return res?.versions ?? [];
  }

  async getVersion(name: string, version: string): Promise<RegistryVersionRecord | null> {
    return this.requestJson<RegistryVersionRecord | null>(
      'GET',
      `/v1/packages/${encodePackageNameForUrl(name)}/${encodeURIComponent(version)}`,
      { allow404: true },
    );
  }

  async downloadArchive(name: string, version: string): Promise<{ bytes: Uint8Array; integrity: string }> {
    const useAbortSignal = !(typeof window !== 'undefined' && typeof process !== 'undefined' && process.versions?.node);
    const controller = useAbortSignal ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), this.timeoutMs) : null;
    try {
      const res = await this.fetchImpl(
        `${this.baseUrl}/v1/packages/${encodePackageNameForUrl(name)}/${encodeURIComponent(version)}/download`,
        controller ? { signal: controller.signal } : undefined,
      );
      if (!res.ok) {
        throw new RegistryHttpError(res.status, `HTTP_${res.status}`, `Failed to download ${name}@${version} (${res.status}).`);
      }
      const buf = new Uint8Array(await res.arrayBuffer());
      const integrity = res.headers.get('X-Loom-Integrity') ?? '';
      return { bytes: buf, integrity };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async publishVersion(req: PublishVersionRequest, token: string): Promise<RegistryVersionRecord> {
    return this.requestJson<RegistryVersionRecord>(
      'POST',
      `/v1/packages/${encodePackageNameForUrl(req.name)}/versions`,
      { body: req, token },
    );
  }

  async deprecatePackage(name: string, message: string, token: string): Promise<RegistryPackageSummary> {
    return this.requestJson<RegistryPackageSummary>(
      'POST',
      `/v1/packages/${encodePackageNameForUrl(name)}/deprecate`,
      { body: { message }, token },
    );
  }

  async yankVersion(
    name: string,
    version: string,
    reason: string,
    token: string,
  ): Promise<RegistryVersionRecord> {
    return this.requestJson<RegistryVersionRecord>(
      'POST',
      `/v1/packages/${encodePackageNameForUrl(name)}/yank`,
      { body: { version, reason }, token },
    );
  }

  async getPublisher(handle: string): Promise<RegistryPublisherProfile | null> {
    return this.requestJson<RegistryPublisherProfile | null>(
      'GET',
      `/v1/publishers/${encodeURIComponent(handle)}`,
      { allow404: true },
    );
  }

  async listPublishers(): Promise<RegistryPublisherProfile[]> {
    const res = await this.requestJson<{ publishers: RegistryPublisherProfile[] }>('GET', '/v1/publishers');
    return res.publishers;
  }

  async listPublisherPackages(handle: string): Promise<RegistryPackageSummary[]> {
    const res = await this.requestJson<{ packages: RegistryPackageSummary[] } | null>(
      'GET',
      `/v1/publishers/${encodeURIComponent(handle)}/packages`,
      { allow404: true },
    );
    return res?.packages ?? [];
  }

  async createPublisher(
    input: { handle: string; displayName: string; secret?: string; bio?: string; website?: string },
    token: string,
  ): Promise<RegistryPublisherProfile> {
    return this.requestJson<RegistryPublisherProfile>('POST', '/v1/publishers', {
      body: input,
      token,
    });
  }

  async registerPublicKey(
    handle: string,
    key: { publicKeySpkiBase64: string; label?: string },
    token: string,
  ): Promise<RegisteredPublicKey> {
    return this.requestJson<RegisteredPublicKey>(
      'POST',
      `/v1/publishers/${encodeURIComponent(handle)}/keys`,
      { body: key, token },
    );
  }

  async revokePublicKey(
    handle: string,
    fingerprint: string,
    reason: string,
    token: string,
  ): Promise<RegisteredPublicKey> {
    return this.requestJson<RegisteredPublicKey>(
      'POST',
      `/v1/publishers/${encodeURIComponent(handle)}/keys/${encodeURIComponent(fingerprint)}/revoke`,
      { body: { reason }, token },
    );
  }

  async listAdvisories(packageName?: string): Promise<SecurityAdvisory[]> {
    const qs = packageName ? `?package=${encodePackageNameForUrl(packageName)}` : '';
    const res = await this.requestJson<{ advisories: SecurityAdvisory[] }>('GET', `/v1/advisories${qs}`);
    return res.advisories;
  }

  async login(credentials: { handle: string; secret: string }): Promise<RegistryAuthSession> {
    return this.requestJson<RegistryAuthSession>('POST', '/v1/auth/login', { body: credentials });
  }

  async logout(token: string): Promise<void> {
    await this.requestJson('POST', '/v1/auth/logout', { token });
  }

  async whoami(token: string): Promise<{ publisher: string; verified: boolean; expiresAt: string } | null> {
    try {
      return await this.requestJson<{ publisher: string; verified: boolean; expiresAt: string }>(
        'GET',
        '/v1/auth/whoami',
        { token },
      );
    } catch (err) {
      if (err instanceof RegistryHttpError && err.status === 401) return null;
      throw err;
    }
  }
}
