# Evidence-based learning progression

## Audit and implementation plan

The existing Study implementation already owns objectives and sessions in
`study-learning.sql`, reviewed context imports and scoped retrieval in `context.js`
and `context-retrieval.js`, verified course binding in `curriculum-context.js`,
and the one-generation teaching path in `objectives-ui.js` / `tutor-client.js`.
`adaptive-policy.js` selects an action; `teaching-state.js` validates literal answer
references and restores evidence from permitted events. Existing content renderers
provide diagrams, code, graphs, simulations and practical activities. Gateway
routing, billing, cancellation, reply claims and access checks are reused.

Existing support covers broad-goal discovery, causal explanations, direct-answer
requests, misconception/recall distinctions, optional imports, course outcomes and
proposed dependency graphs. Three mechanisms remain incomplete: delayed recall is
not distinguished from immediate performance; teaching methods have no evidence
history; and a prerequisite detour has no persistent return destination.

Extend the existing event snapshots rather than add tables or a second learner
model. Add a pure `progression.js` for interpretable evidence summaries, method
selection and validated dependency paths. Extend `teaching-state.js` with bounded
method/checkpoint metadata and prerequisite detours; reconstruct dates from saved
user events, never model-supplied timestamps. Integrate decisions and concise
metadata guidance in `adaptive-policy.js` and the existing tutor path. Test actual
parser → policy → update → persisted events → restore cycles, with independently
varied learner evidence and invalid metadata. Retain version-2 snapshot compatibility.

No new database objects, dependencies, automatic calendar writes or extra model
calls are required. All derived state remains subject to the existing account,
source-consent and revoked-context filters. Model judgments remain provisional;
scripted integration scenarios cannot establish real educational effectiveness.

## Implemented behavior

- Concept estimates distinguish no assessment, familiarity/recall, partial
  understanding, reasoning in a familiar context, new-context application and
  delayed retention. These are explicitly uncertain interpretations, not grades.
  Agreement, imported claims, reading and chat length supply no mastery evidence.
- Retention requires distinct reasoned answers to distinct checkpoints at least a
  day apart. Copied explanations, repeated questions, identical answers and missing
  dates cannot establish it. Saved event timestamps are authoritative; generated
  timestamps are ignored. The one-day threshold and suggested one/seven-day review
  intervals are transparent heuristics, not validated measurements of memory.
  Review remains conversational and creates no Calendar events or notifications.
- Teaching methods are bounded metadata on existing assistant events. Evidence is
  linked to the method used at the actual earlier checkpoint. A help request is a
  support signal, separate from incorrect-answer evidence. The policy can suggest
  another representation when a method was followed by difficulties or the learner
  asks for a different approach. Associations are not proof of teaching efficacy.
- A prerequisite bridge must reference a real path in the existing knowledge map
  and have a relevant learner request or recorded difficulty. It retains its target
  across saved turns and reopening. Continuing after supported prerequisite reasoning
  returns to the target; skipping also returns while preserving uncertainty. New
  subjects clear the active bridge. Undocumented prerequisites are not official
  curriculum facts, and lack of evidence alone does not force a detour.
- Distinct reasoning including transfer permits an advance on a continuation
  request. Explicit explanations retain priority. The policy records its action
  and reason in the existing event, and passes concise method/bridge diagnostics to
  the same single response generation. No new planning or grading call is made.

The additional fields are optional in version-2 state, so historical snapshots
remain readable. State remains bounded by the existing event-size limits and
five-item evidence history. Restoring authorized events reconstructs method/date
provenance; revoked sources cannot restore dependent state. No additional personal
context is collected or copied into other Toolbox tools.

## Requirements inventory

| Specification area | Current status |
| --- | --- |
| Objectives, sessions, reviewed external imports, selected native context, materials | Existing implementation retained; browser regression covers continuity, review, selection and revocation. |
| Broad goals versus specific questions, direct answers, causal instruction | Existing policy/parser retained and tested; arbitrary model response quality remains provisional. |
| Verified course outcomes versus adaptive route | Existing protected catalog binding and proposed dependency maps retained; no curriculum identities or coverage changed. |
| Reasoning versus recall, misconceptions, transfer | Existing evidence boundary extended with dates and interpretable estimates; judgments remain AI-assisted, not deterministic truth. |
| Teaching-strategy history, targeted prerequisite return, delayed review | Implemented in this change through the existing state and policy. |
| Tools, visualizations, files, persistent assessments, account isolation | Existing implementations retained and exercised by the Study browser suites. |
| Diagnosing careless errors, ambiguous responses and memory lapses | Limited: the existing semantic observation contract is partial/reasoned/misconception, with deterministic recall and help boundaries. No claim of reliable exhaustive diagnosis. |
| Empirical learning effectiveness | Unverified. Scripted model replies test integration and state, not learning gains, real model accuracy or longitudinal retention. |
| Full 200L–400L educational coverage | Still incomplete; this change adds no course materials and makes no comprehensive curriculum claim. |

## Verification and deployment

The 11 new unit scenarios exercise the actual parser, decision policy, evidence
update, persisted event representation and restoration. They cover transfer and
retention, forged/missing dates, repeated/cued answers, changing evidence, method
history, support without a misconception, prerequisite return/decline, cyclic or
unrelated dependencies, competence/direct requests, and withdrawn source context.
The existing browser harness uses Chromium, real Study SQL in PGlite and a scripted
model gateway. New browser steps reopen a prerequisite detour, persist method-linked
reasoning, resume the original goal and request a different teaching approach.

The initial database run could not load PGlite because this restored environment
had no dependencies; `npm ci --no-audit --no-fund` resolved that setup issue without
manifest or lockfile changes. The first browser run was interrupted by Vite's live
reload during edits; the subsequent run used stable source and passed.

- Study-focused suite after dependency installation: 130 passed before the final
  help-signal test was added; the final full-suite result is recorded below.
- New progression suite: 11 passed.
- Study learning and Study curriculum browser suites: passed, including existing
  320/390/1024 layouts, executable/math activities, imports, assessments, failed
  model recovery, source revocation, account isolation and denied private URLs.
- Production build: passed in 40.04 seconds. Existing browser externalization,
  mixed-import and large-chunk warnings remain.
- No standalone lint or type-check script is configured. `git diff --check` passed.

No new SQL migration or manual database action is needed for this update. Deploy
the application using the existing pipeline after its existing Study schema is
installed. No production database or paid model service was accessed. The saved
cloud install/start instructions already cover this dependency refresh and test
workflow, so no environment configuration change was necessary.

Final repository-wide validation:
`NODE_ENV=test BROWSER_TEST_NO_SANDBOX=1 CHROME_PATH=/usr/bin/chromium npm test`
completed with **1,712 tests: 1,710 passed, 0 failed, 2 skipped** in 241.34 seconds.
The skips are the existing optional Java/C++ compiler checks. No failing check was
removed or disabled for this update.
