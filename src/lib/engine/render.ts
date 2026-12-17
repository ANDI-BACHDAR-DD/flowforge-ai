import type { Json } from "@/lib/db/schema";
import { parseReference, type Reference } from "@/lib/workflow/template";

/** What templates can see: the output of finished steps, and secrets by name. */
export type Scope = { outputs: ReadonlyMap<string, Json>; secret: (name: string) => string };

/** Follows a path through plain data. Only own properties count, so {{a.output.constructor}} finds nothing. */
export function lookup(reference: Reference, { outputs, secret }: Scope): Json {
  if (reference.kind === "secret") return secret(reference.name);
  if (reference.kind === "invalid") return null;
  let value: Json | undefined = outputs.get(reference.nodeId);
  for (const key of reference.path) {
    if (value === null || typeof value !== "object" || !Object.hasOwn(value, key)) return null;
    value = (value as { [key: string]: Json })[key];
  }
  return value ?? null;
}

const asText = (value: Json): string => (value === null ? "" : typeof value === "string" ? value : JSON.stringify(value));

const replace = (template: string, scope: Scope, write: (value: Json, offset: number) => string) =>
  template.replace(/\{\{([^{}]*)\}\}/g, (_, raw: string, offset: number) => write(lookup(parseReference(raw), scope), offset));

export const renderText = (template: string, scope: Scope) => replace(template, scope, asText);

/** Data in the middle of an address is escaped, so it cannot add a path, a query or another host. */
export const renderUrl = (template: string, scope: Scope) => replace(template.trim(), scope, (value, offset) => (offset === 0 ? asText(value) : encodeURIComponent(asText(value))));

/** Inside quotes a value is escaped as text. Outside quotes it becomes JSON itself. Either way the result stays valid. */
export function renderJson(template: string, scope: Scope): string {
  let inString = false;
  let at = 0;
  let result = "";
  while (at < template.length) {
    const reference = /^\{\{([^{}]*)\}\}/.exec(template.slice(at, at + 400));
    if (reference) {
      const value = lookup(parseReference(reference[1]!), scope);
      result += inString ? JSON.stringify(asText(value)).slice(1, -1) : JSON.stringify(value);
      at += reference[0].length;
      continue;
    }
    const char = template[at]!;
    if (char === "\\" && inString) {
      result += template.slice(at, at + 2);
      at += 2;
      continue;
    }
    if (char === '"') inString = !inString;
    result += char;
    at++;
  }
  return result;
}

/** A condition with the real values filled in, for the log: 'HOT' == 'HOT'. */
export const renderCondition = (template: string, scope: Scope) => replace(template, scope, (value) => (typeof value === "string" ? `'${value}'` : JSON.stringify(value)));

const MAX_STORED = 256 * 1024;

/**
 * Makes data safe to store: secrets are blanked out, because a server may echo the token it received,
 * and null characters are removed, because PostgreSQL cannot hold them in JSON.
 */
export function toStored(value: Json, secrets: Iterable<string> = []): Json {
  const hidden = [...secrets].filter((s) => s.length >= 6);
  const clean = (text: string) => hidden.reduce((t, s) => t.replaceAll(s, "***"), text.replaceAll("\0", ""));
  const walk = (v: Json): Json => {
    if (typeof v === "string") return clean(v);
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, inner]) => [clean(k), walk(inner)]));
    return v;
  };
  const stored = walk(value);
  const size = JSON.stringify(stored).length;
  return size > MAX_STORED ? { truncated: true, size } : stored;
}
