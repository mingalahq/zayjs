// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryErrorState } from "../src/shared/components/QueryErrorState";

afterEach(cleanup);

describe("Storefront QueryErrorState", () => {
  it("renders full card error state with role=alert and calls onRetry", () => {
    const onRetry = vi.fn();

    render(
      <QueryErrorState
        title="Unable to load products"
        error={new Error("Connection refused")}
        onRetry={onRetry}
      />,
    );

    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByText("Unable to load products")).toBeInTheDocument();
    expect(screen.getByText("Connection refused")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("renders compact inline error state and calls onRetry", () => {
    const onRetry = vi.fn();

    render(
      <QueryErrorState
        compact
        title="Unable to load shipping options"
        error={new Error("Server 503")}
        onRetry={onRetry}
      />,
    );

    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByText("Unable to load shipping options")).toBeInTheDocument();
    expect(screen.getByText("Server 503")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
