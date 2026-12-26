# Toolbox: Comprehensive Architectural Discovery & Technical Dossier

> **Status:** Read-only architectural audit completed against the live repository (`toolbox@2.0.0`, Vite 6 + React 19 + TypeScript 5.7).
> **Purpose:** Establish a verified, implementation-level technical map of Toolbox to inform the future design and integration of a native programming language and compilation toolchain.

---

## Executive Overview

Toolbox is a **browser-native modular computing environment** built as a single-page TypeScript/React 19 application bundled with **Vite 6** (`package.json:1-79`, `vite.config.ts:1-124`), backed by a **Cloudflare Worker** edge gateway (`wrangler.jsonc`, `worker/index.js`) with **Cloudflare R2** object storage (`worker/storage.js`), a **Render-hosted Node.js API & WebSocket relay** (`server.js`, `server-handler.js`, `render.yaml`), **Supabase** (Auth + PostgreSQL), and **Daytona** remote Linux sandboxes (`@daytona/sdk`).

Critically for future programming language design, Toolbox **already implements a strict null-origin sandbox execution runtime** (`src/runtime/hosts/iframe-host.tsx`, `src/runtime/bridge/sandbox-bootstrap.ts`, `src/runtime/bridge/host-bridge.ts`) and a **SHA-256 integrity-verified `.tbapp` package format** (`src/runtime/packaging.ts`). Third-party and developer-authored applications do **not** require React or TypeScript compilation into the host bundle—they execute inside `<iframe sandbox="allow-scripts">` with a strict Content Security Policy (`connect-src 'none'`) and communicate with the Toolbox kernel exclusively over a nonce-authenticated `MessageChannel` RPC bridge (`window.Toolbox`).

### Evidence Classification Legend

Every architectural claim across this dossier is classified using the following tags:

| Tag | Meaning |
| --- | --- |
| **IMPLEMENTED** | Verified directly in source code and actively wired at runtime. |
| **PARTIALLY IMPLEMENTED** | Core code exists, but notable capabilities or enforcement layers are incomplete. |
| **MOCKED** | Simulated, stubbed, or placeholder behaviour. |
| **PLANNED** | Referenced in comments, types, or docs without runtime implementation. |
| **UNKNOWN** | Cannot be conclusively determined from repository inspection alone. |

---

## Document Index

| # | Document | Focus |
| --- | --- | --- |
| 1 | [README.md](./README.md) | Executive overview, dossier index, investigation scope, and major findings |
| 2 | [SYSTEM_ARCHITECTURE.md](./SYSTEM_ARCHITECTURE.md) | Repository stack, layered architecture, shell comparison, and dependency map |
| 3 | [BOOT_AND_EXECUTION.md](./BOOT_AND_EXECUTION.md) | Startup sequence, kernel/runtime boot, execution models, and lifecycle states |
| 4 | [APPLICATION_ECOSYSTEM.md](./APPLICATION_ECOSYSTEM.md) | `AppRegistry`, `AppManifest`, capabilities, commands, Store catalog, and distribution |
| 5 | [SDK_AND_INTEROPERABILITY.md](./SDK_AND_INTEROPERABILITY.md) | `ToolboxSDK`, `HostBridge` RPC protocol, intents, file associations, and legacy bridges |
| 6 | [AUTHENTICATION_AND_SECURITY.md](./AUTHENTICATION_AND_SECURITY.md) | Supabase Auth, roles, `EntitlementService`, Developer Studio gating, and sandbox boundaries |
| 7 | [STORAGE_AND_DATA.md](./STORAGE_AND_DATA.md) | IndexedDB (`VfsService`, `IsolatedStorageService`, `AppRegistry`), `localStorage`, R2, and Postgres |
| 8 | [BACKEND_AND_INFRASTRUCTURE.md](./BACKEND_AND_INFRASTRUCTURE.md) | Cloudflare Worker, Render Node server, API routes, WebSockets, and deployment topology |
| 9 | [DEVELOPER_STUDIO.md](./DEVELOPER_STUDIO.md) | Developer Studio internals, CodeMirror 6 editor, project structure, preview, and packaging |
| 10 | [ASSISTANT_AND_SERVICES.md](./ASSISTANT_AND_SERVICES.md) | Assistant tool calling, capability discovery, Developer Plugins, notifications, and event bus |
| 11 | [LANGUAGE_AND_COMPILER_COMPATIBILITY.md](./LANGUAGE_AND_COMPILER_COMPATIBILITY.md) | Execution constraints, compiler output contract, LSP/CodeMirror compatibility, and **Part VII: Final Architectural Assessment (14 Questions & Dependency Order)** |
| 12 | [ARCHITECTURAL_GAPS.md](./ARCHITECTURAL_GAPS.md) | Verified technical debt, security gaps, scalability limits, and compiler blockers |
| 13 | [SOURCE_CODE_INDEX.md](./SOURCE_CODE_INDEX.md) | Indexed map of core source files, responsibilities, and exported interfaces |

---

## Major Findings Summary

1. **Framework Reality (`IMPLEMENTED`)**: Toolbox is **Vite 6 + React 19 + TypeScript 5.7** (`package.json`), *not* Next.js. There is no file-system router; navigation is state-driven inside `ToolboxApp` → `StandardShell` / `DesktopShell`, with hash/event compatibility via `src/runtime/legacy-bridge/shell-bridge.ts`.
2. **Three Distinct Application Execution Models (`IMPLEMENTED`)**:
   * **System Applications** (`class: 'system'`, `runtime.mode: 'native'`): Lazy-loaded React components sharing the host JS realm, wrapped in `NativeErrorBoundary` (`src/runtime/hosts/native-host.tsx`).
   * **Built-in Store Tools (~180+ legacy tools)** (`class: 'community'`, `runtime.entry: 'rebirth-store:<legacyId>'`): Manifest declares `sandbox-iframe`, but `AppWindowHost` (`src/runtime/hosts/AppWindowHost.tsx:78-86`) routes verified `isBuiltinRebirthStoreTool()` entries through `NativeHost` into the host DOM.
   * **Sandboxed Third-Party / Developer Apps** (`class: 'community' | 'private'`, `runtime.mode: 'sandbox-iframe'`): Executed in null-origin `<iframe sandbox="allow-scripts" srcDoc={...}>` with CSP `default-src 'none'; script-src 'unsafe-inline'; connect-src 'none'` (`src/runtime/bridge/sandbox-bootstrap.ts:4-5`) and optional isolated worker execution (`AppWorkerRunner`, `src/runtime/hosts/worker-host.ts`).
3. **Zero-Change Compiler Target Already Exists (`IMPLEMENTED`)**: An external compiler that emits a valid `toolbox.app.v1` `.tbapp` JSON package (`manifest` + `{ html, css, js, workerJs?, files? }` + SHA-256 `integrity`) can be imported, previewed, installed, and executed by Toolbox **today without modifying `AppRuntime`**.
4. **CSP Constraints for Future Compilers (`IMPLEMENTED`)**: `SANDBOX_CSP` blocks `wasm-unsafe-eval`, external `<script src>`, `blob:` scripts, and direct `fetch()` (`connect-src 'none'`). Compiled apps must either target inline ES2022 JavaScript (`source.js`) or Toolbox must explicitly extend `SANDBOX_CSP` and `AppSourceBundle` to support WebAssembly / ES modules.
5. **Client-Side vs Server-Side Security Boundaries (`PARTIALLY IMPLEMENTED`)**: Sandbox isolation, permission prompts, and Developer Studio role gating (`EntitlementService`) are enforced in the browser. Cloud storage (`worker/storage.js` + R2), Linux sandboxes (`server-lib/environments/`), billing (`server-billing.js`), and Assistant AI gateways (`server-assistant.js`) validate Supabase JWTs server-side. There is **no** server-side app registry, package signing authority, or Developer Studio backend API yet.
