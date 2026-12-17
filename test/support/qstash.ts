import { createHash, createHmac } from "node:crypto";

export const queueKeys = { QSTASH_TOKEN: "t", QSTASH_CURRENT_SIGNING_KEY: "sig_now", QSTASH_NEXT_SIGNING_KEY: "sig_next" };

/** Signs a message the way QStash does: a JWT tied to one address and one body. */
export function sign(body: string, key: string, url: string) {
  const part = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const head = `${part({ alg: "HS256", typ: "JWT" })}.${part({ iss: "Upstash", sub: url, iat: now, nbf: now - 5, exp: now + 60, jti: "1", body: createHash("sha256").update(body).digest("base64url") })}`;
  return `${head}.${createHmac("sha256", key).update(head).digest("base64url")}`;
}
