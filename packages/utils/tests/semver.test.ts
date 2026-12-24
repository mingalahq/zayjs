import { describe, expect, it } from "vitest";
import { compareSemver, parseSemver, satisfiesSemverRange } from "../src/index.js";

const UNSAFE = "9007199254740993";

describe("parseSemver", () => {
  it("parses versions with prerelease and build metadata", () => {
    expect(parseSemver(" v1.2.3-rc.1+build.5 ")).toEqual({
      major: 1,
      minor: 2,
      patch: 3,
      prerelease: ["rc", "1"],
    });
    expect(parseSemver("1.0.0+001")).not.toBeNull();
    expect(parseSemver("1.0.0-0a.x-y")?.prerelease).toEqual(["0a", "x-y"]);
  });

  it.each([
    "",
    "1",
    "1.2",
    "1.2.3.4",
    "01.2.3",
    "1.2.3-",
    "1.2.3-01",
    "1.2.3-a..b",
    "1.2.3+",
    "1.2.3+a..b",
    "=1.2.3",
    "1.2.x",
    "latest",
    `${UNSAFE}.0.0`,
    `0.${UNSAFE}.0`,
    `0.0.${UNSAFE}`,
  ])("rejects %j", (version) => {
    expect(parseSemver(version)).toBeNull();
  });
});

describe("compareSemver", () => {
  it("follows the precedence order from the SemVer specification", () => {
    const ordered = [
      "1.0.0-0",
      "1.0.0-alpha",
      "1.0.0-alpha.1",
      "1.0.0-alpha.beta",
      "1.0.0-beta",
      "1.0.0-beta.2",
      "1.0.0-beta.11",
      "1.0.0-rc.1",
      "1.0.0",
      "1.0.1",
      "1.2.0",
      "1.10.0",
      "2.0.0",
    ];

    ordered.forEach((a, i) => {
      ordered.forEach((b, j) => {
        expect(Math.sign(compareSemver(a, b))).toBe(Math.sign(i - j));
      });
    });
  });

  it("keeps huge numeric prerelease identifiers distinct", () => {
    expect(compareSemver(`1.0.0-${UNSAFE}`, "1.0.0-9007199254740992")).toBeGreaterThan(0);
    expect(compareSemver(`1.0.0-${"8".repeat(400)}`, `1.0.0-${"9".repeat(400)}`)).toBeLessThan(0);
    expect(compareSemver(`1.0.0-${"9".repeat(400)}`, `1.0.0-1${"0".repeat(400)}`)).toBeLessThan(0);
  });

  it("ignores build metadata and throws for invalid versions", () => {
    expect(compareSemver("1.0.0+a", "1.0.0+b")).toBe(0);
    expect(() => compareSemver("1.0", "1.0.0")).toThrow(/Invalid SemVer comparison/);
    expect(() => compareSemver(`${UNSAFE}.0.0`, "9007199254740992.0.0")).toThrow();
  });
});

describe("satisfiesSemverRange", () => {
  // Each expected list matches the reference `semver` package.
  const versions = [
    "0.0.1",
    "0.1.0",
    "0.1.5",
    "0.2.0",
    "1.0.0",
    "1.2.0",
    "1.2.3",
    "1.3.0",
    "2.0.0",
  ];

  it.each([
    ["1", ["1.0.0", "1.2.0", "1.2.3", "1.3.0"]],
    ["1.2", ["1.2.0", "1.2.3"]],
    ["=1.2", ["1.2.0", "1.2.3"]],
    ["1.x.x", ["1.0.0", "1.2.0", "1.2.3", "1.3.0"]],
    ["1.2.*", ["1.2.0", "1.2.3"]],
    ["^1", ["1.0.0", "1.2.0", "1.2.3", "1.3.0"]],
    ["^1.2", ["1.2.0", "1.2.3", "1.3.0"]],
    ["^0", ["0.0.1", "0.1.0", "0.1.5", "0.2.0"]],
    ["^0.1", ["0.1.0", "0.1.5"]],
    ["^0.0", ["0.0.1"]],
    ["^0.0.1", ["0.0.1"]],
    ["~1", ["1.0.0", "1.2.0", "1.2.3", "1.3.0"]],
    ["~1.2", ["1.2.0", "1.2.3"]],
    ["~1.2.1", ["1.2.3"]],
    [">=1.2", ["1.2.0", "1.2.3", "1.3.0", "2.0.0"]],
    [">1", ["2.0.0"]],
    [">1.2", ["1.3.0", "2.0.0"]],
    ["<1", ["0.0.1", "0.1.0", "0.1.5", "0.2.0"]],
    ["<=0.1", ["0.0.1", "0.1.0", "0.1.5"]],
    ["0.2.0 - 1.2.0", ["0.2.0", "1.0.0", "1.2.0"]],
    ["0.2 - 1.2", ["0.2.0", "1.0.0", "1.2.0", "1.2.3"]],
    [">=0.1.0 <1.0.0", ["0.1.0", "0.1.5", "0.2.0"]],
    ["^0.1.0 || 2.x", ["0.1.0", "0.1.5", "2.0.0"]],
    ["*", versions],
    ["", versions],
    [">*", []],
  ])("matches %j", (range, expected) => {
    expect(versions.filter((version) => satisfiesSemverRange(version, range))).toEqual(expected);
  });

  it.each([
    "foo",
    "^foo",
    ">=",
    "==1.0.0",
    "=>1.0.0",
    ">=0.1.0, <2.0.0",
    "1.0.0 foo",
    "1.0.0 | 2.0.0",
    "01.0.0",
    "x.1",
    "1.x-beta",
    "~>1.0.0",
    "^1.0.0 ||",
    `>=${UNSAFE}.0.0`,
  ])("never matches the unsupported range %j", (range) => {
    expect(versions.some((version) => satisfiesSemverRange(version, range))).toBe(false);
  });

  it("skips an invalid clause but still evaluates the valid ones", () => {
    expect(satisfiesSemverRange("1.0.0", "foo || ^1.0.0")).toBe(true);
  });

  it("matches prereleases only when the clause names one of the same release", () => {
    expect(satisfiesSemverRange("1.0.0-rc.1", ">=1.0.0-alpha")).toBe(true);
    expect(satisfiesSemverRange("1.0.0-rc.1", ">=1.0.0-alpha <1.0.0")).toBe(true);
    expect(satisfiesSemverRange("1.1.0-rc.1", ">=1.0.0-alpha")).toBe(false);
    expect(satisfiesSemverRange("0.2.0-rc.1", ">=0.1.0 <1.0.0")).toBe(false);
    expect(satisfiesSemverRange("1.0.0-rc.1", "*")).toBe(false);
    expect(satisfiesSemverRange("2.0.0-0", "^1.0.0")).toBe(false);
    // The caret stops before 3.0.0 prereleases even when another comparator names one.
    expect(satisfiesSemverRange("3.0.0-alpha", "^2.0.0 <3.0.0-rc")).toBe(false);
  });

  it("stays exact at the largest supported version number", () => {
    const largest = `${Number.MAX_SAFE_INTEGER}.0.0`;
    expect(satisfiesSemverRange(largest, `^${largest}`)).toBe(true);
    expect(satisfiesSemverRange("9007199254740990.0.0", `^${largest}`)).toBe(false);
  });
});
