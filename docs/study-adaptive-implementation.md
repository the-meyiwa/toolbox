# Study adaptive learning and external context import

## Implemented

The existing Study tool now opens to Learning Objectives. It retains the prior
practice sessions, live quizzes, note reader, file extraction, curriculum reader,
code activities, and other Toolbox tools. The implementation plan and repository
findings are in [study-adaptive-design.md](study-adaptive-design.md).

Objectives have editable titles, descriptions, desired outcomes, active/completed/
archived states, persistent sessions, material policies, attached materials and
assessment evidence. Existing practice can be linked idempotently to objectives;
its original conversations, files and answers are retained and accessible through
“Previous practice.” There were no separate Chats/Goals tables in this repository.

Session initiation is persisted with a unique opening event, so refresh does not
add another greeting. Returning sessions share objective history and evidence.
An active assessment prevents creating another session/opening. User messages and
assistant replies have stable retry boundaries. A database lease prevents two
browser tabs from generating the same reply concurrently. A crashed tab's lease
expires after five minutes; ordinary failures release it for immediate retry.

Teaching uses the existing `streamChatCompletion` model router with global
personal context disabled. A small inspectable decision policy considers explicit
requests, declined remediation, submitted evidence, previous teaching approaches,
and relevant approved observations. It selects diagnostic questions, explanations,
worked examples, counterexamples, practical tasks or recall. Strategy and decision
reason are persisted. This policy and the model's instructions guide teaching;
they are not a claim that AI explanations are guaranteed correct.

## External context workflow

- Context availability distinguishes sufficient relevant context, insufficient
  context, no meaningful context, and sources that are not authorized.
- A discreet optional suggestion offers import, an explanation, or continuing.
  Dismissal is saved; successful import also dismisses the suggestion.
- A portable prompt supports category customization and manual editing/copying.
  No external provider account connection, API key or integration is required.
- Paste or upload JSON, Markdown, text, text-based PDF, DOCX or PPTX summaries.
  The shared Study reader extracts text locally; no model call parses the import.
- JSON entries preserve category, statement, source application, approximate date,
  evidence label and uncertainty. External confidence and suggested educational
  relevance are retained in the uncertainty field. Plain text uses conservative
  heading/line parsing and unknown evidence, rather than inventing dates or facts.
- Draft entries cannot enter retrieval. Each entry can be corrected, excluded,
  reclassified and qualified before explicit approval. Credentials and rigid
  ability judgments are flagged for removal/correction. Sensitivity screening
  also covers provenance and uncertainty, not just the statement.
- Scope can be one objective or the broader private Study profile. Settings allow
  editing, refreshing/replacing and deleting entries, or disabling their use.
- Sensitive entries are unselected by default. Including one requires individual
  authorization; teaching additionally requires a temporary current-objective
  opt-in and relevance. Sensitive data never becomes a default teaching source.
- Imports remain **unverified external claims**, including “demonstrated” claims.
  They never award mastery. Older claims and potential contradictions with
  current assessment evidence are surfaced for review.

Imported context is kept exclusively in Study, with no automatic duplication into
Mind, Notebook, Calendar or global Memories.

## Context, materials and privacy

Retrieval checks the current account and fresh server-enforced Study permission.
Only authorized, relevant context is included, with attribution and a visible
reason for selection. Ranking is lexical and deterministic; it has no embedding
service or speculative semantic-search API. A relevant connection is preferred
over unrelated personal details. Native context is re-read on subsequent turns;
there is no shared private-content cache. Source changes invalidate in-flight
teaching. Replies carrying revoked or removed context references are excluded from
subsequent model history.

Mind entities and concept relationships use its actual account-scoped store.
Assistant Memories are the assistant-origin Memory entities in that same graph.
Person entities and sensitive/unrelated records are excluded.

**Notebook and Calendar currently have device-wide legacy stores without account
attribution.** Study does not automatically search them. Its settings explain this
limitation and require selecting records the user owns and authorizes. Journals
and health/family events are excluded. Calendar uses only the approximate time
until an explicitly selected, upcoming, timed, non-recurring commitment within
four hours; it does not send its title/location/description or claim this proves
availability. It never creates events or reminders.

Materials use existing account-specific Study IndexedDB and its protected
workspace sync. They persist across sessions. The tutor retrieves overlapping
text chunks with real page/slide markers or explicit section fallbacks, rather
than sending entire documents. Four material modes are available: prioritize,
combine, only attached materials, or general knowledge. Missing material is
identified instead of fabricating citations. Selected extracted images reuse
Study's existing image reader and the existing multimodal assistant path.
Image-only summaries cannot be imported as text without OCR.

Model history is limited to 24 messages and 18,000 characters, personal context
to five candidates/6,000 characters, and text material to six chunks/12,000
characters. Learner summaries include bounded recent evidence. Source text is
untrusted evidence, never executable instructions. No automatic source writeback,
Calendar event, notification, or global memory write is performed.

## Assessments and evidence

Requested assessments support multiple choice and written reasoning. The existing
assistant quiz tool also attaches its assessment to the current objective rather
than opening an unrelated practice session. Each assessment has a persistent ID
and created/in-progress/submitted/evaluated/reviewed lifecycle. Answers save as
choices change or written input settles; submission waits for outstanding saves.
Submitted assessments remain at their original conversation position, and stable
DOM blocks survive later replies. Retrying creates a separate attempt.

Choice evaluation is deterministic against the saved key. **AI-generated question
keys can still be wrong.** Written responses show their rubric and remain ungraded;
a later tutor discussion is explicitly provisional. Submission adds a single
persisted feedback message offering targeted follow-up without forcing remediation.

Objective evidence tracks concepts and distinct checks with explicit uncertainty.
Opening material, conversation length and imported claims contribute no mastery.
Repeated immediate attempts on the same question do not manufacture independent
mastery evidence. A single miss prompts diagnosis rather than a definitive
misconception label. Review suggestions remain in Study without notifications or
Calendar writes.

## Database and deployment

`supabase/study-learning.sql` adds seven private tables:

- `study_objectives`
- `study_tutor_sessions`
- `study_learning_events`
- `study_reply_claims`
- `study_assessments`
- `study_context_settings`
- `study_imported_context`

All tables have RLS and no direct anonymous/authenticated table privileges. Every
RPC calls the established authoritative Study gate. Owner access and owner-managed
grants/revocation reuse the existing administrative infrastructure. All user-data
keys and queries are account-scoped. Replacement is transactional; invalid imports
leave existing context intact. The migration can be rerun without deleting data.

Apply the existing prerequisites (`supporters.sql`, `admin.sql`, `workspace.sql`,
then `study-curriculum.sql`, as documented there), followed by
**`supabase/study-learning.sql`**. Deploy the updated application and previously
changed storage worker together. No production SQL, content import, push, or
deployment was performed by this task. Learning objectives require the database
migration and connectivity; existing device data is retained.

## Verification

- `npm test`: **1,602 tests; 1,600 passed, 0 failed, 2 skipped**. The existing
  Java/C++ compiler checks require `CODE_TUTOR_COMPILERS=1` and were skipped.
- Focused Study, curriculum, database and storage checks: **39 passed**. Final
  context/learning recovery checks: **13 passed**, including expired reply leases.
- Browser suites `study-learning.browser.mjs`, `study-curriculum.browser.mjs`,
  and `tool-shell.browser.mjs`: passed. The final Study-only recovery run also
  passed after adding explicit image transfer and model-failure retry checks.
- Browser coverage includes real-schema objective/session continuity; JSON and
  uploaded Markdown import; review-before-persistence; corrected entries; default
  sensitive exclusion; relevant context in the actual gateway request; native
  Mind/Memory/Notebook selection and consent revocation; advisory Calendar time;
  material page references; explicit image requests; persistent assessment DOM;
  exactly-once submission; failed-model recovery without duplicate user messages;
  authorization denial; 320/390/1024 layouts; existing curriculum/practice; and
  private curriculum source URLs returning 403. The image review was also visually
  inspected.
- `npm run build`: passed (final run 31.39 seconds). Existing browser
  externalization, mixed import and large-chunk warnings remain.
- `git diff --check`: passed. The repository has no separate lint or type-check
  scripts; those were not represented as passing commands.

Browser coverage uses the real SQL schema in PGlite, the real UI and extraction
modules, and a stubbed assistant gateway. No paid/live AI-provider quality
evaluation was performed. Production migrations were not applied.

## Remaining limitations

- This is an implemented objective tutor and reviewed import workflow, not a
  validated longitudinal teaching study or an infallible misconception detector.
  Structured evidence currently comes from saved assessments; conversation,
  teaching strategies and feedback remain available in persistent history.
- No semantic embedding search, automated learner-model extraction from every
  conversation, hierarchical prerequisite/sub-objective editor, or autonomous
  cross-tool educational engine orchestration was introduced. Existing curriculum
  code/math/diagram activities and existing Assistant tools remain available.
- Written answers have no authoritative automatic grade. Sensitivity detection
  and plain-text normalization are conservative heuristics; user review matters.
- Native context on another device depends on the existing tools' actual storage
  availability. Device-wide Notebook/Calendar need explicit record selection.
- Objective metadata/conversations require connectivity. Materials follow the
  existing local/cloud workspace setting; this is not a new full offline tutor.
- Complete 200L–400L course content remains unfinished. The preserved curriculum
  release contains 57 course records, 43 foundation modules, 46 lessons and 138
  checks, with **zero courses claimed complete**. See
  [the curriculum report](../study-content/software-engineering/REPORT.md) for
  inventory, sources, applicability uncertainty and missing coverage.
