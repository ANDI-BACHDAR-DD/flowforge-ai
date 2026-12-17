"use client";

import { X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import type { RunSummary } from "@/lib/queries";
import type { WorkflowDefinition } from "@/lib/workflow/definition";
import { cn, formatDateTime, formatMs } from "@/lib/utils";
import { statusColor, statusWords, triggerWords } from "./run-words";
import { TrackDiagram } from "./track-diagram";
import { Button } from "./ui/button";

export function WorkflowRow({ workflow }: { workflow: { id: string; name: string; description: string; isActive: boolean; definition: WorkflowDefinition; runs: RunSummary[] } }) {
  const { id, name, description, isActive, definition, runs } = workflow;
  const [selected, setSelected] = useState(runs[0]?.id);
  const run = runs.find((r) => r.id === selected) ?? runs[0];

  return (
    <article className="rounded-lg bg-paper p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-3">
        <div className="max-w-2xl">
          <h2 className="text-xl font-semibold"><Link href={`/workflows/${id}/editor`} className="hover:underline hover:underline-offset-4">{name}</Link></h2>
          <p className="mt-1 text-muted">{description}</p>
        </div>
        <div className="flex items-center gap-5">
          <p className="flex items-center gap-2 font-medium">
            <span aria-hidden className={cn("size-2.5 rounded-full", isActive ? "bg-pass" : "border-2 border-[#7f8ca1]")} />
            {isActive ? "Aktif" : "Nonaktif"}
          </p>
          <Button asChild variant="outline" size="sm"><Link href={`/workflows/${id}/editor`} aria-label={`Buka editor ${name}`}>Buka editor</Link></Button>
        </div>
      </div>

      <div className="mt-5"><TrackDiagram key={run?.id} definition={run?.oldDefinition ?? definition} steps={run?.steps} /></div>

      {run ? (
        <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-3 border-t pt-4">
          <div role="group" aria-label={`Eksekusi terbaru ${name}`} className="-ml-1.5 flex flex-row-reverse">
            {runs.map((r) => (
              <button key={r.id} type="button" aria-pressed={r.id === run.id} onClick={() => setSelected(r.id)} title={`${statusWords[r.status]}, ${formatDateTime(r.at)}`} className="group grid size-8 place-items-center rounded-full">
                <span className="sr-only">{statusWords[r.status]}, {formatDateTime(r.at)}</span>
                <span aria-hidden className={cn(
                  "grid size-4.5 place-items-center rounded-full text-white ring-offset-2 group-hover:ring-2 group-hover:ring-track",
                  r.status === "SUCCESS" ? "bg-pass" : r.status === "FAILED" ? "bg-fail" : "bg-brand",
                  r.id === run.id && "ring-2 ring-ink group-hover:ring-ink",
                )}>{r.status === "FAILED" && <X className="size-3" strokeWidth={3.5} />}</span>
              </button>
            ))}
          </div>
          <p aria-live="polite" className="min-w-0 flex-1 basis-64">
            <strong className={cn("font-semibold", statusColor[run.status])}>{statusWords[run.status]}</strong>
            {run.durationMs !== null && <> dalam {formatMs(run.durationMs)}</>}
            <span className="text-muted">, {triggerWords[run.trigger]}, <time dateTime={run.at}>{formatDateTime(run.at)}</time></span>
            {run.error && <span className="block">{run.error}</span>}
            {run.oldDefinition && <span className="block text-muted">Workflow ini diedit setelah eksekusi tersebut. Yang tampil adalah jalur saat itu.</span>}
          </p>
          <p className="flex flex-wrap gap-x-5 gap-y-1 font-medium">
            <Link href={`/runs/${run.id}`} aria-label={`Lihat detail eksekusi ${formatDateTime(run.at)}`} className="underline underline-offset-4 hover:decoration-2">Lihat detail</Link>
            <Link href={`/runs?workflow=${id}`} aria-label={`Semua riwayat ${name}`} className="underline underline-offset-4 hover:decoration-2">Semua riwayat</Link>
          </p>
        </div>
      ) : <p className="mt-4 border-t pt-4 text-muted">Belum pernah dijalankan.</p>}
    </article>
  );
}
