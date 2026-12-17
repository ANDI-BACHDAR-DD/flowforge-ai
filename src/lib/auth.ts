import "server-only";
import { asc, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { asUser } from "./db/client";
import { members, workspaces } from "./db/schema";
import { AppError } from "./errors";
import { supabaseForUser } from "./supabase/server";

export const WORKSPACE_COOKIE = "ff_workspace";

/** Checks the token's signature. Reading the session cookie alone would trust whatever the browser sent. */
export const currentUser = cache(async () => {
  const { data } = await (await supabaseForUser()).auth.getClaims();
  return data ? { id: data.claims.sub, email: String(data.claims.email ?? "") } : null;
});

/** For API routes, which answer with a status instead of sending the browser to the login page. */
export async function requireUserId(): Promise<string> {
  const user = await currentUser();
  if (!user) throw new AppError(401, "SIGNED_OUT", "Sesi berakhir. Silakan masuk lagi.");
  return user.id;
}

/** The signed-in user and the workspace they are looking at. Every page and action in the app starts here. */
export const requireWorkspace = cache(async () => {
  const user = await currentUser();
  if (!user) redirect("/login");
  const all = await asUser(user.id, (tx) =>
    tx.select({ id: workspaces.id, name: workspaces.name, isDemo: workspaces.isDemo, role: members.role })
      .from(members).innerJoin(workspaces, eq(workspaces.id, members.workspaceId)).where(eq(members.userId, user.id)).orderBy(asc(workspaces.createdAt)),
  );
  const chosen = (await cookies()).get(WORKSPACE_COOKIE)?.value;
  const workspace = all.find((w) => w.id === chosen) ?? all[0];
  if (!workspace) redirect("/login?error=workspace");
  return { user, workspace, workspaces: all };
});
