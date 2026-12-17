import type { Json } from "@/lib/db/schema";
import { enqueueRun } from "@/lib/engine/queue";
import { createRun, findByWebhook, takeTestSlot } from "@/lib/engine/run";
import { ORIGIN_HEADER } from "@/lib/engine/safe-fetch";
import { AppError } from "@/lib/errors";
import { route } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";

// Long enough to finish a run here when QStash is not available.
export const maxDuration = 120;

const MAX_BYTES = 64 * 1024;
// A form on any website may post here. No cookies are involved, so this opens nothing else.
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Cache-Control": "no-store" };

type Props = { params: Promise<{ webhookToken: string }> };

async function readBody(request: Request): Promise<Json> {
  if (request.method === "GET") return {};
  const text = await request.text();
  if (Buffer.byteLength(text) > MAX_BYTES) throw new AppError(413, "TOO_LARGE", "Data yang dikirim lebih besar dari 64 KB.");
  if (!text.trim()) return {};
  if (request.headers.get("content-type")?.includes("application/x-www-form-urlencoded")) return Object.fromEntries(new URLSearchParams(text));
  try {
    return JSON.parse(text) as Json;
  } catch {
    throw new AppError(400, "INVALID_JSON", "Isi kiriman harus berupa JSON yang valid.");
  }
}

/** Stores the data, queues the work and answers at once. The workflow itself runs later, in a worker. */
const ingest = route("webhook", async (request, { params }: Props) => {
  const { webhookToken } = await params;
  const workflow = /^wh_[\w-]{32}$/.test(webhookToken) ? await findByWebhook(webhookToken) : undefined;
  if (!workflow) throw new AppError(404, "NOT_FOUND", "Alamat webhook ini tidak ada.");
  if (request.headers.has(ORIGIN_HEADER)) throw new AppError(409, "LOOP", "Workflow tidak boleh memicu workflow lain lewat webhook.");
  await rateLimit("webhook", workflow.id, workflow.isDemo ? 20 : 60, 60);
  const payload = { body: await readBody(request), query: Object.fromEntries(new URL(request.url).searchParams) };

  const isTest = await takeTestSlot(workflow.id);
  if (!isTest) {
    if (!workflow.isActive) throw new AppError(409, "INACTIVE", "Workflow ini sedang tidak aktif.");
    if (!workflow.definition.nodes.some((n) => n.type === "WEBHOOK_TRIGGER")) throw new AppError(409, "NOT_A_WEBHOOK", "Workflow ini dijalankan oleh jadwal, bukan webhook.");
  }
  const executionId = await createRun({ workspaceId: workflow.workspaceId, workflowId: workflow.id, definition: workflow.definition, trigger: isTest ? "MANUAL_TEST" : "WEBHOOK", payload });
  await enqueueRun(executionId);
  return Response.json({ executionId, status: "PENDING" }, { status: 202 });
});

async function handle(request: Request, props: Props) {
  const response = await ingest(request, props);
  for (const [name, value] of Object.entries(cors)) response.headers.set(name, value);
  return response;
}

export { handle as GET, handle as POST };
export const OPTIONS = () => new Response(null, { status: 204, headers: cors });
