// components
import { DataTable } from "../data-table";
import Pager, { TablePagerContainer } from "../pager";
import TableCount from "../table-count";
// local
import { type PaginatedTableConfig } from "./types";
import {
  convertItemsToDataTableFormat,
  DEFAULT_PAGINATED_TABLE_PAGE_SIZE,
} from "./lib";

/**
 * Display a table of data with pagination. Each time the user selects a new page, a request
 * goes to the data provider to fetch the new page of data.
 *
 * Every row needs a unique key, which you specify in `rowProp` which is the name of a required
 * property in each item that can uniquely identify the row. If you don't provide `rowProp`,
 * each item must have an `@id` property that uniquely identifies the row.
 *
 * @param items - Items to display in the table
 * @param totalItemCount - Total number of items available across all pages
 * @param currentPage - The current page number (0-indexed)
 * @param config - Configuration for the table columns
 * @param rowProp - Property of each item to use as the row key.
 */
export function PaginatedTable<T>({
  items,
  totalItemCount,
  currentPage,
  config,
  rowProp = "@id",
}: {
  items: T[];
  totalItemCount: number;
  currentPage: number;
  config: PaginatedTableConfig;
  rowProp?: string;
}) {
  if (!Array.isArray(items)) {
    throw new Error("PaginatedTable: The 'items' prop must be an array.");
  }
  if (items.length === 0) {
    return null;
  }

  // Convert the items to the data table format. Only use the first
  // DEFAULT_PAGINATED_TABLE_PAGE_SIZE items. Ignore the rest.
  const cappedItems = items.slice(0, DEFAULT_PAGINATED_TABLE_PAGE_SIZE);
  const dataTableFormat = convertItemsToDataTableFormat(
    cappedItems,
    config,
    rowProp
  );

  // Calculate the total number of pages based on the total item count and page size.
  const totalPages = Math.ceil(
    totalItemCount / DEFAULT_PAGINATED_TABLE_PAGE_SIZE
  );

  return (
    <>
      <TableCount count={totalItemCount} />
      <TablePagerContainer>
        <Pager
          currentPage={currentPage}
          totalPages={totalPages}
          onClick={(page) => {
            console.log("PAGE", page);
          }}
        />
      </TablePagerContainer>
      <DataTable
        data={dataTableFormat}
        className="w-full"
        scrollContainerClassName="w-full"
      />
    </>
  );
}
