import http from "node:http";
import type { AddressInfo } from "node:net";
import { asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { asServer } from "@/lib/db/client";
import { runs, steps, workflows, type Json } from "@/lib/db/schema";
import { at, demoWorkflows } from "@/lib/demo/data";
import { readField } from "@/lib/engine/ai";
import { StepError, withRetry } from "@/lib/engine/errors";
import { lookup, renderJson, renderText, renderUrl, toStored, type Scope } from "@/lib/engine/render";
import { createRun, executeRun, tidyUp } from "@/lib/engine/run";
import { isPublicAddress, safeFetch } from "@/lib/engine/safe-fetch";
import { addSecret } from "@/lib/secrets";
import type { NodeType, WorkflowDefinition, WorkflowEdge, WorkflowNode } from "@/lib/workflow/definition";
import { evaluate, parseExpression } from "@/lib/workflow/expression";
import { topologicalOrder } from "@/lib/workflow/graph";
import { newNode } from "@/lib/workflow/nodes";
import { createWorkflow } from "@/lib/workflows";
import { admin, signUp } from "./support/fixtures";

const ai = vi.hoisted(() => ({ ask: vi.fn() }));
vi.mock("@/lib/engine/ai", async (original) => ({ ...(await original<object>()), askAi: ai.ask }));

const scope = (data: Record<string, Json>): Scope => ({ outputs: new Map(Object.entries(data)), secret: (name) => (name === "TOKEN" ? "s3cret-value" : "") });

describe("templates", () => {
  const s = scope({ form: { body: { name: 'Ani "A"', n: 5, tags: ["x"], evil: "a/../b?x=1#y", line: "satu\ndua" } } });

  it("fills in text, objects and missing data", () => {
    expect(renderText("{{form.output.body.name}} {{form.output.body.n}} {{form.output.body.tags}} [{{form.output.body.nope}}] [{{gone.output.x}}]", s)).toBe('Ani "A" 5 ["x"] [] []');
  });

  it("never reaches inherited properties", () => {
    for (const path of [["constructor"], ["__proto__"], ["body", "name", "length"], ["body", "tags", "map"]]) expect(lookup({ kind: "output", raw: "", nodeId: "form", path }, s)).toBeNull();
  });

  it("does not fill in data that itself looks like a template", () => {
    expect(renderText("{{a.output.x}}", scope({ a: { x: "{{secrets.TOKEN}}" } }))).toBe("{{secrets.TOKEN}}");
  });

  it("keeps a JSON body valid whatever the data contains", () => {
    const body = renderJson('{"q\\"{{form.output.body.n}}": "Halo {{form.output.body.name}} {{form.output.body.line}}", "n": {{form.output.body.n}}, "all": {{form.output.body.tags}}, "none": {{form.output.body.nope}}}', s);
    expect(JSON.parse(body)).toEqual({ 'q"5': 'Halo Ani "A" satu\ndua', n: 5, all: ["x"], none: null });
  });

  it("escapes data inside an address, but not an address that is itself the data", () => {
    expect(renderUrl("https://api.test/u/{{form.output.body.evil}}", s)).toBe("https://api.test/u/a%2F..%2Fb%3Fx%3D1%23y");
    expect(renderUrl("{{a.output.url}}", scope({ a: { url: "https://x.test/a?b=1" } }))).toBe("https://x.test/a?b=1");
  });

  it("hides secrets and removes what PostgreSQL cannot store", () => {
    expect(toStored({ echo: "Bearer s3cret-value", list: ["a\0b"] }, ["s3cret-value"])).toEqual({ echo: "Bearer ***", list: ["ab"] });
    expect(toStored("x".repeat(300_000))).toMatchObject({ truncated: true });
  });
});

describe("conditions", () => {
  const check = (source: string, data: Record<string, Json> = {}) => evaluate(parseExpression(source), (ref) => lookup(ref, scope(data)));
  it.each<[string, Json, boolean]>([
    ["{{a.output}} == 'HOT'", "HOT", true], ["{{a.output}} == 5", "5", true], ["{{a.output}} == '05'", "5", false], ["{{a.output}} != ''", null, false], ["{{a.output}} == null", "", true],
    ["{{a.output}} > 9", "10", true], ["{{a.output}} > 9", null, false], ["{{a.output}} >= '2026-01-01'", "2026-12-17", true], ["{{a.output}} contains 'vip'", ["vip", "b"], true],
    ["{{a.output}} contains 'ip'", "vip", true], ["{{a.output}} contains ''", "vip", false], ["!{{a.output}}", false, true], ["{{a.output}} == true", true, true], ["{{a.output}} == 'true'", true, true],
    ["{{a.output}} > 1 && {{a.output}} < 3 || 1 == 2", 2, true], ["!({{a.output}} == 1)", 1, false],
  ])("%s with %j is %s", (source, value, expected) => {
    expect(check(source, { a: value })).toBe(expected);
  });
});

it("reads AI answers as numbers and booleans, but keeps codes as text", () => {
  expect(["88", "-1.5", "0", "true", "False", "0812345", "12 orang", "1e5", "12345678901234567890"].map(readField)).toEqual([88, -1.5, 0, true, false, "0812345", "12 orang", "1e5", "12345678901234567890"]);
});

it("orders steps so that each one comes after everything that leads to it", () => {
  const order = topologicalOrder({ nodes: ["d", "c", "b", "a"].map((id) => ({ id })), edges: [["a", "b"], ["a", "c"], ["b", "d"], ["c", "d"]].map(([source, target]) => ({ source: source!, target: target! })) });
  expect(order[0]).toBe("a");
  expect(order[3]).toBe("d");
  expect(() => topologicalOrder({ nodes: [{ id: "a" }], edges: [{ source: "a", target: "a" }] })).toThrow("cycle");
});

describe("retries", () => {
  it("tries three times for a passing failure, once for a lasting one", async () => {
    const passing = vi.fn(async () => { throw new StepError("Server membalas 503.", true); });
    await expect(withRetry(passing, 1)).rejects.toThrow("Server membalas 503 setelah 3 percobaan.");
    expect(passing).toHaveBeenCalledTimes(3);
    const lasting = vi.fn(async () => { throw new StepError("Server membalas 404."); });
    await expect(withRetry(lasting, 1)).rejects.toThrow("Server membalas 404.");
    expect(lasting).toHaveBeenCalledTimes(1);
  });
});

describe("requests to other servers", () => {
  it("knows which addresses are private", () => {
    for (const a of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255", "::1", "::", "fe80::1", "fc00::1", "fd00:ec2::254", "::ffff:127.0.0.1", "::ffff:7f00:1", "64:ff9b::7f00:1", "2002:7f00:1::", "2001:db8::1", "nonsense"]) expect(isPublicAddress(a), a).toBe(false);
    for (const a of ["8.8.8.8", "172.15.0.1", "172.32.0.1", "100.128.0.1", "2606:4700:4700::1111"]) expect(isPublicAddress(a), a).toBe(true);
  });

  it.each([
    "http://127.0.0.1/", "http://localhost:3000/", "http://2130706433/", "http://0x7f.1/", "http://017700000001/", "http://[::1]:8080/", "http://[::ffff:127.0.0.1]/", "http://169.254.169.254/latest/meta-data/",
    "https://user:pass@example.com/", "http://example.com:22/", "file:///etc/passwd", "gopher://example.com/", "not a url",
  ])("refuses %s", async (url) => {
    await expect(safeFetch({ method: "GET", url, headers: {} })).rejects.toBeInstanceOf(StepError);
  });

  describe("against a local server", () => {
    let base = "";
    const seen: { url: string; method: string; headers: http.IncomingHttpHeaders; body: string }[] = [];
    const server = http.createServer(async (req, res) => {
      let body = "";
      for await (const chunk of req) body += chunk;
      seen.push({ url: req.url!, method: req.method!, headers: req.headers, body });
      const to = new URL(req.url!, "http://x").searchParams.get("to");
      if (to) res.writeHead(Number(new URL(req.url!, "http://x").searchParams.get("code") ?? 302), { location: to }).end();
      else if (req.url === "/big") res.end("x".repeat(300 * 1024));
      else res.writeHead(200, { "content-type": "application/json" }).end('{"ok":true}');
    });
    const allow = (a: string) => a === "127.0.0.1" || a === "::1";
    beforeAll(async () => { await new Promise<void>((r) => server.listen(0, "127.0.0.1", r)); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`; });
    beforeEach(() => { seen.length = 0; });
    afterAll(() => { server.close(); });

    it("sends the request, without headers that belong to the connection", async () => {
      const answer = await safeFetch({ method: "POST", url: `${base}/a`, headers: { "X-Key": "1", Host: "evil.test", "Content-Length": "1" }, body: '{"é":1}' }, allow);
      expect(answer).toMatchObject({ status: 200, body: '{"ok":true}' });
      expect(seen[0]).toMatchObject({ method: "POST", body: '{"é":1}', headers: { "x-key": "1", "x-flowforge-run": "1", host: new URL(base).host } });
    });

    it("checks every redirect and leaves secrets behind when the server changes", async () => {
      const other = base.replace("127.0.0.1", "localhost");
      await safeFetch({ method: "POST", url: `${base}/r?code=307&to=${other}/end`, headers: { Authorization: "Bearer s" }, body: "x" }, allow);
      expect(seen[1]).toMatchObject({ url: "/end", method: "POST", body: "x" });
      expect(seen[1]!.headers.authorization).toBeUndefined();
      await expect(safeFetch({ method: "GET", url: `${base}/r?to=http://169.254.169.254/`, headers: {} }, allow)).rejects.toThrow("internal");
      await expect(safeFetch({ method: "GET", url: `${base}/r?to=file:///etc/passwd`, headers: {} }, allow)).rejects.toThrow("http atau https");
      await expect(safeFetch({ method: "GET", url: `${base}/r?to=${encodeURIComponent(`${base}/r?to=${encodeURIComponent(`${base}/r?to=${encodeURIComponent(`${base}/r?to=${base}/end`)}`)}`)}`, headers: {} }, allow)).rejects.toThrow("dialihkan");
    });

    it("checks the address a name resolves to, not the name", async () => {
      await expect(safeFetch({ method: "GET", url: base.replace("127.0.0.1", "localhost"), headers: {} })).rejects.toThrow("internal");
      expect(seen).toHaveLength(0);
    });

    it("stops reading an answer that is too large", async () => {
      await expect(safeFetch({ method: "GET", url: `${base}/big`, headers: {} }, allow)).rejects.toThrow("256 KB");
    });
  });
});

describe("running a workflow", () => {
  let user: Awaited<ReturnType<typeof signUp>>;
  let workflowId: string;
  const step = (id: string, type: NodeType, data: object = {}) => ({ ...newNode(type, { x: 0, y: 0 }, []), id, data: { ...newNode(type, { x: 0, y: 0 }, []).data, label: id, ...data } }) as WorkflowNode;
  const edge = (source: string, target: string, sourceHandle?: "true" | "false"): WorkflowEdge => ({ id: `${source}-${target}`, source, target, ...(sourceHandle && { sourceHandle }) });
  const start = (definition: WorkflowDefinition, payload: Json = { body: {}, query: {} }) => createRun({ workspaceId: user.workspaceId, workflowId, definition, trigger: "MANUAL_TEST", payload });
  const result = async (id: string) => {
    const [run] = await asServer((tx) => tx.select().from(runs).where(eq(runs.id, id)));
    const trail = await asServer((tx) => tx.select().from(steps).where(eq(steps.runId, id)).orderBy(asc(steps.executedAt)));
    return { run: run!, statuses: Object.fromEntries(trail.map((s) => [s.nodeId, s.status])), step: (n: string) => trail.find((s) => s.nodeId === n)! };
  };

  beforeAll(async () => {
    user = await signUp("Mesin");
    workflowId = await createWorkflow(user.id, user.workspaceId, null);
    await addSecret(user.id, user.workspaceId, "SALES_EMAIL", "sales@example.com");
    await addSecret(user.id, user.workspaceId, "CRM_API_TOKEN", "token-1234567");
  });
  beforeEach(() => ai.ask.mockReset());

  const orders = at("https://flowforge.test", demoWorkflows[2]!.definition);

  it("follows only the branch that is true, and joins branches", async () => {
    const good = await start(orders, { body: { order_id: "A1", email: "a@example.com", amount: 10 }, query: {} });
    expect(await executeRun(good)).toBe("finished");
    const a = await result(good);
    expect(a.run).toMatchObject({ status: "SUCCESS", errorSummary: null, leaseUntil: null });
    expect(a.statuses).toEqual({ order: "SUCCESS", has_email: "SUCCESS", amount_ok: "SUCCESS", save_crm: "SUCCESS", report: "SKIPPED" });
    expect(a.step("save_crm").outputData).toEqual({ status: 201, body: { saved: true, order_id: "A1" } });
    expect(a.step("has_email").inputData).toEqual({ condition: "'a@example.com' != ''" });

    // Both "no" branches lead to the same step. It must run once, whichever one was taken.
    for (const body of [{ order_id: "A2", amount: 10 }, { order_id: "A3", email: "a@example.com", amount: 0 }]) {
      const id = await start(orders, { body, query: {} } as Json);
      await executeRun(id);
      const b = await result(id);
      expect(b.statuses).toMatchObject({ save_crm: "SKIPPED", report: "FAILED" });
      expect(b.run.errorSummary).toContain("RESEND_API_KEY");
    }
  });

  it("never writes a secret to the log", async () => {
    const id = await start(orders, { body: { order_id: "token-1234567", email: "a@example.com", amount: 10 }, query: {} });
    await executeRun(id);
    const rows = await asServer((tx) => tx.select().from(steps).where(eq(steps.runId, id)));
    expect((rows.find((s) => s.nodeId === "save_crm")!.inputData as { headers: object }).headers).toEqual({ Authorization: "Bearer ***" });
    expect(JSON.stringify(rows)).not.toContain("token-1234567");
  });

  it("passes AI output to the next steps and stops at the first failure", async () => {
    const definition = { nodes: [step("t", "WEBHOOK_TRIGGER"), step("a", "AI_TRANSFORM", { prompt: "Nilai: {{t.output.body.m}}", output: "json", fields: "skor" }), step("i", "IF_ELSE", { condition: "{{a.output.skor}} > 80" }), step("h", "HTTP_REQUEST", { url: "http://127.0.0.1/" }), step("z", "SEND_EMAIL", { to: "a@example.com", subject: "x", body: "x" })], edges: [edge("t", "a"), edge("a", "i"), edge("i", "h", "true"), edge("h", "z")] };
    ai.ask.mockResolvedValue({ skor: 90 });
    const id = await start(definition, { body: { m: "halo" }, query: {} });
    await executeRun(id);
    expect(ai.ask).toHaveBeenCalledWith(expect.objectContaining({ prompt: "Nilai: halo", fields: ["skor"] }));
    const { run, statuses, step: at } = await result(id);
    expect(statuses).toEqual({ t: "SUCCESS", a: "SUCCESS", i: "SUCCESS", h: "FAILED", z: "SKIPPED" });
    expect(run).toMatchObject({ status: "FAILED", errorSummary: expect.stringContaining("internal") });
    expect(at("i").outputData).toEqual({ result: true });
  });

  it("explains an unfinished step instead of crashing", async () => {
    const id = await start({ nodes: [step("t", "WEBHOOK_TRIGGER"), step("a", "AI_TRANSFORM")], edges: [edge("t", "a")] });
    await executeRun(id);
    expect((await result(id)).step("a").errorMessage).toBe("Tulis perintah untuk AI.");
  });

  it("does not let a workflow call FlowForge itself", async () => {
    const id = await start({ nodes: [step("t", "WEBHOOK_TRIGGER"), step("h", "HTTP_REQUEST", { url: "https://flowforge.test/api/webhooks/wh_x" })], edges: [edge("t", "h")] });
    await executeRun(id);
    expect((await result(id)).run.errorSummary).toContain("memanggil FlowForge sendiri");
  });

  const two = () => ({ nodes: [step("t", "WEBHOOK_TRIGGER"), step("a", "AI_TRANSFORM", { prompt: "x" }), step("b", "AI_TRANSFORM", { prompt: "{{a.output.text}}" })], edges: [edge("t", "a"), edge("a", "b")] });

  it("runs once when the queue delivers the message twice at the same time", async () => {
    ai.ask.mockImplementation(async () => { await new Promise((r) => setTimeout(r, 60)); return { text: "hasil" }; });
    const id = await start(two());
    expect((await Promise.all([executeRun(id), executeRun(id)])).toSorted()).toEqual(["busy", "finished"]);
    expect(ai.ask).toHaveBeenCalledTimes(2);
    expect(await executeRun(id)).toBe("finished");
    expect(ai.ask).toHaveBeenCalledTimes(2);
  });

  it("carries on after a crash without repeating finished steps", async () => {
    ai.ask.mockResolvedValueOnce({ text: "satu" }).mockRejectedValueOnce(new Error("process died"));
    const id = await start(two());
    await expect(executeRun(id)).rejects.toThrow("process died");
    expect((await result(id)).run).toMatchObject({ status: "RUNNING", leaseUntil: null });
    ai.ask.mockResolvedValueOnce({ text: "dua" });
    expect(await executeRun(id)).toBe("finished");
    expect(ai.ask).toHaveBeenCalledTimes(3);
    expect(ai.ask).toHaveBeenLastCalledWith(expect.objectContaining({ prompt: "satu" }));
    expect((await result(id)).run.status).toBe("SUCCESS");
  });

  it("waits for the lease of a worker that disappeared", async () => {
    ai.ask.mockResolvedValue({ text: "x" });
    const id = await start(two());
    await admin`update flowforge.execution_runs set status = 'RUNNING', started_at = now(), lease_until = now() + interval '1 minute' where id = ${id}`;
    expect(await executeRun(id)).toBe("busy");
    await admin`update flowforge.execution_runs set lease_until = now() - interval '1 second' where id = ${id}`;
    expect(await executeRun(id)).toBe("finished");
  });

  it("hands the rest to a new worker when its time is up", async () => {
    ai.ask.mockImplementation(async () => { await new Promise((r) => setTimeout(r, 30)); return { text: "x" }; });
    const id = await start(two());
    const outcomes = [];
    do outcomes.push(await executeRun(id, 20)); while (outcomes.at(-1) === "continue");
    expect(outcomes).toEqual(["continue", "finished"]);
    expect(ai.ask).toHaveBeenCalledTimes(2);
  });

  it("closes a run that was left behind", async () => {
    const id = await start(two());
    await admin`update flowforge.execution_runs set created_at = now() - interval '2 hours' where id = ${id}`;
    await tidyUp();
    expect((await result(id)).run).toMatchObject({ status: "FAILED", errorSummary: "Eksekusi terhenti sebelum selesai." });
  });

  it("survives a workflow that is deleted while it runs", async () => {
    const doomed = await createWorkflow(user.id, user.workspaceId, null);
    const id = await createRun({ workspaceId: user.workspaceId, workflowId: doomed, definition: two(), trigger: "MANUAL_TEST", payload: {} });
    ai.ask.mockImplementationOnce(async () => { await asServer((tx) => tx.delete(workflows).where(eq(workflows.id, doomed))); return { text: "x" }; });
    expect(await executeRun(id)).toBe("finished");
  });
});
