import type { Metadata } from "next";
import { NewWorkflow } from "@/components/new-workflow";
import { WorkflowRow } from "@/components/workflow-row";
import { requireWorkspace } from "@/lib/auth";
import { demoWorkflows } from "@/lib/demo/data";
import { listWorkflows } from "@/lib/queries";

export const metadata: Metadata = { title: "Workflow" };

export default async function WorkflowsPage() {
  const { user, workspace } = await requireWorkspace();
  const workflows = await listWorkflows(user.id, workspace.id);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl font-bold">Workflow</h1>
        {workflows.length > 0 && <NewWorkflow>Buat workflow</NewWorkflow>}
      </div>
      {workflows.length ? (
        <>
          {workflows.some((w) => w.runs.length) && <p className="mt-2 max-w-2xl text-lg text-muted">Bulatan di bawah tiap jalur adalah satu eksekusi, yang terbaru di kanan. Tekan salah satunya untuk melihat jalur yang dilewati.</p>}
          <div className="mt-6 space-y-5">{workflows.map((w) => <WorkflowRow key={w.id} workflow={w} />)}</div>
        </>
      ) : (
        <div className="panel-tiles mt-6 rounded-lg border px-6 py-12">
          <h2 className="text-xl font-semibold">Belum ada workflow di {workspace.name}</h2>
          <p className="mt-1 mb-5 max-w-xl text-muted">Mulai dari kanvas kosong, atau salin salah satu contoh di bawah lalu ubah sesuai kebutuhanmu.</p>
          <NewWorkflow>Mulai dari kosong</NewWorkflow>
        </div>
      )}
      {/* The demo workspace already consists of these three. */}
      {!workspace.isDemo && (
        <section className="mt-8">
          <h2 className="text-xl font-semibold">Contoh yang bisa disalin</h2>
          <ul className="mt-3 divide-y rounded-lg bg-paper px-5 sm:px-6">
            {demoWorkflows.map((w) => (
              <li key={w.name} className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3 py-4">
                <div className="max-w-2xl flex-1 basis-80"><h3 className="font-semibold">{w.name}</h3><p className="text-muted">{w.description}</p></div>
                <NewWorkflow example={w.name}>Salin contoh</NewWorkflow>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
