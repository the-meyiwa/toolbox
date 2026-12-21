import type { ComponentType } from 'react';
import type { AssistantToolDefinition } from '@runtime/assistant/assistant-client';
import type { AppIcon } from '@runtime/manifest';
import type { ToolboxSDK } from '@sdk/types';

export type PluginCategory =
  | 'engine'
  | 'audio'
  | 'graphics'
  | 'creative'
  | 'computation'
  | 'utility';

export type PluginPermission =
  | 'assistant:tools'
  | 'assistant:ui'
  | 'compute:worker'
  | 'audio:playback'
  | 'canvas:draw'
  | 'storage';

export interface PluginCapability {
  id: string;
  name: string;
  description: string;
  status: 'active' | 'extensible';
}

export interface PluginDependency {
  id: string;
  versionRange: string;
}

export interface ToolboxPluginManifest {
  id: string;
  name: string;
  shortName: string;
  version: string;
  description: string;
  category: PluginCategory;
  author: {
    id: string;
    name: string;
    verified?: boolean;
  };
  icon: AppIcon;
  capabilities: PluginCapability[];
  permissions: PluginPermission[];
  dependencies: PluginDependency[];
  /** Concise capability guide injected into Toolbox Assistant's system prompt while active. */
  assistantSummary?: string;
  /** Whether the plugin is installed and enabled by default on a fresh workspace. */
  defaultInstalled?: boolean;
}

export interface PluginInlineCardData {
  kind: 'plugin-card';
  pluginId: string;
  cardType: string;
  title?: string;
  payload: Record<string, unknown>;
}

export interface PluginInlineCardProps {
  pluginId: string;
  cardType: string;
  title?: string;
  payload: Record<string, unknown>;
  sdk: ToolboxSDK;
  onUpdatePayload?: (nextPayload: Record<string, unknown>) => void;
}

export type PluginInlineCardRenderer = ComponentType<PluginInlineCardProps>;

export interface PluginExecutionContext {
  sdk: ToolboxSDK;
  pluginId: string;
}

export interface PluginToolOutcome {
  ok: boolean;
  data?: unknown;
  error?: string;
  summary: string;
  card?: PluginInlineCardData;
}

export interface PluginAssistantTool {
  definition: AssistantToolDefinition;
  requiresConfirmation?: boolean;
  execute(
    args: Record<string, unknown>,
    ctx: PluginExecutionContext,
  ): Promise<PluginToolOutcome>;
}

export interface PluginDirectIntentResult {
  text: string;
  card?: PluginInlineCardData;
  toolName?: string;
  toolSummary?: string;
}

export interface ToolboxPlugin {
  manifest: ToolboxPluginManifest;
  assistantTools?: PluginAssistantTool[];
  inlineCards?: Record<string, PluginInlineCardRenderer>;
  /** Optional dynamic state summary injected into Assistant context while plugin is active. */
  getAssistantContext?: () => string | null;
  /** Optional local intent handler used when cloud LLM gateway is unavailable/offline. */
  handleDirectIntent?: (
    prompt: string,
    ctx: PluginExecutionContext,
  ) => Promise<PluginDirectIntentResult | null>;
  onEnable?: () => void | Promise<void>;
  onDisable?: () => void | Promise<void>;
}

export interface PluginInstallRecord {
  pluginId: string;
  installed: boolean;
  enabled: boolean;
  installedAt: number;
  version: string;
}

export interface PluginCatalogEntry {
  manifest: ToolboxPluginManifest;
  installed: boolean;
  enabled: boolean;
  installedAt: number | null;
  toolCount: number;
  cardTypes: string[];
}

export interface PluginRegistryState {
  records: Record<string, PluginInstallRecord>;
  version: number;
}
