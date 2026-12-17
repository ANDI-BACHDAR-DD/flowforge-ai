"use client";

import { Check, Copy } from "lucide-react";
import { useActionState, useState, useTransition } from "react";
import { createSecretAction, deleteSecretAction, replaceSecretAction } from "@/app/(app)/actions";
import type { FormState } from "@/app/auth/actions";
import { formatDate } from "@/lib/utils";
import { Button } from "./ui/button";
import { Confirm } from "./ui/confirm";
import { Field, FormMessage, Input } from "./ui/field";
import { SubmitButton } from "./ui/submit-button";

const DEMO_HINT = "Ruang demo dipakai bersama, jadi server mengisi nilai contoh secara otomatis.";

const ValueField = ({ id, error }: { id: string; error: string | undefined }) => (
  <Field id={id} label="Nilai" hint="Dienkripsi sebelum disimpan. Setelah itu nilainya tidak bisa ditampilkan lagi." error={error}>
    {(p) => <Input type="password" autoComplete="off" required {...p} name="value" />}
  </Field>
);

export function NewSecretForm({ isDemo }: { isDemo: boolean }) {
  // Controlled, because React clears a form after its action and a rejected name should stay visible to correct.
  const [name, setName] = useState("");
  const [state, action] = useActionState<FormState, FormData>(async (previous, form) => {
    const result = await createSecretAction(previous, form);
    if (result.success) setName("");
    return result;
  }, {});
  return (
    <form action={action} className="space-y-4" noValidate>
      <Field id="keyName" label="Nama" hint={isDemo ? DEMO_HINT : "Contoh: DISCORD_WEBHOOK_URL"} error={state.fields?.keyName}>
        {(p) => <Input value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={64} required className="font-mono uppercase placeholder:normal-case" {...p} />}
      </Field>
      {!isDemo && <ValueField id="value" error={state.fields?.value} />}
      <FormMessage>{state.error}</FormMessage>
      <FormMessage tone="success">{state.success}</FormMessage>
      <SubmitButton pendingText="Menyimpan">Simpan kredensial</SubmitButton>
    </form>
  );
}

function CopyName({ name }: { name: string }) {
  const [copied, setCopied] = useState(false);
  const template = `{{secrets.${name}}}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(template);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard access was refused. The name is still on screen to select by hand.
    }
  };
  return (
    <button type="button" onClick={copy} className="inline-flex max-w-full items-center gap-2 rounded-md text-left font-mono font-semibold break-all hover:underline" aria-label={`Salin ${template}`}>
      {name}{copied ? <Check className="size-4 shrink-0 text-pass" aria-hidden /> : <Copy className="size-4 shrink-0 text-muted" aria-hidden />}
      <span role="status" className="sr-only">{copied ? "Tersalin" : ""}</span>
    </button>
  );
}

export type SecretRow = { id: string; keyName: string; updatedAt: Date; usedIn: string[] };

export function SecretItem({ secret, canEdit, isDemo }: { secret: SecretRow; canEdit: boolean; isDemo: boolean }) {
  const { id, keyName, updatedAt, usedIn } = secret;
  const [editing, setEditing] = useState(false);
  const [state, action] = useActionState<FormState, FormData>(replaceSecretAction.bind(null, id), {});
  const [removing, startRemoving] = useTransition();
  const [removeError, setRemoveError] = useState<string>();

  return (
    <li className="py-4">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div className="min-w-0 flex-1 basis-60">
          <CopyName name={keyName} />
          <p className="mt-0.5 text-sm text-muted">
            {usedIn.length ? `Dipakai di ${usedIn.join(", ")}` : "Belum dipakai di workflow mana pun"}. Diperbarui {formatDate(updatedAt)}.
          </p>
        </div>
        {canEdit && (
          <div className="flex gap-2">
            <Button variant="outline" size="sm" aria-expanded={editing} onClick={() => setEditing(!editing)}>{editing ? "Tutup" : "Ganti nilai"}</Button>
            <Confirm
              trigger={<Button variant="ghost" size="sm" disabled={removing}>{removing ? "Menghapus" : "Hapus"}</Button>}
              title={`Hapus ${keyName}?`} action="Hapus kredensial"
              description={usedIn.length ? `Langkah yang memakainya di ${usedIn.join(" dan ")} akan gagal sampai kredensial ini dibuat lagi.` : "Nilainya tidak bisa dikembalikan."}
              onConfirm={() => startRemoving(async () => setRemoveError((await deleteSecretAction(id)).error))}
            />
          </div>
        )}
      </div>
      <FormMessage>{removeError}</FormMessage>
      {editing && (
        <form action={action} className="mt-3 max-w-md space-y-3 rounded-md bg-mist p-4" noValidate>
          {isDemo ? <p className="text-sm text-muted">{DEMO_HINT}</p> : <ValueField id={`value-${id}`} error={state.fields?.value} />}
          <FormMessage>{state.error}</FormMessage>
          <FormMessage tone="success">{state.success}</FormMessage>
          <SubmitButton size="sm" pendingText="Mengganti">Simpan nilai baru</SubmitButton>
        </form>
      )}
    </li>
  );
}
