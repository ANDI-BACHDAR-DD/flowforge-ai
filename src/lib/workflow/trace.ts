import type { Json, StepStatus } from "@/lib/db/schema";
import type { WorkflowEdge } from "./definition";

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

/** The answer of a condition, read from its stored output. */
export const branchOf = (output: Json | undefined): boolean | null =>
  output && typeof output === "object" && !Array.isArray(output) && typeof output.result === "boolean" ? output.result : null;
