import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { asServer, pgCode } from "@/lib/db/client";
import { runs, steps, workflows, workspaces, type Json, type RunTrigger } from "@/lib/db/schema";
import { log } from "@/lib/log";
import { readSecrets } from "@/lib/secrets";
import type { WorkflowDefinition } from "@/lib/workflow/definition";
import { topologicalOrder } from "@/lib/workflow/graph";
import { usedSecrets } from "@/lib/workflow/nodes";
import { branchOf, edgeState, type TraceStep } from "@/lib/workflow/trace";
import { setupProblems } from "@/lib/workflow/validate";
import { StepError } from "./errors";
import { toStored } from "./render";
import { prepareStep, type StepContext } from "./steps";

/** Longer than a worker can live (see maxDuration), so a lease never runs out while its worker is still busy. */
const LEASE = sql`now() + interval '150 seconds'`;
/** After this much work the run goes back to the queue and a fresh worker continues it. */
const BUDGET_MS = 45_000;

type NewRun = { workspaceId: string; workflowId: string; definition: WorkflowDefinition; trigger: RunTrigger; payload: Json; replayOf?: string; /** Set when the same request may arrive twice and must not start two runs. */ id?: string };

export const createRun = ({ id = randomUUID(), workspaceId, workflowId, definition, trigger, payload, replayOf }: NewRun) =>
  asServer(async (tx) => {
    await tx.insert(runs).values({ id, workspaceId, workflowId, definition, triggerType: trigger, triggerPayload: toStored(payload), replayOf: replayOf ?? null }).onConflictDoNothing({ target: runs.id });
    return id;
  });

/**
 * finished  nothing left to do, also when the run no longer exists
 * continue  the time budget is used up; queue it again
 * busy      another worker holds the lease; try again later
 */
export type Outcome = "finished" | "continue" | "busy";

/**
 * Executes a run, or carries on where an earlier worker stopped. Every finished step is stored at once, so a
 * crash loses at most the step that was under way. Delivering the same message twice is harmless.
 */
export async function executeRun(runId: string, budgetMs = BUDGET_MS): Promise<Outcome> {
  const [run] = await asServer((tx) =>
    tx.update(runs).set({ status: "RUNNING", startedAt: sql`coalesce(${runs.startedAt}, now())`, leaseUntil: LEASE })
      .where(and(eq(runs.id, runId), inArray(runs.status, ["PENDING", "RUNNING"]), or(isNull(runs.leaseUntil), lt(runs.leaseUntil, sql`now()`))))
      .returning());
  if (!run) {
    const [current] = await asServer((tx) => tx.select({ status: runs.status }).from(runs).where(eq(runs.id, runId)));
    return current?.status === "RUNNING" || current?.status === "PENDING" ? "busy" : "finished";
  }

  try {
    return await walk(run, Date.now() + budgetMs);
  } catch (error) {
    // The run was deleted while it was working, for example by a demo reset.
    if (pgCode(error) === "23503") return "finished";
    await asServer((tx) => tx.update(runs).set({ leaseUntil: null }).where(eq(runs.id, runId))).catch(() => {});
    throw error;
  }
}

async function walk(run: typeof runs.$inferSelect, deadline: number): Promise<Outcome> {
  const { definition, workspaceId } = run;
  const [done, [workspace], secrets] = await Promise.all([
    asServer((tx) => tx.select().from(steps).where(eq(steps.runId, run.id))),
    asServer((tx) => tx.select({ isDemo: workspaces.isDemo }).from(workspaces).where(eq(workspaces.id, workspaceId))),
    readSecrets(workspaceId, [...usedSecrets(definition)]),
  ]);
  const secretValues = [...secrets.values()];
  const trace: TraceStep[] = done.map((s) => ({ nodeId: s.nodeId, status: s.status, branch: branchOf(s.outputData) }));
  const outputs = new Map<string, Json>(done.flatMap((s) => (s.status === "SUCCESS" ? [[s.nodeId, s.outputData] as const] : [])));
  const context: StepContext = {
    runId: run.id, workspaceId, isDemo: workspace?.isDemo ?? false, payload: run.triggerPayload,
    scope: { outputs, secret: (name) => secrets.get(name) ?? "" },
  };
  const problems = setupProblems(definition, [...secrets.keys()]);
  let failure = done.find((s) => s.status === "FAILED")?.errorMessage ?? null;

  for (const nodeId of topologicalOrder(definition)) {
    if (trace.some((s) => s.nodeId === nodeId)) continue;
    const node = definition.nodes.find((n) => n.id === nodeId)!;
    const incoming = definition.edges.filter((e) => e.target === nodeId);
    // A step runs when at least one route really reached it. Where two branches meet, one of them is enough.
    const isStart = nodeId === definition.nodes.find((n) => n.type === "WEBHOOK_TRIGGER" || n.type === "CRON_TRIGGER")?.id;
    const reached = !failure && (isStart || incoming.some((e) => edgeState(e, [...trace, { nodeId, status: "SUCCESS", branch: null }]) === "SUCCESS"));
    const row = { workspaceId, runId: run.id, nodeId, nodeType: node.type, nodeLabel: node.data.label };

    if (!reached) {
      await asServer((tx) => tx.insert(steps).values({ ...row, status: "SKIPPED" }).onConflictDoNothing());
      trace.push({ nodeId, status: "SKIPPED", branch: null });
      continue;
    }
    if (Date.now() > deadline) {
      await asServer((tx) => tx.update(runs).set({ leaseUntil: null }).where(eq(runs.id, run.id)));
      return "continue";
    }

    const startedAt = new Date();
    let input: Json = null;
    let output: Json = null;
    let error: string | null = null;
    try {
      const problem = problems.find((p) => p.nodeId === nodeId);
      if (problem) throw new StepError(problem.message);
      const step = prepareStep(node, context);
      input = step.input;
      output = toStored(await step.execute(), secretValues);
    } catch (cause) {
      if (!(cause instanceof StepError)) throw cause;
      error = String(toStored(cause.message, secretValues));
    }
    const status = error ? ("FAILED" as const) : ("SUCCESS" as const);
    await asServer((tx) => tx.insert(steps).values({
      ...row, status, inputData: toStored(input, secretValues), outputData: output, errorMessage: error, durationMs: Date.now() - startedAt.getTime(), executedAt: startedAt,
    }).onConflictDoNothing());
    trace.push({ nodeId, status, branch: branchOf(output) });
    if (error) failure = error;
    else outputs.set(nodeId, output);
  }

  await asServer((tx) => tx.update(runs).set({ status: failure ? "FAILED" : "SUCCESS", errorSummary: failure, completedAt: sql`now()`, leaseUntil: null }).where(eq(runs.id, run.id)));
  log("info", "run.finished", { runId: run.id, workflowId: run.workflowId, status: failure ? "FAILED" : "SUCCESS", steps: trace.length });
  return "finished";
}

/** Closes runs that no worker will ever finish, and forgets old rate-limit counters. Cheap enough to do after every run. */
export const tidyUp = () =>
  asServer(async (tx) => {
    await tx.update(runs).set({ status: "FAILED", errorSummary: "Eksekusi terhenti sebelum selesai.", startedAt: sql`coalesce(${runs.startedAt}, ${runs.createdAt})`, completedAt: sql`now()`, leaseUntil: null })
      .where(and(inArray(runs.status, ["PENDING", "RUNNING"]), lt(runs.createdAt, sql`now() - interval '1 hour'`), or(isNull(runs.leaseUntil), lt(runs.leaseUntil, sql`now()`))));
    await tx.execute(sql`delete from flowforge_private.rate_limits where window_start < now() - interval '2 days'`);
  });

export type WebhookTarget = { id: string; workspaceId: string; isDemo: boolean; isActive: boolean; definition: WorkflowDefinition };

export const findByWebhook = (token: string) =>
  asServer(async (tx): Promise<WebhookTarget | undefined> =>
    (await tx.select({ id: workflows.id, workspaceId: workflows.workspaceId, isDemo: workspaces.isDemo, isActive: workflows.isActive, definition: workflows.definition })
      .from(workflows).innerJoin(workspaces, eq(workspaces.id, workflows.workspaceId)).where(eq(workflows.webhookToken, token)))[0]);

/** True once for each time someone pressed "wait for data" in the editor. */
export const takeTestSlot = (workflowId: string) =>
  asServer(async (tx) => (await tx.update(workflows).set({ listeningUntil: null }).where(and(eq(workflows.id, workflowId), sql`${workflows.listeningUntil} > now()`)).returning({ id: workflows.id })).length > 0);
