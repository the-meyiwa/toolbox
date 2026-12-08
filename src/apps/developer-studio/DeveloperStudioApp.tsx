import { useEffect, useMemo, useState } from 'react';
import { Badge, Button, Dialog, Icon, Input } from '@design/index';
import type { HostBridge } from '@runtime/bridge/host-bridge';
import { SandboxFrame } from '@runtime/hosts/iframe-host';
import {
  ALL_PERMISSIONS,
  MAX_SOURCE_BYTES,
  SYSTEM_ONLY_PERMISSIONS,
  validateAppManifest,
  validateAppSource,
  type AppCategory,
  type AppClass,
  type AppManifest,
  type AppPermission,
  type AppSourceBundle,
  type InstalledAppRecord,
} from '@runtime/manifest';
import { serializeAppPackage } from '@runtime/packaging';
import { PERMISSION_META } from '@runtime/permissions';
import { SDK_DOCS } from '@sdk/docs';
import { SDK_TEMPLATES } from '@sdk/templates';
import type { RuntimeLogRecord, ToolboxSDK } from '@sdk/types';
import { downloadTextFile, formatBytes } from '../shared/format';
import { useOptionalStore } from '../shared/useExternalStore';

type EditorTab = 'html' | 'css' | 'js' | 'manifest' | 'docs' | 'publish';
type ConsoleFilter = 'all' | 'info' | 'warn' | 'error';

const DEVELOPER_PERMISSIONS = [...ALL_PERMISSIONS].filter((p) => !SYSTEM_ONLY_PERMISSIONS.has(p));
const STUDIO_CATEGORIES: AppCategory[] = [
  'utilities',
  'productivity',
  'development',
  'files',
  'media',
  'communication',
  'experiments',
];

interface PreviewState {
  manifest: AppManifest;
  source: AppSourceBundle;
  bridge: HostBridge;
  dispose: () => void;
  reloadKey: number;
}

export default function DeveloperStudioApp({ sdk }: { sdk: ToolboxSDK }) {
  const initialTemplate = SDK_TEMPLATES[0]!;
  const registryState = useOptionalStore(
    sdk.system?.registry?.store,
    {} as Record<string, InstalledAppRecord>,
  );
  const entitlements = useOptionalStore(sdk.system?.entitlements?.store, {
    user: { accountId: null, authenticated: false, cloudSyncEnabled: false, cloudQuotaBytes: 0 },
    developer: {
      registered: false,
      developerId: null,
      publisherName: null,
      verified: false,
      subscriptionStatus: 'none' as const,
      currentPeriodEnd: null,
    },
    syncedAt: null,
    source: 'local-default' as const,
  });

  const [tab, setTab] = useState<EditorTab>('html');
  const [theme, setTheme] = useState<'light' | 'dark'>(() => sdk.theme.get());

  // Draft manifest fields
  const [appId, setAppId] = useState('dev.local.starter');
  const [appName, setAppName] = useState(initialTemplate.name);
  const [shortName, setShortName] = useState('Starter');
  const [version, setVersion] = useState('1.0.0');
  const [description, setDescription] = useState(initialTemplate.description);
  const [appClass, setAppClass] = useState<Exclude<AppClass, 'system'>>('private');
  const [category, setCategory] = useState<AppCategory>(initialTemplate.category);
  const [permissions, setPermissions] = useState<AppPermission[]>(initialTemplate.permissions);
  const [networkOriginsText, setNetworkOriginsText] = useState('');
  const [svgIcon, setSvgIcon] = useState(initialTemplate.svgIcon);

  // Source bundle
  const [html, setHtml] = useState(initialTemplate.source.html);
  const [css, setCss] = useState(initialTemplate.source.css);
  const [js, setJs] = useState(initialTemplate.source.js);

  // Preview + console state
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [consoleFilter, setConsoleFilter] = useState<ConsoleFilter>('all');
  const logs = useOptionalStore(preview?.bridge.logsStore, [] as RuntimeLogRecord[]);

  // Docs search & Project I/O
  const [docsQuery, setDocsQuery] = useState('');
  const [projectSlug, setProjectSlug] = useState('starter-app');
  const [savedProjects, setSavedProjects] = useState<string[]>([]);
  const [loadModalOpen, setLoadModalOpen] = useState(false);
  const [changelog, setChangelog] = useState('Initial release');
  const [studioStatus, setStudioStatus] = useState<string | null>(null);

  useEffect(() => {
    const offTheme = sdk.theme.onChange(setTheme);
    sdk.lifecycle.ready();
    return () => offTheme();
  }, [sdk]);

  const draftValidation = useMemo(() => {
    const networkAllowlist = networkOriginsText
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const candidate = {
      schemaVersion: 1,
      id: appId.trim(),
      name: appName.trim(),
      shortName: shortName.trim() || appName.trim(),
      version: version.trim(),
      description: description.trim(),
      class: appClass,
      category,
      developer: { id: 'local', name: 'Workspace Developer' },
      icon: { kind: 'svg', svg: svgIcon },
      runtime: { mode: 'sandbox-iframe', entry: 'index.html', minSdkVersion: '1.0.0' },
      window: { defaultWidth: 640, defaultHeight: 440, minWidth: 320, minHeight: 220 },
      permissions,
      networkAllowlist: permissions.includes('network') ? networkAllowlist : undefined,
    };

    try {
      const manifest = validateAppManifest(candidate, { allowSystem: false });
      const source = validateAppSource({ html, css, js });
      const totalBytes = new TextEncoder().encode(`${source.html}${source.css}${source.js}`).byteLength;
      return { ok: true as const, manifest, source, totalBytes };
    } catch (err) {
      const rawBytes = new TextEncoder().encode(`${html}${css}${js}`).byteLength;
      return {
        ok: false as const,
        error: err instanceof Error ? err.message : 'Invalid application draft.',
        totalBytes: rawBytes,
      };
    }
  }, [
    appClass,
    appId,
    appName,
    category,
    css,
    description,
    html,
    js,
    networkOriginsText,
    permissions,
    shortName,
    svgIcon,
    version,
  ]);

  const runPreview = () => {
    if (!draftValidation.ok) {
      setPreviewError(draftValidation.error);
      return;
    }
    if (!sdk.system?.createPreviewBridge) {
      setPreviewError('Preview bridge is unavailable.');
      return;
    }
    setPreview((prev) => {
      prev?.dispose();
      const created = sdk.system!.createPreviewBridge!(draftValidation.manifest);
      return {
        manifest: draftValidation.manifest,
        source: draftValidation.source,
        bridge: created.bridge,
        dispose: created.dispose,
        reloadKey: (prev?.reloadKey || 0) + 1,
      };
    });
    setPreviewError(null);
  };

  useEffect(() => {
    runPreview();
    return () => {
      setPreview((prev) => {
        prev?.dispose();
        return null;
      });
    };
    // Initial preview boot once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const applyTemplate = (templateId: string) => {
    const tpl = SDK_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return;
    setAppId(`dev.local.${tpl.id.replace(/[^a-z0-9-]/g, '-')}`);
    setAppName(tpl.name);
    setShortName(tpl.name.slice(0, 14));
    setVersion('1.0.0');
    setDescription(tpl.description);
    setCategory(tpl.category);
    setPermissions([...tpl.permissions]);
    setSvgIcon(tpl.svgIcon);
    setHtml(tpl.source.html);
    setCss(tpl.source.css);
    setJs(tpl.source.js);
    setProjectSlug(tpl.id);
    setStudioStatus(`Loaded template: ${tpl.name}`);
  };

  const handleSaveProject = async () => {
    if (!draftValidation.ok) {
      setStudioStatus(draftValidation.error);
      return;
    }
    const slug = projectSlug.trim().replace(/[^a-zA-Z0-9._-]/g, '-') || 'project';
    const baseDir = `/home/Projects/${slug}`;
    await sdk.fs.mkdir(baseDir, { recursive: true });
    await sdk.fs.writeFile(
      `${baseDir}/manifest.json`,
      JSON.stringify(draftValidation.manifest, null, 2),
      'application/json',
    );
    await sdk.fs.writeFile(`${baseDir}/index.html`, html, 'text/html');
    await sdk.fs.writeFile(`${baseDir}/styles.css`, css, 'text/css');
    await sdk.fs.writeFile(`${baseDir}/app.js`, js, 'application/javascript');
    setStudioStatus(`Saved project to ${baseDir}`);
  };

  const openLoadProjectModal = async () => {
    try {
      await sdk.fs.mkdir('/home/Projects', { recursive: true });
      const entries = await sdk.fs.readdir('/home/Projects');
      setSavedProjects(entries.filter((e) => e.kind === 'directory').map((e) => e.name));
    } catch {
      setSavedProjects([]);
    }
    setLoadModalOpen(true);
  };

  const handleLoadProject = async (slug: string) => {
    const base = `/home/Projects/${slug}`;
    const rawManifest = JSON.parse(await sdk.fs.readText(`${base}/manifest.json`)) as AppManifest;
    setAppId(rawManifest.id);
    setAppName(rawManifest.name);
    setShortName(rawManifest.shortName);
    setVersion(rawManifest.version);
    setDescription(rawManifest.description);
    setCategory(rawManifest.category);
    setAppClass(rawManifest.class === 'community' ? 'community' : 'private');
    setPermissions([...rawManifest.permissions]);
    setNetworkOriginsText((rawManifest.networkAllowlist || []).join('\n'));
    if (rawManifest.icon.kind === 'svg') setSvgIcon(rawManifest.icon.svg);
    setHtml(await sdk.fs.readText(`${base}/index.html`).catch(() => ''));
    setCss(await sdk.fs.readText(`${base}/styles.css`).catch(() => ''));
    setJs(await sdk.fs.readText(`${base}/app.js`).catch(() => ''));
    setProjectSlug(slug);
    setLoadModalOpen(false);
    setStudioStatus(`Loaded project from ${base}`);
  };

  const handleInstallLocally = async () => {
    if (!draftValidation.ok) {
      setStudioStatus(draftValidation.error);
      return;
    }
    const existing = Boolean(registryState[draftValidation.manifest.id]);
    if (existing && sdk.system?.updatePackage) {
      await sdk.system.updatePackage(
        draftValidation.manifest.id,
        draftValidation.manifest,
        draftValidation.source,
      );
    } else if (sdk.system?.installPackage) {
      await sdk.system.installPackage(draftValidation.manifest, draftValidation.source);
    }
    setStudioStatus(`Installed ${draftValidation.manifest.name} (${draftValidation.manifest.id}) locally.`);
    await sdk.notifications.send({
      title: `Installed ${draftValidation.manifest.name}`,
      body: 'Launch it from Application Launcher to run inside its desktop window.',
    });
  };

  const handleExportPackage = async () => {
    if (!draftValidation.ok) {
      setStudioStatus(draftValidation.error);
      return;
    }
    const serialized = await serializeAppPackage(draftValidation.manifest, draftValidation.source);
    const filename = `${draftValidation.manifest.id}-${draftValidation.manifest.version}.tbapp`;
    const slug = projectSlug.trim().replace(/[^a-zA-Z0-9._-]/g, '-') || 'project';
    const outPath = `/home/Projects/${slug}/${filename}`;
    await sdk.fs.mkdir(`/home/Projects/${slug}`, { recursive: true });
    await sdk.fs.writeFile(outPath, serialized, 'application/json');
    downloadTextFile(filename, serialized);
    setStudioStatus(`Exported package to ${outPath}`);
  };

  const canPublish = sdk.system?.entitlements?.can('dev.publish') || false;

  const filteredLogs = logs.filter((l) => consoleFilter === 'all' || l.level === consoleFilter);

  const filteredDocs = useMemo(() => {
    const q = docsQuery.trim().toLowerCase();
    if (!q) return SDK_DOCS;
    return SDK_DOCS.map((ns) => ({
      ...ns,
      methods: ns.methods.filter(
        (m) =>
          ns.namespace.toLowerCase().includes(q) ||
          m.signature.toLowerCase().includes(q) ||
          m.description.toLowerCase().includes(q),
      ),
    })).filter((ns) => ns.methods.length > 0);
  }, [docsQuery]);

  return (
    <div className="tb-app">
      <div className="tb-app-toolbar">
        <select
          aria-label="Starter template"
          onChange={(e) => {
            if (e.target.value) applyTemplate(e.target.value);
          }}
          defaultValue={initialTemplate.id}
          style={{
            height: 26,
            border: '1px solid var(--tb-border)',
            borderRadius: 'var(--tb-radius-sm)',
            background: 'var(--tb-surface)',
            color: 'var(--tb-text)',
            paddingInline: 6,
            fontSize: 12,
          }}
        >
          {SDK_TEMPLATES.map((tpl) => (
            <option key={tpl.id} value={tpl.id}>
              Template: {tpl.name}
            </option>
          ))}
        </select>

        <Input
          aria-label="Project folder slug"
          value={projectSlug}
          onChange={(e) => setProjectSlug(e.target.value)}
          style={{ width: 130, height: 26 }}
        />
        <Button size="sm" onClick={() => void handleSaveProject()}>
          Save Project
        </Button>
        <Button size="sm" onClick={() => void openLoadProjectModal()}>
          Open Project
        </Button>
        <Button size="sm" variant="primary" onClick={runPreview} style={{ marginLeft: 'auto' }}>
          Run Preview
        </Button>
      </div>

      <div className="tb-app-split">
        {/* Left pane: Editor + Tabs */}
        <div className="tb-app-main" style={{ borderRight: '1px solid var(--tb-border)' }}>
          <div className="tb-app-tabs" role="tablist" aria-label="Studio workspace tabs">
            {(
              [
                { id: 'html', label: 'HTML' },
                { id: 'css', label: 'CSS' },
                { id: 'js', label: 'JavaScript' },
                { id: 'manifest', label: 'Manifest' },
                { id: 'docs', label: 'SDK Docs' },
                { id: 'publish', label: 'Package & Publish' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                className={`tb-app-tab ${tab === item.id ? 'is-active' : ''}`.trim()}
                onClick={() => setTab(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>

          {tab === 'html' ? (
            <textarea
              aria-label="HTML source editor"
              className="tb-code-textarea"
              spellCheck={false}
              value={html}
              onChange={(e) => setHtml(e.target.value)}
            />
          ) : null}

          {tab === 'css' ? (
            <textarea
              aria-label="CSS source editor"
              className="tb-code-textarea"
              spellCheck={false}
              value={css}
              onChange={(e) => setCss(e.target.value)}
            />
          ) : null}

          {tab === 'js' ? (
            <textarea
              aria-label="JavaScript source editor"
              className="tb-code-textarea"
              spellCheck={false}
              value={js}
              onChange={(e) => setJs(e.target.value)}
            />
          ) : null}

          {tab === 'manifest' ? (
            <div style={{ padding: 14, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <label htmlFor="tb-ds-id" style={{ fontSize: 11, color: 'var(--tb-text-muted)' }}>
                    Application ID
                  </label>
                  <Input id="tb-ds-id" value={appId} onChange={(e) => setAppId(e.target.value)} />
                </div>
                <div>
                  <label htmlFor="tb-ds-ver" style={{ fontSize: 11, color: 'var(--tb-text-muted)' }}>
                    Version (SemVer)
                  </label>
                  <Input id="tb-ds-ver" value={version} onChange={(e) => setVersion(e.target.value)} />
                </div>
                <div>
                  <label htmlFor="tb-ds-name" style={{ fontSize: 11, color: 'var(--tb-text-muted)' }}>
                    Display Name
                  </label>
                  <Input id="tb-ds-name" value={appName} onChange={(e) => setAppName(e.target.value)} />
                </div>
                <div>
                  <label htmlFor="tb-ds-short" style={{ fontSize: 11, color: 'var(--tb-text-muted)' }}>
                    Short Name
                  </label>
                  <Input id="tb-ds-short" value={shortName} onChange={(e) => setShortName(e.target.value)} />
                </div>
                <div>
                  <label htmlFor="tb-ds-class" style={{ fontSize: 11, color: 'var(--tb-text-muted)' }}>
                    Class
                  </label>
                  <select
                    id="tb-ds-class"
                    value={appClass}
                    onChange={(e) => setAppClass(e.target.value as 'private' | 'community')}
                    style={{
                      width: '100%',
                      height: 30,
                      border: '1px solid var(--tb-border)',
                      borderRadius: 'var(--tb-radius-sm)',
                      background: 'var(--tb-surface)',
                      color: 'var(--tb-text)',
                      paddingInline: 8,
                    }}
                  >
                    <option value="private">Private</option>
                    <option value="community">Community</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="tb-ds-cat" style={{ fontSize: 11, color: 'var(--tb-text-muted)' }}>
                    Category
                  </label>
                  <select
                    id="tb-ds-cat"
                    value={category}
                    onChange={(e) => setCategory(e.target.value as AppCategory)}
                    style={{
                      width: '100%',
                      height: 30,
                      border: '1px solid var(--tb-border)',
                      borderRadius: 'var(--tb-radius-sm)',
                      background: 'var(--tb-surface)',
                      color: 'var(--tb-text)',
                      paddingInline: 8,
                    }}
                  >
                    {STUDIO_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="tb-ds-desc" style={{ fontSize: 11, color: 'var(--tb-text-muted)' }}>
                  Description
                </label>
                <Input
                  id="tb-ds-desc"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>

              <div>
                <div style={{ fontSize: 11, color: 'var(--tb-text-muted)', marginBottom: 4 }}>
                  Declared Permissions
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {DEVELOPER_PERMISSIONS.map((perm) => {
                    const checked = permissions.includes(perm);
                    return (
                      <label
                        key={perm}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                          padding: '4px 8px',
                          border: '1px solid var(--tb-border)',
                          borderRadius: 'var(--tb-radius-sm)',
                          background: checked ? 'var(--tb-surface-active)' : 'var(--tb-surface-alt)',
                          fontSize: 11.5,
                          cursor: 'pointer',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            if (e.target.checked) setPermissions((p) => [...p, perm]);
                            else setPermissions((p) => p.filter((x) => x !== perm));
                          }}
                        />
                        <span>{perm}</span>
                        <Badge tone={PERMISSION_META[perm].risk === 'high' ? 'warn' : 'neutral'}>
                          {PERMISSION_META[perm].risk}
                        </Badge>
                      </label>
                    );
                  })}
                </div>
              </div>

              {permissions.includes('network') ? (
                <div>
                  <label htmlFor="tb-ds-net" style={{ fontSize: 11, color: 'var(--tb-text-muted)' }}>
                    Allowed HTTPS Origins (one per line)
                  </label>
                  <textarea
                    id="tb-ds-net"
                    rows={3}
                    className="tb-code-textarea"
                    style={{ border: '1px solid var(--tb-border)', borderRadius: 'var(--tb-radius-sm)' }}
                    value={networkOriginsText}
                    onChange={(e) => setNetworkOriginsText(e.target.value)}
                    placeholder="https://api.example.com"
                  />
                </div>
              ) : null}

              <pre
                style={{
                  margin: 0,
                  padding: 10,
                  border: '1px solid var(--tb-border)',
                  borderRadius: 'var(--tb-radius-sm)',
                  background: 'var(--tb-surface-alt)',
                  fontFamily: 'var(--tb-font-mono)',
                  fontSize: 11,
                  overflow: 'auto',
                }}
              >
                {draftValidation.ok
                  ? JSON.stringify(draftValidation.manifest, null, 2)
                  : `Validation Error: ${draftValidation.error}`}
              </pre>
            </div>
          ) : null}

          {tab === 'docs' ? (
            <div style={{ padding: 14, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <Input
                placeholder="Search SDK methods..."
                aria-label="Search SDK docs"
                value={docsQuery}
                onChange={(e) => setDocsQuery(e.target.value)}
              />
              {filteredDocs.map((ns) => (
                <div key={ns.namespace} className="tb-settings-card">
                  <div style={{ fontWeight: 600 }}>{ns.namespace}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--tb-text-secondary)' }}>{ns.summary}</div>
                  {ns.methods.map((m) => (
                    <div
                      key={m.signature}
                      style={{
                        borderTop: '1px solid var(--tb-border-subtle)',
                        paddingTop: 6,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 4,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <code style={{ fontFamily: 'var(--tb-font-mono)', fontSize: 11.5 }}>{m.signature}</code>
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                          {m.permission ? <Badge>{m.permission}</Badge> : null}
                          <Button size="sm" onClick={() => void sdk.clipboard.writeText(m.example)}>
                            Copy
                          </Button>
                        </div>
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--tb-text-muted)' }}>{m.description}</div>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          ) : null}

          {tab === 'publish' ? (
            <div style={{ padding: 16, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="tb-settings-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong>Package Verification</strong>
                  <Badge tone={draftValidation.ok ? 'ok' : 'danger'}>
                    {draftValidation.ok ? 'Valid Bundle' : 'Validation Error'}
                  </Badge>
                </div>
                {!draftValidation.ok ? (
                  <div style={{ color: 'var(--tb-danger)', fontSize: 12 }}>{draftValidation.error}</div>
                ) : null}
                <div style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>
                  Bundle Size: {formatBytes(draftValidation.totalBytes)} / {formatBytes(MAX_SOURCE_BYTES)}
                </div>
                <div className="tb-meter">
                  <div
                    className="tb-meter-fill"
                    style={{
                      width: `${Math.min(100, Math.round((draftValidation.totalBytes / MAX_SOURCE_BYTES) * 100))}%`,
                    }}
                  />
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <Button
                    variant="primary"
                    disabled={!draftValidation.ok}
                    onClick={() => void handleInstallLocally()}
                  >
                    Install Locally
                  </Button>
                  <Button
                    disabled={!draftValidation.ok}
                    onClick={() => void handleExportPackage()}
                  >
                    Export .tbapp
                  </Button>
                </div>
              </div>

              <div className="tb-settings-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong>Marketplace Publishing</strong>
                  <Badge tone={canPublish ? 'ok' : 'warn'}>
                    {canPublish ? 'Developer Account Active' : 'Developer Account Required'}
                  </Badge>
                </div>
                {canPublish ? (
                  <>
                    <Input
                      placeholder="Release changelog summary..."
                      aria-label="Release changelog"
                      value={changelog}
                      onChange={(e) => setChangelog(e.target.value)}
                    />
                    <div>
                      <Button
                        variant="primary"
                        disabled={!draftValidation.ok}
                        onClick={() => {
                          if (!draftValidation.ok || !sdk.system?.marketplace) return;
                          sdk.system.marketplace.publishListing(
                            draftValidation.manifest,
                            draftValidation.source,
                            { changelog, pricing: { model: 'free' } },
                          );
                          setStudioStatus(`Published ${draftValidation.manifest.name} to Marketplace.`);
                        }}
                      >
                        Publish to Marketplace
                      </Button>
                    </div>
                  </>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ fontSize: 12, color: 'var(--tb-text-secondary)' }}>
                      Local development, testing, and .tbapp packaging are available to all users.
                      Public Marketplace distribution requires a verified Toolbox Developer Account
                      {' '}(status: {entitlements.developer.subscriptionStatus}).
                    </div>
                    <div>
                      <Button
                        size="sm"
                        onClick={() =>
                          void sdk.system?.launchApp?.('com.toolbox.settings', {
                            section: 'account',
                          })
                        }
                      >
                        Open Account Settings
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </div>

        {/* Right pane: Live Sandbox Preview + Debugging Console */}
        <div className="tb-app-main" style={{ width: '44%', flex: 'none' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '6px 10px',
              borderBottom: '1px solid var(--tb-border)',
              background: 'var(--tb-surface-alt)',
              fontSize: 11.5,
            }}
          >
            <span style={{ fontWeight: 600 }}>Live Sandbox Preview</span>
            <Badge>{preview ? preview.manifest.id : 'Idle'}</Badge>
          </div>

          <div style={{ flex: 1, minHeight: 0, position: 'relative' }}>
            {previewError ? (
              <div className="tb-app-empty">
                <Icon name="alert" size={20} />
                <div>{previewError}</div>
              </div>
            ) : preview ? (
              <SandboxFrame
                manifest={preview.manifest}
                source={preview.source}
                bridge={preview.bridge}
                instanceId={`studio-preview-${preview.reloadKey}`}
                reloadKey={preview.reloadKey}
                theme={theme}
              />
            ) : null}
          </div>

          <div className="tb-console" aria-label="Debugging console">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                padding: '4px 10px',
                borderBottom: '1px solid var(--tb-border)',
                fontSize: 11,
              }}
            >
              <strong>Console</strong>
              {(['all', 'info', 'warn', 'error'] as const).map((lvl) => (
                <Button
                  key={lvl}
                  size="sm"
                  variant={consoleFilter === lvl ? 'primary' : 'ghost'}
                  onClick={() => setConsoleFilter(lvl)}
                >
                  {lvl}
                </Button>
              ))}
              <Button
                size="sm"
                variant="ghost"
                style={{ marginLeft: 'auto' }}
                onClick={() => preview?.bridge.logsStore.setState([])}
              >
                Clear
              </Button>
            </div>
            <div className="tb-console-body">
              {filteredLogs.length === 0 ? (
                <div style={{ color: 'var(--tb-text-muted)' }}>Console output appears here.</div>
              ) : (
                filteredLogs.map((entry) => (
                  <div key={entry.id} className="tb-console-line">
                    <Badge tone={entry.level === 'error' ? 'danger' : entry.level === 'warn' ? 'warn' : 'neutral'}>
                      {entry.level}
                    </Badge>
                    <span>{entry.message}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="tb-app-statusbar">
        <span>{studioStatus || (draftValidation.ok ? `Draft valid: ${draftValidation.manifest.id}` : draftValidation.error)}</span>
        <span>
          {formatBytes(draftValidation.totalBytes)} / {formatBytes(MAX_SOURCE_BYTES)}
        </span>
      </div>

      <Dialog open={loadModalOpen} title="Open Project from /home/Projects" onClose={() => setLoadModalOpen(false)}>
        <div className="tb-app-list">
          {savedProjects.length === 0 ? (
            <div style={{ color: 'var(--tb-text-muted)' }}>No saved projects in /home/Projects yet.</div>
          ) : (
            savedProjects.map((slug) => (
              <button
                key={slug}
                type="button"
                className="tb-app-list-item"
                onClick={() => void handleLoadProject(slug)}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Icon name="folder" size={14} />
                  {slug}
                </span>
              </button>
            ))
          )}
        </div>
      </Dialog>
    </div>
  );
}
