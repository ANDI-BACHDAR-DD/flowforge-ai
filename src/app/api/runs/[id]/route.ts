import { z } from "zod";
import { requireUserId } from "@/lib/auth";
import { notFound } from "@/lib/errors";
import { route } from "@/lib/http";
import { getRun } from "@/lib/runs";

export const GET = route("run", async (_, { params }: { params: Promise<{ id: string }> }) => {
  const userId = await requireUserId();
  const id = z.uuid().safeParse((await params).id);
  const run = id.success ? await getRun(userId, id.data) : null;
  if (!run) throw notFound("Eksekusi");
  return run;
});
