import type { Metadata } from "next";
import { NewSecretForm, SecretItem } from "@/components/secrets";
import { requireWorkspace } from "@/lib/auth";
import { listDefinitions } from "@/lib/queries";
import { listSecrets } from "@/lib/secrets";
import { usedSecrets } from "@/lib/workflow/nodes";

export const metadata: Metadata = { title: "Kredensial" };

export default async function SecretsPage() {
  const { user, workspace } = await requireWorkspace();
  const [secrets, definitions] = await Promise.all([listSecrets(user.id, workspace.id), listDefinitions(user.id, workspace.id)]);
  const usage = definitions.map((w) => ({ name: w.name, secrets: usedSecrets(w.definition) }));
  const canEdit = workspace.role === "OWNER";
  return (
    <>
      <h1 className="text-3xl font-bold">Kredensial</h1>
      <p className="mt-2 max-w-2xl text-lg text-muted">
        Simpan kunci API dan alamat rahasia sekali, lalu pakai di workflow lewat namanya, misalnya <code className="font-mono text-base text-ink">{"{{secrets.CRM_API_TOKEN}}"}</code>.
      </p>
      <div className="mt-6 grid items-start gap-5 lg:grid-cols-[1fr_22rem]">
        <section aria-label="Kredensial tersimpan" className="rounded-lg bg-paper px-5 py-1 sm:px-6">
          {secrets.length ? (
            <ul className="divide-y">
              {secrets.map(({ id, keyName, updatedAt }) => (
                <SecretItem key={id} canEdit={canEdit} isDemo={workspace.isDemo} secret={{ id, keyName, updatedAt, usedIn: usage.filter((u) => u.secrets.has(keyName)).map((u) => u.name) }} />
              ))}
            </ul>
          ) : <p className="py-8 text-muted">Belum ada kredensial. {canEdit && "Tambahkan yang pertama lewat formulir."}</p>}
        </section>
        {canEdit && (
          <section className="rounded-lg bg-paper p-5 sm:p-6">
            <h2 className="mb-4 text-xl font-semibold">Tambah kredensial</h2>
            <NewSecretForm isDemo={workspace.isDemo} />
          </section>
        )}
      </div>
    </>
  );
}
