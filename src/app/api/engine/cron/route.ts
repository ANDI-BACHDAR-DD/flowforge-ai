import { z } from "zod";
import { isFromQueue, work } from "@/lib/engine/queue";
import { createRun } from "@/lib/engine/run";
import { CRON_PATH, findScheduled, removeSchedule, runIdFor } from "@/lib/engine/schedule";
import { AppError } from "@/lib/errors";
import { route } from "@/lib/http";

export const maxDuration = 120;

const message = z.object({ workflowId: z.uuid() });

/** Called by a QStash schedule. The run is created and executed here, which costs one message instead of two. */
export const POST = route("engine.cron", async (request) => {
  const body = await request.text();
  if (!(await isFromQueue(request, body, CRON_PATH))) throw new AppError(401, "UNAUTHORIZED", "Tanda tangan jadwal tidak valid.");
  const messageId = request.headers.get("upstash-message-id");
  if (!messageId) throw new AppError(400, "NO_MESSAGE_ID", "Pesan jadwal tidak punya id.");
  const { workflowId } = message.parse(JSON.parse(body));

  const workflow = await findScheduled(workflowId);
  if (!workflow) {
    await removeSchedule(workflowId);
    return { outcome: "stopped" };
  }
  const runId = await createRun({ id: runIdFor(messageId), workspaceId: workflow.workspaceId, workflowId, definition: workflow.definition, trigger: "CRON", payload: workflow.payload });
  return { outcome: await work(runId) };
});
