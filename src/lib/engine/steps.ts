import type { Json } from "@/lib/db/schema";
import { DEMO_PATH, demoService } from "@/lib/demo/services";
import { appUrl } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { rateLimit } from "@/lib/rate-limit";
import { fieldNames, type WorkflowNode } from "@/lib/workflow/definition";
import { evaluate, parseExpression } from "@/lib/workflow/expression";
import { askAi } from "./ai";
import { sendEmail } from "./email";
import { StepError, withRetry } from "./errors";
import { lookup, renderCondition, renderJson, renderText, renderUrl, type Scope } from "./render";
import { safeFetch } from "./safe-fetch";

export type StepContext = { runId: string; workspaceId: string; isDemo: boolean; payload: Json; scope: Scope };
/** `input` is what the step was asked to do, with secrets hidden, ready for the log. */
export type PreparedStep = { input: Json; execute: () => Promise<Json> };

const DAY = 86_400;

/** The server's own Gemini and Resend keys pay for these steps, so one workspace cannot use them without end. */
async function spend(kind: "ai" | "email", { workspaceId, isDemo }: StepContext) {
  const limit = kind === "ai" ? (isDemo ? 150 : 100) : 20;
  try {
    await rateLimit(`daily-${kind}`, workspaceId, limit, DAY);
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    throw new StepError(`Batas harian tercapai: ${limit} ${kind === "ai" ? "permintaan AI" : "email"} per ruang kerja.`);
  }
}

/** Fills in the templates of a step. Nothing happens in the outside world until `execute` is called. */
export function prepareStep(node: WorkflowNode, context: StepContext): PreparedStep {
  const { scope, payload } = context;
  const shown: Scope = { ...scope, secret: () => "***" };
  switch (node.type) {
    case "WEBHOOK_TRIGGER":
    case "CRON_TRIGGER":
      return { input: payload, execute: async () => payload };
    case "IF_ELSE": {
      const { condition } = node.data;
      return { input: { condition: renderCondition(condition, shown) }, execute: async () => ({ result: evaluate(parseExpression(condition), (ref) => lookup(ref, scope)) }) };
    }
    case "AI_TRANSFORM": {
      const { system, prompt, output, fields } = node.data;
      const render = (s: Scope) => ({ system: renderText(system, s), prompt: renderText(prompt, s) });
      return {
        input: render(shown),
        execute: async () => {
          await spend("ai", context);
          return askAi({ ...render(scope), fields: output === "json" ? fieldNames(fields) : null });
        },
      };
    }
    case "SEND_EMAIL": {
      const render = (s: Scope) => ({ to: renderText(node.data.to, s).trim(), subject: renderText(node.data.subject, s).replace(/\s+/g, " ").trim(), body: renderText(node.data.body, s) });
      return {
        input: render(shown),
        execute: async () => {
          const mail = render(scope);
          // Checked after the templates are filled in: data from outside must not add a second recipient.
          if (!/^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(mail.to)) throw new StepError("Alamat penerima kosong atau tidak valid setelah datanya diisi.");
          if (!mail.subject) throw new StepError("Judul email kosong setelah datanya diisi.");
          if (context.isDemo) return { accepted: [mail.to], simulated: true };
          await spend("email", context);
          return withRetry(() => sendEmail({ ...mail, idempotencyKey: `${context.runId}:${node.id}` }));
        },
      };
    }
    case "HTTP_REQUEST": {
      const { method } = node.data;
      const render = (s: Scope) => ({
        method, url: renderUrl(node.data.url, s),
        headers: Object.fromEntries(node.data.headers.map((h) => [h.name, renderText(h.value, s).trim()])),
        ...(method !== "GET" && node.data.body.trim() && { body: renderJson(node.data.body, s) }),
      });
      const input = render(shown);
      return { input: { ...input, ...(input.body !== undefined && { body: parseBody("json", input.body) }) }, execute: () => request(render(scope), context, node.id) };
    }
  }
}

function parseBody(contentType: string, body: string): Json {
  if (!/json/i.test(contentType)) return body;
  try {
    return JSON.parse(body) as Json;
  } catch {
    return body;
  }
}

async function request({ method, url, headers, body }: { method: string; url: string; headers: Record<string, string>; body?: string }, context: StepContext, nodeId: string): Promise<Json> {
  const own = new URL(appUrl());
  const target = URL.canParse(url) ? new URL(url) : null;
  if (target?.host === own.host) {
    // A workflow that calls a webhook here could start itself again, for ever. Only the demo services are open.
    if (!target.pathname.startsWith(DEMO_PATH)) throw new StepError("Workflow tidak boleh memanggil FlowForge sendiri, karena bisa memicu dirinya tanpa henti.");
    const answer = demoService(target.pathname.slice(DEMO_PATH.length), method, body === undefined ? null : parseBody("json", body));
    if (answer.status >= 400) throw new StepError(`Layanan demo membalas ${answer.status}.`);
    return answer;
  }
  if (context.isDemo) throw new StepError(`Di ruang demo, alamat tujuan hanya boleh ${own.origin}${DEMO_PATH}… Pakai akunmu sendiri untuk memanggil layanan lain.`);

  const names = Object.keys(headers).map((name) => name.toLowerCase());
  const complete = {
    ...headers,
    ...(body !== undefined && !names.includes("content-type") && { "content-type": "application/json" }),
    // The same value on every attempt, so a service that supports it can recognise a repeat.
    ...(method !== "GET" && !names.includes("idempotency-key") && { "idempotency-key": `${context.runId}:${nodeId}` }),
  };
  return withRetry(async () => {
    const response = await safeFetch({ method, url, headers: complete, ...(body !== undefined && { body }) });
    if (response.status >= 400) {
      const passing = [408, 425, 429].includes(response.status) || response.status >= 500;
      throw new StepError(`${target?.hostname ?? "Server"} membalas ${response.status}.`, passing, response.retryAfterMs);
    }
    return { status: response.status, body: parseBody(response.contentType, response.body) };
  });
}
