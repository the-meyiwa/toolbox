# Loom Phase 2.5 — Confirmed Fixes & Regression Tests

All six confirmed defects identified in [PHASE_2_5_AUDIT.md](./PHASE_2_5_AUDIT.md) have been fixed and locked with dedicated regression tests in [lang-phase25-audit.test.ts](file:///Users/Meyiwa/Documents/GitHub/toolbox/tests/unit/lang-phase25-audit.test.ts).

| Defect ID | File(s) Modified | Fix Summary | Regression Test |
| --- | --- | --- | --- |
| **DEFECT-1** | `packages/lang-stdlib/ui-runtime.ts` | Made `std/ui.derived` lazily re-subscribe on `0 → 1` listeners and recompute in `get()` when detached, eliminating silent freeze after `mount_app` re-renders while preserving zero-leak `dispose()`. | `DEFECT-1 regression: Derived<T> keeps updating across multiple reactive mount_app re-renders` |
| **DEFECT-2** | `packages/lang-core/checker.ts` | Enforced immutability and element types on `AssignStmt` for `MemberExpr` (`E302` on records) and `IndexExpr` (`E314` on read-only lists/maps, `E301` on `MutList` type mismatch). | `DEFECT-2 regression: rejects mutating fields on immutable records (E302) and index assignment on read-only lists (E314)` |
| **DEFECT-3** | `packages/lang-core/checker.ts` | Added `blockGuaranteesReturn()` path analysis in `checkFnBody` so non-`Void` functions missing return paths emit `E305`. | `DEFECT-3 regression: rejects non-Void functions missing a return path (E305)` |
| **DEFECT-4** | `packages/lang-core/checker.ts` | Bound explicit `expr.typeArgs` and bidirectional `expected` return types inside generic `CallExpr` before checking arguments (resolves `DF-06`). | `DEFECT-4 regression (DF-06): supports bidirectional empty-list inference for let items: ui.State<List<Item>> = ui.state([])` |
| **DEFECT-5** | `packages/lang-core/checker.ts` | Extracted static `https?://host` prefixes from `TemplateExpr` first arguments in `CallExpr` so `net.get("https://evil.com/${id}")` fails compile-time `E408` origin checks. | `DEFECT-5 regression: catches unlisted HTTPS origin inside interpolated net.get template URLs at compile time (E408)` |
| **DEFECT-6** | `packages/lang-stdlib/runtime.ts` | Clamped `std/text.truncate` for `maxLen <= 0` and `maxLen < suffix.length`. | `DEFECT-6 regression: std/text.truncate respects maxLen <= 0 and maxLen < suffix length` |
