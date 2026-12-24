import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  CurrencyInput,
  DiscountBadge,
  formatMinorUnits,
  ProductCard,
} from "../src/commerce/index.js";

describe("formatMinorUnits edge cases", () => {
  it.each([-1, 1.5, 21, 101, Number.NaN, Number.POSITIVE_INFINITY])(
    "ignores the invalid precision %s",
    (decimalDigits) => {
      expect(formatMinorUnits(1999, "USD", { decimalDigits })).toBe("$19.99");
      expect(formatMinorUnits(1999, "JPY", { decimalDigits })).toBe("¥1,999");
    },
  );

  it("never guesses a currency", () => {
    expect(formatMinorUnits(1999, "")).toBe("—");
    expect(formatMinorUnits(1999, "  ")).toBe("—");
  });

  it("keeps the amount and code readable for an invalid locale", () => {
    expect(formatMinorUnits(1999, "USD", { locale: "not_a_locale" })).toBe("19.99 USD");
    expect(formatMinorUnits(1999, "MMK", { locale: "not_a_locale" })).toBe("1,999 MMK");
  });

  it("formats negative amounts at the currency's own precision", () => {
    expect(formatMinorUnits(-1999, "USD")).toBe("-$19.99");
    expect(formatMinorUnits(-1234, "BHD").replace(/\u00a0/g, " ")).toBe("-BHD 1.234");
  });
});

describe("DiscountBadge and CurrencyInput defaults", () => {
  it.each([Number.NaN, Number.POSITIVE_INFINITY, 0, -20])("hides a %s%% discount", (percentage) => {
    const { container } = render(<DiscountBadge percentage={percentage} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("rounds percentages and keeps labels", () => {
    render(
      <>
        <DiscountBadge percentage={33.333} />
        <DiscountBadge percentage={0} label="Bundle" />
        <DiscountBadge />
      </>,
    );

    expect(screen.getByText("-33%")).toBeInTheDocument();
    expect(screen.getByText("Bundle")).toBeInTheDocument();
    expect(screen.getByText("Sale")).toBeInTheDocument();
  });

  it("shows a dollar sign only for dollars unless a symbol is given", () => {
    const { container, rerender } = render(<CurrencyInput aria-label="Price" currencyCode="MMK" />);
    expect(container).toHaveTextContent(/^MMK$/);

    rerender(<CurrencyInput aria-label="Price" currencyCode="usd" />);
    expect(container).toHaveTextContent("$usd");
    rerender(<CurrencyInput aria-label="Price" currencyCode="MMK" currencySymbol="K" />);
    expect(container).toHaveTextContent("KMMK");
  });
});

describe("ProductCard image and heading", () => {
  const card = (imageUrl?: string) => (
    <ProductCard
      title="Tee"
      imageAlt="Black tee"
      imageUrl={imageUrl}
      amount={1000}
      currencyCode="USD"
      onSelect={() => {}}
    />
  );

  it("replaces a failed image with a named placeholder and retries a new URL", () => {
    const { container, rerender } = render(card("/broken.jpg"));

    fireEvent.error(screen.getByRole("img", { name: "Black tee" }));
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByRole("img", { name: "Black tee" })).toHaveTextContent("No image");

    rerender(card("/fixed.jpg"));
    expect(container.querySelector("img")).toHaveAttribute("src", "/fixed.jpg");
  });

  it("keeps the title a heading when it is selectable", () => {
    render(card());
    expect(screen.getByRole("heading", { name: "Tee" })).toContainElement(
      screen.getByRole("button", { name: "Tee" }),
    );
  });
});
