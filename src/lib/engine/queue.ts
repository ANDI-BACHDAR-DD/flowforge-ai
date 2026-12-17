import { Client, Receiver } from "@upstash/qstash";
import { after } from "next/server";
import { appUrl, env } from "@/lib/env";
import { log } from "@/lib/log";
import { executeRun } from "./run";

const WORKER_PATH = "/api/engine/execute";
const RETRIES = 3;

const queueReady = () => Boolean(env().QSTASH_TOKEN && env().QSTASH_CURRENT_SIGNING_KEY && env().QSTASH_NEXT_SIGNING_KEY);

/**
 * Hands a run to the background, so whoever triggered it gets an answer at once.
 * QStash keeps the message until a worker confirms it, and tries again with growing pauses. Without QStash,
 * or while it is down, the run happens after the response in this same function.
 */
export async function enqueueRun(runId: string): Promise<void> {
  if (queueReady()) {
    try {
      const { QSTASH_TOKEN, QSTASH_URL } = env();
      await new Client({ token: QSTASH_TOKEN!, ...(QSTASH_URL && { baseUrl: QSTASH_URL }) }).publishJSON({ url: appUrl(WORKER_PATH), body: { runId }, retries: RETRIES });
      return;
    } catch (error) {
      log("error", "queue.publish_failed", { runId, error });
    }
  }
  after(() => runHere(runId));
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

/** Only QStash knows the signing keys, so nobody else can start work by calling the worker address. */
export async function isFromQueue(request: Request, body: string): Promise<boolean> {
  const signature = request.headers.get("upstash-signature");
  if (!signature || !queueReady()) return false;
  return new Receiver({ currentSigningKey: env().QSTASH_CURRENT_SIGNING_KEY!, nextSigningKey: env().QSTASH_NEXT_SIGNING_KEY! })
    .verify({ signature, body, url: appUrl(WORKER_PATH) })
    .catch(() => false);
}
