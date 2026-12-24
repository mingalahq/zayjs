import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
  CurrencyInput,
  DiscountBadge,
  formatMinorUnits,
  getCurrencyDecimalDigits,
  PriceDisplay,
  ProductCard,
} from "../src/commerce/index.js";

describe("Currency precision helpers", () => {
  const normalize = (value: string) => value.replace(/\u00a0/g, " ");

  it("resolves 0, 2, and 3 decimal currencies", () => {
    expect(getCurrencyDecimalDigits("MMK")).toBe(0);
    expect(getCurrencyDecimalDigits("jpy")).toBe(0);
    expect(getCurrencyDecimalDigits("VND")).toBe(0);
    expect(getCurrencyDecimalDigits("ISK")).toBe(0);
    expect(getCurrencyDecimalDigits("IQD")).toBe(3);
    expect(getCurrencyDecimalDigits("LYD")).toBe(3);
    expect(getCurrencyDecimalDigits("USD")).toBe(2);
    expect(getCurrencyDecimalDigits("THB")).toBe(2);
    expect(getCurrencyDecimalDigits("KWD")).toBe(3);
    expect(getCurrencyDecimalDigits("BHD")).toBe(3);
    expect(getCurrencyDecimalDigits("xyz")).toBe(2);
  });

  it("formats minor units without phantom decimals", () => {
    expect(formatMinorUnits(1999, "USD")).toBe("$19.99");
    expect(formatMinorUnits(1500, "JPY")).toBe("¥1,500");
    expect(formatMinorUnits(45000, "MMK")).toBe("45,000 MMK");
    expect(normalize(formatMinorUnits(1234, "KWD"))).toBe("KWD 1.234");
  });

  it("honors an explicit decimalDigits override and non-finite input", () => {
    expect(normalize(formatMinorUnits(1500, "JPY", { decimalDigits: 2 }))).toBe("¥15.00");
    expect(formatMinorUnits(Number.NaN, "USD")).toBe("—");
  });

  it("keeps unknown but valid ISO codes and falls back for invalid ones", () => {
    expect(normalize(formatMinorUnits(1234, "xyz"))).toBe("XYZ 12.34");
    expect(normalize(formatMinorUnits(1234, "not-a-currency"))).toBe("12.34 NOT-A-CURRENCY");
  });
});

describe("PriceDisplay", () => {
  it("derives precision from the currency code", () => {
    render(
      <div>
        <PriceDisplay amount={1500} currencyCode="jpy" />
        <PriceDisplay amount={1234} currencyCode="KWD" />
        <PriceDisplay amount={45000} currencyCode="MMK" />
      </div>,
    );

    expect(screen.getByText("¥1,500")).toBeInTheDocument();
    expect(screen.getByText("KWD 1.234")).toBeInTheDocument();
    expect(screen.getByText("45,000 MMK")).toBeInTheDocument();
  });

  it("renders the struck-through original amount with theme-aware tokens", () => {
    render(<PriceDisplay amount={1999} originalAmount={2499} currencyCode="USD" />);

    const current = screen.getByText("$19.99");
    expect(current.className).toContain("var(--zay-fg");

    const original = screen.getByText("$24.99");
    expect(original.className).toContain("line-through");
    expect(original.className).toContain("var(--zay-fg-subtle");
  });

  it("omits the original amount when it is not a real discount", () => {
    render(<PriceDisplay amount={2499} originalAmount={2499} currencyCode="USD" />);
    expect(screen.getAllByText("$24.99")).toHaveLength(1);
  });
});

describe("DiscountBadge and CurrencyInput", () => {
  it("labels discounts from percentage or explicit text", () => {
    render(
      <div>
        <DiscountBadge percentage={20} />
        <DiscountBadge label="Bundle" />
      </div>,
    );

    expect(screen.getByText("-20%")).toBeInTheDocument();
    expect(screen.getByText("Bundle")).toBeInTheDocument();
  });

  it("marks the control invalid and emits raw input values", async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();

    render(
      <CurrencyInput
        aria-label="Amount"
        currencySymbol="K"
        currencyCode="MMK"
        invalid
        onValueChange={onValueChange}
      />,
    );

    const input = screen.getByLabelText("Amount");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAttribute("data-invalid");
    expect(screen.getByText("MMK")).toBeInTheDocument();

    await user.type(input, "12000");
    expect(onValueChange).toHaveBeenCalled();
  });
});

describe("ProductCard pricing", () => {
  it("uses currency-derived precision instead of a hardcoded 2 decimals", () => {
    render(<ProductCard title="Bamboo Bowl" amount={1500} currencyCode="JPY" />);
    expect(screen.getByText("¥1,500")).toBeInTheDocument();
  });
});
