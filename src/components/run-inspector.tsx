"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import type { Json } from "@/lib/db/schema";
import type { RunContext, RunDetail, RunStep } from "@/lib/runs";
import { cn, formatDateTime, formatMs } from "@/lib/utils";
import { branchOf } from "@/lib/workflow/trace";
import { ReplayButton } from "./replay-button";
import { JsonBlock, StatusMark, StepList } from "./run-steps";
import { statusColor, statusWords, stepWords, triggerWords } from "./run-words";
import { TrackDiagram } from "./track-diagram";
import { Button } from "./ui/button";
import { useRun } from "./use-run";

type Props = { initial: RunDetail; context: RunContext };

export function RunInspector(props: Props) {
  const [client] = useState(() => new QueryClient());
  return <QueryClientProvider client={client}><Inspector {...props} /></QueryClientProvider>;
}

/** The interesting step: the one that failed, otherwise the last one that did something. */
const focusOf = (steps: RunStep[]) => steps.find((s) => s.status === "FAILED") ?? steps.findLast((s) => s.status === "SUCCESS");

function Inspector({ initial, context }: Props) {
  const { workflowName, definition, edited, original, replays } = context;
  const { data: run = initial, error } = useRun(initial.id, initial);
  const [chosen, setChosen] = useState<string>();
  const step = run.steps.find((s) => s.nodeId === chosen) ?? focusOf(run.steps);
  const over = run.status === "SUCCESS" || run.status === "FAILED";
  const duration = run.startedAt && run.completedAt ? new Date(run.completedAt).getTime() - new Date(run.startedAt).getTime() : null;

  return (
    <>
      <Button asChild variant="ghost" size="sm" className="-mt-2 -ml-3.5"><Link href="/runs"><ArrowLeft aria-hidden />Riwayat</Link></Button>
      <div className="mt-2 flex flex-wrap items-start justify-between gap-x-8 gap-y-4">
        <div className="max-w-2xl min-w-0">
          <h1 className="text-3xl font-bold">{workflowName}</h1>
          <p role="status" className="mt-2 text-lg">
            <strong className={cn("font-semibold", statusColor[run.status])}>{statusWords[run.status]}</strong>
            {duration !== null && <> dalam {formatMs(duration)}</>}
            <span className="text-muted">, {triggerWords[run.trigger]}, <time dateTime={new Date(run.createdAt).toISOString()}>{formatDateTime(run.createdAt)}</time></span>
          </p>
          {run.error && <p className="mt-1 text-lg">{run.error}</p>}
          {error && <p role="alert" className="mt-1 font-medium text-fail">{error.message}</p>}
          <Related original={original} replays={replays} />
        </div>
        <div className="max-w-xs space-y-2">
          <div className="flex flex-wrap gap-3">
            {over && <ReplayButton runId={run.id} />}
            <Button asChild variant="outline"><Link href={`/workflows/${run.workflowId}/editor`}>Buka editor</Link></Button>
          </div>
          {over && <p className="text-sm text-muted">Memakai data masuk yang sama{edited ? " dan isi workflow terbaru, yang sudah berubah sejak eksekusi ini" : ""}.</p>}
        </div>
      </div>

      <section aria-label="Jalur" className="mt-6 rounded-lg bg-paper p-5 sm:p-6">
        <TrackDiagram definition={definition} steps={run.steps.map((s) => ({ nodeId: s.nodeId, status: s.status, branch: branchOf(s.output) }))} selected={step?.nodeId} onSelect={setChosen} />
      </section>

      {step ? (
        <div className="mt-5 grid items-start gap-5 lg:grid-cols-[20rem_1fr]">
          <section aria-label="Langkah" className="rounded-lg bg-paper p-5"><h2 className="mb-3 text-lg font-semibold">Langkah</h2><StepList steps={run.steps} selected={step.nodeId} onSelect={setChosen} errors={false} /></section>
          <StepDetail step={step} />
        </div>
      ) : <p className="mt-5 rounded-lg bg-paper p-5 text-muted">{over ? "Tidak ada langkah yang tercatat." : "Menunggu giliran di antrean. Halaman ini memperbarui diri sendiri."}</p>}
    </>
  );
}

function Related({ original, replays }: Pick<RunContext, "original" | "replays">) {
  if (!original && !replays.length) return null;
  const link = (run: NonNullable<RunContext["original"]>) => <Link key={run.id} href={`/runs/${run.id}`} className="text-ink underline underline-offset-4 hover:decoration-2">{formatDateTime(run.at)} ({statusWords[run.status].toLowerCase()})</Link>;
  return (
    <div className="mt-2 space-y-1 text-muted">
      {original && <p>Ulangan dari {link(original)}</p>}
      {replays.length > 0 && <p className="flex flex-wrap gap-x-3">Sudah diulang: {replays.map(link)}</p>}
    </div>
  );
}

function StepDetail({ step }: { step: RunStep }) {
  return (
    <section aria-label={`Detail ${step.label}`} className="min-w-0 rounded-lg bg-paper p-5">
      <h2 className="text-lg font-semibold break-words">{step.label}</h2>
      <p className="mt-1 flex items-center gap-2 font-medium"><StatusMark status={step.status} />{stepWords[step.status]}{step.status !== "SKIPPED" && ` dalam ${formatMs(step.durationMs)}`}</p>
      {step.status === "SKIPPED" && <p className="mt-2 text-muted">Jalur eksekusi ini tidak melewati langkah ini.</p>}
      {step.error && <p className="mt-3 rounded-md bg-fail-soft px-3.5 py-2.5 text-fail">{step.error}</p>}
      {step.status !== "SKIPPED" && (
        <div className="mt-4 grid gap-4 xl:grid-cols-2">
          <Data title="Data masuk" value={step.input} />
          <Data title="Data keluar" value={step.output} />
        </div>
      )}
    </section>
  );
}

const Data = ({ title, value }: { title: string; value: Json }) => (
  <div className="min-w-0">
    <h3 className="mb-1.5 font-medium">{title}</h3>
    {value === null ? <p className="text-sm text-muted">Tidak ada.</p> : <JsonBlock value={value} className="max-h-96 bg-mist p-3.5" />}
  </div>
);
