# Study course entry and adaptive continuity

This change addresses the complete course-to-chat path. The preceding implementation is commit `f5cdadb`. The examples below are deterministic evaluation fixtures, not transcripts from a live provider.

## Verified causes

1. **The course handoff arrived after session initialization.** `CurriculumReader.click('learn-adaptively')` passed a protected version/course reference to `ObjectivesUI.showObjectives`, but that method called `start()` before assigning it. `newLesson()` painted the generic greeting and did not generate a teaching turn. Even selecting a whole course still required another message.
2. **Broad-subject discovery rewrote model output.** `dialogueTurn()` classified a broad request without an experience anchor as `discover-experience`. `dialogueGuidance()` required an orientation and a direction question. `enforceDialogue()` retained those blocks and replaced other output with a generic direction question if needed. A useful model explanation could therefore disappear. This behavior is still appropriate for an unbound request such as “I want to learn biology,” but was being applied to an already-selected course.
3. **The basics policy enforced a second template.** `prepareTeachingTurn()` recognized the literal “Course basics” scope choice, but its opening guidance prescribed orientation followed by a question. `finishTeachingTurn()` kept only an orientation/situation plus one diagnostic question, removed other content, and forced `introduced:false`. Demonstrations, code, tables and explanations could be discarded. The response-schema example also showed a text/illustration/table/question sequence despite prose saying there was no mandatory template.
4. **Relevance was incorrectly used as authorization.** `ObjectiveManager.reply()`, quote resolution, assessment offers, `describe()`, and `tutorHistory()` checked saved `contextRefs` against the five currently ranked records. A query change, deduplication or retrieval limit could hide an earlier assistant checkpoint and invalidate its evidence. The browser regression reproduced this: a partially correct database answer was saved correctly, but after reopening and sending “Continue,” its understanding state became empty. This happened without a permission change. Current-session statements also counted as dependencies, so the bug affected learning with former context declined.
5. **Two size-limit fallbacks deleted explanations.** The parser and message persistence loops removed non-question blocks until their payloads fit. This could leave only a question. The new shared fitting function preserves the explanatory sequence and checkpoint, substituting accessible descriptions for oversized rich representations when necessary. It reports an error rather than silently deleting prose when the reply still cannot fit.
6. **Unrelated server context reached Study.** The gateway injected general founder identity, birthday, calendar and Mind instructions into every Study request. These are now omitted for Study. Their presence was verified; their influence on the observed live wording was not measured.

“Course basics” and the topic choices were not hardcoded course-specific button lists. The renderer displayed `question.choices` supplied by the provider; the discovery policy encouraged and retained direction questions. No mobile-development, database or ML opening script has been added to runtime code.

## Execution path after the change

1. The existing **Learn this course** action supplies the catalog version and course ID before the manager starts. Browsing the static curriculum remains available without generating a lesson.
2. Existing first-use context consent is respected. Accepting or declining continues the selected course; declining keeps current-session adaptation available.
3. The manager resolves the course through the protected catalog, creates the existing objective/session, and saves the course-selection action as a user event containing the exact version/course reference. It uses the same durable send path as typed messages. The generated chat begins immediately; the generic seed greeting is omitted from display and model history for this session.
4. `retrieveLearningContext()` loads the authorized context, existing materials and available assessment evidence. It returns both bounded, relevant records for the prompt and an in-memory list of authorized references for continuity checks. Unselected source bodies are not added to the prompt. Source removal, sensitive-content restrictions, former-context consent and account access still apply.
5. The manager restores the existing version-2 learner state from eligible events and attaches the documented curriculum. A saved selection reference allows recovery even if the first generation failed before an assistant snapshot existed.
6. The unified policy selects the instructional need before the one Study generation. The provider chooses the actual concept, content and teaching representation in that response. There is no separate planning or grading generation.
7. The parser, dialogue validator and evidence interpreter enforce turn boundaries, literal evidence grounding, recall distinctions, refusals of further questions, and bounded output. Course entry does not pass through broad-subject discovery, and entry validation preserves useful content while removing known intake questions. No generic substitute lesson is manufactured.
8. The same message RPC saves the response, its checkpoint, learner evidence, curriculum exposure, decision and context dependencies. Reopening restores these; rendering remains through the existing rich-content components.

**Course topics** is an optional lesson-menu action. It displays actual documented objectives without a model call. Selecting one sends an explicit explanation request within the same lesson. Direct questions, requested overviews, topic changes, quoted replies, assessments, materials and visual interaction remain available.

## Instructional decisions and evidence

- No reliable baseline: choose an accessible explanation, demonstration, comparison or reasoning opportunity within the selected course. Neither incompetence nor a mandatory opening question is assumed.
- Relevant project claim: bridge from the experience while leaving conceptual knowledge unverified. No project implementation is inferred.
- Validated prior reasoning or submitted checks: build from the supported concept rather than repeat intake. Unresolved misconceptions and support needs take priority over a reasoned record when selecting an entry point.
- Meaningful answer: the same generated response interprets its reasoning using the existing literal-quote and checkpoint requirements. Partial understanding, misconception, reasoned understanding and recall remain distinct.
- Inability or frustration: explain or demonstrate the missing link; stop further questions when requested. Inability alone is not a diagnosed misconception.
- Repeated correct echoes: preserve recall evidence without awarding independence; an application in a genuinely different context can reveal more.
- Returning learner: resume the saved situation and pending question without another topic-selection exchange.

Goals remain the objective/current request, official requirements remain the sourced curriculum, claims remain retrieved statements, and conceptual evidence remains the existing version-2 state. Introduced/visited concepts and addressed curriculum outcomes are exposure, not mastery. Misconceptions remain unresolved until supported reasoning in an eligible new context addresses them. No competing learner model was introduced.

The protected catalog contains six documented outcomes for BU-SEN313 and five for BU-COS325. BU-CSC333 has a verified catalog identity but no detailed description record or official learning-outcome list. Study can teach database foundations using general knowledge without labeling proposed concepts as official syllabus requirements.

## Changed components

| File | Change |
| --- | --- |
| `js/lib/study/objectives-ui.js` | Early course handoff, automatic saved course action through shared submit path, exact-reference recovery, optional topic navigation, authorization-aware restoration/history/assessment offers, current-session boundary in Assistant context export. Local prior reasoning can retain dependencies on the same lesson's user statements without admitting external-source dependencies. |
| `js/lib/study/adaptive-policy.js` | Course-aware entry, persistent conversation anchor, evidence-sensitive starting move, support priority, optional opening questions, content-preserving validation. |
| `js/lib/study/lesson-chat.js` | Session-scoped seed-greeting suppression, unbound-subject versus course prompt distinction, explanation-only schema example, shared non-destructive size fitting. |
| `js/lib/study/context.js` | Shared source-content eligibility, authorization references independent of ranking, shared dependency check for history and state. |
| `js/lib/study/context-retrieval.js` | Return permitted references separately from five ranked records; older eligible local statements remain valid dependencies. No extra retrieval call. |
| `css/study.css` | Scoped wrapping and touch targets for the new optional objective menu, checked at 320/390/1024 widths. |
| `server-assistant.js` | Exclude unrelated general Assistant context injections from Study requests. Provider routing and billing unchanged. |
| `tests/unit/study-course-entry.test.js` | Actual catalog and multi-turn policy/parser/state/restoration scenarios. |
| `tests/unit/study-context.test.js` | Relevance changes, retrieval limits, source removal, sensitive records and checkpoint continuity. |
| `tests/unit/study-lesson-chat.test.js` | Size-budget preservation and explicit oversized-content errors. |
| `tests/unit/study-adaptive.test.js`, `tests/unit/study-diagnostics.test.js` | Replace assertions that required the old forced opening, verify support and non-generic rejection behavior. |
| `tests/unit/assistant-policy-routing.test.js` | Offline gateway regression for Study system-message boundaries. |
| `tests/e2e/study-learning.browser.mjs` | Real UI, catalog RPCs, schema-backed persistence and gateway interception across course entry and multiple subsequent turns. |

## Evaluation coverage

The browser evaluation uses Chromium and PGlite with the real Study SQL migrations, imported catalog, permissions, session/message RPCs and gateway request construction. Only provider replies are scripted. Unit tests use the real policy, parser, evidence validation and restoration. Alternative replies are fixtures; their presence is not proof that a live provider will produce them.

| Scenario | Observed deterministic result |
| --- | --- |
| Beginner entering Mobile Development | One opening generation directly from the course action; no greeting/topic menu. Inability leads to an explanation of local storage versus delivery; a direct explanation request suppresses more questions. |
| Experienced web developer entering the same course | Authorized prior React project retrieved as a claim; entry selects a bridge from that experience. Reasoning about offline edits permits depth; project familiarity alone establishes no mastery. |
| Database learner with project experience | Relevant claim selects an experiential bridge. The same library-reference probe supports different evidence and feedback for unknown, partial, incorrect and advanced answers. |
| ML learner with no demonstrated background | One direct opening about learning from labelled messages; five actual outcomes attached; no administrative menu. |
| Confident wrong answer | Stored provisional misconception and corrective feedback; later asking for an explanation does not falsely clear it. |
| Advanced answer | Supported reasoning and deeper application; a single answer does not establish independent mastery. |
| Repeated echoes | Recall retained across repeated turns; assistance does not become independent. |
| Cannot answer | Support restored and a missing link explained; no invented misconception. |
| Direct explanation or repeated-question frustration | Explanation retained; unwanted participation question removed. |
| Interrupted course | Version, goal, checkpoint and evidence survive reopen/Continue. A failed initial generation can be retried without duplicate user actions. |
| Context relevance changes | A short “Continue” preserves eligible checkpoints; genuine source withdrawal removes dependent history and evidence. |
| Optional navigation and consent | Opening topic navigation makes no model request; choosing an objective stays in the lesson. First-use consent defers generation and preserves the selected course. |

### Representative before and after

Before: select Machine Learning → course summary → topic-selection buttons → “Course basics” → another broad introduction or intake question.

After, from the deterministic browser fixture:

> Tutor: A spam filter can learn from messages people have labelled as spam or legitimate. If it only learned from one sender's messages, what might change with messages from other people?
>
> Learner: It would always be correct because it already memorized the messages it was given.
>
> Tutor: Memorizing those messages does not ensure correct predictions on new ones. A filter may learn a sender's writing habits instead of patterns related to spam. How could we check its predictions on messages it has not seen?
>
> Learner: Stop asking questions. Explain the comparison.
>
> Tutor: Set aside labelled messages before training. Comparing predictions with their labels tests performance on examples the filter could not memorize during training.

For the same database question, “I don't know” receives an accessible stable-reference explanation without a misconception record. Copying the mutable title into every loan produces a provisional misconception and correction. Separating immutable identity from descriptions supports reasoning and a move toward integrity constraints. Reopening and “Continue” preserve these distinct states.

## Validation results

Validation commands and results: No paid provider call or production Supabase operation was made.

- `node --test` on the focused Study and gateway suites: **106 passed, 0 failed**.
- `NODE_ENV=test BROWSER_TEST_NO_SANDBOX=1 CHROME_PATH=/usr/bin/chromium npm test`: **1,701 tests; 1,699 passed, 2 skipped, 0 failed**.
- `node scripts/browser-ci.mjs study-learning.browser.mjs study-curriculum.browser.mjs` with the same offline browser environment: **Study learning and Study curriculum suites passed**, including multi-turn cases, 320/390/1024 layouts, code/math/visuals, imports, assessments, source revocation and account boundaries.
- `npm run build`: **passed** (existing browser-externalization and large-chunk warnings).
- `git diff --check`: passed.

## Performance, cost and remaining uncertainty

There is still one Study generation per ordinary turn. Course selection now triggers that first generation instead of requiring an extra intake message. Opening optional topics makes no model call. There are no new dependencies, schema migrations, planning calls, grading calls, or automatic paid rewrites. Existing bounded transport retry, stable turn ID, reply claim, gateway provider configuration and server fallback behavior remain. No runtime model was changed or pinned to GPT-6 Astra.

The new authorization list contains only source/ID pairs and is not serialized into the model prompt. Relevant context remains capped at five records and the existing text budgets. Source eligibility is calculated locally from already-read candidates. Removing irrelevant injected server context and shortening the response example reduce some prompt overhead; no latency improvement is claimed without production measurement.

Live teaching quality remains unverified: no explicit spending allowance or configured evaluation credentials were available, and no paid call was made. Scripted tests establish integration, deterministic decisions, boundaries, persistence and rendering. They do not establish conceptual accuracy of arbitrary future model output, pedagogical effectiveness, accessible question selection, or correct semantic interpretation of every answer. Evidence interpretations remain provisional. Broad-subject discovery is still intentionally available outside a selected course; heuristic classification is not semantic understanding. Invalid intake-only or oversized provider replies may require an explicit retry. The independent context authorization list is limited to sources the existing retrieval can actually resolve; unavailable or revoked sources fail closed. Production deployment and live-provider behavior require observation after release.
