"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ReactFlowProvider, useReactFlow } from "@xyflow/react";
import { ArrowLeft, LayoutGrid, LoaderCircle, Play, Redo2, Trash2, Undo2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useEffectEvent, useMemo, useState, useTransition } from "react";
import { deleteWorkflowAction, listenAction, saveWorkflowAction, testWorkflowAction } from "@/app/(app)/workflows/actions";
import type { Json } from "@/lib/db/schema";
import { cn } from "@/lib/utils";
import type { NodeType, WorkflowDefinition } from "@/lib/workflow/definition";
import { nodeNames } from "@/lib/workflow/nodes";
import { setupProblems, structureProblems, type Problem } from "@/lib/workflow/validate";
import { NodeIcon } from "../node-plate";
import { Button } from "../ui/button";
import { Confirm } from "../ui/confirm";
import { Field, Input, Textarea } from "../ui/field";
import { Canvas, DRAG_TYPE, fitViewOptions } from "./canvas";
import { InfoContext, useInfo, type EditorInfo } from "./info";
import { NodePanel } from "./node-panel";
import { createEditorStore, EditorContext, toDefinition, useEditor, useEditorStore } from "./store";
import { TestPanel } from "./test-panel";
import { useTestRun, type Test } from "../use-run";

export type EditorWorkflow = {
  id: string; name: string; description: string; isActive: boolean; definition: WorkflowDefinition; version: string;
  samples: Record<string, Json>; secretNames: string[]; webhookUrl: string; isDemo: boolean;
};

export function WorkflowEditor({ workflow }: { workflow: EditorWorkflow }) {
  const [store] = useState(() => createEditorStore(workflow));
  const [client] = useState(() => new QueryClient());
  return (
    <EditorContext value={store}>
      <QueryClientProvider client={client}><ReactFlowProvider><Workspace workflow={workflow} /></ReactFlowProvider></QueryClientProvider>
    </EditorContext>
  );
}

const steps: [NodeType, string][] = [
  ["AI_TRANSFORM", "Ringkas, nilai, atau ambil data dari teks"],
  ["IF_ELSE", "Pilih jalur berdasarkan kondisi"],
  ["HTTP_REQUEST", "Panggil API, Slack, atau Discord"],
  ["SEND_EMAIL", "Kirim email dengan isi dari workflow"],
];

type Notice = { tone: "info" | "error"; text: string; reload?: boolean };

function Workspace({ workflow }: { workflow: EditorWorkflow }) {
  const store = useEditorStore();
  const name = useEditor((s) => s.name);
  const description = useEditor((s) => s.description);
  const nodes = useEditor((s) => s.nodes);
  const edges = useEditor((s) => s.edges);
  const { secretNames, webhookUrl, isDemo } = workflow;

  const definition = useMemo(() => toDefinition({ nodes, edges }), [nodes, edges]);
  const problems = useMemo(() => [...structureProblems(definition), ...setupProblems(definition, secretNames)], [definition, secretNames]);
  const content = useMemo(() => JSON.stringify({ name, description, definition }), [name, description, definition]);

  const [savedContent, setSavedContent] = useState(content);
  const [version, setVersion] = useState(workflow.version);
  const [isActive, setIsActive] = useState(workflow.isActive);
  const [showEmpty, setShowEmpty] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [saving, startSaving] = useTransition();
  const dirty = content !== savedContent;

  /** Returns whether everything on screen is now stored. */
  const persist = async (active: boolean): Promise<boolean> => {
    const result = await saveWorkflowAction(workflow.id, { name, description, definition, isActive: active, version });
    if (!result.ok) {
      setNotice({ tone: "error", text: Object.values(result.fields ?? {})[0] ?? result.message, reload: result.code === "CONFLICT" });
      if (result.code === "INCOMPLETE") showProblems();
      return false;
    }
    const { version: newVersion, isActive: nowActive, problem } = result.data;
    setVersion(newVersion);
    setSavedContent(content);
    setNotice(problem ? { tone: "error", text: problem } : nowActive === isActive ? null : { tone: "info", text: nowActive ? "Workflow aktif." : "Workflow dinonaktifkan." });
    setIsActive(nowActive);
    return true;
  };
  const save = (active: boolean) => {
    if (!saving) startSaving(async () => void (await persist(active)));
  };

  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState<Test>(null);
  const watched = useTestRun(workflow.id, test);
  const [starting, startTest] = useTransition();
  const begin = (start: () => Promise<{ ok: true; data: Test } | { ok: false; message: string }>) =>
    startTest(async () => {
      if (!dirty) setNotice(null);
      else if (!(await persist(isActive))) return;
      const result = await start();
      if (result.ok) setTest(result.data);
      else setNotice({ tone: "error", text: result.message });
    });
  const runTest = (sample: string) => begin(async () => {
    const result = await testWorkflowAction(workflow.id, sample);
    return result.ok ? { ok: true, data: { runId: result.data } } : result;
  });
  const listen = () => begin(async () => {
    const result = await listenAction(workflow.id);
    return result.ok ? { ok: true, data: { since: result.data, until: Date.now() + 5 * 60_000 } } : result;
  });
  // Real output of the test replaces the older samples, so the suggestions show the newest data.
  const samples = useMemo(() => ({ ...workflow.samples, ...Object.fromEntries((watched.run?.steps ?? []).filter((s) => s.status === "SUCCESS" && s.output !== null).map((s) => [s.nodeId, s.output])) }), [workflow.samples, watched.run]);

  const showProblems = () => {
    setTesting(false);
    setShowEmpty(true);
    store.getState().select(null);
  };
  const toggle = () => {
    if (isActive || !problems.length) return save(!isActive);
    showProblems();
    setNotice({ tone: "error", text: `Masih ada ${problems.length} hal yang perlu dilengkapi sebelum diaktifkan.` });
  };

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (!(event.ctrlKey || event.metaKey)) return;
    const key = event.key.toLowerCase();
    const typing = event.target instanceof HTMLElement && event.target.closest("input, textarea, select");
    if (key === "s") {
      event.preventDefault();
      if (dirty) save(isActive);
    } else if (!typing && (key === "z" || key === "y")) {
      event.preventDefault();
      if (key === "y" || event.shiftKey) store.getState().redo();
      else store.getState().undo();
    }
  });
  // Next.js has no "leave page?" hook, so links are stopped here while there are unsaved changes.
  const onLinkClick = useEffectEvent((event: MouseEvent) => {
    const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
    if (dirty && link && !window.confirm("Perubahan belum disimpan. Tetap keluar dari editor?")) {
      event.preventDefault();
      event.stopPropagation();
    }
  });
  const onLeave = useEffectEvent((event: BeforeUnloadEvent) => { if (dirty) event.preventDefault(); });
  useEffect(() => {
    const [key, click, leave] = [(e: KeyboardEvent) => onKeyDown(e), (e: MouseEvent) => onLinkClick(e), (e: BeforeUnloadEvent) => onLeave(e)];
    window.addEventListener("keydown", key);
    document.addEventListener("click", click, true);
    window.addEventListener("beforeunload", leave);
    return () => {
      window.removeEventListener("keydown", key);
      document.removeEventListener("click", click, true);
      window.removeEventListener("beforeunload", leave);
    };
  }, []);

  const info: EditorInfo = { definition, problems, showEmpty, run: watched.run, samples, secretNames, webhookUrl, isDemo, notify: (text) => setNotice(text ? { tone: "error", text } : null) };
  const selected = definition.nodes.find((n) => nodes.some((f) => f.id === n.id && f.selected));

  return (
    <InfoContext value={info}>
      <main className="relative flex-1 lg:min-h-[36rem]">
        <div className="flex flex-col lg:absolute lg:inset-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-2 border-b bg-paper px-4 py-2 sm:px-6">
            <Button asChild variant="ghost" size="sm" className="-ml-3"><Link href="/workflows" aria-label="Kembali ke daftar workflow"><ArrowLeft aria-hidden /></Link></Button>
            <h1 className="mr-2 max-w-full min-w-0 truncate text-lg font-semibold">{name || "Tanpa nama"}</h1>
            <p role="status" className="text-sm text-muted">{saving ? "Menyimpan" : dirty ? "Belum disimpan" : "Tersimpan"}</p>
            <div className="ml-auto flex items-center gap-1 sm:gap-2">
              <History />
              <Button variant="outline" size="sm" aria-pressed={testing} className="max-sm:px-2.5" onClick={() => { store.getState().select(null); setTesting(true); }}><Play aria-hidden />Uji</Button>
              <Button size="sm" disabled={!dirty || saving} onClick={() => save(isActive)}>{saving && <LoaderCircle className="animate-spin" aria-hidden />}Simpan</Button>
              <button type="button" role="switch" aria-checked={isActive} disabled={saving} onClick={toggle} className="ml-1 flex h-9 items-center gap-2 rounded-md px-1 text-sm font-semibold disabled:opacity-55">
                <span aria-hidden className={cn("flex h-6 w-10 items-center rounded-full p-0.5 transition-colors", isActive ? "bg-pass" : "bg-[#7f8ca1]")}><span className={cn("size-5 rounded-full bg-white transition-transform", isActive && "translate-x-4")} /></span>
                Aktif
              </button>
            </div>
          </div>

          <div className="flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[14rem_1fr_23rem]">
            <Palette />
            <div className="relative h-[60dvh] min-h-80 bg-mist lg:h-auto">
              <Canvas />
              {notice && (
                <div role={notice.tone === "error" ? "alert" : "status"} className={cn("absolute inset-x-3 top-3 z-10 mx-auto flex w-fit max-w-xl items-center gap-3 rounded-md border bg-paper py-1.5 pr-1.5 pl-4 text-sm font-medium shadow-lg", notice.tone === "error" ? "border-fail text-fail" : "border-pass text-pass")}>
                  <p>{notice.text}</p>
                  {notice.reload && <Button variant="outline" size="sm" className="text-ink" onClick={() => { setSavedContent(content); setTimeout(() => window.location.reload()); }}>Muat versi terbaru</Button>}
                  <Button variant="ghost" size="sm" className="text-ink" onClick={() => setNotice(null)}>Tutup</Button>
                </div>
              )}
            </div>
            <aside aria-label="Pengaturan" className="border-t bg-paper p-5 lg:overflow-y-auto lg:border-t-0 lg:border-l">
              {selected ? (
                <>
                  {testing && <Button variant="ghost" size="sm" className="-mt-2 mb-2 -ml-3" onClick={() => store.getState().select(null)}><ArrowLeft aria-hidden />Hasil uji</Button>}
                  <NodePanel key={selected.id} node={selected} />
                </>
              ) : testing ? <TestPanel test={watched} busy={starting} onRun={runTest} onListen={listen} onClose={() => { setTesting(false); setTest(null); }} /> : <WorkflowPanel workflowId={workflow.id} onDelete={() => setSavedContent(content)} />}
            </aside>
          </div>
        </div>
      </main>
    </InfoContext>
  );
}

function History() {
  const store = useEditorStore();
  const canUndo = useEditor((s) => s.past.length > 0);
  const canRedo = useEditor((s) => s.future.length > 0);
  const { fitView } = useReactFlow();
  const { undo, redo, tidy } = store.getState();
  return (
    <>
      <Button variant="ghost" size="sm" className="max-sm:px-2" disabled={!canUndo} onClick={undo} aria-label="Urungkan" title="Urungkan (Ctrl+Z)"><Undo2 aria-hidden /></Button>
      <Button variant="ghost" size="sm" className="max-sm:px-2" disabled={!canRedo} onClick={redo} aria-label="Ulangi" title="Ulangi (Ctrl+Shift+Z)"><Redo2 aria-hidden /></Button>
      <Button variant="outline" size="sm" className="max-sm:px-2.5" onClick={() => { tidy(); requestAnimationFrame(() => void fitView({ duration: 250, ...fitViewOptions })); }}><LayoutGrid aria-hidden /><span className="max-sm:sr-only">Rapikan</span></Button>
    </>
  );
}

function Palette() {
  const store = useEditorStore();
  const { fitView } = useReactFlow();
  const selected = useEditor((s) => s.nodes.find((n) => n.selected)?.data.label);
  const add = (type: NodeType) => {
    store.getState().add(type);
    requestAnimationFrame(() => void fitView({ duration: 250, ...fitViewOptions }));
  };
  return (
    <section aria-label="Tambah langkah" className="border-b bg-paper p-3 lg:overflow-y-auto lg:border-r lg:border-b-0">
      <h2 className="px-1 font-semibold">Tambah langkah</h2>
      <p className="mb-2 px-1 text-sm text-muted">{selected ? <>Ditaruh setelah <strong className="font-semibold text-ink">{selected}</strong>, atau seret ke kanvas.</> : "Seret ke kanvas, atau pilih satu langkah dulu supaya langsung tersambung."}</p>
      <ul className="grid grid-cols-2 gap-1 sm:grid-cols-4 lg:grid-cols-1">
        {steps.map(([type, hint]) => (
          <li key={type}>
            <button type="button" draggable onDragStart={(e) => { e.dataTransfer.setData(DRAG_TYPE, type); e.dataTransfer.effectAllowed = "copy"; }} onClick={() => add(type)} className="flex w-full items-start gap-2.5 rounded-md p-2 text-left hover:bg-mist lg:cursor-grab">
              <NodeIcon type={type} className="size-8 shrink-0" />
              <span><span className="block leading-tight font-medium">{nodeNames[type]}</span><span className="hidden text-sm leading-snug text-muted lg:block">{hint}</span></span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function WorkflowPanel({ workflowId, onDelete }: { workflowId: string; onDelete: () => void }) {
  const { definition, problems } = useInfo();
  const name = useEditor((s) => s.name);
  const description = useEditor((s) => s.description);
  const setDetails = useEditor((s) => s.setDetails);
  const select = useEditor((s) => s.select);
  const [deleting, startDeleting] = useTransition();
  const [error, setError] = useState<string>();
  const labelOf = (p: Problem) => definition.nodes.find((n) => n.id === p.nodeId)?.data.label;
  const groups = [...Map.groupBy(problems, (p) => p.nodeId)];

  return (
    <div className="space-y-6">
      <section>
        <h2 className="text-lg font-semibold">{problems.length ? `${problems.length} hal perlu dilengkapi` : "Semua langkah lengkap"}</h2>
        {problems.length ? (
          <ul className="mt-2 space-y-3">
            {groups.map(([nodeId, list]) => (
              <li key={nodeId ?? "workflow"}>
                {nodeId && <button type="button" onClick={() => select(nodeId)} className="font-medium underline underline-offset-4 hover:decoration-2">{labelOf(list[0]!) || nodeId}</button>}
                <ul className="text-sm text-muted">{list.map((p, i) => <li key={i}>{p.message}</li>)}</ul>
              </li>
            ))}
          </ul>
        ) : <p className="mt-1 text-sm text-muted">Pilih langkah di kanvas untuk mengubah isinya.</p>}
      </section>
      <section className="space-y-4 border-t pt-5">
        <Field id="workflow-name" label="Nama workflow">{(p) => <Input className="h-10" value={name} maxLength={120} onChange={(e) => setDetails({ name: e.target.value })} {...p} />}</Field>
        <Field id="workflow-description" label="Deskripsi">{(p) => <Textarea className="min-h-20 text-sm" value={description} maxLength={500} onChange={(e) => setDetails({ description: e.target.value })} {...p} />}</Field>
      </section>
      <section className="space-y-2 border-t pt-5">
        {error && <p role="alert" className="text-sm font-medium text-fail">{error}</p>}
        <Confirm
          trigger={<Button variant="outline" size="sm" disabled={deleting}><Trash2 aria-hidden />{deleting ? "Menghapus" : "Hapus workflow"}</Button>}
          title={`Hapus ${name}?`} description="Workflow dan seluruh riwayat eksekusinya dihapus. Ini tidak bisa dibatalkan." action="Hapus workflow"
          onConfirm={() => startDeleting(async () => {
            onDelete();
            const result = await deleteWorkflowAction(workflowId);
            if (result && !result.ok) setError(result.message);
          })}
        />
      </section>
    </div>
  );
}
