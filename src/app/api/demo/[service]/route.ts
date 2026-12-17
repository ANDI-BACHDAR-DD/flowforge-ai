import { z } from "zod";
import { demoService } from "@/lib/demo/services";
import { readJson } from "@/lib/http";

type Props = { params: Promise<{ service: string }> };

async function handle(request: Request, { params }: Props) {
  const payload = request.method === "POST" ? await readJson(request, z.json()).catch(() => null) : null;
  const { status, body } = demoService((await params).service, request.method, payload);
  return Response.json(body, { status });
}
export { handle as GET, handle as POST };
