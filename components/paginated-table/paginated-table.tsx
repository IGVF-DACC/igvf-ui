// components
import { DataTable } from "../data-table";
// local
import { type PaginatedTableConfig } from "./types";
import { convertItemsToDataTableFormat } from "./lib";

/**
 * Display a table of data with pagination. Each time the user selects a new page, a request
 * goes to the data provider to fetch the new page of data.
 *
 * Every row needs a unique key, which you specify in `rowProp` which is the name of a required
 * property in each item that can uniquely identify the row. If you don't provide `rowProp`,
 * each item must have an `@id` property that uniquely identifies the row.
 *
 * @param items - Items to display in the table
 * @param config - Configuration for the table columns
 * @param rowProp - Property of each item to use as the row key.
 */
export function PaginatedTable<T>({
  items,
  config,
  rowProp,
}: {
  items: T[];
  config: PaginatedTableConfig[];
  rowProp?: string;
}) {
  if (!Array.isArray(items)) {
    throw new Error("PaginatedTable: The 'items' prop must be an array.");
  }
  if (items.length === 0) {
    return null;
  }

  const dataTableFormat = convertItemsToDataTableFormat(items, config, rowProp);
  return (
    <DataTable
      data={dataTableFormat}
      className="w-full"
      scrollContainerClassName="w-full"
    />
  );
}
