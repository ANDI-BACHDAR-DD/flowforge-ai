import { and, asc, count, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { decryptSecret, encryptSecret } from "./crypto";
import { asServer, asUser, pgCode } from "./db/client";
import { secrets } from "./db/schema";
import { AppError, notFound } from "./errors";

const MAX_SECRETS = 50;

/** "discord webhook-url" becomes DISCORD_WEBHOOK_URL, the form used in {{secrets.…}}. */
export const secretName = z.string().trim().toUpperCase().transform((s) => s.replace(/[\s-]+/g, "_"))
  .pipe(z.string().regex(/^[A-Z][A-Z0-9_]{1,63}$/, "Pakai 2 sampai 64 huruf, angka, atau garis bawah, dan awali dengan huruf."));
export const secretValue = z.string().trim().min(1, "Isi nilainya.").max(8000, "Nilainya terlalu panjang.");

/** Names and dates only. The database role behind asUser has no permission to read the encrypted value. */
export const listSecrets = (userId: string, workspaceId: string) =>
  asUser(userId, (tx) =>
    tx.select({ id: secrets.id, keyName: secrets.keyName, createdAt: secrets.createdAt, updatedAt: secrets.updatedAt })
      .from(secrets).where(eq(secrets.workspaceId, workspaceId)).orderBy(asc(secrets.keyName)));

export async function addSecret(userId: string, workspaceId: string, keyName: string, value: string) {
  try {
    await asUser(userId, async (tx) => {
      const [total] = await tx.select({ n: count(secrets.id) }).from(secrets).where(eq(secrets.workspaceId, workspaceId));
      if (total && total.n >= MAX_SECRETS) throw new AppError(409, "LIMIT", `Satu ruang kerja menampung paling banyak ${MAX_SECRETS} kredensial.`);
      // No RETURNING: this role may write the ciphertext but not read it back.
      await tx.insert(secrets).values({ workspaceId, keyName, encryptedValue: encryptSecret(value, { workspaceId, keyName }) });
    });
  } catch (error) {
    if (pgCode(error) === "23505") throw new AppError(409, "EXISTS", `${keyName} sudah ada. Pakai tombol Ganti nilai untuk mengubahnya.`);
    throw error;
  }
}

export const replaceSecret = (userId: string, workspaceId: string, id: string, value: string) =>
  asUser(userId, async (tx) => {
    const mine = and(eq(secrets.id, id), eq(secrets.workspaceId, workspaceId));
    const [row] = await tx.select({ keyName: secrets.keyName }).from(secrets).where(mine);
    if (!row) throw notFound("Kredensial");
    await tx.update(secrets).set({ encryptedValue: encryptSecret(value, { workspaceId, keyName: row.keyName }) }).where(mine);
  });

export const deleteSecret = (userId: string, workspaceId: string, id: string) =>
  asUser(userId, async (tx) => {
    const gone = await tx.delete(secrets).where(and(eq(secrets.id, id), eq(secrets.workspaceId, workspaceId))).returning({ id: secrets.id });
    if (!gone.length) throw notFound("Kredensial");
  });

/** For the engine only: decrypts the secrets one workflow refers to, and no others. */
export async function readSecrets(workspaceId: string, names: string[]): Promise<Map<string, string>> {
  if (!names.length) return new Map();
  const rows = await asServer((tx) => tx.select().from(secrets).where(and(eq(secrets.workspaceId, workspaceId), inArray(secrets.keyName, names))));
  return new Map(rows.map((row) => [row.keyName, decryptSecret(row.encryptedValue, row)]));
}
