# Loom Standard Library Reference (Phase 2)

> **Status:** **Implemented** in `packages/lang-stdlib/` (13 portable Tier 1 modules, 100% browser-safe ES2022, zero Toolbox dependencies, function-level tree-shaken).

All fallible APIs return Loom's canonical `Result<T, Error>` (or `Result<T, ValidationIssue>` in `std/validate`), and expected absence uses `Option<T>` (`T?`). All collections follow `ADR-005` (read-only by default).

---

## 1. `std/text`
Pure string manipulation:
* `trim(s) -> Text`, `to_lower(s) -> Text`, `to_upper(s) -> Text`, `capitalize(s) -> Text`, `is_blank(s) -> Bool`, `len(s) -> Int`
* `split(s, sep) -> List<Text>`, `join(parts, sep) -> Text`, `lines(s) -> List<Text>`, `chars(s) -> List<Text>`
* `replace(s, from, to) -> Text`, `replace_first(s, from, to) -> Text`
* `starts_with(s, prefix) -> Bool`, `ends_with(s, suffix) -> Bool`, `contains(s, sub) -> Bool`
* `index_of(s, sub) -> Int?`, `last_index_of(s, sub) -> Int?`
* `slice(s, start, end) -> Result<Text, Error>` (bounds-checked; returns `Err("text.out_of_bounds")`)
* `pad_start(s, len, fill) -> Text`, `pad_end(s, len, fill) -> Text`, `repeat(s, n) -> Text`, `truncate(s, max_len, suffix?) -> Text`

## 2. `std/collections`
Pure, non-mutating transforms over read-only `List<T>`:
* Higher-order: `map`, `filter`, `fold`, `flat_map`, `find`, `any`, `all`, `count`
* Ordering & grouping: `sort_by<A, K: Comparable>`, `sort_by_desc<A, K: Comparable>`, `min_by`, `max_by`, `group_by`, `chunk(items, size) -> Result<List<List<A>>, Error>`
* Structural immutable updates: `append`, `prepend`, `concat`, `remove_at`, `update_at`, `reverse`, `take`, `drop`, `slice`, `range`, `unique`

## 3. `std/math`
Strict typed numeric utilities (`ADR-003` compliant — zero implicit `Int`/`Float` mixing):
* Integer: `abs_int`, `min_int`, `max_int`, `clamp_int`, `sum_int` (safe-integer checked)
* Floating-point: `abs_float`, `min_float`, `max_float`, `clamp_float`, `pow`, `sqrt(x) -> Result<Float, Error>`, `round_to(x, decimals)`, `sum_float`, `mean(xs) -> Float?`, `median(xs) -> Float?`, `lerp(a, b, t)`, `is_finite(x)`

## 4. `std/json`
* `parse(raw) -> Result<AnyValue, Error>` (`json.syntax` on malformed input)
* `stringify(val, pretty?) -> Text`
* Typed path extractors (dot-separated): `get_text`, `get_int`, `get_float`, `get_bool`, `get_list` (returning `Result<T, Error>`), `get_any -> AnyValue?`, `has_path -> Bool`

## 5. `std/task`
* `sleep(ms) -> Task<Void>`
* `all<T>(tasks) -> Task<Result<List<T>, Error>>`
* `race<T>(tasks) -> Task<Result<T, Error>>`
* `timeout<T>(ms, work) -> Task<Result<T, Error>>` (`task.timeout`)
* `retry<T>(attempts, delay_ms, work) -> Task<Result<T, Error>>`
* `cancel_token() -> CancelToken` (`tok.cancel()`, `tok.is_cancelled() -> Bool`)

## 6. `std/path`
Pure POSIX path operations (no filesystem I/O):
* `join(parts)`, `normalize(p)`, `dirname(p)`, `basename(p)`, `extname(p)`, `stem(p)`, `with_ext(p, ext)`
* `is_absolute(p) -> Bool`, `segments(p) -> List<Text>`, `is_within(base, target) -> Bool` (traversal-safe containment check)

## 7. `std/time`
Strict UTC-first date/time module:
* Records: `DateTime { epoch_ms }`, `Duration { millis }`, `DateParts { year, month, day, hour, minute, second, weekday }`
* Construction & strict parsing: `now()`, `from_epoch_ms(ms)`, `from_utc(y, m, d, h?, min?, s?) -> Result<DateTime, Error>`, `parse_iso(raw) -> Result<DateTime, Error>` (strict ISO-8601 only; rejects ambiguous dates like `"01/02/2026"` and invalid calendar dates like `"2026-02-30"`)
* Formatting & decomposition: `format_iso`, `format_date`, `format_time`, `format_in_zone(dt, tz) -> Result<Text, Error>`, `to_utc_parts(dt)`
* Arithmetic & comparison: `add`, `sub`, `diff`, `compare`, `is_before`, `is_after`, `ms`, `seconds`, `minutes`, `hours`, `days`

## 8. `std/validate`
Composable, structured validation rules returning `Result<T, ValidationIssue>` (`ValidationIssue { field, code, message }`):
* Strings: `non_empty`, `min_len`, `max_len`, `is_email`, `is_https_url`, `one_of`
* Numbers: `in_range_int`, `in_range_float`
* Collections: `min_items`, `max_items`
* Aggregation: `collect(results) -> List<ValidationIssue>`, `to_error(issues) -> Error`

## 9. `std/regex`
Safe regular expression wrapper over browser ES2022 `RegExp`:
* `compile(pattern, flags?) -> Result<Regex, Error>` — restricts flags to `i`, `m`, `s`, `u`, `d` (forbids stateful `g`/`y` flags on stored `Regex` values so `is_match`/`find` never suffer JS `lastIndex` mutation bugs).
* `is_match`, `find -> RegexMatch?`, `find_all -> List<RegexMatch>`, `replace`, `replace_all`, `split`, `escape`
* **Documented limitation**: Backed by host JS engine `RegExp`; catastrophic backtracking patterns are not preempted by a separate regex VM.

## 10. `std/crypto`
Portable Web Crypto API wrappers (`globalThis.crypto` / `crypto.subtle`; zero custom cryptographic algorithms):
* `sha256_hex(text) -> Task<Result<Text, Error>>`
* `sha512_hex(text) -> Task<Result<Text, Error>>`
* `hmac_sha256_hex(secret, message) -> Task<Result<Text, Error>>`
* `random_uuid() -> Text`
* `random_hex(byte_len) -> Result<Text, Error>` (1..4096 bytes)
* `constant_time_eq(a, b) -> Bool`

## 11. `std/log`
Structured logging with severity thresholds (`debug`, `info`, `warn`, `error`):
* `create(scope, min_level?) -> Logger` (`logger.debug/info/warn/error(msg, detail?)`)
* Top-level convenience functions: `log.debug`, `log.info`, `log.warn`, `log.error`
* Sink resolution: forwards to `__loom_host.log` in test harnesses, `window.Toolbox.log` inside Toolbox sandboxes, or structured `console` output in standalone browser environments.

## 12. `std/test`
Language-native test library (CLI runner scheduled for Phase 3):
* Registration: `reset()`, `suite(name, fn)`, `test(name, fn)`, `test_async(name, async fn)`
* Assertions: `assert_true`, `assert_eq`, `assert_neq`, `assert_ok`, `assert_err`, `assert_some`, `assert_none`, `expect_fail`
* Execution: `run_all() -> Task<TestReport>` returning `{ total, passed, failed, cases }`

## 13. `std/ui`
Portable typed reactive UI library — documented in full in [UI_PROGRAMMING_MODEL.md](./UI_PROGRAMMING_MODEL.md).
