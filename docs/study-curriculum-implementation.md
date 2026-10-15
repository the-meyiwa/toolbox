# Study Software Engineering expansion

## Audit and plan (2026-10-15)

Study is a vanilla ESM tool at `js/tools/study.js`, routed by `js/app.js` as `#study`.
Its notes, extraction, quizzes, distillation, examiner, assistant bridge and IndexedDB
store live in `js/lib/study/`. Sessions sync through `workspace-sync.js`,
`workspace_items`, and private R2 objects. Existing modes and session records must survive.
The UI uses `css/study.css`, Toolbox colour/radius/font tokens and the existing drawer.
The assistant uses `assistant/extra-tools.js`, private tool groups and `studyBridge`.
Code workers, math engines, diagrams, Files and artifacts already exist; no new runtime
or assistant service is needed. Vite embeds the Node API; production forwards API
requests through `worker/index.js`; storage lives in `worker/storage.js`.

Authoritative ownership is `toolbox_private.is_admin_owner()`: it checks a confirmed
`auth.users` record against the database-maintained owner registry. Existing
`admin_grant_tool` / `admin_revoke_tool` own explicit Study grants. Cached client
permissions and email shortcuts are UI hints, not sufficient content authorization.

1. Retrieve the linked Babcock bulletin and NUC Computing CCMAS; extract explicit tables
   and descriptions, preserving conflicts, direct-entry variants and unknown fields.
2. Add versioned content, lesson, assessment, attempt and resume objects in an additive
   migration; enforce the existing owner/grant predicate in every RPC and RLS policy.
3. Validate content outside the public asset tree, then import idempotently. Never ship
   private lesson JSON as a public Vite chunk or asset.
4. Extend Study with a lazy curriculum reader, deterministic exercises, objective-level
   progress and contextual assistant tools, preserving existing sessions.
5. Test real PostgreSQL permissions with PGlite, assessment/progress logic, importer
   validation, private storage, browser interaction and the repository build/suite.

Target cohort requested by the user: 2025/2026 onward. The linked bulletin has no
verified effective-cohort statement; this is a requested applicability range, not a
claim that every future cohort uses the same curriculum.

No new authentication service, public curriculum endpoint, destructive migration,
scheduled generation or new npm dependency is planned. Repository scripts provide
`npm test`, `npm run build` and selected browser CI suites; no lint/typecheck script exists.
