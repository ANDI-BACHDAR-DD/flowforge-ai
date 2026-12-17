"use client";

import { Check, LoaderCircle, Minus, Play, Radio, X } from "lucide-react";
import { useState } from "react";
import type { Json, StepStatus } from "@/lib/db/schema";
import { cn, formatMs } from "@/lib/utils";
import { Button } from "../ui/button";
import { controlStyles } from "../ui/field";
import { useInfo } from "./info";
import { useEditor } from "./store";
import type { useTestRun } from "./use-test-run";

const marks = { SUCCESS: [Check, "bg-pass"], FAILED: [X, "bg-fail"], SKIPPED: [Minus, "bg-[#7f8ca1]"] } as const;
export const statusWords: Record<StepStatus, string> = { SUCCESS: "Berhasil", FAILED: "Gagal", SKIPPED: "Dilewati" };

export function StatusMark({ status }: { status: StepStatus }) {
  const [Icon, color] = marks[status];
  return <span className={cn("grid size-5 shrink-0 place-items-center rounded-full text-white", color)}><Icon className="size-3.5" strokeWidth={3} aria-hidden /><span className="sr-only">{statusWords[status]}</span></span>;
}

const example = { nama: "Ani Lestari", email: "ani@example.com", pesan: "Halo, saya tertarik dengan produknya." };

type Props = {
  test: ReturnType<typeof useTestRun>;
  busy: boolean;
  onRun: (sample: string) => void;
  onListen: () => void;
  onClose: () => void;
};

/** Try the workflow with sample data, or with one real request, and watch it run on the canvas. */
export function TestPanel({ test: { run, phase, error }, busy, onRun, onListen, onClose }: Props) {
  const { definition, samples, webhookUrl, isDemo } = useInfo();
  const select = useEditor((s) => s.select);
  const trigger = definition.nodes.find((n) => n.type === "WEBHOOK_TRIGGER" || n.type === "CRON_TRIGGER");
  const isWebhook = trigger?.type === "WEBHOOK_TRIGGER";
  const [sample, setSample] = useState(() => {
    const last = trigger && samples[trigger.id];
    const body: Json | undefined = last && typeof last === "object" && !Array.isArray(last) ? last.body : undefined;
    return JSON.stringify(body && Object.keys(body).length ? body : example, null, 2);
  });
  const working = busy || phase === "running";

  return (
    <div className="space-y-5">
      <header className="flex items-start justify-between gap-3">
        <h2 className="text-lg font-semibold">Uji workflow</h2>
        <Button variant="ghost" size="sm" className="-mt-1 -mr-3" onClick={onClose}>Tutup</Button>
      </header>
      <p className="text-sm text-muted">{isDemo ? "Workflow dijalankan sungguhan satu kali. Di ruang demo, email hanya disimulasikan." : "Workflow dijalankan sungguhan satu kali, termasuk mengirim email dan memanggil layanan lain."} Perubahan yang belum disimpan akan disimpan dulu.</p>

      {isWebhook && (
        <div className="space-y-1.5">
          <label htmlFor="test-sample" className="font-medium">Data contoh (JSON)</label>
          <textarea id="test-sample" rows={8} spellCheck={false} value={sample} onChange={(e) => setSample(e.target.value)} className={cn(controlStyles, "block resize-y py-2 font-mono text-sm leading-relaxed")} />
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={working || phase === "waiting"} onClick={() => onRun(sample)}>{working ? <LoaderCircle className="animate-spin" aria-hidden /> : <Play aria-hidden />}Jalankan uji</Button>
        {isWebhook && <Button size="sm" variant="outline" disabled={working || phase === "waiting"} onClick={onListen}><Radio aria-hidden />Tunggu kiriman asli</Button>}
      </div>

      <div aria-live="polite" className="space-y-3">
        {phase === "waiting" && (
          <div className="space-y-2 rounded-md bg-mist p-4 text-sm">
            <p className="flex items-center gap-2 font-medium"><LoaderCircle className="size-4 animate-spin" aria-hidden />Menunggu satu kiriman, paling lama 5 menit</p>
            <p>Kirim formulirmu sekarang, atau jalankan perintah ini di terminal:</p>
            <code className="block font-mono text-xs break-all select-all">{`curl -X POST ${webhookUrl} -H "Content-Type: application/json" -d '{"nama":"Ani"}'`}</code>
          </div>
        )}
        {phase === "expired" && <p className="rounded-md bg-mist p-4 text-sm">Tidak ada kiriman dalam 5 menit. Tekan Tunggu kiriman asli untuk mencoba lagi.</p>}
        {error && <p className="text-sm font-medium text-fail">{error}</p>}
        {phase === "running" && !run?.steps.length && <p className="flex items-center gap-2 text-sm text-muted"><LoaderCircle className="size-4 animate-spin" aria-hidden />Menunggu giliran di antrean</p>}
        {run && run.steps.length > 0 && (
          <>
            <h3 className={cn("font-semibold", run.status === "SUCCESS" && "text-pass", run.status === "FAILED" && "text-fail")}>{run.status === "SUCCESS" ? "Selesai tanpa kesalahan" : run.status === "FAILED" ? "Berhenti karena gagal" : "Sedang berjalan"}</h3>
            <ol className="divide-y border-y">
              {run.steps.map((step) => (
                <li key={step.nodeId}>
                  <button type="button" onClick={() => select(step.nodeId)} className="flex w-full items-center gap-3 py-2.5 text-left hover:bg-mist">
                    <StatusMark status={step.status} />
                    <span className="min-w-0 flex-1"><span className={cn("block truncate font-medium", step.status === "SKIPPED" && "text-muted")}>{step.label}</span>{step.error && <span className="block text-sm text-fail">{step.error}</span>}</span>
                    {step.status !== "SKIPPED" && <span className="shrink-0 text-sm text-muted tabular-nums">{formatMs(step.durationMs)}</span>}
                  </button>
                </li>
              ))}
            </ol>
            <p className="text-sm text-muted">Tekan satu langkah untuk melihat data masuk dan keluarnya.</p>
          </>
        )}
      </div>
    </div>
  );
}

const Data = ({ title, value, open }: { title: string; value: Json; open?: boolean }) => (
  <details open={open} className="border-t py-2">
    <summary className="font-medium">{title}</summary>
    <pre className="mt-1.5 max-h-72 overflow-auto rounded bg-paper p-2.5 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap">{JSON.stringify(value, null, 2)}</pre>
  </details>
);

/** What the last test did at one step, shown above its settings. */
export function StepResult({ nodeId }: { nodeId: string }) {
  const step = useInfo().run?.steps.find((s) => s.nodeId === nodeId);
  if (!step) return null;
  return (
    <section aria-label="Hasil uji terakhir" className="rounded-md bg-mist px-3.5 pt-3 pb-1 text-sm">
      <p className="flex items-center gap-2 pb-2.5 font-medium"><StatusMark status={step.status} />{statusWords[step.status]}{step.status !== "SKIPPED" && ` dalam ${formatMs(step.durationMs)}`}</p>
      {step.error && <p className="pb-2.5 font-medium text-fail">{step.error}</p>}
      {step.output !== null && <Data title="Data keluar" value={step.output} open />}
      {step.input !== null && <Data title="Data masuk" value={step.input} open={step.status === "FAILED"} />}
    </section>
  );
}
