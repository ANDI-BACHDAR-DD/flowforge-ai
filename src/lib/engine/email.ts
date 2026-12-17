import type { Json } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { log } from "@/lib/log";
import { StepError } from "./errors";

/** Sends one plain-text email. Resend remembers the key for a day, so a repeated delivery never sends it twice. */
export async function sendEmail({ to, subject, body, idempotencyKey }: { to: string; subject: string; body: string; idempotencyKey: string }): Promise<Json> {
  const { RESEND_API_KEY, EMAIL_FROM } = env();
  if (!RESEND_API_KEY) throw new StepError("Layanan email belum dipasang. Tambahkan RESEND_API_KEY di server.");
  let response: Response;
  try {
    response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
      body: JSON.stringify({ from: EMAIL_FROM ?? "FlowForge AI <onboarding@resend.dev>", to: [to], subject, text: body }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new StepError("Layanan email tidak menjawab.", true);
  }
  const answer = (await response.json().catch(() => ({}))) as { id?: string; name?: string; message?: string };
  if (response.ok) return { accepted: [to], id: answer.id ?? null };

  log("warn", "email.rejected", { status: response.status, name: answer.name });
  if (response.status === 429 || response.status >= 500) throw new StepError(`Layanan email membalas ${response.status}.`, true);
  if (response.status === 401 || answer.name === "invalid_api_key") throw new StepError("RESEND_API_KEY ditolak oleh Resend. Periksa lagi kuncinya.");
  if (response.status === 403) throw new StepError("Resend menolak penerima ini. Selama belum ada domain terverifikasi, email hanya bisa dikirim ke alamat pemilik akun Resend.");
  throw new StepError("Layanan email menolak pesan ini. Periksa alamat dan judulnya.");
}
