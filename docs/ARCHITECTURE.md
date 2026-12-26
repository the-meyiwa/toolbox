# Toolbox 2.0 Architecture

## Layer Boundaries

Toolbox 2.0 enforces strict downward dependencies across layers:

```
src/apps/*          -> @design/index, @sdk/types, selected @runtime/manifest|packaging utilities
src/shell/*         -> @design/*, @kernel/*, @runtime/*
src/runtime/*       -> @kernel/*, @sdk/*
src/sdk/*           -> type-only contracts + templates/docs (zero host internals)
src/kernel/*        -> zero React dependencies (pure TypeScript + store/event-bus)
src/design-system/* -> monochromatic CSS variables + SVG icons + primitive UI controls
```

### One Source of Truth

- **Manifest Catalog**: `SYSTEM_APP_MANIFESTS` (`src/runtime/system-manifests.ts`) plus IndexedDB `AppRegistry` (`src/runtime/app-registry.ts`) act as the single authoritative registry of installed applications. `DesktopSurface`, `Dock`, `AppLauncher`, `TopBar`, `Application Manager`, `Developer Studio`, and `Assistant` all subscribe to `runtime.registry.store`.
- **Dual-Host Unification**: System Applications and sandboxed third-party apps consume the exact same `ToolboxSDK` interface (`src/sdk/types.ts`), enforced identically through `HostBridge` (`src/runtime/bridge/host-bridge.ts`).

---

## Kernel (`src/kernel/`)

- **Reactive Store (`store.ts`) & EventBus (`event-bus.ts`)**: Minimal external-store primitives compatible with React `useSyncExternalStore` without tying kernel state to React.
- **Virtual Filesystem (`vfs/`)**: Hierarchical UNIX-like namespace (`/home`, `/home/Desktop`, `/home/Documents`, `/home/Projects`, `/tmp`, `/apps/<appId>/data`) persisted to IndexedDB with automatic memory fallback and quota enforcement. `VfsService.createScopedVfs()` isolates third-party app I/O to `/apps/<appId>/data` and explicitly permitted `/home`/`/tmp` paths.
- **Isolated Storage (`storage/isolated-storage.ts`)**: Composite-keyed IndexedDB store (`<appId>::<key>`) capping each partition at 500 keys and 5 MiB.
- **Window & Workspace Managers (`window-manager/`, `workspace-manager/`)**: Multi-window bounds tracking, left/right/maximize snapping, virtual workspace switching, window migration across deleted workspaces, and desktop icon coordinates.
- **Accounts & Entitlements (`auth/`, `entitlements/`)**: Clean separation between ordinary Toolbox User sessions (`AuthService`) and Developer Account subscription/verification entitlements (`EntitlementService`), without hardcoded pricing or single-provider coupling.

---

## Application Runtime & Sandbox Security (`src/runtime/`)

### Execution Hosts

1. **`NativeHost` (`src/runtime/hosts/native-host.tsx`)**
   - Used exclusively for built-in System Applications (`class: 'system'`, `runtime.mode: 'native'`).
   - Lazy-loads each system app chunk via `registerNativeApp()` (`src/apps/register-system-apps.ts`).
   - Wraps each rendered app inside a React `NativeErrorBoundary`; an uncaught exception transitions only that instance to `crashed` with a recovery overlay (`Restart Application`) while sibling windows and the Desktop Shell remain unaffected.

2. **`IframeHost` & `SandboxFrame` (`src/runtime/hosts/iframe-host.tsx`)**
   - Enforced for every Community and Private application (`allowSystem: false` in `validateAppManifest` rejects `class: 'system'`, `runtime.mode: 'native'`, and `system:*` permissions).
   - Mounts inside `<iframe sandbox="allow-scripts" referrerPolicy="no-referrer" srcDoc={...}>` with **no** `allow-same-origin`, **no** `allow-top-navigation`, and **no** `allow-forms`.
   - Embeds strict inline CSP (`default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none';`) and escapes closing `</script>` and `</style>` sequences in developer bundles.
   - Establishes a private `MessageChannel` using a per-instance one-time `nonce`; the handshake listener detaches immediately once bound and freezes `window.Toolbox`.

### HostBridge Controls (`src/runtime/bridge/host-bridge.ts`)

- **Undeclared & Denied Permissions**: Throws `BridgeRpcError('PERMISSION_DENIED')`.
- **Interactive Prompting & Live Revocation**: `PermissionService.ensure()` queues user confirmation dialogs (`PermissionDialog`) and checks live grants on **every** RPC invocation so revoking a permission immediately blocks the very next call.
- **Suspension Enforcement**: Calling SDK APIs while `status` is `suspended`, `closing`, or `crashed` throws `BridgeRpcError('INSTANCE_INACTIVE')`.
- **Rate Limiting**: Non-system instances are capped at 60 RPC calls/second (sliding 1s window), throwing `BridgeRpcError('RATE_LIMITED')`.
- **Network Allowlist**: `Toolbox.net.fetch` permits only exact `https:` origins listed in `manifest.networkAllowlist`, forces `credentials: 'omit'`, and rejects responses over 2 MB.
- **No Privileged Namespace Leakage**: `HostBridge.createDirectSdk()` sets `system: undefined` whenever `manifest.class !== 'system'`, and `sandbox-bootstrap.ts` never exposes any `system` object.

---

## Packaging, Distribution & Interop

- **`.tbapp` Packages (`src/runtime/packaging.ts`)**: `toolbox.app.v1` JSON bundles verified with canonical SHA-256 digests (`computePackageIntegrity`) over `{ manifest, source }` before installation or update (`MAX_SOURCE_BYTES = 512 KB`). Registry maintains up to 10 prior versions per app for rollback (`AppRegistry.rollback`).
- **Uninstall Cleanup (`AppRuntime.uninstallApp`)**: Closes all active instances of the app, revokes all permissions (`PermissionService.revokeAll`), clears isolated KV storage, deletes `/apps/<appId>`, and removes the registry record (protected against System Applications).
- **Marketplace (`src/runtime/marketplace.ts`)**: Local catalog & publishing store supporting free and paid pricing metadata, changelogs, reviews/ratings, and listing reports.
- **Interop (`src/runtime/interop.ts`)**: Routes `openFile(filePath)` via `fileAssociations` and dispatches typed intents (`open-directory`, `open-file`, `calculate`, `ask-assistant`, `inspect-json`) between applications, auto-launching a declared target handler if none is active.

---

## Loom Language & Standalone CLI Distribution

Loom is a general-purpose programming language with Toolbox as an optional target (`target: "toolbox"`), not a hard dependency:

- **Core Compiler & Portable Libraries (`packages/lang-core/`, `packages/lang-stdlib/`, `packages/lang-codegen-js/`)**: Strictly independent of Toolbox (`src/`), Node.js built-ins, and registry infrastructure (enforced in CI).
- **Optional Toolbox Target (`packages/lang-target-toolbox/`)**: Compiles `toolbox/*` apps into capability-inferred `.tbapp` packages compatible with `AppRuntime` and `HostBridge`.
- **Registry Client & Edge Server (`packages/lang-registry/`, `worker/loom-registry.js`)**: Provider-neutral HTTPS registry client, deterministic `loom.archive.v1` format, Ed25519 signing/verification, and Cloudflare Worker + D1/Supabase + R2 server live at `https://tlbox.app/api/loom-registry` and `https://tlbox.app/registry`.
- **Standalone CLI Distribution (`packages/lang-cli/`, `packages/loom-cli/`, `scripts/build-loom-cli.mjs`)**: Bundles the full toolchain into a zero-dependency Node.js ≥ 20 ESM package (`@madselkie/loom`, `bin: { "loom": "./dist/loom.mjs" }`) tested in isolated clean-room installs outside the monorepo (`scripts/verify-loom-standalone.mjs`). See `docs/loom/` for public developer documentation.
