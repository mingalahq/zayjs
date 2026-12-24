// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  defineAdminExtension,
  PluginRegistryProvider,
  PluginSlot,
  RbacProvider,
} from "@zay/admin-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";

let shouldCrash = true;

function FlakyWidget({ context }: { context?: Record<string, unknown> }) {
  if (shouldCrash) {
    throw new Error("Simulated widget crash");
  }

  return <p>Recovered for {String(context?.id ?? "none")}</p>;
}

afterEach(() => {
  shouldCrash = true;
  cleanup();
  vi.restoreAllMocks();
});

describe("PluginSlot WidgetBoundary recovery", () => {
  it("isolates a crashing widget and recovers on Retry click or context change", () => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const extension = defineAdminExtension({
      moduleName: "flaky",
      widgets: [
        {
          id: "flaky.card",
          zone: "dashboard.after",
          component: FlakyWidget,
        },
      ],
    });

    const { rerender } = render(
      <RbacProvider permissions={["*"]}>
        <PluginRegistryProvider extensions={[extension]}>
          <PluginSlot name="dashboard.after" context={{ id: "first" }} />
        </PluginRegistryProvider>
      </RbacProvider>,
    );

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Widget \u201cflaky.card\u201d failed to render.");
    expect(consoleErrorSpy).toHaveBeenCalled();

    // Retry button resets the error boundary
    shouldCrash = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry widget flaky.card" }));
    expect(screen.getByText("Recovered for first")).toBeTruthy();

    // Crash again, then recover automatically when context (resetKey) changes
    shouldCrash = true;
    rerender(
      <RbacProvider permissions={["*"]}>
        <PluginRegistryProvider extensions={[extension]}>
          <PluginSlot name="dashboard.after" context={{ id: "second" }} />
        </PluginRegistryProvider>
      </RbacProvider>,
    );
    expect(screen.getByRole("alert")).toBeTruthy();

    shouldCrash = false;
    rerender(
      <RbacProvider permissions={["*"]}>
        <PluginRegistryProvider extensions={[extension]}>
          <PluginSlot name="dashboard.after" context={{ id: "third" }} />
        </PluginRegistryProvider>
      </RbacProvider>,
    );
    expect(screen.getByText("Recovered for third")).toBeTruthy();

    // Explicit resetKey prevents spurious retries when inline context objects change identity
    shouldCrash = true;
    rerender(
      <RbacProvider permissions={["*"]}>
        <PluginRegistryProvider extensions={[extension]}>
          <PluginSlot name="dashboard.after" context={{ id: "a" }} resetKey="stable-id" />
        </PluginRegistryProvider>
      </RbacProvider>,
    );
    expect(screen.getByRole("alert")).toBeTruthy();

    shouldCrash = false;
    rerender(
      <RbacProvider permissions={["*"]}>
        <PluginRegistryProvider extensions={[extension]}>
          <PluginSlot name="dashboard.after" context={{ id: "b" }} resetKey="stable-id" />
        </PluginRegistryProvider>
      </RbacProvider>,
    );
    // Still showing alert because explicit resetKey did not change
    expect(screen.getByRole("alert")).toBeTruthy();

    // Changing explicit resetKey recovers the boundary
    rerender(
      <RbacProvider permissions={["*"]}>
        <PluginRegistryProvider extensions={[extension]}>
          <PluginSlot name="dashboard.after" context={{ id: "c" }} resetKey="next-id" />
        </PluginRegistryProvider>
      </RbacProvider>,
    );
    expect(screen.getByText("Recovered for c")).toBeTruthy();
  });
});
