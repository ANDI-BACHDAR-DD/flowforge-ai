import type { Metadata } from "next";
import { NewWorkspaceForm, RenameForm, WorkspaceSwitcher } from "@/components/workspace";
import { requireWorkspace } from "@/lib/auth";

export const metadata: Metadata = { title: "Pengaturan" };

export default async function SettingsPage() {
  const { user, workspace, workspaces } = await requireWorkspace();
  return (
    <>
      <h1 className="text-3xl font-bold">Pengaturan</h1>
      <div className="mt-6 space-y-8 rounded-lg bg-paper p-5 sm:p-6">
        <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-3">
          <div><dt className="text-muted">Ruang kerja</dt><dd className="font-medium">{workspace.name}</dd></div>
          <div><dt className="text-muted">Peranmu</dt><dd className="font-medium">{workspace.role === "OWNER" ? "Pemilik" : "Anggota"}</dd></div>
          <div><dt className="text-muted">Masuk sebagai</dt><dd className="font-medium break-all">{user.email}</dd></div>
        </dl>
        {workspace.isDemo ? (
          <p className="max-w-xl border-t pt-6 text-muted">Nama ruang demo tidak bisa diubah. Dengan akun sendiri kamu bisa mengganti nama dan membuat sampai 5 ruang kerja.</p>
        ) : (
          <>
            {workspaces.length > 1 && (
              <div className="border-t pt-6 sm:hidden"><p className="mb-2 font-medium">Pindah ruang kerja</p><WorkspaceSwitcher current={workspace.id} workspaces={workspaces} /></div>
            )}
            {workspace.role === "OWNER" && <div className="border-t pt-6"><RenameForm key={workspace.id} name={workspace.name} /></div>}
            <div className="border-t pt-6"><NewWorkspaceForm /></div>
          </>
        )}
      </div>
    </>
  );
}
