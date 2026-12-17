import type { Metadata } from "next";
import { WorkflowRow } from "@/components/workflow-row";
import { requireWorkspace } from "@/lib/auth";
import { listWorkflows } from "@/lib/queries";

export const metadata: Metadata = { title: "Workflow" };

export default async function WorkflowsPage() {
  const { user, workspace } = await requireWorkspace();
  const workflows = await listWorkflows(user.id, workspace.id);
  return (
    <>
      <h1 className="text-3xl font-bold">Workflow</h1>
      {workflows.length ? (
        <>
          <p className="mt-2 max-w-2xl text-lg text-muted">Bulatan di bawah tiap jalur adalah satu eksekusi, yang terbaru di kanan. Tekan salah satunya untuk melihat jalur yang dilewati.</p>
          <div className="mt-6 space-y-5">{workflows.map((w) => <WorkflowRow key={w.id} workflow={w} />)}</div>
        </>
      ) : (
        <div className="panel-tiles mt-6 rounded-lg border px-6 py-14">
          <h2 className="text-xl font-semibold">Belum ada workflow di {workspace.name}</h2>
          <p className="mt-1 max-w-xl text-muted">Editor visual untuk membuatnya masih dikerjakan. Sementara itu, kamu bisa menyiapkan kredensial yang nanti dipakai, atau keluar dan membuka demo untuk melihat contoh yang sudah jadi.</p>
        </div>
      )}
    </>
  );
}
