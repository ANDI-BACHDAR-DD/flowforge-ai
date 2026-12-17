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
});

export type Env = z.infer<typeof schema>;
let cached: Env | undefined;

/** Read on first use, not at import, so `next build` needs no secrets. */
export function env(): Env {
  if (cached) return cached;
  const result = schema.safeParse(process.env);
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
