# Adaptive Study teaching — implementation and evaluation

## Why the earlier behaviour occurred

The active lesson flow selected a text strategy in `context.js` and separately
selected a conversational move in `dialogue.js`. The former defaulted to direct
explanation and a subsequent check. Instructions also preferred a text-plus-question
shape and described a worked-example → guided-attempt sequence. The runtime
protected broad-subject discovery but did not treat **Course basics** as a scope
choice rather than evidence of ability.

Context retrieval used the lesson title and latest message verbatim. It could miss
related projects described using the selected syllabus's vocabulary, and it did not
retrieve other relevant lessons. The curriculum reader and conversational lessons
had no durable course handoff. A conversational knowledge map was separate from the
actual course outline. Previous snapshots were accepted without checking their
underlying learner/checkpoint references; two different answer excerpts, including
immediate recall, could fade assistance.

## Runtime and changed components

- `adaptive-policy.js`: the single active decision policy, learner starting-point
  summary, bounded entry and output validation. `dialogue.js` supplies the existing
  subject-independent conversational classifier and discovery boundary. The old
  competing `chooseTeachingAction` implementation is removed from `context.js`.
- `teaching-state.js`: versioned learner model, validated checkpoint references,
  recall/echo checks, unresolved misconceptions, prerequisites and support decisions.
- `curriculum-context.js`: matches protected catalog records, separates documented
  outcomes/prerequisites from proposed conceptual dependencies, and persists course
  version/identity plus addressed-outcome coverage.
- `context-retrieval.js`: syllabus-assisted lexical retrieval and consent-gated prior
  learning retrieval; preserves material modes and all existing source restrictions.
- `objectives-ui.js`: orchestrates prepare → one generation → validate → persist;
  restores the model from authorized events and binds quotes to their actual check.
- `curriculum-ui.js`: **Learn this course** opens the existing lesson chat with a
  selected version/course. The first message remains “What would you like to learn?”
- `lesson-chat.js` and `visual-spec.js`: permit transfer metadata and stand-alone
  explanations; remove the mandatory-looking lecture/question template. Existing
  safe code, tests, tables, illustrations, simulations and expanded viewers remain.

No schema migration, dependency or additional planning/grading model call is added.
The existing `tutor-client.js` continues to use the tool-free Study gateway, a stable
turn key, bounded transport retry, cancellation and the existing thinking indicator.
The server already supplies structured JSON for Study; its routing and metering are
unchanged. Explicit note transforms, static curriculum reading, authored exercises
and requested full solutions remain available as reference/practice features.

## How a turn works

1. Read fresh permissions and context settings. If former context is declined,
   use only the current session and do not read other lessons or connected records.
2. Resolve the selected catalog version/course when applicable. Missing outlines
   remain missing; undocumented prerequisites are never represented as absent.
3. Retrieve relevant authorized context. Once per opened lesson, bounded history
   lookup ranks account-owned lesson metadata and reads at most two relevant lessons.
   Their user statements remain claims; validated local reasoning is marked provisional,
   and submitted deterministic checks keep their limited scope. Connected-source
   inferences are not implicitly transferred between lessons. No embedding call is used.
4. Restore the current learner model and pending checkpoint from authorized events.
   Carry source dependencies forward so a derived snapshot cannot bypass revocation.
5. Select an instructional move. Basics establishes a baseline or bridges prior
   experience; demonstrated knowledge can bypass an introduction. Explicit questions
   receive explanations, mistakes receive targeted repair, repeated recall suggests
   transfer, returning learners resume the thread, and extended question-only runs
   suggest consolidation. A request for more depth does not force another intake.
6. Generate one structured response. The model responds to the current reasoning,
   chooses a useful explanation/question/example/experiment/activity, and selects
   visuals only when explanatory. The next move is evidence-driven, not a lesson index.
7. Validate the turn. Broad entry cannot become an arbitrary lesson. Basics cannot
   become a platform-definition dump. A meaningful question ends the response. Simple
   already-answered definition checks and explicitly identified answer echoes are
   removed. Entry previews are held until validation so rejected lectures do not flash.
8. Validate the proposed learner observation, update state, and persist the response
   with its checkpoint identity in the existing assistant event. No automatic next
   generation occurs. The next learner contribution determines the following turn.

## Evidence model

Each concept records exposure (`visited`, `introduced`), optional help needed, a
provisional understanding category, unresolved misconceptions, and at most five
recent evidence records. The complete active model is additionally bounded to fit
the existing event budget; older evidence remains in earlier turn snapshots. An unresolved misconception's evidence is retained even
when it would otherwise fall outside that bound. Categories are `partial`,
`misconception`, `reasoned`, and `recall`; there is no conversational mastery award.

An observation must quote a literal, substantive excerpt from the current learner
message, refer to a valid mapped concept, and answer a compatible earlier checkpoint
(or contain causal reasoning about an experience). Interests, agreement, unsupported
quotes, pure claims of familiarity, control requests and requests for explanations
cannot establish understanding. Stored evidence retains learner/checkpoint IDs,
question and answer fingerprints, check kind and a novelty flag, not quoted private
source excerpts. Restoration checks references, ordering, question kind and prompt
identity; legacy snapshots keep exposure but unsupported mastery is downgraded.

Exact echoes and close lexical paraphrases of immediately supplied facts count as
recall. Independence requires distinct reasoning answers to distinct checks including
an explicitly different-context application. A copied correction does not clear a
misconception. A subsequent reasoned new-context application can provisionally resolve
it; help or partial reasoning restores support. These support levels affect tutoring,
not deterministic test scores. Actual assessment evidence remains separate.

The concept map guides missing foundations and coverage, not a fixed sequence.
Documented course outcomes are tracked separately as **addressed**, never automatically
completed or mastered. Unaddressed outcomes and unresolved concept prerequisites
remain available to planning even when the learner takes a different route.

## Evaluation

`tests/unit/study-adaptive.test.js` exercises the seven requested scenarios with
scripted provider proposals and the real preparation, parser, validation, update and
restore functions. It also covers fabricated references, legacy state, immediate
recall, repeated checkpoints, answered quizzes, subject changes, claims of expertise,
long-lived misconceptions, over-questioning, curriculum provenance and unknown codes.

| Scenario | Behaviour checked |
| --- | --- |
| Mobile beginner / Course basics | Establish baseline; suppress unsolicited category lecture and answered quiz. |
| Experienced web developer | Retrieve React/Redux project using real syllabus terms; bridge from claimed work without awarding competence. |
| Biology / human movement | Follow specific curiosity; allow an accurate causal explanation without requiring another question. |
| Confident incorrect explanation | Record provisional misconception; copied correction stays recall; retain support. |
| Already understands introduction | Restore distinct demonstrations; skip resetting to novice; respect requests for depth. |
| Repeated correct shallow answers | Keep recall separate; request fresh-context reasoning; repeated prompts do not establish independence. |
| Interrupted session | Restore concept and pending checkpoint; resume without greeting/intake or invented understanding. |

The real-schema Chromium suite additionally checks protected course-to-chat handoff,
six actual BU-SEN313 outcomes, course identity after reopening, no other-lesson reads
when context is declined, prior-project retrieval when enabled, differing starting
moves, and one model request per teaching turn. Existing tests retain consent,
revocation, material attribution, assessment persistence, rich content, interruption
recovery and mobile layouts. Provider responses are stubbed: these are scenario-based
behavioural evaluations, not an independent paid-model teaching-quality study.

Validation results (2026-10-16):

- Full repository suite: **1,666 passed, 2 skipped, 0 failed** (1,668 total).
- Focused Study policy/state/context/parser suites: **58 passed**, including
  **18 adaptive scenario and regression tests**.
- Chromium `study-learning.browser.mjs` and `study-curriculum.browser.mjs`: **passed**,
  including protected-schema persistence and 320/390/1024px layouts.
- Production `npm run build`: **passed**. Existing browser-externalization and
  large-chunk warnings remain.
- `git diff --check`: **passed**.

## Remaining limits

Semantic correctness, misconception identification, concept-map quality and whether
an example truly transfers still depend on the generation model. Literal evidence
and checkpoint checks prevent unsupported promotion, but are not semantic proof.
Lexical echo detection is deliberately conservative and may classify a valid short
paraphrase as recall or miss an unusual paraphrase; a fresh application remains the
path forward. Independence here is a provisional tutoring choice, not measured
long-term retention. Cross-lesson search is lexical, bounded to two matching lessons
and cached for the opened lesson; it can miss differently worded experience. General
concept maps are tutor proposals. Catalog provenance does not imply the complete
course has authored learning material. No live-provider evaluation or production
Supabase operation is required for this change.
