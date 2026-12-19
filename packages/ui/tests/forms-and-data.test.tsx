import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
  Avatar,
  Combobox,
  DataTable,
  DatePicker,
  DateRangePicker,
  DateTimePicker,
  Field,
  Form,
  Input,
  NumberInput,
  Pagination,
  Progress,
} from "../src/index.js";

describe("ZayUI Phase 3 Forms & Data Display", () => {
  it("associates Field label/error and increments/decrements NumberInput", async () => {
    const user = userEvent.setup();
    const onNumChange = vi.fn();

    render(
      <Form>
        <Field label="Store Name" required error="Store name is required">
          <Input placeholder="Acme" />
        </Field>
        <NumberInput
          defaultValue={2}
          min={1}
          max={5}
          onValueChange={onNumChange}
          aria-label="Quantity"
        />
      </Form>,
    );

    expect(screen.getByText("Store name is required")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Increase value" }));
    expect(onNumChange).toHaveBeenCalledWith(3);
  });

  it("filters and selects Combobox options and updates DatePicker / DateRangePicker", async () => {
    const user = userEvent.setup();
    const onCombo = vi.fn();
    const onDate = vi.fn();
    const onRange = vi.fn();

    render(
      <div>
        <Combobox
          aria-label="Country"
          options={[
            { value: "mm", label: "Myanmar" },
            { value: "th", label: "Thailand" },
          ]}
          onValueChange={onCombo}
        />
        <DatePicker aria-label="Publish date" onValueChange={onDate} />
        <DateRangePicker onValueChange={onRange} />
      </div>,
    );

    const input = screen.getByRole("combobox", { name: "Country" });
    await user.type(input, "Myan");
    const option = await screen.findByRole("option", { name: "Myanmar" });
    await user.click(option);
    expect(onCombo).toHaveBeenCalledWith("mm");

    const dateInput = screen.getByLabelText("Publish date");
    await user.type(dateInput, "2026-12-04");
    expect(onDate).toHaveBeenCalledWith("2026-12-04");

    const startInput = screen.getByLabelText("Start date");
    await user.type(startInput, "2026-12-01");
    expect(onRange).toHaveBeenCalledWith({ from: "2026-12-01" });
  });

  it("renders leading selected content inside the Combobox input shell", () => {
    render(
      <Combobox
        aria-label="Supported currencies"
        leadingContent={<span>MMK default</span>}
        options={[]}
      />,
    );

    const input = screen.getByRole("combobox", { name: "Supported currencies" });
    expect(input.parentElement).toContainElement(screen.getByText("MMK default"));
  });

  it("sizes the Combobox popup to the full input group width", async () => {
    const user = userEvent.setup();
    const rect = {
      x: 0,
      y: 0,
      width: 480,
      height: 36,
      top: 0,
      right: 480,
      bottom: 36,
      left: 0,
      toJSON: () => ({}),
    } as DOMRect;
    const getBoundingClientRect = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(() => rect);

    try {
      render(<Combobox aria-label="Currency" options={[{ value: "mmk", label: "MMK" }]} />);

      await user.click(screen.getByRole("combobox", { name: "Currency" }));
      const listbox = await screen.findByRole("listbox");
      expect(listbox.parentElement?.parentElement).toHaveStyle({ width: "480px" });
    } finally {
      getBoundingClientRect.mockRestore();
    }
  });

  it("selects date and time via custom ZayUI DateTimePicker popover and supports clearing", async () => {
    const user = userEvent.setup();
    const onDateTime = vi.fn();

    render(
      <DateTimePicker
        aria-label="Starts At"
        defaultValue="2026-12-08T09:00"
        min="2026-12-05"
        onValueChange={onDateTime}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Open date and time picker" }));
    expect(screen.getByRole("button", { name: "December 4, 2026" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "December 10, 2026" }));
    expect(onDateTime).toHaveBeenLastCalledWith("2026-12-10T09:00");

    await user.selectOptions(screen.getByLabelText("Minute"), "30");
    expect(onDateTime).toHaveBeenLastCalledWith("2026-12-10T09:30");

    await user.click(screen.getByRole("button", { name: "Clear date" }));
    expect(onDateTime).toHaveBeenLastCalledWith("");
  });

  it("renders Avatar, Progress, DataTable sorting, keyboard row activation, and Pagination", async () => {
    const user = userEvent.setup();
    const onPageChange = vi.fn();
    const onRowClick = vi.fn();
    const onSortChange = vi.fn();

    render(
      <div>
        <Avatar fallback="WP" />
        <Progress value={60} label="Upload" showValue />
        <DataTable
          data={[
            { id: "1", name: "Beta", price: 200 },
            { id: "2", name: "Alpha", price: 100 },
          ]}
          getRowKey={(r) => r.id}
          onRowClick={onRowClick}
          columns={[
            {
              id: "name",
              header: "Name",
              cell: (r) => r.name,
              sortValue: (r) => r.name,
            },
            {
              id: "price",
              header: "Price",
              cell: (r) => r.price,
            },
          ]}
        />
        <DataTable
          data={[{ id: "s1", name: "Server Row" }]}
          getRowKey={(r) => r.id}
          sort={null}
          onSortChange={onSortChange}
          columns={[
            {
              id: "serverName",
              header: "Server Name",
              cell: (r) => r.name,
              sortable: true,
            },
          ]}
        />
        <Pagination page={1} totalPages={3} onPageChange={onPageChange} />
      </div>,
    );

    expect(screen.getByText("WP")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "60");

    // Sort ascending by Name -> Alpha moves first
    await user.click(screen.getByRole("button", { name: "Name" }));
    const rows = screen.getAllByRole("row");
    expect(rows[1]).toHaveTextContent("Alpha");

    // Keyboard row activation via Enter
    rows[1]!.focus();
    await user.keyboard("{Enter}");
    expect(onRowClick).toHaveBeenCalledWith({ id: "2", name: "Alpha", price: 100 });

    // Controlled server-side sort callback
    await user.click(screen.getByRole("button", { name: "Server Name" }));
    expect(onSortChange).toHaveBeenCalledWith({ id: "serverName", dir: "asc" });

    await user.click(screen.getByRole("button", { name: "2" }));
    expect(onPageChange).toHaveBeenCalledWith(2);
  });

  it("supports server-side Combobox filtering and loading state for large datasets", async () => {
    const user = userEvent.setup();
    const onInputValueChange = vi.fn();
    const onValueChange = vi.fn();

    render(
      <Combobox
        aria-label="Product Variant"
        filterMode="server"
        loading={false}
        onInputValueChange={onInputValueChange}
        onValueChange={onValueChange}
        options={[{ value: "var_1", label: "Essential Tee (Black / M) — TEE-BLK-M" }]}
      />,
    );

    const input = screen.getByRole("combobox", { name: "Product Variant" });
    await user.type(input, "xyz");
    expect(onInputValueChange).toHaveBeenLastCalledWith("xyz");

    // Server mode does not hide server-supplied options even when text doesn't match client-side
    const option = await screen.findByRole("option", {
      name: "Essential Tee (Black / M) — TEE-BLK-M",
    });
    await user.click(option);
    expect(onValueChange).toHaveBeenCalledWith("var_1");
  });

  it("does not render stray text or pagination when DataTable receives pageSize={0}", () => {
    const { container } = render(
      <DataTable
        data={[{ id: "1", name: "Item One" }]}
        columns={[{ id: "name", header: "Name", cell: (row) => row.name }]}
        getRowKey={(row) => row.id}
        pageSize={0}
      />,
    );

    expect(screen.getByText("Item One")).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Pagination" })).not.toBeInTheDocument();
    expect(container.textContent).not.toContain("0");
  });
});
