import { z } from "zod";

// The JSON stored in workflows.definition. The editor, the engine and the demo data all share this shape.

const text = (max: number) => z.string().max(max);

const node = <T extends string, D extends z.ZodRawShape>(type: T, data: D) =>
  z.object({
    // Used inside templates as {{id.output.path}}, so it has to be a plain identifier.
    id: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
    type: z.literal(type),
    position: z.object({ x: z.number(), y: z.number() }),
    data: z.object({ label: z.string().min(1).max(60), ...data }),
  });

export const nodeSchema = z.discriminatedUnion("type", [
  node("WEBHOOK_TRIGGER", {}),
  node("CRON_TRIGGER", { cron: text(100), timezone: text(60) }),
  node("HTTP_REQUEST", { method: z.enum(["GET", "POST", "PUT", "DELETE"]), url: text(2000), headers: z.array(z.object({ name: text(100), value: text(2000) })).max(20), body: text(20_000) }),
  // `fields` names the keys of a JSON answer, separated by commas. Later steps read them as {{id.output.key}}.
  node("AI_TRANSFORM", { system: text(4000), prompt: text(20_000), output: z.enum(["text", "json"]), fields: text(500) }),
  node("IF_ELSE", { condition: text(1000) }),
  node("SEND_EMAIL", { to: text(500), subject: text(300), body: text(20_000) }),
]);

export const edgeSchema = z.object({
  id: z.string().min(1).max(100),
  source: z.string(),
  target: z.string(),
  // Only edges that leave an IF_ELSE node carry a branch.
  sourceHandle: z.enum(["true", "false"]).optional(),
});

export const definitionSchema = z.object({ nodes: z.array(nodeSchema).max(50), edges: z.array(edgeSchema).max(100) });

export type WorkflowNode = z.infer<typeof nodeSchema>;
export type NodeType = WorkflowNode["type"];
export type WorkflowEdge = z.infer<typeof edgeSchema>;
export type WorkflowDefinition = z.infer<typeof definitionSchema>;

export type NodeOf<T extends NodeType> = Extract<WorkflowNode, { type: T }>;

export const isTrigger = (type: NodeType) => type === "WEBHOOK_TRIGGER" || type === "CRON_TRIGGER";

export const fieldNames = (fields: string) => fields.split(",").map((f) => f.trim()).filter(Boolean);
