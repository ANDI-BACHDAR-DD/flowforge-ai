import type { Json } from "@/lib/db/schema";
import { fieldNames, type WorkflowDefinition, type WorkflowNode } from "./definition";
import { ancestors, depths } from "./graph";

export type Suggestion = { value: string; from: string; example?: string };

/** What each kind of step always returns. */
function knownPaths(node: WorkflowNode): string[] {
  switch (node.type) {
    case "WEBHOOK_TRIGGER": return ["body", "query"];
    case "CRON_TRIGGER": return ["scheduled", "timezone"];
    case "HTTP_REQUEST": return ["status", "body"];
    case "AI_TRANSFORM": return node.data.output === "text" ? ["text"] : fieldNames(node.data.fields);
    case "IF_ELSE": return ["result"];
    case "SEND_EMAIL": return ["accepted"];
  }
}

/** Lists the paths inside a real output, so {{form.output.body.email}} can be picked instead of guessed. */
function samplePaths(value: Json, prefix = "", depth = 0): [path: string, example: string][] {
  if (depth > 4 || value === null || typeof value !== "object" || Array.isArray(value)) return prefix ? [[prefix, preview(value)]] : [];
  return [
    ...(prefix ? [[prefix, preview(value)] as [string, string]] : []),
    ...Object.entries(value).filter(([key]) => /^[A-Za-z0-9_-]+$/.test(key)).slice(0, 30).flatMap(([key, inner]) => samplePaths(inner, prefix ? `${prefix}.${key}` : key, depth + 1)),
  ];
}

function preview(value: Json): string {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text.length > 48 ? `${text.slice(0, 47)}…` : text;
}

/** Everything a step may refer to: the output of earlier steps, nearest first, then the secrets. */
export function suggestionsFor(definition: WorkflowDefinition, nodeId: string, samples: Record<string, Json>, secretNames: string[]): Suggestion[] {
  const before = ancestors(definition, nodeId);
  const depth = depths(definition);
  const outputs = definition.nodes.filter((n) => before.has(n.id)).toSorted((a, b) => depth.get(b.id)! - depth.get(a.id)!).flatMap((n) => {
    const paths = new Map<string, string | undefined>(knownPaths(n).map((p) => [p, undefined]));
    for (const [path, example] of samplePaths(samples[n.id] ?? null)) paths.set(path, example);
    return [...paths].map(([path, example]): Suggestion => ({ value: `${n.id}.output.${path}`, from: n.data.label, ...(example !== undefined && { example }) }));
  });
  return [...outputs, ...secretNames.map((name): Suggestion => ({ value: `secrets.${name}`, from: "Kredensial" }))];
}
