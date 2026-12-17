import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import postgres from "postgres";
import { asServer } from "@/lib/db/client";
import { members, runs, steps, workflows, workspaces } from "@/lib/db/schema";
import { newWebhookToken } from "@/lib/workflow/token";

/** Superuser connection, for what Supabase Auth or a person at the console would do. */
export const admin = postgres(process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/flowforge_test", { max: 2, onnotice: () => {} });

export async function signUp(name: string, appMeta: Record<string, boolean> = {}) {
  const id = randomUUID();
  await admin`insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) values (${id}, ${`${id}@Example.com`}, ${admin.json({ full_name: name })}, ${admin.json(appMeta)})`;
  const owned = await asServer((tx) => tx.select({ id: workspaces.id, name: workspaces.name, slug: workspaces.slug }).from(members)
    .innerJoin(workspaces, eq(workspaces.id, members.workspaceId)).where(and(eq(members.userId, id), eq(members.role, "OWNER"))));
  return { id, workspaceId: owned[0]?.id ?? "", owned };
}

export async function createWorkflow(workspaceId: string) {
  return asServer(async (tx) => {
    const definition = { nodes: [], edges: [] };
    const [workflow] = await tx.insert(workflows).values({ workspaceId, name: "Uji", webhookToken: newWebhookToken(), definition }).returning();
    const [run] = await tx.insert(runs).values({ workspaceId, workflowId: workflow!.id, triggerType: "MANUAL_TEST", triggerPayload: {}, definition }).returning();
    await tx.insert(steps).values({ workspaceId, runId: run!.id, nodeId: "a", nodeType: "WEBHOOK_TRIGGER", nodeLabel: "A", status: "SUCCESS" });
    return { workflow: workflow!, run: run! };
  });
}
