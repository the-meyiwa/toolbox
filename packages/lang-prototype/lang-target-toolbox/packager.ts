import type { AppMetaDecl } from '../lang-core/ast';
import { checkProgram, type SemanticModel } from '../lang-core/checker';
import type { Diagnostic } from '../lang-core/diagnostics';
import { parse } from '../lang-core/parser';
import { emitJavaScript } from '../lang-codegen-js/emitter';
import type { SourceMapV3 } from '../lang-codegen-js/sourcemap';

export type ToolboxPermission =
  | 'storage'
  | 'notifications'
  | 'clipboard:read'
  | 'clipboard:write'
  | 'fs:read'
  | 'fs:write'
  | 'network'
  | 'intents:send'
  | 'intents:receive'
  | 'window:manage';

const SYSTEM_ONLY = new Set(['system:processes', 'system:apps', 'system:settings']);

const TOOLBOX_DEFAULT_HTML = '<div id="loom-root" class="loom-app"></div>';
const TOOLBOX_DEFAULT_CSS = `html, body { margin: 0; height: 100%; background: var(--tb-surface); color: var(--tb-text); font-family: var(--tb-font-sans); }
.loom-app { padding: 16px; display: flex; flex-direction: column; gap: 12px; box-sizing: border-box; }
.loom-col { display: flex; flex-direction: column; gap: 10px; }
.loom-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.loom-heading { margin: 0; font-size: 16px; font-weight: 600; }
.loom-text { margin: 0; font-size: 13px; color: var(--tb-text-secondary); }
.loom-card { padding: 10px 12px; border: 1px solid var(--tb-border); border-radius: 6px; background: var(--tb-surface-alt); display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.loom-btn { height: 28px; padding: 0 12px; border-radius: 5px; border: 1px solid var(--tb-accent); background: var(--tb-accent); color: var(--tb-accent-fg); font-size: 12px; cursor: pointer; }`;

const DEFAULT_SVG_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 9h8M8 15h5"/></svg>';

function inferToolboxPermissions(
  model: SemanticModel,
  appMeta: AppMetaDecl | undefined,
): {
  permissions: ToolboxPermission[];
  networkAllowlist?: string[];
  diagnostics: Diagnostic[];
} {
  const perms = new Set<ToolboxPermission>();
  const diagnostics: Diagnostic[] = [];
  const rawAllowOrigins = Array.isArray(appMeta?.fields.allow_origins)
    ? appMeta.fields.allow_origins
    : [];

  for (const eff of model.effects) {
    if (eff.modulePath === 'toolbox/storage') {
      perms.add('storage');
    } else if (eff.modulePath === 'toolbox/notifications') {
      perms.add('notifications');
    } else if (eff.modulePath === 'toolbox/window' && eff.member !== 'get_bounds') {
      perms.add('window:manage');
    } else if (eff.modulePath === 'toolbox/clipboard') {
      if (eff.member === 'read') perms.add('clipboard:read');
      if (eff.member === 'write') perms.add('clipboard:write');
    } else if (eff.modulePath === 'toolbox/fs') {
      if (['read_text', 'read_file', 'stat', 'exists', 'readdir'].includes(eff.member)) {
        perms.add('fs:read');
      } else {
        perms.add('fs:write');
      }
    } else if (eff.modulePath === 'toolbox/intents') {
      if (eff.member === 'on_handle') perms.add('intents:receive');
      else perms.add('intents:send');
    } else if (eff.modulePath === 'toolbox/net') {
      perms.add('network');
      if (rawAllowOrigins.length === 0) {
        diagnostics.push({
          code: 'E401',
          severity: 'error',
          message: 'Network request requires an explicit origin allowlist.',
          span: eff.span,
          why: 'Toolbox requires every HTTPS origin accessed via `toolbox/net` to be listed in `networkAllowlist`.',
          hint: 'Add `allow_origins: ["https://..."]` to your `app { ... }` block.',
        });
      } else if (eff.firstStringArg) {
        try {
          const parsed = new URL(eff.firstStringArg);
          if (parsed.protocol !== 'https:' || !rawAllowOrigins.includes(parsed.origin)) {
            diagnostics.push({
              code: 'E402',
              severity: 'error',
              message: `Origin "${parsed.origin}" is not listed in \`allow_origins\`.`,
              span: eff.span,
              hint: `Add "${parsed.origin}" to \`allow_origins\` in your \`app { ... }\` block.`,
            });
          }
        } catch {
          /* dynamic URL checked at runtime by HostBridge */
        }
      }
    }
  }

  // Reject any attempt to declare system-only permissions
  const extraPerms = Array.isArray(appMeta?.fields.extra_permissions)
    ? appMeta.fields.extra_permissions
    : [];
  for (const p of extraPerms) {
    if (SYSTEM_ONLY.has(p)) {
      diagnostics.push({
        code: 'E403',
        severity: 'error',
        message: `Permission "${p}" is restricted to built-in System Applications.`,
        span: appMeta!.span,
        why: 'Compiled applications cannot bypass Toolbox privilege boundaries.',
      });
    } else {
      perms.add(p as ToolboxPermission);
    }
  }

  let networkAllowlist: string[] | undefined;
  if (perms.has('network') && rawAllowOrigins.length > 0) {
    networkAllowlist = [];
    for (const origin of rawAllowOrigins) {
      try {
        const u = new URL(origin);
        if (u.protocol !== 'https:') throw new Error('https required');
        networkAllowlist.push(u.origin);
      } catch {
        diagnostics.push({
          code: 'E401',
          severity: 'error',
          message: `Invalid HTTPS origin "${origin}" in \`allow_origins\`.`,
          span: appMeta!.span,
        });
      }
    }
  }

  return {
    permissions: [...perms].sort(),
    networkAllowlist,
    diagnostics,
  };
}

function buildToolboxSdkRuntimeShim(imports: Map<string, string>): string {
  const parts: string[] = [];
  const used = new Set(imports.values());

  if (used.has('toolbox/storage')) {
    parts.push(`const storage = {
  async get(key) { try { const v = await Toolbox.storage.get(key); return __ok(v === null || v === undefined ? __none : __some(v)); } catch (e) { return __err(e && e.message ? e.message : String(e)); } },
  async set(key, value) { try { await Toolbox.storage.set(key, value); return __ok(undefined); } catch (e) { return __err(e && e.message ? e.message : String(e)); } },
  async remove(key) { try { await Toolbox.storage.remove(key); return __ok(undefined); } catch (e) { return __err(e && e.message ? e.message : String(e)); } },
  async keys() { try { return __ok(await Toolbox.storage.keys()); } catch (e) { return __err(e && e.message ? e.message : String(e)); } },
};`);
  }
  if (used.has('toolbox/notifications')) {
    parts.push(`const notifications = {
  async send(title, body, level) { try { await Toolbox.notifications.send({ title: String(title), body: body != null ? String(body) : undefined, level: level || "info" }); return __ok(undefined); } catch (e) { return __err(e && e.message ? e.message : String(e)); } },
};`);
  }
  if (used.has('toolbox/window')) {
    parts.push(`const window = {
  async set_title(title) { try { await Toolbox.window.setTitle(String(title)); return __ok(undefined); } catch (e) { return __err(e && e.message ? e.message : String(e)); } },
  async set_badge(badge) { try { await Toolbox.window.setBadge(badge); return __ok(undefined); } catch (e) { return __err(e && e.message ? e.message : String(e)); } },
};`);
  }
  if (used.has('toolbox/clipboard')) {
    parts.push(`const clipboard = {
  async read() { try { return __ok(await Toolbox.clipboard.readText()); } catch (e) { return __err(e && e.message ? e.message : String(e)); } },
  async write(text) { try { await Toolbox.clipboard.writeText(String(text)); return __ok(undefined); } catch (e) { return __err(e && e.message ? e.message : String(e)); } },
};`);
  }
  if (used.has('toolbox/net')) {
    parts.push(`const net = {
  async get(url) { try { return __ok(await Toolbox.net.fetch(String(url), { method: "GET" })); } catch (e) { return __err(e && e.message ? e.message : String(e)); } },
};`);
  }
  if (used.has('toolbox/fs')) {
    parts.push(`const fs = {
  async read_text(path) { try { return __ok(await Toolbox.fs.readText(String(path))); } catch (e) { return __err(e && e.message ? e.message : String(e)); } },
  async write_text(path, text) { try { await Toolbox.fs.writeFile(String(path), String(text), "text/plain"); return __ok(undefined); } catch (e) { return __err(e && e.message ? e.message : String(e)); } },
};`);
  }
  if (used.has('toolbox/ui')) {
    parts.push(`const ui = {
  column(children) { const el = document.createElement("div"); el.className = "loom-col"; for (const c of children) if (c) el.appendChild(c); return el; },
  row(children) { const el = document.createElement("div"); el.className = "loom-row"; for (const c of children) if (c) el.appendChild(c); return el; },
  heading(text) { const el = document.createElement("h1"); el.className = "loom-heading"; el.textContent = String(text); return el; },
  text(text) { const el = document.createElement("p"); el.className = "loom-text"; el.textContent = String(text); return el; },
  card(children) { const el = document.createElement("div"); el.className = "loom-card"; for (const c of children) if (c) el.appendChild(c); return el; },
  button(label, onClick) { const el = document.createElement("button"); el.type = "button"; el.className = "loom-btn"; el.textContent = String(label); el.addEventListener("click", onClick); return el; },
  mount(node) { const root = typeof document !== "undefined" ? document.getElementById("loom-root") : null; if (root) { root.replaceChildren(node); } return node; },
};`);
  }
  return parts.join('\n');
}

async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export interface CompiledToolboxApp {
  ok: boolean;
  diagnostics: Diagnostic[];
  inferredPermissions: ToolboxPermission[];
  manifest?: Record<string, unknown>;
  source?: { html: string; css: string; js: string };
  sourceMap?: SourceMapV3;
  tbappJson?: string;
  integrity?: string;
}

export async function compileToToolboxPackage(
  loomSource: string,
  file = 'main.loom',
): Promise<CompiledToolboxApp> {
  const parsed = parse(loomSource, file);
  const model = checkProgram(parsed.program);
  const appMeta = parsed.program.declarations.find(
    (d): d is AppMetaDecl => d.kind === 'AppMetaDecl',
  );
  const inferred = inferToolboxPermissions(model, appMeta);

  const diagnostics: Diagnostic[] = [
    ...parsed.diagnostics,
    ...model.diagnostics,
    ...inferred.diagnostics,
  ];

  const appId = typeof appMeta?.fields.id === 'string' ? appMeta.fields.id.trim() : 'dev.loom.app';
  if (appId.startsWith('com.toolbox.')) {
    diagnostics.push({
      code: 'E404',
      severity: 'error',
      message: `Reserved application identifier "${appId}".`,
      span: appMeta?.span ?? parsed.program.span,
      why: 'The `com.toolbox.*` namespace is reserved for built-in System Applications.',
      hint: 'Use a reverse-domain identifier like `dev.local.my-app`.',
    });
  }

  const hasErrors = diagnostics.some((d) => d.severity === 'error');
  if (hasErrors) {
    return {
      ok: false,
      diagnostics,
      inferredPermissions: inferred.permissions,
    };
  }

  const preamble = buildToolboxSdkRuntimeShim(model.imports);
  const codegen = emitJavaScript(parsed.program, model, {
    sourceContent: loomSource,
    runtimePreamble: preamble,
    autoInvokeMain: true,
    onMainCompleteSnippet:
      'if (typeof Toolbox !== "undefined" && Toolbox.lifecycle) Toolbox.lifecycle.ready();',
  });

  const name = typeof appMeta?.fields.name === 'string' ? appMeta.fields.name : 'Loom Application';
  const shortName =
    typeof appMeta?.fields.short_name === 'string' ? appMeta.fields.short_name : name.slice(0, 20);
  const version = typeof appMeta?.fields.version === 'string' ? appMeta.fields.version : '1.0.0';
  const description =
    typeof appMeta?.fields.description === 'string'
      ? appMeta.fields.description
      : 'Compiled Loom application running inside Toolbox.';
  const category =
    typeof appMeta?.fields.category === 'string' ? appMeta.fields.category : 'utilities';
  const developerName =
    typeof appMeta?.fields.developer === 'string' ? appMeta.fields.developer : 'Loom Developer';

  const manifest: Record<string, unknown> = {
    schemaVersion: 1,
    id: appId,
    name,
    shortName,
    version,
    description,
    class: 'private',
    category,
    developer: {
      id: 'loom-local',
      name: developerName,
      verified: false,
    },
    icon: { kind: 'svg', svg: DEFAULT_SVG_ICON },
    runtime: {
      mode: 'sandbox-iframe',
      entry: 'index.html',
      minSdkVersion: '1.0.0',
    },
    window: {
      defaultWidth: 560,
      defaultHeight: 420,
      minWidth: 320,
      minHeight: 240,
      resizable: true,
      maximizable: true,
      singleton: false,
    },
    permissions: inferred.permissions,
    ...(inferred.networkAllowlist ? { networkAllowlist: inferred.networkAllowlist } : {}),
  };

  const source = {
    html: TOOLBOX_DEFAULT_HTML,
    css: TOOLBOX_DEFAULT_CSS,
    js: codegen.js,
  };

  // Canonical SHA-256 matching Toolbox's `src/runtime/packaging.ts` (`toolbox.app.v1`)
  const integrity = await sha256Hex(JSON.stringify({ manifest, source }));
  const tbappEnvelope = {
    format: 'toolbox.app.v1',
    exportedAt: '2026-01-01T00:00:00.000Z',
    integrity,
    manifest: {
      ...manifest,
      distribution: {
        packageHash: integrity,
      },
    },
    source,
  };

  return {
    ok: true,
    diagnostics,
    inferredPermissions: inferred.permissions,
    manifest,
    source,
    sourceMap: codegen.sourceMap,
    tbappJson: JSON.stringify(tbappEnvelope, null, 2),
    integrity,
  };
}
