// node_modules
import ELK from "elkjs/lib/elk-api.js";
import type { ElkNode } from "elkjs/lib/elk-api";
import _ from "lodash";
import { CSSProperties, Fragment, useEffect, useRef, useState } from "react";
import {
  Controls,
  Handle,
  getBezierPath,
  getViewportForBounds,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type CoordinateExtent,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
  type Rect,
} from "@xyflow/react";
// components
import { CatalogStatusGlyph } from "../catalog-status";
import Checkbox from "../checkbox";
import { DataAreaTitle, DataPanel } from "../data-area";
import Link from "../link-no-prefetch";
import { QualityMetricModal } from "../quality-metric";
import SeparatedList from "../separated-list";
import Spinner from "../spinner";
import { Tooltip, TooltipRef, useTooltip } from "../tooltip";
// lib
import { isFileInCatalog } from "../../lib/collections";
import {
  computeDefaultDeprecatedVisibility,
  computeFileDisplayData,
  resolveDeprecatedFileProps,
  trimDeprecatedFiles,
  type DeprecatedFileFilterProps,
} from "../../lib/deprecated-files";
import { type FileSetObject } from "../../lib/file-sets";
import { truncateText } from "../../lib/general";
import { type QualityMetricObject } from "../../lib/quality-metric";
// local
import { CoalescedFileSetsModal } from "./coalesced-modal";
import { detectCycles } from "./detect-cycles";
import { DownloadTrigger } from "./download";
import { FileModal } from "./file-modal";
import { FileSetModal } from "./file-set-modal";
import { GraphComplexityError } from "./graph-complexity";
import { Legend } from "./legend";
import {
  analyzeGraphComplexity,
  collectRelevantFileSetStats,
  COALESCED_NODE_LABEL_LENGTH,
  COALESCED_NODE_LAYER_OFFSETS,
  COALESCED_NODE_STACK_INSET,
  COALESCED_NODE_WIDTH,
  countFileNodes,
  elkToReactFlow,
  generateGraphData,
  generateIncludedFiles,
  MAX_LINE_LENGTH,
  NODE_HEIGHT,
  NODE_WIDTH,
  validFileGraphData,
} from "./lib";
import { FILE_NODE_STATUS_BADGE_DIAMETER, NodeStatus } from "./status";
import {
  fileSetTypeColorMap,
  groupTypeColorMap,
  isFileNodeMetadata,
  isFileSetNodeMetadata,
  NODE_KINDS,
  type CoalescedFileSetsMetadata,
  type FileMetadata,
  type FileSetMetadata,
  type NodeMetadata,
} from "./types";
// root
import type { FileObject } from "../../globals";
import "@xyflow/react/dist/style.css";

/**
 * Directs node rendering to the appropriate components.
 */
const nodeTypes = {
  [NODE_KINDS.FILE]: FileNodeContent,
  [NODE_KINDS.FILESET]: FileSetNodeContent,
  [NODE_KINDS.GROUP]: GroupNodeContent,
  [NODE_KINDS.COALESCED_FILESETS]: CoalescedFileSetsNodeContent,
};

/**
 * Directs edge rendering to use custom arrowheads.
 */
const edgeTypes = {
  default: CustomArrowEdge,
};

/**
 * Padding around the graph in pixels.
 */
const GRAPH_PADDING = 56;

/**
 * Position of the first line of text in a file node.
 */
const FILE_NODE_TOP_LINE_POSITION = 20;

/**
 * Position of the first line of text in a file-set node.
 */
const FILESET_NODE_TOP_LINE_POSITION = 20;

/**
 * Height of each line of text in a node.
 */
const NODE_LINE_HEIGHT = 13;

/**
 * Maximum height of the graph in pixels. If the graph is taller than this, it will be scrollable.
 */
const MAXIMUM_GRAPH_HEIGHT = 1000;

/**
 * Desired margin around the graph when fit-to-view runs, in pixels.
 *
 * Tuning note: this is the only value to change for more or less fit padding.
 */
const FIT_VIEW_MARGIN_PX = 56;

/**
 * Maximum zoom to use when initially fitting the graph to its container. Small graphs should render
 * at their natural size, while larger graphs should still zoom out enough to fit in full.
 */
const MAXIMUM_FIT_ZOOM = 1;

/**
 * Maximum number of nodes to allow in the graph before it is considered too complex to display.
 */
const MAX_COMPLEX_NODE_COUNT = 600;

/**
 * Styles for the node handles. This puts the handles in the correct place for the edges to hook up
 * to, but hidden to avoid visual clutter.
 */
const NodeHandleStyle: CSSProperties = {
  opacity: 0,
  pointerEvents: "none",
  left: 0,
  right: 0,
  top: "50%",
  transform: "translate(0, -50%)",
  width: 1,
  height: 1,
  border: 0,
  background: "transparent",
};

/**
 * Convert desired pixel margin into React Flow's fit padding fraction.
 *
 * @param containerWidth - Graph container width in pixels
 * @param containerHeight - Graph container height in pixels
 */
function getFitZoomPadding(
  containerWidth: number,
  containerHeight: number
): number {
  const shortestViewportSide = Math.min(containerWidth, containerHeight);
  return shortestViewportSide <= 0
    ? 0.1
    : Math.min(FIT_VIEW_MARGIN_PX / shortestViewportSide, 0.25);
}

/**
 * Display a button within a file node that the user can click to display the quality metrics for
 * the file.
 *
 * @param file - File object that the given quality metrics belong to
 * @param fileMetrics - Quality metric objects for the currently rendering file
 */
function QCMetricTrigger({
  file,
  fileMetrics,
}: {
  file: FileObject;
  fileMetrics: QualityMetricObject[];
}) {
  if (fileMetrics.length > 0) {
    return (
      <div className="flex justify-center">
        <button
          className="border-file-graph-file bg-file-graph-qc-trigger block cursor-pointer rounded-b-sm border-r border-b border-l px-2 text-[8px] font-semibold"
          aria-label={`quality metrics for file ${file.accession}`}
          data-qc-button
        >
          QC
        </button>
      </div>
    );
  }
}

/**
 * Render the title of a node centered horizontally at the given Y position.
 *
 * @param content - Text content of the title
 * @param y - Y position to center the title at
 */
function NodeTitle({ content, y }: { content: string; y: number }) {
  return (
    <text
      x={NODE_WIDTH / 2}
      y={y}
      textAnchor="middle"
      fontSize="11px"
      fontWeight="bold"
      className="fill-black dark:fill-white"
    >
      {content}
    </text>
  );
}

/**
 * Render the subtitle of a node centered horizontally at the given Y position.
 *
 * @param content - Text content of the subtitle
 * @param y - Y position to center the subtitle at
 */
function NodeSubtitle({ content, y }: { content: string; y: number }) {
  return (
    <text
      x={NODE_WIDTH / 2}
      y={y}
      textAnchor="middle"
      fontSize="11px"
      fill="#111827"
      className="fill-black dark:fill-white"
    >
      {content}
    </text>
  );
}

/**
 * Render the handles for a node. We use two handles, one on the left for incoming edges and one on
 * the right for outgoing edges.
 */
function NodeHandles() {
  return (
    <>
      <Handle
        type="target"
        position={Position.Left}
        style={{
          ...NodeHandleStyle,
          right: "auto",
        }}
      />
      <Handle
        type="source"
        position={Position.Right}
        style={{
          ...NodeHandleStyle,
          left: "auto",
        }}
      />
    </>
  );
}

/**
 * File node component. Renders the node as well as its contents.
 *
 * @param props - React Flow node props
 */
function FileNodeContent(props: NodeProps) {
  const data = props.data as FileMetadata;
  const file = data.file;
  let linePosition = FILE_NODE_TOP_LINE_POSITION;

  // Render the containing box with a div instead of an SVG rect to use the same mechanism that
  // `<FileSetNodeContent>` needs.
  return (
    <>
      <div
        className="bg-file-graph-file border-file-graph-file cursor-pointer border"
        style={{ width: NODE_WIDTH, height: NODE_HEIGHT }}
      >
        <svg width={NODE_WIDTH - 2} height={NODE_HEIGHT - 2}>
          <g>
            <NodeTitle content={file.accession} y={linePosition} />
            <NodeSubtitle
              content={truncateText(file.file_format, MAX_LINE_LENGTH)}
              y={(linePosition += NODE_LINE_HEIGHT)}
            />
            <NodeSubtitle
              content={truncateText(
                file.content_summary || file.content_type,
                MAX_LINE_LENGTH
              )}
              y={(linePosition += NODE_LINE_HEIGHT)}
            />
            <NodeStatus file={file} />
            {isFileInCatalog(file) && (
              <g
                transform={`translate(${NODE_WIDTH - 20} 22) scale(${FILE_NODE_STATUS_BADGE_DIAMETER / 20})`}
              >
                <CatalogStatusGlyph id={file.accession} />
              </g>
            )}
          </g>
        </svg>
      </div>
      <div className="absolute top-full right-0 left-0 z-10">
        <QCMetricTrigger file={file} fileMetrics={data.qualityMetrics} />
      </div>
      <NodeHandles />
    </>
  );
}

/**
 * File-set node component. Renders the node as well as its contents.
 *
 * @param props - React Flow node props
 */
function FileSetNodeContent({
  data: metadata,
}: NodeProps<Node<FileSetMetadata>>) {
  const fileSet = metadata.fileSet;
  const fileSetAtType = fileSet["@type"][0];
  const fileSetTypeColors =
    fileSetTypeColorMap[fileSetAtType] || fileSetTypeColorMap.unknown;
  const externalFileCount = metadata.externalFiles.length;
  let linePosition = FILESET_NODE_TOP_LINE_POSITION;
  const fileCountDisplay =
    externalFileCount === 1 ? "1 file" : `${externalFileCount} files`;

  // Render the containing box with rounded corners as a div instead of an SVG rect because any
  // curved lines in SVG appear thicker than straight ones. A div with rounded corners keeps the
  // border width consistent.
  return (
    <>
      <div
        className={`relative cursor-pointer rounded-full border ${fileSetTypeColors.bg} ${fileSetTypeColors.border}`}
        style={{
          width: NODE_WIDTH,
          height: NODE_HEIGHT,
        }}
      >
        <svg
          width={NODE_WIDTH - 2}
          height={NODE_HEIGHT - 2}
          data-fileset-type={fileSetAtType}
        >
          <g>
            <NodeTitle content={fileSet.accession} y={linePosition} />
            <NodeSubtitle
              content={fileCountDisplay}
              y={(linePosition += NODE_LINE_HEIGHT)}
            />
            <NodeSubtitle
              content={truncateText(fileSet.file_set_type, MAX_LINE_LENGTH)}
              y={(linePosition += NODE_LINE_HEIGHT)}
            />
          </g>
        </svg>
      </div>
      <NodeHandles />
    </>
  );
}

/**
 * Render the file-set type counts for a coalesced node.
 *
 * @param props - React Flow node props
 */
function CoalescedFileSetsNodeContent(
  props: NodeProps<Node<CoalescedFileSetsMetadata>>
) {
  const rows = Object.entries(props.data.fileSetTypeCounts);
  const horizontalPadding = 24;
  const badgeGap = 6;
  const frontWidth = COALESCED_NODE_WIDTH - COALESCED_NODE_STACK_INSET;
  const firstRowY =
    (NODE_HEIGHT + COALESCED_NODE_STACK_INSET) / 2 +
    3 -
    ((rows.length - 1) * NODE_LINE_HEIGHT) / 2;

  // Get the color specification for the first (should be the only) file set object type.
  const firstFileSetObjectType = Object.keys(
    props.data.fileSetObjectTypeCounts
  )[0];
  const colorSpec =
    fileSetTypeColorMap[firstFileSetObjectType] || fileSetTypeColorMap.unknown;

  return (
    <>
      <div
        className="relative cursor-pointer"
        style={{ width: COALESCED_NODE_WIDTH, height: NODE_HEIGHT }}
      >
        {COALESCED_NODE_LAYER_OFFSETS.map((offset) => (
          <div
            key={offset}
            aria-hidden="true"
            className={`absolute rounded-full border ${colorSpec.bg} ${colorSpec.border}`}
            style={{
              top: offset,
              left: offset,
              width: COALESCED_NODE_WIDTH - COALESCED_NODE_STACK_INSET,
              height: NODE_HEIGHT - COALESCED_NODE_STACK_INSET,
            }}
          />
        ))}
        <svg
          className="relative"
          width={COALESCED_NODE_WIDTH}
          height={NODE_HEIGHT}
          data-coalesced-node
          data-fileset-type={firstFileSetObjectType}
        >
          {rows.map(([type, count], index) => {
            const countText = String(count);
            const labelValue = truncateText(type, COALESCED_NODE_LABEL_LENGTH);
            const badgeWidth = countText.length * 6 + 8;
            const maxLabelWidth =
              frontWidth - 2 * horizontalPadding - badgeGap - badgeWidth;

            return (
              <g
                key={type}
                ref={(row) => {
                  // Get the label and count badge elements within the row.
                  const label = row?.querySelector("svg");
                  const labelText = label?.querySelector("text");
                  const labelSpan = labelText?.querySelector("tspan");
                  const badge = row?.querySelector("g");
                  if (row && labelText && labelSpan && badge) {
                    labelSpan.textContent = labelValue;
                    const characters = Array.from(labelValue.replace(/…$/, ""));
                    while (
                      labelText.getComputedTextLength() > maxLabelWidth &&
                      characters.length
                    ) {
                      characters.pop();
                      labelSpan.textContent = `${characters.join("").trimEnd()}…`;
                    }
                    // Measure the label text and center the label and badge as a pair.
                    const labelWidth = Math.min(
                      labelText.getComputedTextLength(),
                      maxLabelWidth
                    );
                    const pairWidth = labelWidth + badgeGap + badgeWidth;
                    const pairX =
                      COALESCED_NODE_STACK_INSET + (frontWidth - pairWidth) / 2;

                    // Position the label and badge as a centered pair within the front layer.
                    row.setAttribute(
                      "transform",
                      `translate(${pairX}, ${firstRowY + index * NODE_LINE_HEIGHT})`
                    );
                    badge.setAttribute(
                      "transform",
                      `translate(${labelWidth + badgeGap}, 0)`
                    );
                  }
                }}
              >
                <svg
                  y={-11}
                  width={maxLabelWidth}
                  height={14}
                  overflow="hidden"
                >
                  <text
                    y={11}
                    fontSize="11px"
                    // Use the export font when measuring the label on screen.
                    style={{ fontFamily: "Helvetica, Arial, sans-serif" }}
                    className="fill-black dark:fill-white"
                  >
                    <title>{type}</title>
                    <tspan>{labelValue}</tspan>
                  </text>
                </svg>
                <g>
                  <rect
                    y={-9.5}
                    width={badgeWidth}
                    height={13}
                    rx={6.5}
                    fill="#000000"
                  />
                  <text
                    x={badgeWidth / 2}
                    textAnchor="middle"
                    fontSize="9px"
                    fontWeight="bold"
                    style={{ fontFamily: "Helvetica, Arial, sans-serif" }}
                    fill="#fff"
                  >
                    {countText}
                  </text>
                </g>
              </g>
            );
          })}
        </svg>
      </div>
      <NodeHandles />
    </>
  );
}

/**
 * Group node component.
 */
function GroupNodeContent() {
  return (
    <>
      <svg width="100%" height="100%" data-group-node>
        <rect
          x="0"
          y="0"
          width="100%"
          height="100%"
          className={`${groupTypeColorMap.bg} ${groupTypeColorMap.border}`}
          strokeWidth="1"
        />
      </svg>
      <NodeHandles />
    </>
  );
}

/**
 * Custom edge component that renders a curved path with a polygon arrowhead.
 *
 * @param id - ID of the edge
 * @param sourceX - X coordinate of the edge source
 * @param sourceY - Y coordinate of the edge source
 * @param targetX - X coordinate of the edge target
 * @param targetY - Y coordinate of the edge target
 * @param sourcePosition - Position of the edge source handle
 * @param targetPosition - Position of the edge target handle
 * @param style - Styles to apply to the edge
 */
function CustomArrowEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  style,
}: EdgeProps) {
  // Use ReactFlow's bezier path to create smooth curved edges
  const [edgePath] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });
  const edgeStroke =
    (style as (CSSProperties & { stroke?: string }) | undefined)?.stroke ||
    "#6b7280";

  return (
    <g>
      <path
        id={id}
        d={edgePath}
        style={style}
        fill="none"
        className="react-flow__edge-path"
      />
      <polygon
        points={`${targetX},${targetY} ${targetX - 5},${targetY - 5} ${targetX - 5},${targetY + 5}`}
        fill={edgeStroke}
        className="react-flow__edge-arrowhead"
      />
    </g>
  );
}

/**
 * Display a graph of file associations for a file set using React Flow and ELK layout.
 *
 * @param graphData - ELK node data structure containing files and file sets to render
 * @param nativeFiles - Files included directly in the file set the user views
 * @param graphId - ID to assign to the graph container element
 * @param onNodeLayout - Callback invoked when layout starts or completes; receives null while the
 * graph is awaiting layout
 */
function GraphCore({
  graphData,
  nativeFiles,
  graphId = "file-graph-container",
  onNodeLayout,
}: {
  graphData: ElkNode;
  nativeFiles: FileObject[];
  graphId?: string;
  onNodeLayout?: (graphBounds: Rect | null) => void;
}) {
  const [laidOutNodes, setLaidOutNodes] = useState<Node<NodeMetadata>[]>([]);
  const [laidOutEdges, setLaidOutEdges] = useState<Edge[]>([]);
  const [layoutError, setLayoutError] = useState(false);
  const [selectedNode, setSelectedNode] = useState<Node<NodeMetadata> | null>(
    null
  );
  const [selectedQualityMetrics, setSelectedQualityMetrics] = useState<
    QualityMetricObject[]
  >([]);
  const [qualityMetricFile, setQualityMetricFile] = useState<FileObject | null>(
    null
  );
  const [graphBounds, setGraphBounds] = useState<Rect | null>(null);
  const [minZoom, setMinZoom] = useState(0.25);
  const containerRef = useRef<HTMLDivElement>(null);

  const rf = useReactFlow();
  const fileSetStats = collectRelevantFileSetStats(laidOutNodes);

  // Called when the user clicks on a file or file-set node in the graph. It sets the currently
  // selected node so that its modal appears.
  function onNodeClick(e: React.MouseEvent, node: Node<NodeMetadata>) {
    // Detect if the click was in the QC button enclave within the clicked node.
    if ((e.target as HTMLElement).closest("[data-qc-button]")) {
      const metadata = node.data as FileMetadata;
      setSelectedQualityMetrics(metadata.qualityMetrics);
      setQualityMetricFile(metadata.file);
      return;
    }

    // Click was within the node but outside the QC button. Set a state to open the file or file-
    // set modal.
    setSelectedNode(node as Node<NodeMetadata>);
  }

  useEffect(() => {
    let isMounted = true;
    let elk: InstanceType<typeof ELK> | null = null;

    setLayoutError(false);
    setLaidOutNodes([]);
    setLaidOutEdges([]);
    setGraphBounds(null);
    onNodeLayout?.(null);

    async function layoutGraph() {
      try {
        // Initialize ELK with a web worker so layout runs off the main thread. Keep initialization
        // inside this try block because creating a worker can fail synchronously, for example when
        // blocked by browser policy.
        elk = new ELK({
          workerFactory: () =>
            new Worker(new URL("elkjs/lib/elk-worker.min.js", import.meta.url)),
        });

        // Await the worker result without blocking the main thread. This try block handles both
        // synchronous initialization errors and asynchronous layout failures.
        const graphDataWithLayout = await elk.layout(graphData);

        // This executes after ELK has completed the layout and returned the graph data with
        // computed positions. Convert the ELK graph data to the format used by React Flow.
        if (isMounted) {
          const { nodes, edges } = elkToReactFlow(graphDataWithLayout);
          setLaidOutNodes(nodes as Node<NodeMetadata>[]);
          setLaidOutEdges(edges);
        }
      } catch (error) {
        if (isMounted) {
          console.error("ELK layout failed:", error);
          setLayoutError(true);
        }
      }
    }

    void layoutGraph();

    return () => {
      isMounted = false;
      elk?.terminateWorker();
    };
  }, [graphData, onNodeLayout]);

  useEffect(() => {
    // Update the graph bounds whenever the laid-out nodes change, so that the graph can be
    // properly centered and zoomed within the container.
    if (laidOutNodes.length === 0) {
      return;
    }

    const frameId = requestAnimationFrame(() => {
      setGraphBounds(rf.getNodesBounds(laidOutNodes));
    });

    return () => cancelAnimationFrame(frameId);
  }, [rf, laidOutNodes]);

  useEffect(() => {
    // Notify the parent component of the updated graph bounds whenever they change.
    if (!graphBounds || !onNodeLayout) {
      return;
    }

    onNodeLayout(graphBounds);
  }, [graphBounds, onNodeLayout]);

  useEffect(() => {
    // Fit the graph to the view whenever the graph bounds change, ensuring that the entire graph
    // is visible within the container.
    if (!graphBounds) {
      return;
    }

    const fitZoomPadding = getFitZoomPadding(
      containerRef.current?.clientWidth ?? 0,
      containerRef.current?.clientHeight ?? 0
    );

    // Once the graph has been laid out, fit the graph to the view so that it's rendered in full
    // within the container in case the graph is larger than the container.
    const frameId = requestAnimationFrame(() => {
      void rf.fitView({
        padding: fitZoomPadding,
        duration: 0,
        maxZoom: MAXIMUM_FIT_ZOOM,
      });
    });

    // Next frame, after React Flow applies the viewport.
    requestAnimationFrame(() => {
      setMinZoom(rf.getZoom());
    });

    return () => cancelAnimationFrame(frameId);
  }, [rf, graphBounds]);

  useEffect(() => {
    // Update the minimum zoom level and center the graph whenever the container size or graph
    // bounds change.
    if (!containerRef.current || !graphBounds) {
      return;
    }

    function updateMinZoom() {
      const containerWidth = containerRef.current.clientWidth;
      const containerHeight = containerRef.current.clientHeight;
      const fitZoomPadding = getFitZoomPadding(containerWidth, containerHeight);

      const viewport = getViewportForBounds(
        graphBounds,
        containerWidth,
        containerHeight,
        0,
        MAXIMUM_FIT_ZOOM,
        fitZoomPadding
      );

      // Update the minimum zoom level based on the computed viewport, ensuring that the graph fits
      // within the container.
      setMinZoom(viewport.zoom);
    }

    // Called when the width of the file graph container changes, so that we can center the graph
    // within the container.
    const observer = new ResizeObserver(() => {
      updateMinZoom();
      void rf.setCenter(
        graphBounds.x + graphBounds.width / 2,
        graphBounds.y + graphBounds.height / 2,
        {
          zoom: rf.getZoom(),
          duration: 0,
        }
      );
    });

    updateMinZoom();

    observer.observe(containerRef.current);

    return () => observer.disconnect();
  }, [rf, graphBounds]);

  // Determine the height of the graph and the extent to which the user can pan around the graph. We
  // add padding to the graph bounds so that the user can pan a bit beyond the edges of the graph.
  const graphHeight = graphBounds
    ? Math.ceil(graphBounds.height + GRAPH_PADDING)
    : 0;
  const fitZoomPadding = getFitZoomPadding(
    containerRef.current?.clientWidth ?? 0,
    containerRef.current?.clientHeight ?? 0
  );
  const translateExtent: CoordinateExtent = graphBounds
    ? [
        [graphBounds.x - 20, graphBounds.y - 20],
        [
          graphBounds.x + graphBounds.width + 20,
          graphBounds.y + graphBounds.height + 20,
        ],
      ]
    : [
        [0, 0],
        [0, 0],
      ];

  if (graphBounds) {
    return (
      <div className="relative">
        <div className="overflow-auto">
          <div
            ref={containerRef}
            id={graphId}
            className="mx-auto w-full"
            style={{
              height: Math.min(graphHeight, MAXIMUM_GRAPH_HEIGHT),
            }}
          >
            <ReactFlow
              translateExtent={translateExtent}
              nodes={laidOutNodes}
              edges={laidOutEdges}
              minZoom={minZoom}
              maxZoom={2}
              nodeOrigin={[0, 0]}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              nodesDraggable={false}
              nodesConnectable={false}
              elementsSelectable={false}
              onNodeClick={onNodeClick}
              panOnDrag={true}
              panOnScroll={false}
              zoomOnScroll={false}
              zoomOnPinch={false}
              zoomOnDoubleClick={false}
              preventScrolling={false}
              defaultEdgeOptions={{
                style: {
                  stroke: "var(--color-file-graph-edge)",
                  strokeWidth: 1,
                },
              }}
            >
              <Controls
                showInteractive={false}
                position="bottom-right"
                orientation="horizontal"
                fitViewOptions={{
                  padding: fitZoomPadding,
                  maxZoom: MAXIMUM_FIT_ZOOM,
                }}
              />
            </ReactFlow>
          </div>
          {selectedNode && isFileNodeMetadata(selectedNode.data) && (
            <FileModal
              node={selectedNode as Node<FileMetadata>}
              onClose={() => setSelectedNode(null)}
            />
          )}
          {selectedNode && isFileSetNodeMetadata(selectedNode.data) && (
            <FileSetModal
              node={selectedNode as Node<FileSetMetadata>}
              nativeFiles={nativeFiles}
              onClose={() => setSelectedNode(null)}
            />
          )}
          {selectedNode?.data.kind === NODE_KINDS.COALESCED_FILESETS && (
            <CoalescedFileSetsModal
              nodeData={selectedNode.data}
              onClose={() => setSelectedNode(null)}
            />
          )}
          {selectedQualityMetrics.length > 0 && (
            <QualityMetricModal
              file={qualityMetricFile}
              qualityMetrics={selectedQualityMetrics}
              onClose={() => {
                setSelectedQualityMetrics([]);
                setQualityMetricFile(null);
              }}
            />
          )}
        </div>
        <Legend
          fileSetStats={fileSetStats}
          fileCount={countFileNodes(laidOutNodes)}
        />
      </div>
    );
  }

  if (layoutError) {
    return <p role="alert">The file graph could not be generated.</p>;
  }

  return (
    <div className="flex items-center justify-center gap-2 py-8" role="status">
      <Spinner svgClassName="h-7 w-7" />
      <i>Generating file graph&hellip;</i>
    </div>
  );
}

/**
 * Wrapper for the file-graph component to provide its hooks with the React Flow context provider.
 *
 * @param graphData - Graph data after ELK layout
 * @param nativeFiles - Files included directly in the file set the user is viewing
 * @param graphId - ID to assign to the graph container element
 * @param onNodeLayout - Callback invoked when layout starts or completes; receives null while the
 * graph is awaiting layout
 */
function Graph({
  graphData,
  nativeFiles,
  graphId = "file-graph-container",
  onNodeLayout,
}: {
  graphData: ElkNode;
  nativeFiles: FileObject[];
  graphId?: string;
  onNodeLayout?: (graphBounds: Rect | null) => void;
}) {
  return (
    <ReactFlowProvider>
      <GraphCore
        graphData={graphData}
        nativeFiles={nativeFiles}
        graphId={graphId}
        onNodeLayout={onNodeLayout}
      />
    </ReactFlowProvider>
  );
}

/**
 * Wrapper to display cycle error messages of a single type.
 *
 * @param title - Title of the error message section
 */
function CycleErrorMessage({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="my-4">
      <h4 className="font-bold">{title}</h4>
      <ul className="list-none space-y-1 [&>li]:relative [&>li]:pl-6 [&>li]:before:absolute [&>li]:before:top-0 [&>li]:before:left-2 [&>li]:before:content-['–']">
        {children}
      </ul>
    </div>
  );
}

/**
 * Display information about cycles detected in the file graph preventing its display.
 *
 * @param cycles - Array of cycle arrays, where each cycle is an array of file `@id`s
 */
function GraphCycleError({ cycles }: { cycles: string[][] }) {
  // Categorize cycles by type.
  const selfLoops = cycles.filter((cycle) => cycle.length === 2); // ["A", "A"]
  const mutualLoops = cycles.filter((cycle) => cycle.length === 3); // ["A", "B", "A"]
  const complexCycles = cycles.filter((cycle) => cycle.length > 3); // ["A", "B", "C", "A"]

  return (
    <>
      <p>
        The file association graph does not appear because the{" "}
        <code>derived_from</code> relationships contain circular dependencies.
        Please review and correct these dependencies to display the graph.
      </p>

      {selfLoops.length > 0 && (
        <CycleErrorMessage title="Self References">
          {selfLoops.map((cycle, index) => (
            <li key={index}>
              <a href={cycle[0]} target="_blank" rel="noopener noreferrer">
                <code>{cycle[0]}</code>
              </a>{" "}
              derives from itself
            </li>
          ))}
        </CycleErrorMessage>
      )}

      {mutualLoops.length > 0 && (
        <CycleErrorMessage title="Mutual Dependencies">
          {mutualLoops.map((cycle, index) => (
            <li key={index}>
              <a href={cycle[0]} target="_blank" rel="noopener noreferrer">
                <code>{cycle[0]}</code>
              </a>{" "}
              ↔{" "}
              <a href={cycle[1]} target="_blank" rel="noopener noreferrer">
                <code>{cycle[1]}</code>
              </a>{" "}
              derive from each other
            </li>
          ))}
        </CycleErrorMessage>
      )}

      {complexCycles.length > 0 && (
        <CycleErrorMessage title="Complex Circular Dependencies">
          {complexCycles.map((cycle, index) => (
            <li key={index}>
              <SeparatedList separator=" ↔ ">
                {cycle.map((fileId, i) => (
                  <Fragment key={i}>
                    <a href={fileId} target="_blank" rel="noopener noreferrer">
                      <code>{fileId}</code>
                    </a>
                  </Fragment>
                ))}
              </SeparatedList>
            </li>
          ))}
        </CycleErrorMessage>
      )}
    </>
  );
}

/**
 * Display the title of the file graph panel, including the download button and deprecated file
 * toggle if applicable.
 *
 * @param panelId - ID of the file-graph panel unique on the page for the section directory
 * @param graphId - ID of the graph container element unique on the page
 * @param title - Title that appears above the graph panel
 * @param secDirTitle - Title for the section directory if the graph is within a section.
 * @param showDeprecatedToggle - True to show the deprecated file toggle control
 * @param deprecatedProps - Props for handling the visibility of deprecated files in the graph.
 * @param fileSetAccession - Accession of the file set the graph represents; used to customize the
 * download filename
 * @param isDisabled - True to disable the download button (e.g., when cycles are detected)
 * @param graphBounds - The bounds of the graph for download purposes
 */
function FileGraphTitle({
  panelId,
  graphId,
  title,
  secDirTitle,
  showDeprecatedToggle,
  deprecatedProps,
  fileSetAccession,
  isDisabled,
  graphBounds,
}: {
  panelId: string;
  graphId: string;
  title: string;
  secDirTitle: string;
  showDeprecatedToggle: boolean;
  deprecatedProps: DeprecatedFileFilterProps;
  fileSetAccession: string;
  isDisabled: boolean;
  graphBounds: Rect | null;
}) {
  const tooltipAttr = useTooltip(`tooltip-${graphId}`);

  return (
    <DataAreaTitle id={panelId} secDirTitle={secDirTitle}>
      <div id="file-graph">{title}</div>
      <div className="flex gap-1">
        {showDeprecatedToggle && (
          <Checkbox
            id={`file-graph-deprecated-${panelId}`}
            checked={deprecatedProps.visible}
            name="Include deprecated files"
            onClick={() => deprecatedProps.setVisible(!deprecatedProps.visible)}
            className="items-center [&>input]:mr-0"
          >
            <div className="order-first mr-1 text-sm">
              {deprecatedProps.controlTitle}
            </div>
          </Checkbox>
        )}
        <TooltipRef tooltipAttr={tooltipAttr}>
          <DownloadTrigger
            graphId={graphId}
            fileSetAccession={fileSetAccession}
            graphBounds={graphBounds}
            isDisabled={isDisabled || !graphBounds}
          />
        </TooltipRef>
      </div>
      <Tooltip tooltipAttr={tooltipAttr}>
        Download the graph as an SVG file. See{" "}
        <Link
          href="/help/graph-download"
          target="_blank"
          rel="noopener noreferrer"
        >
          tutorial
        </Link>{" "}
        for details.
      </Tooltip>
    </DataAreaTitle>
  );
}

/**
 * Render a completed file graph with its title. Keeping the graph bounds state here prevents its
 * update after layout from causing the parent to regenerate the graph data and restart ELK.
 *
 * @param graphData - Graph data after ELK layout
 * @param nativeFiles - Files included directly in the file set the user is viewing
 * @param panelId - ID of the file-graph panel unique on the page for the section directory
 * @param graphId - ID of the graph container element unique on the page
 * @param title - Title that appears above the graph panel
 * @param secDirTitle - Title for the section directory if the graph is within a section.
 * @param showDeprecatedToggle - True to show the deprecated file toggle control
 * @param deprecatedProps - Props for handling the visibility of deprecated files in the graph.
 * @param fileSetAccession - Accession of the file set the graph represents; used to customize the
 * download filename
 */
function FileGraphContent({
  graphData,
  nativeFiles,
  panelId,
  graphId,
  title,
  secDirTitle,
  showDeprecatedToggle,
  deprecatedProps,
  fileSetAccession,
}: {
  graphData: ElkNode;
  nativeFiles: FileObject[];
  panelId: string;
  graphId: string;
  title: string;
  secDirTitle: string;
  showDeprecatedToggle: boolean;
  deprecatedProps: DeprecatedFileFilterProps;
  fileSetAccession: string;
}) {
  const [graphBounds, setGraphBounds] = useState<Rect | null>(null);

  return (
    <section role="region" aria-labelledby={`${panelId}-label`}>
      <FileGraphTitle
        panelId={panelId}
        graphId={graphId}
        title={title}
        secDirTitle={secDirTitle}
        showDeprecatedToggle={showDeprecatedToggle}
        deprecatedProps={deprecatedProps}
        fileSetAccession={fileSetAccession}
        isDisabled={false}
        graphBounds={graphBounds}
      />
      <DataPanel isPaddingSuppressed>
        <Graph
          graphData={graphData}
          nativeFiles={nativeFiles}
          graphId={graphId}
          onNodeLayout={setGraphBounds}
        />
      </DataPanel>
    </section>
  );
}

/**
 * Display a graph of the file associations for a file set in a collapsible panel. We use files in
 * `files` instead of those embedded in `fileSet` because the embedded file objects do not include
 * enough properties of the files to generate the graph.
 *
 * @param files - Files included directly in `fileSet`
 * @param fileFileSets - File sets aside from `fileSet` that `files` belong to
 * @param derivedFromFiles - Files in other file sets that `files` derive from
 * @param referenceFiles - Reference files associated with `files`
 * @param qualityMetrics - Quality metrics for `files`
 * @param title - Title that appears above the graph panel
 * @param deprecatedFileProps - Props for handling the visibility of deprecated files in the graph.
 * @param secDirTitle - Title for the section directory if the graph is within a section.
 * @param panelId - ID of the file-graph panel unique on the page for the section directory
 * @param graphId - ID of the graph container element unique on the page
 * @param fileSetAccession - Accession of the file set the graph represents; used to customize the
 * download filename
 * @param areDeprecatedFilesVisible - True to show deprecated files in the graph
 * @param setAreDeprecatedFilesVisible - Function to set the visibility of deprecated files
 */
export function FileGraph({
  files,
  fileFileSets,
  derivedFromFiles,
  referenceFiles,
  qualityMetrics,
  title = "File Association Graph",
  externalDeprecated,
  secDirTitle = "File Association Graph",
  panelId = "file-graph",
  graphId = "file-graph-container",
  fileSetAccession = "",
}: {
  files: FileObject[];
  fileFileSets: FileSetObject[];
  referenceFiles: FileObject[];
  derivedFromFiles: FileObject[];
  qualityMetrics: QualityMetricObject[];
  title?: string;
  externalDeprecated?: DeprecatedFileFilterProps;
  secDirTitle?: string;
  panelId?: string;
  graphId?: string;
  fileSetAccession?: string;
}) {
  // True if the user wants to render graphs too complex to display normally.
  const [showComplexGraph, setShowComplexGraph] = useState(false);

  // Local state for deprecated file visibility if not controlled externally via props
  const defaultDeprecatedVisible = computeDefaultDeprecatedVisibility(
    true,
    externalDeprecated
  );
  const [deprecatedVisible, setDeprecatedVisible] = useState(
    defaultDeprecatedVisible
  );

  // Validate the file graph data early and bail if invalid.
  if (
    !validFileGraphData({
      files,
      fileFileSets,
      derivedFromFiles,
      referenceFiles,
      qualityMetrics,
    })
  ) {
    return null;
  }

  // Determine the deprecated file visibility and toggle control, either from props or local state.
  const resolvedDeprecated = resolveDeprecatedFileProps(
    {
      visible: deprecatedVisible,
      setVisible: setDeprecatedVisible,
      defaultVisible: defaultDeprecatedVisible,
      controlTitle: "Include deprecated files",
    },
    externalDeprecated
  );
  const { showDeprecatedToggle } = computeFileDisplayData(
    files,
    resolvedDeprecated
  );

  // Filter out deprecated files if the user has not opted to include them.
  const visibleFiles = trimDeprecatedFiles(files, resolvedDeprecated.visible);
  const includedDerivedFromFiles = trimDeprecatedFiles(
    derivedFromFiles,
    resolvedDeprecated.visible
  );

  // Generate the lists of files to include in the graph, both for all files and for non-deprecated
  // files.
  const includedFiles = generateIncludedFiles(
    visibleFiles,
    includedDerivedFromFiles
  );
  const includedFilesWithDeprecated = resolvedDeprecated.visible
    ? includedFiles
    : generateIncludedFiles(files, includedDerivedFromFiles);

  // Determine if the graph is empty only after filtering out deprecated files. We still want to
  // show a message about deprecated files being hidden in this case instead of the graph or cycle
  // errors.
  const isEmptyGraphAfterFiltering =
    includedFiles.length === 0 && includedFilesWithDeprecated.length > 0;

  // Look for cycles caused by circular `derived_from` relationships.
  const cycles = detectCycles(includedFiles.concat(includedDerivedFromFiles));

  // Build the ELK input on the page. ELK layout itself is the expensive part and runs in the
  // worker; keeping application utility imports out of the worker avoids pulling in Next.js page
  // runtime dependencies that are unavailable there.
  const graphData =
    cycles.length === 0 && !isEmptyGraphAfterFiltering
      ? generateGraphData(
          includedFiles,
          derivedFromFiles,
          fileFileSets,
          referenceFiles,
          qualityMetrics
        )
      : null;

  // Analyze the complexity of the graph if it exists. This helps determine if the graph is too
  // complex to render.
  const complexity = graphData ? analyzeGraphComplexity(graphData) : null;

  // Graph layout happens off the main thread. This keeps the page interactive; unmounting this
  // graph during navigation terminates its worker and abandons the job.
  if (graphData && (!complexity?.isTooComplex || showComplexGraph)) {
    return (
      <FileGraphContent
        graphData={graphData}
        nativeFiles={includedFiles}
        panelId={panelId}
        graphId={graphId}
        title={title}
        secDirTitle={secDirTitle}
        showDeprecatedToggle={showDeprecatedToggle}
        deprecatedProps={resolvedDeprecated}
        fileSetAccession={fileSetAccession}
      />
    );
  }

  // Explain why the graph is unavailable. A graph that is too complex never reaches the ELK layout
  // component above.
  if (
    complexity?.isTooComplex ||
    cycles.length > 0 ||
    isEmptyGraphAfterFiltering
  ) {
    return (
      <section role="region" aria-labelledby={`${panelId}-label`}>
        <FileGraphTitle
          panelId={panelId}
          graphId={graphId}
          title={title}
          secDirTitle={secDirTitle}
          showDeprecatedToggle={showDeprecatedToggle}
          deprecatedProps={resolvedDeprecated}
          fileSetAccession={fileSetAccession}
          isDisabled
          graphBounds={null}
        />
        <DataPanel>
          {complexity?.isTooComplex && !showComplexGraph ? (
            <GraphComplexityError
              complexity={complexity}
              panelId={panelId}
              onShowComplexGraph={() => setShowComplexGraph(true)}
              offerShowComplexGraph={
                (complexity?.nodeCount ?? 0) <= MAX_COMPLEX_NODE_COUNT
              }
            />
          ) : isEmptyGraphAfterFiltering ? (
            <>
              The graph doesn’t appear because files are deprecated. Select{" "}
              <b>Include deprecated files</b> to view the graph.
            </>
          ) : (
            <GraphCycleError cycles={cycles} />
          )}
        </DataPanel>
      </section>
    );
  }

  // If none of the above conditions are met, return null to render nothing.
  return null;
}
