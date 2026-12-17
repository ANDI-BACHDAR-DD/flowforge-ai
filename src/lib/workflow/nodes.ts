import { isTrigger, type NodeOf, type NodeType, type WorkflowDefinition, type WorkflowNode } from "./definition";
import { references } from "./template";

export const nodeNames: Record<NodeType, string> = {
  WEBHOOK_TRIGGER: "Webhook",
  CRON_TRIGGER: "Jadwal",
  HTTP_REQUEST: "Permintaan HTTP",
  AI_TRANSFORM: "Olah dengan AI",
  IF_ELSE: "Cabang jika/maka",
  SEND_EMAIL: "Kirim email",
};

/** Every place in a step where a template may be written, with the name of its field in the editor. */
export function templateFields({ type, data }: WorkflowNode): [field: string, value: string][] {
  switch (type) {
    case "HTTP_REQUEST": return [["url", data.url], ...data.headers.map((h, i): [string, string] => [`headers.${i}`, h.value]), ["body", data.body]];
    case "AI_TRANSFORM": return [["system", data.system], ["prompt", data.prompt]];
    case "IF_ELSE": return [["condition", data.condition]];
    case "SEND_EMAIL": return [["to", data.to], ["subject", data.subject], ["body", data.body]];
    default: return [];
  }
}

/** The secret names a workflow refers to, so the vault can show where each one is used. */
export const usedSecrets = (definition: WorkflowDefinition) =>
  new Set(definition.nodes.flatMap(templateFields).flatMap(([, value]) => references(value)).flatMap((r) => (r.kind === "secret" ? [r.name] : [])));

export const emptyData: { [T in NodeType]: NodeOf<T>["data"] } = {
  WEBHOOK_TRIGGER: { label: "Data masuk" },
  CRON_TRIGGER: { label: "Jadwal", cron: "0 8 * * *", timezone: "Asia/Jakarta" },
  HTTP_REQUEST: { label: "Kirim ke API", method: "POST", url: "", headers: [{ name: "Content-Type", value: "application/json" }], body: "" },
  AI_TRANSFORM: { label: "Olah dengan AI", system: "", prompt: "", output: "text", fields: "" },
  IF_ELSE: { label: "Periksa kondisi", condition: "" },
  SEND_EMAIL: { label: "Kirim email", to: "", subject: "", body: "" },
};

const idPrefix: Record<NodeType, string> = { WEBHOOK_TRIGGER: "trigger", CRON_TRIGGER: "trigger", HTTP_REQUEST: "http", AI_TRANSFORM: "ai", IF_ELSE: "if", SEND_EMAIL: "email" };

/** A new step with the first free id of its kind: ai_1, ai_2 and so on. */
export function newNode(type: NodeType, position: WorkflowNode["position"], taken: string[]): WorkflowNode {
  const prefix = idPrefix[type];
  let n = 1;
  while (taken.includes(`${prefix}_${n}`)) n++;
  return { id: isTrigger(type) ? prefix : `${prefix}_${n}`, type, position, data: structuredClone(emptyData[type]) } as WorkflowNode;
}
