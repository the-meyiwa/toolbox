# Assistant, Plugins, Notifications & Background Services

## 1. Toolbox Assistant Architecture (`IMPLEMENTED`)

The Assistant (`com.toolbox.assistant`) consists of a UI shell (`src/apps/assistant/AssistantApp.tsx`, `AssistantRenderer.tsx`), a streaming client (`src/runtime/assistant/assistant-client.ts`), a native tool registry/executor (`src/runtime/assistant/assistant-tools.ts`), a voice client (`voice-client.ts`), and a legacy bridge (`src/runtime/legacy-bridge/assistant-bridge.ts`).

### Tool Discovery & Execution Pipeline (`IMPLEMENTED`)
1. **Tool Definition Assembly (`getAssistantToolDefinitionsAsync`, `assistant-tools.ts:239-252`)**:
   * Combines core native tools (`ASSISTANT_TOOL_DEFINITIONS`: desktop state, `list_installed_apps`, `discover_capabilities`, `search_store`, `launch_app`, `close_app`, `switch_workspace`, `search_files`, `read_file`, `write_file`, `linux_exec`, charts, SVG, HTML preview, live browser), active **Developer Plugin** tools (`sdk.system.plugins.getActiveAssistantToolDefinitions()`), and dynamically selected legacy tools (`getLegacyAssistantToolDefinitions()`, capped at 124 total tools).
2. **Real Registry Awareness (`assistant-tools.ts:840-1010`)**:
   * `list_installed_apps` returns real `AppRegistry` entries with live `state` (`running` / `installed` / `disabled`), `capabilities`, `commands`, `fileAssociations`, and `permissions`.
   * `discover_capabilities` queries installed/enabled apps separately from uninstalled `MarketplaceService` listings (`availableToInstall`, `state: 'available'`).
   * `launch_app` checks installed apps first; if the requested app exists only in the Store, it returns `{ ok: false, data: { availableToInstall: true, appId, name } }` with a Store card rather than claiming it is installed.
3. **Confirmation Gate (`isToolConfirmationRequired`, `assistant-tools.ts:219-225`)**:
   * High-impact tools (`linux_exec`, `write_file`, `close_app`, plus flagged legacy/plugin tools) pause execution and require explicit user approval in `AssistantApp`.
4. **Model Providers & Streaming**:
   * All LLM calls route through the Render backend (`/api/assistant/chat`, `server-assistant.js`) using Server-Sent Events (SSE) streaming, backed by Gemini, OpenAI, or Anthropic depending on server policy and user credits/quotas.

```mermaid
flowchart LR
  User["User Prompt (AssistantApp)"] --> Stream["POST /api/assistant/chat (SSE)"]
  Stream --> ToolCall["Tool Call (up to 8 rounds)"]
  ToolCall --> Confirm{"Confirmation Required?"}
  Confirm -->|"Yes"| Prompt["User Approval Dialog"]
  Confirm -->|"No"| Exec["executeAssistantTool()"]
  Prompt -->|"Approved"| Exec
  Exec --> Native["AppRegistry / VFS / Linux / Interop"]
  Exec --> Plugin["PluginRegistryService (Active Engines)"]
  Exec --> Legacy["Legacy Assistant Bridge"]
  Native & Plugin & Legacy --> Card["Structured Result + AssistantInlineCard"]
```

---

## 2. Modular Developer Plugins (`IMPLEMENTED`)

`PluginRegistryService` (`src/runtime/plugins/plugin-registry.ts`) manages modular engines distinct from ordinary applications. Four default engines ship in `DEFAULT_DEVELOPER_PLUGINS`: **Chess Engine**, **Music Engine**, **Graphics Engine**, and **Sketch Engine**.
* **Extensibility**: Plugins can register custom Assistant tools (`assistantTools`) and custom inline card renderers (`AssistantInlineCard`).
* **Limitation for Third-Party Apps**: Ordinary sandboxed `.tbapp` applications can declare `capabilities`, `commands`, and `intents` for Assistant discovery, but **cannot** yet register arbitrary custom LLM function-calling schemas into `getAssistantToolDefinitions()` without a runtime extension.

---

## 3. Notifications, Event Bus & Background Execution (`IMPLEMENTED`)

* **`NotificationService` (`src/kernel/notifications/notification-service.ts`)**:
  * Persists up to 50 history items + `doNotDisturb` flag in `localStorage` (`toolbox.v2.notifications`).
  * Enforces per-app rate limiting (1200ms) and an `appValidator` wired by `AppRuntime` (`lifecycle.ts:116-120`) that silently drops notifications from uninstalled or disabled non-system apps.
* **`EventBus<KernelEvents>` (`src/kernel/event-bus.ts`)**:
  * Synchronous in-memory pub/sub for `vfs:change`, `window:opened`, `window:closed`, `window:focused`, `workspace:switched`, `notification:pushed`, `theme:changed`, and `process:changed`.
* **Background Execution Constraints**:
  * **Browser-Side**: Applications **cannot** currently execute in the background without an open window/instance (`AppInstance` lifetime is 1:1 with its `WindowRecord`). Although `AppManifest.lifecycle.backgroundKeepAlive` is parsed (`manifest.ts:440-442`), it is **PLANNED / NOT IMPLEMENTED** in `AppRuntime`.
  * **Server-Side**: `server.js` runs persistent background workers (`startPushDispatcher()` for Web Push notifications and `startResearchWorker()` for `/api/assistant/tasks`).
  * **Edge Cron**: Cloudflare Worker runs `*/10 * * * *` keep-warm pings to Render (`wrangler.jsonc:22`).
