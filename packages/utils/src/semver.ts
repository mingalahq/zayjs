export interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

type ComparatorOperator = ">=" | "<=" | ">" | "<" | "=";

interface Comparator {
  operator: ComparatorOperator;
  target: ParsedSemver;
}

/** A version whose trailing parts may be missing or wildcards (`1`, `1.2`, `1.x`, `*`). */
interface PartialVersion {
  major?: number;
  minor?: number;
  patch?: number;
  prerelease: string[];
}

const NUMERIC = "0|[1-9]\\d*";
const PRERELEASE_IDENTIFIER = `(?:${NUMERIC}|\\d*[A-Za-z-][0-9A-Za-z-]*)`;
const PRERELEASE = `(?:-(${PRERELEASE_IDENTIFIER}(?:\\.${PRERELEASE_IDENTIFIER})*))?`;
const BUILD = "(?:\\+[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*)?";
const PARTIAL_NUMERIC = `${NUMERIC}|[xX*]`;

const SEMVER_RE = new RegExp(`^v?(${NUMERIC})\\.(${NUMERIC})\\.(${NUMERIC})${PRERELEASE}${BUILD}$`);
const PARTIAL_RE = new RegExp(
  `^v?(${PARTIAL_NUMERIC})(?:\\.(${PARTIAL_NUMERIC})(?:\\.(${PARTIAL_NUMERIC})${PRERELEASE}${BUILD})?)?$`,
);
const HYPHEN_RANGE_RE = /^(\S+)\s+-\s+(\S+)$/;
const OPERATOR_SPACING_RE = /(>=|<=|>|<|=|\^|~)\s+/g;
const RANGE_TOKEN_RE = /^(>=|<=|>|<|=|\^|~)?(.+)$/;

/** The lowest possible prerelease, so an exclusive upper bound also excludes its prereleases. */
const LOWEST_PRERELEASE = ["0"];

/**
 * Parses a full SemVer version. Returns `null` for invalid input, and for major, minor, or
 * patch numbers above `Number.MAX_SAFE_INTEGER`, which cannot be compared reliably.
 */
export function parseSemver(version: string): ParsedSemver | null {
  const match = SEMVER_RE.exec(version.trim());

  if (!match) {
    return null;
  }

  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);

  if (![major, minor, patch].every(Number.isSafeInteger)) {
    return null;
  }

  return { major, minor, patch, prerelease: match[4]?.split(".") ?? [] };
}

/** Compares digit strings without converting them, so identifiers of any length stay exact. */
function compareNumericIdentifiers(a: string, b: string): number {
  if (a.length !== b.length) {
    return a.length - b.length;
  }

  if (a === b) {
    return 0;
  }

  return a < b ? -1 : 1;
}

function comparePrereleaseIdentifiers(a: string, b: string): number {
  const isANumeric = /^\d+$/.test(a);
  const isBNumeric = /^\d+$/.test(b);

  if (isANumeric && isBNumeric) {
    return compareNumericIdentifiers(a, b);
  }

  if (isANumeric !== isBNumeric) {
    return isANumeric ? -1 : 1;
  }

  if (a === b) {
    return 0;
  }

  return a < b ? -1 : 1;
}

function formatSemverInput(version: string | ParsedSemver): string {
  if (typeof version === "string") {
    return version;
  }

  return `${version.major}.${version.minor}.${version.patch}`;
}

/**
 * Orders two versions by SemVer precedence, ignoring build metadata.
 * Throws when either version is invalid.
 */
export function compareSemver(a: string | ParsedSemver, b: string | ParsedSemver): number {
  const parsedA = typeof a === "string" ? parseSemver(a) : a;
  const parsedB = typeof b === "string" ? parseSemver(b) : b;

  if (!parsedA || !parsedB) {
    throw new Error(
      `Invalid SemVer comparison: "${formatSemverInput(a)}" vs "${formatSemverInput(b)}"`,
    );
  }

  if (parsedA.major !== parsedB.major) {
    return parsedA.major - parsedB.major;
  }

  if (parsedA.minor !== parsedB.minor) {
    return parsedA.minor - parsedB.minor;
  }

  if (parsedA.patch !== parsedB.patch) {
    return parsedA.patch - parsedB.patch;
  }

  if (parsedA.prerelease.length === 0 || parsedB.prerelease.length === 0) {
    // A release outranks its own prereleases.
    return Math.sign(parsedB.prerelease.length - parsedA.prerelease.length);
  }

  const sharedLength = Math.min(parsedA.prerelease.length, parsedB.prerelease.length);

  for (let i = 0; i < sharedLength; i++) {
    const idA = parsedA.prerelease[i];
    const idB = parsedB.prerelease[i];

    if (idA === undefined || idB === undefined) {
      break;
    }

    const difference = comparePrereleaseIdentifiers(idA, idB);

    if (difference !== 0) {
      return difference;
    }
  }

  return parsedA.prerelease.length - parsedB.prerelease.length;
}

function parsePartialNumber(raw: string | undefined): number | undefined {
  return raw === undefined || /^[xX*]$/.test(raw) ? undefined : Number(raw);
}

function parsePartialVersion(raw: string): PartialVersion | null {
  const match = PARTIAL_RE.exec(raw);

  if (!match) {
    return null;
  }

  const major = parsePartialNumber(match[1]);

  if (major === undefined && /\d/.test(raw)) {
    // `x.1` has no sensible meaning, so it must not silently match every version.
    return null;
  }

  // Everything after a wildcard is a wildcard too: `1.x.3` means `1.x`.
  const minor = major === undefined ? undefined : parsePartialNumber(match[2]);
  const patch = minor === undefined ? undefined : parsePartialNumber(match[3]);

  if ([major, minor, patch].some((part) => part !== undefined && !Number.isSafeInteger(part))) {
    return null;
  }

  return {
    major,
    minor,
    patch,
    prerelease: patch === undefined ? [] : (match[4]?.split(".") ?? []),
  };
}

function getLowerBound(partial: PartialVersion): ParsedSemver {
  return {
    major: partial.major ?? 0,
    minor: partial.minor ?? 0,
    patch: partial.patch ?? 0,
    prerelease: partial.prerelease,
  };
}

/** First version after everything a partial version covers: `1` -> `2.0.0`, `1.2` -> `1.3.0`. */
function getNextRelease(major: number, minor: number | undefined): ParsedSemver {
  return minor === undefined
    ? { major: major + 1, minor: 0, patch: 0, prerelease: [] }
    : { major, minor: minor + 1, patch: 0, prerelease: [] };
}

function below(release: ParsedSemver): Comparator {
  return { operator: "<", target: { ...release, prerelease: LOWEST_PRERELEASE } };
}

function getCaretUpperBound(major: number, partial: PartialVersion): ParsedSemver {
  const { minor, patch } = partial;

  if (major > 0 || minor === undefined) {
    return getNextRelease(major, undefined);
  }

  if (minor > 0 || patch === undefined) {
    return getNextRelease(major, minor);
  }

  return { major, minor, patch: patch + 1, prerelease: [] };
}

/** Expands one range token into comparators. Returns `null` when it can never match. */
function expandToken(token: string): Comparator[] | null {
  const match = RANGE_TOKEN_RE.exec(token);
  const partial = match ? parsePartialVersion(match[2]!) : null;

  if (!match || !partial) {
    return null;
  }

  const operator = match[1] ?? "=";
  const { major, minor, patch } = partial;

  if (major === undefined) {
    // Nothing is above or below "any version".
    return operator === ">" || operator === "<" ? null : [];
  }

  const lower = getLowerBound(partial);

  if (operator === "^") {
    return [{ operator: ">=", target: lower }, below(getCaretUpperBound(major, partial))];
  }

  if (operator === "~") {
    return [{ operator: ">=", target: lower }, below(getNextRelease(major, minor))];
  }

  if (patch !== undefined) {
    return [{ operator: operator as ComparatorOperator, target: lower }];
  }

  const next = getNextRelease(major, minor);

  switch (operator) {
    case ">=":
      return [{ operator: ">=", target: lower }];
    case ">":
      return [{ operator: ">=", target: next }];
    case "<":
      return [below(lower)];
    case "<=":
      return [below(next)];
    default:
      return [{ operator: ">=", target: lower }, below(next)];
  }
}

function parseClause(clause: string): Comparator[] | null {
  const hyphenMatch = HYPHEN_RANGE_RE.exec(clause);
  const tokens = hyphenMatch
    ? [`>=${hyphenMatch[1]}`, `<=${hyphenMatch[2]}`]
    : clause.replace(OPERATOR_SPACING_RE, "$1").split(/\s+/);
  const comparators: Comparator[] = [];

  for (const token of tokens) {
    const expanded = expandToken(token);

    if (!expanded) {
      return null;
    }

    comparators.push(...expanded);
  }

  return comparators;
}

function satisfiesComparator(version: ParsedSemver, { operator, target }: Comparator): boolean {
  const comparison = compareSemver(version, target);

  switch (operator) {
    case ">=":
      return comparison >= 0;
    case "<=":
      return comparison <= 0;
    case ">":
      return comparison > 0;
    case "<":
      return comparison < 0;
    default:
      return comparison === 0;
  }
}

function satisfiesClause(version: ParsedSemver, clause: string): boolean {
  const comparators = parseClause(clause);

  if (!comparators?.every((comparator) => satisfiesComparator(version, comparator))) {
    return false;
  }

  if (version.prerelease.length === 0) {
    return true;
  }

  // Prereleases are opt-in: the clause must name a prerelease of the same release.
  return comparators.some(
    ({ target }) =>
      target.prerelease.length > 0 &&
      target.major === version.major &&
      target.minor === version.minor &&
      target.patch === version.patch,
  );
}

/**
 * Evaluates whether `version` satisfies a SemVer range.
 *
 * Supports exact versions, `>=` `<=` `>` `<` `=` comparators, caret and tilde ranges, partial
 * versions (`1`, `1.2`), wildcards (`1.x`, `*`), hyphen ranges (`1.0.0 - 2.0.0`), and `||`.
 * An invalid version never matches. An invalid `||` clause is skipped, while an empty one
 * (`"^1.0.0 ||"`) rejects the whole range. An empty range matches every version.
 */
export function satisfiesSemverRange(version: string, range: string): boolean {
  const parsed = parseSemver(version);

  if (!parsed) {
    return false;
  }

  const trimmedRange = range.trim();

  if (trimmedRange === "") {
    return true;
  }

  const clauses = trimmedRange.split("||").map((clause) => clause.trim());

  if (clauses.some((clause) => clause === "")) {
    return false;
  }

  return clauses.some((clause) => satisfiesClause(parsed, clause));
}
