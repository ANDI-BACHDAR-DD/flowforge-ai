import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { secretName } from "@/lib/secrets";

const owner = { workspaceId: "ws-1", keyName: "API_KEY" };

describe("secret encryption", () => {
  it("returns the original value, including non-ASCII text", () => {
    for (const value of ["sk-abc123", "kata sandi é 日本", "x".repeat(8000)]) expect(decryptSecret(encryptSecret(value, owner), owner)).toBe(value);
  });

  it("never produces the same output twice and never contains the value", () => {
    const [a, b] = [encryptSecret("sk-abc123", owner), encryptSecret("sk-abc123", owner)];
    expect(a).not.toBe(b);
    expect(Buffer.from(a.split(":")[2]!, "base64").toString()).not.toContain("sk-abc");
  });

  it.each([0, 1, 2])("rejects a change to part %i", (part) => {
    const parts = encryptSecret("sk-abc123", owner).split(":");
    const bytes = Buffer.from(parts[part]!, "base64");
    bytes[0]! ^= 1;
    parts[part] = bytes.toString("base64");
    expect(() => decryptSecret(parts.join(":"), owner)).toThrow();
  });

  it("rejects a value copied to another workspace or name", () => {
    const stored = encryptSecret("sk-abc123", owner);
    expect(() => decryptSecret(stored, { ...owner, workspaceId: "ws-2" })).toThrow();
    expect(() => decryptSecret(stored, { ...owner, keyName: "OTHER" })).toThrow();
  });

  it("rejects a shortened authentication tag and plain text", () => {
    const [iv, tag, data] = encryptSecret("sk-abc123", owner).split(":");
    const short = Buffer.from(tag!, "base64").subarray(0, 4).toString("base64");
    expect(() => decryptSecret([iv, short, data].join(":"), owner)).toThrow("malformed");
    expect(() => decryptSecret("sk-abc123", owner)).toThrow("malformed");
  });
});

it("normalises secret names to the form used in templates", () => {
  expect(secretName.parse(" discord webhook-url ")).toBe("DISCORD_WEBHOOK_URL");
  for (const bad of ["", "A", "1KEY", "KEY!", "K".repeat(65)]) expect(secretName.safeParse(bad).success, bad).toBe(false);
});
