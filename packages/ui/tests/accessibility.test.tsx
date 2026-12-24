import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  Chip,
  cn,
  Field,
  SearchInput,
  Select,
  SidebarGroup,
  Textarea,
  type ToastController,
  ToastProvider,
  useToast,
} from "../src/index.js";

function ControlledTextarea() {
  const [value, setValue] = useState("a");

  return (
    <Field label="Body" htmlFor="body">
      <Textarea id="body" value={value} onChange={(event) => setValue(event.target.value)} />
    </Field>
  );
}

function ClearableSearch() {
  const [value, setValue] = useState("tee");
  return <SearchInput aria-label="Search" value={value} onValueChange={setValue} />;
}

function CaptureToast({ onReady }: { onReady: (toast: ToastController) => void }) {
  onReady(useToast().toast);
  return null;
}

describe("Field and Textarea", () => {
  it("connects the label and error", () => {
    const ref = createRef<HTMLTextAreaElement>();
    render(
      <Field label="Notes" error="Notes are required">
        <Textarea ref={ref} />
      </Field>,
    );

    const textarea = screen.getByRole("textbox", { name: "Notes" });
    expect(textarea).toBe(ref.current);
    expect(textarea).toHaveAccessibleDescription("Notes are required");
    expect(textarea).toHaveAttribute("aria-invalid", "true");
  });

  it("keeps an explicit id, default value, and controlled value working", async () => {
    const user = userEvent.setup();

    render(
      <>
        <ControlledTextarea />
        <Textarea aria-label="Draft" defaultValue="saved" />
      </>,
    );

    await user.type(screen.getByLabelText("Body"), "bc");
    expect(screen.getByLabelText("Body")).toHaveValue("abc");
    await user.type(screen.getByLabelText("Draft"), "!");
    expect(screen.getByLabelText("Draft")).toHaveValue("saved!");
  });
});

describe("SearchInput and Chip", () => {
  it("returns focus to the search box after clearing", async () => {
    const user = userEvent.setup();

    render(<ClearableSearch />);
    await user.click(screen.getByRole("button", { name: "Clear search" }));
    expect(screen.getByRole("searchbox")).toHaveFocus();
    expect(screen.getByRole("searchbox")).toHaveValue("");
  });

  it("does not clear or remove while disabled", async () => {
    const user = userEvent.setup();
    const onRemove = vi.fn();
    render(
      <>
        <SearchInput aria-label="Search" disabled value="tee" onValueChange={vi.fn()} />
        <Chip disabled onRemove={onRemove}>
          Draft
        </Chip>
      </>,
    );

    expect(screen.queryByRole("button", { name: "Clear search" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Remove" }));
    expect(onRemove).not.toHaveBeenCalled();
  });
});

describe("Select, SidebarGroup, and theming", () => {
  it("shows the placeholder for an empty value unless an option uses it", () => {
    const options = [{ value: "mm", label: "Myanmar" }];
    const { rerender } = render(
      <Select aria-label="Country" value="" placeholder="Pick one" options={options} />,
    );
    expect(screen.getByRole("combobox")).toHaveTextContent("Pick one");

    rerender(
      <Select
        aria-label="Country"
        value=""
        placeholder="Pick one"
        options={[{ value: "", label: "Any" }, ...options]}
      />,
    );
    expect(screen.getByRole("combobox")).toHaveTextContent("Any");
  });

  it("names the navigation of a labelled sidebar group", () => {
    render(<SidebarGroup label="Catalog">Items</SidebarGroup>);
    expect(screen.getByRole("navigation", { name: "Catalog" })).toBeInTheDocument();
  });

  it("lets a consumer class override a token colour", () => {
    expect(cn("ring-1 ring-[var(--zay-border,rgba(15,23,42,0.1))]", "ring-red-500")).toBe(
      "ring-1 ring-red-500",
    );
    expect(cn("bg-[var(--zay-bg,#ffffff)]", "bg-red-500")).toBe("bg-red-500");
  });
});

describe("ToastProvider timeout", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const setup = (timeout?: number) => {
    vi.useFakeTimers();
    let toast!: ToastController;
    render(
      <ToastProvider timeout={timeout}>
        <CaptureToast
          onReady={(controller) => {
            toast = controller;
          }}
        />
      </ToastProvider>,
    );

    return toast;
  };

  it("applies to toasts that set no timeout, but never to loading toasts", () => {
    const toast = setup(1000);
    act(() => {
      toast.error("Failed");
      toast.loading("Saving");
    });
    act(() => {
      vi.advanceTimersByTime(1500);
    });

    expect(screen.queryByText("Failed")).not.toBeInTheDocument();
    expect(screen.getByText("Saving")).toBeInTheDocument();
  });

  it("keeps the per-type timeouts when unset", () => {
    const toast = setup();
    act(() => {
      toast.error("Failed");
    });
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.getByText("Failed")).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(screen.queryByText("Failed")).not.toBeInTheDocument();
  });
});
