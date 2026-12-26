# Open Questions & Resolution Status

All six Phase 1 blocking questions have been **FORMALLY APPROVED** by the project owner and locked into `DECISIONS.md` and `packages/lang-core/`.

---

## Resolved Owner Decisions (Locked for Phase 1)

| ID | Question | Final Approved Decision |
| --- | --- | --- |
| **OQ-001** | Official name & file extension | **RESOLVED:** Official working name **Loom**, source extension `.loom`, project manifest `project.loom`. |
| **OQ-002** | UI authoring model | **RESOLVED:** Typed `std/ui` library + Toolbox UI bindings; **no** `view` keyword or UI-specific grammar in `lang-core` during Phases 1–4. |
| **OQ-003** | Numeric semantics | **RESOLVED:** Strict safe `Int` ($\pm(2^{53}-1)$ on JS, truncating `/` toward zero) + IEEE-754 `Float`, no implicit `Int -> Float` widening, explicit conversions required. |
| **OQ-008** | String interpolation syntax | **RESOLVED:** `"${expression}"` tokenized and parsed directly by lexer & parser; ordinary `{` / `}` are plain text. |
| **OQ-009** | Collection mutability | **RESOLVED:** `List`/`Map`/`Set` are read-only by default (including function parameters); mutation requires explicitly mutable collections (`MutList`/`MutMap`/`MutSet`), distinct from `let`/`var` binding mutability. |
| **OQ-010** | Empty Map & Map literal syntax | **RESOLVED:** `{}` reserved for blocks; empty maps use `Map.new()`; map literals use `#{ key: value }`. |

---

## Deferred Non-Blocking Questions (Phases 4–5)

* **OQ-004 (Phase 4)**: Forward `lineno`/`colno`/`stack` in `src/runtime/bridge/sandbox-bootstrap.ts:201-206` so Developer Studio Console decodes runtime errors via emitted multi-file Source Map v3.
* **OQ-005 (Phase 5)**: Remote package registry (Cloudflare R2 + Supabase metadata) and Ed25519 cryptographic publisher signing.
* **OQ-006 (Phase 5)**: Evaluate optional `'wasm-unsafe-eval'` CSP extension if a future WASM backend is added.
* **OQ-007 (Implemented in Phase 1.6)**: Support both `extra_permissions` and `deny_permissions` in `project.loom` / `app` metadata.
* **OQ-011 (Phase 3 — from Phase 2 Friction `DF-06`)**: Add explicit call-site generic type arguments (`ui.state<List<Item>>([])`) and bidirectional generic inference for empty collection literals.
* **OQ-012 (Phase 3/4 — from Phase 2 Friction `DF-09`)**: Evaluate keyed reconciliation (`ui.each_keyed`) in `std/ui` for datasets exceeding 1,000 live rows.
