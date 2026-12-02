// lib
import { type DataTableFormat, type Row } from "../../lib/data-table";
// local
import { type PaginatedTableConfig } from "./types";

/**
 * The default number of items per page in a paginated table.
 */
export const DEFAULT_PAGINATED_TABLE_PAGE_SIZE = 10;

/**
 * Convert an array of items into the format expected by the data table component. Every row needs a
 * unique key, which is specified by the `rowProp` parameter or defaults to `@id`.
 *
 * @param items - Array of items to convert to data-table format
 * @param colConfig - Configuration for each column
 * @param rowProp - Property that uniquely identifies the row, or `@id`
 */
export function convertItemsToDataTableFormat<T>(
  items: T[],
  colConfig: PaginatedTableConfig,
  rowProp?: string
): DataTableFormat {
  const rowIdProperty = rowProp || "@id";

  // Generate the header row using the titles from the column configuration.
  const headerRow: Row = {
    id: "header",
    cells: colConfig.map(({ id, title }) => ({
      id,
      content: title,
    })),
    isHeaderRow: true,
  };

  // Generate the data rows using the items and column configuration. Each row gets a unique ID
  // based on the `rowProp`.
  const dataRows = items.map((item) => {
    const itemProperties = item as Record<string, unknown>;
    return {
      id: String(itemProperties[rowIdProperty]),
      cells: colConfig.map(({ id }) => ({
        id,
        content: itemProperties[id] as React.ReactNode,
      })),
    };
  });

  return [headerRow, ...dataRows];
}
