// node_modules
import _ from "lodash";
import { useContext } from "react";
// components
import Link from "../link-no-prefetch";
import Modal from "../modal";
import SessionContext from "../session-context";
import SortableGrid, { type SortableGridConfig } from "../sortable-grid";
import Status from "../status";
// lib
import { type FileSetObject } from "../../lib/file-sets";
import { isStringArrayProperty } from "../../lib/general";
// local
import { type CoalescedFileSetsMetadata } from "./types";
// root
import type { CollectionTitles, LabObject } from "../../globals";
import { isStringArray } from "../../lib/types";

/**
 * Columns configuration for the file set sortable grid.
 */
const fileSetColumns: SortableGridConfig<FileSetObject>[] = [
  {
    id: "accession",
    title: "Accession",
    display: ({ source }) => (
      <LinkedAccession item={source} isTargetBlank>
        {source.accession}
      </LinkedAccession>
    ),
  },
  {
    id: "file_set_type",
    title: "File Set Type",
    sorter: (item) => item.file_set_type.toLowerCase(),
  },
  {
    id: "preferred_assay_titles",
    title: "Preferred Assay Titles",
    display: ({ source }) => {
      if (
        "preferred_assay_titles" in source &&
        isStringArrayProperty(source, "preferred_assay_titles")
      ) {
        const uniqueTitles = new Set(source.preferred_assay_titles);
        const sortedTitles = _.sortBy(Array.from(uniqueTitles), [
          (title) => title.toLowerCase(),
        ]);
        return <>{sortedTitles.join(", ")}</>;
      }
      return null;
    },
    hide: (fileSets) =>
      // Hide the Workflows column if no files have workflows nor derived_manually set.
      !fileSets.some(
        (item) =>
          "preferred_assay_titles" in item &&
          isStringArray(item.preferred_assay_titles)
      ),
    isSortable: false,
  },
  {
    id: "summary",
    title: "Summary",
  },
  {
    id: "lab",
    title: "Lab",
    display: ({ source }) => {
      if (source.lab && typeof source.lab === "object") {
        const lab = source.lab as LabObject;
        return <>{lab.title}</>;
      }
      return null;
    },
    sorter: (item) => {
      const lab = item.lab as LabObject | undefined;
      return lab?.title ? lab.title.toLowerCase() : "";
    },
  },
];

/**
 * Display the file sets represented by a coalesced graph node.
 *
 * @param fileSets - File sets represented by the coalesced node
 * @param onClose - Callback to close the modal
 */
export function CoalescedFileSetsModal({
  nodeData,
  onClose,
}: {
  nodeData: CoalescedFileSetsMetadata;
  onClose: () => void;
}) {
  const { fileSets } = nodeData;
  const fileSetObjectType =
    Object.keys(nodeData.fileSetObjectTypeCounts)[0] ?? "File Set";

  const { collectionTitles } = useContext(SessionContext as any) as {
    collectionTitles: CollectionTitles;
  };

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      isBorderHidden
      testid="coalesced-file-sets-modal"
    >
      <Modal.Header onClose={onClose}>
        <div className="flex items-center gap-1">
          {collectionTitles?.[fileSetObjectType] || fileSetObjectType}{" "}
          <div className="inline-block rounded-full bg-zinc-600 px-1.5 text-xs text-white">
            {fileSets.length}
          </div>
        </div>
      </Modal.Header>
      <Modal.Body className="p-0">
        <div className="overflow-hidden">
          <SortableGrid
            data={fileSets}
            columns={fileSetColumns}
            keyProp="@id"
            isGridBorderHidden
            arePagerSideBordersHidden
          />
        </div>
      </Modal.Body>
    </Modal>
  );
}

/**
 * Display a link to the given file set's accession with a type color indicator and an abbreviated
 * status.
 *
 * @param item - Database object to link to and display status for
 * @param status - Status to display instead of the item's own status
 * @param isTargetBlank - True to open the link in a new tab
 * @param className - Additional Tailwind CSS classes for the wrapper div
 */
function LinkedAccession({
  item,
  status = "",
  isTargetBlank = false,
  className = "",
  children,
}: {
  item: FileSetObject;
  status?: string;
  isTargetBlank?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={className}>
      <div className="flex items-center gap-1">
        <Link
          href={item["@id"]}
          className="block"
          {...(isTargetBlank
            ? { target: "_blank", rel: "noopener noreferrer" }
            : {})}
        >
          {children}
        </Link>
        <Status status={status || item.status} isAbbreviated />
      </div>
    </div>
  );
}
