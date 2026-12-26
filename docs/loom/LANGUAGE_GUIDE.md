# Loom Language & Standard Library Guide

This guide documents **currently implemented** Loom syntax, types, semantics, and standard-library modules.

---

## 1. Bindings & Primitive Types

* `let` declares an immutable binding; `var` declares a mutable binding.
* Primitive types: `Int` (safe signed integer ±(2⁵³−1), truncating integer division), `Float` (IEEE 754 64-bit), `Text` (UTF-8 string), `Bool`, `Void`.
* **No implicit `Int` → `Float` coercion**: conversions must be explicit (`to_float(n)`, `to_int(x)`).

```loom
let count: Int = 42
var retries = 3
retries = retries - 1

let ratio: Float = to_float(count) / 2.0
let greeting: Text = "Count is ${count}, ratio is ${ratio}"
```

String interpolation uses `"${expression}"`. Regular `{}` braces inside strings are literal characters.

---

## 2. Functions & Control Flow

```loom
pub fn clamp_score(n: Int) -> Int {
  if n < 0 {
    return 0
  } else if n > 100 {
    return 100
  }
  return n
}

pub fn sum_until(limit: Int) -> Int {
  var total = 0
  var i = 0
  while i < limit {
    total = total + i
    i = i + 1
  }
  return total
}
```

Anonymous functions use `fn(x: Int) => x * 2` or block syntax `fn(x: Int) -> Int { return x * 2 }`.

---

## 3. Collections & Immutability

* Lists, maps, and sets are **read-only by default** in the type system (`List<T>`, `Map<K, V>`, `Set<T>`).
* List literals use `[1, 2, 3]`.
* Map literals use `#{ "a": 1, "b": 2 }`, and empty maps use `Map.new()` (`{}` is reserved strictly for code blocks).
* Immutable updates return new collections (e.g. `std/collections` `append`, `update_at`, `remove_at`, `map`, `filter`, `fold`).

```loom
use std/collections as col

let nums = [1, 2, 3, 4]
let doubled = col.map(nums, fn(n: Int) => n * 2)
let meta = #{ "lang": "loom", "version": "0.7.0" }
let empty_map = Map.new()
```

---

## 4. Records, Choices, Pattern Matching & Generics

```loom
pub record Point {
  x: Int,
  y: Int,
}

pub choice Status {
  Pending,
  Done(elapsed_ms: Int),
  Failed(reason: Text),
}

pub fn describe(s: Status) -> Text {
  return match s {
    Pending => "waiting",
    Done(ms) => "finished in ${ms}ms",
    Failed(reason) => "failed: ${reason}",
  }
}
```

The compiler checks `match` exhaustiveness on `choice`, `Option<T>`, and `Result<T, E>` types.

---

## 5. Traits & Generics

```loom
trait Describable {
  fn describe(self) -> Text
}

pub fn identity<T>(value: T) -> T {
  return value
}
```

---

## 6. Error Handling (`Result`, `Option`, `?`, `defer`)

Loom avoids hidden null references and untyped exceptions:

* `Option<T>`: `Some(value)` or `None`
* `Result<T, E>`: `Ok(value)` or `Err(error)` (for `Result<Void, Error>`, use `Ok()`)
* `?` propagates `Err(e)` early from functions returning `Result`.
* `defer` schedules cleanup statements to run when the enclosing scope exits.

```loom
pub fn parse_positive(raw: Text) -> Result<Int, Error> {
  if raw == "" {
    return Err(Error("empty", "Input cannot be empty"))
  }
  return Ok(1)
}

pub fn run_flow() -> Result<Void, Error> {
  defer print("cleanup complete")
  let n = parse_positive("ok")?
  print("value=${n}")
  return Ok()
}
```

---

## 7. Modules & Visibility

* Declarations are private to their file by default; add `pub` to export them.
* Import standard modules, relative files, or installed packages with `use`:

```loom
use std/text as text
use ./helpers as helpers
use "@madselkie/money" as money
```

Circular module dependencies are rejected at compile time with the full cycle trace.

---

## 8. Concurrency (`async`/`await`, `std/task`, `worker fn`)

```loom
use std/task as task

pub async fn delayed_greeting() -> Text {
  await task.sleep(10)
  return "ready"
}
```

`worker fn` declares isolated compute functions that can only receive/return serializable values and run on a separate worker dispatcher where supported.

---

## 9. Portable Standard Library (`std/*`)

All 13 `std/*` modules are built into the standalone `loom` CLI — zero third-party packages required:

| Module | Purpose | Key Functions | Runtime Requirements |
| --- | --- | --- | --- |
| `std/text` | UTF-8 text manipulation | `trim`, `split`, `join`, `replace`, `slice`, `to_lower`, `to_upper`, `len`, `is_blank`, `capitalize`, `truncate` | Portable (Node & Browser) |
| `std/collections` | Immutable collection transforms | `map`, `filter`, `fold`, `find`, `sort_by`, `group_by`, `chunk`, `append`, `unique`, `flat_map`, `range` | Portable (Node & Browser) |
| `std/math` | Explicit `Int` / `Float` math | `abs_int`, `clamp_int`, `sum_int`, `abs_float`, `pow`, `sqrt`, `round_to`, `mean`, `median`, `lerp` | Portable (Node & Browser) |
| `std/json` | Typed JSON parsing & queries | `parse`, `stringify`, `get_text`, `get_int`, `get_float`, `get_bool`, `get_list`, `has_path` | Portable (Node & Browser) |
| `std/task` | Async task coordination | `sleep`, `all`, `race`, `timeout`, `retry`, `cancel_token` | Portable (Node & Browser) |
| `std/path` | Pure POSIX path manipulation | `join`, `dirname`, `basename`, `extname`, `stem`, `with_ext`, `normalize`, `is_within` | Portable (Node & Browser) |
| `std/time` | UTC & timezone-safe dates/durations | `now`, `from_epoch_ms`, `from_utc`, `parse_iso`, `format_iso`, `format_in_zone`, `add`, `sub`, `diff`, `seconds`, `days` | Portable (Node & Browser `Intl`) |
| `std/validate` | Composable input validation | `non_empty`, `min_len`, `max_len`, `is_email`, `is_https_url`, `in_range_int`, `one_of`, `collect`, `to_error` | Portable (Node & Browser) |
| `std/regex` | Safe compiled regular expressions | `compile`, `is_match`, `find`, `find_all`, `replace`, `replace_all`, `split`, `escape` | Portable (JS RegExp engine) |
| `std/crypto` | Web Crypto primitives | `sha256_hex`, `sha512_hex`, `hmac_sha256_hex`, `random_uuid`, `random_hex`, `constant_time_eq` | Portable (Node ≥ 20 Web Crypto & Browser HTTPS) |
| `std/log` | Structured logging | `create`, `debug`, `info`, `warn`, `error` | Portable (Node & Browser) |
| `std/test` | Language-native testing | `suite`, `test`, `test_async`, `assert_true`, `assert_eq`, `assert_neq`, `assert_ok`, `assert_err`, `assert_some`, `assert_none`, `expect_fail` | Portable (`loom test`) |
| `std/ui` | Reactive declarative UI | `state`, `derived`, `mount_app`, `column`, `row`, `heading`, `text`, `button`, `input`, `table`, `chart`, `modal` | Requires a browser DOM (`toolbox` target or web host) |

> **Toolbox SDK bindings (`toolbox/*`)** are separate from `std/*` and are only available when compiling with `target: "toolbox"`. See [Build Targets & Execution](./TARGETS.md).
