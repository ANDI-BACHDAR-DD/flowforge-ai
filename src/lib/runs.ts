import { and, asc, desc, eq, gt } from "drizzle-orm";
import { asUser } from "./db/client";
import { runs, steps } from "./db/schema";

export type RunDetail = NonNullable<Awaited<ReturnType<typeof getRun>>>;
export type RunStep = RunDetail["steps"][number];

/** One run with everything its steps recorded. Row-level security decides whether this person may see it. */
export const getRun = (userId: string, id: string) =>
  asUser(userId, async (tx) => {
    const [run] = await tx.select({
      id: runs.id, workflowId: runs.workflowId, status: runs.status, trigger: runs.triggerType, error: runs.errorSummary,
      createdAt: runs.createdAt, startedAt: runs.startedAt, completedAt: runs.completedAt,
    }).from(runs).where(eq(runs.id, id));
    if (!run) return null;
    const trail = await tx.select({
      nodeId: steps.nodeId, label: steps.nodeLabel, status: steps.status, input: steps.inputData, output: steps.outputData, error: steps.errorMessage, durationMs: steps.durationMs,
    }).from(steps).where(eq(steps.runId, id)).orderBy(asc(steps.executedAt));
    return { ...run, steps: trail };
  });

/** The newest test run started after a moment, for an editor that waits for someone to call the webhook. */
export const latestTestRun = (userId: string, workflowId: string, after: Date) =>
  asUser(userId, async (tx) =>
    (await tx.select({ id: runs.id }).from(runs).where(and(eq(runs.workflowId, workflowId), eq(runs.triggerType, "MANUAL_TEST"), gt(runs.createdAt, after))).orderBy(desc(runs.createdAt)).limit(1))[0]?.id ?? null);
