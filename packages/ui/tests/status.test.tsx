import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { StatusBadge } from "../src/commerce/index.js";

const STAGES = [
  {
    color: "amber",
    statuses: [
      "pending",
      "authorized",
      "requested",
      "awaiting_return",
      "partially_fulfilled",
      "partially_shipped",
      "partially_delivered",
      "partially_captured",
      "partially_refunded",
      "low_stock",
    ],
  },
  { color: "sky", statuses: ["created", "fulfilled", "in_transit"] },
  { color: "violet", statuses: ["shipped"] },
  {
    color: "emerald",
    statuses: ["delivered", "completed", "captured", "paid", "active", "published", "in_stock"],
  },
  {
    color: "rose",
    statuses: ["canceled", "rejected", "refunded", "failed", "error", "out_of_stock"],
  },
  { color: "slate", statuses: ["draft", "not_paid", "not_fulfilled", "some_custom_status"] },
];

const CASES = STAGES.flatMap(({ color, statuses }) =>
  statuses.map((status) => ({ status, color })),
);

describe("StatusBadge colors", () => {
  it.each(CASES)("shows $status in $color", ({ status, color }) => {
    render(<StatusBadge status={status} />);

    const badge = screen.getByLabelText(`Status: ${status.replace(/_/g, " ")}`);
    expect(badge.className).toContain(`text-${color}-700`);
    expect(badge.firstElementChild?.className).toContain(`bg-${color}-`);
  });

  it("ignores letter case", () => {
    render(<StatusBadge status="SHIPPED" />);

    expect(screen.getByLabelText("Status: SHIPPED").className).toContain("text-violet-700");
  });
});
