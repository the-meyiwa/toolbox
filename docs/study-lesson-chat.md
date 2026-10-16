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

Final checks: full suite 1,618 passed, 0 failed, 2 skipped with the managed
environment’s Chromium test sandbox option. Study acceptance, curriculum and
tool-shell browser suites passed, including on-demand 3D and private generated
image reuse with stubbed providers. The production build and diff checks passed.
