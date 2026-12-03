// components
import { DataAreaTitle } from "./data-area";
import { PaginatedTable, type PaginatedTableConfig } from "./paginated-table";
// lib
import type { SampleObject } from "../lib/samples.ts";

const sampleTableConfig: PaginatedTableConfig = [
  { id: "accession", title: "Accession" },
  { id: "summary", title: "Summary" },
  { id: "status", title: "Status" },
];

/**
 * Display a paginated table of samples.
 *
 * @param items - Samples to display in the table
 * @param config - Configuration for the table columns
 * @param title - Title to display above the table
 */
export function SampleTablePaginated({
  items,
  totalCount,
  title = "Samples",
}: {
  items: SampleObject[];
  totalCount: number;
  title?: string;
}) {
  return (
    <>
      <DataAreaTitle>{title}</DataAreaTitle>
      <PaginatedTable
        items={items}
        totalItemCount={totalCount}
        currentPage={0}
        config={sampleTableConfig}
        rowProp="accession"
      />
    </>
  );
}
