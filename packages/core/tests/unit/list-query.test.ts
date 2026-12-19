import { describe, expect, it } from "vitest";
import { applyListQuery, applyPagination } from "#http/utils";

describe("applyListQuery", () => {
  const rows = [
    { id: "p_1", title: "Pear", quantity: 3 },
    { id: "p_2", title: "Apple", quantity: 12 },
    { id: "p_3", title: "Green Apple", quantity: 6 },
  ];

  it("filters and sorts using the allowlisted field before pagination", () => {
    const result = applyPagination(
      rows,
      { q: "apple", sort: "quantity", direction: "desc", limit: 1, offset: 1 },
      (row) => `${row.title} ${row.id}`,
      { quantity: (row) => row.quantity },
    );

    expect(result).toEqual({
      items: [{ id: "p_3", title: "Green Apple", quantity: 6 }],
      count: 2,
      limit: 1,
      offset: 1,
    });
  });

  it("leaves rows in their original order for an unsupported sort key", () => {
    const sortFields = { title: (row: (typeof rows)[number]) => row.title };

    for (const sort of ["untrusted", "constructor", "__proto__"]) {
      expect(applyListQuery(rows, { sort, direction: "desc" }, { sortFields })).toEqual(rows);
    }
  });

  it("keeps empty sort values last in either direction", () => {
    const values = [
      { id: "missing", value: null },
      { id: "second", value: "b" },
      { id: "first", value: "a" },
    ];
    const sortFields = { value: (row: (typeof values)[number]) => row.value };

    expect(
      applyListQuery(values, { sort: "value", direction: "asc" }, { sortFields }).map(
        (row) => row.id,
      ),
    ).toEqual(["first", "second", "missing"]);
    expect(
      applyListQuery(values, { sort: "value", direction: "desc" }, { sortFields }).map(
        (row) => row.id,
      ),
    ).toEqual(["second", "first", "missing"]);
  });
});
