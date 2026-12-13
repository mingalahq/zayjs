import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
  buildCalendarDays,
  formatDateValue,
  normalizeHours,
  normalizeMinutes,
  parseDateValue,
  toDayKey,
} from "../src/forms/date-picker/date-value.js";
import { DatePicker, DateTimePicker } from "../src/index.js";

describe("DatePicker value helpers", () => {
  it("parses date-only and datetime values", () => {
    expect(parseDateValue(" 2026-12-04 ")).toEqual({
      year: 2026,
      month: 11,
      day: 4,
      hours: 0,
      minutes: 0,
    });
    expect(parseDateValue("2026-12-04T18:45")).toEqual({
      year: 2026,
      month: 11,
      day: 4,
      hours: 18,
      minutes: 45,
    });
  });

  it("rejects empty, malformed, and impossible dates", () => {
    expect(parseDateValue(undefined)).toBeNull();
    expect(parseDateValue("   ")).toBeNull();
    expect(parseDateValue("04/12/2026")).toBeNull();
    expect(parseDateValue("2026-13-01")).toBeNull();
    expect(parseDateValue("2026-02-30")).toBeNull();
    expect(parseDateValue("2026-12-04T24:00")).toBeNull();
    expect(parseDateValue("2026-12-04T10:75")).toBeNull();
  });

  it("accepts leap days but rejects non-leap February 29", () => {
    expect(parseDateValue("2028-02-29")).not.toBeNull();
    expect(parseDateValue("2027-02-29")).toBeNull();
  });

  it("serializes back to the mode-specific value format", () => {
    const parsed = parseDateValue("2026-01-09T05:07");
    expect(parsed).not.toBeNull();

    if (!parsed) {
      return;
    }

    expect(formatDateValue(parsed, "date")).toBe("2026-01-09");
    expect(formatDateValue(parsed, "datetime")).toBe("2026-01-09T05:07");
  });

  it("wraps out-of-range clock values", () => {
    expect(normalizeHours(27)).toBe(3);
    expect(normalizeHours(-1)).toBe(23);
    expect(normalizeMinutes(75)).toBe(15);
    expect(normalizeMinutes(-5)).toBe(55);
  });
});

describe("buildCalendarDays", () => {
  it("always builds six full weeks aligned to the first weekday", () => {
    const days = buildCalendarDays(2026, 11);
    expect(days).toHaveLength(42);

    const inMonth = days.filter((cell) => cell.inMonth);
    expect(inMonth).toHaveLength(31);
    expect(inMonth[0]).toMatchObject({ year: 2026, month: 11, day: 1 });

    const firstCell = days[0];

    if (!firstCell) {
      throw new Error("calendar grid must not be empty");
    }

    const firstCellDow = new Date(firstCell.year, firstCell.month, firstCell.day).getDay();
    expect(firstCellDow).toBe(0);
    expect(new Date(firstCell.year, firstCell.month, firstCell.day)).toEqual(
      new Date(2026, 10, 29),
    );
  });

  it("handles February in a leap year", () => {
    const days = buildCalendarDays(2028, 1);
    const inMonth = days.filter((cell) => cell.inMonth);
    expect(inMonth).toHaveLength(29);
    expect(inMonth.at(-1)).toMatchObject({ day: 29 });
  });
});

describe("DatePicker component", () => {
  it("disables days outside min and max bounds", async () => {
    const user = userEvent.setup();

    render(
      <DatePicker
        aria-label="Ship date"
        defaultValue="2026-12-10"
        min="2026-12-05"
        max="2026-12-15"
      />,
    );

    await user.click(screen.getByRole("button", { name: "Open date picker" }));

    expect(screen.getByRole("button", { name: "December 4, 2026" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "December 16, 2026" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "December 10, 2026" })).toBeEnabled();
  });

  it("selects a day in date mode and closes the popover", async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();

    render(
      <DatePicker aria-label="Ship date" defaultValue="2026-12-10" onValueChange={onValueChange} />,
    );

    await user.click(screen.getByRole("button", { name: "Open date picker" }));
    await user.click(screen.getByRole("button", { name: "December 21, 2026" }));

    expect(onValueChange).toHaveBeenLastCalledWith("2026-12-21");
    expect(screen.queryByRole("button", { name: "December 21, 2026" })).not.toBeInTheDocument();
  });
});

describe("DateTimePicker component", () => {
  it("toggles AM/PM while preserving minutes", async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();

    render(
      <DateTimePicker
        aria-label="Starts at"
        defaultValue="2026-12-10T15:30"
        onValueChange={onValueChange}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Open date and time picker" }));

    const am = screen.getByRole("button", { name: "AM" });
    const pm = screen.getByRole("button", { name: "PM" });
    expect(pm).toHaveAttribute("aria-pressed", "true");

    // Clicking PM while already PM is a no-op
    await user.click(pm);
    expect(onValueChange).not.toHaveBeenCalled();

    await user.click(am);
    expect(onValueChange).toHaveBeenLastCalledWith("2026-12-10T03:30");
    expect(am).toHaveAttribute("aria-pressed", "true");

    // Clicking AM while already AM is a no-op
    onValueChange.mockClear();
    await user.click(am);
    expect(onValueChange).not.toHaveBeenCalled();

    await user.click(pm);
    expect(onValueChange).toHaveBeenLastCalledWith("2026-12-10T15:30");
  });

  it("emits midnight when AM is selected on an hour-12 value", async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();

    render(
      <DateTimePicker
        aria-label="Starts at"
        defaultValue="2026-12-10T12:00"
        onValueChange={onValueChange}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Open date and time picker" }));
    await user.click(screen.getByRole("button", { name: "AM" }));

    expect(onValueChange).toHaveBeenLastCalledWith("2026-12-10T00:00");
  });

  it("fills the current day and closes only through the Done button in datetime mode", async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    const now = new Date();
    const expectedDay = toDayKey(now.getFullYear(), now.getMonth(), now.getDate());

    render(<DateTimePicker aria-label="Starts at" onValueChange={onValueChange} />);

    await user.click(screen.getByRole("button", { name: "Open date and time picker" }));
    await user.click(screen.getByRole("button", { name: "Now" }));

    expect(String(onValueChange.mock.lastCall?.[0])).toContain(expectedDay);
    expect(screen.getByRole("button", { name: "Done" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("button", { name: "Done" })).not.toBeInTheDocument();
  });
});
