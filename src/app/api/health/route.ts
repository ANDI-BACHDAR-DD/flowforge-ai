import { sql } from "drizzle-orm";
import { asServer } from "@/lib/db/client";
import { route } from "@/lib/http";

export const dynamic = "force-dynamic";
export const GET = route("health", async () => {
  await asServer((tx) => tx.execute(sql`select 1`));
  return { status: "ok" };
});
