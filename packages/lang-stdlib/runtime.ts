import { STD_UI_RUNTIME } from './ui-runtime';

/**
 * Tree-shakeable ES2022 implementations for Tier 1 portable `std/*` functions.
 * Every symbol is emitted ONLY when reachable in the HIR call graph (`HirProgram.reachableStdSymbols`).
 * Zero Toolbox imports, zero Node built-ins, zero `eval`.
 */
export const STD_RUNTIME_IMPLEMENTATIONS: Record<string, string> = {
  // ===== std/text =====
  'std/text.trim': '(s) => String(s).trim()',
  'std/text.split': '(s, sep) => __rt_list(String(s).split(String(sep)), false)',
  'std/text.join': '(parts, sep) => Array.from(parts).join(String(sep))',
  'std/text.replace': '(s, from, to) => String(s).split(String(from)).join(String(to))',
  'std/text.replace_first': '(s, from, to) => String(s).replace(String(from), String(to))',
  'std/text.starts_with': '(s, prefix) => String(s).startsWith(String(prefix))',
  'std/text.ends_with': '(s, suffix) => String(s).endsWith(String(suffix))',
  'std/text.contains': '(s, sub) => String(s).includes(String(sub))',
  'std/text.slice': `(s, start, end) => {
    const str = String(s);
    if (start < 0 || end < start || end > str.length) {
      return __rt_err({ code: "text.out_of_bounds", message: "Slice bounds (" + start + ".." + end + ") out of range for length " + str.length, detail: __rt_none });
    }
    return __rt_ok(str.slice(start, end));
  }`,
  'std/text.to_lower': '(s) => String(s).toLowerCase()',
  'std/text.to_upper': '(s) => String(s).toUpperCase()',
  'std/text.index_of': '(s, sub) => { const idx = String(s).indexOf(String(sub)); return idx >= 0 ? __rt_some(idx) : __rt_none; }',
  'std/text.last_index_of': '(s, sub) => { const idx = String(s).lastIndexOf(String(sub)); return idx >= 0 ? __rt_some(idx) : __rt_none; }',
  'std/text.len': '(s) => String(s).length',
  'std/text.is_blank': '(s) => String(s).trim().length === 0',
  'std/text.pad_start': '(s, len, fill) => String(s).padStart(Math.max(0, len), String(fill))',
  'std/text.pad_end': '(s, len, fill) => String(s).padEnd(Math.max(0, len), String(fill))',
  'std/text.repeat': '(s, n) => String(s).repeat(Math.max(0, n))',
  'std/text.lines': '(s) => __rt_list(String(s).replace(/\\r\\n/g, "\\n").split("\\n"), false)',
  'std/text.chars': '(s) => __rt_list(Array.from(String(s)), false)',
  'std/text.capitalize': '(s) => { const t = String(s); return t.length === 0 ? "" : t[0].toUpperCase() + t.slice(1); }',
  'std/text.truncate': '(s, maxLen, suffix) => { const t = String(s); if (maxLen <= 0) return ""; const suf = suffix === undefined ? "..." : String(suffix); if (t.length <= maxLen) return t; if (maxLen <= suf.length) return suf.slice(0, maxLen); return t.slice(0, maxLen - suf.length) + suf; }',

  // ===== std/collections =====
  'std/collections.map': '(items, fn) => __rt_list(Array.from(items).map((x) => fn(x)), false)',
  'std/collections.filter': '(items, pred) => __rt_list(Array.from(items).filter((x) => Boolean(pred(x))), false)',
  'std/collections.fold': '(items, init, fn) => { let acc = init; for (const x of items) acc = fn(acc, x); return acc; }',
  'std/collections.find': '(items, pred) => { for (const x of items) { if (pred(x)) return __rt_some(x); } return __rt_none; }',
  'std/collections.sort_by': `(items, keyFn) => {
    const copy = Array.from(items);
    copy.sort((a, b) => {
      const ka = keyFn(a);
      const kb = keyFn(b);
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    });
    return __rt_list(copy, false);
  }`,
  'std/collections.sort_by_desc': `(items, keyFn) => {
    const copy = Array.from(items);
    copy.sort((a, b) => {
      const ka = keyFn(a);
      const kb = keyFn(b);
      return ka > kb ? -1 : ka < kb ? 1 : 0;
    });
    return __rt_list(copy, false);
  }`,
  'std/collections.group_by': `(items, keyFn) => {
    const out = new globalThis.Map();
    for (const item of items) {
      const k = keyFn(item);
      let bucket = out.get(k);
      if (!bucket) { bucket = []; out.set(k, bucket); }
      bucket.push(item);
    }
    const frozen = new globalThis.Map();
    for (const [k, v] of out.entries()) frozen.set(k, __rt_list(v, false));
    return __rt_map_wrap(frozen, false);
  }`,
  'std/collections.chunk': `(items, size) => {
    if (size <= 0) return __rt_err({ code: "collections.invalid_chunk", message: "Chunk size must be positive.", detail: __rt_none });
    const arr = Array.from(items);
    const out = [];
    for (let i = 0; i < arr.length; i += size) out.push(__rt_list(arr.slice(i, i + size), false));
    return __rt_ok(__rt_list(out, false));
  }`,
  'std/collections.append': '(items, val) => __rt_list([...items, val], false)',
  'std/collections.prepend': '(items, val) => __rt_list([val, ...items], false)',
  'std/collections.concat': '(a, b) => __rt_list([...a, ...b], false)',
  'std/collections.remove_at': '(items, idx) => __rt_list(Array.from(items).filter((_, i) => i !== idx), false)',
  'std/collections.update_at': '(items, idx, val) => __rt_list(Array.from(items).map((x, i) => (i === idx ? val : x)), false)',
  'std/collections.reverse': '(items) => __rt_list(Array.from(items).reverse(), false)',
  'std/collections.take': '(items, n) => __rt_list(Array.from(items).slice(0, Math.max(0, n)), false)',
  'std/collections.drop': '(items, n) => __rt_list(Array.from(items).slice(Math.max(0, n)), false)',
  'std/collections.slice': '(items, start, end) => __rt_list(Array.from(items).slice(Math.max(0, start), Math.max(0, end)), false)',
  'std/collections.range': '(start, end) => { const out = []; for (let i = start; i < end; i++) out.push(i); return __rt_list(out, false); }',
  'std/collections.any': '(items, pred) => { for (const x of items) if (pred(x)) return true; return false; }',
  'std/collections.all': '(items, pred) => { for (const x of items) if (!pred(x)) return false; return true; }',
  'std/collections.count': '(items, pred) => { let c = 0; for (const x of items) if (pred(x)) c++; return c; }',
  'std/collections.unique': '(items) => { const seen = new globalThis.Set(); const out = []; for (const x of items) { if (!seen.has(x)) { seen.add(x); out.push(x); } } return __rt_list(out, false); }',
  'std/collections.flat_map': '(items, fn) => { const out = []; for (const x of items) { for (const y of fn(x)) out.push(y); } return __rt_list(out, false); }',
  'std/collections.min_by': `(items, keyFn) => {
    if (items.length === 0) return __rt_none;
    let best = items[0];
    let bestK = keyFn(best);
    for (let i = 1; i < items.length; i++) {
      const k = keyFn(items[i]);
      if (k < bestK) { best = items[i]; bestK = k; }
    }
    return __rt_some(best);
  }`,
  'std/collections.max_by': `(items, keyFn) => {
    if (items.length === 0) return __rt_none;
    let best = items[0];
    let bestK = keyFn(best);
    for (let i = 1; i < items.length; i++) {
      const k = keyFn(items[i]);
      if (k > bestK) { best = items[i]; bestK = k; }
    }
    return __rt_some(best);
  }`,

  // ===== std/math =====
  'std/math.abs_int': '(n) => __rt_isafe(Math.abs(n))',
  'std/math.abs_float': '(x) => Math.abs(x)',
  'std/math.min_int': '(a, b) => (a < b ? a : b)',
  'std/math.max_int': '(a, b) => (a > b ? a : b)',
  'std/math.clamp_int': '(v, lo, hi) => (v < lo ? lo : v > hi ? hi : v)',
  'std/math.min_float': '(a, b) => (a < b ? a : b)',
  'std/math.max_float': '(a, b) => (a > b ? a : b)',
  'std/math.clamp_float': '(v, lo, hi) => (v < lo ? lo : v > hi ? hi : v)',
  'std/math.pow': '(base, exp) => Math.pow(base, exp)',
  'std/math.sqrt': `(x) => {
    if (x < 0) return __rt_err({ code: "math.domain", message: "Cannot take square root of negative number.", detail: __rt_none });
    return __rt_ok(Math.sqrt(x));
  }`,
  'std/math.round_to': '(x, decimals) => { const f = Math.pow(10, decimals); return Math.round(x * f) / f; }',
  'std/math.sum_int': '(xs) => { let s = 0; for (const x of xs) s = __rt_isafe(s + x); return s; }',
  'std/math.sum_float': '(xs) => { let s = 0; for (const x of xs) s += x; return s; }',
  'std/math.mean': '(xs) => { if (xs.length === 0) return __rt_none; let s = 0; for (const x of xs) s += x; return __rt_some(s / xs.length); }',
  'std/math.median': `(xs) => {
    if (xs.length === 0) return __rt_none;
    const sorted = Array.from(xs).sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return __rt_some(sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2);
  }`,
  'std/math.lerp': '(a, b, t) => a + (b - a) * t',
  'std/math.is_finite': '(x) => Number.isFinite(x)',

  // ===== std/json =====
  'std/json.parse': `(raw) => {
    try {
      return __rt_ok(JSON.parse(String(raw)));
    } catch (e) {
      return __rt_err({ code: "json.syntax", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,
  'std/json.stringify': '(val, pretty) => JSON.stringify(__rt_to_json(val), null, pretty ? 2 : undefined)',
  'std/json.get_text': `(val, path) => {
    const cur = __rt_json_path(val, path);
    if (typeof cur !== "string") return __rt_err({ code: "json.type", message: "Expected string at path '" + path + "'.", detail: __rt_none });
    return __rt_ok(cur);
  }`,
  'std/json.get_int': `(val, path) => {
    const cur = __rt_json_path(val, path);
    if (typeof cur !== "number" || !Number.isSafeInteger(cur)) return __rt_err({ code: "json.type", message: "Expected safe integer at path '" + path + "'.", detail: __rt_none });
    return __rt_ok(cur);
  }`,
  'std/json.get_float': `(val, path) => {
    const cur = __rt_json_path(val, path);
    if (typeof cur !== "number" || !Number.isFinite(cur)) return __rt_err({ code: "json.type", message: "Expected finite number at path '" + path + "'.", detail: __rt_none });
    return __rt_ok(cur);
  }`,
  'std/json.get_bool': `(val, path) => {
    const cur = __rt_json_path(val, path);
    if (typeof cur !== "boolean") return __rt_err({ code: "json.type", message: "Expected boolean at path '" + path + "'.", detail: __rt_none });
    return __rt_ok(cur);
  }`,
  'std/json.get_list': `(val, path) => {
    const cur = __rt_json_path(val, path);
    if (!Array.isArray(cur)) return __rt_err({ code: "json.type", message: "Expected array at path '" + path + "'.", detail: __rt_none });
    return __rt_ok(__rt_list(cur, false));
  }`,
  'std/json.get_any': '(val, path) => { const cur = __rt_json_path(val, path); return cur === undefined ? __rt_none : __rt_some(cur); }',
  'std/json.has_path': '(val, path) => __rt_json_path(val, path) !== undefined',

  // ===== std/task =====
  'std/task.cancel_token': `() => {
    let cancelled = false;
    return Object.freeze({
      cancel() { cancelled = true; },
      is_cancelled() { return cancelled; },
    });
  }`,
  'std/task.sleep': '(ms) => new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)))',
  'std/task.all': `async (tasks) => {
    try {
      const vals = await Promise.all(Array.from(tasks));
      return __rt_ok(__rt_list(vals, false));
    } catch (e) {
      return __rt_err({ code: "task.failed", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,
  'std/task.race': `async (tasks) => {
    try {
      const val = await Promise.race(Array.from(tasks));
      return __rt_ok(val);
    } catch (e) {
      return __rt_err({ code: "task.failed", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,
  'std/task.timeout': `async (ms, work) => {
    let timer;
    try {
      const val = await Promise.race([
        Promise.resolve(work),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("Task timed out after " + ms + "ms")), Math.max(0, ms)); }),
      ]);
      return __rt_ok(val);
    } catch (e) {
      return __rt_err({ code: "task.timeout", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }`,
  'std/task.retry': `async (attempts, delayMs, work) => {
    const maxAttempts = Math.max(1, attempts);
    let lastRes = __rt_err({ code: "task.retry_failed", message: "No attempts executed.", detail: __rt_none });
    for (let i = 0; i < maxAttempts; i++) {
      lastRes = await work();
      if (lastRes && lastRes.__tag === "Ok") return lastRes;
      if (i + 1 < maxAttempts && delayMs > 0) {
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }
    return lastRes;
  }`,

  // ===== std/path =====
  'std/path.join': '(parts) => __rt_path_norm(Array.from(parts).filter((p) => String(p).length > 0).join("/"))',
  'std/path.dirname': `(p) => {
    const norm = __rt_path_norm(String(p));
    const idx = norm.lastIndexOf("/");
    if (idx < 0) return ".";
    return idx === 0 ? "/" : norm.slice(0, idx);
  }`,
  'std/path.basename': `(p) => {
    const norm = __rt_path_norm(String(p));
    const idx = norm.lastIndexOf("/");
    return idx >= 0 ? norm.slice(idx + 1) : norm;
  }`,
  'std/path.extname': `(p) => {
    const norm = __rt_path_norm(String(p));
    const idx = norm.lastIndexOf("/");
    const base = idx >= 0 ? norm.slice(idx + 1) : norm;
    const dot = base.lastIndexOf(".");
    return dot > 0 ? base.slice(dot) : "";
  }`,
  'std/path.stem': `(p) => {
    const norm = __rt_path_norm(String(p));
    const idx = norm.lastIndexOf("/");
    const base = idx >= 0 ? norm.slice(idx + 1) : norm;
    const dot = base.lastIndexOf(".");
    return dot > 0 ? base.slice(0, dot) : base;
  }`,
  'std/path.with_ext': `(p, newExt) => {
    const norm = __rt_path_norm(String(p));
    const slash = norm.lastIndexOf("/");
    const dir = slash >= 0 ? norm.slice(0, slash + 1) : "";
    const base = slash >= 0 ? norm.slice(slash + 1) : norm;
    const dot = base.lastIndexOf(".");
    const stem = dot > 0 ? base.slice(0, dot) : base;
    const ext = String(newExt);
    return dir + stem + (ext && !ext.startsWith(".") ? "." + ext : ext);
  }`,
  'std/path.normalize': '(p) => __rt_path_norm(String(p))',
  'std/path.is_absolute': '(p) => String(p).startsWith("/")',
  'std/path.segments': '(p) => __rt_list(__rt_path_norm(String(p)).split("/").filter((s) => s.length > 0 && s !== "."), false)',
  'std/path.is_within': `(base, target) => {
    const b = __rt_path_norm(String(base)).replace(/\\/+$/, "");
    const t = __rt_path_norm(String(target)).replace(/\\/+$/, "");
    return t === b || t.startsWith((b === "/" ? "" : b) + "/");
  }`,

  // ===== std/time =====
  'std/time.now': '() => Object.freeze({ epoch_ms: Date.now() })',
  'std/time.from_epoch_ms': '(ms) => Object.freeze({ epoch_ms: __rt_isafe(Math.trunc(ms)) })',
  'std/time.from_utc': `(y, m, d, h, min, s) => {
    const hh = h === undefined ? 0 : h;
    const mm = min === undefined ? 0 : min;
    const ss = s === undefined ? 0 : s;
    const ms = Date.UTC(y, m - 1, d, hh, mm, ss);
    const dt = new Date(ms);
    if (!Number.isFinite(ms) || dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
      return __rt_err({ code: "time.invalid_date", message: "Invalid UTC date components.", detail: __rt_none });
    }
    return __rt_ok(Object.freeze({ epoch_ms: ms }));
  }`,
  'std/time.parse_iso': `(raw) => {
    const str = String(raw).trim();
    const isoRe = /^\\d{4}-\\d{2}-\\d{2}(?:T\\d{2}:\\d{2}(?::\\d{2}(?:\\.\\d{1,3})?)?(?:Z|[+-]\\d{2}:\\d{2}))?$/;
    if (!isoRe.test(str)) {
      return __rt_err({ code: "time.invalid_iso", message: "Expected strict ISO-8601 date/time (YYYY-MM-DD or YYYY-MM-DDTHH:mm:ssZ), got: " + str, detail: __rt_none });
    }
    const normalized = str.length === 10 ? str + "T00:00:00.000Z" : str;
    const ms = Date.parse(normalized);
    if (!Number.isFinite(ms)) {
      return __rt_err({ code: "time.invalid_iso", message: "Calendar date out of range: " + str, detail: __rt_none });
    }
    const parts = str.slice(0, 10).split("-").map(Number);
    const check = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
    if (check.getUTCFullYear() !== parts[0] || check.getUTCMonth() !== parts[1] - 1 || check.getUTCDate() !== parts[2]) {
      return __rt_err({ code: "time.invalid_iso", message: "Invalid calendar date: " + str, detail: __rt_none });
    }
    return __rt_ok(Object.freeze({ epoch_ms: ms }));
  }`,
  'std/time.format_iso': '(dt) => new Date(dt.epoch_ms).toISOString()',
  'std/time.format_date': '(dt) => new Date(dt.epoch_ms).toISOString().slice(0, 10)',
  'std/time.format_time': '(dt) => new Date(dt.epoch_ms).toISOString().slice(11, 19)',
  'std/time.format_in_zone': `(dt, tz) => {
    try {
      const fmt = new Intl.DateTimeFormat("en-CA", {
        timeZone: String(tz),
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      });
      return __rt_ok(fmt.format(new Date(dt.epoch_ms)));
    } catch (e) {
      return __rt_err({ code: "time.invalid_timezone", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,
  'std/time.to_utc_parts': `(dt) => {
    const d = new Date(dt.epoch_ms);
    return Object.freeze({
      year: d.getUTCFullYear(),
      month: d.getUTCMonth() + 1,
      day: d.getUTCDate(),
      hour: d.getUTCHours(),
      minute: d.getUTCMinutes(),
      second: d.getUTCSeconds(),
      weekday: d.getUTCDay(),
    });
  }`,
  'std/time.add': '(dt, dur) => Object.freeze({ epoch_ms: __rt_isafe(dt.epoch_ms + dur.millis) })',
  'std/time.sub': '(dt, dur) => Object.freeze({ epoch_ms: __rt_isafe(dt.epoch_ms - dur.millis) })',
  'std/time.diff': '(a, b) => Object.freeze({ millis: __rt_isafe(a.epoch_ms - b.epoch_ms) })',
  'std/time.compare': '(a, b) => (a.epoch_ms < b.epoch_ms ? -1 : a.epoch_ms > b.epoch_ms ? 1 : 0)',
  'std/time.is_before': '(a, b) => a.epoch_ms < b.epoch_ms',
  'std/time.is_after': '(a, b) => a.epoch_ms > b.epoch_ms',
  'std/time.ms': '(n) => Object.freeze({ millis: __rt_isafe(n) })',
  'std/time.seconds': '(n) => Object.freeze({ millis: __rt_isafe(n * 1000) })',
  'std/time.minutes': '(n) => Object.freeze({ millis: __rt_isafe(n * 60000) })',
  'std/time.hours': '(n) => Object.freeze({ millis: __rt_isafe(n * 3600000) })',
  'std/time.days': '(n) => Object.freeze({ millis: __rt_isafe(n * 86400000) })',

  // ===== std/validate =====
  'std/validate.non_empty': `(field, value) => {
    const t = String(value).trim();
    if (t.length === 0) return __rt_err(Object.freeze({ field: String(field), code: "required", message: String(field) + " cannot be empty." }));
    return __rt_ok(t);
  }`,
  'std/validate.min_len': `(field, value, min) => {
    const s = String(value);
    if (s.length < min) return __rt_err(Object.freeze({ field: String(field), code: "min_len", message: String(field) + " must be at least " + min + " characters." }));
    return __rt_ok(s);
  }`,
  'std/validate.max_len': `(field, value, max) => {
    const s = String(value);
    if (s.length > max) return __rt_err(Object.freeze({ field: String(field), code: "max_len", message: String(field) + " must be at most " + max + " characters." }));
    return __rt_ok(s);
  }`,
  'std/validate.is_email': `(field, value) => {
    const s = String(value).trim();
    if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$/.test(s)) return __rt_err(Object.freeze({ field: String(field), code: "email", message: String(field) + " must be a valid email address." }));
    return __rt_ok(s);
  }`,
  'std/validate.is_https_url': `(field, value) => {
    const s = String(value).trim();
    try {
      const u = new URL(s);
      if (u.protocol !== "https:") throw new Error("https required");
      return __rt_ok(u.href);
    } catch {
      return __rt_err(Object.freeze({ field: String(field), code: "https_url", message: String(field) + " must be a valid HTTPS URL." }));
    }
  }`,
  'std/validate.in_range_int': `(field, value, min, max) => {
    if (value < min || value > max) return __rt_err(Object.freeze({ field: String(field), code: "range", message: String(field) + " must be between " + min + " and " + max + "." }));
    return __rt_ok(value);
  }`,
  'std/validate.in_range_float': `(field, value, min, max) => {
    if (!Number.isFinite(value) || value < min || value > max) return __rt_err(Object.freeze({ field: String(field), code: "range", message: String(field) + " must be between " + min + " and " + max + "." }));
    return __rt_ok(value);
  }`,
  'std/validate.min_items': `(field, items, min) => {
    if (items.length < min) return __rt_err(Object.freeze({ field: String(field), code: "min_items", message: String(field) + " requires at least " + min + " item(s)." }));
    return __rt_ok(items);
  }`,
  'std/validate.max_items': `(field, items, max) => {
    if (items.length > max) return __rt_err(Object.freeze({ field: String(field), code: "max_items", message: String(field) + " allows at most " + max + " item(s)." }));
    return __rt_ok(items);
  }`,
  'std/validate.one_of': `(field, value, allowed) => {
    const s = String(value);
    if (!Array.from(allowed).includes(s)) return __rt_err(Object.freeze({ field: String(field), code: "one_of", message: String(field) + " must be one of: " + Array.from(allowed).join(", ") + "." }));
    return __rt_ok(s);
  }`,
  'std/validate.collect': `(results) => {
    const issues = [];
    for (const r of results) {
      if (r && r.__tag === "Err") issues.push(r.value);
    }
    return __rt_list(issues, false);
  }`,
  'std/validate.to_error': `(issues) => {
    const msg = Array.from(issues).map((i) => i.field + ": " + i.message).join("; ");
    return Object.freeze({ code: "validation.failed", message: msg || "Validation failed.", detail: __rt_none });
  }`,

  // ===== std/regex =====
  'std/regex.compile': `(pattern, flags) => {
    try {
      const f = flags === undefined ? "" : String(flags);
      if (!/^[imsud]*$/.test(f)) {
        return __rt_err({ code: "regex.flags", message: "Unsupported regex flags (allowed: i, m, s, u, d): " + f, detail: __rt_none });
      }
      const re = new RegExp(String(pattern), f);
      return __rt_ok(Object.freeze({ __loom_regex: true, pattern: re.source, flags: re.flags, re }));
    } catch (e) {
      return __rt_err({ code: "regex.syntax", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,
  'std/regex.is_match': '(reg, text) => new RegExp(reg.pattern, reg.flags).test(String(text))',
  'std/regex.find': `(reg, text) => {
    const m = new RegExp(reg.pattern, reg.flags).exec(String(text));
    if (!m) return __rt_none;
    return __rt_some(Object.freeze({ full: m[0], index: m.index, groups: __rt_list(m.slice(1).map((g) => (g === undefined ? "" : String(g))), false) }));
  }`,
  'std/regex.find_all': `(reg, text) => {
    const flags = reg.flags.includes("g") ? reg.flags : reg.flags + "g";
    const re = new RegExp(reg.pattern, flags);
    const out = [];
    const str = String(text);
    let m;
    while ((m = re.exec(str)) !== null) {
      out.push(Object.freeze({ full: m[0], index: m.index, groups: __rt_list(m.slice(1).map((g) => (g === undefined ? "" : String(g))), false) }));
      if (m[0].length === 0) re.lastIndex++;
    }
    return __rt_list(out, false);
  }`,
  'std/regex.replace': '(reg, text, replacement) => String(text).replace(new RegExp(reg.pattern, reg.flags), String(replacement))',
  'std/regex.replace_all': '(reg, text, replacement) => String(text).replace(new RegExp(reg.pattern, reg.flags.includes("g") ? reg.flags : reg.flags + "g"), String(replacement))',
  'std/regex.split': '(reg, text) => __rt_list(String(text).split(new RegExp(reg.pattern, reg.flags)), false)',
  'std/regex.escape': '(literal) => String(literal).replace(/[.*+?^${}()|[\\]\\\\]/g, "\\\\$&")',

  // ===== std/crypto (Web Crypto API — zero custom cryptography) =====
  'std/crypto.sha256_hex': `async (text) => {
    try {
      if (!globalThis.crypto || !globalThis.crypto.subtle) throw new Error("Web Crypto API unavailable.");
      const buf = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(text)));
      return __rt_ok(Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join(""));
    } catch (e) {
      return __rt_err({ code: "crypto.digest_failed", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,
  'std/crypto.sha512_hex': `async (text) => {
    try {
      if (!globalThis.crypto || !globalThis.crypto.subtle) throw new Error("Web Crypto API unavailable.");
      const buf = await globalThis.crypto.subtle.digest("SHA-512", new TextEncoder().encode(String(text)));
      return __rt_ok(Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join(""));
    } catch (e) {
      return __rt_err({ code: "crypto.digest_failed", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,
  'std/crypto.hmac_sha256_hex': `async (secret, message) => {
    try {
      if (!globalThis.crypto || !globalThis.crypto.subtle) throw new Error("Web Crypto API unavailable.");
      const enc = new TextEncoder();
      const key = await globalThis.crypto.subtle.importKey("raw", enc.encode(String(secret)), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
      const sig = await globalThis.crypto.subtle.sign("HMAC", key, enc.encode(String(message)));
      return __rt_ok(Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join(""));
    } catch (e) {
      return __rt_err({ code: "crypto.hmac_failed", message: e instanceof Error ? e.message : String(e), detail: __rt_none });
    }
  }`,
  'std/crypto.random_uuid': `() => {
    if (globalThis.crypto && typeof globalThis.crypto.randomUUID === "function") return globalThis.crypto.randomUUID();
    const bytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const h = Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
    return h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" + h.slice(16, 20) + "-" + h.slice(20);
  }`,
  'std/crypto.random_hex': `(byteLen) => {
    if (byteLen <= 0 || byteLen > 4096) return __rt_err({ code: "crypto.invalid_length", message: "byte_len must be between 1 and 4096.", detail: __rt_none });
    if (!globalThis.crypto || typeof globalThis.crypto.getRandomValues !== "function") return __rt_err({ code: "crypto.unavailable", message: "Secure randomness unavailable.", detail: __rt_none });
    const bytes = new Uint8Array(byteLen);
    globalThis.crypto.getRandomValues(bytes);
    return __rt_ok(Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join(""));
  }`,
  'std/crypto.constant_time_eq': `(a, b) => {
    const ba = new TextEncoder().encode(String(a));
    const bb = new TextEncoder().encode(String(b));
    let diff = ba.length ^ bb.length;
    const maxLen = Math.max(ba.length, bb.length);
    for (let i = 0; i < maxLen; i++) {
      diff |= (ba[i] || 0) ^ (bb[i] || 0);
    }
    return diff === 0;
  }`,

  // ===== std/log =====
  'std/log.create': `(scope, minLevel) => {
    const order = { debug: 0, info: 1, warn: 2, error: 3 };
    const threshold = order[String(minLevel || "info")] ?? 1;
    const emit = (level, msg, ctx) => {
      if ((order[level] ?? 1) < threshold) return;
      const entry = { scope: String(scope), level, message: String(msg), detail: ctx === undefined ? undefined : __rt_to_json(ctx), at: Date.now() };
      if (typeof __loom_host !== "undefined" && __loom_host && typeof __loom_host.log === "function") {
        __loom_host.log(entry);
      } else if (typeof window !== "undefined" && window.Toolbox && window.Toolbox.log) {
        const fn = window.Toolbox.log[level === "debug" ? "info" : level];
        if (typeof fn === "function") fn("[" + entry.scope + "] " + entry.message, entry.detail);
      } else {
        const fn = console[level === "debug" ? "log" : level] || console.log;
        fn("[" + entry.scope + "][" + level + "] " + entry.message, entry.detail ?? "");
      }
    };
    return Object.freeze({
      debug(m, c) { emit("debug", m, c); },
      info(m, c) { emit("info", m, c); },
      warn(m, c) { emit("warn", m, c); },
      error(m, c) { emit("error", m, c); },
    });
  }`,
  'std/log.debug': `(m, c) => {
    const d = c === undefined ? undefined : __rt_to_json(c);
    if (typeof __loom_host !== "undefined" && __loom_host && typeof __loom_host.log === "function") __loom_host.log({ scope: "app", level: "debug", message: String(m), detail: d, at: Date.now() });
    else if (typeof window !== "undefined" && window.Toolbox && window.Toolbox.log) window.Toolbox.log.info(String(m), d);
    else console.log("[debug]", String(m), d ?? "");
  }`,
  'std/log.info': `(m, c) => {
    const d = c === undefined ? undefined : __rt_to_json(c);
    if (typeof __loom_host !== "undefined" && __loom_host && typeof __loom_host.log === "function") __loom_host.log({ scope: "app", level: "info", message: String(m), detail: d, at: Date.now() });
    else if (typeof window !== "undefined" && window.Toolbox && window.Toolbox.log) window.Toolbox.log.info(String(m), d);
    else console.log("[info]", String(m), d ?? "");
  }`,
  'std/log.warn': `(m, c) => {
    const d = c === undefined ? undefined : __rt_to_json(c);
    if (typeof __loom_host !== "undefined" && __loom_host && typeof __loom_host.log === "function") __loom_host.log({ scope: "app", level: "warn", message: String(m), detail: d, at: Date.now() });
    else if (typeof window !== "undefined" && window.Toolbox && window.Toolbox.log) window.Toolbox.log.warn(String(m), d);
    else console.warn("[warn]", String(m), d ?? "");
  }`,
  'std/log.error': `(m, c) => {
    const d = c === undefined ? undefined : __rt_to_json(c);
    if (typeof __loom_host !== "undefined" && __loom_host && typeof __loom_host.log === "function") __loom_host.log({ scope: "app", level: "error", message: String(m), detail: d, at: Date.now() });
    else if (typeof window !== "undefined" && window.Toolbox && window.Toolbox.log) window.Toolbox.log.error(String(m), d);
    else console.error("[error]", String(m), d ?? "");
  }`,

  // ===== std/test =====
  'std/test.reset': '() => { globalThis.__loom_test_registry = { suite: "default", cases: [] }; }',
  'std/test.suite': `(name, fn) => {
    if (!globalThis.__loom_test_registry) globalThis.__loom_test_registry = { suite: "default", cases: [] };
    const prev = globalThis.__loom_test_registry.suite;
    globalThis.__loom_test_registry.suite = String(name);
    try { fn(); } finally { globalThis.__loom_test_registry.suite = prev; }
  }`,
  'std/test.test': `(name, fn) => {
    if (!globalThis.__loom_test_registry) globalThis.__loom_test_registry = { suite: "default", cases: [] };
    globalThis.__loom_test_registry.cases.push({ suite: globalThis.__loom_test_registry.suite, name: String(name), fn });
  }`,
  'std/test.test_async': `(name, fn) => {
    if (!globalThis.__loom_test_registry) globalThis.__loom_test_registry = { suite: "default", cases: [] };
    globalThis.__loom_test_registry.cases.push({ suite: globalThis.__loom_test_registry.suite, name: String(name), fn });
  }`,
  'std/test.assert_true': '(cond, msg) => { if (!cond) throw new Error(msg ? String(msg) : "Expected condition to be true."); }',
  'std/test.assert_eq': `(actual, expected, msg) => {
    const ja = JSON.stringify(__rt_to_json(actual));
    const je = JSON.stringify(__rt_to_json(expected));
    if (ja !== je) throw new Error((msg ? String(msg) + ": " : "") + "Expected " + je + ", got " + ja);
  }`,
  'std/test.assert_neq': `(actual, expected, msg) => {
    const ja = JSON.stringify(__rt_to_json(actual));
    const je = JSON.stringify(__rt_to_json(expected));
    if (ja === je) throw new Error((msg ? String(msg) + ": " : "") + "Expected values to differ, both were " + ja);
  }`,
  'std/test.assert_ok': '(res) => { if (!res || res.__tag !== "Ok") throw new Error("Expected Ok, got " + __rt_fmt(res)); return res.value; }',
  'std/test.assert_err': '(res) => { if (!res || res.__tag !== "Err") throw new Error("Expected Err, got " + __rt_fmt(res)); return res.value; }',
  'std/test.assert_some': '(opt) => { if (!opt || opt.__tag !== "Some") throw new Error("Expected Some, got None"); return opt.value; }',
  'std/test.assert_none': '(opt) => { if (!opt || opt.__tag !== "None") throw new Error("Expected None, got " + __rt_fmt(opt)); }',
  'std/test.expect_fail': `(fn, msg) => {
    let failed = false;
    try { fn(); } catch { failed = true; }
    if (!failed) throw new Error(msg ? String(msg) : "Expected function to fail, but it succeeded.");
  }`,
  'std/test.run_all': `async () => {
    const reg = globalThis.__loom_test_registry || { suite: "default", cases: [] };
    const results = [];
    let passed = 0;
    let failed = 0;
    for (const c of reg.cases) {
      const start = Date.now();
      try {
        await c.fn();
        passed++;
        results.push(Object.freeze({ suite: c.suite, name: c.name, passed: true, error: __rt_none, duration_ms: Date.now() - start }));
      } catch (e) {
        failed++;
        results.push(Object.freeze({ suite: c.suite, name: c.name, passed: false, error: __rt_some(e instanceof Error ? e.message : String(e)), duration_ms: Date.now() - start }));
      }
    }
    globalThis.__loom_test_registry = { suite: "default", cases: [] };
    return Object.freeze({ total: passed + failed, passed, failed, cases: __rt_list(results, false) });
  }`,

  // ===== std/ui (Portable Reactive Typed UI Library) =====
  ...STD_UI_RUNTIME,
};
