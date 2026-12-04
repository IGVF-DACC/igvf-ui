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
});
