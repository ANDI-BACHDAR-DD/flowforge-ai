import { createHash, createHmac, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { GET as demoGet } from "@/app/api/demo/[service]/route";
import { GET, OPTIONS, POST } from "@/app/api/webhooks/[webhookToken]/route";
import { asServer } from "@/lib/db/client";
import { runs, workflows } from "@/lib/db/schema";
import { getRun, latestTestRun } from "@/lib/runs";
import { createWorkflow, listenForTest } from "@/lib/workflows";
import { signUp } from "./support/fixtures";

const queue = vi.hoisted(() => ({ enqueue: vi.fn(async () => {}) }));
vi.mock("@/lib/engine/queue", async (original) => ({ ...(await original<object>()), enqueueRun: queue.enqueue }));

describe("webhook", () => {
  let user: Awaited<ReturnType<typeof signUp>>;
  let id: string;
  let token: string;
  const call = (init: RequestInit & { token?: string; query?: string } = {}) => {
    const request = new Request(`https://flowforge.test/api/webhooks/${init.token ?? token}${init.query ?? ""}`, { method: "POST", ...init });
    return (request.method === "GET" ? GET : POST)(request, { params: Promise.resolve({ webhookToken: init.token ?? token }) });
  };
  const activate = (isActive: boolean) => asServer((tx) => tx.update(workflows).set({ isActive }).where(eq(workflows.id, id)));
  const stored = async (response: Response) => {
    const { executionId } = (await response.json()) as { executionId: string };
    return (await asServer((tx) => tx.select().from(runs).where(eq(runs.id, executionId))))[0]!;
  };

  beforeAll(async () => {
    user = await signUp("Pintu");
    id = await createWorkflow(user.id, user.workspaceId, null);
    token = (await asServer((tx) => tx.select({ t: workflows.webhookToken }).from(workflows).where(eq(workflows.id, id))))[0]!.t;
  });

  it("answers 404 for an unknown address and 409 while inactive", async () => {
    expect((await call({ token: `wh_${"x".repeat(32)}` })).status).toBe(404);
    expect((await call({ token: "../../x" })).status).toBe(404);
    expect((await call({ body: "{}" })).status).toBe(409);
    expect(queue.enqueue).not.toHaveBeenCalled();
  });

  it("stores the data, queues the run and answers 202", async () => {
    await activate(true);
    const response = await call({ body: JSON.stringify({ name: "Ani\u0000" }), query: "?from=web" });
    expect(response.status).toBe(202);
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    const run = await stored(response);
    expect(run).toMatchObject({ status: "PENDING", triggerType: "WEBHOOK", triggerPayload: { body: { name: "Ani" }, query: { from: "web" } } });
    expect(queue.enqueue).toHaveBeenLastCalledWith(run.id);
    expect(await getRun(user.id, run.id)).toMatchObject({ id: run.id, steps: [] });
    expect(await getRun((await signUp("Asing")).id, run.id)).toBeNull();
  });

  it("accepts forms, empty posts and GET", async () => {
    const form = await stored(await call({ body: "a=1&b=dua+kata", headers: { "content-type": "application/x-www-form-urlencoded" } }));
    expect(form.triggerPayload).toEqual({ body: { a: "1", b: "dua kata" }, query: {} });
    expect((await stored(await call())).triggerPayload).toEqual({ body: {}, query: {} });
    expect((await stored(await call({ method: "GET", query: "?x=1" }))).triggerPayload).toEqual({ body: {}, query: { x: "1" } });
    expect(OPTIONS().status).toBe(204);
  });

  it("rejects broken, oversized and circular requests", async () => {
    expect((await call({ body: "{a:1}" })).status).toBe(400);
    expect((await call({ body: JSON.stringify("x".repeat(70_000)) })).status).toBe(413);
    expect((await call({ body: "{}", headers: { "x-flowforge-run": "1" } })).status).toBe(409);
  });

  it("takes exactly one test event while the editor is listening", async () => {
    await activate(false);
    const since = new Date(await listenForTest(user.id, user.workspaceId, id));
    const run = await stored(await call({ body: '{"uji":true}' }));
    expect(run.triggerType).toBe("MANUAL_TEST");
    expect(await latestTestRun(user.id, id, since)).toBe(run.id);
    expect((await call({ body: "{}" })).status).toBe(409);
  });

  it("limits how often one workflow can be triggered", async () => {
    const answers = await Promise.all(Array.from({ length: 65 }, () => call({ body: "{}" })));
    expect(answers.filter((r) => r.status === 429).length).toBeGreaterThan(0);
  });
});

describe("worker", () => {
  const keys = { QSTASH_TOKEN: "t", QSTASH_CURRENT_SIGNING_KEY: "sig_now", QSTASH_NEXT_SIGNING_KEY: "sig_next" };
  const url = "https://flowforge.test/api/engine/execute";
  const sign = (body: string, key: string, sub = url) => {
    const part = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const now = Math.floor(Date.now() / 1000);
    const head = `${part({ alg: "HS256", typ: "JWT" })}.${part({ iss: "Upstash", sub, iat: now, nbf: now - 5, exp: now + 60, jti: "1", body: createHash("sha256").update(body).digest("base64url") })}`;
    return `${head}.${createHmac("sha256", key).update(head).digest("base64url")}`;
  };

  it("only accepts messages signed by the queue", async () => {
    // Quotes around the values are a common copying mistake, so the settings are loaded with them here.
    for (const [name, value] of Object.entries(keys)) vi.stubEnv(name, `"${value}"`);
    vi.doUnmock("@/lib/engine/queue");
    vi.resetModules();
    const { POST: execute } = await import("@/app/api/engine/execute/route");
    const body = JSON.stringify({ runId: randomUUID() });
    const send = (signature?: string, text = body) => execute(new Request(url, { method: "POST", body: text, headers: signature ? { "upstash-signature": signature } : {} }));

    expect((await send()).status).toBe(401);
    expect((await send("nonsense")).status).toBe(401);
    expect((await send(sign(body, "sig_wrong"))).status).toBe(401);
    expect((await send(sign(body, "sig_now"), JSON.stringify({ runId: randomUUID() }))).status).toBe(401);
    expect((await send(sign(body, "sig_now", "https://other.test/"))).status).toBe(401);
    for (const key of ["sig_now", "sig_next"]) {
      const answer = await send(sign(body, key));
      expect(await answer.json()).toEqual({ ok: true, data: { outcome: "finished" } });
    }
    vi.unstubAllEnvs();
  });
});

it("serves the demo services and nothing else", async () => {
  const get = (service: string) => demoGet(new Request("https://flowforge.test/api/demo/x"), { params: Promise.resolve({ service }) });
  expect((await get("tech-news")).status).toBe(200);
  expect((await get("slack")).status).toBe(404);
});
