import { and, asc, desc, eq, gt, sql } from "drizzle-orm";
import { z } from "zod";
import { asUser } from "./db/client";
import { runs, runStatus, runTrigger, steps, workflows, type RunStatus, type RunTrigger } from "./db/schema";
import { notFound } from "./errors";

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

export type RunContext = NonNullable<Awaited<ReturnType<typeof getRunContext>>>;

/** What the inspector shows around a run and what never changes while it is running. */
export const getRunContext = (userId: string, workspaceId: string, id: string) =>
  asUser(userId, async (tx) => {
    const [run] = await tx.select({
      workflowName: workflows.name, definition: runs.definition, replayOf: runs.replayOf,
      edited: sql<boolean>`${runs.definition} <> ${workflows.definition}`,
    }).from(runs).innerJoin(workflows, eq(workflows.id, runs.workflowId)).where(and(eq(runs.id, id), eq(runs.workspaceId, workspaceId)));
    if (!run) return null;
    const brief = { id: runs.id, status: runs.status, at: runs.createdAt };
    const [original] = run.replayOf ? await tx.select(brief).from(runs).where(eq(runs.id, run.replayOf)) : [];
    const replays = await tx.select(brief).from(runs).where(eq(runs.replayOf, id)).orderBy(desc(runs.createdAt)).limit(5);
    return { ...run, original: original ?? null, replays };
  });

/** The data a run started with, together with the workflow as it is saved now. */
export const getReplay = (userId: string, workspaceId: string, id: string) =>
  asUser(userId, async (tx) => {
    const [run] = await tx.select({ workflowId: runs.workflowId, payload: runs.triggerPayload, definition: workflows.definition })
      .from(runs).innerJoin(workflows, eq(workflows.id, runs.workflowId)).where(and(eq(runs.id, id), eq(runs.workspaceId, workspaceId)));
    if (!run) throw notFound("Eksekusi");
    return run;
  });

/** The newest test run started after a moment, for an editor that waits for someone to call the webhook. */
export const latestTestRun = (userId: string, workflowId: string, after: Date) =>
  asUser(userId, async (tx) =>
    (await tx.select({ id: runs.id }).from(runs).where(and(eq(runs.workflowId, workflowId), eq(runs.triggerType, "MANUAL_TEST"), gt(runs.createdAt, after))).orderBy(desc(runs.createdAt)).limit(1))[0]?.id ?? null);

const PAGE = 25;
// A cursor is the exact moment and id of the last row shown. Offsets would skip or repeat rows when new runs arrive.
const cursor = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z)_(.{36})$/;
const isCursor = (text: string) => { const [, time = "", id] = cursor.exec(text) ?? []; return !Number.isNaN(Date.parse(time)) && z.uuid().safeParse(id).success; };

/** Filters come from the address bar, so anything unknown is simply ignored. */
export const historyFilters = z.object({
  workflow: z.uuid().optional().catch(undefined),
  status: z.enum(runStatus.enumValues).optional().catch(undefined),
  trigger: z.enum(runTrigger.enumValues).optional().catch(undefined),
  before: z.string().refine(isCursor).optional().catch(undefined),
});
export type HistoryFilters = z.infer<typeof historyFilters>;

export type HistoryRow = { id: string; workflowId: string; workflowName: string; status: RunStatus; trigger: RunTrigger; error: string | null; failedAt: string | null; at: Date; durationMs: number | null };

/** One page of the workspace's history, newest first, and the cursor of the next page if there is one. */
export const listRuns = (userId: string, workspaceId: string, { workflow, status, trigger, before }: HistoryFilters) =>
  asUser(userId, async (tx) => {
    const [, time, id] = before ? cursor.exec(before)! : [];
    const rows = await tx.select({
      id: runs.id, workflowId: runs.workflowId, workflowName: workflows.name, status: runs.status, trigger: runs.triggerType, error: runs.errorSummary, at: runs.createdAt,
      failedAt: steps.nodeLabel,
      durationMs: sql<number | null>`extract(epoch from ${runs.completedAt} - ${runs.startedAt})::float8 * 1000`,
      cursor: sql<string>`to_char(${runs.createdAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') || '_' || ${runs.id}`,
    }).from(runs)
      .innerJoin(workflows, eq(workflows.id, runs.workflowId))
      .leftJoin(steps, and(eq(steps.runId, runs.id), eq(steps.status, "FAILED")))
      .where(and(
        eq(runs.workspaceId, workspaceId),
        workflow ? eq(runs.workflowId, workflow) : undefined,
        status ? eq(runs.status, status) : undefined,
        trigger ? eq(runs.triggerType, trigger) : undefined,
        time && id ? sql`(${runs.createdAt}, ${runs.id}) < (${time}::timestamptz, ${id}::uuid)` : undefined,
      ))
      .orderBy(desc(runs.createdAt), desc(runs.id)).limit(PAGE + 1);
    const page: HistoryRow[] = rows.slice(0, PAGE);
    return { rows: page, next: rows.length > PAGE ? rows[PAGE - 1]!.cursor : null };
  });

export const listWorkflowNames = (userId: string, workspaceId: string) =>
  asUser(userId, (tx) => tx.select({ id: workflows.id, name: workflows.name }).from(workflows).where(eq(workflows.workspaceId, workspaceId)).orderBy(asc(workflows.name)));
