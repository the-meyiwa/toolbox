# Assistant audit — October 2026

## Changes

- One accessible native disclosure contains process details, with final answers and useful artifacts outside. Mobile width and saved-message replay were checked.
- Read-only tool work is bounded at four concurrent operations. Mutations and unknown tools are barriers; pending work respects cancellation.
- Combined medical evidence retrieval connects anatomy, conditions and compounds without treating search matches as diagnoses. Clinical routing covers injuries and hospital questions, with instructions to verify current clinical guidance.
- Removed randomly generated disease identities and ICD-style codes. The disease UI now accurately describes its 15 local summaries. Unknown anatomy structures no longer receive invented generic innervation or blood supply.
- Expanded the 3D library from 46 to 70 shapes. Scene schemas expose transforms, catalogue IDs, materials and environment. Custom mesh validation rejects bad indices and excessive triangle counts.

## Verification

The production build passes. Automated tests cover tool routing, scheduling and cancellation, medical evidence failures, fabricated-record regressions, shape parameter extremes, malformed meshes, an eight-object scene, exports, schema parity, streaming and saved process grouping. Existing offline gateway, auth, quota, fallback and tool fuzz tests remain part of `npm test`.

`tests/fixtures/assistant-audit.html` is a deterministic browser fixture using the real Assistant renderer, tool loop and 3D renderer, with an in-memory test session and scripted gateway responses. It never uses a real account or AI provider. Run `npm run dev -- --configLoader runner`, then visit `/tests/fixtures/assistant-audit.html`. Desktop and 390 px mobile checks confirmed disclosure behavior, a rendered pavilion, visible exports and no page-width overflow.

## Limits and live evaluation

These are implementation and regression checks, **not evidence of parity with Claude or another frontier model**. Model reasoning quality, current clinical accuracy and live-provider latency require live comparisons. No clinical accuracy certification is claimed; the local medical material remains limited and needs expert review for clinical use.

Eight additional acceptance prompts live in `js/lib/assistant/eval/cases.js` under `medical-audit` and `scene-audit`. Run them through the existing authenticated live evaluation harness, separately for each provider, and review the actual cited sources and scene quality. Automated tool/phrase checks are smoke tests, not substitutes for clinical or visual judgment. No live-provider score is reported by this audit.

Existing unrelated vehicle changes in the checkout are intentionally excluded from this audit's commit.

Integration used current remote main, preserving its newer routing lanes, medical reference tools and visual design. A newly exposed retrieval bug was also fixed: no-source responses now fail explicitly instead of claiming verification. The current control stylesheet import was moved before style rules so the browser can load it correctly.
