import { z } from "zod";
import { isFromQueue, WORKER_PATH, work } from "@/lib/engine/queue";
import { AppError } from "@/lib/errors";
import { route } from "@/lib/http";

export const maxDuration = 120;

const message = z.object({ runId: z.uuid() });

/** Called by QStash only. A 5xx answer makes QStash try again later. */
export const POST = route("engine.execute", async (request) => {
  const body = await request.text();
  if (!(await isFromQueue(request, body, WORKER_PATH))) throw new AppError(401, "UNAUTHORIZED", "Tanda tangan antrean tidak valid.");
  return { outcome: await work(message.parse(JSON.parse(body)).runId) };
});
