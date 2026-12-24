import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  buildCalendarDays,
  formatDateValue,
  parseDateValue,
  toDayKey,
} from "../src/forms/date-picker/date-value.js";
import { DatePicker, DateRangePicker, DateTimePicker, Field } from "../src/index.js";

describe("four-digit years", () => {
  it.each(["0000-01-01", "0004-02-29", "0050-01-01", "0099-12-31", "0999-06-15", "9999-12-31"])(
    "round-trips %s",
    (value) => {
      const parsed = parseDateValue(value);

      expect(parsed?.year).toBe(Number(value.slice(0, 4)));
      expect(parsed && formatDateValue(parsed, "date")).toBe(value);
    },
  );

  it("applies leap-year rules to early and century years", () => {
    expect(parseDateValue("0050-02-29")).toBeNull();
    expect(parseDateValue("1900-02-29")).toBeNull();
    expect(parseDateValue("2000-02-29")).not.toBeNull();
  });

  it("orders day keys across year lengths and keeps early years in the calendar", () => {
    expect(toDayKey(999, 0, 1) < toDayKey(1000, 0, 1)).toBe(true);
    const outside = buildCalendarDays(50, 5).filter((cell) => cell.year !== 50);
    expect(outside).toEqual([]);
  });

  it("stops month navigation and selection at year 9999", async () => {
    const user = userEvent.setup();
    render(<DatePicker aria-label="Date" defaultValue="9999-12-10" />);

    await user.click(screen.getByRole("button", { name: "Open date picker" }));
    await user.click(screen.getByRole("button", { name: "Next month" }));

    expect(screen.getByText("December 9999")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "January 1, 10000" })).toBeDisabled();
  });
});

describe("manually typed dates", () => {
  const setup = (props = {}) => {
    const onValueChange = vi.fn();
    render(
      <DatePicker
        aria-label="Date"
        min="2026-12-05"
        max="2026-12-15"
        onValueChange={onValueChange}
        {...props}
      />,
    );

    return { user: userEvent.setup(), input: screen.getByLabelText("Date"), onValueChange };
  };

  it.each(["2026-12-04", "2026-12-16", "2026-02-31", "soon"])(
    "marks %s invalid on blur and still emits it",
    async (text) => {
      const { user, input, onValueChange } = setup();

      await user.type(input, text);
      expect(input).not.toHaveAttribute("aria-invalid");
      expect(onValueChange).toHaveBeenLastCalledWith(text);

      await user.tab();
      expect(input).toHaveAttribute("aria-invalid", "true");
    },
  );

  it.each(["2026-12-05", "2026-12-15", ""])("accepts %j on blur", async (text) => {
    const onBlur = vi.fn();
    const { user, input } = setup({ onBlur });

    await user.click(input);

    if (text) {
      await user.type(input, text);
    }

    await user.tab();
    expect(input).not.toHaveAttribute("aria-invalid");
    expect(onBlur).toHaveBeenCalledTimes(1);
  });

  it("clears the error once a valid day is picked from the calendar", async () => {
    const { user, input } = setup();

    await user.type(input, "2026-12-01");
    await user.tab();
    await user.click(screen.getByRole("button", { name: "Open date picker" }));
    await user.click(screen.getByRole("button", { name: "December 10, 2026" }));

    expect(input).toHaveValue("2026-12-10");
    expect(input).not.toHaveAttribute("aria-invalid");
  });

  it("follows a controlled value without changing it itself", async () => {
    const { user, input, onValueChange } = setup({ value: "2026-12-10" });

    await user.type(input, "9");
    expect(onValueChange).toHaveBeenCalledWith("2026-12-109");
    expect(input).toHaveValue("2026-12-10");
  });
});

describe("DatePicker limits and focus", () => {
  it("starts from the nearest allowed day when only the time is changed", async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<DateTimePicker aria-label="Start" min="2999-03-04" onValueChange={onValueChange} />);

    await user.click(screen.getByRole("button", { name: "Open date and time picker" }));
    expect(screen.getByRole("dialog", { name: "Choose date and time" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "PM" }));

    expect(onValueChange).toHaveBeenCalledWith("2999-03-04T21:00");
  });

  it("cannot be cleared or opened while read-only", () => {
    render(<DatePicker aria-label="Date" readOnly defaultValue="2026-12-10" />);

    expect(screen.queryByRole("button", { name: "Clear date" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open date picker" })).toBeDisabled();
  });

  it("returns focus to the input after clearing and still exposes the ref", async () => {
    const user = userEvent.setup();
    const ref = createRef<HTMLInputElement>();
    render(<DatePicker ref={ref} aria-label="Date" defaultValue="2026-12-10" />);

    await user.click(screen.getByRole("button", { name: "Clear date" }));
    expect(ref.current).toHaveFocus();
    expect(ref.current).toHaveValue("");
  });

  it("is labelled by Field without renaming the two range inputs", () => {
    render(
      <>
        <Field label="Ship date" error="Pick a date">
          <DatePicker />
        </Field>
        <Field label="Period">
          <DateRangePicker />
        </Field>
      </>,
    );

    const input = screen.getByRole("textbox", { name: "Ship date" });
    expect(input).toHaveAccessibleDescription("Pick a date");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("textbox", { name: "Start date" }).id).not.toBe(
      screen.getByRole("textbox", { name: "End date" }).id,
    );
  });
});
