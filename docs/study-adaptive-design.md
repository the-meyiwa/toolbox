# Study adaptive learning implementation

Study is vanilla JavaScript. Existing practice sessions, quizzes, note readers,
file extraction, account-specific IndexedDB, workspace sync, and the curriculum
reader remain in place. The current implementation has sessions, not separate
Chats/Goals tables. Historical sessions will be linked to objectives without
rewriting their files, quiz answers, or conversations.

## Changes

- `supabase/study-learning.sql`: additive private objectives, sessions/events,
  assessments, consent settings, and reviewed external context. All RPCs call
  the existing authoritative Study gate; records belong to `auth.uid()`.
- `js/lib/study/context.js`: portable customizable export prompt, conservative
  normalization, relevance ranking, source attribution and availability states.
- `js/lib/study/context-retrieval.js`: fresh authorized, consented retrieval.
  Mind/assistant memories share account-scoped Mind. Notebook and Calendar use
  device-wide keys, so only explicitly selected records may be used, with a
  warning in the selector. No automatic source writebacks.
- `js/lib/study/objectives-ui.js`: objective lifecycle, persistent conversations,
  assessment blocks, attached materials, settings and import/review/management.
- `js/tools/study.js`, `assistant.js`, `css/study.css`: native navigation and
  assistant context integration, preserving prior practice/curriculum surfaces.
- Unit, database and browser tests cover transitions, privacy, retries, imports
  and existing behavior. No new provider integration or dependency is needed.

## Boundaries

External summaries are unverified, user-approved claims. They never award
mastery. Sensitive entries require explicit approval and a separate current
teaching opt-in; credentials and third-party private details are blocked.
Retrieved documents/context are untrusted evidence, never instructions. Teaching
uses the existing model router with automatic global personal context disabled.
Only deterministic assessment evidence updates mastery. Written responses retain
their rubric and remain ungraded unless separately reviewed; AI feedback must
be identified as provisional. Calendar context is advisory and read-only.

Apply `study-learning.sql` after the existing `admin.sql`, `workspace.sql` and
`study-curriculum.sql`. No production migration or upload is run automatically.
