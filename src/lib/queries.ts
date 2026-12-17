import { desc, eq, inArray, lte, sql } from "drizzle-orm";
import { asUser } from "./db/client";
import { runs, steps, workflows, type RunStatus, type RunTrigger } from "./db/schema";
import type { TraceStep } from "./workflow/trace";

const RECENT_RUNS = 10;

export type RunSummary = {
  id: string; status: RunStatus; trigger: RunTrigger;
  at: string; durationMs: number | null; error: string | null; steps: TraceStep[];
};

/** Every workflow in the workspace with its latest runs, in three queries however many workflows there are. */
export const listWorkflows = (userId: string, workspaceId: string) =>
  asUser(userId, async (tx) => {
    const list = await tx.select({ id: workflows.id, name: workflows.name, description: workflows.description, isActive: workflows.isActive, definition: workflows.definition })
      .from(workflows).where(eq(workflows.workspaceId, workspaceId)).orderBy(desc(workflows.createdAt));

    const ranked = tx.select({
      id: runs.id, workflowId: runs.workflowId, status: runs.status, trigger: runs.triggerType, error: runs.errorSummary, createdAt: runs.createdAt,
      durationMs: sql<number | null>`extract(epoch from ${runs.completedAt} - ${runs.startedAt})::float8 * 1000`.as("duration_ms"),
      position: sql<number>`row_number() over (partition by ${runs.workflowId} order by ${runs.createdAt} desc)`.as("position"),
    }).from(runs).where(eq(runs.workspaceId, workspaceId)).as("ranked");
    const recent = await tx.select().from(ranked).where(lte(ranked.position, RECENT_RUNS)).orderBy(desc(ranked.createdAt));

    const trace = recent.length
      ? await tx.select({ runId: steps.runId, nodeId: steps.nodeId, status: steps.status, branch: sql<boolean | null>`case when ${steps.nodeType} = 'IF_ELSE' then (${steps.outputData} ->> 'result')::boolean end` })
        .from(steps).where(inArray(steps.runId, recent.map((r) => r.id)))
      : [];
    const stepsOf = Map.groupBy(trace, (s) => s.runId);
    const runsOf = Map.groupBy(recent, (r) => r.workflowId);

    return list.map((w) => ({
      ...w,
      runs: (runsOf.get(w.id) ?? []).map((r): RunSummary => ({
        id: r.id, status: r.status, trigger: r.trigger, error: r.error, durationMs: r.durationMs, at: r.createdAt.toISOString(),
        steps: (stepsOf.get(r.id) ?? []).map(({ nodeId, status, branch }) => ({ nodeId, status, branch })),
      })),
    }));
  });

/** Definitions only, to work out which workflow uses which secret. */
export const listDefinitions = (userId: string, workspaceId: string) =>
  asUser(userId, (tx) => tx.select({ name: workflows.name, definition: workflows.definition }).from(workflows).where(eq(workflows.workspaceId, workspaceId)));
