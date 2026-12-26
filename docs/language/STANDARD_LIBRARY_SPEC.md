# Loom Standard Library Specification

> **Status:** **Implemented (Phase 2 — 13 Tier 1 Portable Modules + Verified Tier 2 Toolbox Library)** —
> - **Implemented (`packages/lang-stdlib/`)**: Tier 0 Prelude (`Int`, `Float`, `Text`, `Bool`, `List`, `MutList`, `Map`, `MutMap`, `Set`, `MutSet`, `Option`, `Result`, `Error`, `print`) and 13 Tier 1 modules: `std/text`, `std/collections`, `std/math`, `std/json`, `std/task`, `std/path`, `std/time`, `std/validate`, `std/regex`, `std/crypto`, `std/log`, `std/test`, and reactive `std/ui` (all function-level tree-shaken; see [STANDARD_LIBRARY_REFERENCE.md](./STANDARD_LIBRARY_REFERENCE.md)).
> - **Implemented & Contract-Verified (`packages/lang-target-toolbox/`)**: Tier 2 Toolbox Library (`toolbox/app`, `toolbox/lifecycle`, `toolbox/storage`, `toolbox/notifications`, `toolbox/window`, `toolbox/clipboard`, `toolbox/fs`, `toolbox/net`, `toolbox/intents`, `toolbox/menus`, `toolbox/theme`, `toolbox/dialogs`, `toolbox/log`, `toolbox/ui`; see [TOOLBOX_APPLICATION_API.md](./TOOLBOX_APPLICATION_API.md)).
> - **Deferred (Phase 3+)**: Target-neutral `std/http` & `std/fs` portable facades for non-Toolbox targets and `loom test` CLI runner.
> **Guiding Principle:** Batteries-included for real software without turning the standard library into an unstructured monolith or coupling general-purpose code to Toolbox.

---

## 1. Strict Four-Tier Separation

Loom draws hard architectural boundaries between four distinct API tiers:

| Tier | Namespace / Access | Portability | Examples |
| --- | --- | --- | --- |
| **Tier 0 — Language Primitives & Prelude** | Available everywhere (no `use`) | Universal (every target) | `Int`, `Float`, `Text`, `Bool`, `Bytes`, `Void`, `List<T>`, `Map<K, V>`, `Set<T>`, `Option<T>`, `Result<T, E>`, `Error`, `Task<T>`, `print` |
| **Tier 1 — General-Purpose Standard Library** | `use std/<module>` | Portable (Toolbox, Web, future Node/CLI/WASM) | `std/text`, `std/collections`, `std/math`, `std/json`, `std/time`, `std/regex`, `std/validate`, `std/path`, `std/crypto`, `std/task`, `std/log`, `std/test`, `std/http`, `std/fs`, `std/ui` |
| **Tier 2 — Toolbox Platform Library** | `use toolbox/<module>` | Toolbox target only (`lang-target-toolbox`) | `toolbox/app`, `toolbox/lifecycle`, `toolbox/storage`, `toolbox/fs`, `toolbox/net`, `toolbox/window`, `toolbox/menus`, `toolbox/notifications`, `toolbox/clipboard`, `toolbox/intents`, `toolbox/theme`, `toolbox/dialogs` |
| **Tier 3 — Third-Party Ecosystem Packages** | `use <pkg>` (via `project.loom`) | Package-declared targets | SQL/ORM drivers, CSV/XLSX parsers, chart engines, Markdown renderers, domain SDKs |

### Architectural Boundary Rule
* `std/*` modules **MUST NEVER** import `toolbox/*` directly.
* Portable capability modules (`std/http`, `std/fs`, `std/ui`, `std/log`) define **target-neutral interfaces** whose concrete implementation is supplied by the active compiler target (`lang-target-toolbox` binds `std/http` → `toolbox/net` and `std/fs` → `toolbox/fs`; a future `lang-target-node` binds them to Node APIs).
* **Removed from `std/*` vs Phase 0 draft:** `std/db` (previously listed in `DEVELOPER_EXPERIENCE.md:66`) is **demoted to Tier 3 / Ecosystem**. Designing a universal database abstraction inside `std/*` prematurely forces SQL vs KV compromises; Toolbox apps should use typed `toolbox/storage` (or future `std/kv`), while relational DB drivers belong in ecosystem packages.

---

## 2. Global Naming, Error & Type Conventions

1. **Naming**:
   * Modules: `lowercase` (`std/text`, `std/collections`, `toolbox/storage`).
   * Types, records, choices, traits: `PascalCase` (`DateTime`, `HttpRequest`, `StorageUsage`).
   * Functions, methods, parameters, record fields: `snake_case` (`read_text`, `set_title`, `from_int`).
   * Predicates: `is_*` / `has_*` / `starts_with` / `contains` returning `Bool`.
   * Fallible conversions: `parse_*` / `try_*` returning `Result<T, Error>` or `Option<T>`.
2. **Canonical Built-In `Error` Type (Tier 0 Prelude)**:
   ```loom
   pub record Error {
     code: Text,       // Stable machine-readable code e.g. "json.syntax", "permission.denied", "net.timeout"
     message: Text,    // Human-readable explanation
     detail: Text? = None,
     cause: Error? = None,
   }
   ```
   Every fallible function across `std/*` and `toolbox/*` returns `Result<T, Error>` so `?` composes seamlessly without manual error-type wrapping.
3. **Zero Silent Coercions**:
   * `Int` and `Float` never implicitly coerce. Conversions are explicit: `Float.from_int(n)`, `Int.truncate(f)`, `Int.round(f)`, `Int.parse(s) -> Result<Int, Error>`.
   * `Option<T>` (`T?`) is used whenever absence is expected and non-exceptional (`list.get(idx) -> T?`, `map.get(key) -> V?`, `text.index_of(sub) -> Int?`).
   * `Result<T, Error>` is used whenever an operation can fail with a reason (`json.parse`, `fs.read_text`, `net.fetch`, `storage.set`).

---

## 3. Tier 1: General-Purpose Standard Library (`std/*`)

### Dependency Hierarchy (Strict Acyclic DAG)
```text
Tier 0 Prelude (Int, Float, Text, Bool, Bytes, List, Map, Set, Option, Result, Error)
  ├── std/math, std/text, std/collections, std/path, std/log
  ├── std/regex (depends on std/text)
  ├── std/time (depends on std/text)
  ├── std/json (depends on std/text, std/collections)
  ├── std/validate (depends on std/text, std/collections, std/regex)
  ├── std/crypto (WebCrypto / host subtle crypto)
  ├── std/task (structured async combinators)
  ├── std/test (assertions & test registration)
  └── Target-Bound Portable Facades: std/http, std/fs, std/ui
```

### Representative Module Contracts

#### Core: `std/text`, `std/collections`, `std/math`
```loom
// std/text
pub fn trim(s: Text) -> Text
pub fn split(s: Text, sep: Text) -> List<Text>
pub fn join(parts: List<Text>, sep: Text) -> Text
pub fn replace(s: Text, from: Text, to: Text) -> Text
pub fn starts_with(s: Text, prefix: Text) -> Bool
pub fn ends_with(s: Text, suffix: Text) -> Bool
pub fn contains(s: Text, sub: Text) -> Bool
pub fn slice(s: Text, start: Int, end: Int) -> Result<Text, Error>
pub fn to_lower(s: Text) -> Text
pub fn to_upper(s: Text) -> Text

// std/collections (pure non-mutating transforms; works on read-only List<T>)
pub fn map<A, B>(items: List<A>, f: fn(A) -> B) -> List<B>
pub fn filter<A>(items: List<A>, pred: fn(A) -> Bool) -> List<A>
pub fn fold<A, B>(items: List<A>, init: B, f: fn(B, A) -> B) -> B
pub fn find<A>(items: List<A>, pred: fn(A) -> Bool) -> A?
pub fn sort_by<A, K: Comparable>(items: List<A>, key: fn(A) -> K) -> List<A>
pub fn group_by<A, K>(items: List<A>, key: fn(A) -> K) -> Map<K, List<A>>
pub fn chunk<A>(items: List<A>, size: Int) -> List<List<A>>

// std/math
pub fn abs_int(n: Int) -> Int
pub fn abs_float(x: Float) -> Float
pub fn min_int(a: Int, b: Int) -> Int
pub fn max_int(a: Int, b: Int) -> Int
pub fn clamp_int(v: Int, lo: Int, hi: Int) -> Int
pub fn pow(base: Float, exp: Float) -> Float
pub fn round_to(x: Float, decimals: Int) -> Float
pub fn sum_float(xs: List<Float>) -> Float
pub fn mean(xs: List<Float>) -> Float?
```

#### Data: `std/json`, `std/time`, `std/validate`
```loom
// std/json
pub choice JsonValue {
  Null,
  Bool(v: Bool),
  Num(v: Float),
  Str(v: Text),
  Arr(items: List<JsonValue>),
  Obj(fields: Map<Text, JsonValue>),
}
pub fn parse(raw: Text) -> Result<JsonValue, Error>
pub fn stringify(val: JsonValue, pretty: Bool = false) -> Text
pub fn get_text(val: JsonValue, path: Text) -> Result<Text, Error>
pub fn get_int(val: JsonValue, path: Text) -> Result<Int, Error>
pub fn get_float(val: JsonValue, path: Text) -> Result<Float, Error>

// std/time
pub record Duration { millis: Int }
pub record DateTime { epoch_ms: Int }
pub fn now() -> DateTime
pub fn parse_iso(raw: Text) -> Result<DateTime, Error>
pub fn format_iso(dt: DateTime) -> Text
pub fn add(dt: DateTime, d: Duration) -> DateTime

// std/validate
pub record ValidationIssue { field: Text, message: Text }
pub fn non_empty(field: Text, value: Text) -> Result<Text, ValidationIssue>
pub fn in_range(field: Text, value: Int, min: Int, max: Int) -> Result<Int, ValidationIssue>
```

#### Concurrency: `std/task`
```loom
pub record CancelToken { ... }
pub fn sleep(ms: Int) -> Task<Void>
pub async fn all<T>(tasks: List<Task<T>>) -> Result<List<T>, Error>
pub async fn race<T>(tasks: List<Task<T>>) -> Result<T, Error>
pub async fn timeout<T>(ms: Int, work: Task<T>) -> Result<T, Error>
```

#### Portable Systems & UI: `std/path`, `std/http`, `std/fs`, `std/ui`
* `std/path`: Pure string path manipulation (`join`, `dirname`, `basename`, `extname`, `normalize`) — zero I/O, zero permissions.
* `std/http`: Portable `HttpRequest`, `HttpResponse`, `get`, `post`, `fetch`. On Toolbox target, delegates strictly to `toolbox/net` (enforcing `network` permission + HTTPS `allow_origins`).
* `std/fs`: Portable `read_text`, `write_text`, `read_bytes`, `write_bytes`, `stat`, `readdir`, `mkdir`, `remove`, `rename`. On Toolbox target, delegates to `toolbox/fs`.
* `std/ui`: Lightweight composable UI builders (`column`, `row`, `heading`, `text`, `card`, `badge`, `button`, `input`, `list`, `state<T>`, `mount`). Compiles to clean DOM nodes styled via `--tb-*` tokens inside Toolbox, and standard DOM on future web targets.

---

## 4. Tier 2: Toolbox-Specific Standard Library (`toolbox/*`)

Exposes capabilities unique to Toolbox's desktop/sandbox environment (strictly matching `window.Toolbox` in `src/runtime/bridge/sandbox-bootstrap.ts:208-290`—never exposing `sdk.system`):

| Module | Functions / Types | Permission | Notes |
| --- | --- | --- | --- |
| `toolbox/app` | `id()`, `name()`, `version()`, `launch_args()`, `asset(name) -> Text?` | None | Frozen metadata |
| `toolbox/lifecycle` | `on_suspend(cb)`, `on_resume(cb)`, `on_before_close(cb)` | None | `ready()` invoked automatically; `before_close` bounded to 1200ms |
| `toolbox/storage` | `get<T>(k)`, `set(k, v)`, `remove(k)`, `keys()`, `clear()`, `usage() -> Result<StorageUsage, Error>` | `storage` | `StorageUsage { app_id, key_count, bytes_used, max_keys, max_bytes }` (matches real `IsolatedStorageService`) |
| `toolbox/notifications` | `send(title, body?, level?) -> Result<Bool, Error>` | `notifications` | Returns `Ok(false)` if rate-limited (1200ms per-app cooldown), `Ok(true)` if delivered |
| `toolbox/window` | `set_title(t)`, `set_badge(b?)`, `request_attention()`, `close()`, `get_bounds()` | `window:manage` (except `get_bounds`) | Clamped by host `WindowManager` |
| `toolbox/menus` | `set_menus(sections)`, `on_action(cb)` | None | Max 8 sections × 24 items |
| `toolbox/intents` | `dispatch(action, payload, target?)`, `list_handlers(action)` / `on_handle(action, fn)` | `intents:send` / `intents:receive` | 30s cross-sandbox timeout |
| `toolbox/clipboard` | `read() -> Result<Text, Error>`, `write(text) -> Result<Void, Error>` | `clipboard:read` / `clipboard:write` | Audited via `PermissionService` |
| `toolbox/theme` | `current() -> Theme`, `on_change(cb)` | None | `choice Theme { Light, Dark }` |
| `toolbox/dialogs` | `alert(msg)`, `confirm(msg) -> Bool`, `prompt(msg, def?) -> Text?` | None | Note: currently wraps native host browser dialogs |

---

## 5. Browser Compatibility & Bundle-Size Strategy
* Every `std/*` module must execute in strict null-origin browser sandboxes (`connect-src 'none'`, no `eval`, no Node built-ins).
* Because Toolbox enforces `MAX_SOURCE_BYTES = 1 MiB` (`src/runtime/manifest.ts:144`), the Phase 1 compiler **MUST tree-shake `std/*` at the function level**, emitting only transitively called functions. A small app importing `std/math` for `math.round_to` should pay `< 200 bytes`, not the entire math library.
