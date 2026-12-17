"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { attempt, type Result } from "@/lib/action";
import { APP_HOME } from "@/lib/safe-next";
import { createWorkflow, deleteWorkflow, saveWorkflow, workflowInput, type WorkflowInput } from "@/lib/workflows";
import type { FormState } from "../../auth/actions";

export async function createWorkflowAction(_: FormState, form: FormData): Promise<FormState> {
  const example = form.get("example");
  const result = await attempt("createWorkflow", ({ user, workspace }) => createWorkflow(user.id, workspace.id, typeof example === "string" ? example : null));
  if (!result.ok) return { error: result.message };
  redirect(`/workflows/${result.data}/editor`);
}

/** Returns the new version, which the editor sends along with its next save. */
export async function saveWorkflowAction(id: string, input: WorkflowInput): Promise<Result<string>> {
  const result = await attempt("saveWorkflow", ({ user, workspace }) => saveWorkflow(user.id, workspace.id, z.uuid().parse(id), workflowInput.parse(input)));
  if (result.ok) revalidatePath(APP_HOME);
  return result;
}

export async function deleteWorkflowAction(id: string): Promise<Result<void>> {
  const result = await attempt("deleteWorkflow", ({ user, workspace }) => deleteWorkflow(user.id, workspace.id, z.uuid().parse(id)));
  if (!result.ok) return result;
  revalidatePath(APP_HOME);
  redirect(APP_HOME);
}
