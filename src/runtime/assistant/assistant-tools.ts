import type {
  DockPosition,
  DockSize,
  ThemePreference,
  TypographyPreset,
  WallpaperPreset,
} from '@kernel/settings/settings-service';
import { isValidWallpaperPreset } from '@kernel/settings/wallpapers';
import type { ToolboxSDK } from '@sdk/types';
import { sanitizeSvg } from '../../../legacy-toolbox/js/lib/svg-sanitize.js';
import type { AssistantToolDefinition } from './assistant-client';

const MAX_READ_CHARS = 16_000;

export interface ToolExecutionOutcome {
  ok: boolean;
  data?: unknown;
  error?: string;
  summary: string;
  card?: AssistantInlineCard;
}

export type AssistantInlineCard =
  | {
      kind: 'svg-illustration';
      title: string;
      caption?: string;
      svg: string;
    }
  | {
      kind: 'chart';
      title: string;
      chartType: 'bar' | 'line' | 'pie' | 'area' | 'scatter';
      labels: string[];
      series: Array<{ name: string; values: number[]; color?: string }>;
      unit?: string;
      caption?: string;
    }
  | {
      kind: 'html-preview';
      title: string;
      html: string;
      css?: string;
      js?: string;
      height?: number;
      caption?: string;
    }
  | {
      kind: 'task-plan';
      title: string;
      steps: Array<{ label: string; status: 'pending' | 'in_progress' | 'done'; note?: string }>;
    }
  | {
      kind: 'store-results';
      query: string;
      items: Array<{
        appId: string;
        name: string;
        description: string;
        category: string;
        developer: string;
        version: string;
      }>;
    }
  | {
      kind: 'file-results';
      scope: 'local' | 'linux';
      query: string;
      items: Array<{ path: string; name: string; kind: string; size: number }>;
    }
  | {
      kind: 'linux-exec';
      command: string;
      cwd: string;
      exitCode: number;
      stdout: string;
      stderr: string;
      durationMs: number;
    }
  | {
      kind: 'desktop-state';
      workspaceName: string;
      openWindows: Array<{ id: string; appId: string; title: string }>;
      theme: string;
      linuxAvailable: boolean;
      linuxAuthorized: boolean;
    };

const CONFIRMATION_REQUIRED_TOOLS = new Set(['linux_exec', 'write_file', 'close_app']);

export function isToolConfirmationRequired(toolName: string): boolean {
  return CONFIRMATION_REQUIRED_TOOLS.has(toolName);
}

export const ASSISTANT_TOOL_DEFINITIONS: AssistantToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'get_desktop_state',
      description:
        'Inspect current Toolbox desktop state including active workspace, open windows, appearance settings, and Remote Linux availability.',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_installed_apps',
      description: 'List installed Toolbox applications (system, community/Store, and private) with IDs, classes, and enabled state.',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_store',
      description: 'Search applications available in the Toolbox Store.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Optional search term for Store app name, description, or developer.' },
          category: { type: 'string', description: 'Optional category filter or "all".' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'launch_app',
      description: 'Launch an installed Toolbox application by appId (e.g. "com.toolbox.code") or name (e.g. "Terminal").',
      parameters: {
        type: 'object',
        properties: {
          app: { type: 'string', description: 'Application ID, shortName, or name.' },
          filePath: { type: 'string', description: 'Optional file path to pass when opening an editor/viewer.' },
        },
        required: ['app'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'close_app',
      description: 'Close a running application instance or open window. Requires user confirmation.',
      parameters: {
        type: 'object',
        properties: {
          target: { type: 'string', description: 'Instance ID, window ID, app ID, or app name to close.' },
        },
        required: ['target'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'switch_workspace',
      description: 'Switch the active virtual workspace by workspace ID or name (e.g. "Main").',
      parameters: {
        type: 'object',
        properties: {
          workspace: { type: 'string', description: 'Workspace ID or name.' },
        },
        required: ['workspace'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_files',
      description:
        'Search files and directories in the user Virtual Filesystem (local) or Remote Linux workspace (linux). Subject to granted permissions.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Substring to match against file/folder name or path.' },
          rootPath: { type: 'string', description: 'Starting path (defaults to "/home" for local VFS or "" for linux).' },
          scope: { type: 'string', enum: ['local', 'linux'], description: 'Target filesystem scope.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: 'Read UTF-8 text content of a permitted file in local VFS or Remote Linux workspace.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'File path (e.g. "/home/Documents/Welcome.md" or "demo_proj/main.py").' },
          scope: { type: 'string', enum: ['local', 'linux'], description: 'Filesystem scope (defaults to "local").' },
        },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'write_file',
      description: 'Write or overwrite a file in local VFS or Remote Linux workspace. Requires user confirmation.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Target file path.' },
          content: { type: 'string', description: 'Text content to write.' },
          scope: { type: 'string', enum: ['local', 'linux'], description: 'Filesystem scope (defaults to "local").' },
        },
        required: ['path', 'content'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_directory',
      description: 'Create a directory in local VFS or Remote Linux workspace.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Directory path to create.' },
          scope: { type: 'string', enum: ['local', 'linux'], description: 'Filesystem scope (defaults to "local").' },
        },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'open_file_in_app',
      description: 'Open an existing file in its associated Toolbox application (e.g. Code Editor, Text Editor, File Manager).',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Path to the file to open.' },
          appId: { type: 'string', description: 'Optional preferred app ID (e.g. "com.toolbox.code").' },
          scope: { type: 'string', enum: ['local', 'linux'], description: 'Filesystem scope (defaults to "local").' },
        },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_setting',
      description: 'Update a permitted Toolbox appearance or desktop preference.',
      parameters: {
        type: 'object',
        properties: {
          setting: {
            type: 'string',
            enum: [
              'theme',
              'typography',
              'manualTilingEnabled',
              'wallpaper',
              'showDesktopIcons',
              'clock24h',
              'reduceMotion',
              'dockPosition',
              'dockSize',
            ],
            description: 'Setting key to update.',
          },
          value: {
            description: 'New setting value (boolean or string enum matching the setting).',
          },
        },
        required: ['setting', 'value'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'linux_exec',
      description:
        'Execute a shell command inside the user Remote Linux workspace (Bash, Python, Node, Git). Requires explicit user approval.',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: 'Shell command to execute.' },
          cwd: { type: 'string', description: 'Optional relative working directory inside the Linux workspace.' },
          timeoutMs: { type: 'number', description: 'Optional timeout in milliseconds (default 15000, max 60000).' },
        },
        required: ['command'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'draw_illustration',
      description:
        'Draw a crisp custom SVG diagram, illustration, architecture graphic, flowchart, anatomy/technical sketch, or visual explanation directly inline in the response. Always include an explicit viewBox (e.g. "0 0 640 380") and clean readable typography.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Short descriptive title for the illustration.' },
          svg: {
            type: 'string',
            description: 'Complete self-contained <svg viewBox="...">...</svg> markup with clear colors, shapes, and labels.',
          },
          caption: { type: 'string', description: 'Optional short caption or legend below the drawing.' },
        },
        required: ['title', 'svg'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'render_chart',
      description:
        'Render an interactive visual chart (bar, line, area, pie, or scatter) inline in the response for numerical data, trends, or comparisons.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Chart title.' },
          chartType: { type: 'string', enum: ['bar', 'line', 'area', 'pie', 'scatter'] },
          labels: {
            type: 'array',
            items: { type: 'string' },
            description: 'Category or x-axis labels.',
          },
          series: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                values: { type: 'array', items: { type: 'number' } },
                color: { type: 'string' },
              },
              required: ['name', 'values'],
            },
            description: 'One or more numeric data series.',
          },
          unit: { type: 'string', description: 'Optional value unit suffix (e.g. "ms", "%", "$").' },
          caption: { type: 'string', description: 'Optional takeaway note.' },
        },
        required: ['title', 'chartType', 'labels', 'series'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'render_html_preview',
      description:
        'Render an interactive live HTML/CSS/JS widget, simulator, calculator, canvas animation, or UI prototype directly inside the response in a sandboxed frame.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Short title for the interactive preview.' },
          html: { type: 'string', description: 'HTML body markup for the interactive widget.' },
          css: { type: 'string', description: 'Optional CSS styles.' },
          js: { type: 'string', description: 'Optional JavaScript code.' },
          height: { type: 'number', description: 'Optional iframe height in pixels (200-560, default 320).' },
          caption: { type: 'string', description: 'Optional note explaining how to interact with it.' },
        },
        required: ['title', 'html'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_task_plan',
      description:
        'Display a structured task checklist with progress bar inline in the response for multi-step plans or workflows.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Plan title.' },
          steps: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                label: { type: 'string' },
                status: { type: 'string', enum: ['pending', 'in_progress', 'done'] },
                note: { type: 'string' },
              },
              required: ['label', 'status'],
            },
          },
        },
        required: ['title', 'steps'],
      },
    },
  },
];

export function buildSystemPrompt(sdk: ToolboxSDK): string {
  const settings = sdk.system?.settings?.store.getState();
  const activeWs = sdk.system?.workspaces?.getActiveWorkspace();
  const wsList = sdk.system?.workspaces?.store.getState().workspaces ?? [];
  const procs = sdk.system?.processes?.list() ?? [];
  const apps = Object.values(sdk.system?.registry?.store.getState() ?? {})
    .filter((a) => a.enabled)
    .map((a) => `${a.manifest.name} (${a.manifest.id})`)
    .sort();

  const lines = [
    'You are the Toolbox System Assistant inside Toolbox: Rebirth, a modular desktop computing environment.',
    'Use the provided tools to inspect real files, windows, settings, Store apps, and Remote Linux workspaces before answering.',
    'Never fabricate command outputs, file contents, or tool results. If a tool fails, is denied by the user, or lacks permissions, state the exact reason honestly.',
    'Format responses in clean, readable prose and structured Markdown (headings, tables, lists, code fences, LaTeX math with $...$ / $$...$$). Avoid decorative emoji spam or raw HTML entities.',
    'When a visual, diagram, chart, or interactive widget will make your answer dramatically clearer—or when the user asks you to draw, plot, or build a quick interactive demo—call draw_illustration, render_chart, render_html_preview, or create_task_plan so it renders live directly inside your response.',
    'Note that Toolbox calls its app catalogue "Store" (never "Marketplace").',
    `Current workspace: ${activeWs ? `${activeWs.name} (${activeWs.id})` : 'unknown'} | All workspaces: ${wsList.map((w) => w.name).join(', ') || 'Main'}`,
    `Open processes (${procs.length}): ${procs.map((p) => `${p.appName} [${p.status}]`).join(', ') || 'none'}`,
    `Appearance: theme=${settings?.theme ?? 'system'}, typography=${settings?.typography ?? 'geist'}, manualTiling=${String(Boolean(settings?.manualTilingEnabled))}`,
    `Installed enabled apps (${apps.length}): ${apps.slice(0, 60).join(', ')}${apps.length > 60 ? `, and ${apps.length - 60} more Store tools` : ''}`,
  ];
  return lines.join('\n');
}

function parseArgs(rawArgs: string): Record<string, unknown> {
  if (!rawArgs || !rawArgs.trim()) return {};
  try {
    const parsed = JSON.parse(rawArgs);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    throw new Error('Tool received malformed JSON arguments.');
  }
}

export async function executeAssistantTool(
  sdk: ToolboxSDK,
  name: string,
  rawArgs: string,
): Promise<ToolExecutionOutcome> {
  let args: Record<string, unknown>;
  try {
    args = parseArgs(rawArgs);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Invalid tool arguments.';
    return { ok: false, error: msg, summary: msg };
  }

  try {
    switch (name) {
      case 'get_desktop_state': {
        const settings = sdk.system?.settings?.store.getState();
        const resolvedTheme = sdk.theme.get();
        const wsState = sdk.system?.workspaces?.store.getState();
        const winState = sdk.system?.windows?.store.getState();
        const procs = sdk.system?.processes?.list() ?? [];
        const linuxCaps = sdk.system?.execution?.linux
          ? await sdk.system.execution.linux.getCapabilities().catch(() => null)
          : null;
        const data = {
          activeWorkspaceId: wsState?.activeWorkspaceId ?? null,
          workspaces: (wsState?.workspaces ?? []).map((w) => ({ id: w.id, name: w.name })),
          openWindows: Object.values(winState?.windows ?? {}).map((w) => ({
            id: w.id,
            appId: w.appId,
            title: w.title,
            state: w.state,
            workspaceId: w.workspaceId,
          })),
          processes: procs.map((p) => ({
            instanceId: p.instanceId,
            appId: p.appId,
            appName: p.appName,
            status: p.status,
          })),
          appearance: settings
            ? {
                theme: settings.theme,
                resolvedTheme,
                typography: settings.typography,
                wallpaper: settings.wallpaper,
                manualTilingEnabled: settings.manualTilingEnabled,
                showDesktopIcons: settings.showDesktopIcons,
              }
            : null,
          remoteLinux: linuxCaps
            ? {
                available: linuxCaps.available,
                authorized: linuxCaps.authorized,
                workerMode: linuxCaps.workerMode,
                activeSessions: linuxCaps.activeSessions,
              }
            : { available: false, authorized: false },
        };
        const activeWsName =
          data.workspaces.find((w) => w.id === data.activeWorkspaceId)?.name ||
          data.activeWorkspaceId ||
          'Main';
        return {
          ok: true,
          data,
          summary: `${data.processes.length} running, workspace ${activeWsName}`,
          card: {
            kind: 'desktop-state',
            workspaceName: activeWsName,
            openWindows: data.openWindows.map((w) => ({ id: w.id, appId: w.appId, title: w.title })),
            theme: `${settings?.theme ?? 'system'} (${resolvedTheme})`,
            linuxAvailable: Boolean(data.remoteLinux.available),
            linuxAuthorized: Boolean(data.remoteLinux.authorized),
          },
        };
      }

      case 'list_installed_apps': {
        const reg = sdk.system?.registry?.store.getState();
        if (!reg) {
          return {
            ok: false,
            error: 'Application registry service is unavailable.',
            summary: 'Registry unavailable',
          };
        }
        const apps = Object.values(reg)
          .map((r) => ({
            id: r.manifest.id,
            name: r.manifest.name,
            class: r.manifest.class,
            category: r.manifest.category,
            version: r.manifest.version,
            enabled: r.enabled,
          }))
          .sort((a, b) => a.name.localeCompare(b.name));
        return {
          ok: true,
          data: apps,
          summary: `${apps.length} installed applications`,
        };
      }

      case 'search_store': {
        const mp = sdk.system?.marketplace;
        if (!mp) {
          return {
            ok: false,
            error: 'Store service is unavailable.',
            summary: 'Store unavailable',
          };
        }
        const query = typeof args.query === 'string' ? args.query : '';
        const category = typeof args.category === 'string' ? args.category : 'all';
        const listings = mp.list({ query, category }).map((l) => ({
          appId: l.appId,
          name: l.manifest.name,
          description: l.manifest.description,
          category: l.manifest.category,
          developer: l.manifest.developer.name,
          version: l.manifest.version,
          pricing: l.pricing,
        }));
        return {
          ok: true,
          data: listings,
          summary: `${listings.length} Store listing${listings.length === 1 ? '' : 's'} matched`,
          card:
            listings.length > 0
              ? {
                  kind: 'store-results',
                  query: query || category,
                  items: listings.slice(0, 8).map((l) => ({
                    appId: l.appId,
                    name: l.name,
                    description: l.description,
                    category: l.category,
                    developer: l.developer,
                    version: l.version,
                  })),
                }
              : undefined,
        };
      }

      case 'launch_app': {
        const target = String(args.app ?? '').trim();
        const filePath = typeof args.filePath === 'string' ? args.filePath.trim() : '';
        if (!target) {
          return { ok: false, error: 'Application name or ID is required.', summary: 'Missing app' };
        }
        const reg = sdk.system?.registry?.store.getState() ?? {};
        const lower = target.toLowerCase();
        const match = Object.values(reg).find(
          (r) =>
            r.enabled &&
            (r.manifest.id.toLowerCase() === lower ||
              r.manifest.shortName.toLowerCase() === lower ||
              r.manifest.name.toLowerCase() === lower ||
              r.manifest.name.toLowerCase().includes(lower)),
        );
        if (!match) {
          return {
            ok: false,
            error: `No enabled installed application matched "${target}".`,
            summary: `Not found: ${target}`,
          };
        }
        if (!sdk.system?.launchApp) {
          return {
            ok: false,
            error: 'Application launch capability is unavailable.',
            summary: 'Launch unavailable',
          };
        }
        const launched = await sdk.system.launchApp(
          match.manifest.id,
          filePath ? { filePath } : undefined,
        );
        return {
          ok: true,
          data: {
            appId: match.manifest.id,
            name: match.manifest.name,
            instanceId: launched.instanceId,
            windowId: launched.windowId,
          },
          summary: `Launched ${match.manifest.name}`,
        };
      }

      case 'close_app': {
        const target = String(args.target ?? '').trim();
        if (!target) {
          return { ok: false, error: 'Target application or window ID is required.', summary: 'Missing target' };
        }
        const lower = target.toLowerCase();
        const procs = sdk.system?.processes?.list() ?? [];
        const matchedProc = procs.find(
          (p) =>
            p.instanceId === target ||
            p.windowId === target ||
            p.appId.toLowerCase() === lower ||
            p.appName.toLowerCase() === lower ||
            p.appName.toLowerCase().includes(lower),
        );
        if (matchedProc && sdk.system?.processes) {
          sdk.system.processes.terminate(matchedProc.instanceId);
          return {
            ok: true,
            data: { closedInstanceId: matchedProc.instanceId, appName: matchedProc.appName },
            summary: `Closed ${matchedProc.appName}`,
          };
        }
        const windows = Object.values(sdk.system?.windows?.store.getState().windows ?? {});
        const matchedWin = windows.find(
          (w) => w.id === target || w.appId.toLowerCase() === lower || w.title.toLowerCase().includes(lower),
        );
        if (matchedWin && sdk.system?.windows) {
          sdk.system.windows.closeWindow(matchedWin.id);
          return {
            ok: true,
            data: { closedWindowId: matchedWin.id, title: matchedWin.title },
            summary: `Closed window ${matchedWin.title}`,
          };
        }
        return {
          ok: false,
          error: `No running application or window matched "${target}".`,
          summary: `Not running: ${target}`,
        };
      }

      case 'switch_workspace': {
        const target = String(args.workspace ?? '').trim();
        const wm = sdk.system?.workspaces;
        if (!wm) {
          return { ok: false, error: 'Workspace manager is unavailable.', summary: 'Workspaces unavailable' };
        }
        const state = wm.store.getState();
        const lower = target.toLowerCase();
        const ws = state.workspaces.find(
          (w) => w.id === target || w.name.toLowerCase() === lower || w.name.toLowerCase().includes(lower),
        );
        if (!ws) {
          return { ok: false, error: `Workspace "${target}" was not found.`, summary: `Not found: ${target}` };
        }
        const ok = wm.switchWorkspace(ws.id);
        return ok
          ? { ok: true, data: { workspaceId: ws.id, name: ws.name }, summary: `Switched to ${ws.name}` }
          : { ok: false, error: `Could not switch to workspace "${ws.name}".`, summary: 'Switch failed' };
      }

      case 'search_files': {
        const scope = args.scope === 'linux' ? 'linux' : 'local';
        const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';

        if (scope === 'linux') {
          const linux = sdk.system?.execution?.linux;
          if (!linux) {
            return { ok: false, error: 'Remote Linux service is unavailable.', summary: 'Linux unavailable' };
          }
          const startDir = typeof args.rootPath === 'string' ? args.rootPath.replace(/^\/+/, '') : '';
          const queue: string[] = [startDir];
          const matches: Array<{ path: string; name: string; kind: string; size: number; updatedAt: number }> = [];
          let visited = 0;
          while (queue.length > 0 && visited < 120 && matches.length < 60) {
            const dir = queue.shift()!;
            visited += 1;
            const entries = await linux.listRemoteFiles(dir);
            for (const entry of entries) {
              if (!query || entry.name.toLowerCase().includes(query) || entry.path.toLowerCase().includes(query)) {
                matches.push(entry);
              }
              if (entry.kind === 'directory' && matches.length < 60) {
                queue.push(entry.path);
              }
            }
          }
          matches.sort((a, b) => b.updatedAt - a.updatedAt);
          return {
            ok: true,
            data: { scope: 'linux', matches },
            summary: `${matches.length} Linux file${matches.length === 1 ? '' : 's'} matched`,
            card:
              matches.length > 0
                ? {
                    kind: 'file-results',
                    scope: 'linux',
                    query: query || startDir || '/',
                    items: matches.slice(0, 10).map((m) => ({
                      path: m.path,
                      name: m.name,
                      kind: m.kind,
                      size: m.size,
                    })),
                  }
                : undefined,
          };
        }

        // Always go through sdk.fs (HostBridge) so fs:read permissions are strictly enforced
        const startDir =
          typeof args.rootPath === 'string' && args.rootPath.trim()
            ? args.rootPath.trim()
            : '/home';
        const queue: string[] = [startDir];
        const matches: Array<{ path: string; name: string; kind: string; size: number; updatedAt: number }> = [];
        let visited = 0;

        while (queue.length > 0 && visited < 200 && matches.length < 60) {
          const dir = queue.shift()!;
          visited += 1;
          const entries = await sdk.fs.readdir(dir);
          for (const entry of entries) {
            if (!query || entry.name.toLowerCase().includes(query) || entry.path.toLowerCase().includes(query)) {
              matches.push({
                path: entry.path,
                name: entry.name,
                kind: entry.kind,
                size: entry.size,
                updatedAt: entry.updatedAt,
              });
            }
            if (entry.kind === 'directory' && matches.length < 60) {
              queue.push(entry.path);
            }
          }
        }
        matches.sort((a, b) => b.updatedAt - a.updatedAt);
        return {
          ok: true,
          data: { scope: 'local', matches },
          summary: `${matches.length} local file${matches.length === 1 ? '' : 's'} matched`,
          card:
            matches.length > 0
              ? {
                  kind: 'file-results',
                  scope: 'local',
                  query: query || startDir,
                  items: matches.slice(0, 10).map((m) => ({
                    path: m.path,
                    name: m.name,
                    kind: m.kind,
                    size: m.size,
                  })),
                }
              : undefined,
        };
      }

      case 'read_file': {
        const filePath = String(args.path ?? '').trim();
        const scope = args.scope === 'linux' ? 'linux' : 'local';
        if (!filePath) {
          return { ok: false, error: 'File path is required.', summary: 'Missing path' };
        }
        let content = '';
        if (scope === 'linux') {
          const linux = sdk.system?.execution?.linux;
          if (!linux) {
            return { ok: false, error: 'Remote Linux service is unavailable.', summary: 'Linux unavailable' };
          }
          content = await linux.readRemoteFile(filePath);
        } else {
          content = await sdk.fs.readText(filePath);
        }
        const truncated = content.length > MAX_READ_CHARS;
        const preview = truncated ? `${content.slice(0, MAX_READ_CHARS)}\n\n[Truncated]` : content;
        return {
          ok: true,
          data: { scope, path: filePath, content: preview, truncated, totalChars: content.length },
          summary: `Read ${filePath} (${content.length} chars)`,
        };
      }

      case 'write_file': {
        const filePath = String(args.path ?? '').trim();
        const content = String(args.content ?? '');
        const scope = args.scope === 'linux' ? 'linux' : 'local';
        if (!filePath) {
          return { ok: false, error: 'Target file path is required.', summary: 'Missing path' };
        }
        if (scope === 'linux') {
          const linux = sdk.system?.execution?.linux;
          if (!linux) {
            return { ok: false, error: 'Remote Linux service is unavailable.', summary: 'Linux unavailable' };
          }
          await linux.writeRemoteFile(filePath, content, 'file');
        } else {
          await sdk.fs.writeFile(filePath, content, 'text/plain; charset=utf-8');
        }
        return {
          ok: true,
          data: { scope, path: filePath, bytes: content.length },
          summary: `Wrote ${filePath}`,
        };
      }

      case 'create_directory': {
        const dirPath = String(args.path ?? '').trim();
        const scope = args.scope === 'linux' ? 'linux' : 'local';
        if (!dirPath) {
          return { ok: false, error: 'Directory path is required.', summary: 'Missing path' };
        }
        if (scope === 'linux') {
          const linux = sdk.system?.execution?.linux;
          if (!linux) {
            return { ok: false, error: 'Remote Linux service is unavailable.', summary: 'Linux unavailable' };
          }
          await linux.writeRemoteFile(dirPath, '', 'directory');
        } else {
          await sdk.fs.mkdir(dirPath, { recursive: true });
        }
        return {
          ok: true,
          data: { scope, path: dirPath },
          summary: `Created directory ${dirPath}`,
        };
      }

      case 'open_file_in_app': {
        const filePath = String(args.path ?? '').trim();
        const appId = typeof args.appId === 'string' && args.appId.trim() ? args.appId.trim() : undefined;
        const scope = args.scope === 'linux' ? 'linux' : 'local';
        if (!filePath) {
          return { ok: false, error: 'File path is required.', summary: 'Missing path' };
        }
        if (scope === 'linux') {
          if (!sdk.system?.launchApp) {
            return { ok: false, error: 'Application launcher capability is unavailable.', summary: 'Launch unavailable' };
          }
          const targetApp = appId || 'com.toolbox.code';
          const opened = await sdk.system.launchApp(targetApp, { filePath, source: 'linux' });
          return {
            ok: true,
            data: { scope, path: filePath, appId: targetApp, ...opened },
            summary: `Opened ${filePath} in ${targetApp}`,
          };
        }
        if (!sdk.system?.openFile) {
          return { ok: false, error: 'File opening capability is unavailable.', summary: 'Open unavailable' };
        }
        const opened = await sdk.system.openFile(filePath, appId);
        return {
          ok: true,
          data: { scope, path: filePath, ...opened },
          summary: `Opened ${filePath}`,
        };
      }

      case 'update_setting': {
        const settings = sdk.system?.settings;
        if (!settings) {
          return { ok: false, error: 'Settings service is unavailable.', summary: 'Settings unavailable' };
        }
        const key = String(args.setting ?? '');
        const val = args.value;
        switch (key) {
          case 'theme':
            if (val !== 'light' && val !== 'dark' && val !== 'system') {
              return { ok: false, error: 'theme must be "light", "dark", or "system".', summary: 'Invalid theme' };
            }
            settings.setTheme(val as ThemePreference);
            break;
          case 'typography':
            if (val !== 'geist' && val !== 'manrope' && val !== 'system') {
              return {
                ok: false,
                error: 'typography must be "geist", "manrope", or "system".',
                summary: 'Invalid typography',
              };
            }
            settings.setTypography(val as TypographyPreset);
            break;
          case 'wallpaper':
            if (val === 'random') {
              settings.randomizeWallpaper();
              break;
            }
            if (typeof val !== 'string' || !isValidWallpaperPreset(val)) {
              return { ok: false, error: 'Invalid wallpaper preset. Use a solid/gradient preset ID or "random".', summary: 'Invalid wallpaper' };
            }
            settings.setWallpaper(val as WallpaperPreset);
            break;
          case 'manualTilingEnabled':
            settings.setManualTilingEnabled(Boolean(val));
            break;
          case 'showDesktopIcons':
            settings.setShowDesktopIcons(Boolean(val));
            break;
          case 'clock24h':
            settings.setClock24h(Boolean(val));
            break;
          case 'reduceMotion':
            settings.setReduceMotion(Boolean(val));
            break;
          case 'dockPosition':
            if (val !== 'bottom' && val !== 'left' && val !== 'right') {
              return { ok: false, error: 'Invalid dockPosition.', summary: 'Invalid dockPosition' };
            }
            settings.setDockPosition(val as DockPosition);
            break;
          case 'dockSize':
            if (val !== 'sm' && val !== 'md' && val !== 'lg') {
              return { ok: false, error: 'Invalid dockSize.', summary: 'Invalid dockSize' };
            }
            settings.setDockSize(val as DockSize);
            break;
          default:
            return { ok: false, error: `Unknown setting "${key}".`, summary: `Unknown setting: ${key}` };
        }
        return {
          ok: true,
          data: { setting: key, value: val },
          summary: `Updated ${key} = ${String(val)}`,
        };
      }

      case 'linux_exec': {
        const command = String(args.command ?? '').trim();
        const cwd = typeof args.cwd === 'string' ? args.cwd.trim() : undefined;
        const timeoutMs = typeof args.timeoutMs === 'number' ? args.timeoutMs : undefined;
        if (!command) {
          return { ok: false, error: 'Command must be a non-empty string.', summary: 'Empty command' };
        }
        const linux = sdk.system?.execution?.linux;
        if (!linux) {
          return { ok: false, error: 'Remote Linux execution provider is unavailable.', summary: 'Linux unavailable' };
        }
        const res = await linux.execWorkspace(command, { cwd, timeoutMs });
        return {
          ok: true,
          data: res,
          summary: `Ran "${command.slice(0, 40)}" (exit ${res.exitCode})`,
          card: {
            kind: 'linux-exec',
            command,
            cwd: res.cwd || cwd || '/workspace',
            exitCode: res.exitCode,
            stdout: res.stdout,
            stderr: res.stderr,
            durationMs: res.durationMs,
          },
        };
      }

      case 'draw_illustration': {
        const title = String(args.title ?? 'Illustration').trim() || 'Illustration';
        const rawSvg = String(args.svg ?? '').trim();
        const caption = typeof args.caption === 'string' ? args.caption.trim() : undefined;
        if (!rawSvg || !rawSvg.includes('<svg')) {
          return {
            ok: false,
            error: 'draw_illustration requires valid <svg>...</svg> markup.',
            summary: 'Invalid SVG',
          };
        }
        const safeSvg = sanitizeSvg(rawSvg);
        if (!safeSvg) {
          return {
            ok: false,
            error: 'SVG markup was rejected by sanitizer.',
            summary: 'Unsafe SVG rejected',
          };
        }
        return {
          ok: true,
          data: { rendered: true, title },
          summary: `Drew "${title}"`,
          card: {
            kind: 'svg-illustration',
            title,
            caption,
            svg: safeSvg,
          },
        };
      }

      case 'render_chart': {
        const title = String(args.title ?? 'Chart').trim() || 'Chart';
        const rawType = String(args.chartType ?? 'bar');
        const chartType = (['bar', 'line', 'area', 'pie', 'scatter'].includes(rawType)
          ? rawType
          : 'bar') as 'bar' | 'line' | 'area' | 'pie' | 'scatter';
        const labels = Array.isArray(args.labels) ? args.labels.map((l) => String(l)) : [];
        const rawSeries = Array.isArray(args.series) ? args.series : [];
        const series = rawSeries
          .map((s) => {
            if (!s || typeof s !== 'object') return null;
            const obj = s as Record<string, unknown>;
            const values = Array.isArray(obj.values)
              ? obj.values.map((v) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0))
              : [];
            return {
              name: String(obj.name ?? 'Series'),
              values,
              color: typeof obj.color === 'string' ? obj.color : undefined,
            };
          })
          .filter((s): s is NonNullable<typeof s> => Boolean(s && s.values.length > 0));
        if (series.length === 0) {
          return { ok: false, error: 'render_chart requires at least one numeric series.', summary: 'No chart data' };
        }
        const unit = typeof args.unit === 'string' ? args.unit : undefined;
        const caption = typeof args.caption === 'string' ? args.caption : undefined;
        return {
          ok: true,
          data: { rendered: true, title, chartType, seriesCount: series.length },
          summary: `Plotted ${chartType} chart "${title}"`,
          card: {
            kind: 'chart',
            title,
            chartType,
            labels,
            series,
            unit,
            caption,
          },
        };
      }

      case 'render_html_preview': {
        const title = String(args.title ?? 'Interactive Preview').trim() || 'Interactive Preview';
        const html = String(args.html ?? '').trim();
        const css = typeof args.css === 'string' ? args.css : undefined;
        const js = typeof args.js === 'string' ? args.js : undefined;
        const height =
          typeof args.height === 'number' && Number.isFinite(args.height)
            ? Math.max(200, Math.min(560, Math.round(args.height)))
            : 320;
        const caption = typeof args.caption === 'string' ? args.caption : undefined;
        if (!html) {
          return { ok: false, error: 'render_html_preview requires HTML content.', summary: 'Missing HTML' };
        }
        return {
          ok: true,
          data: { rendered: true, title },
          summary: `Rendered preview "${title}"`,
          card: {
            kind: 'html-preview',
            title,
            html,
            css,
            js,
            height,
            caption,
          },
        };
      }

      case 'create_task_plan': {
        const title = String(args.title ?? 'Task Plan').trim() || 'Task Plan';
        const rawSteps = Array.isArray(args.steps) ? args.steps : [];
        const steps = rawSteps
          .map((s) => {
            if (!s || typeof s !== 'object') return null;
            const obj = s as Record<string, unknown>;
            const rawStatus = String(obj.status ?? 'pending');
            const status = (
              rawStatus === 'done' || rawStatus === 'in_progress' ? rawStatus : 'pending'
            ) as 'pending' | 'in_progress' | 'done';
            return {
              label: String(obj.label ?? '').trim(),
              status,
              note: typeof obj.note === 'string' ? obj.note : undefined,
            };
          })
          .filter((s): s is NonNullable<typeof s> => Boolean(s && s.label));
        if (steps.length === 0) {
          return { ok: false, error: 'create_task_plan requires at least one step.', summary: 'Empty plan' };
        }
        return {
          ok: true,
          data: { rendered: true, title, stepCount: steps.length },
          summary: `Plan "${title}" (${steps.length} steps)`,
          card: {
            kind: 'task-plan',
            title,
            steps,
          },
        };
      }

      default:
        return {
          ok: false,
          error: `Unknown tool "${name}".`,
          summary: `Unknown tool: ${name}`,
        };
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : `Tool "${name}" failed.`;
    return {
      ok: false,
      error: message,
      summary: message,
    };
  }
}
