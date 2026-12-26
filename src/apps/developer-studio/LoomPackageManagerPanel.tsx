import { useCallback, useEffect, useMemo, useState } from 'react';
import { Badge, Button, Dialog, Icon, Input } from '@design/index';
import { formatBytes } from '../shared/format';
import {
  encodeBase64,
  packDeterministicArchive,
  unpackAndVerifyArchive,
} from '../../../packages/lang-registry/archive';
import {
  generatePublisherKeyPair,
  signPackagePublication,
  verifyPackageSignature,
  type PublisherKeyPair,
} from '../../../packages/lang-registry/crypto';
import { validatePackageName } from '../../../packages/lang-registry/identity';
import {
  HttpRegistryProvider,
  type RegistryPackageDetail,
  type RegistryPackageSummary,
  type RegistryProvider,
} from '../../../packages/lang-registry/provider';
import { isValidSemver } from '../../../packages/lang-registry/semver';
import type {
  DiagnosticItem,
  PermissionInspectionReport,
  ProjectInfo,
} from '../../../packages/lang-language-service';

export interface LoomPackageManagerPanelProps {
  files: Record<string, string>;
  projectInfo: ProjectInfo | null;
  diagnostics: DiagnosticItem[];
  permissionsReport: PermissionInspectionReport | null;
  registryProvider?: RegistryProvider;
  onUpdateWorkspaceFile: (path: string, content: string) => void;
  onStatusMessage?: (msg: string) => void;
  onRunPrePublishCheck?: () => Promise<{ ok: boolean; error?: string }>;
}

interface LockEntryView {
  name: string;
  version: string;
  integrity: string;
  publisher?: string;
  keyFingerprint?: string;
  verified?: boolean;
  dependencies?: Record<string, string>;
}

function parseWorkspaceLock(raw: string | undefined): LockEntryView[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as { packages?: LockEntryView[] };
    return Array.isArray(parsed.packages) ? parsed.packages : [];
  } catch {
    return [];
  }
}

function updateManifestDepsString(raw: string, updater: (deps: Record<string, string>) => Record<string, string>, currentDeps: Record<string, string>): string {
  const next = updater({ ...currentDeps });
  const keys = Object.keys(next).sort((a, b) => a.localeCompare(b));
  const block =
    keys.length === 0
      ? ''
      : `  dependencies: {\n${keys.map((k) => `    "${k}": "${next[k]}",`).join('\n')}\n  },\n`;

  const existingRe = /^[ \t]*dependencies\s*:\s*\{[\s\S]*?\},?\r?\n?/m;
  if (existingRe.test(raw)) {
    return raw.replace(existingRe, block);
  }
  if (!block) return raw;
  const closeIdx = raw.lastIndexOf('}');
  if (closeIdx < 0) return raw;
  const before = raw.slice(0, closeIdx);
  const nl = before.length > 0 && !before.endsWith('\n') ? '\n' : '';
  return `${before}${nl}${block}${raw.slice(closeIdx)}`;
}

export function LoomPackageManagerPanel({
  files,
  projectInfo,
  diagnostics,
  permissionsReport,
  registryProvider,
  onUpdateWorkspaceFile,
  onStatusMessage,
  onRunPrePublishCheck,
}: LoomPackageManagerPanelProps) {
  const provider = useMemo<RegistryProvider>(
    () =>
      registryProvider ??
      new HttpRegistryProvider({ baseUrl: '/api/loom-registry' }),
    [registryProvider],
  );

  const [subTab, setSubTab] = useState<'installed' | 'discover'>('installed');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<RegistryPackageSummary[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<RegistryPackageDetail | null>(null);
  const [installingPkg, setInstallingPkg] = useState<string | null>(null);
  const [installProgress, setInstallProgress] = useState<string | null>(null);

  // Explicit confirmation Publish workflow state
  const [publishOpen, setPublishOpen] = useState(false);
  const [pubHandle, setPubHandle] = useState('');
  const [pubSecret, setPubSecret] = useState('');
  const [pubLicense, setPubLicense] = useState('MIT');
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [authPublisher, setAuthPublisher] = useState<string | null>(null);
  const [localKeyPair, setLocalKeyPair] = useState<PublisherKeyPair | null>(null);
  const [publishPreview, setPublishPreview] = useState<{
    name: string;
    version: string;
    integrity: string;
    fileCount: number;
    extractedBytes: number;
    includedPaths: string[];
    excludedPaths: string[];
    archiveBase64: string;
  } | null>(null);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);

  const currentDeps = useMemo(() => projectInfo?.dependencies ?? {}, [projectInfo]);
  const lockedPackages = useMemo(() => parseWorkspaceLock(files['project.lock']), [files]);
  const lockedMap = useMemo(
    () => new Map(lockedPackages.map((p) => [p.name, p])),
    [lockedPackages],
  );

  const runSearch = useCallback(
    async (q = searchQuery) => {
      setSearching(true);
      setSearchError(null);
      try {
        const res = await provider.searchPackages({ query: q.trim() || undefined, limit: 20 });
        setSearchResults(res.items);
      } catch (err) {
        setSearchError(err instanceof Error ? err.message : 'Unable to reach registry.');
        setSearchResults([]);
      } finally {
        setSearching(false);
      }
    },
    [provider, searchQuery],
  );

  useEffect(() => {
    if (subTab === 'discover') {
      void runSearch(searchQuery);
    }
  }, [runSearch, searchQuery, subTab]);

  const handleInstallPackage = async (pkgName: string) => {
    setInstallingPkg(pkgName);
    setInstallProgress(`Fetching metadata for ${pkgName}...`);
    try {
      const detail = await provider.getPackage(pkgName);
      if (!detail) {
        throw new Error(`Package "${pkgName}" was not found.`);
      }
      const latestVer = detail.versions.find((v) => !v.yanked) ?? detail.versions[0];
      if (!latestVer) {
        throw new Error(`No installable version available for "${pkgName}".`);
      }
      if (latestVer.yanked) {
        throw new Error(`Latest version ${pkgName}@${latestVer.version} has been yanked.`);
      }

      setInstallProgress(`Downloading & verifying SHA-256 for ${pkgName}@${latestVer.version}...`);
      const dl = await provider.downloadArchive(pkgName, latestVer.version);
      const unpacked = await unpackAndVerifyArchive(dl.bytes, latestVer.integrity);
      if (!unpacked.ok) {
        throw new Error(`Integrity check failed: ${unpacked.error}`);
      }

      setInstallProgress(`Verifying Ed25519 publisher signature (@${detail.publisher})...`);
      const sigCheck = await verifyPackageSignature({
        packageName: pkgName,
        version: latestVer.version,
        expectedPublisher: detail.publisher,
        integrity: unpacked.integrity,
        dependencies: latestVer.dependencies,
        signature: latestVer.signature,
        publisherKeys: detail.publisherKeys,
        trustPolicy: 'strict',
      });
      if (!sigCheck.ok || !sigCheck.verified) {
        throw new Error(sigCheck.error ?? 'Ed25519 signature verification failed.');
      }

      // Update project.loom dependencies
      const manifestRaw =
        files['project.loom'] ??
        `project {\n  id: "${projectInfo?.id ?? 'dev.local.loomapp'}",\n  name: "${projectInfo?.name ?? 'loom-app'}",\n  version: "${projectInfo?.version ?? '0.1.0'}",\n  description: "Loom project",\n  target: "${projectInfo?.target ?? 'toolbox'}",\n  entry: "${projectInfo?.entry ?? 'src/main.loom'}",\n}\n`;

      const updatedManifest = updateManifestDepsString(
        manifestRaw,
        (deps) => ({ ...deps, [pkgName]: `^${latestVer.version}` }),
        currentDeps,
      );
      onUpdateWorkspaceFile('project.loom', updatedManifest);

      // Update project.lock deterministically
      const nextLocked = lockedPackages.filter((p) => p.name !== pkgName);
      nextLocked.push({
        name: pkgName,
        version: latestVer.version,
        integrity: unpacked.integrity,
        publisher: detail.publisher,
        keyFingerprint: latestVer.signature.keyFingerprint,
        verified: true,
        dependencies: latestVer.dependencies,
      });
      nextLocked.sort((a, b) => a.name.localeCompare(b.name));
      const lockJson = `${JSON.stringify(
        {
          schema: 'loom.lock.v1',
          packages: nextLocked.map((p) => ({
            name: p.name,
            version: p.version,
            source: `registry:${provider.baseUrl}/${p.name}@${p.version}`,
            registry: provider.baseUrl,
            entry: latestVer.entry,
            integrity: p.integrity,
            publisher: p.publisher,
            keyFingerprint: p.keyFingerprint,
            verified: p.verified,
            dependencies: p.dependencies ?? {},
          })),
        },
        null,
        2,
      )}\n`;
      onUpdateWorkspaceFile('project.lock', lockJson);

      onStatusMessage?.(
        `Installed ${pkgName}@${latestVer.version} (SHA-256 + Ed25519 verified by @${detail.publisher}).`,
      );
      setSubTab('installed');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      onStatusMessage?.(`Install failed: ${msg}`);
      setSearchError(msg);
    } finally {
      setInstallingPkg(null);
      setInstallProgress(null);
    }
  };

  const handleRemovePackage = (pkgName: string) => {
    const manifestRaw = files['project.loom'];
    if (manifestRaw) {
      const updated = updateManifestDepsString(
        manifestRaw,
        (deps) => {
          delete deps[pkgName];
          return deps;
        },
        currentDeps,
      );
      onUpdateWorkspaceFile('project.loom', updated);
    }
    const remaining = lockedPackages.filter((p) => p.name !== pkgName);
    onUpdateWorkspaceFile(
      'project.lock',
      `${JSON.stringify({ schema: 'loom.lock.v1', packages: remaining }, null, 2)}\n`,
    );
    onStatusMessage?.(`Removed package ${pkgName}.`);
  };

  const openPublishReview = async () => {
    setPublishError(null);
    setPublishPreview(null);
    setPublishOpen(true);

    if (!files['project.loom'] || !projectInfo) {
      setPublishError('Publishing requires a valid project.loom manifest.');
      return;
    }
    const idCheck = validatePackageName(projectInfo.name);
    if (!idCheck.ok || !idCheck.identity) {
      setPublishError(idCheck.error ?? `Invalid package name "${projectInfo.name}".`);
      return;
    }
    if (!isValidSemver(projectInfo.version)) {
      setPublishError(`Invalid SemVer version "${projectInfo.version}".`);
      return;
    }
    const errCount = diagnostics.filter((d) => d.severity === 'error').length;
    if (errCount > 0) {
      setPublishError(`Fix ${errCount} compiler error(s) before publishing.`);
      return;
    }
    if (onRunPrePublishCheck) {
      try {
        const pre = await onRunPrePublishCheck();
        if (!pre.ok) {
          setPublishError(pre.error ?? 'Pre-publish checks or tests failed.');
          return;
        }
      } catch (err) {
        setPublishError(err instanceof Error ? err.message : 'Pre-publish checks failed.');
        return;
      }
    }

    try {
      const packed = await packDeterministicArchive(
        idCheck.identity.canonical,
        projectInfo.version,
        files,
      );
      setPublishPreview({
        name: idCheck.identity.canonical,
        version: projectInfo.version,
        integrity: packed.integrity,
        fileCount: packed.archive.files.length,
        extractedBytes: packed.extractedBytes,
        includedPaths: packed.archive.files.map((f) => f.path),
        excludedPaths: packed.excludedPaths,
        archiveBase64: encodeBase64(packed.bytes),
      });
    } catch (err) {
      setPublishError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleStudioAuth = async () => {
    setPublishError(null);
    try {
      const session = await provider.login({ handle: pubHandle.trim(), secret: pubSecret });
      setAuthToken(session.token);
      setAuthPublisher(session.publisher);
      setPubSecret('');
      // Generate session Ed25519 key pair locally (private key stays strictly in memory; public key registered)
      const pair = await generatePublisherKeyPair('studio-session-key');
      await provider.registerPublicKey(
        session.publisher,
        { publicKeySpkiBase64: pair.publicKeySpkiBase64, label: pair.label },
        session.token,
      );
      setLocalKeyPair(pair);
    } catch (err) {
      setPublishError(err instanceof Error ? err.message : 'Authentication failed.');
    }
  };

  const handleConfirmPublish = async () => {
    if (!publishPreview || !authToken || !authPublisher || !localKeyPair || !projectInfo) return;
    setPublishing(true);
    setPublishError(null);
    try {
      const signature = await signPackagePublication(
        {
          packageName: publishPreview.name,
          version: publishPreview.version,
          publisher: authPublisher,
          integrity: publishPreview.integrity,
          dependencies: currentDeps,
        },
        localKeyPair,
      );
      const published = await provider.publishVersion(
        {
          name: publishPreview.name,
          version: publishPreview.version,
          description: `${projectInfo.name} Loom package`,
          entry: projectInfo.entry,
          target: projectInfo.target,
          license: pubLicense.trim() || 'MIT',
          dependencies: currentDeps,
          integrity: publishPreview.integrity,
          archiveBase64: publishPreview.archiveBase64,
          signature,
        },
        authToken,
      );
      onStatusMessage?.(
        `Published ${published.packageName}@${published.version} (Ed25519 verified).`,
      );
      setPublishOpen(false);
    } catch (err) {
      setPublishError(err instanceof Error ? err.message : 'Publish failed.');
    } finally {
      setPublishing(false);
    }
  };

  const depNames = Object.keys(currentDeps).sort();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        <Button
          size="sm"
          variant={subTab === 'installed' ? 'primary' : 'ghost'}
          onClick={() => setSubTab('installed')}
        >
          Installed ({depNames.length})
        </Button>
        <Button
          size="sm"
          variant={subTab === 'discover' ? 'primary' : 'ghost'}
          onClick={() => setSubTab('discover')}
        >
          Discover Packages
        </Button>
        <Button
          size="sm"
          variant="ghost"
          style={{ marginLeft: 'auto' }}
          onClick={() => void openPublishReview()}
        >
          <Icon name="upload" size={12} /> Publish Package
        </Button>
      </div>

      {installProgress ? (
        <div style={{ fontSize: 11.5, color: 'var(--tb-text-secondary)' }}>{installProgress}</div>
      ) : null}

      {subTab === 'installed' ? (
        depNames.length === 0 ? (
          <div style={{ color: 'var(--tb-text-muted)', fontSize: 11.5 }}>
            No dependencies declared in <code>project.loom</code>. Use &ldquo;Discover Packages&rdquo; to browse and install verified Loom libraries.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {depNames.map((name) => {
              const range = currentDeps[name]!;
              const locked = lockedMap.get(name);
              return (
                <div
                  key={name}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    padding: '6px 8px',
                    background: 'var(--tb-surface)',
                    border: '1px solid var(--tb-border-subtle)',
                    borderRadius: 'var(--tb-radius-xs)',
                    fontSize: 11.5,
                  }}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <code style={{ fontFamily: 'var(--tb-font-mono)', fontWeight: 600 }}>{name}</code>
                      <Badge>{locked ? `v${locked.version}` : range}</Badge>
                      {locked?.verified ? (
                        <Badge tone="ok">Ed25519 Verified</Badge>
                      ) : (
                        <Badge tone="warn">Unverified</Badge>
                      )}
                      {locked?.publisher ? (
                        <span style={{ fontSize: 11, color: 'var(--tb-text-muted)' }}>
                          @{locked.publisher}
                        </span>
                      ) : null}
                    </div>
                    {locked?.integrity ? (
                      <span
                        style={{
                          fontSize: 10.5,
                          fontFamily: 'var(--tb-font-mono)',
                          color: 'var(--tb-text-muted)',
                        }}
                      >
                        {locked.integrity.slice(0, 26)}…
                      </span>
                    ) : null}
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => handleRemovePackage(name)}>
                    Remove
                  </Button>
                </div>
              );
            })}
            {permissionsReport && permissionsReport.items.length > 0 ? (
              <div style={{ fontSize: 11, color: 'var(--tb-text-secondary)' }}>
                Active workspace permissions (including dependencies):{' '}
                <strong>{permissionsReport.items.map((i) => i.permission).join(', ')}</strong>
              </div>
            ) : null}
          </div>
        )
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ display: 'flex', gap: 6 }}>
            <Input
              aria-label="Search Loom packages"
              placeholder="Search Loom registry (e.g. @madselkie/money)..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void runSearch(searchQuery);
              }}
              style={{ flex: 1, height: 26 }}
            />
            <Button size="sm" onClick={() => void runSearch(searchQuery)} disabled={searching}>
              {searching ? 'Searching...' : 'Search'}
            </Button>
          </div>

          {searchError ? (
            <div style={{ color: 'var(--tb-danger)', fontSize: 11.5 }}>{searchError}</div>
          ) : null}

          {searchResults.length === 0 && !searching && !searchError ? (
            <div style={{ color: 'var(--tb-text-muted)', fontSize: 11.5 }}>
              No matching packages found in registry.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {searchResults.map((pkg) => {
                const isInstalled = pkg.name in currentDeps;
                return (
                  <div
                    key={pkg.name}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      padding: '6px 8px',
                      background: 'var(--tb-surface)',
                      border: '1px solid var(--tb-border-subtle)',
                      borderRadius: 'var(--tb-radius-xs)',
                      fontSize: 11.5,
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          style={{
                            border: 'none',
                            background: 'none',
                            padding: 0,
                            fontFamily: 'var(--tb-font-mono)',
                            fontWeight: 600,
                            color: 'var(--tb-text)',
                            cursor: 'pointer',
                          }}
                          onClick={() => void provider.getPackage(pkg.name).then(setSelectedDetail)}
                        >
                          {pkg.name}
                        </button>
                        <Badge>v{pkg.latestVersion}</Badge>
                        {pkg.publisherVerified ? <Badge tone="ok">Verified Publisher</Badge> : null}
                        {pkg.deprecated ? <Badge tone="warn">Deprecated</Badge> : null}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--tb-text-secondary)' }}>
                        {pkg.description} · @{pkg.publisher} · {pkg.license}
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant={isInstalled ? 'ghost' : 'primary'}
                      disabled={Boolean(installingPkg)}
                      onClick={() => void handleInstallPackage(pkg.name)}
                    >
                      {installingPkg === pkg.name
                        ? 'Installing...'
                        : isInstalled
                          ? 'Reinstall'
                          : 'Install'}
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Package Detail Inspection Dialog */}
      <Dialog
        open={Boolean(selectedDetail)}
        title={selectedDetail ? `${selectedDetail.name}@${selectedDetail.latestVersion}` : 'Package Details'}
        onClose={() => setSelectedDetail(null)}
      >
        {selectedDetail ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12 }}>
            <div>{selectedDetail.description}</div>
            <div style={{ color: 'var(--tb-text-secondary)', fontSize: 11.5 }}>
              Publisher: <strong>@{selectedDetail.publisher}</strong> · Target: {selectedDetail.target} · License:{' '}
              {selectedDetail.license} · Downloads: {selectedDetail.totalDownloads}
            </div>
            <div>
              <strong>Versions ({selectedDetail.versions.length}):</strong>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
                {selectedDetail.versions.map((v) => (
                  <Badge key={v.version} tone={v.yanked ? 'danger' : 'neutral'}>
                    v{v.version}
                    {v.yanked ? ' (yanked)' : ''}
                  </Badge>
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </Dialog>

      {/* Explicit Confirmation Publish Dialog */}
      <Dialog
        open={publishOpen}
        title="Publish Loom Package"
        onClose={() => setPublishOpen(false)}
        footer={
          <>
            <Button size="sm" onClick={() => setPublishOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={!publishPreview || !authToken || !localKeyPair || publishing}
              onClick={() => void handleConfirmPublish()}
            >
              {publishing ? 'Publishing...' : 'Confirm & Publish'}
            </Button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 12 }}>
          {publishError ? (
            <div role="alert" style={{ color: 'var(--tb-danger)' }}>
              {publishError}
            </div>
          ) : null}

          {publishPreview ? (
            <div
              style={{
                padding: 8,
                background: 'var(--tb-surface-alt)',
                border: '1px solid var(--tb-border)',
                borderRadius: 'var(--tb-radius-xs)',
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
              }}
            >
              <div>
                <strong>{publishPreview.name}</strong> v{publishPreview.version} · {publishPreview.fileCount} files (
                {formatBytes(publishPreview.extractedBytes)})
              </div>
              <div style={{ fontFamily: 'var(--tb-font-mono)', fontSize: 10.5, color: 'var(--tb-text-muted)' }}>
                Integrity: {publishPreview.integrity}
              </div>
              <div style={{ fontSize: 11, color: 'var(--tb-text-secondary)' }}>
                Included: {publishPreview.includedPaths.join(', ')}
              </div>
              {publishPreview.excludedPaths.length > 0 ? (
                <div style={{ fontSize: 11, color: 'var(--tb-text-muted)' }}>
                  Excluded: {publishPreview.excludedPaths.join(', ')}
                </div>
              ) : null}
            </div>
          ) : null}

          {!authToken ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontWeight: 600 }}>Authenticate Publisher</div>
              <Input
                aria-label="Publisher handle"
                placeholder="Publisher handle (e.g. madselkie)"
                value={pubHandle}
                onChange={(e) => setPubHandle(e.target.value)}
              />
              <Input
                aria-label="Publisher secret"
                type="password"
                placeholder="Registry secret"
                value={pubSecret}
                onChange={(e) => setPubSecret(e.target.value)}
              />
              <Input
                aria-label="Package license"
                placeholder="License (e.g. MIT)"
                value={pubLicense}
                onChange={(e) => setPubLicense(e.target.value)}
              />
              <Button size="sm" variant="primary" onClick={() => void handleStudioAuth()}>
                Sign In & Generate Local Ed25519 Key
              </Button>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div>
                Authenticated as <strong>@{authPublisher}</strong>
              </div>
              <div style={{ fontFamily: 'var(--tb-font-mono)', fontSize: 10.5, color: 'var(--tb-text-muted)' }}>
                Signing Key: {localKeyPair?.fingerprint} (private key kept strictly local)
              </div>
            </div>
          )}
        </div>
      </Dialog>
    </div>
  );
}
