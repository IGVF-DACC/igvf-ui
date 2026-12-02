// node_modules
import { ReactNode } from "react";

/**
 * An array of these defines the columns in a paginated table.
 *
 * @property id - Unique identifier for the column; often the corresponding property name
 * @property title - Display title for the column
 */
export interface PaginatedTableConfig {
  id: string;
  title: ReactNode | string | number;
}
