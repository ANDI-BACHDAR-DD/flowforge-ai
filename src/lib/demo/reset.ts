import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { encryptSecret } from "@/lib/crypto";
import { asServer } from "@/lib/db/client";
import { runs, secrets, steps, workflows, workspaces } from "@/lib/db/schema";
import { newWebhookToken } from "@/lib/workflow/token";
import { appUrl } from "../env";
import { at, demoSecrets, demoWorkflows } from "./data";

export const DEMO_SLUG = "nusantara-tech-ops";
export const DEMO_EMAIL = "demo@flowforge.ai";

/**
 * Rebuilds the demo workspace in one transaction. With `olderThanHours` it only runs when the last reset is
 * older than that, so visitors arriving together share one reset. Returns whether anything was rebuilt.
 */
export async function resetDemo(options: { olderThanHours?: number } = {}): Promise<boolean> {
  return asServer(async (tx) => {
    const [workspace] = await tx.select().from(workspaces).where(and(eq(workspaces.slug, DEMO_SLUG), eq(workspaces.isDemo, true))).for("update");
    if (!workspace) return false;
    const now = Date.now();
    if (options.olderThanHours && workspace.demoResetAt && now - workspace.demoResetAt.getTime() < options.olderThanHours * 3600_000) return false;
    const workspaceId = workspace.id;

    // Keeping the webhook address across resets means a link someone copied still works.
    const before = await tx.select({ name: workflows.name, token: workflows.webhookToken }).from(workflows).where(eq(workflows.workspaceId, workspaceId));
    await tx.delete(workflows).where(eq(workflows.workspaceId, workspaceId));
    await tx.delete(secrets).where(eq(secrets.workspaceId, workspaceId));

    await tx.insert(secrets).values(Object.entries(at(appUrl(), demoSecrets)).map(([keyName, value]) => ({ workspaceId, keyName, encryptedValue: encryptSecret(value, { workspaceId, keyName }) })));

    for (const [i, demo] of demoWorkflows.entries()) {
      const definition = at(appUrl(), demo.definition);
      const createdAt = new Date(now - (14 + i) * 86_400_000);
      const [workflow] = await tx.insert(workflows).values({
        workspaceId, name: demo.name, description: demo.description, definition,
        webhookToken: before.find((w) => w.name === demo.name)?.token ?? newWebhookToken(),
        cronExpression: demo.cron ?? null, isActive: true, createdAt, updatedAt: createdAt,
      }).returning({ id: workflows.id });

      const history = demo.runs(now).map((run) => ({ ...run, id: randomUUID() }));
      const took = (run: (typeof history)[number]) => run.steps.reduce((sum, s) => sum + s.ms, 0);
      // Oldest first, so the run a replay points to already exists.
      const oldestFirst = history.toSorted((a, b) => a.at.getTime() - b.at.getTime());
      await tx.insert(runs).values(oldestFirst.map((run) => ({
        id: run.id, workspaceId, workflowId: workflow!.id, definition, triggerType: run.trigger, triggerPayload: run.payload,
        status: run.error ? ("FAILED" as const) : ("SUCCESS" as const), errorSummary: run.error ?? null,
        replayOf: run.replayOf === undefined ? null : history[run.replayOf]!.id,
        createdAt: run.at, startedAt: new Date(run.at.getTime() + 180), completedAt: new Date(run.at.getTime() + 180 + took(run)),
      })));

      await tx.insert(steps).values(history.flatMap((run) => {
        let clock = run.at.getTime() + 180;
        return run.steps.map((step) => {
          const node = demo.definition.nodes.find((n) => n.id === step.nodeId)!;
          const executedAt = new Date(clock);
          clock += step.ms;
          return {
            workspaceId, runId: run.id, nodeId: node.id, nodeType: node.type, nodeLabel: node.data.label, status: step.status,
            inputData: at(appUrl(), step.input ?? null), outputData: step.output ?? null, errorMessage: step.error ?? null, durationMs: step.ms, executedAt,
          };
        });
      }));
    }
    await tx.update(workspaces).set({ demoResetAt: sql`now()` }).where(eq(workspaces.id, workspaceId));
    return true;
  });
}
