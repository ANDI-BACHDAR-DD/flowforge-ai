"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { attempt, type Result } from "@/lib/action";
import type { Json } from "@/lib/db/schema";
import { enqueueRun } from "@/lib/engine/queue";
import { createRun } from "@/lib/engine/run";
import { deleteAndUnschedule, saveAndSchedule, type Saved } from "@/lib/engine/schedule";
import { AppError } from "@/lib/errors";
import { rateLimit } from "@/lib/rate-limit";
import { APP_HOME } from "@/lib/safe-next";
import { createWorkflow, getDefinition, listenForTest, workflowInput, type WorkflowInput } from "@/lib/workflows";
import type { FormState } from "../../auth/actions";

export async function createWorkflowAction(_: FormState, form: FormData): Promise<FormState> {
  const example = form.get("example");
  const result = await attempt("createWorkflow", ({ user, workspace }) => createWorkflow(user.id, workspace.id, typeof example === "string" ? example : null));
  if (!result.ok) return { error: result.message };
  redirect(`/workflows/${result.data}/editor`);
}

/** Returns the new version, which the editor sends along with its next save, and whether the workflow is really active. */
export async function saveWorkflowAction(id: string, input: WorkflowInput): Promise<Result<Saved>> {
  const result = await attempt("saveWorkflow", ({ user, workspace }) => saveAndSchedule(user.id, workspace.id, z.uuid().parse(id), workflowInput.parse(input)));
  if (result.ok) revalidatePath(APP_HOME);
  return result;
}

const MAX_TEST_DATA = 64 * 1024;

/** Runs the saved workflow once with sample data. Unfinished steps are allowed: they fail with the reason. */
export async function testWorkflowAction(id: string, sample: string): Promise<Result<string>> {
  return attempt("testWorkflow", async ({ user, workspace }) => {
    const workflowId = z.uuid().parse(id);
    await rateLimit("test-run", workspace.id, 30, 60);
    const definition = await getDefinition(user.id, workspace.id, workflowId);
    const trigger = definition.nodes.find((n) => n.type === "CRON_TRIGGER");
    const payload: Json = trigger ? { scheduled: trigger.data.cron, timezone: trigger.data.timezone } : { body: parseSample(sample), query: {} };
    const runId = await createRun({ workspaceId: workspace.id, workflowId, definition, trigger: "MANUAL_TEST", payload });
    await enqueueRun(runId);
    return runId;
  });
}

function parseSample(sample: string): Json {
  if (sample.length > MAX_TEST_DATA) throw new AppError(413, "TOO_LARGE", "Data contoh paling besar 64 KB.");
  try {
    return JSON.parse(sample.trim() || "{}") as Json;
  } catch {
    throw new AppError(422, "INVALID_JSON", "Data contoh belum berupa JSON yang valid. Nama kolom dan teks perlu tanda kutip ganda.");
  }
}

/** Returns the moment the webhook started listening, so the editor can look for runs after it. */
export async function listenAction(id: string): Promise<Result<string>> {
  return attempt("listen", ({ user, workspace }) => listenForTest(user.id, workspace.id, z.uuid().parse(id)));
}

export async function deleteWorkflowAction(id: string): Promise<Result<void>> {
  const result = await attempt("deleteWorkflow", ({ user, workspace }) => deleteAndUnschedule(user.id, workspace.id, z.uuid().parse(id)));
  if (!result.ok) return result;
  revalidatePath(APP_HOME);
  redirect(APP_HOME);
}
