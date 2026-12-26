# Your First Loom Program

This tutorial takes you from a fresh `loom` installation to checking, testing, formatting, running, and building a standalone Loom project.

---

## 1. Create a New Project

```bash
loom new hello-world
cd hello-world
```

This creates a minimal, self-contained project:

```text
hello-world/
├── src/
│   └── main.loom
├── tests/
│   └── main.test.loom
├── project.loom
├── project.lock
├── .gitignore
└── README.md
```

---

## 2. Check, Test, and Run Immediately

```bash
loom check
loom test
loom run
```

You should see:

```text
OK hello-world (script) — 1 file(s) checked in ...ms
  PASS  tests/main.test.loom > test_greeting (0ms)
Tests: 1 passed, 0 failed, 1 total (1 file(s), ...ms)
Hello, World!
```

---

## 3. Edit `src/main.loom`

Open `src/main.loom` and try Loom's explicit typing, string interpolation (`"${expr}"`), `Result`, and standard-library modules (`std/text`, `std/collections`, `std/math`):

```loom
use std/text as text
use std/math as math

pub fn summarize(label: Text, scores: List<Int>) -> Result<Text, Error> {
  let clean = text.trim(label)
  if text.is_blank(clean) {
    return Err(Error("invalid_label", "Label must not be blank"))
  }
  let total = math.sum_int(scores)
  return Ok("${text.capitalize(clean)}: total=${total} across ${scores.len()} score(s)")
}

pub fn main() -> Result<Void, Error> {
  let summary = summarize("  sprint one ", [12, 18, 15])?
  print(summary)
  return Ok()
}
```

---

## 4. Add a Unit Test in `tests/main.test.loom`

```loom
use std/test as t
use ../src/main as app

pub fn test_summarize_ok() -> Void {
  let msg = t.assert_ok(app.summarize("alpha", [10, 20]))
  t.assert_eq(msg, "Alpha: total=30 across 2 score(s)")
}

pub fn test_summarize_blank_errors() -> Void {
  let _err = t.assert_err(app.summarize("   ", [1]))
}
```

---

## 5. Format, Check, Test, Run, and Build

```bash
loom fmt --write
loom check
loom test
loom run
loom build
```

`loom build` compiles your project into `dist/helloworld.js` and `dist/helloworld.js.map` — portable ES2022 JavaScript with zero external dependencies.

---

## 6. Single-File Programs (Zero Project Boilerplate)

You can also run a single `.loom` file anywhere without creating `project.loom`:

```loom
// greet.loom
pub fn main() -> Void {
  print("Hello from a single Loom file!")
}
```

```bash
loom check greet.loom
loom run greet.loom
```

---

## Next Steps

* Learn the full syntax and standard library in the [Language Guide](./LANGUAGE_GUIDE.md).
* Install or publish reusable packages in [Packages & Registry](./PACKAGES.md).
* Explore every CLI command in the [Tooling Reference](./TOOLING.md).
