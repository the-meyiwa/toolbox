/**
 * Complete SemVer 2.0.0 Parser, Comparator, and Range Evaluator for Loom Packages.
 *
 * Supported syntax:
 * - Exact: `1.5.2`, `=1.5.2`, `1.0.0-alpha.1+build.42`
 * - Caret: `^1.2.0` (>=1.2.0 <2.0.0), `^0.2.3` (>=0.2.3 <0.3.0), `^0.0.3` (>=0.0.3 <0.0.4)
 * - Tilde: `~1.4.0` (>=1.4.0 <1.5.0)
 * - Comparators: `>=2.0.0 <3.0.0`, `>1.0.0`, `<=2.5.0`
 * - Unions: `^1.0.0 || ^2.0.0`
 * - Wildcard: `*`
 */

export interface SemverVersion {
  major: number;
  minor: number;
  patch: number;
  prerelease: Array<string | number>;
  build: string[];
  raw: string;
}

const SEMVER_RE =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;

export function parseSemver(raw: string): SemverVersion | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const match = trimmed.match(SEMVER_RE);
  if (!match) return null;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  if (!Number.isSafeInteger(major) || !Number.isSafeInteger(minor) || !Number.isSafeInteger(patch)) {
    return null;
  }
  const prerelease = match[4]
    ? match[4].split('.').map((part) => (/^\d+$/.test(part) ? Number(part) : part))
    : [];
  const build = match[5] ? match[5].split('.') : [];
  return { major, minor, patch, prerelease, build, raw: trimmed };
}

export function isValidSemver(raw: string): boolean {
  return parseSemver(raw) !== null;
}

/**
 * Compares two SemVer 2.0.0 versions per spec §11 (build metadata ignored in precedence).
 * Returns -1 if a < b, 0 if equal, 1 if a > b.
 */
export function compareSemver(a: string | SemverVersion, b: string | SemverVersion): number {
  const va = typeof a === 'string' ? parseSemver(a) : a;
  const vb = typeof b === 'string' ? parseSemver(b) : b;
  if (!va || !vb) {
    throw new Error(`Invalid SemVer comparison: "${String(a)}" vs "${String(b)}"`);
  }
  if (va.major !== vb.major) return va.major < vb.major ? -1 : 1;
  if (va.minor !== vb.minor) return va.minor < vb.minor ? -1 : 1;
  if (va.patch !== vb.patch) return va.patch < vb.patch ? -1 : 1;

  // Release version > prerelease version
  const aPre = va.prerelease;
  const bPre = vb.prerelease;
  if (aPre.length === 0 && bPre.length === 0) return 0;
  if (aPre.length === 0) return 1;
  if (bPre.length === 0) return -1;

  const len = Math.max(aPre.length, bPre.length);
  for (let i = 0; i < len; i++) {
    const x = aPre[i];
    const y = bPre[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (x === y) continue;
    const xNum = typeof x === 'number';
    const yNum = typeof y === 'number';
    if (xNum && yNum) return x < y ? -1 : 1;
    if (xNum) return -1; // numeric identifiers have lower precedence than non-numeric
    if (yNum) return 1;
    return x < y ? -1 : 1;
  }
  return 0;
}

type ComparatorOp = '=' | '>' | '>=' | '<' | '<=';

interface Comparator {
  op: ComparatorOp;
  version: SemverVersion;
}

type ComparatorSet = Comparator[]; // AND-ed together
type ParsedRange = ComparatorSet[]; // OR-ed together

function expandSimpleComparator(token: string): Comparator[] | null {
  const t = token.trim();
  if (!t || t === '*') {
    return [{ op: '>=', version: parseSemver('0.0.0')! }];
  }

  // Caret range: ^1.2.3
  if (t.startsWith('^')) {
    const base = parseSemver(t.slice(1));
    if (!base) return null;
    let upperStr: string;
    if (base.major > 0) {
      upperStr = `${base.major + 1}.0.0-0`;
    } else if (base.minor > 0) {
      upperStr = `0.${base.minor + 1}.0-0`;
    } else {
      upperStr = `0.0.${base.patch + 1}-0`;
    }
    return [
      { op: '>=', version: base },
      { op: '<', version: parseSemver(upperStr)! },
    ];
  }

  // Tilde range: ~1.4.0 -> >=1.4.0 <1.5.0-0
  if (t.startsWith('~')) {
    const base = parseSemver(t.slice(1));
    if (!base) return null;
    const upper = parseSemver(`${base.major}.${base.minor + 1}.0-0`)!;
    return [
      { op: '>=', version: base },
      { op: '<', version: upper },
    ];
  }

  const opMatch = t.match(/^(>=|<=|>|<|=)(.+)$/);
  if (opMatch) {
    const op = opMatch[1] as ComparatorOp;
    const v = parseSemver(opMatch[2]!);
    if (!v) return null;
    return [{ op, version: v }];
  }

  const exact = parseSemver(t);
  if (!exact) return null;
  return [{ op: '=', version: exact }];
}

export function parseRange(rangeStr: string): ParsedRange | null {
  if (typeof rangeStr !== 'string' || !rangeStr.trim()) return null;
  const orBranches = rangeStr.split('||');
  const parsed: ParsedRange = [];

  for (const branch of orBranches) {
    const trimmed = branch.trim();
    if (!trimmed) return null;
    // Normalize space after operators like ">= 2.0.0" -> ">=2.0.0"
    const normalized = trimmed.replace(/(>=|<=|>|<|=|\^|~)\s+/g, '$1');
    const tokens = normalized.split(/\s+/).filter(Boolean);
    const set: ComparatorSet = [];
    for (const tok of tokens) {
      const expanded = expandSimpleComparator(tok);
      if (!expanded) return null;
      set.push(...expanded);
    }
    if (set.length === 0) return null;
    parsed.push(set);
  }
  return parsed;
}

export function isValidRange(rangeStr: string): boolean {
  return parseRange(rangeStr) !== null;
}

function testComparator(v: SemverVersion, comp: Comparator): boolean {
  const cmp = compareSemver(v, comp.version);
  switch (comp.op) {
    case '=':
      return cmp === 0;
    case '>':
      return cmp > 0;
    case '>=':
      return cmp >= 0;
    case '<':
      return cmp < 0;
    case '<=':
      return cmp <= 0;
  }
}

/**
 * Tests whether `version` satisfies `range`.
 * Follows npm/Cargo prerelease hygiene: a prerelease version only satisfies a comparator set
 * if at least one comparator in that set explicitly mentions a prerelease on the same [major, minor, patch] tuple.
 */
export function satisfiesSemver(version: string | SemverVersion, rangeStr: string): boolean {
  const v = typeof version === 'string' ? parseSemver(version) : version;
  if (!v) return false;
  const parsedRange = parseRange(rangeStr);
  if (!parsedRange) return false;

  return parsedRange.some((set) => {
    const allMatch = set.every((c) => testComparator(v, c));
    if (!allMatch) return false;
    if (v.prerelease.length > 0) {
      const sameTuplePre = set.some(
        (c) =>
          c.version.prerelease.length > 0 &&
          c.version.major === v.major &&
          c.version.minor === v.minor &&
          c.version.patch === v.patch,
      );
      if (!sameTuplePre) return false;
    }
    return true;
  });
}

export function sortSemverDescending(versions: string[]): string[] {
  return [...versions].sort((a, b) => compareSemver(b, a));
}

export function maxSatisfyingSemver(versions: string[], rangeStr: string): string | null {
  const valid = versions.filter((v) => satisfiesSemver(v, rangeStr));
  if (valid.length === 0) return null;
  return sortSemverDescending(valid)[0] ?? null;
}
