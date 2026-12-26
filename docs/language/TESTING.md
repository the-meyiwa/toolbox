# Testing Loom Software (`std/test` & `loom test`)

> **Implementation:** [test-runner.ts](file:///Users/Meyiwa/Documents/GitHub/toolbox/packages/lang-cli/test-runner.ts) + `std/test` in [signatures.ts](file:///Users/Meyiwa/Documents/GitHub/toolbox/packages/lang-stdlib/signatures.ts).

## Test Discovery

Running `loom test` discovers all `.loom` files matching:
* `tests/**/*.loom`
* `**/*.test.loom`

*(Automatically skips `dist/`, `node_modules/`, and `.git/`, and runs completely independently of Toolbox.)*

## Authoring Tests

### Style A — Direct `test_*` Functions (Recommended)
```loom
use std/test as t
use std/task as task
use ../src/lib as money

pub fn test_add_and_format() -> Void {
  let sum = t.assert_ok(money.add(money.of(1250, "USD"), money.of(375, "USD")))
  t.assert_eq(money.format(sum), "USD 16.25")
}

pub async fn test_async_money_check() -> Void {
  await task.sleep(1)
  t.assert_eq(money.format(money.of(0, "USD")), "USD 0.00")
}
```

### Style B — Grouped `std/test.suite` + `run_tests()`
```loom
use std/test as t

pub async fn run_tests() -> t.TestReport {
  t.reset()
  t.suite("parser", fn() => {
    t.test("handles empty input", fn() => {
      t.assert_true(true)
    })
  })
  return await t.run_all()
}
```

## Assertions
* `t.assert_true(cond, msg?)`
* `t.assert_eq(actual, expected, msg?)`, `t.assert_neq(actual, expected, msg?)`
* `t.assert_ok(result) -> T`, `t.assert_err(result) -> E`
* `t.assert_some(option) -> T`, `t.assert_none(option)`
* `t.expect_fail(fn() => ..., msg?)`

## Exit Codes & CI Output
* Exits `0` when all tests pass, `1` on any assertion failure or compile error.
* Supports `loom test --json` (`loom.diagnostics.v1` envelope with full `cases` breakdown).
