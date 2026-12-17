import { count, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { decryptSecret } from "@/lib/crypto";
import { asServer, pgCode } from "@/lib/db/client";
import { runs, secrets, workflows } from "@/lib/db/schema";
import { at, demoSecrets, demoWorkflows } from "@/lib/demo/data";
import { DEMO_SLUG, resetDemo } from "@/lib/demo/reset";
import { listWorkflows } from "@/lib/queries";
import { addSecret, listSecrets } from "@/lib/secrets";
import { definitionSchema } from "@/lib/workflow/definition";
import { usedSecrets } from "@/lib/workflow/nodes";
import { getWorkflow, saveWorkflow } from "@/lib/workflows";
import { edgeState } from "@/lib/workflow/trace";
import { admin, signUp } from "./support/fixtures";

const NOW = Date.UTC(2026, 11, 17, 0, 30);

describe.each(demoWorkflows.map((w) => [w.name, w] as const))("demo data: %s", (_, demo) => {
  const { nodes, edges } = demo.definition;

  it("is a valid definition whose edges and secrets exist", () => {
    expect(definitionSchema.parse(demo.definition)).toEqual(demo.definition);
    for (const e of edges) for (const id of [e.source, e.target]) expect(nodes.some((n) => n.id === id)).toBe(true);
    for (const name of usedSecrets(demo.definition)) expect(Object.keys(demoSecrets)).toContain(name);
  });

  it("has runs in the past that could really have happened on this graph", () => {
    const all = demo.runs(NOW);
    expect(all.map((r) => r.at.getTime())).toEqual(all.map((r) => r.at.getTime()).toSorted((a, b) => b - a));
    expect(new Set(all.map((r) => Boolean(r.error)))).toEqual(new Set([true, false]));
    for (const run of all) {
      expect(run.at.getTime()).toBeLessThan(NOW);
      expect(run.steps.map((s) => s.nodeId).toSorted()).toEqual(nodes.map((n) => n.id).toSorted());
      const trace = run.steps.map((s) => ({ nodeId: s.nodeId, status: s.status, branch: (s.output as { result?: boolean } | undefined)?.result ?? null }));
      for (const node of nodes) {
        const incoming = edges.filter((e) => e.target === node.id);
        const status = trace.find((s) => s.nodeId === node.id)!.status;
        const reached = incoming.length === 0 || incoming.some((e) => edgeState(e, trace) !== "SKIPPED");
        expect(status !== "SKIPPED", `${node.id} in run ${run.at.toISOString()}`).toBe(reached);
      }
      expect(run.steps.filter((s) => s.status === "FAILED").map((s) => s.error)).toEqual(run.error ? [run.error] : []);
    }
  });
});

describe("demo workspace", () => {
  let user: string;
  let workspaceId: string;

  beforeAll(async () => {
    const guest = await signUp("Tamu", { demo: true });
    expect(guest.owned).toEqual([]);
    user = guest.id;
    const [workspace] = await admin`insert into flowforge.workspaces (name, slug, owner_id, is_demo) values ('Nusantara Tech Ops', ${DEMO_SLUG}, ${user}, true) returning id`;
    workspaceId = workspace!.id;
    await admin`insert into flowforge.workspace_members (workspace_id, user_id, role) values (${workspaceId}, ${user}, 'OWNER')`;
  });

  it("seeds once for visitors who arrive together, then waits until it is old enough", async () => {
    expect((await Promise.all([1, 2, 3].map(() => resetDemo({ olderThanHours: 6 })))).filter(Boolean)).toHaveLength(1);
    const list = await listWorkflows(user, workspaceId);
    expect(list.map((w) => [w.name, w.runs.length])).toEqual(demoWorkflows.map((w) => [w.name, w.runs(Date.now()).length]));
    const replay = list[0]!.runs.find((r) => r.trigger === "REPLAY")!;
    expect(replay).toMatchObject({ status: "SUCCESS", steps: expect.arrayContaining([{ nodeId: "is_hot", status: "SUCCESS", branch: true }]) });
    expect(replay.durationMs).toBeGreaterThan(1000);
  });

  it("shows an old run on the graph it used, after the workflow is edited", async () => {
    const before = (await listWorkflows(user, workspaceId))[1]!;
    expect(before.runs.every((r) => r.oldDefinition === null)).toBe(true);
    const { version, name, description, definition } = (await getWorkflow(user, workspaceId, before.id))!;
    const changed = { ...definition, nodes: definition.nodes.map((n) => ({ ...n, position: { x: n.position.x, y: 50 } })) };
    await saveWorkflow(user, workspaceId, before.id, { version, name, description, definition: changed, isActive: true });
    expect((await listWorkflows(user, workspaceId))[1]!.runs[0]!.oldDefinition).toEqual(definition);
  });

  it("loads the latest output of each step for the suggestions", async () => {
    const [lead] = await listWorkflows(user, workspaceId);
    const { samples } = (await getWorkflow(user, workspaceId, lead!.id))!;
    expect(samples.form).toMatchObject({ body: { name: "Mega Puspa" } });
    expect(samples.is_hot).toEqual({ result: true });
  });

  it("links a replay to the failed run it repeats", async () => {
    const [row] = await admin`select o.status, o.trigger_payload = r.trigger_payload as same from flowforge.execution_runs r join flowforge.execution_runs o on o.id = r.replay_of`;
    expect(row).toEqual({ status: "FAILED", same: true });
  });

  it("removes what visitors added and keeps the webhook addresses", async () => {
    const tokens = () => asServer((tx) => tx.select({ token: workflows.webhookToken }).from(workflows).where(eq(workflows.workspaceId, workspaceId)).orderBy(workflows.name));
    const before = await tokens();
    await addSecret(user, workspaceId, "VISITOR", "x");
    expect(await resetDemo()).toBe(true);
    expect((await listSecrets(user, workspaceId)).map((s) => s.keyName)).toEqual(Object.keys(demoSecrets).toSorted());
    expect(await tokens()).toEqual(before);
    const rows = await asServer((tx) => tx.select().from(secrets).where(eq(secrets.workspaceId, workspaceId)));
    for (const s of rows) expect(decryptSecret(s.encryptedValue, s)).toBe(at("https://flowforge.test", demoSecrets)[s.keyName as keyof typeof demoSecrets]);
    const [total] = await asServer((tx) => tx.select({ n: count() }).from(runs).where(eq(runs.workspaceId, workspaceId)));
    expect(total!.n).toBe(demoWorkflows.reduce((n, w) => n + w.runs(Date.now()).length, 0));
  });

  it("protects the shared account from a changed password or email", async () => {
    expect(await admin`update auth.users set encrypted_password = 'x' where id = ${user}`.then(() => "changed", pgCode)).toBe("P0001");
    expect(await admin`update auth.users set email_change = 'x@example.com' where id = ${user}`.then(() => "changed", pgCode)).toBe("P0001");
    const [created] = await admin`select flowforge_private.create_workspace(${user}, 'Lain') as id`;
    expect(created!.id).toBeNull();
  });
});
