import {
  T_ANY_VALUE,
  T_BOOL,
  T_FLOAT,
  T_INT,
  T_LOOM_ERROR,
  T_TEXT,
  T_VOID,
  tList,
  tMap,
  tOption,
  tResult,
  tTask,
  type ChoiceType,
  type ModuleExportEntry,
  type ModuleSignature,
  type OpaqueType,
  type RecordType,
  type Type,
} from '../lang-core/types';
import { STD_UI_SIGNATURE, T_SUBSCRIPTION } from './ui-signatures';

function pubFn(
  params: Type[],
  ret: Type,
  opts: { isAsync?: boolean; minParams?: number; typeParams?: Array<{ name: string; bound?: string }> } = {},
): ModuleExportEntry {
  return {
    kind: 'fn',
    isPublic: true,
    type: {
      kind: 'fn',
      params,
      minParams: opts.minParams,
      ret,
      isAsync: opts.isAsync ?? false,
      typeParams: opts.typeParams,
    },
  };
}

const TP_A: Type = { kind: 'typeParam', name: 'A' };
const TP_B: Type = { kind: 'typeParam', name: 'B' };
const TP_K_COMP: Type = { kind: 'typeParam', name: 'K', bound: 'Comparable' };
const TP_K: Type = { kind: 'typeParam', name: 'K' };
const TP_T: Type = { kind: 'typeParam', name: 'T' };

export const T_JSON_VALUE: ChoiceType = {
  kind: 'choice',
  moduleId: 'std/json',
  name: 'JsonValue',
  variants: {
    Null: { name: 'Null', fields: [] },
    Bool: { name: 'Bool', fields: [{ name: 'v', type: T_BOOL }] },
    Num: { name: 'Num', fields: [{ name: 'v', type: T_FLOAT }] },
    Str: { name: 'Str', fields: [{ name: 'v', type: T_TEXT }] },
    Arr: { name: 'Arr', fields: [{ name: 'items', type: tList(T_ANY_VALUE) }] },
    Obj: { name: 'Obj', fields: [{ name: 'fields', type: tMap(T_TEXT, T_ANY_VALUE) }] },
  },
};

export const T_CANCEL_TOKEN: OpaqueType = {
  kind: 'opaque',
  name: 'CancelToken',
  methods: {
    cancel: { kind: 'fn', params: [], ret: T_VOID, isAsync: false },
    is_cancelled: { kind: 'fn', params: [], ret: T_BOOL, isAsync: false },
  },
};

export const T_DATE_TIME: RecordType = {
  kind: 'record',
  moduleId: 'std/time',
  name: 'DateTime',
  fields: { epoch_ms: T_INT },
  requiredFields: ['epoch_ms'],
};

export const T_DURATION: RecordType = {
  kind: 'record',
  moduleId: 'std/time',
  name: 'Duration',
  fields: { millis: T_INT },
  requiredFields: ['millis'],
};

export const T_DATE_PARTS: RecordType = {
  kind: 'record',
  moduleId: 'std/time',
  name: 'DateParts',
  fields: {
    year: T_INT,
    month: T_INT,
    day: T_INT,
    hour: T_INT,
    minute: T_INT,
    second: T_INT,
    weekday: T_INT,
  },
  requiredFields: ['year', 'month', 'day', 'hour', 'minute', 'second', 'weekday'],
};

export const T_VALIDATION_ISSUE: RecordType = {
  kind: 'record',
  moduleId: 'std/validate',
  name: 'ValidationIssue',
  fields: {
    field: T_TEXT,
    code: T_TEXT,
    message: T_TEXT,
  },
  requiredFields: ['field', 'code', 'message'],
};

export const T_REGEX: OpaqueType = {
  kind: 'opaque',
  name: 'Regex',
};

export const T_REGEX_MATCH: RecordType = {
  kind: 'record',
  moduleId: 'std/regex',
  name: 'RegexMatch',
  fields: {
    full: T_TEXT,
    index: T_INT,
    groups: tList(T_TEXT),
  },
  requiredFields: ['full', 'index', 'groups'],
};

export const T_LOGGER: OpaqueType = {
  kind: 'opaque',
  name: 'Logger',
  methods: {
    debug: { kind: 'fn', params: [T_TEXT, T_ANY_VALUE], minParams: 1, ret: T_VOID, isAsync: false },
    info: { kind: 'fn', params: [T_TEXT, T_ANY_VALUE], minParams: 1, ret: T_VOID, isAsync: false },
    warn: { kind: 'fn', params: [T_TEXT, T_ANY_VALUE], minParams: 1, ret: T_VOID, isAsync: false },
    error: { kind: 'fn', params: [T_TEXT, T_ANY_VALUE], minParams: 1, ret: T_VOID, isAsync: false },
  },
};

export const T_TEST_CASE_RESULT: RecordType = {
  kind: 'record',
  moduleId: 'std/test',
  name: 'TestCaseResult',
  fields: {
    suite: T_TEXT,
    name: T_TEXT,
    passed: T_BOOL,
    error: tOption(T_TEXT),
    duration_ms: T_INT,
  },
  requiredFields: ['suite', 'name', 'passed', 'duration_ms'],
};

export const T_TEST_REPORT: RecordType = {
  kind: 'record',
  moduleId: 'std/test',
  name: 'TestReport',
  fields: {
    total: T_INT,
    passed: T_INT,
    failed: T_INT,
    cases: tList(T_TEST_CASE_RESULT),
  },
  requiredFields: ['total', 'passed', 'failed', 'cases'],
};

export const STD_SIGNATURES: Record<string, ModuleSignature> = {
  'std/text': {
    path: 'std/text',
    exports: {
      trim: pubFn([T_TEXT], T_TEXT),
      split: pubFn([T_TEXT, T_TEXT], tList(T_TEXT)),
      join: pubFn([tList(T_TEXT), T_TEXT], T_TEXT),
      replace: pubFn([T_TEXT, T_TEXT, T_TEXT], T_TEXT),
      replace_first: pubFn([T_TEXT, T_TEXT, T_TEXT], T_TEXT),
      starts_with: pubFn([T_TEXT, T_TEXT], T_BOOL),
      ends_with: pubFn([T_TEXT, T_TEXT], T_BOOL),
      contains: pubFn([T_TEXT, T_TEXT], T_BOOL),
      slice: pubFn([T_TEXT, T_INT, T_INT], tResult(T_TEXT, T_LOOM_ERROR)),
      to_lower: pubFn([T_TEXT], T_TEXT),
      to_upper: pubFn([T_TEXT], T_TEXT),
      index_of: pubFn([T_TEXT, T_TEXT], tOption(T_INT)),
      last_index_of: pubFn([T_TEXT, T_TEXT], tOption(T_INT)),
      len: pubFn([T_TEXT], T_INT),
      is_blank: pubFn([T_TEXT], T_BOOL),
      pad_start: pubFn([T_TEXT, T_INT, T_TEXT], T_TEXT),
      pad_end: pubFn([T_TEXT, T_INT, T_TEXT], T_TEXT),
      repeat: pubFn([T_TEXT, T_INT], T_TEXT),
      lines: pubFn([T_TEXT], tList(T_TEXT)),
      chars: pubFn([T_TEXT], tList(T_TEXT)),
      capitalize: pubFn([T_TEXT], T_TEXT),
      truncate: pubFn([T_TEXT, T_INT, T_TEXT], T_TEXT, { minParams: 2 }),
    },
  },
  'std/collections': {
    path: 'std/collections',
    exports: {
      map: pubFn(
        [tList(TP_A), { kind: 'fn', params: [TP_A], ret: TP_B, isAsync: false }],
        tList(TP_B),
        { typeParams: [{ name: 'A' }, { name: 'B' }] },
      ),
      filter: pubFn(
        [tList(TP_A), { kind: 'fn', params: [TP_A], ret: T_BOOL, isAsync: false }],
        tList(TP_A),
        { typeParams: [{ name: 'A' }] },
      ),
      fold: pubFn(
        [tList(TP_A), TP_B, { kind: 'fn', params: [TP_B, TP_A], ret: TP_B, isAsync: false }],
        TP_B,
        { typeParams: [{ name: 'A' }, { name: 'B' }] },
      ),
      find: pubFn(
        [tList(TP_A), { kind: 'fn', params: [TP_A], ret: T_BOOL, isAsync: false }],
        tOption(TP_A),
        { typeParams: [{ name: 'A' }] },
      ),
      sort_by: pubFn(
        [tList(TP_A), { kind: 'fn', params: [TP_A], ret: TP_K_COMP, isAsync: false }],
        tList(TP_A),
        { typeParams: [{ name: 'A' }, { name: 'K', bound: 'Comparable' }] },
      ),
      sort_by_desc: pubFn(
        [tList(TP_A), { kind: 'fn', params: [TP_A], ret: TP_K_COMP, isAsync: false }],
        tList(TP_A),
        { typeParams: [{ name: 'A' }, { name: 'K', bound: 'Comparable' }] },
      ),
      group_by: pubFn(
        [tList(TP_A), { kind: 'fn', params: [TP_A], ret: TP_K, isAsync: false }],
        tMap(TP_K, tList(TP_A)),
        { typeParams: [{ name: 'A' }, { name: 'K' }] },
      ),
      chunk: pubFn([tList(TP_A), T_INT], tResult(tList(tList(TP_A)), T_LOOM_ERROR), {
        typeParams: [{ name: 'A' }],
      }),
      append: pubFn([tList(TP_A), TP_A], tList(TP_A), { typeParams: [{ name: 'A' }] }),
      prepend: pubFn([tList(TP_A), TP_A], tList(TP_A), { typeParams: [{ name: 'A' }] }),
      concat: pubFn([tList(TP_A), tList(TP_A)], tList(TP_A), { typeParams: [{ name: 'A' }] }),
      remove_at: pubFn([tList(TP_A), T_INT], tList(TP_A), { typeParams: [{ name: 'A' }] }),
      update_at: pubFn([tList(TP_A), T_INT, TP_A], tList(TP_A), { typeParams: [{ name: 'A' }] }),
      reverse: pubFn([tList(TP_A)], tList(TP_A), { typeParams: [{ name: 'A' }] }),
      take: pubFn([tList(TP_A), T_INT], tList(TP_A), { typeParams: [{ name: 'A' }] }),
      drop: pubFn([tList(TP_A), T_INT], tList(TP_A), { typeParams: [{ name: 'A' }] }),
      slice: pubFn([tList(TP_A), T_INT, T_INT], tList(TP_A), { typeParams: [{ name: 'A' }] }),
      range: pubFn([T_INT, T_INT], tList(T_INT)),
      any: pubFn([tList(TP_A), { kind: 'fn', params: [TP_A], ret: T_BOOL, isAsync: false }], T_BOOL, {
        typeParams: [{ name: 'A' }],
      }),
      all: pubFn([tList(TP_A), { kind: 'fn', params: [TP_A], ret: T_BOOL, isAsync: false }], T_BOOL, {
        typeParams: [{ name: 'A' }],
      }),
      count: pubFn([tList(TP_A), { kind: 'fn', params: [TP_A], ret: T_BOOL, isAsync: false }], T_INT, {
        typeParams: [{ name: 'A' }],
      }),
      unique: pubFn([tList(TP_A)], tList(TP_A), { typeParams: [{ name: 'A' }] }),
      flat_map: pubFn(
        [tList(TP_A), { kind: 'fn', params: [TP_A], ret: tList(TP_B), isAsync: false }],
        tList(TP_B),
        { typeParams: [{ name: 'A' }, { name: 'B' }] },
      ),
      min_by: pubFn(
        [tList(TP_A), { kind: 'fn', params: [TP_A], ret: TP_K_COMP, isAsync: false }],
        tOption(TP_A),
        { typeParams: [{ name: 'A' }, { name: 'K', bound: 'Comparable' }] },
      ),
      max_by: pubFn(
        [tList(TP_A), { kind: 'fn', params: [TP_A], ret: TP_K_COMP, isAsync: false }],
        tOption(TP_A),
        { typeParams: [{ name: 'A' }, { name: 'K', bound: 'Comparable' }] },
      ),
    },
  },
  'std/math': {
    path: 'std/math',
    exports: {
      abs_int: pubFn([T_INT], T_INT),
      abs_float: pubFn([T_FLOAT], T_FLOAT),
      min_int: pubFn([T_INT, T_INT], T_INT),
      max_int: pubFn([T_INT, T_INT], T_INT),
      clamp_int: pubFn([T_INT, T_INT, T_INT], T_INT),
      min_float: pubFn([T_FLOAT, T_FLOAT], T_FLOAT),
      max_float: pubFn([T_FLOAT, T_FLOAT], T_FLOAT),
      clamp_float: pubFn([T_FLOAT, T_FLOAT, T_FLOAT], T_FLOAT),
      pow: pubFn([T_FLOAT, T_FLOAT], T_FLOAT),
      sqrt: pubFn([T_FLOAT], tResult(T_FLOAT, T_LOOM_ERROR)),
      round_to: pubFn([T_FLOAT, T_INT], T_FLOAT),
      sum_int: pubFn([tList(T_INT)], T_INT),
      sum_float: pubFn([tList(T_FLOAT)], T_FLOAT),
      mean: pubFn([tList(T_FLOAT)], tOption(T_FLOAT)),
      median: pubFn([tList(T_FLOAT)], tOption(T_FLOAT)),
      lerp: pubFn([T_FLOAT, T_FLOAT, T_FLOAT], T_FLOAT),
      is_finite: pubFn([T_FLOAT], T_BOOL),
    },
  },
  'std/json': {
    path: 'std/json',
    exports: {
      JsonValue: { kind: 'choice', isPublic: true, type: T_JSON_VALUE },
      parse: pubFn([T_TEXT], tResult(T_ANY_VALUE, T_LOOM_ERROR)),
      stringify: pubFn([T_ANY_VALUE, T_BOOL], T_TEXT, { minParams: 1 }),
      get_text: pubFn([T_ANY_VALUE, T_TEXT], tResult(T_TEXT, T_LOOM_ERROR)),
      get_int: pubFn([T_ANY_VALUE, T_TEXT], tResult(T_INT, T_LOOM_ERROR)),
      get_float: pubFn([T_ANY_VALUE, T_TEXT], tResult(T_FLOAT, T_LOOM_ERROR)),
      get_bool: pubFn([T_ANY_VALUE, T_TEXT], tResult(T_BOOL, T_LOOM_ERROR)),
      get_list: pubFn([T_ANY_VALUE, T_TEXT], tResult(tList(T_ANY_VALUE), T_LOOM_ERROR)),
      get_any: pubFn([T_ANY_VALUE, T_TEXT], tOption(T_ANY_VALUE)),
      has_path: pubFn([T_ANY_VALUE, T_TEXT], T_BOOL),
    },
  },
  'std/task': {
    path: 'std/task',
    exports: {
      CancelToken: { kind: 'record', isPublic: true, type: T_CANCEL_TOKEN },
      cancel_token: pubFn([], T_CANCEL_TOKEN),
      sleep: pubFn([T_INT], T_VOID, { isAsync: true }),
      all: pubFn([tList(tTask(TP_T))], tResult(tList(TP_T), T_LOOM_ERROR), {
        isAsync: true,
        typeParams: [{ name: 'T' }],
      }),
      race: pubFn([tList(tTask(TP_T))], tResult(TP_T, T_LOOM_ERROR), {
        isAsync: true,
        typeParams: [{ name: 'T' }],
      }),
      timeout: pubFn([T_INT, tTask(TP_T)], tResult(TP_T, T_LOOM_ERROR), {
        isAsync: true,
        typeParams: [{ name: 'T' }],
      }),
      retry: pubFn(
        [T_INT, T_INT, { kind: 'fn', params: [], ret: tResult(TP_T, T_LOOM_ERROR), isAsync: true }],
        tResult(TP_T, T_LOOM_ERROR),
        { isAsync: true, typeParams: [{ name: 'T' }] },
      ),
    },
  },
  'std/path': {
    path: 'std/path',
    exports: {
      join: pubFn([tList(T_TEXT)], T_TEXT),
      dirname: pubFn([T_TEXT], T_TEXT),
      basename: pubFn([T_TEXT], T_TEXT),
      extname: pubFn([T_TEXT], T_TEXT),
      stem: pubFn([T_TEXT], T_TEXT),
      with_ext: pubFn([T_TEXT, T_TEXT], T_TEXT),
      normalize: pubFn([T_TEXT], T_TEXT),
      is_absolute: pubFn([T_TEXT], T_BOOL),
      segments: pubFn([T_TEXT], tList(T_TEXT)),
      is_within: pubFn([T_TEXT, T_TEXT], T_BOOL),
    },
  },
  'std/time': {
    path: 'std/time',
    exports: {
      DateTime: { kind: 'record', isPublic: true, type: T_DATE_TIME },
      Duration: { kind: 'record', isPublic: true, type: T_DURATION },
      DateParts: { kind: 'record', isPublic: true, type: T_DATE_PARTS },
      now: pubFn([], T_DATE_TIME),
      from_epoch_ms: pubFn([T_INT], T_DATE_TIME),
      from_utc: pubFn([T_INT, T_INT, T_INT, T_INT, T_INT, T_INT], tResult(T_DATE_TIME, T_LOOM_ERROR), {
        minParams: 3,
      }),
      parse_iso: pubFn([T_TEXT], tResult(T_DATE_TIME, T_LOOM_ERROR)),
      format_iso: pubFn([T_DATE_TIME], T_TEXT),
      format_date: pubFn([T_DATE_TIME], T_TEXT),
      format_time: pubFn([T_DATE_TIME], T_TEXT),
      format_in_zone: pubFn([T_DATE_TIME, T_TEXT], tResult(T_TEXT, T_LOOM_ERROR)),
      to_utc_parts: pubFn([T_DATE_TIME], T_DATE_PARTS),
      add: pubFn([T_DATE_TIME, T_DURATION], T_DATE_TIME),
      sub: pubFn([T_DATE_TIME, T_DURATION], T_DATE_TIME),
      diff: pubFn([T_DATE_TIME, T_DATE_TIME], T_DURATION),
      compare: pubFn([T_DATE_TIME, T_DATE_TIME], T_INT),
      is_before: pubFn([T_DATE_TIME, T_DATE_TIME], T_BOOL),
      is_after: pubFn([T_DATE_TIME, T_DATE_TIME], T_BOOL),
      ms: pubFn([T_INT], T_DURATION),
      seconds: pubFn([T_INT], T_DURATION),
      minutes: pubFn([T_INT], T_DURATION),
      hours: pubFn([T_INT], T_DURATION),
      days: pubFn([T_INT], T_DURATION),
    },
  },
  'std/validate': {
    path: 'std/validate',
    exports: {
      ValidationIssue: { kind: 'record', isPublic: true, type: T_VALIDATION_ISSUE },
      non_empty: pubFn([T_TEXT, T_TEXT], tResult(T_TEXT, T_VALIDATION_ISSUE)),
      min_len: pubFn([T_TEXT, T_TEXT, T_INT], tResult(T_TEXT, T_VALIDATION_ISSUE)),
      max_len: pubFn([T_TEXT, T_TEXT, T_INT], tResult(T_TEXT, T_VALIDATION_ISSUE)),
      is_email: pubFn([T_TEXT, T_TEXT], tResult(T_TEXT, T_VALIDATION_ISSUE)),
      is_https_url: pubFn([T_TEXT, T_TEXT], tResult(T_TEXT, T_VALIDATION_ISSUE)),
      in_range_int: pubFn([T_TEXT, T_INT, T_INT, T_INT], tResult(T_INT, T_VALIDATION_ISSUE)),
      in_range_float: pubFn([T_TEXT, T_FLOAT, T_FLOAT, T_FLOAT], tResult(T_FLOAT, T_VALIDATION_ISSUE)),
      min_items: pubFn([T_TEXT, tList(TP_A), T_INT], tResult(tList(TP_A), T_VALIDATION_ISSUE), {
        typeParams: [{ name: 'A' }],
      }),
      max_items: pubFn([T_TEXT, tList(TP_A), T_INT], tResult(tList(TP_A), T_VALIDATION_ISSUE), {
        typeParams: [{ name: 'A' }],
      }),
      one_of: pubFn([T_TEXT, T_TEXT, tList(T_TEXT)], tResult(T_TEXT, T_VALIDATION_ISSUE)),
      collect: pubFn([tList(tResult(T_ANY_VALUE, T_VALIDATION_ISSUE))], tList(T_VALIDATION_ISSUE)),
      to_error: pubFn([tList(T_VALIDATION_ISSUE)], T_LOOM_ERROR),
    },
  },
  'std/regex': {
    path: 'std/regex',
    exports: {
      Regex: { kind: 'record', isPublic: true, type: T_REGEX },
      RegexMatch: { kind: 'record', isPublic: true, type: T_REGEX_MATCH },
      compile: pubFn([T_TEXT, T_TEXT], tResult(T_REGEX, T_LOOM_ERROR), { minParams: 1 }),
      is_match: pubFn([T_REGEX, T_TEXT], T_BOOL),
      find: pubFn([T_REGEX, T_TEXT], tOption(T_REGEX_MATCH)),
      find_all: pubFn([T_REGEX, T_TEXT], tList(T_REGEX_MATCH)),
      replace: pubFn([T_REGEX, T_TEXT, T_TEXT], T_TEXT),
      replace_all: pubFn([T_REGEX, T_TEXT, T_TEXT], T_TEXT),
      split: pubFn([T_REGEX, T_TEXT], tList(T_TEXT)),
      escape: pubFn([T_TEXT], T_TEXT),
    },
  },
  'std/crypto': {
    path: 'std/crypto',
    exports: {
      sha256_hex: pubFn([T_TEXT], tResult(T_TEXT, T_LOOM_ERROR), { isAsync: true }),
      sha512_hex: pubFn([T_TEXT], tResult(T_TEXT, T_LOOM_ERROR), { isAsync: true }),
      hmac_sha256_hex: pubFn([T_TEXT, T_TEXT], tResult(T_TEXT, T_LOOM_ERROR), { isAsync: true }),
      random_uuid: pubFn([], T_TEXT),
      random_hex: pubFn([T_INT], tResult(T_TEXT, T_LOOM_ERROR)),
      constant_time_eq: pubFn([T_TEXT, T_TEXT], T_BOOL),
    },
  },
  'std/log': {
    path: 'std/log',
    exports: {
      Logger: { kind: 'record', isPublic: true, type: T_LOGGER },
      create: pubFn([T_TEXT, T_TEXT], T_LOGGER, { minParams: 1 }),
      debug: pubFn([T_TEXT, T_ANY_VALUE], T_VOID, { minParams: 1 }),
      info: pubFn([T_TEXT, T_ANY_VALUE], T_VOID, { minParams: 1 }),
      warn: pubFn([T_TEXT, T_ANY_VALUE], T_VOID, { minParams: 1 }),
      error: pubFn([T_TEXT, T_ANY_VALUE], T_VOID, { minParams: 1 }),
    },
  },
  'std/test': {
    path: 'std/test',
    exports: {
      TestCaseResult: { kind: 'record', isPublic: true, type: T_TEST_CASE_RESULT },
      TestReport: { kind: 'record', isPublic: true, type: T_TEST_REPORT },
      reset: pubFn([], T_VOID),
      suite: pubFn([T_TEXT, { kind: 'fn', params: [], ret: T_VOID, isAsync: false }], T_VOID),
      test: pubFn([T_TEXT, { kind: 'fn', params: [], ret: T_VOID, isAsync: false }], T_VOID),
      test_async: pubFn([T_TEXT, { kind: 'fn', params: [], ret: T_VOID, isAsync: true }], T_VOID),
      assert_true: pubFn([T_BOOL, T_TEXT], T_VOID, { minParams: 1 }),
      assert_eq: pubFn([TP_A, TP_A, T_TEXT], T_VOID, { minParams: 2, typeParams: [{ name: 'A' }] }),
      assert_neq: pubFn([TP_A, TP_A, T_TEXT], T_VOID, { minParams: 2, typeParams: [{ name: 'A' }] }),
      assert_ok: pubFn([tResult(TP_A, TP_B)], TP_A, { typeParams: [{ name: 'A' }, { name: 'B' }] }),
      assert_err: pubFn([tResult(TP_A, TP_B)], TP_B, { typeParams: [{ name: 'A' }, { name: 'B' }] }),
      assert_some: pubFn([tOption(TP_A)], TP_A, { typeParams: [{ name: 'A' }] }),
      assert_none: pubFn([tOption(TP_A)], T_VOID, { typeParams: [{ name: 'A' }] }),
      expect_fail: pubFn([{ kind: 'fn', params: [], ret: T_VOID, isAsync: false }, T_TEXT], T_VOID, {
        minParams: 1,
      }),
      run_all: pubFn([], T_TEST_REPORT, { isAsync: true }),
    },
  },
  'std/ui': STD_UI_SIGNATURE,
};

export { T_SUBSCRIPTION };

export function getStdModuleSignatures(): Map<string, ModuleSignature> {
  return new Map(Object.entries(STD_SIGNATURES));
}
