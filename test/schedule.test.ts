import http from "node:http";
import type { AddressInfo } from "node:net";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { POST } from "@/app/api/engine/cron/route";
import { asServer } from "@/lib/db/client";
import { runs, workflows } from "@/lib/db/schema";
import { deleteAndUnschedule, runIdFor, saveAndSchedule } from "@/lib/engine/schedule";
import { isValidCron, shortestPause } from "@/lib/workflow/cron";
import type { WorkflowDefinition } from "@/lib/workflow/definition";
import { newNode } from "@/lib/workflow/nodes";
import { createWorkflow, getWorkflow } from "@/lib/workflows";
import { admin, signUp } from "./support/fixtures";
import { queueKeys, sign } from "./support/qstash";

// A stand-in for QStash, so the real client library is tested too.
const calls: { method: string; url: string; cron: string | undefined; body: string }[] = [];
let answer = 200;
const qstash = http.createServer((request, response) => {
  let body = "";
  request.on("data", (chunk) => (body += chunk)).on("end", () => {
    calls.push({ method: request.method!, url: decodeURIComponent(request.url!), cron: request.headers["upstash-cron"] as string | undefined, body });
    response.writeHead(answer, { "Content-Type": "application/json" }).end(answer === 200 ? '{"scheduleId":"s"}' : '{"error":"quota exceeded"}');
  });
});

const scheduled = (cron = "0 8 * * *"): WorkflowDefinition => {
  const start = { ...newNode("CRON_TRIGGER", { x: 0, y: 0 }, []), id: "start" } as WorkflowDefinition["nodes"][number];
  const mail = { ...newNode("SEND_EMAIL", { x: 1, y: 0 }, []), id: "mail" } as WorkflowDefinition["nodes"][number];
  Object.assign(start.data, { label: "Mulai", cron, timezone: "Asia/Jakarta" });
  Object.assign(mail.data, { label: "Kirim", to: "a@example.com", subject: "x", body: "{{start.output.scheduled}}" });
  return { nodes: [start, mail], edges: [{ id: "e", source: "start", target: "mail" }] };
};

let user: Awaited<ReturnType<typeof signUp>>;
const stored = async (id: string) => (await asServer((tx) => tx.select().from(workflows).where(eq(workflows.id, id))))[0]!;
async function save(id: string, change: { isActive: boolean; definition?: WorkflowDefinition }) {
  const { version, name, description, definition } = (await getWorkflow(user.id, user.workspaceId, id))!;
  return saveAndSchedule(user.id, user.workspaceId, id, { version, name, description, definition, ...change });
}
const create = () => createWorkflow(user.id, user.workspaceId, null);

beforeAll(async () => {
  await new Promise<void>((done) => qstash.listen(0, "127.0.0.1", done));
  Object.assign(process.env, queueKeys, { QSTASH_URL: `http://127.0.0.1:${(qstash.address() as AddressInfo).port}` });
});
afterAll(() => void qstash.close());
beforeEach(async () => {
  user = await signUp("Jadwal");
  calls.length = 0;
  answer = 200;
});

describe("schedules follow the workflow", () => {
  it("registers on activation, updates the same schedule, and removes it when switched off", async () => {
    const id = await create();
    await save(id, { isActive: false, definition: scheduled() });
    expect(calls).toEqual([]);

    expect(await save(id, { isActive: true })).toMatchObject({ isActive: true, problem: null });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: "POST", cron: "CRON_TZ=Asia/Jakarta 0 8 * * *", body: JSON.stringify({ workflowId: id }) });
    expect(calls[0]!.url).toContain("/v2/schedules/https://flowforge.test/api/engine/cron");
    expect((await stored(id)).qstashScheduleId).toBe(`flowforge-${id}`);

    await save(id, { isActive: true, definition: scheduled("30 9 * * 1-5") });
    expect(calls[1]).toMatchObject({ cron: "CRON_TZ=Asia/Jakarta 30 9 * * 1-5" });

    await save(id, { isActive: false });
    expect(calls[2]).toMatchObject({ method: "DELETE", url: `/v2/schedules/flowforge-${id}` });
    expect((await stored(id)).qstashScheduleId).toBeNull();
  });

  it("keeps the changes but switches the workflow off when QStash refuses", async () => {
    const id = await create();
    answer = 412;
    const result = await save(id, { isActive: true, definition: scheduled() });
    expect(result).toMatchObject({ isActive: false, problem: expect.stringContaining("dinonaktifkan") });
    const row = await stored(id);
    expect(row).toMatchObject({ isActive: false, cronExpression: "CRON_TZ=Asia/Jakarta 0 8 * * *" });
    // The editor can go on with the version it got back.
    answer = 200;
    const { name, description, definition } = row;
    expect(await saveAndSchedule(user.id, user.workspaceId, id, { name, description, definition, isActive: true, version: result.version })).toMatchObject({ isActive: true });
  });

  it("removes the schedule of a deleted workflow", async () => {
    const id = await create();
    await save(id, { isActive: true, definition: scheduled() });
    await deleteAndUnschedule(user.id, user.workspaceId, id);
    expect(calls.at(-1)).toMatchObject({ method: "DELETE", url: `/v2/schedules/flowforge-${id}` });
  });

  it("stops at two active schedules, and never schedules the shared demo", async () => {
    for (let i = 0; i < 2; i++) await save(await create(), { isActive: true, definition: scheduled() });
    const third = await create();
    await expect(save(third, { isActive: true, definition: scheduled() })).rejects.toMatchObject({ code: "LIMIT" });
    expect((await save(third, { isActive: false, definition: scheduled() })).isActive).toBe(false);

    await admin`update flowforge.workspaces set is_demo = true where id = ${user.workspaceId}`;
    calls.length = 0;
    expect(await save(third, { isActive: true })).toMatchObject({ isActive: true, problem: null });
    expect(calls).toEqual([]);
  });
});

describe("a schedule message", () => {
  const url = "https://flowforge.test/api/engine/cron";
  const send = async (workflowId: string, { id = "msg_1", key = "sig_now", target = url } = {}) => {
    const body = JSON.stringify({ workflowId });
    const response = await POST(new Request(url, { method: "POST", body, headers: { "upstash-signature": sign(body, key, target), "upstash-message-id": id } }));
    return { status: response.status, data: ((await response.json()) as { data?: { outcome: string } }).data };
  };
  const history = (workflowId: string) => asServer((tx) => tx.select().from(runs).where(and(eq(runs.workflowId, workflowId), eq(runs.triggerType, "CRON"))));

  it("runs the workflow once, however often it is delivered", async () => {
    const id = await create();
    await save(id, { isActive: true, definition: scheduled() });
    const answers = await Promise.all([send(id), send(id)]);
    for (const { status } of answers) expect([200, 503]).toContain(status);
    expect(await send(id)).toEqual({ status: 200, data: { outcome: "finished" } });
    const [run, ...more] = await history(id);
    expect(more).toEqual([]);
    expect(run).toMatchObject({ id: runIdFor("msg_1"), triggerPayload: { scheduled: "0 8 * * *", timezone: "Asia/Jakarta" }, errorSummary: expect.stringContaining("RESEND_API_KEY") });
    await send(id, { id: "msg_2" });
    expect(await history(id)).toHaveLength(2);
  });

  it("is refused without a signature for this very address", async () => {
    const id = await create();
    expect((await send(id, { key: "sig_wrong" })).status).toBe(401);
    expect((await send(id, { target: "https://flowforge.test/api/engine/execute" })).status).toBe(401);
  });

  it("removes a schedule that has nothing left to run", async () => {
    const id = await create();
    for (const target of [id, "00000000-0000-4000-8000-000000000000"]) {
      calls.length = 0;
      expect(await send(target)).toEqual({ status: 200, data: { outcome: "stopped" } });
      expect(calls).toMatchObject([{ method: "DELETE", url: `/v2/schedules/flowforge-${target}` }]);
    }
    expect(await history(id)).toEqual([]);
  });
});

it.each([["0 8 * * *", 60], ["* * * * *", 1], ["*/15 9-17 * * 1-5", 15], ["*/7 * * * *", 4], ["0,50 * * * *", 10], ["5-10 * * * *", 1], ["10/20 * * * *", 20]])("the shortest pause of %s is %i minutes", (cron, pause) => {
  expect(isValidCron(cron)).toBe(true);
  expect(shortestPause(cron)).toBe(pause);
});
