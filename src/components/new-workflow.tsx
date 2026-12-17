"use client";

import { useActionState } from "react";
import { createWorkflowAction } from "@/app/(app)/workflows/actions";
import type { FormState } from "@/app/auth/actions";
import { FormMessage } from "./ui/field";
import { SubmitButton } from "./ui/submit-button";

/** Starts an empty workflow, or a copy of the named example. */
export function NewWorkflow({ example, children }: { example?: string; children: string }) {
  const [state, action] = useActionState<FormState, FormData>(createWorkflowAction, {});
  return (
    <form action={action} className="space-y-2">
      {example && <input type="hidden" name="example" value={example} />}
      <SubmitButton pendingText="Membuat" {...(example && { variant: "outline", size: "sm" })}>{children}</SubmitButton>
      <FormMessage>{state.error}</FormMessage>
    </form>
  );
}
