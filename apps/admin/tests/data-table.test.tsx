// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { TooltipProvider } from "@zay/ui";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DataTable, type DataTableColumn } from "../src/shared/components/DataTable";

interface SampleRow {
  id: string;
  name: string;
  status: string;
}

const COLUMNS: DataTableColumn<SampleRow>[] = [
  { key: "name", header: "Name", render: (r) => r.name },
  { key: "status", header: "Status", nowrap: true, render: (r) => r.status },
];

const ROWS: SampleRow[] = [
  { id: "1", name: "Order #0001", status: "captured" },
  { id: "2", name: "Order #0002", status: "authorized" },
];

afterEach(cleanup);

describe("Admin DataTable", () => {
  it("renders rows, semantic column headers, and handles row clicks", () => {
    const onRowClick = vi.fn();

    render(
      <TooltipProvider>
        <DataTable rows={ROWS} columns={COLUMNS} rowKey={(r) => r.id} onRowClick={onRowClick} />
      </TooltipProvider>,
    );

    const headers = screen.getAllByRole("columnheader");
    expect(headers).toHaveLength(2);
    expect(headers[0]).toHaveAttribute("scope", "col");
    expect(screen.getByText("Order #0001")).toBeInTheDocument();
    expect(screen.getByText("Order #0002")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Order #0001"));
    expect(onRowClick).toHaveBeenCalledWith(ROWS[0]);
  });

  it("renders empty state when there are no rows", () => {
    render(
      <TooltipProvider>
        <DataTable
          rows={[]}
          columns={COLUMNS}
          rowKey={(r) => r.id}
          emptyTitle="No orders yet"
          emptyDescription="Orders will appear here."
        />
      </TooltipProvider>,
    );

    expect(screen.getByText("No orders yet")).toBeInTheDocument();
    expect(screen.getByText("Orders will appear here.")).toBeInTheDocument();
  });

  it("renders error banner and invokes onRetry", () => {
    const onRetry = vi.fn();

    render(
      <TooltipProvider>
        <DataTable
          rows={[]}
          columns={COLUMNS}
          rowKey={(r) => r.id}
          error={new Error("Network timeout")}
          onRetry={onRetry}
        />
      </TooltipProvider>,
    );

    expect(screen.getByText("Network timeout")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("emits controlled pagination offsets when clicking Next", () => {
    const onPageChange = vi.fn();

    render(
      <TooltipProvider>
        <DataTable
          rows={ROWS}
          columns={COLUMNS}
          rowKey={(r) => r.id}
          count={25}
          limit={10}
          offset={0}
          onPageChange={onPageChange}
        />
      </TooltipProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: /next/i }));
    expect(onPageChange).toHaveBeenCalledWith(10);
  });
});
