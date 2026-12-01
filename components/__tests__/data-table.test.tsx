import { render, screen } from "@testing-library/react";
import { createCell } from "../../lib/data-table";
import { DataCellWithClasses, DataTable } from "../data-table";

describe("DataTable", () => {
  it.each([
    { isHeaderRow: true, role: "columnheader" },
    { isHeaderRow: false, role: "cell" },
  ])(
    "renders spans only when needed for $role cells",
    ({ isHeaderRow, role }) => {
      render(
        <DataTable
          data={[
            {
              id: "row",
              isHeaderRow,
              cells: [
                {
                  id: "spanning",
                  content: "Spanning cell",
                  colSpan: 2,
                  childRows: [
                    { id: "first", cells: [{ id: "first", content: "First" }] },
                    {
                      id: "second",
                      cells: [{ id: "second", content: "Second" }],
                    },
                  ],
                },
              ],
            },
          ]}
        />
      );

      const spanningCell = screen.getByRole(role, { name: "Spanning cell" });
      expect(spanningCell).toHaveAttribute("rowspan", "2");
      expect(spanningCell).toHaveAttribute("colspan", "2");
      for (const name of ["First", "Second"]) {
        const cell = screen.getByRole(role, { name });
        expect(cell).not.toHaveAttribute("rowspan");
        expect(cell).not.toHaveAttribute("colspan");
      }
    }
  );

  it("renders a custom cell with its content and supplied props", () => {
    render(
      <DataTable
        data={[
          {
            id: "row",
            cells: [
              createCell({
                id: "custom",
                component: DataCellWithClasses,
                componentProps: { className: "font-semibold" },
                content: "Custom content",
              }),
            ],
          },
        ]}
      />
    );

    expect(screen.getByRole("cell", { name: "Custom content" })).toHaveClass(
      "font-semibold"
    );
  });

  it("renders column headers, body headers, and spanning data cells", () => {
    render(
      <DataTable
        data={[
          {
            id: "head",
            isHeaderRow: true,
            cells: [
              { id: "name", content: "Sample" },
              { id: "columns", content: "Measurements", colSpan: 4 },
            ],
          },
          {
            id: "body",
            cells: [
              {
                id: "sample",
                content: "Sample A",
                isHeaderCell: true,
                colSpan: 2,
                childRows: [
                  {
                    id: "first",
                    cells: [
                      {
                        id: "grouped",
                        content: "Grouped value",
                        colSpan: 2,
                        childRows: [
                          {
                            id: "detail-a",
                            cells: [{ id: "a", content: "10" }],
                          },
                          {
                            id: "detail-b",
                            cells: [{ id: "b", content: "20" }],
                          },
                        ],
                      },
                    ],
                  },
                  { id: "second", cells: [{ id: "plain", content: "30" }] },
                ],
              },
            ],
          },
        ]}
      />
    );

    const columns = screen.getByRole("columnheader", { name: "Measurements" });
    expect(columns.closest("thead")).toBeInTheDocument();
    expect(columns).toHaveAttribute("colspan", "4");
    expect(
      screen.getByRole("columnheader", { name: "Sample" })
    ).not.toHaveAttribute("colspan");
    const sample = screen.getByRole("columnheader", { name: "Sample A" });
    expect(sample.closest("tbody")).toBeInTheDocument();
    expect(sample).toHaveAttribute("rowspan", "3");
    expect(sample).toHaveAttribute("colspan", "2");
    const grouped = screen.getByRole("cell", { name: "Grouped value" });
    expect(grouped).toHaveAttribute("rowspan", "2");
    expect(grouped).toHaveAttribute("colspan", "2");
    const plain = screen.getByRole("cell", { name: "30" });
    expect(plain).not.toHaveAttribute("rowspan");
    expect(plain).not.toHaveAttribute("colspan");
  });

  it("renders custom cell classes alongside the base cell styles", () => {
    render(
      <DataTable
        data={[
          {
            id: "row",
            cells: [
              createCell({
                id: "value",
                component: DataCellWithClasses,
                componentProps: { className: "font-semibold" },
                content: "Custom value",
              }),
            ],
          },
        ]}
      />
    );

    expect(screen.getByRole("cell", { name: "Custom value" })).toHaveClass(
      "border-panel",
      "p-2",
      "font-semibold"
    );
  });
});
