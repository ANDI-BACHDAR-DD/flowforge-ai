// Templates look like {{form.output.body.email}} or {{secrets.SLACK_WEBHOOK_URL}}. They are only ever read
// as a path into known data. Nothing written between the braces is executed.

export type Reference =
  | { kind: "output"; raw: string; nodeId: string; path: string[] }
  | { kind: "secret"; raw: string; name: string }
  | { kind: "invalid"; raw: string };

const OUTPUT = /^([a-z][a-z0-9_]*)\.output((?:\.[A-Za-z0-9_-]+)*)$/;
const SECRET = /^secrets\.([A-Z][A-Z0-9_]*)$/;

export function parseReference(raw: string): Reference {
  const text = raw.trim();
  const secret = SECRET.exec(text);
  if (secret) return { kind: "secret", raw, name: secret[1]! };
  const output = OUTPUT.exec(text);
  if (output) return { kind: "output", raw, nodeId: output[1]!, path: output[2]!.split(".").slice(1) };
  return { kind: "invalid", raw };
}

/** Every template in a text. An opening {{ without its closing braces counts as invalid. */
export function references(text: string): Reference[] {
  const found: Reference[] = [];
  for (let at = text.indexOf("{{"); at !== -1; ) {
    const end = text.indexOf("}}", at);
    const next = text.indexOf("{{", at + 2);
    if (end === -1 || (next !== -1 && next < end)) {
      found.push({ kind: "invalid", raw: text.slice(at + 2, at + 30) });
      at = next;
    } else {
      found.push(parseReference(text.slice(at + 2, end)));
      at = next;
    }
  }
  return found;
}
