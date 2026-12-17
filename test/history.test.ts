import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { asServer } from "@/lib/db/client";
import { runs, workflows, type RunStatus, type RunTrigger } from "@/lib/db/schema";
import { createRun } from "@/lib/engine/run";
import { getReplay, getRunContext, historyFilters, listRuns, listWorkflowNames } from "@/lib/runs";
import { admin, createWorkflow, signUp } from "./support/fixtures";

let user: Awaited<ReturnType<typeof signUp>>;
let first: Awaited<ReturnType<typeof createWorkflow>>;
let second: Awaited<ReturnType<typeof createWorkflow>>;

beforeAll(async () => {
  user = await signUp("Arsip");
  first = await createWorkflow(user.workspaceId);
  second = await createWorkflow(user.workspaceId);
  // Sixty runs in pairs with the same moment, so paging has to use the id to tell them apart.
  const base = { workspaceId: user.workspaceId, workflowId: first.workflow.id, definition: { nodes: [], edges: [] }, triggerPayload: {} };
  const kinds: [RunStatus, RunTrigger][] = [["SUCCESS", "WEBHOOK"], ["FAILED", "CRON"], ["SUCCESS", "REPLAY"]];
  await asServer((tx) => tx.insert(runs).values(Array.from({ length: 60 }, (_, i) => ({ ...base, status: kinds[i % 3]![0], triggerType: kinds[i % 3]![1], createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, Math.floor(i / 2))) }))));
});

describe("history", () => {
  const list = (filters: Record<string, unknown> = {}, who = user.id) => listRuns(who, user.workspaceId, historyFilters.parse(filters));

  it("pages through every run exactly once, newest first", async () => {
    const seen: string[] = [];
    let before: string | null = null;
    let pages = 0;
    do {
      const page: Awaited<ReturnType<typeof listRuns>> = await list(before ? { before } : {});
      seen.push(...page.rows.map((r) => r.id));
      before = page.next;
      pages++;
    } while (before);
    const expected = await admin`select id from flowforge.execution_runs where workspace_id = ${user.workspaceId} order by created_at desc, id desc`;
    expect(seen).toEqual(expected.map((r) => r.id));
    expect(pages).toBe(3);
  });

  it("combines filters", async () => {
    expect((await list({ workflow: second.workflow.id })).rows.map((r) => r.id)).toEqual([second.run.id]);
    const failed = (await list({ status: "FAILED", trigger: "CRON" })).rows;
    expect(failed).toHaveLength(20);
    expect(failed.every((r) => r.status === "FAILED" && r.trigger === "CRON")).toBe(true);
    expect((await list({ status: "FAILED", trigger: "WEBHOOK" })).rows).toEqual([]);
  });

  it("ignores nonsense in the address", () => {
    expect(historyFilters.parse({ workflow: "x' or 1=1", status: "DONE", trigger: ["CRON", "WEBHOOK"], before: "2026_1" })).toEqual({});
    expect(historyFilters.parse({ before: `2026-99-99T00:00:00.000000Z_${user.id}` })).toEqual({});
  });

  it("belongs to the members of the workspace", async () => {
    const stranger = await signUp("Asing");
    expect((await list({}, stranger.id)).rows).toEqual([]);
    expect(await listWorkflowNames(stranger.id, user.workspaceId)).toEqual([]);
    expect(await getRunContext(stranger.id, user.workspaceId, first.run.id)).toBeNull();
    await expect(getReplay(stranger.id, user.workspaceId, first.run.id)).rejects.toMatchObject({ status: 404 });
  });
});

it("a replay takes the old data and the current workflow, and both runs point at each other", async () => {
  const definition = { nodes: [], edges: [], note: "new" } as never;
  const old = await createRun({ workspaceId: user.workspaceId, workflowId: second.workflow.id, definition: { nodes: [], edges: [] }, trigger: "WEBHOOK", payload: { body: { a: 1 } } });
  await asServer((tx) => tx.update(workflows).set({ definition }).where(eq(workflows.id, second.workflow.id)));
  const source = await getReplay(user.id, user.workspaceId, old);
  expect(source).toEqual({ workflowId: second.workflow.id, payload: { body: { a: 1 } }, definition });
  const replay = await createRun({ workspaceId: user.workspaceId, trigger: "REPLAY", replayOf: old, ...source });
  expect(await getRunContext(user.id, user.workspaceId, replay)).toMatchObject({ original: { id: old }, replays: [], edited: false });
  expect(await getRunContext(user.id, user.workspaceId, old)).toMatchObject({ original: null, replays: [{ id: replay }], edited: true });
});
