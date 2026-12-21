import { createStore, type Store } from '@kernel/store';
import type { AssistantToolDefinition } from '@runtime/assistant/assistant-client';
import type { ToolboxSDK } from '@sdk/types';
import type {
  PluginAssistantTool,
  PluginCatalogEntry,
  PluginDirectIntentResult,
  PluginInlineCardRenderer,
  PluginInstallRecord,
  PluginRegistryState,
  PluginToolOutcome,
  ToolboxPlugin,
} from './types';

const STORAGE_KEY = 'toolbox.v2.plugins.v1';

interface PersistedPluginState {
  records: Record<string, PluginInstallRecord>;
}

function loadPersistedRecords(): Record<string, PluginInstallRecord> | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedPluginState>;
    if (!parsed || typeof parsed !== 'object' || !parsed.records || typeof parsed.records !== 'object') {
      return null;
    }
    return parsed.records;
  } catch {
    return null;
  }
}

function persistRecords(records: Record<string, PluginInstallRecord>): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ records }));
  } catch {
    /* ignore storage quota errors */
  }
}

export const PLUGIN_PERMISSION_META: Record<
  string,
  { label: string; description: string; risk: 'low' | 'medium' }
> = {
  'assistant:tools': {
    label: 'Assistant Tools',
    description: 'Registers callable tools and capabilities discoverable by Toolbox Assistant.',
    risk: 'low',
  },
  'assistant:ui': {
    label: 'Assistant Interactive Cards',
    description: 'Renders interactive UI components directly inside Assistant conversations.',
    risk: 'low',
  },
  'compute:worker': {
    label: 'Background Worker',
    description: 'Runs WebAssembly or background Web Worker engines off the main UI thread.',
    risk: 'low',
  },
  'audio:playback': {
    label: 'Audio Playback',
    description: 'Synthesizes and plays audio through the Web Audio API.',
    risk: 'low',
  },
  'canvas:draw': {
    label: 'Canvas & Vector Drawing',
    description: 'Creates and exports interactive 2D canvas and vector graphics.',
    risk: 'low',
  },
  storage: {
    label: 'Local State',
    description: 'Persists lightweight plugin configuration and session data locally.',
    risk: 'low',
  },
};

/**
 * Extensible plugin registry & lifecycle manager.
 *
 * Adding a new plugin requires only registering a `ToolboxPlugin` module —
 * Toolbox Assistant dynamically discovers its tools, prompt context, and inline UI cards
 * with zero modifications to Assistant core code.
 */
export class PluginRegistryService {
  readonly store: Store<PluginRegistryState>;
  private readonly plugins = new Map<string, ToolboxPlugin>();
  private readonly toolIndex = new Map<string, { pluginId: string; tool: PluginAssistantTool }>();
  private booted = false;

  constructor(initialPlugins: ToolboxPlugin[] = []) {
    this.store = createStore<PluginRegistryState>({ records: {}, version: 0 });
    for (const plugin of initialPlugins) {
      this.register(plugin);
    }
  }

  /** Register a plugin module dynamically at startup or runtime. */
  register(plugin: ToolboxPlugin): void {
    const id = plugin.manifest.id;
    this.plugins.set(id, plugin);

    // Index assistant tools by name
    for (const [toolName, entry] of this.toolIndex.entries()) {
      if (entry.pluginId === id) this.toolIndex.delete(toolName);
    }
    for (const tool of plugin.assistantTools ?? []) {
      this.toolIndex.set(tool.definition.function.name, { pluginId: id, tool });
    }

    // Ensure a record exists in store state
    const cur = this.store.getState();
    if (!cur.records[id]) {
      const installed = Boolean(plugin.manifest.defaultInstalled);
      const nextRecords: Record<string, PluginInstallRecord> = {
        ...cur.records,
        [id]: {
          pluginId: id,
          installed,
          enabled: installed,
          installedAt: installed ? Date.now() : 0,
          version: plugin.manifest.version,
        },
      };
      this.store.setState({ records: nextRecords, version: cur.version + 1 });
    } else {
      this.store.setState((prev) => ({ ...prev, version: prev.version + 1 }));
    }
  }

  async boot(): Promise<void> {
    if (this.booted) return;
    this.booted = true;

    const saved = loadPersistedRecords();
    const nextRecords: Record<string, PluginInstallRecord> = {};
    const now = Date.now();

    for (const [id, plugin] of this.plugins.entries()) {
      const persisted = saved?.[id];
      if (persisted && typeof persisted.installed === 'boolean') {
        nextRecords[id] = {
          pluginId: id,
          installed: persisted.installed,
          enabled: persisted.installed && persisted.enabled !== false,
          installedAt: persisted.installedAt || (persisted.installed ? now : 0),
          version: plugin.manifest.version,
        };
      } else {
        const installed = Boolean(plugin.manifest.defaultInstalled);
        nextRecords[id] = {
          pluginId: id,
          installed,
          enabled: installed,
          installedAt: installed ? now : 0,
          version: plugin.manifest.version,
        };
      }
    }

    this.store.setState((prev) => ({ records: nextRecords, version: prev.version + 1 }));
    persistRecords(nextRecords);

    // Trigger onEnable for active plugins
    for (const [id, rec] of Object.entries(nextRecords)) {
      if (rec.installed && rec.enabled) {
        const plugin = this.plugins.get(id);
        try {
          await plugin?.onEnable?.();
        } catch {
          /* ignore startup hook errors */
        }
      }
    }
  }

  getPlugin(pluginId: string): ToolboxPlugin | undefined {
    return this.plugins.get(pluginId);
  }

  isActive(pluginId: string): boolean {
    const rec = this.store.getState().records[pluginId];
    return Boolean(rec?.installed && rec.enabled && this.plugins.has(pluginId));
  }

  listCatalog(): PluginCatalogEntry[] {
    const { records } = this.store.getState();
    return Array.from(this.plugins.values())
      .map((plugin) => {
        const rec = records[plugin.manifest.id];
        return {
          manifest: plugin.manifest,
          installed: Boolean(rec?.installed),
          enabled: Boolean(rec?.installed && rec.enabled),
          installedAt: rec?.installed ? rec.installedAt : null,
          toolCount: plugin.assistantTools?.length ?? 0,
          cardTypes: Object.keys(plugin.inlineCards ?? {}),
        };
      })
      .sort((a, b) => a.manifest.name.localeCompare(b.manifest.name));
  }

  listActivePlugins(): ToolboxPlugin[] {
    const { records } = this.store.getState();
    const active: ToolboxPlugin[] = [];
    for (const [id, plugin] of this.plugins.entries()) {
      const rec = records[id];
      if (rec?.installed && rec.enabled) active.push(plugin);
    }
    return active;
  }

  async install(pluginId: string): Promise<PluginInstallRecord> {
    const plugin = this.plugins.get(pluginId);
    if (!plugin) {
      throw new Error(`Plugin "${pluginId}" was not found in the Developer Plugins catalog.`);
    }

    // Validate & auto-verify declared dependencies
    const curRecords = this.store.getState().records;
    for (const dep of plugin.manifest.dependencies) {
      const depRec = curRecords[dep.id];
      if (!depRec?.installed || !depRec.enabled) {
        throw new Error(
          `${plugin.manifest.name} requires plugin "${dep.id}" (${dep.versionRange}) to be installed and enabled first.`,
        );
      }
    }

    const record: PluginInstallRecord = {
      pluginId,
      installed: true,
      enabled: true,
      installedAt: Date.now(),
      version: plugin.manifest.version,
    };

    const nextRecords = { ...curRecords, [pluginId]: record };
    this.store.setState((prev) => ({ records: nextRecords, version: prev.version + 1 }));
    persistRecords(nextRecords);
    await plugin.onEnable?.();
    return record;
  }

  async uninstall(pluginId: string): Promise<void> {
    const plugin = this.plugins.get(pluginId);
    if (!plugin) return;

    const curRecords = this.store.getState().records;
    // Prevent removing a plugin still required by another installed plugin
    for (const other of this.plugins.values()) {
      if (other.manifest.id === pluginId) continue;
      if (!curRecords[other.manifest.id]?.installed) continue;
      if (other.manifest.dependencies.some((d) => d.id === pluginId)) {
        throw new Error(
          `Cannot uninstall ${plugin.manifest.name} while ${other.manifest.name} depends on it.`,
        );
      }
    }

    if (curRecords[pluginId]?.enabled) {
      await plugin.onDisable?.();
    }

    const record: PluginInstallRecord = {
      pluginId,
      installed: false,
      enabled: false,
      installedAt: 0,
      version: plugin.manifest.version,
    };
    const nextRecords = { ...curRecords, [pluginId]: record };
    this.store.setState((prev) => ({ records: nextRecords, version: prev.version + 1 }));
    persistRecords(nextRecords);
  }

  async setEnabled(pluginId: string, enabled: boolean): Promise<void> {
    const plugin = this.plugins.get(pluginId);
    if (!plugin) throw new Error(`Plugin "${pluginId}" not found.`);
    const curRecords = this.store.getState().records;
    const existing = curRecords[pluginId];
    if (!existing?.installed) {
      throw new Error(`Install ${plugin.manifest.name} before enabling it.`);
    }
    if (existing.enabled === enabled) return;

    const nextRecords: Record<string, PluginInstallRecord> = {
      ...curRecords,
      [pluginId]: { ...existing, enabled },
    };
    this.store.setState((prev) => ({ records: nextRecords, version: prev.version + 1 }));
    persistRecords(nextRecords);

    if (enabled) await plugin.onEnable?.();
    else await plugin.onDisable?.();
  }

  /** Dynamically exposes all tool definitions from currently active plugins to Toolbox Assistant. */
  getActiveAssistantToolDefinitions(): AssistantToolDefinition[] {
    const defs: AssistantToolDefinition[] = [];
    for (const plugin of this.listActivePlugins()) {
      for (const tool of plugin.assistantTools ?? []) {
        defs.push(tool.definition);
      }
    }
    return defs;
  }

  isPluginToolConfirmationRequired(toolName: string): boolean {
    const entry = this.toolIndex.get(toolName);
    if (!entry || !this.isActive(entry.pluginId)) return false;
    return Boolean(entry.tool.requiresConfirmation);
  }

  hasActiveTool(toolName: string): boolean {
    const entry = this.toolIndex.get(toolName);
    return Boolean(entry && this.isActive(entry.pluginId));
  }

  async executePluginTool(
    toolName: string,
    args: Record<string, unknown>,
    sdk: ToolboxSDK,
  ): Promise<PluginToolOutcome | null> {
    const entry = this.toolIndex.get(toolName);
    if (!entry) return null;
    if (!this.isActive(entry.pluginId)) {
      const plugin = this.plugins.get(entry.pluginId);
      const label = plugin?.manifest.name ?? entry.pluginId;
      return {
        ok: false,
        error: `${label} is installed in the Developer Plugins Store but currently disabled or uninstalled. Enable it to use "${toolName}".`,
        summary: `${label} inactive`,
      };
    }
    return entry.tool.execute(args, { sdk, pluginId: entry.pluginId });
  }

  /** Builds dynamic system-prompt capability & live-state guidance from all active plugins. */
  getActiveAssistantPromptAdditions(): string {
    const active = this.listActivePlugins();
    const lines: string[] = [];

    if (active.length > 0) {
      lines.push(
        `Active Developer Plugins (${active.length}): ${active
          .map((p) => `${p.manifest.name} v${p.manifest.version} (${p.manifest.id})`)
          .join(', ')}`,
      );
      for (const plugin of active) {
        if (plugin.manifest.assistantSummary) {
          lines.push(`- [${plugin.manifest.name}] ${plugin.manifest.assistantSummary}`);
        }
        const dynamicCtx = plugin.getAssistantContext?.();
        if (dynamicCtx) {
          lines.push(`  Active context: ${dynamicCtx}`);
        }
      }
    }

    const inactive = this.listCatalog().filter((c) => !c.enabled);
    if (inactive.length > 0) {
      lines.push(
        `Available (inactive) Developer Plugins in the Developer Plugins Store: ${inactive
          .map((c) => `${c.manifest.name} (${c.manifest.id})`)
          .join(', ')}. If the user asks for a capability provided by an inactive plugin, let them know they can install/enable it in the Developer Plugins Store.`,
      );
    }

    return lines.join('\n');
  }

  /** Dynamically resolves an inline UI card renderer registered by any plugin. */
  getInlineCardRenderer(pluginId: string, cardType: string): PluginInlineCardRenderer | null {
    const plugin = this.plugins.get(pluginId);
    if (!plugin?.inlineCards) return null;
    return plugin.inlineCards[cardType] ?? null;
  }

  /**
   * Gives active plugins a chance to handle a user prompt directly when the cloud LLM
   * gateway is unavailable/unconfigured (e.g. local guest mode playing Stockfish Chess).
   */
  async tryHandleDirectIntent(
    prompt: string,
    sdk: ToolboxSDK,
  ): Promise<PluginDirectIntentResult | null> {
    for (const plugin of this.listActivePlugins()) {
      if (!plugin.handleDirectIntent) continue;
      const result = await plugin.handleDirectIntent(prompt, {
        sdk,
        pluginId: plugin.manifest.id,
      });
      if (result) return result;
    }
    return null;
  }
}
