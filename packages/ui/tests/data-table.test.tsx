import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DataTable, type DataTableColumn, type DataTableProps, Pagination } from "../src/index.js";

type Row = { id: string; value: string | number };

const toRows = (values: Array<string | number>): Row[] =>
  values.map((value, index) => ({ id: String(index), value }));

function Example({
  column,
  values,
  ...props
}: Partial<DataTableProps<Row>> & {
  column?: Partial<DataTableColumn<Row>>;
  values: Array<string | number>;
}) {
  return (
    <DataTable
      data={toRows(values)}
      getRowKey={(row) => row.id}
      columns={[{ id: "value", header: "Value", cell: (row) => String(row.value), ...column }]}
      {...props}
    />
  );
}

const readCells = () => screen.getAllByRole("cell").map((cell) => cell.textContent);
const sortValue = (row: Row) => row.value;

describe("DataTable sorting", () => {
  it.each([
    ["mixed types", [10, "abc", 2, "abd", 1], ["1", "2", "10", "abc", "abd"]],
    ["mixed case", ["banana", "Cherry", "apple"], ["apple", "banana", "Cherry"]],
  ])("sorts %s consistently", async (_label, values, expected) => {
    const user = userEvent.setup();
    render(<Example values={values} column={{ sortValue }} />);
    const button = screen.getByRole("button", { name: "Value" });

    await user.click(button);
    expect(readCells()).toEqual(expected);
    await user.click(button);
    expect(readCells()).toEqual([...expected].reverse());
    await user.click(button);
    expect(readCells()).toEqual(values.map(String));
  });

  it("keeps empty values last in both directions", async () => {
    const user = userEvent.setup();
    render(<Example values={[3, Number.NaN, 1, ""]} column={{ sortValue }} />);
    const button = screen.getByRole("button", { name: "Value" });

    await user.click(button);
    expect(readCells()).toEqual(["1", "3", "NaN", ""]);
    await user.click(button);
    expect(readCells()).toEqual(["3", "1", "NaN", ""]);
  });

  it("offers no sort control when sorting cannot happen", () => {
    const { rerender } = render(<Example values={["b"]} column={{ sortable: true }} />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByRole("columnheader")).not.toHaveAttribute("aria-sort");

    rerender(<Example values={["b"]} column={{ sortable: false, sortValue }} />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("leaves row order to the caller when sort is controlled", async () => {
    const user = userEvent.setup();
    const onSortChange = vi.fn();
    render(
      <Example
        values={["b", "a"]}
        column={{ sortValue }}
        sort={{ id: "value", dir: "asc" }}
        onSortChange={onSortChange}
      />,
    );

    expect(readCells()).toEqual(["b", "a"]);
    await user.click(screen.getByRole("button", { name: "Value" }));
    expect(onSortChange).toHaveBeenCalledWith({ id: "value", dir: "desc" });
    expect(screen.getByRole("columnheader")).toHaveAttribute("aria-sort", "ascending");
  });
});

describe("DataTable pagination", () => {
  const range = (length: number) => Array.from({ length }, (_, index) => index);

  it("does not jump back to an old page after the data shrinks and grows", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Example values={range(50)} pageSize={10} />);

    await user.click(screen.getByRole("button", { name: "5" }));
    expect(readCells()[0]).toBe("40");
    rerender(<Example values={range(5)} pageSize={10} />);
    rerender(<Example values={range(50)} pageSize={10} />);
    expect(readCells()[0]).toBe("0");
  });

  it("keeps the page while a reload temporarily empties the data", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Example values={range(50)} pageSize={10} />);

    await user.click(screen.getByRole("button", { name: "3" }));
    rerender(<Example values={[]} pageSize={10} loading />);
    rerender(<Example values={range(50)} pageSize={10} />);
    expect(readCells()[0]).toBe("20");
  });

  it.each([0.5, -1, Number.NaN, Number.POSITIVE_INFINITY])(
    "shows every row for page size %s",
    (pageSize) => {
      render(<Example values={range(3)} pageSize={pageSize} />);
      expect(readCells()).toHaveLength(3);
      expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
    },
  );

  it("rounds a fractional page size down", () => {
    render(<Example values={range(5)} pageSize={2.9} />);
    expect(readCells()).toHaveLength(2);
  });

  it("clamps an out-of-range Pagination page", async () => {
    const user = userEvent.setup();
    const onPageChange = vi.fn();
    render(<Pagination page={20} totalPages={10} onPageChange={onPageChange} />);

    expect(screen.getByRole("button", { name: "10" })).toHaveAttribute("aria-current", "page");
    await user.click(screen.getByRole("button", { name: "Previous page" }));
    expect(onPageChange).toHaveBeenCalledWith(9);
  });
});

describe("DataTable row clicks", () => {
  it("ignores clicks on controls inside the row", async () => {
    const user = userEvent.setup();
    const onRowClick = vi.fn();
    render(
      <Example
        values={["a"]}
        onRowClick={onRowClick}
        column={{
          cell: () => (
            <>
              <span>Name</span>
              <button type="button">Edit</button>
            </>
          ),
        }}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Edit" }));
    expect(onRowClick).not.toHaveBeenCalled();
    await user.click(screen.getByText("Name"));
    expect(onRowClick).toHaveBeenCalledTimes(1);
  });
});
