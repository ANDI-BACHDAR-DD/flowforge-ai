import type { WorkflowDefinition } from "@/lib/workflow/definition";
import { depths } from "@/lib/workflow/graph";
import { nodeNames } from "@/lib/workflow/nodes";
import { edgeState, type TraceStep } from "@/lib/workflow/trace";
import { icons, Plate } from "./node-plate";
import { place, track } from "./track";

const colors = { idle: "#14233c", SUCCESS: "#15713f", FAILED: "#bd271e", SKIPPED: "#bcc8d6" };
const words = { SUCCESS: "berhasil", FAILED: "gagal", SKIPPED: "dilewati" };
const STEP_MS = 170;

/** Breaks a label into short lines, for the narrow space beside a node. */
function lines(label: string): string[] {
  return label.split(" ").reduce<string[]>((all, word) => {
    const last = all.at(-1);
    return last !== undefined && `${last} ${word}`.length <= 8 ? [...all.slice(0, -1), `${last} ${word}`] : [...all, word];
  }, []);
}

type Props = { definition: WorkflowDefinition; steps?: TraceStep[] | undefined };

function Plan({ definition, steps, vertical }: Props & { vertical: boolean }) {
  const { edges } = definition;
  const nodes = definition.nodes.map((n) => ({ ...n, at: place(n.position, vertical) }));
  const xs = nodes.map((n) => n.at.x);
  const ys = nodes.map((n) => n.at.y);
  const pad = vertical ? { left: 46, right: 122, top: 34, bottom: 30 } : { left: 72, right: 72, top: 36, bottom: 56 };
  const left = Math.min(...xs) - pad.left;
  const top = Math.min(...ys) - pad.top;
  const width = Math.max(...xs) + pad.right - left;
  const height = Math.max(...ys) + pad.bottom - top;

  const depth = depths(definition);
  const delay = (id: string) => `${(depth.get(id) ?? 0) * STEP_MS}ms`;
  const statusOf = (id: string) => steps?.find((s) => s.nodeId === id)?.status;
  const description = nodes.map((n) => { const s = statusOf(n.id); return s ? `${n.data.label} ${words[s]}` : n.data.label; }).join(", ");
  const tracks = edges.flatMap((edge) => {
    const from = nodes.find((n) => n.id === edge.source);
    const to = nodes.find((n) => n.id === edge.target);
    return from && to ? [{ edge, state: edgeState(edge, steps), ...track(from.at, to.at, vertical) }] : [];
  });

  return (
    <svg viewBox={`${left} ${top} ${width} ${height}`} style={{ width, ...(!vertical && { minWidth: width * 0.72 }) }} className="mx-auto block h-auto max-w-full sm:mx-0" role="img" aria-label={`Jalur: ${description}`}>
      <g fill="none" strokeWidth={7} strokeLinejoin="round">
        {tracks.map(({ edge, state, d }) => <path key={edge.id} d={d} stroke={state === "idle" ? colors.idle : colors.SKIPPED} />)}
        {tracks.map(({ edge, state, d }) => (state === "SUCCESS" || state === "FAILED") && (
          <path key={edge.id} d={d} pathLength={1} stroke={colors[state]} className="track-lit" style={{ animationDelay: delay(edge.source) }} />
        ))}
      </g>
      {tracks.map(({ edge, label }) => edge.sourceHandle && <text key={edge.id} {...label} fontSize={13} fontWeight={600} fill="#54617a">{edge.sourceHandle === "true" ? "ya" : "tidak"}</text>)}
      {nodes.map((node) => {
        const Icon = icons[node.type];
        const status = statusOf(node.id);
        const off = steps !== undefined && (!status || status === "SKIPPED");
        const color = colors[status ?? (steps ? "SKIPPED" : "idle")];
        const text = vertical ? lines(node.data.label) : [node.data.label];
        return (
          <g key={node.id} transform={`translate(${node.at.x} ${node.at.y})`}>
            <title>{`${nodeNames[node.type]}: ${node.data.label}${status ? `, ${words[status]}` : ""}`}</title>
            <Plate type={node.type} fill={off ? "#ffffff" : color} stroke={color} strokeWidth={3} className="transition-[fill,stroke] duration-200" style={{ transitionDelay: delay(node.id) }} />
            <Icon x={-11} y={-11} width={22} height={22} color={off ? "#7f8ca1" : "#ffffff"} aria-hidden />
            {(status === "SUCCESS" || status === "FAILED") && (
              <g transform="translate(19 -19)">
                <circle r={9} fill="#ffffff" stroke={color} strokeWidth={2} />
                <path d={status === "SUCCESS" ? "M-4 0.5l3 3 5-6" : "M-3-3l6 6M3-3l-6 6"} fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
              </g>
            )}
            <text textAnchor={vertical ? "start" : "middle"} fontSize={14} fontWeight={600} fill={off ? "#667389" : "#14233c"}>
              {text.map((line, i) => <tspan key={i} x={vertical ? 34 : 0} y={vertical ? 5 + (i - (text.length - 1) / 2) * 17 : 45}>{line}</tspan>)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/** Draws a workflow as a track plan. With `steps`, the route that run took is lit. */
export function TrackDiagram(props: Props) {
  if (!props.definition.nodes.length) return null;
  return (
    <>
      <div className="hidden overflow-x-auto sm:block"><Plan {...props} vertical={false} /></div>
      <div className="sm:hidden"><Plan {...props} vertical /></div>
    </>
  );
}
