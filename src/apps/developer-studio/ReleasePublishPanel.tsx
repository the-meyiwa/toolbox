import { useMemo, useState } from 'react';
import { Badge, Button, Input } from '@design/index';
import {
  MAX_SOURCE_BYTES,
  PLATFORM_SDK_VERSION,
  type AppManifest,
  type AppPermission,
  type AppSourceBundle,
  type InstalledAppRecord,
} from '@runtime/manifest';
import { isReservedSystemNamespace } from '@runtime/app-policy';
import type { MarketplaceListing } from '@runtime/marketplace';
import { PERMISSION_META } from '@runtime/permissions';
import { formatBytes } from '../shared/format';

export interface ReleasePreFlightCheck {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
}

export interface ReleasePublishPanelProps {
  mode: 'web' | 'loom';
  valid: boolean;
  validationError?: string;
  manifest?: AppManifest;
  source?: AppSourceBundle;
  totalBytes: number;
  publisherName: string;
  existingInstalled?: InstalledAppRecord;
  existingListing?: MarketplaceListing;
  registryState: Record<string, InstalledAppRecord>;
  marketplaceListings: Record<string, MarketplaceListing>;
  previewHealthy: boolean;
  previewErrorCount: number;
  loomTestSummary?: { passed: number; failed: number; total: number } | null;
  lastExportHash?: string | null;
  changelog: string;
  onChangelogChange: (value: string) => void;
  onBumpVersion?: (part: 'patch' | 'minor' | 'major') => void;
  onInstallLocally: () => void | Promise<void>;
  onExportPackage: () => void | Promise<void>;
  onImportPackage?: () => void;
  onPublishToStore: () => void | Promise<void>;
  onDeprecateListing?: (opts: { reason: string; replacementAppId?: string }) => void;
  onUnpublishFromStore: () => void;
  canPublishToStore: boolean;
}

function compareSemver(a: string, b: string): number {
  const pa = a.split('-')[0]!.split('.').map((n) => Number(n) || 0);
  const pb = b.split('-')[0]!.split('.').map((n) => Number(n) || 0);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return a === b ? 0 : a.localeCompare(b);
}

export function ReleasePublishPanel({
  mode,
  valid,
  validationError,
  manifest,
  totalBytes,
  publisherName,
  existingInstalled,
  existingListing,
  registryState,
  marketplaceListings,
  previewHealthy,
  previewErrorCount,
  loomTestSummary,
  lastExportHash,
  changelog,
  onChangelogChange,
  onBumpVersion,
  onInstallLocally,
  onExportPackage,
  onImportPackage,
  onPublishToStore,
  onDeprecateListing,
  onUnpublishFromStore,
  canPublishToStore,
}: ReleasePublishPanelProps) {
  const [deprecateOpen, setDeprecateOpen] = useState(false);
  const [deprecateReason, setDeprecateReason] = useState('');
  const [replacementAppId, setReplacementAppId] = useState('');

  const isPrivateApp = manifest?.class === 'private';

  const versionStatus = useMemo(() => {
    if (!manifest || !existingListing) return 'new' as const;
    const cmp = compareSemver(manifest.version, existingListing.manifest.version);
    if (cmp > 0) return 'upgrade' as const;
    if (cmp === 0) return 'same' as const;
    return 'downgrade' as const;
  }, [existingListing, manifest]);

  const permissionDiff = useMemo(() => {
    if (!manifest || !existingListing) return null;
    const prevSet = new Set<AppPermission>(existingListing.manifest.permissions);
    const nextSet = new Set<AppPermission>(manifest.permissions);
    const added = manifest.permissions.filter((p) => !prevSet.has(p));
    const removed = existingListing.manifest.permissions.filter((p) => !nextSet.has(p));
    return { added, removed };
  }, [existingListing, manifest]);

  const preFlightChecks = useMemo<ReleasePreFlightCheck[]>(() => {
    const checks: ReleasePreFlightCheck[] = [];

    // 1. Manifest & namespace
    if (!valid || !manifest) {
      checks.push({
        id: 'manifest',
        label: 'Manifest & Namespace',
        status: 'fail',
        detail: validationError || 'Manifest or source bundle is invalid.',
      });
    } else if (isReservedSystemNamespace(manifest.id)) {
      checks.push({
        id: 'manifest',
        label: 'Manifest & Namespace',
        status: 'fail',
        detail: 'Built-in "com.toolbox.*" identifiers are reserved for System apps.',
      });
    } else {
      checks.push({
        id: 'manifest',
        label: 'Manifest & Namespace',
        status: 'pass',
        detail: `${manifest.id} v${manifest.version} (${manifest.class})`,
      });
    }

    // 2. SDK compatibility
    if (manifest) {
      const minSdk = manifest.runtime.minSdkVersion || '1.0.0';
      const compatible = compareSemver(minSdk, PLATFORM_SDK_VERSION) <= 0;
      checks.push({
        id: 'sdk',
        label: 'SDK Compatibility',
        status: compatible ? 'pass' : 'fail',
        detail: compatible
          ? `minSdkVersion ${minSdk} compatible with runtime v${PLATFORM_SDK_VERSION}`
          : `Requires SDK v${minSdk} (runtime is v${PLATFORM_SDK_VERSION})`,
      });
    }

    // 3. Permissions & network allowlist
    if (manifest) {
      const highRisk = manifest.permissions.filter((p) => PERMISSION_META[p]?.risk === 'high');
      const missingAllowlist =
        manifest.permissions.includes('network') &&
        (!manifest.networkAllowlist || manifest.networkAllowlist.length === 0);
      if (missingAllowlist) {
        checks.push({
          id: 'permissions',
          label: 'Permissions & Sandbox',
          status: 'fail',
          detail: 'Network permission declared without any allowed HTTPS origins.',
        });
      } else if (highRisk.length > 0) {
        checks.push({
          id: 'permissions',
          label: 'Permissions & Sandbox',
          status: 'warn',
          detail: `${manifest.permissions.length} declared (${highRisk.length} high-risk: ${highRisk.join(', ')})`,
        });
      } else {
        checks.push({
          id: 'permissions',
          label: 'Permissions & Sandbox',
          status: 'pass',
          detail:
            manifest.permissions.length === 0
              ? 'No elevated permissions requested'
              : `${manifest.permissions.length} permission${manifest.permissions.length === 1 ? '' : 's'} declared`,
        });
      }
    }

    // 4. Dependencies
    if (manifest?.dependencies && Object.keys(manifest.dependencies).length > 0) {
      const depEntries = Object.entries(manifest.dependencies);
      const unresolved = depEntries.filter(
        ([depId]) => !registryState[depId] && !marketplaceListings[depId],
      );
      checks.push({
        id: 'deps',
        label: 'Dependencies',
        status: unresolved.length > 0 ? 'warn' : 'pass',
        detail:
          unresolved.length > 0
            ? `${unresolved.length} dependency not found in catalog: ${unresolved.map(([id]) => id).join(', ')}`
            : `All ${depEntries.length} declared dependenc${depEntries.length === 1 ? 'y' : 'ies'} resolvable`,
      });
    }

    // 5. Bundle size budget
    const overBudget = totalBytes > MAX_SOURCE_BYTES;
    checks.push({
      id: 'size',
      label: 'Package Size Budget',
      status: overBudget ? 'fail' : totalBytes > MAX_SOURCE_BYTES * 0.85 ? 'warn' : 'pass',
      detail: `${formatBytes(totalBytes)} / ${formatBytes(MAX_SOURCE_BYTES)}`,
    });

    // 6. Sandbox preview & Loom tests
    if (mode === 'loom') {
      if (!loomTestSummary) {
        checks.push({
          id: 'tests',
          label: 'Loom Test Suite',
          status: 'warn',
          detail: 'Run Loom tests before publishing to verify behavior.',
        });
      } else if (loomTestSummary.failed > 0) {
        checks.push({
          id: 'tests',
          label: 'Loom Test Suite',
          status: 'fail',
          detail: `${loomTestSummary.failed} of ${loomTestSummary.total} tests failing`,
        });
      } else {
        checks.push({
          id: 'tests',
          label: 'Loom Test Suite',
          status: 'pass',
          detail: `${loomTestSummary.passed}/${loomTestSummary.total} tests passed`,
        });
      }
    }

    checks.push({
      id: 'preview',
      label: 'Sandbox Preview',
      status: !previewHealthy ? 'warn' : previewErrorCount > 0 ? 'warn' : 'pass',
      detail: !previewHealthy
        ? 'Run Live Preview to verify startup before publishing.'
        : previewErrorCount > 0
          ? `Preview active with ${previewErrorCount} console error${previewErrorCount === 1 ? '' : 's'}`
          : 'Preview booted with 0 console errors',
    });

    return checks;
  }, [
    loomTestSummary,
    manifest,
    marketplaceListings,
    mode,
    previewErrorCount,
    previewHealthy,
    registryState,
    totalBytes,
    valid,
    validationError,
  ]);

  const hasFailingCheck = preFlightChecks.some((c) => c.status === 'fail');
  const publishBlockedByVersion =
    Boolean(existingListing) && (versionStatus === 'same' || versionStatus === 'downgrade');

  return (
    <div style={{ padding: 16, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Pipeline Step Strip */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          flexWrap: 'wrap',
          fontSize: 11.5,
          color: 'var(--tb-text-muted)',
        }}
        aria-label="Release pipeline steps"
      >
        <Badge tone="ok">1. Create &amp; Build</Badge>
        <span>→</span>
        <Badge tone={hasFailingCheck ? 'danger' : 'ok'}>2. Pre-Flight Check</Badge>
        <span>→</span>
        <Badge tone={existingInstalled ? 'ok' : 'neutral'}>3. Package &amp; Test</Badge>
        <span>→</span>
        <Badge tone={existingListing ? 'ok' : 'neutral'}>
          4. {existingListing ? 'Update & Govern' : 'Publish'}
        </Badge>
      </div>

      {/* 1. Automated Pre-Flight Checks */}
      <div className="tb-settings-card" style={{ gap: 8 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <strong>Pre-Flight Checks ({mode === 'loom' ? 'Loom Bundle' : 'Web Bundle'})</strong>
          <Badge tone={hasFailingCheck ? 'danger' : 'ok'}>
            {hasFailingCheck ? 'Action Required' : 'Ready'}
          </Badge>
        </div>

        <div className="tb-app-list" style={{ gap: 6 }}>
          {preFlightChecks.map((chk) => (
            <div
              key={chk.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                padding: '6px 9px',
                border: '1px solid var(--tb-border-subtle)',
                borderRadius: 'var(--tb-radius-sm)',
                background: 'var(--tb-surface)',
                fontSize: 12,
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 600 }}>{chk.label}</div>
                <div style={{ fontSize: 11.5, color: 'var(--tb-text-secondary)' }}>{chk.detail}</div>
              </div>
              <Badge tone={chk.status === 'pass' ? 'ok' : chk.status === 'warn' ? 'warn' : 'danger'}>
                {chk.status === 'pass' ? 'Pass' : chk.status === 'warn' ? 'Review' : 'Fail'}
              </Badge>
            </div>
          ))}
        </div>

        <div className="tb-meter">
          <div
            className="tb-meter-fill"
            style={{
              width: `${Math.min(100, Math.round((totalBytes / MAX_SOURCE_BYTES) * 100))}%`,
            }}
          />
        </div>
      </div>

      {/* 2. Package & Local Test */}
      <div className="tb-settings-card" style={{ gap: 8 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <strong>Package &amp; Local Test</strong>
          <Badge tone="neutral">Local Developer</Badge>
        </div>
        <div style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>
          Publisher: <strong>{publisherName}</strong>
          {existingInstalled ? ` · Installed locally as v${existingInstalled.manifest.version}` : ''}
        </div>
        {lastExportHash ? (
          <div className="tb-app-kv-row" style={{ fontSize: 11.5 }}>
            <span>Last Export SHA-256</span>
            <span style={{ fontFamily: 'var(--tb-font-mono)' }}>{lastExportHash}</span>
          </div>
        ) : null}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button
            variant="primary"
            disabled={!valid || hasFailingCheck}
            onClick={() => void onInstallLocally()}
          >
            {existingInstalled ? 'Update Local Copy' : 'Install Locally'}
          </Button>
          <Button disabled={!valid || hasFailingCheck} onClick={() => void onExportPackage()}>
            Export .tbapp
          </Button>
          {onImportPackage ? <Button onClick={onImportPackage}>Import .tbapp</Button> : null}
        </div>
      </div>

      {/* 3. Publish, Update & Governance */}
      <div className="tb-settings-card" style={{ gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <strong>
            {isPrivateApp
              ? 'Private Application Distribution'
              : existingListing
                ? 'Update Store Listing'
                : 'Publish to Toolbox Store'}
          </strong>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            {existingListing?.deprecated ? <Badge tone="warn">Deprecated</Badge> : null}
            <Badge tone={isPrivateApp ? 'neutral' : existingListing ? 'ok' : 'neutral'}>
              {isPrivateApp
                ? 'Private Only'
                : existingListing
                  ? `Live v${existingListing.manifest.version}`
                  : 'Unpublished'}
            </Badge>
          </div>
        </div>

        {isPrivateApp ? (
          <div style={{ fontSize: 12, color: 'var(--tb-text-secondary)', lineHeight: 1.5 }}>
            Private applications are never listed in the public Store catalog. Use{' '}
            <strong>Install Locally</strong> or <strong>Export .tbapp</strong> to test and share
            with authorized accounts, or change the manifest class to <strong>Store</strong> to
            publish publicly.
          </div>
        ) : (
          <>
            <div style={{ fontSize: 12, color: 'var(--tb-text-secondary)', lineHeight: 1.5 }}>
              {existingListing
                ? `Currently published at v${existingListing.manifest.version}. Bump the version and enter release notes to publish an update.`
                : 'Publish this application to the Store catalog so users can discover, inspect permissions, install, and update it.'}
            </div>

            {existingListing && publishBlockedByVersion ? (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  flexWrap: 'wrap',
                  padding: '8px 10px',
                  borderRadius: 'var(--tb-radius-sm)',
                  border: '1px solid var(--tb-warn)',
                  background: 'var(--tb-surface)',
                  fontSize: 12,
                }}
              >
                <span>
                  Version <strong>v{manifest?.version}</strong> must be higher than published{' '}
                  <strong>v{existingListing.manifest.version}</strong>.
                </span>
                {onBumpVersion ? (
                  <div style={{ display: 'flex', gap: 4 }}>
                    <Button size="sm" onClick={() => onBumpVersion('patch')}>
                      +patch
                    </Button>
                    <Button size="sm" onClick={() => onBumpVersion('minor')}>
                      +minor
                    </Button>
                    <Button size="sm" onClick={() => onBumpVersion('major')}>
                      +major
                    </Button>
                  </div>
                ) : null}
              </div>
            ) : null}

            {permissionDiff && (permissionDiff.added.length > 0 || permissionDiff.removed.length > 0) ? (
              <div
                style={{
                  padding: '8px 10px',
                  borderRadius: 'var(--tb-radius-sm)',
                  border: '1px solid var(--tb-border)',
                  background: 'var(--tb-surface)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                  fontSize: 12,
                }}
              >
                <div style={{ fontWeight: 600 }}>Permission Changes vs v{existingListing?.manifest.version}</div>
                {permissionDiff.added.length > 0 ? (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                    {permissionDiff.added.map((perm) => (
                      <Badge key={perm} tone={PERMISSION_META[perm]?.risk === 'high' ? 'danger' : 'warn'}>
                        + {PERMISSION_META[perm]?.label || perm}
                      </Badge>
                    ))}
                  </div>
                ) : null}
                {permissionDiff.removed.length > 0 ? (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                    {permissionDiff.removed.map((perm) => (
                      <Badge key={perm} tone="neutral">
                        - {PERMISSION_META[perm]?.label || perm}
                      </Badge>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}

            <div>
              <label htmlFor="tb-release-changelog" style={{ display: 'block', fontSize: 11.5, color: 'var(--tb-text-muted)', marginBottom: 4 }}>
                Release Notes
              </label>
              <Input
                id="tb-release-changelog"
                aria-label="Release changelog"
                placeholder="Summarize what changed in this version…"
                value={changelog}
                onChange={(e) => onChangelogChange(e.target.value)}
              />
            </div>

            {!canPublishToStore ? (
              <div style={{ fontSize: 11.5, color: 'var(--tb-text-muted)' }}>
                Publishing to the Store requires an authorized publisher account.
              </div>
            ) : null}

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Button
                variant="primary"
                disabled={!valid || hasFailingCheck || !canPublishToStore || publishBlockedByVersion}
                onClick={() => void onPublishToStore()}
              >
                {existingListing ? 'Publish Update to Store' : 'Publish to Store'}
              </Button>
              {existingListing && onDeprecateListing ? (
                <Button onClick={() => setDeprecateOpen((v) => !v)}>
                  {deprecateOpen ? 'Hide Deprecation' : 'Deprecate Listing'}
                </Button>
              ) : null}
              {existingListing ? (
                <Button variant="danger" onClick={onUnpublishFromStore}>
                  Unpublish from Store
                </Button>
              ) : null}
            </div>

            {existingListing && deprecateOpen && onDeprecateListing ? (
              <div
                style={{
                  padding: '10px 12px',
                  border: '1px solid var(--tb-border)',
                  borderRadius: 'var(--tb-radius-sm)',
                  background: 'var(--tb-surface)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                  fontSize: 12,
                }}
              >
                <div style={{ fontWeight: 600 }}>Deprecate {existingListing.manifest.name}</div>
                <div style={{ color: 'var(--tb-text-secondary)' }}>
                  Deprecated applications remain installable and runnable, with a clear notice and optional replacement link.
                </div>
                <Input
                  aria-label="Deprecation reason"
                  placeholder="Reason for deprecation (required)…"
                  value={deprecateReason}
                  onChange={(e) => setDeprecateReason(e.target.value)}
                />
                <Input
                  aria-label="Replacement app ID"
                  placeholder="Replacement app ID (optional, e.g. dev.publisher.new-app)"
                  value={replacementAppId}
                  onChange={(e) => setReplacementAppId(e.target.value)}
                />
                <div style={{ display: 'flex', gap: 6 }}>
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={!deprecateReason.trim()}
                    onClick={() => {
                      onDeprecateListing({
                        reason: deprecateReason.trim(),
                        replacementAppId: replacementAppId.trim() || undefined,
                      });
                      setDeprecateOpen(false);
                      setDeprecateReason('');
                      setReplacementAppId('');
                    }}
                  >
                    Confirm Deprecation
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setDeprecateOpen(false)}>
                    Cancel
                  </Button>
                </div>
              </div>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
