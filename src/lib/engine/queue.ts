import { Client, Receiver } from "@upstash/qstash";
import { after } from "next/server";
import { appUrl, env } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { log } from "@/lib/log";
import { executeRun, tidyUp, type Outcome } from "./run";

export const WORKER_PATH = "/api/engine/execute";
const RETRIES = 3;

const queueReady = () => Boolean(env().QSTASH_TOKEN && env().QSTASH_CURRENT_SIGNING_KEY && env().QSTASH_NEXT_SIGNING_KEY);

/** Null when QStash is not set up on this server. */
export function queueClient(): Client | null {
  const { QSTASH_TOKEN, QSTASH_URL } = env();
  return queueReady() ? new Client({ token: QSTASH_TOKEN!, ...(QSTASH_URL && { baseUrl: QSTASH_URL }) }) : null;
}

/**
 * Hands a run to the background, so whoever triggered it gets an answer at once.
 * QStash keeps the message until a worker confirms it, and tries again with growing pauses. Without QStash,
 * or while it is down, the run happens after the response in this same function.
 */
export async function enqueueRun(runId: string): Promise<void> {
  const client = queueClient();
  if (client) {
    try {
      await client.publishJSON({ url: appUrl(WORKER_PATH), body: { runId }, retries: RETRIES });
      return;
    } catch (error) {
      log("error", "queue.publish_failed", { runId, error });
    }
  }
  after(() => runHere(runId));
}

/** One turn of a worker. Errors travel on to QStash, which then sends the message again. */
export async function work(runId: string): Promise<Outcome> {
  const outcome = await executeRun(runId);
  if (outcome === "busy") throw new AppError(503, "BUSY", "Eksekusi ini sedang dikerjakan worker lain.");
  if (outcome === "continue") await enqueueRun(runId);
  await tidyUp().catch((error: unknown) => log("warn", "engine.tidy_failed", { error }));
  return outcome;
}

async function runHere(runId: string) {
  for (let attempt = 1; attempt <= RETRIES; attempt++) {
    try {
      while ((await executeRun(runId)) === "continue");
      return;
    } catch (error) {
      log("error", "run.crashed", { runId, attempt, error });
      await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
    }
  }
}

/** Only QStash knows the signing keys, so nobody else can start work by calling a worker address. A signature is tied to one address. */
export async function isFromQueue(request: Request, body: string, path: string): Promise<boolean> {
  const signature = request.headers.get("upstash-signature");
  if (!signature || !queueReady()) return false;
  return new Receiver({ currentSigningKey: env().QSTASH_CURRENT_SIGNING_KEY!, nextSigningKey: env().QSTASH_NEXT_SIGNING_KEY! })
    .verify({ signature, body, url: appUrl(path) })
    .catch(() => false);
}
