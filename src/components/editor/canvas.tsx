"use client";

import "@xyflow/react/dist/base.css";
import {
  Background, BackgroundVariant, BaseEdge, Controls, EdgeLabelRenderer, getSmoothStepPath, Handle, MiniMap, Position, ReactFlow, useInternalNode, useReactFlow,
  type Connection, type ConnectionLineComponentProps, type EdgeProps, type NodeProps,
} from "@xyflow/react";
import { X } from "lucide-react";
import { useMemo, type DragEvent } from "react";
import { isTrigger, type NodeType } from "@/lib/workflow/definition";
import { connectionProblem } from "@/lib/workflow/validate";
import { branchOf, edgeState } from "@/lib/workflow/trace";
import { colors, icons, Plate, StatusBadge } from "../node-plate";
import { HALF, track } from "../track";
import { useInfo } from "./info";
import { useEditor, useEditorStore, type FlowEdge, type FlowNode } from "./store";

export const DRAG_TYPE = "application/x-flowforge-step";

function StepNode({ id, type, data, selected }: NodeProps<FlowNode>) {
  const { problems, run } = useInfo();
  const Icon = icons[type];
  const status = run?.steps.find((s) => s.nodeId === id)?.status;
  const waiting = !status && (run?.status === "PENDING" || run?.status === "RUNNING");
  const color = status ? colors[status] : waiting ? "#7f8ca1" : "#14233c";
  const off = status === "SKIPPED";
  return (
    <div className="relative size-[46px]">
      <svg viewBox="-23 -23 46 46" className="size-full overflow-visible" aria-hidden>
        {selected && <Plate type={type} fill="none" stroke="#f6ba0a" strokeWidth={14} />}
        <Plate type={type} fill={off ? "#ffffff" : color} stroke={color} strokeWidth={3} className="transition-[fill,stroke] duration-200" />
        <Icon x={-11} y={-11} width={22} height={22} color={off ? "#7f8ca1" : "#ffffff"} />
        {!status && problems.some((p) => p.nodeId === id) && (
          <g transform={type === "IF_ELSE" ? "translate(0 -27)" : "translate(19 -19)"}><circle r={9} fill="#ffffff" stroke="#bd271e" strokeWidth={2} /><path d="M0-4.5v5M0 3.6v.8" stroke="#bd271e" strokeWidth={2.2} strokeLinecap="round" /></g>
        )}
        {(status === "SUCCESS" || status === "FAILED") && <StatusBadge status={status} above={type === "IF_ELSE"} />}
      </svg>
      {!isTrigger(type) && <Handle type="target" position={Position.Left} />}
      {type === "IF_ELSE" ? (
        <>
          <Handle id="true" type="source" position={Position.Right} style={{ top: 6, right: 7 }} title="Kalau ya" />
          <Handle id="false" type="source" position={Position.Right} style={{ top: 40, right: 7 }} title="Kalau tidak" />
        </>
      ) : <Handle type="source" position={Position.Right} />}
      <p className="absolute top-full left-1/2 mt-1.5 w-36 -translate-x-1/2 text-center text-sm leading-tight font-semibold">{data.label}</p>
    </div>
  );
}

function TrackEdge({ id, source, target, sourceHandleId, selected }: EdgeProps<FlowEdge>) {
  const { run, definition } = useInfo();
  const removeEdge = useEditor((s) => s.removeEdge);
  const trace = run?.steps.map((s) => ({ nodeId: s.nodeId, status: s.status, branch: branchOf(s.output) }));
  const edge = definition.edges.find((e) => e.id === id);
  // Only coloured once the step at the end has been decided.
  const travelled = trace?.some((s) => s.nodeId === target) && edge ? colors[edgeState(edge, trace)] : trace && run?.status !== "SUCCESS" && run?.status !== "FAILED" ? colors.SKIPPED : colors.idle;
  const from = useInternalNode(source)?.internals.positionAbsolute;
  const to = useInternalNode(target)?.internals.positionAbsolute;
  if (!from || !to) return null;
  // Drawn from centre to centre, like the track plan. The handles only exist to be grabbed.
  const a = { x: from.x + HALF, y: from.y + HALF };
  const b = { x: to.x + HALF, y: to.y + HALF };
  let { d, label } = track(a, b, false);
  let middle = { x: label.x - 14, y: label.y };
  if (b.x - a.x < 2 * HALF + 36) {
    const [path, x, y] = getSmoothStepPath({ sourceX: a.x + HALF, sourceY: a.y, targetX: b.x - HALF, targetY: b.y, offset: 24 });
    d = path;
    label = { x: x + 10, y: y - 8 };
    middle = { x, y };
  } else if (a.y === b.y) middle = { x: (a.x + b.x) / 2, y: a.y };
  return (
    <>
      <BaseEdge path={d} interactionWidth={26} style={{ stroke: selected ? "#dfa600" : travelled, transition: "stroke 200ms", strokeWidth: 7, strokeLinejoin: "round" }} />
      {sourceHandleId && <text x={label.x} y={label.y} fontSize={13} fontWeight={600} fill="#54617a">{sourceHandleId === "true" ? "ya" : "tidak"}</text>}
      {selected && (
        <EdgeLabelRenderer>
          <button type="button" aria-label="Putuskan sambungan" onClick={() => removeEdge(id)} className="nodrag nopan pointer-events-auto absolute grid size-7 place-items-center rounded-full border-2 border-ink bg-paper hover:bg-brand" style={{ transform: `translate(-50%, -50%) translate(${middle.x}px, ${middle.y}px)` }}>
            <X className="size-4" aria-hidden />
          </button>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

function ConnectionLine({ fromX, fromY, toX, toY, connectionStatus }: ConnectionLineComponentProps<FlowNode>) {
  return <path d={`M${fromX} ${fromY}L${toX} ${toY}`} fill="none" strokeWidth={7} strokeLinecap="round" stroke={connectionStatus === "invalid" ? "#bd271e" : connectionStatus === "valid" ? "#15713f" : "#7f8ca1"} />;
}

const nodeTypes = { WEBHOOK_TRIGGER: StepNode, CRON_TRIGGER: StepNode, HTTP_REQUEST: StepNode, AI_TRANSFORM: StepNode, IF_ELSE: StepNode, SEND_EMAIL: StepNode };
const edgeTypes = { track: TrackEdge };
/** Leaves room for the labels around the outer steps. */
export const fitViewOptions = { padding: { x: "9%", top: "70px", bottom: "90px" }, maxZoom: 1.1 } as const;

const ariaLabels = {
  "node.a11yDescription.default": "Tekan Enter untuk memilih langkah, tombol panah untuk memindahkannya, dan Delete untuk menghapusnya.",
  "node.a11yDescription.ariaLiveMessage": ({ x, y }: { direction: string; x: number; y: number }) => `Langkah dipindahkan ke ${x}, ${y}.`,
  "edge.a11yDescription.default": "Tekan Enter untuk memilih sambungan, lalu Delete untuk memutuskannya.",
  "controls.ariaLabel": "Tampilan kanvas",
  "controls.zoomIn.ariaLabel": "Perbesar",
  "controls.zoomOut.ariaLabel": "Perkecil",
  "controls.fitView.ariaLabel": "Tampilkan semua langkah",
  "minimap.ariaLabel": "Peta kecil",
  "handle.ariaLabel": "Titik sambung",
};

export function Canvas() {
  const store = useEditorStore();
  const nodes = useEditor((s) => s.nodes);
  const edges = useEditor((s) => s.edges);
  const { definition, notify, run } = useInfo();
  // Two branches share their first stretch. The one that was travelled is drawn last, so it stays visible.
  const layered = useMemo(() => {
    const skipped = new Set(run?.steps.filter((s) => s.status === "SKIPPED").map((s) => s.nodeId));
    const branches = new Map(run?.steps.map((s) => [s.nodeId, branchOf(s.output)]));
    const rank = (e: FlowEdge) => (skipped.has(e.target) || (e.sourceHandle && branches.has(e.source) && e.sourceHandle !== String(branches.get(e.source))) ? 0 : 1);
    return run ? edges.toSorted((a, b) => rank(a) - rank(b)) : edges;
  }, [edges, run]);
  const { screenToFlowPosition } = useReactFlow();
  const { changeNodes, changeEdges, remember, connect, add } = store.getState();
  const problemWith = (c: { source: string; target: string; sourceHandle?: string | null | undefined }) => connectionProblem(definition, c.source, c.target, c.sourceHandle ?? undefined);

  const onDragOver = (event: DragEvent) => {
    if (!event.dataTransfer.types.includes(DRAG_TYPE)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  };
  const onDrop = (event: DragEvent) => {
    const type = event.dataTransfer.getData(DRAG_TYPE);
    if (!(type in nodeTypes)) return;
    event.preventDefault();
    add(type as NodeType, screenToFlowPosition({ x: event.clientX, y: event.clientY }));
  };

  return (
    <ReactFlow<FlowNode, FlowEdge>
      nodes={nodes} edges={layered} nodeTypes={nodeTypes} edgeTypes={edgeTypes} nodeOrigin={[0.5, 0.5]}
      onNodesChange={changeNodes} onEdgesChange={changeEdges}
      onNodeDragStart={() => remember()}
      onBeforeDelete={async (items) => { if (items.nodes.length + items.edges.length) remember(); return true; }}
      isValidConnection={(c) => !problemWith(c)} onConnect={(c: Connection) => { connect(c); notify(null); }}
      onConnectEnd={(_, state) => {
        if (state.isValid !== false || !state.fromNode || !state.toNode) return;
        const forwards = state.fromHandle?.type === "source";
        const [from, to] = forwards ? [state.fromNode, state.toNode] : [state.toNode, state.fromNode];
        const reason = problemWith({ source: from.id, target: to.id, sourceHandle: (forwards ? state.fromHandle : state.toHandle)?.id });
        if (reason) notify(reason);
      }}
      onDragOver={onDragOver} onDrop={onDrop}
      connectionLineComponent={ConnectionLine} connectionRadius={34} deleteKeyCode={["Delete", "Backspace"]}
      zIndexMode="manual" fitView fitViewOptions={fitViewOptions} minZoom={0.3} maxZoom={1.75} ariaLabelConfig={ariaLabels}
    >
      <Background variant={BackgroundVariant.Lines} gap={28} color="#d8e0e9" />
      <Controls showInteractive={false} fitViewOptions={fitViewOptions} />
      <MiniMap pannable zoomable nodeColor="#14233c" nodeBorderRadius={10} maskColor="rgb(232 237 243 / 0.75)" className="max-sm:hidden" />
    </ReactFlow>
  );
}
