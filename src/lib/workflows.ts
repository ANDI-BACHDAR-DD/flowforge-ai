import { and, count, desc, eq, isNotNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { asUser } from "./db/client";
import { runs, secrets, steps, workflows, workspaces, type Json } from "./db/schema";
import { at, demoWorkflows } from "./demo/data";
import { appUrl } from "./env";
import { AppError, notFound } from "./errors";
import { cronWithZone } from "./workflow/cron";
import { definitionSchema, type WorkflowDefinition } from "./workflow/definition";
import { newNode } from "./workflow/nodes";
import { newWebhookToken } from "./workflow/token";
import { setupProblems, structureProblems } from "./workflow/validate";

const MAX_WORKFLOWS = 50;
/** QStash counts schedules for the whole app, and the free plan stops at ten. */
const MAX_SCHEDULES = 2;

/** Text because JavaScript dates drop the microseconds PostgreSQL keeps, and this value is compared exactly. */
export const version = sql<string>`${workflows.updatedAt}::text`;

const owned = (workspaceId: string, id: string) => and(eq(workflows.id, id), eq(workflows.workspaceId, workspaceId));

export const workflowInput = z.object({
  name: z.string().trim().min(2, "Nama workflow minimal 2 huruf.").max(120, "Nama workflow terlalu panjang."),
  description: z.string().trim().max(500, "Deskripsi paling banyak 500 huruf."),
  isActive: z.boolean(),
  definition: definitionSchema,
  version: z.string().max(40),
});
export type WorkflowInput = z.infer<typeof workflowInput>;

/** Everything the editor needs, including the latest real output of each step for the suggestions. */
export const getWorkflow = (userId: string, workspaceId: string, id: string) =>
  asUser(userId, async (tx) => {
    const [workflow] = await tx.select({
      id: workflows.id, name: workflows.name, description: workflows.description, isActive: workflows.isActive,
      definition: workflows.definition, webhookToken: workflows.webhookToken, version,
    }).from(workflows).where(owned(workspaceId, id));
    if (!workflow) return null;

    const outputs = await tx.selectDistinctOn([steps.nodeId], { nodeId: steps.nodeId, output: steps.outputData }).from(steps)
      .innerJoin(runs, eq(runs.id, steps.runId))
      .where(and(eq(runs.workflowId, id), eq(steps.status, "SUCCESS"), isNotNull(steps.outputData)))
      .orderBy(steps.nodeId, desc(steps.executedAt));
    const samples: Record<string, Json> = Object.fromEntries(outputs.map((o) => [o.nodeId, o.output]));
    return { ...workflow, samples };
  });

/** Starts empty, or as a copy of one of the demo workflows. */
export const createWorkflow = (userId: string, workspaceId: string, example: string | null) =>
  asUser(userId, async (tx) => {
    const [total] = await tx.select({ n: count() }).from(workflows).where(eq(workflows.workspaceId, workspaceId));
    if (total!.n >= MAX_WORKFLOWS) throw new AppError(409, "LIMIT", `Satu ruang kerja menampung paling banyak ${MAX_WORKFLOWS} workflow.`);
    const source = demoWorkflows.find((w) => w.name === example);
    const definition: WorkflowDefinition = (source && at(appUrl(), source.definition)) ?? { nodes: [newNode("WEBHOOK_TRIGGER", { x: 0, y: 0 }, [])], edges: [] };
    const [created] = await tx.insert(workflows).values({
      workspaceId, name: source?.name ?? "Workflow baru", description: source?.description ?? "", definition,
      cronExpression: cronOf(definition), webhookToken: newWebhookToken(),
    }).returning({ id: workflows.id });
    return created!.id;
  });

/**
 * Stores the whole workflow. The graph is checked again here, because the editor's own check runs in a browser
 * anyone can change. `version` is the one the editor loaded: if someone else saved since, nothing is overwritten.
 */
export const saveWorkflow = (userId: string, workspaceId: string, id: string, input: WorkflowInput) =>
  asUser(userId, async (tx) => {
    const { name, description, definition, isActive } = input;
    const [broken] = structureProblems(definition);
    if (broken) throw new AppError(422, "INVALID_GRAPH", broken.message);
    if (isActive) {
      const names = await tx.select({ name: secrets.keyName }).from(secrets).where(eq(secrets.workspaceId, workspaceId));
      const missing = setupProblems(definition, names.map((s) => s.name));
      if (missing.length) throw new AppError(422, "INCOMPLETE", `Workflow aktif harus lengkap. Masih ada ${missing.length} hal yang perlu diperbaiki.`);
      if (cronOf(definition)) {
        const [others] = await tx.select({ n: count() }).from(workflows).innerJoin(workspaces, eq(workspaces.id, workflows.workspaceId))
          .where(and(eq(workflows.workspaceId, workspaceId), ne(workflows.id, id), eq(workflows.isActive, true), isNotNull(workflows.cronExpression), eq(workspaces.isDemo, false)));
        if (others!.n >= MAX_SCHEDULES) throw new AppError(409, "LIMIT", `Satu ruang kerja bisa punya paling banyak ${MAX_SCHEDULES} jadwal aktif. Nonaktifkan salah satunya dulu.`);
      }
    }

    const [saved] = await tx.update(workflows).set({ name, description, definition, isActive, cronExpression: cronOf(definition) })
      .where(and(owned(workspaceId, id), sql`${workflows.updatedAt} = ${input.version}::timestamptz`)).returning({ version });
    if (saved) return saved.version;
    const [current] = await tx.select({ id: workflows.id }).from(workflows).where(owned(workspaceId, id));
    throw current
      ? new AppError(409, "CONFLICT", "Workflow ini baru saja disimpan dari tab atau orang lain.")
      : notFound("Workflow");
  });

/** The saved graph, for a test run. */
export const getDefinition = (userId: string, workspaceId: string, id: string) =>
  asUser(userId, async (tx) => {
    const [row] = await tx.select({ definition: workflows.definition }).from(workflows).where(owned(workspaceId, id));
    if (!row) throw notFound("Workflow");
    return row.definition;
  });

/** Opens the webhook for one test event, also while the workflow is inactive. */
export const listenForTest = (userId: string, workspaceId: string, id: string) =>
  asUser(userId, async (tx) => {
    const rows = await tx.update(workflows).set({ listeningUntil: sql`now() + interval '5 minutes'` }).where(owned(workspaceId, id)).returning({ id: workflows.id, now: sql<string>`now()` });
    if (!rows[0]) throw notFound("Workflow");
    return rows[0].now;
  });

/** Returns whether a schedule was registered for it. */
export const deleteWorkflow = (userId: string, workspaceId: string, id: string) =>
  asUser(userId, async (tx) => {
    const gone = await tx.delete(workflows).where(owned(workspaceId, id)).returning({ scheduleId: workflows.qstashScheduleId });
    if (!gone[0]) throw notFound("Workflow");
    return gone[0].scheduleId !== null;
  });

function cronOf({ nodes }: WorkflowDefinition): string | null {
  const trigger = nodes.find((n) => n.type === "CRON_TRIGGER");
  return trigger ? cronWithZone(trigger.data.cron, trigger.data.timezone) : null;
}
