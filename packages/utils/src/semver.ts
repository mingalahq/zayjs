export interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

const SEMVER_RE =
  /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+[0-9A-Za-z.-]+)?$/;

export function parseSemver(version: string): ParsedSemver | null {
  const match = SEMVER_RE.exec(version.trim());

  if (!match) {
    return null;
  }

  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split(".") : [],
  };
}

export function compareSemver(a: string | ParsedSemver, b: string | ParsedSemver): number {
  const pa = typeof a === "string" ? parseSemver(a) : a;
  const pb = typeof b === "string" ? parseSemver(b) : b;

  if (!pa || !pb) {
    throw new Error(`Invalid SemVer comparison: "${String(a)}" vs "${String(b)}"`);
  }

  if (pa.major !== pb.major) {
    return pa.major - pb.major;
  }

  if (pa.minor !== pb.minor) {
    return pa.minor - pb.minor;
  }

  if (pa.patch !== pb.patch) {
    return pa.patch - pb.patch;
  }

  if (pa.prerelease.length === 0 && pb.prerelease.length === 0) {
    return 0;
  }

  if (pa.prerelease.length === 0) {
    return 1;
  }

  if (pb.prerelease.length === 0) {
    return -1;
  }

  const len = Math.max(pa.prerelease.length, pb.prerelease.length);

  for (let i = 0; i < len; i++) {
    const ai = pa.prerelease[i];
    const bi = pb.prerelease[i];

    if (ai === undefined) {
      return -1;
    }

    if (bi === undefined) {
      return 1;
    }

    const aNum = /^\d+$/.test(ai);
    const bNum = /^\d+$/.test(bi);

    if (aNum && bNum) {
      const diff = Number(ai) - Number(bi);

      if (diff !== 0) {
        return diff;
      }
    } else if (aNum !== bNum) {
      return aNum ? -1 : 1;
    } else if (ai !== bi) {
      return ai < bi ? -1 : 1;
    }
  }

  return 0;
}

function expandToken(token: string): string[] {
  const trimmed = token.trim();

  if (!trimmed || trimmed === "*" || trimmed.toLowerCase() === "x") {
    return [];
  }

  // Handle wildcard forms: "1.x", "1.*", "1.2.x"
  const xMatch = /^v?(\d+)(?:\.(\d+|x|\*))?(?:\.(x|\*))?$/i.exec(trimmed);
  const minorToken = xMatch?.[2]?.toLowerCase();
  const patchToken = xMatch?.[3]?.toLowerCase();

  if (
    xMatch &&
    (minorToken === "x" || minorToken === "*" || patchToken === "x" || patchToken === "*")
  ) {
    const major = Number(xMatch[1]);

    if (!minorToken || minorToken === "x" || minorToken === "*") {
      return [`>=${major}.0.0`, `<${major + 1}.0.0`];
    }

    const minor = Number(minorToken);

    return [`>=${major}.${minor}.0`, `<${major}.${minor + 1}.0`];
  }

  if (trimmed.startsWith("^")) {
    const ver = parseSemver(trimmed.slice(1));

    if (!ver) {
      return ["INVALID"];
    }

    const lower = `${ver.major}.${ver.minor}.${ver.patch}${ver.prerelease.length ? `-${ver.prerelease.join(".")}` : ""}`;

    if (ver.major > 0) {
      return [`>=${lower}`, `<${ver.major + 1}.0.0`];
    }

    if (ver.minor > 0) {
      return [`>=${lower}`, `<0.${ver.minor + 1}.0`];
    }

    return [`>=${lower}`, `<0.0.${ver.patch + 1}`];
  }

  if (trimmed.startsWith("~")) {
    const ver = parseSemver(trimmed.slice(1));

    if (!ver) {
      return ["INVALID"];
    }

    const lower = `${ver.major}.${ver.minor}.${ver.patch}${ver.prerelease.length ? `-${ver.prerelease.join(".")}` : ""}`;

    return [`>=${lower}`, `<${ver.major}.${ver.minor + 1}.0`];
  }

  return [trimmed];
}

function parseComparator(comp: string): { op: string; target: ParsedSemver } | null {
  if (comp === "INVALID") {
    return null;
  }

  const match = /^(>=|<=|>|<|=)?\s*(.+)$/.exec(comp);

  if (!match) {
    return null;
  }

  const op = match[1] ?? "=";
  const target = parseSemver(match[2]!);

  if (!target) {
    return null;
  }

  return { op, target };
}

function satisfiesComparator(version: ParsedSemver, comp: string): boolean {
  const parsedComp = parseComparator(comp);

  if (!parsedComp) {
    return false;
  }

  const { op, target } = parsedComp;

  const cmp = compareSemver(version, target);

  switch (op) {
    case ">=":
      return cmp >= 0;
    case "<=":
      return cmp <= 0;
    case ">":
      return cmp > 0;
    case "<":
      return cmp < 0;
    default:
      return cmp === 0;
  }
}

/**
 * Evaluates whether `version` satisfies a SemVer range expression such as
 * `"^0.1.0"`, `"~1.2.0"`, `">=0.1.0 <2.0.0"`, or `"^0.1.0 || ^1.0.0"`.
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

  const rawClauses = trimmedRange.split("||").map((c) => c.trim());

  if (rawClauses.some((c) => c.length === 0)) {
    return false;
  }

  return rawClauses.some((clause) => {
    const normalizedClause = clause.replace(/(>=|<=|>|<|=|\^|~)\s+/g, "$1");
    const tokens = normalizedClause.split(/\s+/).filter(Boolean);
    const comparators = tokens.flatMap(expandToken);

    if (comparators.length === 0) {
      return parsed.prerelease.length === 0;
    }

    if (!comparators.every((comp) => satisfiesComparator(parsed, comp))) {
      return false;
    }

    if (parsed.prerelease.length > 0) {
      return comparators.some((comp) => {
        const parsedComp = parseComparator(comp);

        if (!parsedComp || parsedComp.target.prerelease.length === 0) {
          return false;
        }

        return (
          parsedComp.target.major === parsed.major &&
          parsedComp.target.minor === parsed.minor &&
          parsedComp.target.patch === parsed.patch
        );
      });
    }

    return true;
  });
}
