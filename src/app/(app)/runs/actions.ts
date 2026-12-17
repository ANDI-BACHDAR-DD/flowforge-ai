"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import type { FormState } from "@/app/auth/actions";
import { attempt } from "@/lib/action";
import { enqueueRun } from "@/lib/engine/queue";
import { createRun } from "@/lib/engine/run";
import { rateLimit } from "@/lib/rate-limit";
import { getReplay } from "@/lib/runs";

/** The same data on the workflow as it is saved now, because a replay usually follows a fix. The old run stays as it was. */
export async function replayRunAction(id: string): Promise<FormState> {
  const result = await attempt("replayRun", async ({ user, workspace }) => {
    const replayOf = z.uuid().parse(id);
    await rateLimit("test-run", workspace.id, 30, 60);
    const runId = await createRun({ workspaceId: workspace.id, trigger: "REPLAY", replayOf, ...(await getReplay(user.id, workspace.id, replayOf)) });
    await enqueueRun(runId);
    return runId;
  });
  if (!result.ok) return { error: result.message };
  redirect(`/runs/${result.data}`);
}
