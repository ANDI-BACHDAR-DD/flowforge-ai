import type { StepStatus } from "@/lib/db/schema";
import type { WorkflowDefinition, WorkflowEdge } from "./definition";

/** What one run did at one node. `branch` is the answer of an IF_ELSE node. */
export type TraceStep = { nodeId: string; status: StepStatus; branch: boolean | null };
export type EdgeState = "idle" | "SUCCESS" | "FAILED" | "SKIPPED";

/** An edge is lit when the run really travelled along it, not merely when both ends ran. */
export function edgeState(edge: WorkflowEdge, steps: TraceStep[] | undefined): EdgeState {
  if (!steps) return "idle";
  const source = steps.find((s) => s.nodeId === edge.source);
  const target = steps.find((s) => s.nodeId === edge.target);
  if (source?.status !== "SUCCESS" || !target || target.status === "SKIPPED") return "SKIPPED";
  if (edge.sourceHandle && edge.sourceHandle !== String(source.branch)) return "SKIPPED";
  return target.status;
}

/** Distance of each node from the trigger, used to light the track in travel order. */
export function depths(definition: WorkflowDefinition): Map<string, number> {
  const depth = new Map(definition.nodes.map((n) => [n.id, 0]));
  // The longest path has at most nodes - 1 edges, so this ends even for a circular graph.
  for (let pass = 1; pass < definition.nodes.length; pass++) {
    for (const e of definition.edges) depth.set(e.target, Math.max(depth.get(e.target) ?? 0, Math.min(pass, (depth.get(e.source) ?? 0) + 1)));
  }
  return depth;
}
