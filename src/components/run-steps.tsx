import { Check, LoaderCircle, Minus, X } from "lucide-react";
import type { Json, RunStatus, StepStatus } from "@/lib/db/schema";
import type { RunStep } from "@/lib/runs";
import { cn, formatMs } from "@/lib/utils";
import { statusWords, stepWords } from "./run-words";

const marks = { SUCCESS: [Check, "bg-pass"], FAILED: [X, "bg-fail"], SKIPPED: [Minus, "bg-[#7f8ca1]"] } as const;

export function StatusMark({ status }: { status: StepStatus | RunStatus }) {
  if (status === "PENDING" || status === "RUNNING") {
    return <span className="grid size-5 shrink-0 place-items-center rounded-full bg-brand text-ink"><LoaderCircle className="size-3.5 animate-spin" strokeWidth={3} aria-hidden /><span className="sr-only">{statusWords[status]}</span></span>;
  }
  const [Icon, color] = marks[status];
  return <span className={cn("grid size-5 shrink-0 place-items-center rounded-full text-white", color)}><Icon className="size-3.5" strokeWidth={3} aria-hidden /><span className="sr-only">{stepWords[status]}</span></span>;
}

/** The steps of a run in the order they ran. Choosing one is up to the page around it. */
export function StepList({ steps, selected, onSelect, errors = true }: { steps: RunStep[]; selected?: string | undefined; onSelect: (nodeId: string) => void; errors?: boolean }) {
  return (
    <ol className="divide-y border-y">
      {steps.map((step) => (
        <li key={step.nodeId}>
          <button type="button" aria-pressed={selected === undefined ? undefined : step.nodeId === selected} onClick={() => onSelect(step.nodeId)} className={cn("flex w-full items-center gap-3 py-2.5 text-left hover:bg-mist", selected !== undefined && "px-3", step.nodeId === selected && "bg-mist shadow-[inset_4px_0_0_var(--color-ink)]")}>
            <StatusMark status={step.status} />
            <span className="min-w-0 flex-1"><span className={cn("block truncate font-medium", step.status === "SKIPPED" && "text-muted")}>{step.label}</span>{errors && step.error && <span className="block text-sm text-fail">{step.error}</span>}</span>
            {step.status !== "SKIPPED" && <span className="shrink-0 text-sm text-muted tabular-nums">{formatMs(step.durationMs)}</span>}
          </button>
        </li>
      ))}
    </ol>
  );
}

export const JsonBlock = ({ value, className }: { value: Json; className?: string }) => (
  <pre className={cn("overflow-auto rounded font-mono text-xs leading-relaxed break-words whitespace-pre-wrap", className)}>{JSON.stringify(value, null, 2)}</pre>
);
