import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { RunInspector } from "@/components/run-inspector";
import { requireWorkspace } from "@/lib/auth";
import { getRun, getRunContext } from "@/lib/runs";

export const metadata: Metadata = { title: "Eksekusi" };

export default async function RunPage({ params }: PageProps<"/runs/[id]">) {
  const { user, workspace } = await requireWorkspace();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [run, context] = await Promise.all([getRun(user.id, id), getRunContext(user.id, workspace.id, id)]);
  if (!run || !context) notFound();
  return <RunInspector key={id} initial={run} context={context} />;
}
