"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import type { HistoryFilters } from "@/lib/runs";
import { cn } from "@/lib/utils";
import { statusWords, triggerWords } from "./run-words";
import { Select } from "./ui/field";

/** The filters live in the address, so a filtered page can be shared and the back button works. */
export function HistoryFilterForm({ workflows, filters }: { workflows: { id: string; name: string }[]; filters: Omit<HistoryFilters, "before"> }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const apply = (form: HTMLFormElement) => {
    const chosen = [...new FormData(form)].filter(([, value]) => value) as [string, string][];
    start(() => router.push(`/runs?${new URLSearchParams(chosen)}`));
  };
  const choice = (name: "workflow" | "status" | "trigger", label: string, all: string, options: [string, string][], className?: string) => (
    <label className={cn("block text-sm font-medium", className)}>
      {label}
      <Select name={name} defaultValue={filters[name] ?? ""} className="mt-1 h-10 text-base font-normal" onChange={(e) => apply(e.currentTarget.form!)}>
        <option value="">{all}</option>
        {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      </Select>
    </label>
  );
  return (
    <form action="/runs" aria-busy={pending} className={cn("mt-5 grid grid-cols-2 gap-3 sm:flex sm:flex-wrap", pending && "opacity-60")}>
      {choice("workflow", "Workflow", "Semua workflow", workflows.map((w) => [w.id, w.name]), "col-span-2 sm:w-80")}
      {choice("status", "Hasil", "Semua hasil", Object.entries(statusWords), "sm:w-44")}
      {choice("trigger", "Pemicu", "Semua pemicu", Object.entries(triggerWords), "sm:w-44")}
    </form>
  );
}
