"use client";

import { useActionState, useState, useTransition } from "react";
import { createWorkspace, renameWorkspace, resetDemoWorkspace, switchWorkspace } from "@/app/(app)/actions";
import type { FormState } from "@/app/auth/actions";
import { Button } from "./ui/button";
import { Confirm } from "./ui/confirm";
import { Field, FormMessage, Input } from "./ui/field";
import { SubmitButton } from "./ui/submit-button";

export function WorkspaceSwitcher({ current, workspaces }: { current: string; workspaces: { id: string; name: string }[] }) {
  if (workspaces.length < 2) return <span className="text-[#c3cfe0]">{workspaces[0]?.name}</span>;
  return (
    <form action={switchWorkspace}>
      <label className="sr-only" htmlFor="workspace">Ruang kerja</label>
      <select id="workspace" name="workspace" key={current} defaultValue={current} onChange={(e) => e.currentTarget.form?.requestSubmit()} className="h-9 max-w-56 rounded-md border border-[#5c7094] bg-ink px-2 font-medium text-white">
        {workspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
      </select>
    </form>
  );
}

export function ResetDemo() {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  return (
    <span className="flex items-center gap-3">
      {error && <span role="alert" className="text-fail">{error}</span>}
      <Confirm
        trigger={<Button variant="link" size="inline" className="text-sm" disabled={pending}>{pending ? "Mengembalikan data" : "Kembalikan data demo"}</Button>}
        title="Kembalikan data demo?" description="Semua perubahan di ruang kerja demo dihapus, termasuk kredensial yang ditambahkan pengunjung lain." action="Kembalikan"
        onConfirm={() => start(async () => setError((await resetDemoWorkspace()).error))}
      />
    </span>
  );
}

function NameForm({ id, action, label, hint, value, button, pendingText }: { id: string; action: (s: FormState, f: FormData) => Promise<FormState>; label: string; hint?: string; value?: string; button: string; pendingText: string }) {
  const [state, submit] = useActionState(action, {} as FormState);
  return (
    <form action={submit} className="max-w-md space-y-3" noValidate>
      <Field id={id} label={label} error={state.fields?.name} {...(hint && { hint })}>{(p) => <Input defaultValue={value} required maxLength={80} {...p} name="name" />}</Field>
      <FormMessage>{state.error}</FormMessage>
      <FormMessage tone="success">{state.success}</FormMessage>
      <SubmitButton variant="outline" pendingText={pendingText}>{button}</SubmitButton>
    </form>
  );
}
export const RenameForm = ({ name }: { name: string }) => <NameForm id="rename" action={renameWorkspace} label="Nama ruang kerja" value={name} button="Simpan nama" pendingText="Menyimpan" />;
export const NewWorkspaceForm = () => <NameForm id="new-workspace" action={createWorkspace} label="Nama ruang kerja baru" hint="Workflow, kredensial, dan riwayat tiap ruang kerja terpisah sepenuhnya." button="Buat ruang kerja" pendingText="Membuat" />;
