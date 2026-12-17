import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { env } from "./env";

const ALGORITHM = "aes-256-gcm";
const key = () => Buffer.from(env().ENCRYPTION_MASTER_KEY, "base64");

/** Where a secret belongs. Authenticated together with the value, but not stored inside it. */
export type SecretOwner = { workspaceId: string; keyName: string };
const context = (owner: SecretOwner) => Buffer.from(`${owner.workspaceId}:${owner.keyName}`);

/** Returns `iv:authTag:ciphertext`, each part in base64. */
export function encryptSecret(value: string, owner: SecretOwner): string {
  // A new IV every time. Reusing one with the same key breaks GCM completely.
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, key(), iv);
  cipher.setAAD(context(owner));
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), ciphertext].map((part) => part.toString("base64")).join(":");
}

/** Throws when the value was changed, the key is wrong, or the row was copied to another workspace or name. */
export function decryptSecret(stored: string, owner: SecretOwner): string {
  const [iv, tag, ciphertext, extra] = stored.split(":").map((part) => Buffer.from(part, "base64"));
  if (iv?.length !== 12 || tag?.length !== 16 || !ciphertext || extra) throw new Error("Stored secret is malformed");
  const decipher = createDecipheriv(ALGORITHM, key(), iv, { authTagLength: 16 });
  decipher.setAAD(context(owner));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}
