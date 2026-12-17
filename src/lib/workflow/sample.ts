import type { Json } from "@/lib/db/schema";
import type { WorkflowDefinition } from "./definition";
import { templateFields } from "./nodes";
import { references } from "./template";

const guesses: [RegExp, Json][] = [
  [/mail/i, "ani@example.com"],
  [/amount|total|price|jumlah|harga|nominal|qty|score|skor/i, 150_000],
  [/(^|_)(id|no|nomor|kode)$/i, "A-1001"],
  [/company|perusahaan|toko/i, "Toko Melati"],
  [/name|nama/i, "Ani Lestari"],
  [/message|pesan|text|teks/i, "Halo, saya tertarik dengan produknya."],
];
const guess = (key: string): Json => guesses.find(([pattern]) => pattern.test(key))?.[1] ?? "contoh";

type Tree = { [key: string]: Json };

/** Sample data with exactly the fields the workflow reads from its webhook, so a first test is not missing any of them. */
export function sampleBody(definition: WorkflowDefinition): Json {
  const trigger = definition.nodes.find((n) => n.type === "WEBHOOK_TRIGGER");
  const body: Tree = {};
  for (const [, text] of definition.nodes.flatMap(templateFields)) {
    for (const ref of references(text)) {
      if (ref.kind !== "output" || ref.nodeId !== trigger?.id || ref.path[0] !== "body" || ref.path.length < 2) continue;
      const path = ref.path.slice(1);
      let at = body;
      path.forEach((key, i) => {
        const known = Object.hasOwn(at, key) ? at[key] : undefined;
        const isBranch = typeof known === "object" && known !== null && !Array.isArray(known);
        if (i === path.length - 1) {
          if (known === undefined) set(at, key, guess(key));
        } else {
          if (!isBranch) set(at, key, {});
          at = at[key] as Tree;
        }
      });
    }
  }
  return Object.keys(body).length ? body : { nama: "Ani Lestari", email: "ani@example.com", pesan: "Halo, saya tertarik dengan produknya." };
}

/** Also safe for a field called __proto__. */
const set = (target: Tree, key: string, value: Json) => Object.defineProperty(target, key, { value, enumerable: true, configurable: true, writable: true });
