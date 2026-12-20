// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DataTableFilterBar,
  type DataTableFilterDefinition,
} from "../src/shared/components/DataTableFilterBar";

const DEFINITIONS: DataTableFilterDefinition[] = [
  {
    key: "status",
    label: "Status",
    type: "select",
    options: [
      { value: "active", label: "Active" },
      { value: "draft", label: "Draft" },
    ],
  },
  {
    key: "created",
    label: "Created",
    type: "date-range",
  },
];

afterEach(cleanup);

describe("Admin DataTableFilterBar", () => {
  it("renders active chips and invokes onClearAll when clicking Clear all", () => {
    const onChange = vi.fn();
    const onClearAll = vi.fn();

    render(
      <DataTableFilterBar
        definitions={DEFINITIONS}
        values={{ status: "active" }}
        onChange={onChange}
        onClearAll={onClearAll}
      />,
    );

    expect(screen.getByText("Status")).toBeInTheDocument();
    expect(screen.getByText("Active")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
    expect(onClearAll).toHaveBeenCalledTimes(1);
  });

  it("removes a filter chip when its remove button is clicked", () => {
    const onChange = vi.fn();

    render(
      <DataTableFilterBar
        definitions={DEFINITIONS}
        values={{
          created_preset: "custom",
          created_after: "2026-06-01",
          created_before: "2026-06-15",
        }}
        onChange={onChange}
        onClearAll={vi.fn()}
      />,
    );

    expect(screen.getByText("Created")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Remove Created filter" }));
    expect(onChange).toHaveBeenCalledWith({
      created_preset: null,
      created_after: null,
      created_before: null,
    });
  });

  it("displays Custom label on chip when custom preset has no dates yet", () => {
    render(
      <DataTableFilterBar
        definitions={DEFINITIONS}
        values={{ created_preset: "custom" }}
        onChange={vi.fn()}
        onClearAll={vi.fn()}
      />,
    );

    expect(screen.getByText("Created")).toBeInTheDocument();
    expect(screen.getByText("Custom")).toBeInTheDocument();
  });
});
