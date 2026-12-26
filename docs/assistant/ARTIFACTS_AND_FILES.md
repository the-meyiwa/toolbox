# Toolbox Assistant — Artifacts & File Workflows

**Status:** Implemented & verified locally  
**Primary files:**
- [`src/runtime/assistant/assistant-tools.ts`](../../src/runtime/assistant/assistant-tools.ts)
- [`src/apps/assistant/AssistantRenderer.tsx`](../../src/apps/assistant/AssistantRenderer.tsx)
- [`src/apps/assistant/AssistantApp.tsx`](../../src/apps/assistant/AssistantApp.tsx)
- [`src/apps/assistant/assistant.css`](../../src/apps/assistant/assistant.css)
- [`tests/integration/assistant-platform-audit.test.tsx`](../../tests/integration/assistant-platform-audit.test.tsx)

---

## 1. Persistent Artifact Storage

Artifacts are first-class VFS files stored in `/home/Documents/Artifacts/` rather than ephemeral message bubbles.

### Naming & Safety

- Artifact filenames are sanitized via `sanitizeArtifactFileName()` to strip directory traversal segments (`..`, `/`, `\`), control characters, and unsafe punctuation.
- Supported artifact kinds include Markdown documents (`.md`), plain text (`.txt`), JSON (`.json`), CSV (`.csv`), HTML (`.html`), Loom source (`.loom`), and general source code files.
- Artifacts remain accessible across sessions in Toolbox **Files**, **Notes**, **Text Editor**, **Developer Studio**, and any subsequent Assistant conversation.

---

## 2. Assistant Artifact Tools

Registered in [`src/runtime/assistant/assistant-tools.ts`](../../src/runtime/assistant/assistant-tools.ts):

| Tool | Purpose | Permission / Side Effect |
| --- | --- | --- |
| `save_artifact` | Creates or updates a persistent file under `/home/Documents/Artifacts/<name>` and emits a structured `kind: 'artifact'` card | Writes to user VFS under `/home/Documents/Artifacts/` |
| `list_artifacts` | Lists saved artifacts in `/home/Documents/Artifacts/` with file paths and sizes | Read-only VFS listing |
| `read_artifact` | Reads an existing saved artifact back into conversation context for iterative editing | Read-only VFS read |

Users can also save **any** completed Assistant message directly as an artifact using the **Save** action on the message toolbar (`Save as artifact` → writes `/home/Documents/Artifacts/<slug>-<timestamp>.md` and provides immediate feedback).

---

## 3. Inline `ArtifactCard` Component

Rendered by [`src/apps/assistant/AssistantRenderer.tsx`](../../src/apps/assistant/AssistantRenderer.tsx) whenever a tool returns a structured `kind: 'artifact'` block:

- **Header metadata:** Displays artifact title, VFS path, format badge, and byte/line indicator.
- **Rendered / code preview:** Formats Markdown/text cleanly with syntax-safe rendering (no raw HTML injection).
- **Inline Edit & Save:** Clicking **Edit** switches the card into an inline editor; clicking **Save** persists edits directly back to the same VFS path (`/home/Documents/Artifacts/...`) and shows saved confirmation.
- **Direct actions:**
  - **Copy** content to clipboard.
  - **Download** to the host device via Blob download.
  - **Open in App** (launches the appropriate Toolbox application for the file path via the host app registry).

---

## 4. Interoperability with Toolbox Files & Loom Projects

- **Assistant → Files:** Saved artifacts appear immediately in Toolbox Files under `/home/Documents/Artifacts/`.
- **Files → Assistant:** Users can attach any VFS file directly from the composer's **Attach from Toolbox Files** picker or reference it via `read_file` / `read_artifact`.
- **Assistant → Loom → Developer Studio:** Loom applications live under `/home/Projects/<slug>/` and use dedicated `LoomAppPreviewCard` and `LoomDiagnosticsCard` structured renderers, with one-click **Open in Developer Studio** handoff preserving all source files and active project context.

---

## 5. Verification Status

| Workflow | Verification |
| --- | --- |
| `save_artifact` → `list_artifacts` → `read_artifact` round-trip in VFS | Verified locally (`assistant-platform-audit.test.tsx`) |
| Path-traversal filename sanitization in `save_artifact` | Verified locally (`assistant-platform-audit.test.tsx`) |
| Message toolbar **Save** action creating VFS artifact | Verified locally (`assistant-platform-audit.test.tsx`) |
| Inline `ArtifactCard` render, edit, save, copy, and download controls | Verified locally (`assistant-platform-audit.test.tsx`, `tsc`, production build) |
