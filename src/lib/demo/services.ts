import type { Json } from "@/lib/db/schema";

/** Stand-ins for the outside world, so the demo workflows really run without calling or bothering anyone. */
export const DEMO_PATH = "/api/demo/";

export function demoService(name: string, method: string, body: Json): { status: number; body: Json } {
  if (name === "slack" && method === "POST") return { status: 200, body: { ok: true, channel: "#prospek" } };
  if (name === "orders" && method === "POST") {
    const id = body && typeof body === "object" && !Array.isArray(body) ? body.order_id : undefined;
    return { status: 201, body: { saved: true, order_id: id ?? null } };
  }
  if (name === "tech-news" && method === "GET") {
    return { status: 200, body: { items: ["Bahasa pemrograman buatan komunitas merilis versi 2.0", "Kampus di Bandung membuka data cuaca per jam", "Panduan mengecilkan ukuran image container"].map((title) => ({ title })) } };
  }
  return { status: 404, body: { error: "Layanan demo ini tidak ada." } };
}
