# Application Ecosystem: Registry, Manifests, Capabilities & Distribution

## 1. Source of Truth by Application Category (`IMPLEMENTED`)

Toolbox uses a **single authoritative `AppRegistry`** (`src/runtime/app-registry.ts`) for installed applications and a separate **`MarketplaceService`** (`src/runtime/marketplace.ts`) for discoverable Store listings:

| Category | Source of Truth | Persistence | Can Uninstall / Disable? |
| --- | --- | --- | --- |
| **System Applications** (12 apps) | `SYSTEM_APP_MANIFESTS` (`src/runtime/system-manifests.ts`) | In-memory (re-seeded every boot; cannot be overwritten by IndexedDB) | No (`ManifestValidationError`) |
| **Installed Community / Private Apps** | `AppRegistry.store` (`src/runtime/app-registry.ts`) | IndexedDB `toolbox_apps_v2` (store: `installed_apps`), fallback to `Map` | Yes (uninstall, disable, rollback up to 10 snapshots) |
| **Store Catalog (Discoverable)** | `MarketplaceService.store` (`src/runtime/marketplace.ts` + `store-catalog.ts`) | Seeded from `LEGACY_TOOL_DEFINITIONS` + 3 `SDK_TEMPLATES`; local user-published listings merged from `localStorage` (`toolbox.v2.marketplace`) | Unpublishable if locally published |
| **Developer Plugins (Modular Engines)** | `PluginRegistryService` (`src/runtime/plugins/plugin-registry.ts`) | Seeded from `DEFAULT_DEVELOPER_PLUGINS` (Chess, Music, Graphics, Sketch); state persisted in `localStorage` | Install / Enable / Disable / Remove |

---

## 2. `AppManifest` Schema & Validation (`IMPLEMENTED`)

Defined and strictly validated in `src/runtime/manifest.ts:77-450` (`validateAppManifest`). Key rules:
* **ID format**: `/^[a-z0-9][a-z0-9._-]{2,63}$/`; `com.toolbox.*` is reserved for System Applications (blocked in Developer Studio and rejected on install if colliding with a system app).
* **SemVer**: `/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/`.
* **No Emojis**: `name`, `shortName`, `description`, `developer.name`, `aliases`, `commands.label`, and SVG icons are validated against `/\p{Extended_Pictographic}/u`.
* **Runtime Enforcement**: Non-system apps are forced to `runtime.mode: 'sandbox-iframe'` and cannot declare `SYSTEM_ONLY_PERMISSIONS` (`system:processes`, `system:apps`, `system:settings`).
* **Network Allowlist**: Declaring `network` permission requires a non-empty `networkAllowlist` of exact `https:` origins (`normalizeHttpsOrigin`).
* **Source Bundle Limit**: `validateAppSource()` (`manifest.ts:452-492`) caps `html + css + js + workerJs + files` at **1 MiB** (`MAX_SOURCE_BYTES`) and at most **64 extra files**, rejecting path traversal (`..`).

### Actual Repository Manifest Example (`src/runtime/system-manifests.ts:94-112`)

```json
{
  "schemaVersion": 1,
  "id": "com.toolbox.calculator",
  "name": "Calculator",
  "shortName": "Calculator",
  "version": "2.0.0",
  "description": "Precision expression evaluator, scientific math, and programmer bit modes.",
  "class": "system",
  "category": "utilities",
  "developer": { "id": "toolbox", "name": "Toolbox System", "verified": true },
  "icon": { "kind": "builtin", "name": "calculator" },
  "runtime": { "mode": "native", "entry": "@apps/calculator", "minSdkVersion": "1.0.0" },
  "window": {
    "defaultWidth": 390, "defaultHeight": 520,
    "minWidth": 320, "minHeight": 420,
    "resizable": true, "maximizable": true, "singleton": false
  },
  "permissions": ["storage", "clipboard:write", "intents:receive"],
  "aliases": ["calc", "math", "scientific"],
  "capabilities": [
    {
      "id": "math.evaluate",
      "name": "Mathematical Computation",
      "description": "Evaluate arithmetic, scientific, and programmer expressions."
    }
  ],
  "commands": [
    {
      "id": "calc.open",
      "label": "Evaluate Expression",
      "description": "Open Calculator to compute expressions",
      "intentAction": "calculate"
    }
  ],
  "intents": {
    "handles": [{ "action": "calculate", "description": "Evaluate a mathematical expression" }]
  }
}
```

---

## 3. Complete Application Installation & Uninstallation Flow (`IMPLEMENTED`)

```mermaid
flowchart LR
  User["User Action (Tools Manager / Launcher / .tbapp Import)"] --> Validate["validateAppManifest() + validateAppSource()"]
  Validate -->|"parseAppPackage() for .tbapp"| SHA["SHA-256 Integrity Check (<= 2 MiB)"]
  SHA --> RuntimeInstall["AppRuntime.installPackage()"]
  Validate --> RuntimeInstall
  RuntimeInstall --> RegPut["AppRegistry.install() -> IndexedDB toolbox_apps_v2"]
  RegPut --> StoreUpdate["AppRegistry.store.setState()"]
  StoreUpdate --> Activity["activityLogStore ('installed') + ActivityService task"]
  StoreUpdate --> Consumers["Reactive Subscribers: AppLauncher, Dock, Tools Manager, InteropService, Assistant, NotificationService"]
```

### Uninstallation Cleanup (`AppRuntime.uninstallApp`, `src/runtime/lifecycle.ts:813-841`)
1. Closes all running instances of `appId` (`closeInstance`).
2. Revokes all permission grants (`permissions.revokeAll(appId)`).
3. Prunes any file-association default overrides (`interop.pruneAppOverrides(appId)`).
4. Clears isolated KV storage (`kernel.isolatedStorage.clear(appId)`).
5. Deletes `/apps/<safeId>` from VFS if present.
6. Removes record from IndexedDB `toolbox_apps_v2` and `AppRegistry.store`.
7. Prunes `appId` from `recentAppIdsStore` and records `'uninstalled'` in `activityLogStore`.
8. Immediately causes `NotificationService` to reject any future notifications from `appId`, and removes its capabilities/commands from `AppLauncher` and Assistant.

---

## 4. Packaging, Versioning & Distribution Gaps (`PARTIALLY IMPLEMENTED`)

* **`.tbapp` Package Format (`IMPLEMENTED`, `src/runtime/packaging.ts`)**: JSON envelope (`format: 'toolbox.app.v1'`, max **2 MiB**) containing `manifest`, `source`, `exportedAt`, and a canonical SHA-256 `integrity` hex digest over `{ manifest, source }`.
* **Third-Party Distribution Without Core Edits (`IMPLEMENTED` locally, `PLANNED` remotely)**:
  * A third-party developer **can** build a `.tbapp` file externally (or in Developer Studio) and distribute that file for any user to install via **Tools Manager → Install Package** without modifying Toolbox's source code.
  * **Missing Distribution Pieces**:
    1. **No remote package registry or CDN**: `MarketplaceService.publishListing()` (`src/runtime/marketplace.ts`) persists only to the current browser's `localStorage` (`toolbox.v2.marketplace`).
    2. **No cryptographic publisher signing**: SHA-256 verifies payload integrity only, not publisher authenticity (explicitly disclosed in Tools Manager UI).
    3. **No dependency resolution**: `manifest.dependencies?: Record<string, string>` is parsed and preserved in `AppManifest` (`manifest.ts:430-433`), but `AppRegistry.install()` does **not** resolve, fetch, or enforce app-to-app dependencies (**PLANNED / UNENFORCED**).
