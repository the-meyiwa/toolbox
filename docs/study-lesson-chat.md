# Study lesson conversations

Study opens a new lesson chat. Its first assistant message is always “What would
you like to learn?” The first learner reply creates the existing private objective
and session records; no title, outcome or material form is required. “Objective”
remains an internal identifier so saved lessons, assessments and RPCs stay
compatible. Existing practice sessions and the curriculum remain accessible.

The lesson surface contains the conversation and composer. History opens a drawer
with lesson titles, session counts and accumulated checked/correct answers.
Personalization, materials, evidence and assessment options live in the lesson
menu. Existing assessment submission and answer persistence are retained.

The one-time consent screen stores its choice in the existing account-owned
`study_context_settings` JSON through the existing RPC. Disagreeing excludes
previous sessions and connected/imported personal context from teaching requests;
the current session still adapts normally. Settings can change this choice later.
There is no new database migration for this interface. The existing Study schema
and authorization gate must already be installed.

Teaching instructions require an everyday-life entry point for each new concept,
one manageable participation step at a time, warm responses and explicit,
accurate connections between the familiar example and the theory. The existing
provider router returns ordered text, labelled SVG illustrations, tables and
optional conversational choices. Markdown replies remain supported. SVG uses the
existing illustration sanitizer followed by DOMPurify's SVG profile, with external
resources, URL attributes and executable/interactive markup removed. Figures have
text descriptions and an enlarged view. Informal choices never award mastery.
Provider adherence and illustration accuracy are model-dependent.

Assistant messages support a contextual Reply action on hover/keyboard focus and right-swipe on touch devices.
Vertical scrolling, table scrolling, text selection and canceled gestures do not
select replies. A composer preview can be canceled. User messages persist an
assistant-message ID in their JSON body; this is separate from the existing
`reply_to` field used for exactly-once model replies. Quoted excerpts are resolved
from authorized same-session events, including when the source falls outside the
recent prompt window. Revoked-source messages cannot enter prompts through quotes.

Validation includes pure conversation/reply rules, existing Study/context/database
tests, and the real-schema browser suite with a stubbed model gateway. Browser
coverage includes native touch swipes, quotes after reopening, one-time consent,
source refusal, drawings/tables/choices, image sanitization, model failure retries,
assessment continuity and 320/390px layouts. No paid-provider evaluation or
production migration/deployment is part of this change.

## Adaptive turn and coverage protocol

`teaching-state.js` maintains a private coverage map in the existing assistant
message JSON. Biology has an authored OpenStax-based map covering cellular,
molecular, sensory, energy, genetic, evolutionary and ecological foundations.
Other subjects can propose a bounded, validated acyclic prerequisite map. This is
a coverage aid, not a verified universal curriculum or a forced sequence.

A meaningful question terminates the rendered turn, including when a malformed
reply puts teaching blocks after that question. No next-turn request occurs until
the learner responds. Teaching decisions can change route, retain missing
prerequisites, diagnose a provisional misconception, and fade assistance after
reasoned answers and transfer. Agreement, interests, diagram interaction and
reading do not demonstrate understanding. Observations require a literal current
learner answer to a prior comprehension check; snapshots retain evidence message
IDs/fingerprints rather than personal source excerpts. Informal inference never
becomes deterministic assessment credit or a claim of subject mastery.

## Representation selection and mobile exploration

`visual-spec.js` validates declarative representation requests. Available modes:

- Authored, selectable eye, taste-bud and animal-cell schematics, with source links,
  functional explanations and explicit simplifications.
- Sanitized custom SVG with allowlisted selectable components and accessible part
  buttons. A generic box-and-arrow drawing is not the default anatomy treatment.
- User-controlled process frames with step/pause controls and no autoplay.
- Shared Math Utility plots for bounded finite numerical series and bars.
- Two bounded simulations: closed-container random-walk diffusion and an ideal
  thin lens with explicit equation/model limits, not a clinical eye simulation.
- Shared Viewer3D scenes for water, a cubic lattice and geometric solids; the
  BodyParts3D atlas can load a supported anatomical system after an explicit tap.
- Optional raster image generation through the metered service below.

Figures are placed within the teaching turn. Expanded views have zoom/inspection
controls when applicable, Back to lesson and Ask about this. Opening a visual
preserves the conversation, reply target and draft. Heavy 3D modules and atlas
assets load on request; plots load near the viewport. Closing or rerendering
releases visual controllers, observers, timers and 3D resources. Playback pauses
when hidden. The mobile composer reaches the shell bottom and follows its
keyboard-sized viewport; only the safe-area inset remains. Reply buttons are
contextual on hover/keyboard focus, with swipe-to-reply on touch.

## Optional generated educational images

`/api/assistant/v2/study-image` has a server-verified session and authoritative
Study access check. POST additionally requires an explicit feature flag, server
OpenAI key, shared credit infrastructure, approved image token rates and a
conservative per-request reservation. See `.env.example`. No image service is
enabled or called just because a chat key exists. Provider choice is fixed to
OpenAI `gpt-image-1`, one low-quality square PNG. Operators must verify current
provider prices before supplying the rate settings; there are no assumed prices.

The existing atomic Assistant credit RPCs reserve user credits and the shared
OpenAI budget before a provider call. Trusted upstream usage settles the charge;
explicit client-error rejections refund it, while ambiguous failures retain the
conservative reservation. There are no automatic paid retries. No new SQL schema
or direct browser credentials are introduced. Images persist as existing private
Study material records and reopen without regeneration. Generated images are
labelled unverified and cannot supply evidence of understanding or anatomical
accuracy. Live image generation remains disabled until an operator configures it.

The browser acceptance scenario tests the broad biology opening, waiting for a
response, following the learner from food to films/eyes, rejecting agreement as
understanding, responding to a misconception, transfer with faded assistance,
state after reopening, selectable anatomy, zoom, graph/process/simulation controls,
private generated-image reuse (stubbed service), swipe replies and bottom composer
at full and keyboard heights. Provider teaching/image quality is not established
by stubbed acceptance tests and still needs real-world review.

The earlier implementation passed its full suite and browser/build checks. The
refinement below adds transport, dialogue and broader surface coverage.

## Composer, navigation and response flow refinement

The lesson composer now exposes a fixed 44×44 rounded-square attachment action
from the first screen, with device and Toolbox Files choices. Materials attached
before sending the first message use its reserved objective material ID and remain
attached when the lesson is created. The Files dialog supports search, focus,
Escape, empty/loading/error states and retry. Reply and send controls are icons
with accessible names. Lesson options lead to dedicated materials, practice and
progress views. Mobile navigation uses focus containment and an inert conversation
while open; its collapsed sidebar is inert as well. Legacy practice, notes and
progress share the same control sizing and contained layout chain.

`study/tutor-client.js` uses the existing authenticated model gateway directly for
one tool-free Study turn. It avoids loading the general Assistant tool loop and
its dependencies just to ask a teaching question. The shared gateway requests
JSON-object output for Study, and a silent provider gets 20 seconds to start,
compared with 90 seconds previously. Completed validated replies alone are saved;
prose can preview while streaming without exposing JSON or metadata. An interrupted
stream can recover once using the same turn identity. Authentication, permission,
credit/allowance, and completed schema failures are not automatically regenerated.
The total client generation deadline is 90 seconds. Existing provider billing,
account pinning, credit checks, session refresh, and per-message database reply
claims remain in force. Frontend RPCs no longer prepend a redundant access RPC to
every already-authorized database operation. The new-lesson browser case checks
that the entire save/generate/recovery path stays within 12 Study RPCs.

## Learner-directed dialogue policy

`study/dialogue.js` selects a conversational move before generation from the latest
learner turn, pending question, account-owned transcript references, and current
learning state. It distinguishes broad discovery, focused requests, experiences,
reasoning, acknowledgment, uncertainty and continued exploration. These are
lightweight conversational signals, not definitive semantic judgments. The model
still chooses the subject-specific explanation and teaching medium.

Broad discovery accepts one short `orientation` block about the subject's scope
and an accessible `direction` question inviting the learner’s interest. Narrow
experience questions do not satisfy this discovery contract. It excludes a
provider-selected narrow lecture, mandatory illustration and technical familiarity
test. A concrete goal, such as how voluntary movement works, permits an immediate
grounded explanation; no autobiographical story or additional diagnostic sequence
is mandatory. Later responses can explain, demonstrate, illustrate or invite
reasoning as useful. Agreement cannot add understanding evidence. Substantive
causal reasoning in an experience response may support provisional understanding
without the learner knowing the formal term. Evidence must still be grounded in
a literal current learner quote, and it never awards formal assessment mastery.
The concept/prerequisite map remains available throughout; biology includes neural
communication, muscle force and movement alongside its other foundations.

Expanded browser checks cover both attachment routes, interrupted-stream recovery,
exactly one learner message and saved reply, overview → chosen interest → grounded
explanation, all lesson auxiliary views, import/review, history, mobile navigation,
legacy practice modes, note reader/actions/insights, narrow layouts in dark and
light themes, workspace containment, and full/keyboard composer heights. Model
responses are fixtures; live teaching quality and provider latency need evaluation
with the configured production services.

## Session choices, teaching content and response activity

The sidebar's main add button now opens a keyboard-accessible menu:

- **Learning Session** opens a fresh conversation, keeping existing lesson history
  and the remembered consent choice. It begins with the same opening question.
- **study session** opens the existing practice workspace, with notes, multiple
  choice and live Assistant quiz modes. Existing practice history remains intact.

Learning turns accept two additional validated block types. A `code` block retains
indentation and language, renders through Assistant's sanitized Markdown renderer
and exposes Copy; it is display-only. An `assessment` block is a scope/title offer
with Start test. It cannot supply answer keys or model-selected assessment IDs.
Only explicit acceptance generates questions through the existing MCQ/written
assessment clients and protected RPCs. Offers receive a locally generated stable
ID, become View test after creation, and reopen that same saved assessment without
another model call. Generated questions are cached while saving, so retrying an
uncertain save does not need another generation. Existing answer autosave,
explicit submission and provisional treatment of written work remain in effect.

Shared Markdown styling and action handling now cover lesson prose, code, maths,
assessment prompts, practice quiz questions/feedback and notes insights. Quiz
normalization preserves paragraph breaks and code indentation. Existing inspectable
visuals retain their representation-specific controllers. Raster generation remains
an optional server-configured feature, not automatically enabled by these changes.

Learning replies show Assistant's shared animated mark and a short activity label
at the next reply position. It starts on sending, survives lesson creation and
rerendering, and reports reconnecting or test preparation when appropriate. Text
streaming replaces the indicator. Stop, failure, completion and teardown remove
it; it never enters saved conversation events or progress. Reduced-motion settings
use the Assistant's static treatment. Live practice quizzes use the same mark.
Both Study composers now share Assistant's soft focus glow with no focus border
brightening or inner textarea outline.

The real-schema browser suite adds session-menu keyboard/mobile checks, delayed
first-reply activity, Stop/retry/failure cleanup, reduced motion, escaped code and
Copy, explicit test acceptance, hidden pre-submission keys, and reopening a test
without regeneration. Providers are stubbed; these checks establish UI and
persistence behavior, not live-provider teaching quality or latency.
