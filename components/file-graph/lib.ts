// node_modules
import type { ElkNode, ElkExtendedEdge } from "elkjs/lib/elk-api";
import _ from "lodash";
import XXH from "xxhashjs";
import { type Edge, type Node, type Rect } from "@xyflow/react";
// lib
import { colorVariableToColorHex } from "../../lib/color";
import { type FileSetObject } from "../../lib/file-sets";
import { pathToId } from "../../lib/general";
import { type QualityMetricObject } from "../../lib/quality-metric";
import {
  isDatabaseObjectArrayOfType,
  pathsFromDatabaseObjects,
} from "../../lib/database-object";
import { isEmbedded } from "../../lib/types";
// local
import { groupingPipelineRunner, type GroupNodeMap } from "./grouping-pipeline";
import {
  fileSetTypeColorMap,
  fileTypeColorMap,
  groupTypeColorMap,
  isFileSetNodeMetadata,
  isGroupNodeMetadata,
  NODE_KINDS,
  type ColorMapSpec,
  type ElkNodeEx,
  type FileMetadata,
  type FileSetMetadata,
  type FileSetNode,
  type FileSetStats,
  type NodeMetadata,
} from "./types";
// root
import { FileObject } from "../../globals";

/**
 * Width of a node in the graph in pixels.
 */
export const NODE_WIDTH = 156;

/**
 * Height of a node in the graph in pixels.
 */
export const NODE_HEIGHT = 60;

/** Maximum number of characters shown in a coalesced file-set label. */
export const COALESCED_NODE_LABEL_LENGTH = 40;

/** Width in pixels for a coalesced label, count badge, and side padding. */
export const COALESCED_NODE_WIDTH = 213;

/** Back-to-front offsets for the three layers of a coalesced node. */
export const COALESCED_NODE_LAYER_OFFSETS = [0, 4, 8] as const;
export const COALESCED_NODE_STACK_INSET = COALESCED_NODE_LAYER_OFFSETS[2];

/**
 * Maximum number of characters to display in one line of a node label.
 */
export const MAX_LINE_LENGTH = 24;

/**
 * xxhashjs seed for hashing strings; generated randomly.
 */
const HASH_SEED = 0xe8c0f852;

/**
 * Padding (in pixels) added around SVG export content for visual spacing.
 */
const SVG_CONTENT_PADDING = 10;

/**
 * Thresholds for determining if a graph is too complex based on node count, edge count,
 * edge-to-node ratio, and maximum node degree.
 */
const NODE_COUNT_THRESHOLD = 60;
const EDGE_COUNT_THRESHOLD = 120;
const EDGE_TO_NODE_RATIO_THRESHOLD = 3;
const MAX_DEGREE_THRESHOLD = 60;

/**
 * Minimum number of file set nodes required to create a coalesced file-set node.
 */
const MIN_COALESCED_FILE_SETS = 40;

/**
 * Resolve rendered node dimensions so exported geometry matches the browser rendering.
 *
 * @param nodeElement - The HTML element of the node to get dimensions for
 * @param fallbackWidth - Fallback width to use if rendered dimensions resolve to 0
 * @param fallbackHeight - Fallback height to use if rendered dimensions resolve to 0
 * @return Object containing the resolved width and height for the node
 */
function getRenderedNodeSize(
  nodeElement: HTMLElement,
  fallbackWidth: number,
  fallbackHeight: number
): { width: number; height: number } {
  // Try to get dimensions from the node's inline styles first, as these are most likely to reflect
  // the actual rendered size.
  const styleWidth = parseFloat(nodeElement.style?.width || "");
  const styleHeight = parseFloat(nodeElement.style?.height || "");
  if (styleWidth && styleHeight) {
    return { width: styleWidth, height: styleHeight };
  }

  // If inline styles don't provide valid dimensions, try to get computed styles. This is a more
  // expensive operation, but it can capture dimensions set by CSS classes.
  if (nodeElement instanceof Element) {
    const computedStyle = getComputedStyle(nodeElement);
    const computedWidth = parseFloat(computedStyle.width) || 0;
    const computedHeight = parseFloat(computedStyle.height) || 0;
    if (computedWidth && computedHeight) {
      return { width: computedWidth, height: computedHeight };
    }
  }

  // If computed styles don't provide valid dimensions, use the bounding client rect. This is a
  // last resort because it can be affected by transforms.
  const rect = nodeElement.getBoundingClientRect();
  if (rect.width && rect.height) {
    return { width: rect.width, height: rect.height };
  }

  return { width: fallbackWidth, height: fallbackHeight };
}

/**
 * Static root node of ELK graph.
 */
const rootElkNode: ElkNodeEx = {
  id: "root",
  layoutOptions: {
    "org.eclipse.elk.algorithm": "layered",
    "org.eclipse.elk.layered.edgeRouting": "POLYLINE",
    "org.eclipse.elk.direction": "RIGHT",
    "org.eclipse.elk.layered.hierarchyHandling": "INCLUDE_CHILDREN",
    "org.eclipse.elk.layered.nodePlacement.favorStraightEdges": "false",
    "org.eclipse.elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
    "org.eclipse.elk.layered.crossingMinimization.semiInteractive": "true",
    "org.eclipse.elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX",
    "org.eclipse.elk.padding": "[top=4,left=4,bottom=4,right=4]",
    "org.eclipse.elk.layered.spacing.nodeNodeBetweenLayers": "100",
    "org.eclipse.elk.spacing.componentComponent": "30",
    "org.eclipse.elk.spacing.nodeNode": "30",
    "org.eclipse.elk.layered.spacing.edgeNode": "50",
  },
  children: [],
  edges: [],
};

/**
 * Remove files that would appear as isolated nodes in the graph (no connections to other files).
 *
 * A file is kept if it either:
 * - derives from other files (has incoming edges - is a target)
 * - other files derive from it (has outgoing edges - is a source)
 *
 * @param nativeFiles - Native file objects to filter
 * @param externalFiles - External derived-from file objects used in the graph
 * @returns Native file objects that have connections to other files in the graph
 */
export function trimIsolatedFiles(
  nativeFiles: FileObject[],
  externalFiles: FileObject[]
): FileObject[] {
  // Create a set of all available file paths to help make sure derived-from files have actually
  // loaded.
  const allFilePaths = new Set([
    ...nativeFiles.map((file) => file["@id"]),
    ...externalFiles.map((file) => file["@id"]),
  ]);

  // Collect incoming and outgoing edges for every native file.
  const filesWithOutgoingEdges = new Set<string>();
  const filesWithIncomingEdges = new Set<string>();
  nativeFiles.forEach((file) => {
    // Get all derived_from paths for files that have loaded.
    const loadedDerivedFromPaths = pathsFromDatabaseObjects(
      file.derived_from
    ).filter((path) => allFilePaths.has(path));

    // This file has incoming edges if it derives from loaded files.
    if (loadedDerivedFromPaths.length > 0) {
      filesWithIncomingEdges.add(file["@id"]);
    }

    // The files this file derives from have outgoing edges.
    loadedDerivedFromPaths.forEach((path) => {
      filesWithOutgoingEdges.add(path);
    });
  });

  // Filter out files that have no incoming nor outgoing edges.
  return nativeFiles.filter(
    (file) =>
      filesWithOutgoingEdges.has(file["@id"]) ||
      filesWithIncomingEdges.has(file["@id"])
  );
}

/**
 * Generate the list of files to include in the graph. This involves:
 * - Filtering out `derived_from` files not included in `files`.
 * - Trimming isolated files that have no connections to other files in the graph
 *
 * @param files - Files from which to calculate files to include in the graph
 * @param availableDerivedFromFiles - All files that files in the graph derive from
 * @returns Files to include in the graph
 */
export function generateIncludedFiles(
  files: FileObject[],
  availableDerivedFromFiles: FileObject[]
): FileObject[] {
  // Create a set of paths of files that are available to be included in the graph. Any files
  // unavailable because of incomplete indexing or access privileges do not get included.
  const availableFilePaths = new Set([
    ...files.map((file) => file["@id"]),
    ...availableDerivedFromFiles.map((file) => file["@id"]),
  ]);

  // Copy the files but with unavailable files filtered out of their `derived_from` arrays.
  const filesWithFilteredDerived = files.map((file) => ({
    ...file,
    derived_from: pathsFromDatabaseObjects(file.derived_from).filter((path) =>
      availableFilePaths.has(path)
    ),
  }));

  // Only consider native files that derive from other files or that other files derive from.
  return trimIsolatedFiles(filesWithFilteredDerived, availableDerivedFromFiles);
}

/**
 * Count the file sets represented in `nodes` by their object type (`@type[0]`).
 *
 * @param nodes - All nodes in the graph after trimming isolated nodes
 * @returns Object with file-set object types as keys and their counts as values
 */
export function collectRelevantFileSetStats(
  nodes: Node<NodeMetadata>[]
): FileSetStats {
  const counts = new Map<string, number>();
  for (const { data } of nodes) {
    if (isFileSetNodeMetadata(data)) {
      const objectType = data.fileSet["@type"][0];
      counts.set(objectType, (counts.get(objectType) ?? 0) + 1);
    } else if (data.kind === NODE_KINDS.COALESCED_FILESETS) {
      for (const [objectType, count] of Object.entries(
        data.fileSetObjectTypeCounts
      )) {
        counts.set(objectType, (counts.get(objectType) ?? 0) + count);
      }
    }
  }

  return Object.fromEntries(counts);
}

/**
 * Find all external files that the given native files derive from.
 *
 * @param externalFiles - List of all external files
 * @param nativeFiles - List of all native files
 * @returns External files that native files derive from (appear in derived_from arrays)
 */
function findUsedExternalFiles(
  externalFiles: FileObject[],
  nativeFiles: FileObject[]
): FileObject[] {
  const derivedFromFilePaths = new Set(
    nativeFiles.flatMap((file) => pathsFromDatabaseObjects(file.derived_from))
  );
  return externalFiles.filter((file) => derivedFromFilePaths.has(file["@id"]));
}

/**
 * Get the upstream files for a given file, split into native upstream files and external upstream
 * files. "Native" here means files that are included in the current file set. "External" means
 * files that are included in some other file set.
 *
 * @param file - File to get upstream files for
 * @param nativeFiles - All native upstream files
 * @param externalFiles - All external upstream files
 * @returns result - Upstream files categorized by type
 * @returns result.upstreamNativeFiles - Files from the current file set that this file derives from
 * @returns result.upstreamExternalFiles - Files from other file sets that this file derives from
 */
function getUpstreamFiles(
  file: FileObject,
  nativeFiles: FileObject[],
  externalFiles: FileObject[]
): { upstreamNativeFiles: FileObject[]; upstreamExternalFiles: FileObject[] } {
  const allDerivedFromPaths = pathsFromDatabaseObjects(file.derived_from);
  const nativeFilePaths = new Set(
    nativeFiles.map((nativeFile) => nativeFile["@id"])
  );

  // Split the derived-from file paths into native and external file paths.
  const { nativePaths = [], externalPaths = [] } = _.groupBy(
    allDerivedFromPaths,
    (filePath) =>
      nativeFilePaths.has(filePath) ? "nativePaths" : "externalPaths"
  );

  // Map the native and external file paths into the corresponding file objects.
  const upstreamNativeFiles = nativePaths
    .map((path) => nativeFiles.find((file) => file["@id"] === path))
    .filter(Boolean);
  const upstreamExternalFiles = externalPaths
    .map((path) => externalFiles.find((file) => file["@id"] === path))
    .filter(Boolean);

  return {
    upstreamNativeFiles,
    upstreamExternalFiles,
  };
}

/**
 * Generate a unique ID for a file-set node based on its path and associated files. Multiple nodes
 * can represent the same file set but different subsets of files, depending on which native files
 * derive from them. To distinguish these cases, this function encodes the set of file IDs into a
 * hash, appended to the file-set accession, ensuring each file-set node ID is unique even if
 * multiple represent the same file set but with different external files.
 *
 * @param fileSet - File-set object we need an ID for
 * @param files - List of external files for this file-set node
 * @returns A unique ID for the file-set node
 */
function generateFileSetNodeId(
  fileSetPath: string,
  files: FileObject[]
): string {
  const combinedFilePaths = files
    .map((file) => file["@id"])
    .sort()
    .join("");
  const hash = XXH.h32(combinedFilePaths, HASH_SEED).toString(16);
  return `${pathToId(fileSetPath)}-${hash}`;
}

type FileElkNode = ElkNodeEx & { metadata: FileMetadata };

/**
 * Generate ELK file nodes for the graph.
 *
 * @param nativeFiles - List of native files
 * @param externalFiles - List of external files
 * @param referenceFiles - List of reference files
 * @param qualityMetrics - Quality metric objects for all files
 * @returns List of native file nodes
 */
function generateFileNodes(
  nativeFiles: FileObject[],
  externalFiles: FileObject[],
  referenceFiles: FileObject[],
  qualityMetrics: QualityMetricObject[]
): FileElkNode[] {
  return nativeFiles.map((nativeFile) => {
    // Get the native and external files that the current file derives from.
    const { upstreamNativeFiles, upstreamExternalFiles } = getUpstreamFiles(
      nativeFile,
      nativeFiles,
      externalFiles
    );

    // Get all quality metric objects associated with the current file.
    const fileQualityMetrics = qualityMetrics.filter((metric) =>
      pathsFromDatabaseObjects(metric.quality_metric_of).includes(
        nativeFile["@id"]
      )
    );

    // Get all reference-file objects associated with the current file.
    const nativeReferenceFilePaths = pathsFromDatabaseObjects(
      nativeFile.reference_files
    );
    const fileReferenceFiles = referenceFiles.filter((referenceFile) =>
      nativeReferenceFilePaths.includes(referenceFile["@id"])
    );

    // Initialize the node data for the native file.
    return {
      id: nativeFile["@id"],
      width: NODE_WIDTH,
      height: NODE_HEIGHT,
      metadata: {
        kind: NODE_KINDS.FILE,
        file: nativeFile,
        upstreamNativeFiles,
        upstreamExternalFiles,
        upstreamFileSetNodes: [],
        referenceFiles: fileReferenceFiles,
        qualityMetrics: fileQualityMetrics,
      } satisfies FileMetadata,
    } satisfies ElkNodeEx;
  });
}

/**
 * Generate ELK file-set nodes for the graph.
 *
 * @param fileNodes - Previously generated file nodes
 * @param fileFileSets - File-set objects to add to file-set node metadata
 * @returns File-set nodes to add to the ELK graph
 */
function generateFileSetNodes(
  fileNodes: FileElkNode[],
  fileFileSets: FileSetObject[]
): ElkNodeEx[] {
  // Map a file-set path to its file-set object for easy lookup.
  const fileSetMap = new Map(
    fileFileSets.map((fileFileSet) => [fileFileSet["@id"], fileFileSet])
  );

  // This map accumulates file-set nodes to return as a function result. It uses the calculated
  // file-set node ID to map to the corresponding ElkNodeEx value.
  const fileSetNodes = new Map<string, FileSetNode>();

  // Each file node serves as a basis for generating its upstream file-set nodes.
  fileNodes.forEach((fileNode) => {
    const fileNodeMetadata = fileNode.metadata;
    const upstreamExternalFiles = fileNodeMetadata.upstreamExternalFiles;

    // Easy look-up table for each added file-set node ID.
    const addedFileSetNodeIds = new Set<string>();

    // Group external files the current file node derives from by their file set's path. We'll
    // generate one file-set node for each group.
    const externalFilesByFileSet = _.groupBy(
      upstreamExternalFiles,
      (externalFile) =>
        isEmbedded(externalFile.file_set)
          ? externalFile.file_set["@id"]
          : externalFile.file_set
    );

    // Process file-set nodes for each file set group, with each group representing a unique
    // combination of a file set and its external files (external to the viewed file set).
    Object.entries(externalFilesByFileSet).forEach(
      ([fileSetPath, externalFiles]) => {
        const fileSet = fileSetMap.get(fileSetPath);
        if (!fileSet) {
          return;
        }

        // Find an already-added file-set node with a matching path and combination of external
        // files. Do this through the file-set node ID which combines the file-set path and all the
        // external files' IDs combined into a single hash. Use the hash for lookup here, and they
        // become the ELK node IDs for file-set nodes in the graph.
        const fileSetNodeId = generateFileSetNodeId(fileSetPath, externalFiles);
        let fileSetNode = fileSetNodes.get(fileSetNodeId);

        if (!fileSetNode) {
          // A file-set node with the same combination of external files doesn't already exist.
          // Create a new file-set node and add it to the accumulating list of file-set nodes.
          fileSetNode = {
            id: fileSetNodeId,
            width: NODE_WIDTH,
            height: NODE_HEIGHT,
            metadata: {
              kind: NODE_KINDS.FILESET,
              fileSet,
              externalFiles,
              downstreamFiles: [fileNode.metadata.file],
            } satisfies FileSetMetadata,
          };
          fileSetNodes.set(fileSetNodeId, fileSetNode);
        } else if (isFileSetNodeMetadata(fileSetNode.metadata)) {
          // The file-set node already exists; add this file to its downstream files if not already
          // present.
          const existingFiles = fileSetNode.metadata.downstreamFiles;
          if (
            !existingFiles.some(
              (f) => f["@id"] === fileNode.metadata.file["@id"]
            )
          ) {
            existingFiles.push(fileNode.metadata.file);
          }
        }

        // Update the current file node's upstream file-set nodes with this new or updated file-set
        // node.
        if (!addedFileSetNodeIds.has(fileSetNode.id)) {
          fileNodeMetadata.upstreamFileSetNodes.push(fileSetNode);
          addedFileSetNodeIds.add(fileSetNode.id);
        }
      }
    );
  });

  // The file set nodes are accumulated in a flat map at this stage. Convert them to an array of
  // ELK nodes and run them through the grouping pipeline.
  const pipelineOutput = groupingPipelineRunner([...fileSetNodes.values()]);

  // Convert the groups into a form we can include in the ELK graph, and append the ungrouped nodes
  // for rendering as individual nodes.
  const groupedFileSetNodes = convertGroupsToElkNodes(pipelineOutput.groups);
  return [
    ...groupedFileSetNodes,
    ...coalesceFileSetNodes(pipelineOutput.remainingNodes, fileNodes),
  ];
}

/**
 * Replace large groups of ungrouped file sets that feed the same single file.
 *
 * @param ungroupedNodes - Ungrouped file-set nodes to evaluate for coalescing
 * @param fileNodes - All file nodes in the graph
 * @returns Array of ELK nodes with coalesced file-set nodes included
 */
function coalesceFileSetNodes(
  ungroupedNodes: FileSetNode[],
  fileNodes: FileElkNode[]
): ElkNodeEx[] {
  // Group candidate file-set nodes by their file-set type and downstream file ID combination.
  const candidates = new Map<string, FileSetNode[]>();
  for (const node of ungroupedNodes) {
    const { downstreamFiles, fileSet } = node.metadata;

    // Skip nodes that do not have exactly one downstream file or lack a defined file-set type.
    if (downstreamFiles.length !== 1 || !fileSet.file_set_type) {
      continue;
    }

    // Build a key based on the file-set type and the single downstream file ID.
    const key = JSON.stringify([
      fileSet.file_set_type,
      downstreamFiles[0]["@id"],
    ]);

    // Get the existing members of the coalescing group, or initialize a new coalescing group if
    // none exist. Add the current node to the coalescing group and update the map of coalescing
    // group keys to include this coalescing group.
    const members = candidates.get(key) ?? [];
    members.push(node);
    candidates.set(key, members);
  }

  // Create coalesced nodes for each group of candidate file-set nodes that meet the minimum size
  // requirement.
  const replacements = new Map<string, ElkNodeEx>();
  const coalescedNodes: ElkNodeEx[] = [];
  for (const [key, members] of candidates) {
    if (members.length < MIN_COALESCED_FILE_SETS) {
      continue;
    }
    const fileSets = members.map((node) => node.metadata.fileSet);
    const coalescedNode: ElkNodeEx = {
      id: `coalesced-filesets-${encodeURIComponent(key)}`,
      width: COALESCED_NODE_WIDTH,
      height: NODE_HEIGHT,
      metadata: {
        kind: NODE_KINDS.COALESCED_FILESETS,
        fileSetObjectTypeCounts: _.countBy(
          fileSets,
          (fileSet) => fileSet["@type"][0]
        ),
        fileSetTypeCounts: _.countBy(fileSets, "file_set_type"),
        fileSets,
      },
    };
    coalescedNodes.push(coalescedNode);

    // Record the replacement of each original node with the coalesced node.
    members.forEach((node) => replacements.set(node.id, coalescedNode));
  }

  // If no replacements were made, return the original non-coalesced nodes.
  if (replacements.size === 0) {
    return ungroupedNodes;
  }

  // Edge generation uses these references. Deduplicate each replacement to draw one edge.
  for (const { metadata } of fileNodes) {
    metadata.upstreamFileSetNodes = [
      ...new Set(
        metadata.upstreamFileSetNodes.map(
          (node) => replacements.get(node.id) ?? node
        )
      ),
    ];
  }

  // Return the final list of nodes, replacing coalesced nodes and filtering out originals that were
  // coalesced.
  return [
    ...ungroupedNodes.filter((node) => !replacements.has(node.id)),
    ...coalescedNodes,
  ];
}

/**
 * Convert grouped file-set nodes into ELK group nodes.
 *
 * @param groups - Mapping of group IDs to grouped file-set nodes
 * @returns Group ELK nodes ready for inclusion in graph children
 */
export function convertGroupsToElkNodes(groups: GroupNodeMap): ElkNodeEx[] {
  const elkNodes: ElkNodeEx[] = [];

  for (const [groupId, group] of groups) {
    const targetFileIdSet = group.reduce((ids, node) => {
      const metadata = node.metadata;
      if (metadata && isFileSetNodeMetadata(metadata)) {
        metadata.downstreamFiles.forEach((file) => ids.add(file["@id"]));
      }
      return ids;
    }, new Set<string>());

    const groupNode: ElkNodeEx = {
      id: groupId,
      children: group,
      metadata: {
        kind: NODE_KINDS.GROUP,
        targetFileIds: [...targetFileIdSet],
      },
    };
    elkNodes.push(groupNode);
  }

  return elkNodes;
}

/**
 * Generate edges between file and file-set nodes based on their relationships described by every
 * node's metadata.
 *
 * @param fileNodes - File nodes to generate incoming edges for
 * @param groupedFileSetNodeIds - IDs of file-set nodes represented by group edges
 * @returns Edges connecting the file nodes
 */
function generateEdges(
  fileNodes: FileElkNode[],
  groupedFileSetNodeIds: Set<string>
): ElkExtendedEdge[] {
  const edges: ElkExtendedEdge[] = [];
  fileNodes.forEach((fileNode) => {
    const fileNodeMetadata = fileNode.metadata;

    // Create edges from upstream native files to this file.
    fileNodeMetadata.upstreamNativeFiles.forEach((nativeFile) => {
      edges.push({
        id: `${pathToId(nativeFile["@id"])}-${fileNode.id}`,
        sources: [nativeFile["@id"]],
        targets: [fileNode.id],
      });
    });

    // Create edges from upstream file set nodes to this file. Grouped file-set nodes are
    // represented by a single edge from their containing group.
    fileNodeMetadata.upstreamFileSetNodes.forEach((fileSetNode) => {
      if (!groupedFileSetNodeIds.has(fileSetNode.id)) {
        edges.push({
          id: `${fileSetNode.id}-${fileNode.id}`,
          sources: [fileSetNode.id],
          targets: [fileNode.id],
        });
      }
    });
  });
  return edges;
}

/**
 * Generate edges between group nodes and files that derive from files in the group's file sets.
 * These replace the individual edges from each grouped file-set node to the same downstream files.
 *
 * @param fileSetNodes - All file-set and file-set group nodes in the graph
 * @returns ELK edge objects representing edges from group nodes to file nodes
 */
export function generateGroupEdges(
  fileSetNodes: ElkNodeEx[]
): ElkExtendedEdge[] {
  const edges: ElkExtendedEdge[] = [];
  fileSetNodes.forEach((fileSetNode) => {
    const groupMetadata = isGroupNodeMetadata(fileSetNode.metadata)
      ? fileSetNode.metadata
      : null;

    // Create edges from group nodes to file nodes.
    if (groupMetadata) {
      groupMetadata.targetFileIds.forEach((targetFileId) => {
        edges.push({
          id: `group-${fileSetNode.id}-${targetFileId}`,
          sources: [fileSetNode.id],
          targets: [targetFileId],
        });
      });
    }
  });
  return edges;
}

/**
 * Generate ELK-compatible data from a list of files using their `derived_from` property.
 * `nativeFiles` has already had its isolated files trimmed.
 *
 * @param nativeFiles - Files belonging to the file set the user currently views
 * @param externalFiles - Files in other file sets that `nativeFiles` derive from
 * @param fileFileSets - File sets that the `files` and `derivedFromFiles` belong to
 * @param referenceFiles - Files that are referenced by `nativeFiles`
 * @param qualityMetrics - Quality metric objects for all files in the file graph
 * @returns ELK graph data with nodes and edges, or null if no graph can be generated
 */
export function generateGraphData(
  nativeFiles: FileObject[],
  externalFiles: FileObject[],
  fileFileSets: FileSetObject[],
  referenceFiles: FileObject[],
  qualityMetrics: QualityMetricObject[]
): ElkNodeEx | null {
  if (nativeFiles.length > 0) {
    // Generate a list of external file objects that nativeFiles derives from. These don't appear in
    // the graph -- the file sets they belong to do.
    const usedExternalFiles = findUsedExternalFiles(externalFiles, nativeFiles);

    // Generate the graph node data for the native files and file sets (including file-set groups).
    const fileNodes = generateFileNodes(
      nativeFiles,
      usedExternalFiles,
      referenceFiles,
      qualityMetrics
    );
    const fileSetNodes = generateFileSetNodes(fileNodes, fileFileSets);

    // Generate the graph edges between file nodes and ungrouped file-set nodes. Grouped file-set
    // nodes instead share one edge per downstream file from their containing group.
    const groupedFileSetNodeIds = new Set(
      fileSetNodes.flatMap((node) =>
        isGroupNodeMetadata(node.metadata)
          ? node.children!.map((child) => child.id)
          : []
      )
    );
    const edges = generateEdges(fileNodes, groupedFileSetNodeIds);
    const groupEdges = generateGroupEdges(fileSetNodes);

    // Add nodes and edges to a copy of the static root node.
    return {
      ...rootElkNode,
      children: [...fileNodes, ...fileSetNodes],
      edges: [...edges, ...groupEdges],
    } as ElkNode;
  }

  // No nodes available for graphing.
  return null;
}

/**
 * Find the quality metrics for a file from the list of quality metrics for all files in the file
 * graph.

 * @param file - The file object to get the quality metrics for
 * @param qualityMetrics - Full quality metrics objects for all files in the file set
 * @returns Objects from `qualityMetrics` that are associated with `file`
 */
export function getFileMetrics(
  file: FileObject,
  qualityMetrics: QualityMetricObject[]
): QualityMetricObject[] {
  const fileMetricPaths = (
    file.quality_metrics?.length > 0 ? file.quality_metrics : []
  ) as string[];
  return qualityMetrics.filter((metric) =>
    fileMetricPaths.includes(metric["@id"])
  );
}

/**
 * Converts ELK nodes to React Flow nodes. As this can involve multiple levels of hierarchy, the
 * `parentId` parameter is used to maintain the correct parent-child relationships. This uses
 * recursion to process all child nodes, returning them as a flat array with group nodes positioned
 * before their children.
 *
 * @param elkNodes - Nodes from the `children` property of an ELK object
 * @param parentId - ID of the parent node if `elkNodes` are children of a node
 * @returns Array of React Flow nodes ready to pass to <ReactFlow />
 */
export function elkToReactFlowNodes(
  elkNodes: ElkNodeEx[],
  parentId = ""
): Node<NodeMetadata>[] {
  const rfNodes: Node<NodeMetadata>[] = [];
  elkNodes.forEach((elkNode) => {
    if (isGroupNodeMetadata(elkNode.metadata)) {
      const groupNode: Node<NodeMetadata> = {
        id: elkNode.id!,
        type: elkNode.metadata.kind,
        data: elkNode.metadata,
        position: { x: elkNode.x, y: elkNode.y },
        width: elkNode.width,
        height: elkNode.height,
        style: { width: elkNode.width, height: elkNode.height },
        draggable: false,
        selectable: false,
      };
      rfNodes.push(groupNode);

      // Add the group node's children to the cumulative array, recursively processing them to
      // maintain correct parent-child relationships.
      if (elkNode.children) {
        const childNodes = elkToReactFlowNodes(elkNode.children, elkNode.id!);
        rfNodes.push(...childNodes);
      }
    } else {
      const elkNodeMetadata = elkNode.metadata;

      // Generate a React Flow node and add it to the cumulative array.
      const rfNode: Node<NodeMetadata> = {
        id: elkNode.id,
        type: elkNodeMetadata.kind,
        data: elkNode.metadata,
        position: { x: elkNode.x, y: elkNode.y },
        width: elkNode.width,
        height: elkNode.height,
        style: { width: elkNode.width, height: elkNode.height },
        draggable: false,
        selectable: false,
        ...(parentId ? { parentId } : {}),
      };
      rfNodes.push(rfNode);

      // If the node has children, recursively process them and add them to the cumulative array.
      if (elkNode.children) {
        const childNodes = elkToReactFlowNodes(elkNode.children, elkNode.id);
        rfNodes.push(...childNodes);
      }
    }
  });
  return rfNodes;
}

/**
 * Converts ELK edges to React Flow edges. This is mostly a simple mapping.
 *
 * @param elkNodes - Nodes from the `children` property of an ELK object
 * @returns Array of React Flow edges ready to pass to <ReactFlow />
 */
function elkToReactFlowEdges(elkNodes: ElkNode) {
  const rfEdges: Edge[] = [];
  elkNodes.edges.forEach((edge) => {
    const rfEdge: Edge = {
      id: edge.id,
      source: edge.sources[0],
      target: edge.targets[0],
    };
    rfEdges.push(rfEdge);
  });
  return rfEdges;
}

/**
 * Converts an ELK graph to React Flow format. You can pass the `nodes` and `edges` directly to
 * <ReactFlow /> to render the graph.
 *
 * @param elkGraph - The ELK graph to convert
 * @returns An object containing the converted nodes and edges
 */
export function elkToReactFlow(elkGraph: ElkNodeEx): {
  nodes: Node<NodeMetadata>[];
  edges: Edge[];
} {
  const nodes = elkToReactFlowNodes(elkGraph.children || []);
  const edges = elkToReactFlowEdges(elkGraph);
  return { nodes, edges };
}

/**
 * Counts the number of file nodes in the graph.
 *
 * @param nodes - Array of React Flow nodes
 * @returns Number of file nodes
 */
export function countFileNodes(nodes: Node<NodeMetadata>[]): number {
  return nodes.filter((node) => node.data.kind === NODE_KINDS.FILE).length;
}

/**
 * Generate SVG content for the current file graph that can then be downloaded. This function must
 * run in the browser after ReactFlow has rendered the graph DOM. It queries the rendered elements
 * to extract SVG content.
 *
 * @param graphId - ID of the graph container element in case we have multiple graphs on the page
 * @param graphBounds - Bounds of the graph, used to determine SVG dimensions
 * @returns SVG content as a string that can be downloaded
 */
export function generateSVGContent(
  graphId: string,
  graphBounds: Rect
): string | undefined {
  // Get ReactFlow's rendered SVG elements within the specified container.
  const graphContainer = document.getElementById(graphId);
  const reactFlowRenderer = graphContainer?.querySelector(
    ".react-flow__renderer"
  );

  if (!reactFlowRenderer) {
    console.error("ReactFlow renderer not found for graphId:", graphId);
    return;
  }

  // Generate SVG header with calculated dimensions and viewBox starting at negative padding.
  const viewBoxWidth = graphBounds.width + SVG_CONTENT_PADDING * 2;
  const viewBoxHeight = graphBounds.height + SVG_CONTENT_PADDING * 2;
  const svgHeader =
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<svg width="${viewBoxWidth}px" height="${viewBoxHeight}px"` +
    ` viewBox="${graphBounds.x - SVG_CONTENT_PADDING} ${
      graphBounds.y - SVG_CONTENT_PADDING
    } ${viewBoxWidth} ${viewBoxHeight}"` +
    ` xmlns="http://www.w3.org/2000/svg">`;

  // Build node layers separately so group nodes can be painted behind edges and regular nodes.
  let groupNodeLayer = "";
  let regularNodeLayer = "";

  // Add nodes by copying the rendered SVG node elements from the DOM.
  const nodeElements = reactFlowRenderer.querySelectorAll("[data-id]");
  Array.from(nodeElements).forEach((nodeElement) => {
    const svgElement = nodeElement.querySelector("svg");
    if (!svgElement) {
      return;
    }

    // Get position from the node element's style.transform
    const transform = (nodeElement as HTMLElement).style.transform;
    const match = transform.match(/translate\(([^,]+)px,\s*([^)]+)px\)/);
    const x = match ? parseFloat(match[1]) : 0;
    const y = match ? parseFloat(match[2]) : 0;

    // Check node kind markers on rendered SVG roots.
    const isFileSetNode = svgElement.hasAttribute("data-fileset-type");
    const isGroupNode =
      !isFileSetNode && svgElement.hasAttribute("data-group-node");
    const isCoalescedNode = svgElement.hasAttribute("data-coalesced-node");

    // Determine colors based on node type.
    let nodeColors: ColorMapSpec;
    if (isFileSetNode || isCoalescedNode) {
      const fileSetType = svgElement.getAttribute("data-fileset-type") || "";
      nodeColors =
        fileSetTypeColorMap[fileSetType] || fileSetTypeColorMap.unknown;
    } else if (isGroupNode) {
      nodeColors = groupTypeColorMap;
    } else {
      nodeColors = fileTypeColorMap;
    }

    // Replace font specifications from the DOM with ones that should work in most SVG viewers.
    let svgContentInner = svgElement.innerHTML
      .replace(
        /<text([^>]*)>/g,
        '<text$1 font-family="Helvetica, Arial, sans-serif">'
      )
      .replace(/(<text[^>]*)\s+class="[^"]*"([^>]*>)/g, "$1$2");

    // Find all color variables in the SVG content and replace them with their corresponding hex
    // values.
    svgContentInner = svgContentInner.replace(/var\(--[^)]+\)/g, (colorVar) => {
      return colorVariableToColorHex(colorVar) || colorVar;
    });

    const nodeElementAsHtml = nodeElement as HTMLElement;
    const { width: renderedNodeWidth, height: renderedNodeHeight } =
      getRenderedNodeSize(
        nodeElementAsHtml,
        isCoalescedNode ? COALESCED_NODE_WIDTH : NODE_WIDTH - 2,
        isCoalescedNode ? NODE_HEIGHT : NODE_HEIGHT - 2
      );

    // Add background rect and content.
    let cleanSvg = "";
    if (isGroupNode) {
      cleanSvg = `<rect x="0" y="0" width="${renderedNodeWidth}" height="${renderedNodeHeight}" fill="${nodeColors.bgColor}" stroke="${nodeColors.borderColor}" stroke-width="1"/>`;
    } else if (isCoalescedNode) {
      const width = renderedNodeWidth - COALESCED_NODE_STACK_INSET;
      const height = renderedNodeHeight - COALESCED_NODE_STACK_INSET;
      cleanSvg =
        COALESCED_NODE_LAYER_OFFSETS.map(
          (offset) =>
            `<rect x="${offset}" y="${offset}" width="${width}" height="${height}" rx="${height / 2}" fill="${nodeColors.bgColor}" stroke="${nodeColors.borderColor}" stroke-width="1"/>`
        ).join("") + svgContentInner;
    } else if (isFileSetNode) {
      cleanSvg = `<rect x="0" y="0" width="${renderedNodeWidth}" height="${renderedNodeHeight}" rx="${renderedNodeHeight / 2}" fill="${nodeColors.bgColor}" stroke="${nodeColors.borderColor}" stroke-width="1"/>${svgContentInner}`;
    } else {
      cleanSvg = `<rect x="0" y="0" width="${renderedNodeWidth}" height="${renderedNodeHeight}" fill="${nodeColors.bgColor}" stroke="${nodeColors.borderColor}" stroke-width="1"/>${svgContentInner}`;
    }

    const nodeSvg = `  <g transform="translate(${x}, ${y})">${cleanSvg}</g>\n`;
    if (isGroupNode) {
      groupNodeLayer += nodeSvg;
    } else {
      regularNodeLayer += nodeSvg;
    }
  });

  // Add edge paths.
  const edgePathElements = reactFlowRenderer.querySelectorAll(
    ".react-flow__edge path"
  );
  const edgePathElementArray = Array.from(edgePathElements);
  const edgePathLayer = edgePathElementArray.reduce((acc, pathElement) => {
    const d = pathElement.getAttribute("d");
    const stroke = pathElement.getAttribute("stroke") || "#6b7280";
    const strokeWidth = pathElement.getAttribute("stroke-width") || "1";
    return d
      ? `${acc} <path d="${d}" stroke="${stroke}" stroke-width="${strokeWidth}" fill="none"/>\n`
      : acc;
  }, "");

  // Add arrowheads.
  const edgeArrowheadElements = reactFlowRenderer.querySelectorAll(
    ".react-flow__edge polygon"
  );
  const edgeArrowheadElementArray = Array.from(edgeArrowheadElements);
  const edgeArrowheadLayer = edgeArrowheadElementArray.reduce(
    (acc, polygonElement) => {
      const points = polygonElement.getAttribute("points");
      const fill = "#6b7280";
      return points
        ? `${acc}  <polygon points="${points}" fill="${fill}"/>\n`
        : acc;
    },
    ""
  );

  let svgContent =
    svgHeader +
    groupNodeLayer +
    edgePathLayer +
    edgeArrowheadLayer +
    regularNodeLayer;

  // Close the SVG element. We now have the entire SVG to download as a string.
  svgContent += "</svg>";
  return svgContent;
}

/**
 * Validate the data provided to the FileGraph component so we can bail on file-graph rendering
 * early if the data is invalid.
 *
 * @param files - Files belonging to the file set being visualized in the FileGraph component
 * @param fileFileSets - File sets that the graphed files belong to
 * @param derivedFromFiles - Files in other file sets that `files` derive from
 * @param referenceFiles - Reference files associated with `files`
 * @param qualityMetrics - Quality metrics for `files`
 * @returns True if the data is valid, false otherwise.
 */
export function validFileGraphData({
  files,
  fileFileSets,
  derivedFromFiles,
  referenceFiles,
  qualityMetrics,
}: {
  files: FileObject[];
  fileFileSets: FileSetObject[];
  derivedFromFiles: FileObject[];
  referenceFiles: FileObject[];
  qualityMetrics: QualityMetricObject[];
}): boolean {
  if (!isDatabaseObjectArrayOfType(files, "File")) {
    console.error("Invalid files array provided to FileGraph component.");
    return false;
  }

  if (!isDatabaseObjectArrayOfType(fileFileSets, "FileSet")) {
    console.error(
      "Invalid fileFileSets array provided to FileGraph component."
    );
    return false;
  }

  if (
    derivedFromFiles.length > 0 &&
    !isDatabaseObjectArrayOfType(derivedFromFiles, "File")
  ) {
    console.error(
      "Invalid derivedFromFiles array provided to FileGraph component."
    );
    return false;
  }

  if (
    referenceFiles.length > 0 &&
    !isDatabaseObjectArrayOfType(referenceFiles, "File")
  ) {
    console.error(
      "Invalid referenceFiles array provided to FileGraph component."
    );
    return false;
  }

  if (
    qualityMetrics.length > 0 &&
    !isDatabaseObjectArrayOfType(qualityMetrics, "QualityMetric")
  ) {
    console.error(
      "Invalid qualityMetrics array provided to FileGraph component."
    );
    return false;
  }

  return true;
}

/**
 * Represents the complexity of a graph, including node and edge counts, edge-to-node ratio, maximum
 * node degree, and which of these, if any, exceed predefined thresholds. Also includes the
 * threshold values and a flag indicating if any of the metrics exceed their thresholds.
 *
 * @property nodeCount - Total number of nodes in the graph
 * @property edgeCount - Total number of edges in the graph
 * @property edgeToNodeRatio - Ratio of edges to nodes
 * @property maxDegree - Maximum degree of any node
 * @property exceeded - Object indicating which metrics exceed thresholds
 * @property thresholds - Object containing the threshold values for each metric
 * @property isTooComplex - True if any of the metrics exceed thresholds
 */
export type GraphComplexity = {
  nodeCount: number;
  edgeCount: number;
  edgeToNodeRatio: number;
  maxDegree: number;
  exceeded: {
    nodeCount: boolean;
    edgeCount: boolean;
    edgeToNodeRatio: boolean;
    maxDegree: boolean;
  };
  thresholds: {
    nodeCount: number;
    edgeCount: number;
    edgeToNodeRatio: number;
    maxDegree: number;
  };
  isTooComplex: boolean;
};

/**
 * Analyze the given graph using predefined thresholds for node count, edge count, edge-to-node
 * ratio, and maximum node degree.
 *
 * @param graphData - Graph data in ELK format to check for complexity
 * @returns Object containing graph complexity metrics and whether it exceeds thresholds
 */
export function analyzeGraphComplexity(graphData: ElkNodeEx): GraphComplexity {
  const nodeCount = countElkNodes(graphData);
  const edgeCount = graphData.edges?.length || 0;
  const edgeToNodeRatio = nodeCount > 0 ? edgeCount / nodeCount : 0;
  const maxDegree = calcMaxDegree(graphData);

  const exceeded = {
    nodeCount: nodeCount > NODE_COUNT_THRESHOLD,
    edgeCount: edgeCount > EDGE_COUNT_THRESHOLD,
    edgeToNodeRatio: edgeToNodeRatio > EDGE_TO_NODE_RATIO_THRESHOLD,
    maxDegree: maxDegree > MAX_DEGREE_THRESHOLD,
  };

  const isTooComplex =
    exceeded.nodeCount ||
    exceeded.edgeCount ||
    exceeded.edgeToNodeRatio ||
    exceeded.maxDegree;

  return {
    nodeCount,
    edgeCount,
    edgeToNodeRatio,
    maxDegree,
    exceeded,
    thresholds: {
      nodeCount: NODE_COUNT_THRESHOLD,
      edgeCount: EDGE_COUNT_THRESHOLD,
      edgeToNodeRatio: EDGE_TO_NODE_RATIO_THRESHOLD,
      maxDegree: MAX_DEGREE_THRESHOLD,
    },
    isTooComplex,
  };
}

/**
 * Count every node in an ELK graph, including children nested inside group nodes.
 *
 * @param node - Root node of the ELK graph or subgraph
 * @returns Total number of nodes including nested children
 */
function countElkNodes(node: ElkNode): number {
  return (node.children ?? []).reduce(
    (count, child) => count + 1 + countElkNodes(child),
    0
  );
}

/**
 * Calculates the maximum degree of all the nodes in the given graph. The degree measures the number
 * of edges connected to a node.
 *
 * @param graphData - Graph data in ELK format for which to calculate the maximum node degree
 * @returns Maximum degree of any node in the graph, or 0 if the graph has no edges
 */
function calcMaxDegree(graphData: ElkNodeEx): number {
  // Initialize a map to track the degree of each node. The keys are the IDs of each node and the
  // values are the number of edges connected to that node.
  const degrees = new Map<string, number>();

  for (const edge of graphData.edges ?? []) {
    const source = edge.sources[0];
    const target = edge.targets[0];

    // Increment the degree count for both the source and target nodes of this edge.
    degrees.set(source, (degrees.get(source) ?? 0) + 1);
    degrees.set(target, (degrees.get(target) ?? 0) + 1);
  }

  // Return the maximum degree of any node in the graph. Allow for 0 if no edges exist.
  return Math.max(0, ...degrees.values());
}
