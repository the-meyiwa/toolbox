# Language Philosophy & Specification (Workstream A)

> **Official Working Name:** **Loom** (`.loom`, manifest `project.loom`) — approved in [DECISIONS.md](./DECISIONS.md).
> **Status:** **Implemented (Phases 1 & 2)** — Core compiler (`packages/lang-core`), 13 portable `std/*` modules including reactive `std/ui` (`packages/lang-stdlib`), hygienic JS backend (`packages/lang-codegen-js`), verified Toolbox target (`packages/lang-target-toolbox`), and 4 real-world apps (`packages/lang-examples`).
> **Core Principle:** *Good software development should feel natural. Complexity should be intentional, not compulsory.*

---

## 1. Language Identity

### What Kind of Language This Is
Loom is a **general-purpose, statically typed, expression-oriented programming language** designed for clarity, zero-ceremony project setup, and batteries-included productivity. It compiles to self-contained, deterministic **ES2022 JavaScript** as its initial target—making it natively executable inside Toolbox's null-origin sandbox today—while keeping its language core completely decoupled from Toolbox so it can target standard browsers, Node.js, or native/WASM backends in the future.

### What Problems It Solves
1. **Ecosystem & Config Fatigue**: Building a modest web/desktop utility today often requires wiring `package.json`, `tsconfig.json`, a bundler, a linter, a formatter, a test runner, and dozens of micro-dependencies. Loom collapses this into **one language, one compiler, one optional manifest, and a coherent standard library**.
2. **Silent Runtime Failures**: Eliminates JavaScript's `null`/`undefined` duality, implicit type coercions, `this` binding traps, and invisible untyped exceptions via `Option<T>`, `Result<T, E>`, and static type inference.
3. **Permission & Platform Friction**: Makes asynchronous, permission-mediated capabilities (storage, files, HTTP, notifications, inter-app intents) feel first-class and type-safe without hiding security boundaries.

### Intended Programming Domains
* General application development & business logic
* Data processing, transformation pipelines & automation scripts
* Algorithms, data structures & reusable libraries
* Interactive Toolbox desktop/web applications & developer tools
* Future server-side services and CLI utilities

### What It Deliberately Avoids
* **Not a UI-only DSL**: `app { ... }` / `project.loom` and the portable `std/ui` library are optional layers (per `ADR-002`, no special `view` keyword exists in `lang-core`); pure libraries, algorithms, and CLI/data programs require neither.
* **No `null`/`undefined` split**: Absence is modeled exclusively by `Option<T>` (`T?`).
* **No class inheritance hierarchies**: Composition via `record`, `choice` (ADTs), and `trait` replaces fragile deep subclassing.
* **No borrow-checker barrier for beginners**: Uses managed memory + immutability-by-default + `defer` cleanup instead of lifetime annotations.
* **No competing module formats**: One unified `use` path model (no CommonJS vs ESM vs bundler-alias confusion).

---

## 2. Comparative Evaluation of Established Languages

| Language | Adopted Principles | Deliberately Avoided |
| --- | --- | --- |
| **Python** | Approachability, batteries-included stdlib, readable control flow | Dynamic runtime type errors, significant-whitespace fragility, packaging fragmentation (`pip`/`venv`/`poetry`) |
| **Go** | Fast cohesive toolchain (`fmt`/`test`/`build`), simple project model, `defer`, composition over inheritance | Verbose `if err != nil` repetition, `nil` pointer panics, weak sum types |
| **Rust** | `Result<T, E>`, `Option<T>`, `?` propagation, exhaustive `match`, `let` immutability-by-default, great diagnostics | Steep lifetime/borrow-checker learning curve for everyday app development |
| **Kotlin / Swift** | Clean expression syntax, `T?` ergonomics, concise lambdas, strong local inference | Large grammar surface, heavy JVM/Apple toolchain coupling, null-interop legacy |
| **TypeScript** | Structural ergonomics, modern JS target compatibility, type narrowing | Unsound escape hatches (`any`, type assertions), complex `tsconfig`/bundler ecosystem, JS runtime quirks leaking through |
| **C#** | Clean `async`/`await`, LINQ-style collection transformations, strong tooling | Enterprise ceremony, heavy OO class boilerplate |
| **Zig** | Explicitness, minimal hidden control flow, simple build philosophy | Manual memory allocation burden for general productivity apps |

---

## 3. Syntax Exploration & Selection

### Candidates Evaluated
1. **Candidate A — Indentation-Sensitive (Pythonic)**: Minimal punctuation, but brittle during copy-paste/refactoring, awkward for multi-line callbacks and nested UI layouts, and harder for incremental IDE error recovery.
2. **Candidate B — C/JS-Style Braces + Semicolons**: Familiar to JS authors, but retains high visual noise (`const`, `function`, `===`, `;`, `(cond)`).
3. **Candidate C (Selected) — Clean Brace-Delimited, Semicolon-Optional, Expression-Oriented**:
   * Braces `{ ... }` delimit blocks cleanly for both human scanning and Lezer/Pratt parsing.
   * Semicolons are optional (newlines terminate statements; operators continue expressions).
   * Conditions omit redundant outer parentheses (`if total > 0 { ... }`).
   * Immutable bindings use `let`; explicit mutability uses `var`.
   * Functions use `fn` / `async fn` / `worker fn`.
   * Data types use `record` (product type), `choice` (sum type / ADT), and `trait` (behaviour contract).

### Core Grammar Summary

```loom
// Variables & Constants
let max_items = 100              // Immutable (inferred Int)
var count: Int = 0               // Explicitly mutable
count = count + 1

// Functions (expression-oriented; explicit params, inferred or explicit return)
fn clamp(value: Int, low: Int, high: Int) -> Int {
  if value < low {
    low
  } else if value > high {
    high
  } else {
    value
  }
}

// Records (immutable value data with structural copy-update `with`)
record Task {
  id: Text,
  title: Text,
  done: Bool = false,
}

let t1 = Task { id: "1", title: "Draft spec" }
let t2 = t1 with { done: true }

// Choices (Algebraic Data Types / Tagged Unions)
choice LoadState<T> {
  Idle,
  Loading,
  Ready(data: T),
  Failed(message: Text),
}

// Traits & Implementation (Composition without inheritance)
trait Describable {
  fn describe(self) -> Text
}

implement Describable for Task {
  fn describe(self) -> Text {
    let mark = if self.done { "[x]" } else { "[ ]" }
    "{mark} {self.title}"
  }
}

// Exhaustive Pattern Matching
fn render_state(state: LoadState<Text>) -> Text {
  match state {
    Idle => "Waiting",
    Loading => "Loading...",
    Ready(data) => data,
    Failed(message) => "Error: {message}",
  }
}

// Loops & Collections
let numbers = [1, 2, 3, 4, 5]
var sum = 0
for n in numbers {
  sum = sum + n
}
```

---

## 4. Type System (`ADR-003`, `ADR-004`)

* **Primitive Types**: `Int`, `Float`, `Text`, `Bool`, `Bytes`, `Void`.
* **Built-In Generic Types**: `List<T>`, `Map<K, V>`, `Set<T>`, `Option<T>` (shorthand `T?`), `Result<T, E>`, `Task<T>`.
* **Inference Strategy**: Local bidirectional inference inside functions (`let items = [1, 2, 3]` → `List<Int>`); top-level `fn` parameters require explicit types to guarantee clear API contracts, fast IDE checking, and localized error messages.
* **Type Narrowing**: `match` arms and `if let Some(x) = opt { ... }` narrow types safely without casts.
* **Error Handling**:
  * Expected failures return `Result<T, E>` (`Ok(value)` / `Err(error)`).
  * The `?` postfix operator unwraps `Ok(v)` or returns `Err(e)` early from any enclosing function returning `Result`.
  * No unchecked exceptions for domain or I/O failures; unrecoverable bugs (e.g., invalid index) trap cleanly without corrupting host state.

---

## 5. Memory & Execution Model (`ADR-005`)

* **Managed Memory (GC)**: Automatic garbage collection (provided by the JS engine on ES2022 targets and WASM-GC/runtime GC on future targets).
* **Value-First Mutability Discipline**: Bindings (`let`) and `record` fields are immutable by default. Mutation is opt-in (`var`) and scoped, avoiding accidental shared-state aliasing bugs without requiring Rust lifetime syntax.
* **Deterministic Resource Cleanup (`defer`)**:
  ```loom
  fn process_temp() -> Result<Text, Error> {
    let handle = open_resource()?
    defer handle.close()
    handle.read_all()
  }
  ```
  Compiles cleanly to `try { ... } finally { ... }` on the JS backend.

---

## 6. Concurrency & Asynchronous Programming (`ADR-006`)

* **Cooperative Async (`async fn` / `await`)**: Built-in, zero callback nesting. Every `async fn` returns a `Task<T>` (compiled to JS `Promise<T>`).
* **Structured Concurrency Combinators (`std/task`)**:
  * `task.all([t1, t2])`: Await multiple concurrent tasks; fails fast on error.
  * `task.race([t1, t2])`: First completed task wins.
  * `task.timeout(5000, fetch_data())`: Returns `Result<T, TimeoutError>`.
* **Isolated CPU Work (`worker fn`)**:
  ```loom
  worker fn crunch_primes(limit: Int) -> Int {
    // Runs inside Toolbox's isolated AppWorkerRunner (no DOM/SDK access)
    ...
  }
  ```
  Compiler automatically extracts `worker fn` into `source.workerJs` and rewrites call sites to `await Toolbox.worker.run(...)`.

---

## 7. Modules & Dependencies (`ADR-009`)

* **Unified `use` Paths**:
  * `use std/json` — Standard library (tree-shaken & bundled by compiler).
  * `use toolbox/storage` — Target-provided Toolbox SDK binding (triggers static permission inference).
  * `use ./models` — Local project module (`src/models.loom`).
  * `use csv` — External package declared in `project.loom` (resolved via `project.lock`).
* **Visibility**: Declarations are module-private by default; `pub` exports a `fn`, `record`, `choice`, or `trait`.
* **Circular Dependencies**: Disallowed at compile time with an explicit cycle trace diagnostic (`E204: Circular module dependency A -> B -> A`).

---

## 8. Validation Against 8 Realistic Programs (Part X)

### Example 1: Basic Application (Calculations & Output)
```loom
use std/math

fn compound_interest(principal: Float, rate: Float, years: Int) -> Float {
  principal * math.pow(1.0 + rate, Float.from_int(years))
}

fn main() {
  let final_amount = compound_interest(1000.0, 0.05, 10)
  print("After 10 years: ${math.round(final_amount, 2)}")
}
```

### Example 2: Data Processing Pipeline
```loom
record Sale { region: Text, amount: Float, refunded: Bool }

fn summarize_sales(sales: List<Sale>) -> Map<Text, Float> {
  var totals: Map<Text, Float> = {}
  for s in sales {
    if !s.refunded {
      let current = totals.get(s.region) ?? 0.0
      totals.set(s.region, current + s.amount)
    }
  }
  totals
}
```

### Example 3: API Interaction (Toolbox SDK + Explicit Origin Allowlist)
```loom
app {
  id: "dev.local.weather",
  name: "Weather Check",
  version: "1.0.0",
  category: "utilities",
  allow_origins: ["https://api.open-meteo.com"],
}

use std/json
use toolbox/net

async fn fetch_temperature(lat: Float, lon: Float) -> Result<Float, Error> {
  let url = "https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}&current_weather=true"
  let res = await net.get(url)?
  let body = json.parse(res.text)?
  body.get_float("current_weather.temperature")
}
```

### Example 4: Stateful Application (`Toolbox.storage`)
```loom
app {
  id: "dev.local.counter",
  name: "Persistent Counter",
  version: "1.0.0",
  category: "utilities",
}

use toolbox/storage

async fn increment_counter() -> Result<Int, Error> {
  let current = (await storage.get<Int>("count")?) ?? 0
  let next = current + 1
  await storage.set("count", next)?
  Ok(next)
}
```

### Example 5: Interactive Toolbox Application (UI, Events, State, Notifications)
```loom
app {
  id: "dev.local.quicktasks",
  name: "Quick Tasks",
  version: "1.0.0",
  description: "Minimal persistent task checklist.",
  category: "productivity",
}

use toolbox/storage
use toolbox/notifications
use toolbox/window
use toolbox/ui

record Task { id: Text, title: Text, done: Bool }

async fn main() -> Result<Void, Error> {
  await window.set_title("Quick Tasks")?
  var tasks: List<Task> = (await storage.get<List<Task>>("tasks")?) ?? []

  ui.mount(ui.column([
    ui.heading("Quick Tasks"),
    ui.button("Add Task", async fn() {
      tasks.push(Task { id: "t-{tasks.len() + 1}", title: "New item", done: false })
      let _ = await storage.set("tasks", tasks)
      let _ = await notifications.send("Task Saved", "You now have {tasks.len()} tasks.")
    }),
  ]))
  Ok(())
}
```

### Example 6: Reusable Multi-Module Library
```loom
// project.loom
project {
  name: "money",
  version: "0.2.0",
  kind: "library",
}

// src/currency.loom
pub record Money { cents: Int, currency: Text }

pub fn add(a: Money, b: Money) -> Result<Money, Text> {
  if a.currency != b.currency {
    return Err("Cannot add {a.currency} and {b.currency}")
  }
  Ok(Money { cents: a.cents + b.cents, currency: a.currency })
}

// src/format.loom
use ./currency

pub fn display(m: currency.Money) -> Text {
  let whole = m.cents / 100
  let frac = m.cents % 100
  "{m.currency} {whole}.{frac}"
}
```

### Example 7: Error Handling & Recovery
```loom
use std/json

record Config { port: Int, host: Text }

fn load_config(raw: Text) -> Config {
  let parsed = parse_config(raw)
  match parsed {
    Ok(cfg) => cfg,
    Err(reason) => {
      print("Using fallback config ({reason})")
      Config { port: 8080, host: "localhost" }
    }
  }
}

fn parse_config(raw: Text) -> Result<Config, Text> {
  let obj = json.parse(raw)?
  let port = obj.get_int("port")?
  let host = obj.get_text("host")?
  Ok(Config { port: port, host: host })
}
```

### Example 8: Asynchronous Concurrent Work
```loom
use std/task
use toolbox/fs

async fn read_pair(a: Text, b: Text) -> Result<List<Text>, Error> {
  task.timeout(3000, task.all([
    fs.read_text(a),
    fs.read_text(b),
  ]))
}
```

### Design Evaluation Against JavaScript
* **Files required for a complete Toolbox app**: **1** (`.loom`) vs 4+ (`manifest.json`, `index.html`, `styles.css`, `app.js`).
* **Config ceremony**: Zero for single-file apps; 1 small `project.loom` for multi-module libraries.
* **Safety**: Missing permissions, unpermitted network origins, unhandled `Result` errors, and type mismatches are caught **before execution** rather than failing silently inside an iframe at runtime.
