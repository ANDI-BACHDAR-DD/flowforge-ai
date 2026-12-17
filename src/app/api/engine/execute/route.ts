import { z } from "zod";
import { enqueueRun, isFromQueue } from "@/lib/engine/queue";
import { executeRun, tidyUp } from "@/lib/engine/run";
import { AppError } from "@/lib/errors";
import { route } from "@/lib/http";
import { log } from "@/lib/log";

export const maxDuration = 120;

const message = z.object({ runId: z.uuid() });

/** Called by QStash only. A 5xx answer makes QStash try again later. */
export const POST = route("engine.execute", async (request) => {
  const body = await request.text();
  if (!(await isFromQueue(request, body))) throw new AppError(401, "UNAUTHORIZED", "Tanda tangan antrean tidak valid.");
  const { runId } = message.parse(JSON.parse(body));
  const outcome = await executeRun(runId);
  if (outcome === "busy") throw new AppError(503, "BUSY", "Eksekusi ini sedang dikerjakan worker lain.");
  if (outcome === "continue") await enqueueRun(runId);
  await tidyUp().catch((error: unknown) => log("warn", "engine.tidy_failed", { error }));
  return { outcome };
});
