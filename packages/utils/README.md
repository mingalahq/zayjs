# `@zay/utils`

Isomorphic zero-dependency runtime utilities shared across ZayJS server, SDK, and frontend applications.

## Overview

`@zay/utils` provides pure helpers for minor/major currency math and `Intl` formatting, order number formatting, safe user-facing error sanitization, wildcard RBAC permission matching, Unicode-safe handle slugification, SemVer range evaluation, and ISO country/currency presets.

## Responsibilities

- **Currency Math & Formatting**: `getCurrencyDecimals`, `toMajorAmount`, `toMinorAmount`, `formatCurrencyAmount`, and `ReadonlySet` definitions for zero-decimal (`MMK`, `JPY`, `VND`, `KRW`) and three-decimal (`BHD`, `KWD`) currencies.
- **Error Sanitization**: `getUserErrorMessage`, `formatActionError`, and `isInternalErrorMessage` to map structured `ZAY_ERROR_CODES` while redacting SQL, stack traces, internal paths, and credentials.
- **RBAC Permissions**: `matchPermission` and `hasPermissionMatch` wildcard permission matching (`*`, `resource:*`, exact).
- **Handles & SemVer**: `slugifyHandle`, `isValidHandle`, `parseSemver`, `compareSemver`, and `satisfiesSemverRange`.
- **Locale Presets**: `COUNTRY_PRESETS`, `COUNTRY_OPTIONS`, `CURRENCY_OPTIONS`, and `getCountryPreset`. These are curated defaults for common markets, not complete ISO datasets.
- **CLI Scaffolding**: `assertDirectoryWritable`, `toPackageSlug`, `toPascalIdentifier`, and `renderTemplateString`, shared by the `create-zay-*` CLIs. File access is injected, so the package stays browser-safe.

## Usage

```ts
import {
  formatCurrencyAmount,
  formatOrderNumber,
  hasPermissionMatch,
  slugifyHandle,
} from "@zay/utils";

formatCurrencyAmount(2500, "usd"); // "$25.00"
formatOrderNumber(42); // "#0042"
slugifyHandle("Zay Studio Tee"); // "zay-studio-tee"
hasPermissionMatch(["products:*"], "products:read"); // true
```

## Currency Rules

- Amounts are stored as integer minor units. Zero-decimal currencies (such as `MMK`, `JPY`, `KRW`, `VND`, `ISK`) use whole units, three-decimal ones (`KWD`, `BHD`, `IQD`, `JOD`, `LYD`, `OMR`, `TND`) use 1/1000, and every other code, including unknown ones, uses 1/100.
- The two currency sets are framework conventions, not a full ISO 4217 table. For example, `MMK`, `IDR`, and `MGA` use whole units although ISO 4217 lists two decimals.
- `toMinorAmount` rounds halves up, toward positive infinity (`1.005` USD is `101`, `-1.005` USD is `-100`), and throws a `RangeError` when the result exceeds `Number.MAX_SAFE_INTEGER`.
- `toMinorAmount` and `toMajorAmount` return `0` for `NaN` and infinite input. `formatCurrencyAmount` returns `—` for those and for `null` or `undefined`.
- `decimalDigits` must be a whole number from 0 to 20; other values are ignored and the currency's own precision is used. A blank currency code formats as USD.

## SemVer Ranges

`satisfiesSemverRange` supports a subset of the npm range syntax, and matches the `semver` package for the forms below:

| Form                 | Example                         | Matches                                                |
| -------------------- | ------------------------------- | ------------------------------------------------------ |
| Exact                | `1.2.3`, `=1.2.3`               | Only that version                                      |
| Comparators          | `>=0.1.0 <1.0.0`                | Versions that satisfy every comparator                 |
| Caret                | `^1.2.3`, `^0.1.0`, `^1`        | Up to the next change of the left-most non-zero number |
| Tilde                | `~1.2.3`, `~1.2`                | Up to the next minor version                           |
| Partial and wildcard | `1`, `1.2`, `1.x`, `>=1.2`, `*` | Every version the missing parts allow                  |
| Hyphen               | `1.0.0 - 2.0.0`, `1.2 - 2.3`    | Both ends included                                     |
| Alternatives         | `^0.1.0 \|\| ^1.0.0`            | Versions that satisfy any clause                       |

- Prereleases match only when the clause names a prerelease of the same version: `1.0.0-rc.1` satisfies `>=1.0.0-alpha` but not `*` or `>=0.1.0`.
- An empty range matches every version, including prereleases. Unlike npm, an empty `||` clause (`"^1.0.0 ||"`) rejects the whole range.
- Not supported, so never matched: `~>`, comma-separated comparators, and tags such as `latest`. An invalid clause is skipped; other `||` clauses still apply.
- Major, minor, and patch numbers above `Number.MAX_SAFE_INTEGER` are invalid. Numeric prerelease identifiers of any length compare exactly. `compareSemver` throws for invalid versions.

## Error Messages

- `getUserErrorMessage` maps known error codes first. For `VALIDATION_ERROR`, `INVALID_INPUT`, and `CONFLICT` it keeps the server message when that message is safe.
- `isInternalErrorMessage` detects SQL, stack traces, file paths, runtime errors, credentials, and messages over 2,000 characters. It is a pattern-based safety net, so servers must still keep secrets out of client-facing messages.

## Development

```bash
pnpm --filter @zay/utils build
pnpm --filter @zay/utils typecheck
pnpm --filter @zay/utils test
```

## Related Modules

- [Root README](../../README.md)
- [`@zay/core`](../core/README.md)
- [`@zay/js-sdk`](../js-sdk/README.md)
- [`@zay/admin-sdk`](../admin-sdk/README.md)
