# Workspace action contract

The Assistant discovers capabilities, proposes typed inputs, and calls the shared executor. Notes, Mind, Calendar and Files retain their existing authoritative stores. Saved changes are checked against persistence; computed previews are checked against their output, not described as saved.

## Use an action

```js
import { actions } from '../js/lib/actions/workspace.js';

const read = await actions.execute('notes.read', { id: noteId });
const updated = await actions.execute('notes.update', {
  id: noteId, body: 'Revised text',
}, {
  expectedVersion: read.resource.version,
  requestId: crypto.randomUUID(),
  scope: 'notes',
});
```

Discover actions through `actions.discover()`; descriptions and input schemas come from the registered definitions. Model-facing tools are `discover_actions`, `execute_action`, `execute_action_task`, `get_action_task`, and `undo_action`. Discovery is offered even on the quick lane. Existing keyword groups remain a performance hint and continue loading specialist tools.

Each definition supplies `name`, `domain`, `description`, `inputSchema`, `effects`, `requires`, `execute`, and `verify`. Optional `prepare` captures the current version and previous state; `outputSchema` validates domain output; `review` requires a trusted application confirmation callback; `undo` restores a previous state only when it has not changed since execution. Permissions are checked against the existing Toolbox tool registry, and a scoped caller cannot execute another domain's actions.

Inputs are validated before a write. Notes and Calendar updates require a version. Mind corrections also compare versions when supplied, and recheck inside Mind's serialized transaction. Results preserve existing renderer fields and add `actionStatus`, `actionId`, `resource`, `verification`, and `undo.available`.

## Task recovery and idempotency

`actions.runTask({ id, title, steps })` executes a plan sequentially and stops at its first failure. Each step contains `{ action, input, expectedVersion? }`. Input values can use `{"$ref":{"step":0,"path":"artifactRef"}}` to reference an earlier verified result. Forward, missing, prototype and unsuccessful references fail before execution. Reusing the task identifier with the same plan skips completed steps. An altered plan needs a new task identifier. This is explicit dependency resolution, not an autonomous planning engine.

Receipts and tasks are saved under an account-scoped journal key. Identical request identifiers replay their receipt; changing arguments with the same identifier is a conflict. A running receipt left by an interruption refuses to re-execute a potentially completed write. The Assistant must inspect the current resource before proposing a fresh attempt. A failure before execution can be retried when resuming. Successful partial work is preserved.

The latest 24 completed receipts retain full result/previous-state data for supported Undo operations. Older receipts retain completion metadata for deduplication. Notes create/update and Calendar create/update support Undo; forgetting a memory and cancelling an event do not. The journal is local to this browser, not a server-side cross-device execution ledger. Browser Web Locks serialize action execution across tabs when available; Mind continues using its IndexedDB transaction. These mechanisms do not make a multi-domain task atomic.

## Existing integration

- Existing `create_note`, `list_notes`, `get_note`, `update_note`, Calendar create/update/cancel, and Mind remember/update/forget calls use action adapters. Legacy `update_memory` uses the same executor while retaining its existing memory policy.
- Inline Notes applies drafts through Notes actions; its reasoning endpoint still has no external tools. Editor reads/writes use the extracted Notes store. General Notes editing and Mind graph/layout operations retain their existing domain transactions.
- Calendar's form, drag, duplicate, and delete controls use the shared executor. Imports retain the existing iCalendar engine.
- Mind dates remain derived Calendar entries with stable source identifiers. Existing commit events refresh Calendar. Corrections and forgetting affect that same projection; no copied events or new synchronization store are introduced. Date detection outside Mind remains right-click only.

## Specialist migration

`discover_actions` now accepts `query` and scopes including `files`, `documents`, `data` and `toolbox`. The existing tool registry supplies matching tools and category summaries. `toolbox.describe` lazily loads the selected module and returns its real modes/options and `headless` versus `interface` support. `toolbox.run` executes only declared headless capabilities, validates options and explicit file references, and refuses to fall back to opening the interface. `toolbox.open` verifies navigation separately. Registry permissions are rechecked for the selected tool.

Files actions list, read, create, update, and explicitly save previews through the existing filesystem. Writes refuse stale edits or accidental overwrites. Existing Assistant create/read calls use adapters. Other Files operations retain their existing implementations and deletion confirmations; they are not yet all migrated to the new contract.

Documents (`documents.create`) use the existing document exporters; `data.analyze`, `data.chart` and `data.create_csv` use the existing data capabilities. Their legacy Assistant calls also use these adapters when loaded. Documents and CSV outputs no longer automatically save. The existing download card offers Save to Files; charts offer Save chart (PNG). Save failures remain retryable and never display Saved. CSV analysis respects quoted cells and the requested metric.

Outputs expose an `artifactRef`. Saved file references carry permanent ID, advisory path/location, owner and content revision. References are checked for ownership and staleness before chaining; rename preserves identity. Recent retains Assistant preview drafts for seven days in IndexedDB, bounded to 100 drafts / 100 MB per account, independently of its 24-item quick list. Reload can recover these same references. Expired or evicted references fail explicitly. Save to Files offers a shared destination choice. See [Files contract and rollout](files-contract.md) for format-aware reading and the required additive SQL migration.

`tests/fixtures/assistant-capabilities.html` uses isolated storage and simulated online metadata to verify Files loading, search during a token refresh, document previews and explicit saves. No production account writes are involved.

The existing tool-pack registry accepts an `actions` array. It registers those definitions and derives model declarations from their schemas. Existing specialist packs remain usable; their results receive a common action status, but verification is marked `passed: null` until a real verifier is supplied. They must not be presented as verified saved changes merely because a tool returned success.

```js
registerToolPack({
  id: 'specialist',
  actions: [{
    name: 'specialist.compute', domain: 'specialist',
    description: 'Compute a specialist result',
    inputSchema, outputSchema,
    effects: ['reads:specialist'], requires: ['specialist:read'],
    execute, verify,
  }],
});
```

Tests cover validation, scope, conflict detection, duplicate writes after reload, review, cancellation, partial-task resume, Undo, semantic discovery in the Assistant loop, and real Mind/Calendar projections. `tests/fixtures/unified-actions.html` mounts real Notes and exercises shared actions with an isolated test account and a mock writing response.
