// node_modules
import { ReactNode } from "react";

/**
 * Defines the configuration for a column in a paginated table.
 *
 * @property id - Unique identifier for the column; often the corresponding property name
 * @property title - Display title for the column
 */
export type PaginatedTableColumnConfig = {
  id: string;
  title: ReactNode | string | number;
};

/**
 * Defines the configuration for a paginated table as an array of column configurations.
 */
export type PaginatedTableConfig = PaginatedTableColumnConfig[];
