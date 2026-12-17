import type { NodeType, WorkflowDefinition } from "./definition";

export const nodeNames: Record<NodeType, string> = {
  WEBHOOK_TRIGGER: "Webhook",
  CRON_TRIGGER: "Jadwal",
  HTTP_REQUEST: "Permintaan HTTP",
  AI_TRANSFORM: "Olah dengan AI",
  IF_ELSE: "Cabang jika/maka",
  SEND_EMAIL: "Kirim email",
};

/** The secret names a workflow refers to, so the vault can show where each one is used. */
export function usedSecrets(definition: WorkflowDefinition): Set<string> {
  const text = JSON.stringify(definition.nodes.map((n) => n.data));
  return new Set([...text.matchAll(/\{\{\s*secrets\.([A-Z][A-Z0-9_]*)\s*\}\}/g)].map((m) => m[1]!));
}
