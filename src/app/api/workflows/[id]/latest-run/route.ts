import { z } from "zod";
import { requireUserId } from "@/lib/auth";
import { route } from "@/lib/http";
import { latestTestRun } from "@/lib/runs";

const query = z.object({ id: z.uuid(), after: z.coerce.date() });

export const GET = route("latest-run", async (request, { params }: { params: Promise<{ id: string }> }) => {
  const userId = await requireUserId();
  const { id, after } = query.parse({ id: (await params).id, after: new URL(request.url).searchParams.get("after") });
  return { runId: await latestTestRun(userId, id, after) };
});
