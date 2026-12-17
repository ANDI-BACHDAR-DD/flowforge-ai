"use server";

import { randomBytes } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireWorkspace, WORKSPACE_COOKIE } from "@/lib/auth";
import { asServer, asUser } from "@/lib/db/client";
import { workspaces } from "@/lib/db/schema";
import { resetDemo } from "@/lib/demo/reset";
import { AppError } from "@/lib/errors";
import { toFailure } from "@/lib/http";
import { log } from "@/lib/log";
import { rateLimit } from "@/lib/rate-limit";
import { APP_HOME } from "@/lib/safe-next";
import { addSecret, deleteSecret, replaceSecret, secretName, secretValue } from "@/lib/secrets";
import type { FormState } from "../auth/actions";

type Context = Awaited<ReturnType<typeof requireWorkspace>>;

/** Server actions are public endpoints. Each one checks the session, then works through row-level security. */
async function run(name: string, work: (context: Context) => Promise<string | void>): Promise<FormState> {
  const context = await requireWorkspace();
  try {
    const success = await work(context);
    revalidatePath("/", "layout");
    return success ? { success } : {};
  } catch (error) {
    const { status, body } = toFailure(error);
    if (status >= 500) log("error", "action.failed", { action: name, error });
    return body.error.fields ? { fields: body.error.fields } : { error: body.error.message };
  }
}

const cookieOptions = { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 365 } as const;

// Secrets ----------------------------------------------------------------------

function requireOwner({ workspace }: Context) {
  if (workspace.role !== "OWNER") throw new AppError(403, "FORBIDDEN", "Hanya pemilik ruang kerja yang bisa mengubah kredensial.");
}

/** Visitors share the demo workspace, so a real key typed there could be used by the next visitor. The server fills in a dummy instead. */
const valueFrom = ({ workspace }: Context, form: FormData) =>
  workspace.isDemo ? `demo-${randomBytes(12).toString("hex")}` : z.object({ value: secretValue }).parse({ value: form.get("value") }).value;

export async function createSecretAction(_: FormState, form: FormData): Promise<FormState> {
  return run("createSecret", async (context) => {
    requireOwner(context);
    const { keyName } = z.object({ keyName: secretName }).parse({ keyName: form.get("keyName") });
    await addSecret(context.user.id, context.workspace.id, keyName, valueFrom(context, form));
    return `${keyName} tersimpan. Pakai di workflow dengan {{secrets.${keyName}}}.`;
  });
}

export async function replaceSecretAction(id: string, _: FormState, form: FormData): Promise<FormState> {
  return run("replaceSecret", async (context) => {
    requireOwner(context);
    await replaceSecret(context.user.id, context.workspace.id, z.uuid().parse(id), valueFrom(context, form));
    return "Nilai baru tersimpan. Nilai lama sudah tidak ada.";
  });
}

export async function deleteSecretAction(id: string): Promise<FormState> {
  return run("deleteSecret", async (context) => {
    requireOwner(context);
    await deleteSecret(context.user.id, context.workspace.id, z.uuid().parse(id));
  });
}

// Workspaces -------------------------------------------------------------------

const workspaceName = z.object({ name: z.string().trim().min(2, "Nama minimal 2 huruf.").max(80, "Nama terlalu panjang.") });

export async function renameWorkspace(_: FormState, form: FormData): Promise<FormState> {
  return run("renameWorkspace", async ({ user, workspace }) => {
    const { name } = workspaceName.parse({ name: form.get("name") });
    const changed = await asUser(user.id, (tx) => tx.update(workspaces).set({ name }).where(eq(workspaces.id, workspace.id)).returning({ id: workspaces.id }));
    if (!changed.length) throw new AppError(403, "FORBIDDEN", "Hanya pemilik yang bisa mengganti nama ruang kerja.");
    return "Nama ruang kerja tersimpan.";
  });
}

export async function createWorkspace(_: FormState, form: FormData): Promise<FormState> {
  let created: string | null = null;
  const result = await run("createWorkspace", async ({ user }) => {
    const { name } = workspaceName.parse({ name: form.get("name") });
    const rows = await asServer((tx) => tx.execute<{ id: string | null }>(sql`select flowforge_private.create_workspace(${user.id}, ${name}) as id`));
    created = rows[0]?.id ?? null;
    if (!created) throw new AppError(409, "LIMIT", "Satu akun bisa memiliki paling banyak 5 ruang kerja.");
  });
  if (!created) return result;
  (await cookies()).set(WORKSPACE_COOKIE, created, cookieOptions);
  redirect(APP_HOME);
}

export async function switchWorkspace(form: FormData): Promise<void> {
  const { workspaces: mine } = await requireWorkspace();
  const chosen = mine.find((w) => w.id === form.get("workspace"));
  if (chosen) (await cookies()).set(WORKSPACE_COOKIE, chosen.id, cookieOptions);
  redirect(APP_HOME);
}

export async function resetDemoWorkspace(): Promise<FormState> {
  return run("resetDemo", async ({ user, workspace }) => {
    if (!workspace.isDemo) throw new AppError(403, "FORBIDDEN", "Hanya ruang kerja demo yang bisa dikembalikan.");
    await rateLimit("demo-reset", user.id, 10, 3600);
    await resetDemo();
    return "Data demo sudah kembali ke awal.";
  });
}
