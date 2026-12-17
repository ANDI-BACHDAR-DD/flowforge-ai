import { z } from "zod";

const optional = z.string().trim().min(1).optional().or(z.literal("").transform(() => undefined));

const schema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
  DATABASE_URL: z.string().min(1),
  // 32 random bytes. Losing it makes every stored secret unreadable, so it needs a backup.
  ENCRYPTION_MASTER_KEY: z.base64().refine((s) => Buffer.from(s, "base64").length === 32, "must be 32 bytes in base64"),
  APP_URL: optional,
  DEMO_PASSWORD: optional,
  // Without QStash a run still happens, but after the response in the same function, and it does not survive a crash.
  QSTASH_TOKEN: optional,
  QSTASH_URL: optional,
  QSTASH_CURRENT_SIGNING_KEY: optional,
  QSTASH_NEXT_SIGNING_KEY: optional,
  GEMINI_API_KEY: optional,
  // Tried from left to right, so a retired or busy model does not take the feature down.
  AI_MODEL: z.string().default("gemini-3.5-flash-lite,gemini-3.5-flash").transform((s) => s.split(",").map((m) => m.trim()).filter(Boolean)),
  RESEND_API_KEY: optional,
  EMAIL_FROM: optional,
});

export type Env = z.infer<typeof schema>;
let cached: Env | undefined;

/** Read on first use, not at import, so `next build` needs no secrets. */
export function env(): Env {
  if (cached) return cached;
  // Values copied from a .env example often arrive with their quotes.
  const unquoted = Object.fromEntries(Object.entries(process.env).map(([key, value]) => [key, value?.trim().replace(/^(["'])(.*)\1$/s, "$2")]));
  const result = schema.safeParse(unquoted);
  if (!result.success) {
    throw new Error(`Missing or invalid environment variables: ${result.error.issues.map((i) => i.path.join(".")).join(", ")}`);
  }
  return (cached = result.data);
}

/** Never built from the Host header: an attacker could point emailed links at their own site. */
export function appUrl(path = ""): string {
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const base = env().APP_URL ?? (vercel ? `https://${vercel}` : "http://localhost:3000");
  return base.replace(/\/$/, "") + path;
}
