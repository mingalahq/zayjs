// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { AuditLogDTO } from "@zay/types";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuditLogSection } from "../src/shared/components/AuditLogSection";

const mockListAuditLogs = vi.fn();

vi.mock("@/shared/api/client", () => ({
  adminSdk: {
    admin: {
      auditLogs: {
        list: (...args: unknown[]) => mockListAuditLogs(...args),
      },
    },
  },
}));

function renderWithQuery(ui: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

afterEach(() => {
  cleanup();
  mockListAuditLogs.mockReset();
});

describe("AuditLogSection", () => {
  it("renders audit entries in DataTable and opens field diff drawer on click", async () => {
    const entry: AuditLogDTO = {
      id: "aud_01",
      actorId: "usr_1",
      actorEmail: "admin@store.com",
      actorType: "admin",
      action: "store.updated",
      resourceType: "store",
      resourceId: "store_1",
      resourceLabel: "Zay Store",
      diff: {
        changes: {
          name: { from: "Old Name", to: "New Name" },
        },
      },
      requestId: "req_1",
      createdAt: "2026-12-20T10:00:00.000Z",
    };

    mockListAuditLogs.mockResolvedValue({
      audit_logs: [entry],
      count: 1,
      limit: 10,
      offset: 0,
    });

    renderWithQuery(
      <AuditLogSection resourceType="store" resourceId="store_1" title="Change History" />,
    );

    await waitFor(() => {
      expect(screen.getByText("Store settings updated")).toBeInTheDocument();
    });

    expect(screen.getAllByRole("columnheader").map((header) => header.textContent)).toEqual([
      "Actor",
      "Timestamp",
      "Action",
      "Changes",
    ]);
    expect(screen.getByText("admin@store.com")).toBeInTheDocument();
    expect(screen.queryByText("Old Name")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /View diff \(1\)/i }));

    expect(screen.getByText("Old Name")).toBeInTheDocument();
    expect(screen.getByText("New Name")).toBeInTheDocument();
  });

  it("renders nested objects and arrays as key-value rows without raw JSON", async () => {
    const entry: AuditLogDTO = {
      id: "aud_02",
      actorId: "usr_1",
      actorEmail: "admin@store.com",
      actorType: "admin",
      action: "price_list.prices_added",
      resourceType: "price_list",
      resourceId: "pl_1",
      resourceLabel: "Holiday Sale",
      diff: {
        changes: {
          priceCount: { from: 0, to: 1 },
        },
        metadata: {
          addedPrices: [{ priceSetId: "pset_1", currencyCode: "mmk", amount: 50000 }],
        },
      },
      requestId: "req_2",
      createdAt: "2026-12-20T10:00:00.000Z",
    };

    mockListAuditLogs.mockResolvedValue({
      audit_logs: [entry],
      count: 1,
      limit: 10,
      offset: 0,
    });

    renderWithQuery(
      <AuditLogSection resourceType="price_list" resourceId="pl_1" title="Change History" />,
    );

    await waitFor(() => {
      expect(screen.getByText("Prices added")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /View diff \(1\)/i }));

    expect(screen.getByText("priceSetId:")).toBeInTheDocument();
    expect(screen.getByText("pset_1")).toBeInTheDocument();
    expect(screen.getByText("currencyCode:")).toBeInTheDocument();
    expect(screen.getByText("mmk")).toBeInTheDocument();
    expect(screen.getByText("50000")).toBeInTheDocument();
    expect(screen.queryByText(/\{.*"priceSetId"/)).not.toBeInTheDocument();
  });

  it("renders empty message when no audit logs exist", async () => {
    mockListAuditLogs.mockResolvedValue({
      audit_logs: [],
      count: 0,
      limit: 10,
      offset: 0,
    });

    renderWithQuery(
      <AuditLogSection resourceType="role" emptyMessage="No role changes recorded yet." />,
    );

    await waitFor(() => {
      expect(screen.getByText("No role changes recorded yet.")).toBeInTheDocument();
    });
  });
});
