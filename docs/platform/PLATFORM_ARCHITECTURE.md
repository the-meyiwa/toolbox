# Toolbox Platform 2.0 Architecture

This document describes the browser-native operating environment architecture of **Toolbox**, establishing authoritative boundaries across the kernel, application runtime, SDK bridge, desktop shell, and developer ecosystem.

## Core Design Principles

1. **One Source of Truth per Domain**: Exactly one `AppRegistry`, one `AppRuntime`, one `InteropService`, one `VfsService`, one `NotificationService`, one `ActivityService`, one `PermissionService`, one `WindowManager`, and one `WorkspaceManager`.
2. **Browser-Native Abstractions**: Built on IndexedDB, `MessageChannel`, `sandbox="allow-scripts"` iframes, Web Workers, and typed React stores — never simulating hardware drivers or native OS syscalls.
3. **Strict Isolation & Least Privilege**: Every non-system application runs inside an originless (`null`-origin) sandboxed iframe communicating exclusively over a nonce-authenticated `MessageChannel` through `HostBridge`.
4. **Backward Compatibility**: Preserves `SDK_VERSION = "1.0.0"`, the `toolbox.app.v1` package format, all existing native and Store tools, Assistant 2.0 orchestration, and Loom compiler package independence.

## Layered Architecture

```text
┌───────────────────────────────────────────────────────────────────────────┐
│                           Desktop & Standard Shell                         │
│     DesktopShell · MenuBar · Dock · WindowFrame · Notifications · Search   │
└────────────────────────────────────┬──────────────────────────────────────┘
                                     │
┌────────────────────────────────────▼──────────────────────────────────────┐
│                           Application Runtime                              │
│  AppRuntime · AppRegistry · MarketplaceService · PermissionService        │
│  InteropService · PluginRegistryService · HostBridge · IframeHost         │
└────────────────────────────────────┬──────────────────────────────────────┘
                                     │
┌────────────────────────────────────▼──────────────────────────────────────┐
│                             Toolbox Kernel                                 │
│  EventBus · VfsService (IndexedDB/Memory) · IsolatedStorageService        │
│  WindowManager · WorkspaceManager · ProcessMonitor · NotificationService  │
│  ActivityService · ClipboardService · SettingsService · EntitlementService│
│  AuthService · ExecutionService · MenuRegistry · PerformanceMonitor       │
└───────────────────────────────────────────────────────────────────────────┘
```

## Authoritative Subsystems

| Subsystem | Source Path | Persistence | Responsibility |
| --- | --- | --- | --- |
| Kernel Composition | `src/kernel/kernel.ts` | Per-service | Instantiates and wires kernel services, including automatic window migration on workspace deletion. |
| Virtual Filesystem | `src/kernel/vfs/vfs-service.ts` | IndexedDB (`toolbox_vfs_v2`) | Hierarchical files, folders, Trash, quota enforcement, BroadcastChannel sync, and per-app `ScopedVfs`. |
| Isolated App Storage | `src/kernel/storage/isolated-storage.ts` | IndexedDB | Per-app partitioned key/value storage with quota tracking and uninstall cleanup. |
| Window & Workspace Managers | `src/kernel/window-manager/window-manager.ts`, `src/kernel/workspace-manager/workspace-manager.ts` | `localStorage` | Window z-order, bounds, snap/minimize/maximize/fullscreen, virtual workspaces, and automatic window migration. |
| Application Registry | `src/runtime/app-registry.ts` | IndexedDB (`toolbox_apps_v2`) | Authoritative metadata, dependency checks, SemVer update detection, version snapshots, and rollback. |
| Application Lifecycle | `src/runtime/lifecycle.ts` | `localStorage` (session + activity) | Install/update/uninstall locking, 10-state lifecycle model, instance/window synchronization, session recovery. |
| Host Bridge & Sandbox | `src/runtime/bridge/host-bridge.ts`, `src/runtime/hosts/iframe-host.tsx` | In-memory | Nonce-authenticated `MessageChannel` RPC gateway, rate limiting, permission enforcement, SSRF & traversal guards. |
| Interop Service | `src/runtime/interop.ts` | `localStorage` (default overrides) | Extension & MIME file associations, default intent preferences, bounded-timeout intent dispatch. |
| Notifications & Activity | `src/kernel/notifications/notification-service.ts`, `src/kernel/activity/activity-service.ts` | `localStorage` / In-memory | Priority, grouping, actionable notification deep links, per-item read/dismiss, cancellable background tasks. |
| Entitlements & Auth | `src/kernel/entitlements/entitlement-service.ts`, `src/kernel/auth/auth-service.ts` | Session / Server snapshot | Role & capability checks (`dev.studio.local`, `dev.publish`) enforced on runtime operations and UI. |

## Related Documentation

- [Application Lifecycle & Packaging](APPLICATION_LIFECYCLE_AND_PACKAGING.md)
- [SDK & System Services](SDK_AND_SYSTEM_SERVICES.md)
- [Inter-Application Communication & Filesystem](INTEROP_AND_FILESYSTEM.md)
- [Security & Trust Model](SECURITY_AND_TRUST_MODEL.md)
- [Platform 2.0 Evolution Report](PLATFORM_2_EVOLUTION_REPORT.md)
