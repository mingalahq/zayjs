# `@zay/ui`

Accessible and composable React UI library for ZayJS, built with Base UI and Tailwind CSS v4.

## Overview

`@zay/ui` provides reusable React components for ZayJS Admin, Storefront, and standalone applications.

## Features

- **Primitives**: Buttons, inputs, selections, and form controls.
- **Overlays**: Dialogs, drawers, popovers, and menus.
- **Forms**: Fields, validation, date pickers, and inputs.
- **Data Display**: Tables, badges, avatars, and pagination.
- **Layout**: Cards, sidebars, tabs, and navigation.
- **Feedback**: Alerts, toasts, and loading indicators.
- **Commerce**: Product, pricing, inventory, and order components.
- **Theming**: Design tokens and dark mode support.

## Usage

```tsx
import { Button, Card, CardContent } from "@zay/ui";

export function Example() {
  return (
    <Card>
      <CardContent>
        <Button>Continue</Button>
      </CardContent>
    </Card>
  );
}
```

Load Tailwind CSS v4, the design tokens, and the component classes from your application stylesheet:

```css
@import "tailwindcss";
@import "@zay/ui/tokens.css";
/* Path from this stylesheet to the component source (or `dist` when installed from a registry). */
@source "../../../packages/ui/src";
```

## Subpath Exports

Import from a subpath to keep bundles small and dependencies explicit. Every subpath is declared in `package.json` `exports` and mirrors one `src/<area>` folder:

| Subpath                | Folder             | Contents                                                                                                          |
| ---------------------- | ------------------ | ----------------------------------------------------------------------------------------------------------------- |
| `@zay/ui`              | `src/index.ts`     | Core UI barrel (primitives, overlays, forms, data-display, layout, feedback, `StatusBadge`, `cn`, `ZayLogo`)      |
| `@zay/ui/primitives`   | `src/primitives`   | `Button`, `IconButton`, `Input`, `Textarea`, `Select`, `Checkbox`, `Switch`, `RadioGroup`, `Label`, `Separator`   |
| `@zay/ui/overlays`     | `src/overlays`     | `DialogModal`, `Drawer`, `Popover`, `DropdownMenu`, tooltips                                                      |
| `@zay/ui/forms`        | `src/forms`        | `Field`, `Form`, `Combobox`, `NumberInput`, `DatePicker`, `DateTimePicker`, `DateRangePicker`                     |
| `@zay/ui/data-display` | `src/data-display` | `Badge`, `Avatar`, `DataTable`, `Pagination`, `Progress`, `Skeleton`, `Table`                                     |
| `@zay/ui/layout`       | `src/layout`       | `Card`, `PageHeader`, `Sidebar`, `Tabs`, navigation                                                               |
| `@zay/ui/feedback`     | `src/feedback`     | `Alert`, `Toast`/`useToast`, loading states                                                                       |
| `@zay/ui/commerce`     | `src/commerce`     | `ProductCard`, `PriceDisplay`, `DiscountBadge`, `CurrencyInput`, `StatusBadge`, `StockIndicator`, `OrderTimeline` |
| `@zay/ui/tokens.css`   | `src/tokens.css`   | CSS custom properties for light and dark themes                                                                   |

```tsx
import { Button } from "@zay/ui/primitives";
import { PriceDisplay, getCurrencyDecimalDigits } from "@zay/ui/commerce";
```

## Theming and Dark Mode

Components consume CSS custom properties from `@zay/ui/tokens.css` through arbitrary-value utilities such as `text-[var(--zay-fg,#0f172a)]`, so they follow the host theme without extra props:

1. Import `@zay/ui/tokens.css` once in the application stylesheet.
2. Toggle dark mode by adding the `dark` class or `data-theme="dark"` to the document root.
3. Override the `--zay-*` color tokens to brand the surfaces; components carry a light-mode fallback so they still render correctly when tokens are absent.

`Badge`, `Alert`, status dots, and dialog backdrops use fixed colors. The `--zay-radius-*` and `--zay-shadow-*` tokens are available to your own styles, but no component reads them.

## Currency Precision

`@zay/ui` is a leaf package with zero `@zay/*` dependencies, so it mirrors the ISO minor-unit table used by `@zay/utils`:

- `getCurrencyDecimalDigits("MMK")` → `0`, `getCurrencyDecimalDigits("USD")` → `2`, `getCurrencyDecimalDigits("KWD")` → `3`.
- `PriceDisplay` and `ProductCard` derive precision from `currencyCode`; pass `decimalDigits` only to override it deliberately.
- A `decimalDigits` value that is not an integer from 0 to 20 is ignored and the currency's own precision is used.
- A blank currency code renders `—` instead of guessing a currency.
- `CurrencyInput` shows `$` by default only for USD or when no `currencyCode` is set; pass `currencySymbol` for other currencies.
- `formatMinorUnits(amountMinor, currencyCode, { locale })` is exported for consumers that need the exact same string outside a component.

## Component Behavior

- **`Field`**: connects its label, hint, and error to one `Input`, `Textarea`, `DatePicker`, `DateTimePicker`, or `CurrencyInput`. An explicit `aria-label` on a date picker or `CurrencyInput` takes precedence over the field label.
- **`DatePicker`**: values are `YYYY-MM-DD` or `YYYY-MM-DDTHH:mm`. `onValueChange` receives raw text while typing; impossible dates and days outside `min`/`max` are marked invalid on blur. Validate again before submitting.
- **`DataTable`**: a column is sortable when it has `sortValue`, or when `sortable` is set and sorting is controlled through `onSortChange`. Local sorting places numbers before text and keeps empty values last in both directions. Clicking a control inside a row does not trigger `onRowClick`.
- **`ToastProvider`**: `timeout` applies to every toast without its own timeout, except loading toasts. When unset, each toast type keeps its default.

## Development

```bash
pnpm --filter @zay/ui build
pnpm --filter @zay/ui typecheck
pnpm --filter @zay/ui test
```

Tests live in `tests/` and run on Vitest with jsdom plus `@testing-library/react`:
`tests/primitives.test.tsx`, `tests/forms-and-data.test.tsx`, `tests/overlays-and-feedback.test.tsx`,
`tests/layout.test.tsx`, `tests/commerce.test.tsx`, `tests/commerce-edge-cases.test.tsx`,
`tests/pricing.test.tsx`, `tests/date-picker.test.tsx`, `tests/date-picker-validation.test.tsx`,
`tests/data-table.test.tsx`, and `tests/accessibility.test.tsx`.

## Related Modules

- [Root README](../../README.md)
- [`@zay/admin`](../../apps/admin/README.md)
- [`@zay/storefront`](../../apps/storefront/README.md)
