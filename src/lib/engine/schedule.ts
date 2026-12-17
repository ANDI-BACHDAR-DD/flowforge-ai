import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { asServer } from "@/lib/db/client";
import { workflows, workspaces } from "@/lib/db/schema";
import { appUrl } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { log } from "@/lib/log";
import { deleteWorkflow, saveWorkflow, version, type WorkflowInput } from "@/lib/workflows";
import { queueClient } from "./queue";

export const CRON_PATH = "/api/engine/cron";

/** Derived from the workflow, so registering twice changes one schedule instead of making two. */
const scheduleIdOf = (workflowId: string) => `flowforge-${workflowId}`;

const load = (workflowId: string) =>
  asServer(async (tx) => (await tx.select({
    id: workflows.id, workspaceId: workflows.workspaceId, isDemo: workspaces.isDemo, isActive: workflows.isActive,
    cron: workflows.cronExpression, scheduleId: workflows.qstashScheduleId, definition: workflows.definition,
  }).from(workflows).innerJoin(workspaces, eq(workspaces.id, workflows.workspaceId)).where(eq(workflows.id, workflowId)))[0]);

/**
 * Makes QStash match what is stored: one schedule for an active workflow with a cron trigger, none for any other.
 * The shared demo never gets a schedule, because every visitor can switch workflows on there.
 */
export async function syncSchedule(workflowId: string): Promise<void> {
  const workflow = await load(workflowId);
  if (!workflow) return;
  const remember = (scheduleId: string | null) => asServer((tx) => tx.update(workflows).set({ qstashScheduleId: scheduleId }).where(eq(workflows.id, workflowId)));

  if (workflow.isActive && workflow.cron && !workflow.isDemo) {
    const client = queueClient();
    if (!client) throw new AppError(503, "NO_SCHEDULER", "Jadwal belum bisa dipakai karena QStash belum dipasang di server.");
    const scheduleId = scheduleIdOf(workflowId);
    try {
      await client.schedules.create({ scheduleId, destination: appUrl(CRON_PATH), cron: workflow.cron, body: JSON.stringify({ workflowId }), headers: { "Content-Type": "application/json" }, retries: 3 });
    } catch (error) {
      log("error", "schedule.create_failed", { workflowId, error });
      throw new AppError(502, "SCHEDULE_FAILED", "QStash belum menerima jadwal ini. Mungkin layanannya sedang gangguan atau jatah jadwalnya habis.");
    }
    await remember(scheduleId);
  } else if (workflow.scheduleId) {
    if (await removeSchedule(workflowId)) await remember(null);
  }
}

/** A schedule that could not be removed does no harm: its next message finds no active workflow and removes it then. */
export async function removeSchedule(workflowId: string): Promise<boolean> {
  try {
    await queueClient()?.schedules.delete(scheduleIdOf(workflowId));
    return true;
  } catch (error) {
    if ((error as { status?: number }).status === 404) return true;
    log("warn", "schedule.delete_failed", { workflowId, error });
    return false;
  }
}

/** The workflow a schedule message is about, or null when it should no longer run by itself. */
export async function findScheduled(workflowId: string) {
  const workflow = await load(workflowId);
  const trigger = workflow?.definition.nodes.find((n) => n.type === "CRON_TRIGGER");
  return workflow?.isActive && !workflow.isDemo && trigger?.type === "CRON_TRIGGER" ? { ...workflow, payload: { scheduled: trigger.data.cron, timezone: trigger.data.timezone } } : null;
}

/** QStash repeats a message with the same id, so the run gets its id from there: one message, one run. */
export function runIdFor(messageId: string): string {
  const hex = createHash("sha256").update(messageId).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export type Saved = { version: string; isActive: boolean; problem: string | null };

/**
 * Saves a workflow and brings its schedule up to date. If QStash refuses, the changes stay saved but the workflow
 * is switched off, so "active" never promises a run that will not happen.
 */
export async function saveAndSchedule(userId: string, workspaceId: string, id: string, input: WorkflowInput): Promise<Saved> {
  const saved = await saveWorkflow(userId, workspaceId, id, input);
  try {
    await syncSchedule(id);
    return { version: saved, isActive: input.isActive, problem: null };
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    const [off] = await asServer((tx) => tx.update(workflows).set({ isActive: false }).where(eq(workflows.id, id)).returning({ version }));
    return { version: off?.version ?? saved, isActive: false, problem: `${error.message} Perubahanmu tersimpan, tetapi workflow dinonaktifkan.` };
  }
}

export async function deleteAndUnschedule(userId: string, workspaceId: string, id: string): Promise<void> {
  if (await deleteWorkflow(userId, workspaceId, id)) await removeSchedule(id);
}
