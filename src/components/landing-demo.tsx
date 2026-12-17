"use client";

import { useState } from "react";
import type { StepStatus } from "@/lib/db/schema";
import { cn } from "@/lib/utils";
import type { WorkflowDefinition } from "@/lib/workflow/definition";
import { TrackDiagram } from "./track-diagram";

type Choice = { name: string; message: string; steps: { nodeId: string; status: StepStatus; branch: boolean | null }[] };

/** Two recorded runs from the demo data. Choosing a message shows the route it took. */
export function LandingDemo({ definition, choices }: { definition: WorkflowDefinition; choices: Choice[] }) {
  const [selected, setSelected] = useState(0);
  const choice = choices[selected]!;
  return (
    <div className="rounded-lg border bg-paper p-5 sm:p-8">
      <fieldset>
        <legend className="font-semibold">Pilih pesan yang masuk</legend>
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          {choices.map((c, i) => (
            <label key={c.name} className={cn("flex cursor-pointer gap-3 rounded-md border-2 p-4 has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-ink", i === selected ? "border-ink" : "hover:border-track")}>
              <input type="radio" name="message" checked={i === selected} onChange={() => setSelected(i)} className="mt-1 size-4 shrink-0 accent-ink outline-none" />
              <span><span className="font-semibold">{c.name}</span><span className="mt-0.5 block text-muted">{c.message}</span></span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="mt-8"><TrackDiagram key={selected} definition={definition} steps={choice.steps} /></div>
    </div>
  );
}
