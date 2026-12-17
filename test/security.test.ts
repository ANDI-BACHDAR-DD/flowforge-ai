import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { decryptSecret } from "@/lib/crypto";
import { asServer, asUser, pgCode } from "@/lib/db/client";
import { members, runs, secrets, steps, workflows, workspaces } from "@/lib/db/schema";
import { rateLimit } from "@/lib/rate-limit";
import { safeNext } from "@/lib/safe-next";
import { addSecret, deleteSecret, listSecrets, replaceSecret } from "@/lib/secrets";
import { newNode } from "@/lib/workflow/nodes";
import { createWorkflow, deleteWorkflow, getWorkflow, saveWorkflow } from "@/lib/workflows";
import { admin, createWorkflow as seedWorkflow, signUp } from "./support/fixtures";

const DENIED = "42501";
const codeOf = (work: Promise<unknown>) => work.then(() => "no error", pgCode);
const createWorkspace = async (userId: string, name: string) =>
  (await asServer((tx) => tx.execute<{ id: string | null }>(sql`select flowforge_private.create_workspace(${userId}, ${name}) as id`)))[0]!.id;

let ani: Awaited<ReturnType<typeof signUp>>;
let budi: Awaited<ReturnType<typeof signUp>>;
let budiData: Awaited<ReturnType<typeof seedWorkflow>>;

beforeAll(async () => {
  ani = await signUp("Ani Lestari");
  budi = await signUp("Budi");
  await seedWorkflow(ani.workspaceId);
  budiData = await seedWorkflow(budi.workspaceId);
});

describe("sign-up", () => {
  it("creates one workspace with the new user as owner", () => {
    expect(ani.owned).toHaveLength(1);
    expect(ani.owned[0]).toMatchObject({ name: "Ruang Ani Lestari", slug: expect.stringMatching(/^ruang-ani-lestari-[0-9a-f]{6}$/) });
  });

  it("accepts a name without any Latin letters", async () => {
    expect((await signUp("日本")).owned[0]?.slug).toMatch(/^ruang-[0-9a-f]{6}$/);
  });

  it("stops at five workspaces, even for simultaneous requests", async () => {
    const user = await signUp("Banyak");
    const ids = await Promise.all(Array.from({ length: 6 }, (_, i) => createWorkspace(user.id, `Tim ${i}`)));
    expect(ids.filter(Boolean)).toHaveLength(4);
  });
});

describe("tenant isolation", () => {
  it("hides other workspaces even when a query has no workspace filter", async () => {
    await asUser(ani.id, async (tx) => {
      for (const table of [workflows, runs, steps, members]) {
        const rows = await tx.select({ workspaceId: table.workspaceId }).from(table);
        expect(rows.length).toBeGreaterThan(0);
        expect(new Set(rows.map((r) => r.workspaceId))).toEqual(new Set([ani.workspaceId]));
      }
      expect(await tx.select({ id: workspaces.id }).from(workspaces)).toEqual([{ id: ani.workspaceId }]);
    });
  });

  it("ignores updates and deletes aimed at another workspace", async () => {
    await asUser(ani.id, async (tx) => {
      expect(await tx.update(workflows).set({ name: "Diambil" }).where(eq(workflows.id, budiData.workflow.id)).returning({ id: workflows.id })).toEqual([]);
      expect(await tx.delete(workflows).where(eq(workflows.id, budiData.workflow.id)).returning({ id: workflows.id })).toEqual([]);
      expect(await tx.update(workspaces).set({ name: "Diambil" }).where(eq(workspaces.id, budi.workspaceId)).returning({ id: workspaces.id })).toEqual([]);
    });
  });

  it("rejects a secret written into another workspace", async () => {
    expect(await codeOf(addSecret(ani.id, budi.workspaceId, "STOLEN", "x"))).toBe(DENIED);
  });

  it("cannot attach a run to a workflow from another workspace", async () => {
    const insert = asServer((tx) => tx.insert(runs).values({ workspaceId: ani.workspaceId, workflowId: budiData.workflow.id, triggerType: "WEBHOOK", triggerPayload: {}, definition: { nodes: [], edges: [] } }));
    expect(await codeOf(insert)).toBe("23503");
  });

  it("does not leak the user into the next transaction on the same connection", async () => {
    await asUser(ani.id, (tx) => tx.select({ id: workspaces.id }).from(workspaces));
    const [row] = await asServer((tx) => tx.execute<{ who: string; role: string }>(sql`select coalesce(current_setting('app.user_id', true), '') as who, current_user as role`));
    expect(row).toEqual({ who: "", role: "flowforge_app" });
  });

  it("gives Supabase's browser roles no access to the schema", async () => {
    for (const role of ["anon", "authenticated"]) {
      const attempt = admin.begin(async (tx) => { await tx.unsafe(`set local role ${role}`); await tx`select 1 from flowforge.workflows`; });
      expect(await codeOf(attempt)).toBe(DENIED);
    }
  });

  it("does not let a person write run history or move a webhook address", async () => {
    expect(await codeOf(asUser(ani.id, (tx) => tx.update(runs).set({ status: "SUCCESS" })))).toBe(DENIED);
    expect(await codeOf(asUser(ani.id, (tx) => tx.delete(steps)))).toBe(DENIED);
    expect(await codeOf(asUser(ani.id, (tx) => tx.update(workflows).set({ webhookToken: "x" })))).toBe(DENIED);
  });
});

describe("secrets vault", () => {
  const stored = async (id: string) => (await asServer((tx) => tx.select().from(secrets).where(eq(secrets.id, id))))[0]!;

  it("stores, replaces and deletes a value that only the server role can read", async () => {
    await addSecret(ani.id, ani.workspaceId, "API_KEY", "first");
    const [item] = await listSecrets(ani.id, ani.workspaceId);
    expect(Object.keys(item!)).toEqual(["id", "keyName", "createdAt", "updatedAt"]);
    const owner = { workspaceId: ani.workspaceId, keyName: "API_KEY" };
    expect(decryptSecret((await stored(item!.id)).encryptedValue, owner)).toBe("first");

    await replaceSecret(ani.id, ani.workspaceId, item!.id, "second");
    const after = await stored(item!.id);
    expect(decryptSecret(after.encryptedValue, owner)).toBe("second");
    expect(after.updatedAt.getTime()).toBeGreaterThan(item!.updatedAt.getTime());

    expect(await codeOf(asUser(ani.id, (tx) => tx.select({ v: secrets.encryptedValue }).from(secrets)))).toBe(DENIED);
    await expect(addSecret(ani.id, ani.workspaceId, "API_KEY", "again")).rejects.toMatchObject({ code: "EXISTS" });
    await expect(deleteSecret(budi.id, budi.workspaceId, item!.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await deleteSecret(ani.id, ani.workspaceId, item!.id);
    expect(await listSecrets(ani.id, ani.workspaceId)).toEqual([]);
  });

  it("refuses a value that was not encrypted", async () => {
    expect(await codeOf(asServer((tx) => tx.insert(secrets).values({ workspaceId: ani.workspaceId, keyName: "PLAIN", encryptedValue: "sk-abc" })))).toBe("23514");
  });

  it("lets a member see names but not change anything", async () => {
    const citra = await signUp("Citra");
    await asServer((tx) => tx.insert(members).values({ workspaceId: ani.workspaceId, userId: citra.id }));
    await addSecret(ani.id, ani.workspaceId, "SHARED", "x");
    const [item] = await listSecrets(citra.id, ani.workspaceId);
    expect(item?.keyName).toBe("SHARED");
    expect(await codeOf(addSecret(citra.id, ani.workspaceId, "MINE", "x"))).toBe(DENIED);
    await expect(deleteSecret(citra.id, ani.workspaceId, item!.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

it("blocks after the rate limit, separately for each visitor", async () => {
  await rateLimit("t", "a", 2, 3600);
  await rateLimit("t", "a", 2, 3600);
  await expect(rateLimit("t", "a", 2, 3600)).rejects.toMatchObject({ status: 429 });
  await rateLimit("t", "b", 2, 3600);
});

it("only follows login redirects inside the app", () => {
  expect(safeNext("/secrets")).toBe("/secrets");
  for (const bad of ["https://evil.test", "//evil.test", "/workflows/../../x", "/login", "/secretsx", null]) expect(safeNext(bad)).toBe("/workflows");
});

describe("saving a workflow", () => {
  const definition = (url = "https://example.com") => {
    const hook = newNode("WEBHOOK_TRIGGER", { x: 0, y: 0 }, []);
    const api = newNode("HTTP_REQUEST", { x: 220, y: 0 }, []);
    if (api.type === "HTTP_REQUEST") api.data.url = url;
    return { nodes: [hook, api], edges: [{ id: "e", source: hook.id, target: api.id }] };
  };
  const input = (version: string, changes: object = {}) => ({ name: "Pesanan", description: "", isActive: false, definition: definition(), version, ...changes });

  it("stores changes and refuses to overwrite a newer version", async () => {
    const id = await createWorkflow(ani.id, ani.workspaceId, null);
    const first = (await getWorkflow(ani.id, ani.workspaceId, id))!;
    expect(first.definition.nodes.map((n) => n.type)).toEqual(["WEBHOOK_TRIGGER"]);
    const second = await saveWorkflow(ani.id, ani.workspaceId, id, input(first.version));
    expect(second).not.toBe(first.version);
    await expect(saveWorkflow(ani.id, ani.workspaceId, id, input(first.version, { name: "Lama" }))).rejects.toMatchObject({ code: "CONFLICT" });
    expect((await getWorkflow(ani.id, ani.workspaceId, id))!.name).toBe("Pesanan");
    await saveWorkflow(ani.id, ani.workspaceId, id, input(second, { isActive: true }));
    expect((await getWorkflow(ani.id, ani.workspaceId, id))!.isActive).toBe(true);
  });

  it("checks the graph on the server, whatever the browser sends", async () => {
    const id = await createWorkflow(ani.id, ani.workspaceId, null);
    const { version } = (await getWorkflow(ani.id, ani.workspaceId, id))!;
    const circle = definition();
    const extra = newNode("SEND_EMAIL", { x: 0, y: 0 }, []);
    circle.nodes.push(extra);
    circle.edges.push({ id: "f", source: circle.nodes[1]!.id, target: extra.id }, { id: "g", source: extra.id, target: circle.nodes[1]!.id });
    await expect(saveWorkflow(ani.id, ani.workspaceId, id, input(version, { definition: circle }))).rejects.toMatchObject({ code: "INVALID_GRAPH" });
    await expect(saveWorkflow(ani.id, ani.workspaceId, id, input(version, { definition: definition(""), isActive: true }))).rejects.toMatchObject({ code: "INCOMPLETE" });
    await saveWorkflow(ani.id, ani.workspaceId, id, input(version, { definition: definition("") }));
  });

  it("keeps the schedule column in step with the trigger", async () => {
    const id = await createWorkflow(ani.id, ani.workspaceId, "Daily Tech News AI Digest");
    const cron = async () => (await asServer((tx) => tx.select({ cron: workflows.cronExpression }).from(workflows).where(eq(workflows.id, id))))[0]!.cron;
    expect(await cron()).toBe("CRON_TZ=Asia/Jakarta 0 8 * * *");
    await saveWorkflow(ani.id, ani.workspaceId, id, input((await getWorkflow(ani.id, ani.workspaceId, id))!.version));
    expect(await cron()).toBeNull();
  });

  it("is closed to people outside the workspace", async () => {
    const id = await createWorkflow(ani.id, ani.workspaceId, null);
    const { version } = (await getWorkflow(ani.id, ani.workspaceId, id))!;
    expect(await getWorkflow(budi.id, ani.workspaceId, id)).toBeNull();
    await expect(saveWorkflow(budi.id, ani.workspaceId, id, input(version))).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(deleteWorkflow(budi.id, ani.workspaceId, id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await deleteWorkflow(ani.id, ani.workspaceId, id);
    expect(await getWorkflow(ani.id, ani.workspaceId, id)).toBeNull();
  });
});
