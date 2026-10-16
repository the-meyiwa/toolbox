# Diagnostic teaching and conversational reasoning

## Cause of the live regression

The observed “Which part of your experience ... what feels unfamiliar?” sentence
was a literal fallback in `adaptive-policy.js`. Entry validation rejected term
quizzes but accepted almost any `experience` question. It could also discard a
useful understanding/comparison question and replace it with that self-assessment.
The instructions said to establish a baseline without specifying what reasoning
that baseline should expose. A project keyword could select the bridge strategy
without a separate relevance or recent-use check.

The prior turn classifier rejected every uncertain answer as evidence, including
substantive hesitant attempts. The generation policy and persistence code did not
share a reusable observation check. Question-run detection considered only three
question-only messages, missing repeated diagnostics with introductory prose.

## Targeted changes within the existing policy

- Course basics still selects scope, not novice status. Unknown or claimed knowledge
  is explored through an accessible observation, comparison, prediction, explanation
  or small practical problem. The runtime has no database, biology or other domain
  opening scripts. A hypothetical problem is one option, not a required template.
- Entry validation accepts reasoning questions, including `understanding` questions,
  and rejects abstract competence inventories regardless of their declared kind.
  The old self-assessment fallback is removed. If a provider supplies a useful short
  orientation but an unusable question, only the orientation is retained. If neither
  is usable, the existing saved-message/retry UI reports the bad reply. No extra
  generation or automatic paid rewrite is introduced.
- Diagnostic questions can carry bounded internal intent: target concept, task,
  what distinction an answer would reveal, what makes the task accessible, and
  alternative plausible interpretations. The prompt privately evaluates whether a
  question would change teaching and whether an explanation is preferable. These
  are not visible rubrics or answers. Only target/task IDs enter pending state;
  full scenario prose is not duplicated into the learner model.
- `interpretLearnerObservation` is the shared grounding/eligibility boundary used by
  response validation and state persistence. It checks the same current-message
  quote, concept, compatible checkpoint, acknowledgment/claim/redirect rules and
  recall safeguards. Semantic correctness remains provisional and model-dependent.
- A hesitant, substantive attempt can support `partial` evidence. A bare inability
  to answer establishes help needed, not a misconception. A quote containing only
  uncertainty cannot establish partial understanding just because other text reasons.
- The same model response interprets the learner answer and generates the teaching
  response. Validated interpretations distinguish clarification, causal correction,
  deeper understanding and recall/application in the saved `responseMove`. Actual
  explanatory blocks are retained. Grounded same-turn `observation.explanation` can
  supply feedback if the provider emits only a follow-up question. It cannot turn
  an invented learner quote into understanding.
- Useful reasoning must not be met with another abstract intake question. Repeated
  diagnostic/question-only turns cause consolidation; an inability to answer elicits
  an explanation. Ordinary explanations with occasional useful checks are not
  automatically treated as interrogation.
- Direct explanations, structured overviews and frustration with questioning take
  precedence over diagnosis. The validator removes unwanted questions. Advanced
  demonstrated knowledge can progress through explanation/application immediately,
  including when the learner selects Course basics again.
- Personal bridges are filtered against the active subject/goal/syllabus vocabulary.
  Used, authorized source references are tracked in the existing bounded dialogue
  state; recently used projects favour a fresh example. No project implementation
  facts are invented, and project familiarity never becomes conceptual competence.

## Files and preservation

The runtime changes are in `adaptive-policy.js`, `dialogue.js`, `teaching-state.js`,
`lesson-chat.js`, `context-retrieval.js`, `visual-spec.js` and `objectives-ui.js`.
The existing prepare → one generation → validate → persist architecture remains.
There is no new orchestration layer, dependency, migration or model request.

Course lookup and outcome coverage, formal assessment scoring, material policies,
account/access checks, former-context consent, sensitive-source exclusions, quoted
reply authorization, retry identity and transport bounds are preserved. New
experience references contain only source/record IDs and travel with the existing
context dependency boundaries. Diagnostic intent is internal and is excluded from
rendered prose, lesson history text and quoted message excerpts.

## Evaluation

`tests/unit/study-diagnostics.test.js` covers:

1. Relevant project experience with unverified conceptual knowledge.
2. A beginner unable to answer, receiving explanation without a fabricated diagnosis.
3. A hesitant, partially correct explanation and its missing causal link.
4. Confident incorrect reasoning and a targeted provisional misconception.
5. Advanced immediate reasoning and progression without claiming durable mastery.
6. Explicit direct explanations and structured overviews without forced diagnostics.
7. Frustration ending interrogation without becoming knowledge evidence.
8. Unrelated experience excluded from the personal bridge.

Additional evaluations cover the exact reported fallback, repeated project use,
internal intent rendering, forged observations, uncertain-quote grounding, and
biology, mathematics, programming and history situations. Four different answers
use the **identical initial database question**, with different feedback, evidence
categories and subsequent preparation decisions. The scenarios use authored provider
proposals to test the real parser, policy, response validation, update and restore.
They do not demonstrate that a live provider will always choose the right feedback.

The existing real-schema Chromium suite additionally runs the same BU-CSC333 probe
with unknown, partial, incorrect and advanced answers, checks one generation per
turn, hides internal interpretations, and reopens the persisted course/evidence.
Existing Study scenarios, rich content, material/assessment workflows, context
refusal, revocation, account changes, failure recovery and mobile layouts remain in
that suite.

Validation results (2026-10-16):

- Full repository `npm test`: **1,683 passed, 2 skipped, 0 failed** (1,685 total).
- Focused Study policy/state/context/parser/client checks: **84 passed**, including
  **17 diagnostic teaching regressions**.
- Chromium `study-learning.browser.mjs` and `study-curriculum.browser.mjs`: **passed**,
  including the same BU-CSC333 probe with four learner responses and existing
  320/390/1024px layout, permission and persistence checks.
- Production `npm run build`: **passed**; existing externalization/chunk warnings remain.
- `git diff --check`: **passed**.

## Unverified live behaviour and limits

Live model selection of accessible situations, accurate interpretation, appropriate
terminology, non-repetitive examples and correct next explanations remains
unverified here. The provider must still judge whether different answers reveal
meaningfully different understanding. Internal intent makes that decision explicit
but is not an independent quality grader. Model-declared project use can be omitted;
relevance is lexical and may miss unusual connections. A provider returning only an
unusable question can still require manual retry; that failure is reported instead
of silently regenerating or displaying a competence-inventory fallback. No paid
live-provider evaluation or production database operation was performed.
