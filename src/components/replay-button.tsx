"use client";

import { RotateCcw } from "lucide-react";
import { useActionState } from "react";
import { replayRunAction } from "@/app/(app)/runs/actions";
import { SubmitButton } from "./ui/submit-button";

/** Starts a new run with the same data and opens it. */
export function ReplayButton({ runId, small, label }: { runId: string; small?: boolean; label?: string }) {
  const [state, submit] = useActionState(replayRunAction.bind(null, runId), {});
  return (
    <form action={submit}>
      <SubmitButton pendingText="Memulai" size={small ? "sm" : "default"} variant={small ? "outline" : "default"} aria-label={label}><RotateCcw aria-hidden />Jalankan ulang</SubmitButton>
      {state.error && <p role="alert" className="mt-1.5 text-sm font-medium text-fail">{state.error}</p>}
    </form>
  );
}
