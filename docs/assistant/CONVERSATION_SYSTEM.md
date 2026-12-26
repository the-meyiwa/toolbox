# Toolbox Assistant — Conversation & Message Revision System

**Primary Modules:** [conversation-store.ts](../../src/runtime/assistant/conversation-store.ts), [AssistantApp.tsx](../../src/apps/assistant/AssistantApp.tsx)

---

## 1. Thread Lifecycle Management

* **Persistence**: Stored in `sdk.storage` (`assistant_threads_v3`) with automatic migration from `assistant_threads_v2`, plus debounced (2.5s) cloud sync for authenticated Supabase users (`fetchAssistantConversationsFromCloud` / `saveAssistantConversationToCloud`).
* **Startup Behavior (`assistantOpenTo`)**: Respects Settings (`'new'` starts a fresh conversation while keeping history; `'last'` restores the most recently active non-archived thread).
* **Organisation & Filtering**:
  * **Active / Archived** segmented filter (`archived?: boolean`) with live archived count.
  * **Recent / A–Z** sorting (`sortAndFilterThreads()`), always keeping pinned threads at the top.
  * **Full-Text Search**: Matches across both conversation titles and message text.
  * **Safe Deletion**: Deleting a non-empty conversation requires confirmation via an accessible dialog (`Delete conversation`); empty threads delete immediately.
  * **Per-Thread State**: Unsent composer drafts (`draftsRef`) and active Loom project bindings (`activeProjectSlug`) are isolated per thread and preserved across navigation.

---

## 2. True In-Place Message Editing & Conversation Branching

When a user clicks **Edit message** on any earlier user message:

1. An inline editor opens directly inside that user message bubble (`Save & Send` / `Cancel`, `Escape` cancels, `Cmd/Ctrl+Enter` submits).
2. On commit, any in-progress generation is aborted cleanly.
3. `prepareUserMessageEdit()` snapshots the original user text, preserved attachments, and all downstream `uiMessages` and `apiMessages` into `msg.branches[]` — guaranteeing `assistant(tool_calls) → tool` pairs are never split (`splitApiAtUserTurnIndex()`).
4. The edited user message replaces the original in place (tagged `(edited)`), obsolete downstream messages are removed from the active view, and regeneration runs immediately with the preserved attachments.
5. Whenever `msg.branches.length > 1`, a compact `‹ 2/2 ›` revision switcher appears on the user message. `switchMessageBranch()` saves any new downstream turns on the current branch before restoring the selected branch's exact `uiMessages` and `apiMessages`.

---

## 3. Message Actions

* **User messages**: Revision switcher (when branched), Copy, Edit (in-place), Delete turn.
* **Assistant messages**: Copy, Speak/Stop, Save as Artifact (`/home/Documents/Artifacts/`), Continue generating, Feedback (`Helpful` / `Needs improvement`), Retry/Regenerate (preserving original attachments), Delete.
* **Error cards**: One-click **Retry** (re-runs the failed user prompt without retyping), **Open Settings**, and **Dismiss**.
