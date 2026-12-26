# Toolbox Assistant — Security, Isolation & Privacy Controls

**Status:** Audited & hardened (verified locally)  
**Primary files:**
- [`src/runtime/assistant/loom-dev-env.ts`](../../src/runtime/assistant/loom-dev-env.ts)
- [`src/runtime/assistant/assistant-tools.ts`](../../src/runtime/assistant/assistant-tools.ts)
- [`src/runtime/assistant/active-project-registry.ts`](../../src/runtime/assistant/active-project-registry.ts)
- [`src/runtime/legacy-bridge/assistant-bridge.ts`](../../src/runtime/legacy-bridge/assistant-bridge.ts)
- [`src/runtime/bridge/host-bridge.ts`](../../src/runtime/bridge/host-bridge.ts)
- [`src/apps/assistant/AssistantApp.tsx`](../../src/apps/assistant/AssistantApp.tsx)
- [`src/apps/settings/SettingsApp.tsx`](../../src/apps/settings/SettingsApp.tsx)

---

## 1. Security Boundaries Enforced in Code

Security rules are enforced in runtime code rather than relying solely on model prompt instructions:

### 1.1 Cross-Conversation Project Ownership Isolation

- [`ActiveProjectRegistry`](../../src/runtime/assistant/active-project-registry.ts) tracks the active Loom project per conversation (`threadId`).
- [`VfsLoomDevelopmentEnvironment.assertWritableBy()`](../../src/runtime/assistant/loom-dev-env.ts) verifies that mutating tools (`loom_write_file`, `loom_patch_file`, `loom_delete_file`, `loom_add_dependency`, `loom_install_app`, etc.) only modify a project owned by the calling conversation unless explicitly opened/transferred by the user.
- Attempts by Conversation B to mutate Conversation A's active project are rejected deterministically.

### 1.2 Classic Web Project Write Protection

- [`assertNotLegacyWebProject()`](../../src/runtime/assistant/loom-dev-env.ts) detects existing Classic Web projects (`index.html` without `project.loom`) and blocks Loom scaffolding/write tools from overwriting them.

### 1.3 Strict VFS Path, Unicode & Argument Validation

- All Loom file tools normalize and reject `..`, null bytes, leading slashes, Windows drive prefixes, invalid Unicode/control characters, and paths escaping `/home/Projects/<slug>/`.
- `save_artifact` sanitizes filenames via `sanitizeArtifactFileName()` and restricts writes strictly to `/home/Documents/Artifacts/`.
- Dependency additions validate package names and semver specs before updating `project.loom`.
- File uploads enforce `MAX_ATTACHMENT_BYTES` (`15 MB`) and explicit MIME/extension allowlists in [`validateAttachmentFile()`](../../src/runtime/assistant/conversation-store.ts).

### 1.4 Destructive Action Confirmation Gates

- Deleting files (`loom_delete_file`), overwriting existing projects (`loom_create_project` with `overwrite: true`), installing packages/apps (`loom_install_app`), and deleting non-empty conversations all require explicit user confirmation before execution.
- Tool confirmations support Approve / Deny; denied actions transition to `status: 'denied'` and return a structured refusal to the model.

### 1.5 Sandbox & Runtime Isolation

- Previewed and installed Loom applications execute inside Toolbox's existing sandboxed iframe runtime (`src/runtime/bridge/sandbox-bootstrap.ts` + `src/runtime/bridge/host-bridge.ts`) with strict CSP and HostBridge permission checks.
- No duplicate runtime or weakened CSP was introduced for Assistant-built apps.

### 1.6 Gateway & Transport Hygiene

- Client requests to `/api/assistant/v2/chat` attach `X-Idempotency-Key` and `X-Turn-Id` (CORS-allowlisted in `server-assistant.js`) and respect server-enforced provider policies (`canSelect: false`; server strips client `provider`/`model` overrides).
- No API keys, JWTs, or auth tokens are stored in `project.loom`, `project.lock`, conversation exports, or client error banners.
- User-facing errors strip raw stack traces and internal payloads while surfacing clear, actionable retry/settings guidance.

---

## 2. Transparent Memory & Privacy Controls

Previously, Assistant memory (`Mind` facts) was injected silently with no inline toggle or per-fact deletion. This audit completed full user control:

1. **Global Learning Toggle (`assistantLearns`):**
   - Wired from `Settings → Assistant → Learn from conversations` and from the inline **Assistant Memory** dialog in the composer toolbar directly into `buildLegacyMindAndPersonaContext({ memoryEnabled })`.
   - When disabled, Mind facts are neither injected into outgoing prompts nor auto-learned.
2. **Inspect, Add, Forget Individual Facts, and Clear All:**
   - **Assistant Composer → Memory button:** Opens an inline Memory Manager dialog showing all remembered facts, a toggle for `assistantLearns`, a form to add a custom fact, per-fact **Forget** (`×`) buttons, and **Clear All**.
   - **Settings → Assistant → Remembered Facts (Mind):** Also supports per-fact **Forget** (`×`) deletion alongside **Clear All**.
3. **Conversation Deletion & Archiving:**
   - Deleting a non-empty conversation requires confirmation and permanently removes the thread and its branch history from persisted storage (`toolbox-assistant-threads-v1`).
   - Archiving moves threads out of the active sidebar list without destroying history and supports one-click restoration.

---

## 3. Known Security Boundaries & External Dependencies

- **Client-side VFS & LocalStorage:** Like all browser-native workspaces, local browser storage is scoped to the browser origin (`https://tlbox.app` or localhost); sensitive cloud sync relies on Supabase RLS and server-side auth.
- **Server-side AI Provider Routing:** Live AI completions depend on the Render backend (`server-assistant.js`) and configured upstream provider keys/quotas. Payload size enforcement (`< 64 KB` for multi-step Loom turns) is now guaranteed on the client side in `context-manager.ts` and `assistant-tools.ts`, eliminating the client-triggered `OPENAI_MAX_BYTES` overflow.
