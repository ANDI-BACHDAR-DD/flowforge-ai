import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { WorkflowEditor } from "@/components/editor/editor";
import { requireWorkspace } from "@/lib/auth";
import { appUrl } from "@/lib/env";
import { listSecrets } from "@/lib/secrets";
import { definitionSchema } from "@/lib/workflow/definition";
import { getWorkflow } from "@/lib/workflows";

export const metadata: Metadata = { title: "Editor" };

export default async function EditorPage({ params }: PageProps<"/workflows/[id]/editor">) {
  const { id } = await params;
  const { user, workspace } = await requireWorkspace();
  if (!z.uuid().safeParse(id).success) notFound();
  const [workflow, secrets] = await Promise.all([getWorkflow(user.id, workspace.id, id), listSecrets(user.id, workspace.id)]);
  if (!workflow) notFound();
  const { webhookToken, definition, ...rest } = workflow;
  return (
    <WorkflowEditor
      key={workflow.id}
      workflow={{ ...rest, definition: definitionSchema.parse(definition), isDemo: workspace.isDemo, secretNames: secrets.map((s) => s.keyName), webhookUrl: appUrl(`/api/webhooks/${webhookToken}`) }}
    />
  );
}
