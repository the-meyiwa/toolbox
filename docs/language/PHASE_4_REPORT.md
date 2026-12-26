# Loom Phase 4 — Final Implementation Report

**Initiative:** Native Loom Language Support in Toolbox Developer Studio  
**Status:** Complete & Verified  
**Branch:** `rebirth`

---

## 1. Summary of Deliverables

Phase 4 connects Loom's existing compiler, standard library, Toolbox target adapter, canonical formatter, and test runner directly into Toolbox Developer Studio via an off-main-thread Web Worker language service and a native CodeMirror 6 integration—without duplicating any compiler logic or weakening Toolbox's sandbox security model.

### New Packages & Modules
1. **`packages/lang-language-service/`** — Compiler-backed IDE & Worker Language Service:
   * `protocol.ts`: Typed worker RPC protocol (`WorkerRequest` / `WorkerResponse`), diagnostics, symbols, completion, hover, locations, permission inspection, build, script run, test run, and format responses.
   * `documents.ts`: `WorkspaceDocumentStore` implementing `SourceHost` with per-file monotonic version tracking, AST caching, rename/delete invalidation, and stale-update rejection.
   * `symbols.ts`: Compiler-backed workspace symbol indexer distinguishing identically named symbols across scopes and modules, supporting cross-module Go to Definition, scope-aware Find References, Document Symbols, and Workspace Symbols.
   * `completion.ts`: Context-aware completion for Loom keywords, local scope bindings, `use std/*` / `toolbox/*` / local relative imports, and `alias.` members with Toolbox permission metadata.
   * `hover.ts`: Hover provider displaying signatures, mutability/visibility, declaration locations, `std/*` & `toolbox/*` documentation, and required Toolbox permissions.
   * `service.ts`: `LoomLanguageService` with strict multi-workspace isolation, generation-based incremental caching, Toolbox target diagnostics (`E401`–`E409`), deduplicated Permission Inspector provenance, canonical formatting (reusing `packages/lang-cli/formatter.ts`), builds, portable script execution, and `std/test` execution.
   * `worker.ts`: Shared `createWorkerDispatcher` + real ES module Web Worker bootstrap (`self.addEventListener('message', ...)`).
   * `client.ts`: `LoomWorkerClient` managing request correlation, obsolete diagnostics cancellation (`LoomWorkerCancelledError`), stale-response rejection, crash status reporting (never falling back to blocking main-thread compilation), and `restart()` recovery with automatic workspace re-hydration.
2. **`packages/lang-editor/`** — Native CodeMirror 6 Loom Integration:
   * `syntax.ts`: Native Loom `StreamLanguage` tokenizer covering the complete Phase 1–3 grammar (`choice`, `trait`, `implement`, `worker fn`, `#{}` maps, `"${expr}"` interpolation, nested `/* */` comments, escape validation), `commentTokens`, `closeBrackets`, and brace-aware `loomFoldService`.
   * `extensions.ts`: `createLoomIdeExtensions` wiring `@codemirror/lint`, `@codemirror/autocomplete`, `hoverTooltip`, `F12` / `Mod-Click` Go to Definition, `Shift-F12` Find References, and `Shift-Alt-F` Format Document to `LoomWorkerClient`.
3. **Toolbox UI & Developer Studio Integration**:
   * `src/apps/code-editor/CodeMirrorPane.tsx`: Recognizes `.loom` files natively via `loomLanguage()`, adds `extraExtensions` (`Compartment`), `revealLocation`, `goToLine()`, and dark/light theme styles for lint underlines and autocomplete tooltips.
   * `src/apps/developer-studio/LoomWorkspacePanel.tsx`: Full Loom IDE workspace (4 starter templates, Explorer with New/Rename/Delete/Save, multi-file tabs, toolbar commands `Check`/`Build`/`Test`/`Format`/`Clean`/`Commands`/`Run`, Command Palette `Ctrl/Cmd+Shift+P`, Diagnostics/Tests/Permissions/Output/Symbols bottom panel, status bar, and worker crash recovery banner).
   * `src/apps/developer-studio/DeveloperStudioApp.tsx`: Restrained `Web | Loom` mode toggle (defaulting to `Web`), automatic Loom project detection on Open from `/home/Projects/<slug>`, live `SandboxFrame` preview launch, and direct `Install Locally` / `Export .tbapp` integration.
   * `legacy-toolbox/js/lib/file-icons.js`: Type-aware icon mappings for `.loom`, `.lock`, and `.tbapp`.

---

## 2. Verification & Test Evidence

All verification steps were executed after the final edit:

| Check | Command | Result |
| --- | --- | --- |
| TypeScript check | `npx tsc --noEmit` | **Passed (0 errors)** |
| Phase 4 Unit & LS Tests | `tests/unit/lang-editor-and-ls.test.ts` | **9 / 9 passed** |
| Phase 4 Studio Integration Tests | `tests/integration/developer-studio-loom.test.tsx` | **4 / 4 passed** |
| Full Toolbox Test Suite | `NODE_OPTIONS="--no-experimental-webstorage" npx vitest run --exclude tests/integration/linux-environment.test.ts` | **41 passed, 1 skipped (42 files); 207 passed, 9 skipped (216 tests)** |
| Production Build (Vite) | `npm run build` | **Passed in 17.25s** (emits dedicated worker chunk `dist/assets/worker-DxT6Dlwt.js`, 250.86 kB) |
| Package Isolation Guard | `grep` boundary check across `lang-core`, `lang-stdlib`, `lang-codegen-js`, `lang-target-toolbox` | **Passed (0 boundary violations)** |
| Phase 0 Baseline Integrity | `git status --short packages/lang-prototype` | **Untouched (frozen)** |

### Defects Caught & Fixed During Phase 4 Verification
1. **Toolbox SDK Hover Precedence (`hover.ts`)**: Checking external `alias.member` signatures before local symbol-occurrence lookup ensures hovering `storage.set` reliably displays `permission: "storage"` alongside its signature.
2. **Permission Provenance Deduplication (`service.ts`)**: Deduplicated `permissionUses` by `permission::file:line:col:api` so identical call sites do not render duplicate provenance pills in the Permission Inspector.
3. **Auto-Opened Project Mount Race (`LoomWorkspacePanel.tsx`)**: Initialized workspace file state directly from `loadedProject?.files` and guarded the reload effect against the initial mount nonce so opening a saved Loom project from `/home/Projects/<slug>` immediately hydrates the worker with the opened project rather than the default template.

---

## 3. Security & Non-Regression Verification

* **Sandbox Integrity**: Compiled Loom apps rendered in Developer Studio preview run inside `iframe[sandbox="allow-scripts"]` with Toolbox's intact `SANDBOX_CSP` (verified directly in `developer-studio-loom.test.tsx`).
* **Entitlement Gating**: Developer Studio remains protected by `dev.studio.local` entitlement checks.
* **Classic Web Mode**: All existing Developer Studio, System Apps, Desktop Shell, Tools Manager, and Phase 0–3 Loom tests passed with **0 regressions**.
* **Zero New NPM Dependencies**: Built entirely on already-installed `@codemirror/*` packages and Toolbox's existing design system.

---

## 4. Explicitly Deferred Items (Phase 5+)

* **Full Lezer Incremental LR Grammar (`@lezer/lr`)**: Phase 4 ships a complete, grammar-accurate CodeMirror 6 `StreamLanguage` tokenizer + brace-aware `loomFoldService`. Upgrading to a compiled Lezer LR parser for incremental AST-based structural selection remains an optional Phase 5 enhancement.
* **Source-Map Runtime Stack Decoding in Studio Console**: Emitted Source Map v3 is produced by `lang-codegen-js`; wiring iframe `window.onerror` `lineno`/`colno` decoding in `sandbox-bootstrap.ts` + Studio Console is deferred to keep `sandbox-bootstrap.ts` untouched in Phase 4.
* **Remote Package Registry & LSP Bridge**: Server-side package publishing/signing and a standalone JSON-RPC 2.0 LSP stdio/WebSocket adapter for external editors (VS Code / Neovim) are scheduled for Phase 5.
