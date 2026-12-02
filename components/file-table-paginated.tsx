// components
import { DataAreaTitle } from "./data-area";
import { PaginatedTable, type PaginatedTableConfig } from "./paginated-table";
// root
import type { FileObject } from "../globals";

const fileTableConfig: PaginatedTableConfig = [
  { id: "accession", title: "Accession" },
  { id: "file_format", title: "File Format" },
  { id: "status", title: "Status" },
];

/**
 * Display a paginated table of files.
 *
 * @param items - Files to display in the table
 * @param config - Configuration for the table columns
 * @param title - Title to display above the table
 * @param rowProp - Property of each file to use as the row key.
 */
export function FileTablePaginated({
  items,
  title,
  rowProp,
}: {
  items: FileObject[];
  title: string;
  rowProp?: string;
}) {
  return (
    <>
      <DataAreaTitle>{title}</DataAreaTitle>
      <PaginatedTable
        items={items}
        config={fileTableConfig}
        rowProp={rowProp}
      />
    </>
  );
}
