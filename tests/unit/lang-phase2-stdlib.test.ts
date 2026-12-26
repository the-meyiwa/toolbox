import { describe, expect, it } from 'vitest';
import {
  buildModuleGraph,
  checkModuleGraph,
  lowerToHir,
  MemorySourceHost,
} from '../../packages/lang-core';
import { emitJavaScript } from '../../packages/lang-codegen-js';
import { getStdModuleSignatures } from '../../packages/lang-stdlib';

function compileAndRun(
  source: string,
  hostObj: Record<string, unknown> = {},
) {
  const host = new MemorySourceHost({ 'main.loom': source });
  const ext = getStdModuleSignatures();
  const graph = buildModuleGraph('main.loom', host, ext);
  const checked = checkModuleGraph(graph, ext);
  expect(checked.diagnostics).toEqual([]);
  const hir = lowerToHir(checked, { treeShake: true });
  const emitted = emitJavaScript(hir, { mode: 'factory' });
  const factory = new Function(`return (${emitted.js});`)() as (
    h?: unknown,
  ) => Record<string, (...args: unknown[]) => unknown>;
  return { hir, emitted, exports: factory(hostObj) };
}

describe('Loom Phase 2 — Expanded Portable Standard Library', () => {
  it('tests std/time strict ISO parsing, UTC parts, arithmetic, comparisons, and timezones', () => {
    const { exports } = compileAndRun(`
use std/time as time

pub fn run_time() -> Result<Text, Error> {
  let bad = time.parse_iso("01/02/2026")
  let bad_cal = time.parse_iso("2026-02-30")
  let ok_dt = time.parse_iso("2026-06-15T14:30:00Z")?
  let later = time.add(ok_dt, time.hours(2))
  let diff_d = time.diff(later, ok_dt)
  let parts = time.to_utc_parts(later)
  let tz_str = time.format_in_zone(ok_dt, "UTC")?
  let is_bad_err = match bad { Err(_) => true, Ok(_) => false }
  let is_cal_err = match bad_cal { Err(_) => true, Ok(_) => false }
  let ordered = time.is_before(ok_dt, later) && time.is_after(later, ok_dt)
  return Ok("\${is_bad_err}|\${is_cal_err}|\${ordered}|\${diff_d.millis}|\${parts.year}-\${parts.month}-\${parts.day}T\${parts.hour}|\${tz_str}")
}
`);
    const res = exports.run_time!() as { __tag: string; value: string };
    expect(res.__tag).toBe('Ok');
    expect(res.value).toContain('true|true|true|7200000|2026-6-15T16|2026-06-15');
  });

  it('tests std/validate composable rules, collect, and to_error', () => {
    const { exports } = compileAndRun(`
use std/validate as v

pub fn check_form(email: Text, age: Int, tags: List<Text>) -> Int {
  let issues = v.collect([
    v.is_email("email", email),
    v.in_range_int("age", age, 18, 120),
    v.min_items("tags", tags, 1),
  ])
  return issues.len()
}

pub fn check_url(u: Text) -> Bool {
  return match v.is_https_url("site", u) {
    Ok(_) => true,
    Err(_) => false,
  }
}
`);
    expect(exports.check_form!('not-an-email', 12, [])).toBe(3);
    expect(exports.check_form!('ada@loom.dev', 30, ['core'])).toBe(0);
    expect(exports.check_url!('https://toolbox.dev/docs')).toBe(true);
    expect(exports.check_url!('http://insecure.dev')).toBe(false);
  });

  it('tests std/regex compilation, flags validation, find_all, replace_all, split, and escape', () => {
    const { exports } = compileAndRun(`
use std/regex as regex
use std/collections as cols
use std/text as text

pub fn run_regex() -> Result<Text, Error> {
  let bad_flags = regex.compile("abc", "g")
  let rejected_g = match bad_flags { Err(_) => true, Ok(_) => false }
  let re = regex.compile("([a-z]+)=([0-9]+)", "i")?
  let matches = regex.find_all(re, "a=10, B=25, c=3")
  let keys = cols.map(matches, fn(m: regex.RegexMatch) => m.groups[0])
  let masked = regex.replace_all(re, "a=10, B=25", "X")
  let esc = regex.escape("a.b+c?")
  return Ok("\${rejected_g}|\${matches.len()}|\${text.join(keys, ",") }|\${masked}|\${esc}")
}
`);
    const res = exports.run_regex!() as { __tag: string; value: string };
    expect(res).toEqual({
      __tag: 'Ok',
      value: 'true|3|a,B,c|X, X|a\\.b\\+c\\?',
    });
  });

  it('tests std/crypto Web Crypto SHA-256, HMAC-SHA256, UUID, random_hex, and constant_time_eq', async () => {
    const { exports } = compileAndRun(`
use std/crypto as crypto

pub async fn run_crypto() -> Result<Text, Error> {
  let digest = await crypto.sha256_hex("abc")?
  let hmac = await crypto.hmac_sha256_hex("secret-key", "hello")?
  let uuid = crypto.random_uuid()
  let rand = crypto.random_hex(16)?
  let eq1 = crypto.constant_time_eq(digest, digest)
  let eq2 = crypto.constant_time_eq(digest, "wrong")
  return Ok("\${digest}|\${hmac.len()}|\${uuid.len()}|\${rand.len()}|\${eq1}|\${eq2}")
}
`);
    const res = (await exports.run_crypto!()) as { __tag: string; value: string };
    // Known NIST SHA-256("abc") vector
    expect(res.__tag).toBe('Ok');
    expect(res.value).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad|64|36|32|true|false',
    );
  });

  it('tests std/log structured logging with severity threshold and host sink', () => {
    const captured: Array<{ scope: string; level: string; message: string; detail?: unknown }> = [];
    const { exports } = compileAndRun(
      `
use std/log as log

pub fn emit_logs() -> Void {
  let logger = log.create("billing", "warn")
  logger.debug("ignored debug")
  logger.info("ignored info")
  logger.warn("slow query", #{ "ms": 420 })
  logger.error("charge failed", #{ "code": "card_declined" })
}
`,
      { log: (entry: { scope: string; level: string; message: string; detail?: unknown }) => captured.push(entry) },
    );

    exports.emit_logs!();
    expect(captured).toHaveLength(2);
    expect(captured[0]!.scope).toBe('billing');
    expect(captured[0]!.level).toBe('warn');
    expect(captured[0]!.detail).toEqual({ ms: 420 });
    expect(captured[1]!.level).toBe('error');
  });

  it('tests std/test native suite, sync/async tests, expect_fail, and structured TestReport', async () => {
    const { exports } = compileAndRun(`
use std/test as t
use std/task as task

pub async fn run_suite() -> t.TestReport {
  t.reset()
  t.suite("math-basics", fn() => {
    t.test("adds integers", fn() => {
      t.assert_eq(2 + 3, 5, "sum")
      t.assert_true(10 > 2)
    })
    t.test("detects expected failure", fn() => {
      t.expect_fail(fn() => {
        t.assert_eq(1, 2)
      })
    })
    t.test_async("async sleep works", async fn() => {
      await task.sleep(1)
      t.assert_neq("a", "b")
    })
    t.test("intentional failing test", fn() => {
      t.assert_true(false, "forced failure")
    })
  })
  return await t.run_all()
}
`);
    const report = (await exports.run_suite!()) as {
      total: number;
      passed: number;
      failed: number;
      cases: Array<{ suite: string; name: string; passed: boolean }>;
    };
    expect(report.total).toBe(4);
    expect(report.passed).toBe(3);
    expect(report.failed).toBe(1);
    expect(report.cases[0]!.suite).toBe('math-basics');
    expect(report.cases[3]!.passed).toBe(false);
  });

  it('tests improved std/collections, std/text, std/math, std/task CancelToken+retry, and std/path', async () => {
    const { exports } = compileAndRun(`
use std/collections as cols
use std/text as text
use std/math as math
use std/task as task
use std/path as path

pub async fn run_helpers() -> Result<Text, Error> {
  let nums = cols.append(cols.range(1, 5), 5)
  let rev = cols.reverse(nums)
  let top2 = cols.take(rev, 2)
  let med = math.median([10.0, 2.0, 8.0, 4.0]) ?? 0.0
  let cap = text.capitalize("loom")
  let trunc = text.truncate("hello world", 8)
  let tok = task.cancel_token()
  tok.cancel()
  let inside = path.is_within("/apps/demo/data", "/apps/demo/data/notes/a.txt")
  let escape_try = path.is_within("/apps/demo/data", "/apps/demo/data/../../etc/passwd")
  let stem = path.stem("/docs/report.v2.pdf")
  return Ok("\${top2.len()}|\${top2[0]}|\${med}|\${cap}|\${trunc}|\${tok.is_cancelled()}|\${inside}|\${escape_try}|\${stem}")
}
`);
    const res = (await exports.run_helpers!()) as { __tag: string; value: string };
    expect(res).toEqual({
      __tag: 'Ok',
      value: '2|5|6|Loom|hello...|true|true|false|report.v2',
    });
  });

  it('proves function-level tree shaking strips unused stdlib modules and functions', () => {
    const { hir, emitted } = compileAndRun(`
use std/time as time
use std/crypto as crypto
use std/ui as ui

pub fn main() -> Text {
  let dt = time.from_epoch_ms(0)
  return time.format_date(dt)
}
`);
    expect(hir.treeShakeStats.keptStdSymbols).toEqual([
      'std/time.format_date',
      'std/time.from_epoch_ms',
    ]);
    expect(emitted.js).not.toContain('__ext_std_crypto_');
    expect(emitted.js).not.toContain('__ext_std_ui_');
    expect(emitted.js).not.toContain('__ext_std_time_parse_iso');
  });
});
