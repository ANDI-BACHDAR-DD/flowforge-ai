import type { RunStatus, RunTrigger, StepStatus } from "@/lib/db/schema";

// The same words for the same thing on every page that shows a run.
export const statusWords: Record<RunStatus, string> = { PENDING: "Menunggu", RUNNING: "Berjalan", SUCCESS: "Berhasil", FAILED: "Gagal" };
export const triggerWords: Record<RunTrigger, string> = { WEBHOOK: "Webhook", CRON: "Jadwal", REPLAY: "Ulangan", MANUAL_TEST: "Uji manual" };
export const stepWords: Record<StepStatus, string> = { SUCCESS: "Berhasil", FAILED: "Gagal", SKIPPED: "Dilewati" };
export const statusColor: Record<RunStatus, string> = { PENDING: "", RUNNING: "", SUCCESS: "text-pass", FAILED: "text-fail" };
