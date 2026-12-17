"use client";

import { Check, Copy, Plus, Trash2, X } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { isValidCron, readSchedule, timezones, writeSchedule, type Schedule } from "@/lib/workflow/cron";
import { isTrigger, type NodeOf, type WorkflowNode } from "@/lib/workflow/definition";
import { nodeNames } from "@/lib/workflow/nodes";
import { suggestionsFor } from "@/lib/workflow/outputs";
import { connectionProblem } from "@/lib/workflow/validate";
import { NodeIcon } from "../node-plate";
import { Button } from "../ui/button";
import { Field, Input, Select } from "../ui/field";
import { useInfo } from "./info";
import { useEditor, type Branch } from "./store";
import { TemplateField } from "./template-field";
import { StepResult } from "./test-panel";

type Edit<T extends WorkflowNode["type"]> = (field: string, data: Partial<NodeOf<T>["data"]>) => void;
/** Looks up the message for one field. An empty field stays quiet until someone tries to activate. */
type ErrorOf = (field: string, value: string) => string | undefined;

export function NodePanel({ node }: { node: WorkflowNode }) {
  const { definition, problems, showEmpty, samples, secretNames } = useInfo();
  const editNode = useEditor((s) => s.editNode);
  const removeNode = useEditor((s) => s.removeNode);
  const suggestions = useMemo(() => suggestionsFor(definition, node.id, samples, secretNames), [definition, node.id, samples, secretNames]);
  const errorOf: ErrorOf = (field, value) => (value.trim() || showEmpty ? problems.find((p) => p.nodeId === node.id && p.field === field)?.message : undefined);
  const edit = (field: string, data: Partial<WorkflowNode["data"]>) => editNode(node.id, field, data);

  return (
    <div className="space-y-5">
      <header className="flex items-center gap-3">
        <NodeIcon type={node.type} className="size-11 shrink-0" />
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">{nodeNames[node.type]}</h2>
          <p className="text-sm text-muted">Nama di template: <code className="font-mono text-ink">{node.id}</code></p>
        </div>
      </header>

      <StepResult nodeId={node.id} />

      <Field id="node-label" label="Nama langkah" error={errorOf("label", node.data.label)}>
        {(p) => <Input value={node.data.label} maxLength={60} onChange={(e) => edit("label", { label: e.target.value })} className="h-10" {...p} />}
      </Field>

      {isTrigger(node.type) && <TriggerKind type={node.type} />}
      {node.type === "WEBHOOK_TRIGGER" && <WebhookAddress />}
      {node.type === "CRON_TRIGGER" && <ScheduleFields key={node.id} data={node.data} edit={edit} errorOf={errorOf} />}
      {node.type === "HTTP_REQUEST" && <HttpFields data={node.data} edit={edit} errorOf={errorOf} suggestions={suggestions} />}
      {node.type === "AI_TRANSFORM" && <AiFields data={node.data} edit={edit} errorOf={errorOf} suggestions={suggestions} />}
      {node.type === "IF_ELSE" && (
        <TemplateField
          label="Kondisi" value={node.data.condition} onChange={(condition) => edit("condition", { condition })} error={errorOf("condition", node.data.condition)} suggestions={suggestions} rows={3} code maxLength={1000}
          hint="Contoh: {{ai_1.output.kategori}} == 'PENTING'. Bisa memakai == != > >= < <= contains, lalu && (dan) atau || (atau)."
        />
      )}
      {node.type === "SEND_EMAIL" && (
        <>
          <TemplateField label="Kepada" value={node.data.to} onChange={(to) => edit("to", { to })} error={errorOf("to", node.data.to)} suggestions={suggestions} maxLength={500} placeholder="nama@contoh.com" />
          <TemplateField label="Judul" value={node.data.subject} onChange={(subject) => edit("subject", { subject })} error={errorOf("subject", node.data.subject)} suggestions={suggestions} maxLength={300} />
          <TemplateField label="Pesan" value={node.data.body} onChange={(body) => edit("body", { body })} error={errorOf("body", node.data.body)} suggestions={suggestions} rows={6} maxLength={20_000} />
        </>
      )}

      <Connections node={node} />

      {!isTrigger(node.type) && (
        <Button variant="outline" size="sm" onClick={() => removeNode(node.id)}><Trash2 aria-hidden />Hapus langkah</Button>
      )}
    </div>
  );
}

/** A small set of choices where seeing all of them at once helps. */
export function Choices<T extends string>({ legend, name, value, options, onChange }: { legend: string; name: string; value: T; options: readonly (readonly [T, string])[]; onChange: (value: T) => void }) {
  return (
    <fieldset>
      <legend className="mb-1.5 font-medium">{legend}</legend>
      <div className="flex rounded-md border border-[#7f8ca1] p-0.5">
        {options.map(([option, label]) => (
          <label key={option} className={cn("flex-1 cursor-pointer rounded px-2 py-1.5 text-center text-sm font-medium has-focus-visible:outline-3 has-focus-visible:outline-ink", option === value ? "bg-ink text-white" : "hover:bg-mist")}>
            <input type="radio" name={name} checked={option === value} onChange={() => onChange(option)} className="sr-only" />{label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function TriggerKind({ type }: { type: WorkflowNode["type"] }) {
  const setTrigger = useEditor((s) => s.setTrigger);
  return <Choices legend="Dijalankan oleh" name="trigger" value={type === "CRON_TRIGGER" ? "CRON_TRIGGER" : "WEBHOOK_TRIGGER"} options={[["WEBHOOK_TRIGGER", "Webhook"], ["CRON_TRIGGER", "Jadwal"]]} onChange={setTrigger} />;
}

function WebhookAddress() {
  const { webhookUrl } = useInfo();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(webhookUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard access was refused. The address is still on screen to select by hand.
    }
  };
  return (
    <div className="space-y-1.5">
      <p className="font-medium">Alamat webhook</p>
      <p className="rounded-md bg-mist px-3 py-2 font-mono text-sm break-all select-all">{webhookUrl}</p>
      <Button variant="outline" size="sm" onClick={copy}>{copied ? <Check aria-hidden /> : <Copy aria-hidden />}{copied ? "Tersalin" : "Salin alamat"}</Button>
      <p className="text-sm text-muted">Kirim JSON atau formulir ke alamat ini dengan POST. Siapa pun yang tahu alamatnya bisa memicu workflow, jadi jangan dibagikan ke tempat umum.</p>
    </div>
  );
}

const everyOptions = [["hour", "Setiap jam"], ["day", "Setiap hari"], ["weekday", "Senin sampai Jumat"], ["custom", "Atur sendiri (cron)"]] as const;

function ScheduleFields({ data, edit, errorOf }: { data: NodeOf<"CRON_TRIGGER">["data"]; edit: Edit<"CRON_TRIGGER">; errorOf: ErrorOf }) {
  const { isDemo } = useInfo();
  const [schedule, setSchedule] = useState<Schedule>(() => readSchedule(data.cron));
  const change = (next: Schedule) => {
    setSchedule(next);
    if (next.every !== "custom") edit("cron", { cron: writeSchedule(next) });
  };
  return (
    <>
      <Field id="schedule-every" label="Seberapa sering">
        {(p) => <Select className="h-10" value={schedule.every} onChange={(e) => change({ ...schedule, every: e.target.value as Schedule["every"] })} {...p}>{everyOptions.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>}
      </Field>
      {(schedule.every === "day" || schedule.every === "weekday") && (
        <Field id="schedule-time" label="Pukul">{(p) => <Input type="time" required className="h-10" value={schedule.time} onChange={(e) => e.target.value && change({ ...schedule, time: e.target.value })} {...p} />}</Field>
      )}
      {schedule.every === "custom" && (
        <Field id="schedule-cron" label="Cron" hint="Menit, jam, tanggal, bulan, hari. Contoh: */15 9-17 * * 1-5 berarti tiap 15 menit pada jam kerja." error={errorOf("cron", data.cron)}>
          {(p) => <Input className="h-10 font-mono text-sm" value={data.cron} maxLength={100} spellCheck={false} onChange={(e) => edit("cron", { cron: e.target.value })} {...p} />}
        </Field>
      )}
      <Field id="schedule-zone" label="Zona waktu">
        {(p) => <Select className="h-10" value={data.timezone} onChange={(e) => edit("timezone", { timezone: e.target.value })} {...p}>{Object.entries(timezones).map(([zone, name]) => <option key={zone} value={zone}>{name}</option>)}</Select>}
      </Field>
      <p className="text-sm text-muted">{isDemo ? "Di ruang demo, jadwal tidak berjalan sendiri. Jalankan workflow ini lewat tombol Uji." : "Workflow berjalan sendiri pada jadwal ini selama aktif. Perubahan berlaku setelah disimpan."}</p>
      {schedule.every !== "custom" && isValidCron(data.cron) && <p className="text-sm text-muted">Cron: <code className="font-mono text-ink">{data.cron}</code></p>}
    </>
  );
}

type Suggestions = ReturnType<typeof suggestionsFor>;

function HttpFields({ data, edit, errorOf, suggestions }: { data: NodeOf<"HTTP_REQUEST">["data"]; edit: Edit<"HTTP_REQUEST">; errorOf: ErrorOf; suggestions: Suggestions }) {
  const setHeader = (index: number, change: { name?: string; value?: string }) => edit(`headers.${index}`, { headers: data.headers.map((h, i) => (i === index ? { ...h, ...change } : h)) });
  return (
    <>
      <Field id="http-method" label="Metode">
        {(p) => <Select className="h-10" value={data.method} onChange={(e) => edit("method", { method: e.target.value as typeof data.method })} {...p}>{["GET", "POST", "PUT", "DELETE"].map((m) => <option key={m}>{m}</option>)}</Select>}
      </Field>
      <TemplateField label="Alamat tujuan" value={data.url} onChange={(url) => edit("url", { url })} error={errorOf("url", data.url)} suggestions={suggestions} maxLength={2000} placeholder="https://" />
      <fieldset className="space-y-3">
        <legend className="mb-1.5 font-medium">Header</legend>
        {data.headers.map((header, i) => (
          <div key={i} className="space-y-2 border-l-4 border-mist pl-3">
            <div className="flex gap-2">
              <Input aria-label={`Nama header ${i + 1}`} placeholder="Nama, misalnya Authorization" className="h-10 text-sm" maxLength={100} spellCheck={false} value={header.name} onChange={(e) => setHeader(i, { name: e.target.value })} />
              <Button variant="ghost" size="sm" className="h-10" aria-label={`Hapus header ${header.name || i + 1}`} onClick={() => edit("headers", { headers: data.headers.filter((_, n) => n !== i) })}><X aria-hidden /></Button>
            </div>
            <TemplateField label={`Nilai header ${header.name || i + 1}`} hideLabel value={header.value} onChange={(value) => setHeader(i, { value })} error={errorOf(`headers.${i}`, header.name)} suggestions={suggestions} maxLength={2000} placeholder="Nilai" />
          </div>
        ))}
        {data.headers.length < 20 && <Button variant="outline" size="sm" onClick={() => edit("headers", { headers: [...data.headers, { name: "", value: "" }] })}><Plus aria-hidden />Tambah header</Button>}
      </fieldset>
      {data.method !== "GET" && (
        <TemplateField label="Isi (JSON)" value={data.body} onChange={(body) => edit("body", { body })} error={errorOf("body", data.body)} suggestions={suggestions} rows={6} code maxLength={20_000} placeholder={'{"nama": "{{trigger.output.body.nama}}"}'} />
      )}
    </>
  );
}

function AiFields({ data, edit, errorOf, suggestions }: { data: NodeOf<"AI_TRANSFORM">["data"]; edit: Edit<"AI_TRANSFORM">; errorOf: ErrorOf; suggestions: Suggestions }) {
  return (
    <>
      <TemplateField label="Perintah untuk AI" value={data.prompt} onChange={(prompt) => edit("prompt", { prompt })} error={errorOf("prompt", data.prompt)} suggestions={suggestions} rows={6} maxLength={20_000} placeholder="Ringkas pesan ini dalam satu kalimat: " />
      <Choices legend="Bentuk jawaban" name="ai-output" value={data.output} options={[["text", "Teks"], ["json", "Beberapa kolom"]]} onChange={(output) => edit("output", { output })} />
      {data.output === "json" && (
        <Field id="ai-fields" label="Nama kolom" hint="Pisahkan dengan koma, misalnya kategori, skor. Jelaskan isi tiap kolom di perintah, misalnya: isi kategori dengan PANAS atau DINGIN." error={errorOf("fields", data.fields)}>
          {(p) => <Input className="h-10 font-mono text-sm" value={data.fields} maxLength={500} spellCheck={false} onChange={(e) => edit("fields", { fields: e.target.value })} {...p} />}
        </Field>
      )}
      <TemplateField label="Peran AI (opsional)" value={data.system} onChange={(system) => edit("system", { system })} error={errorOf("system", data.system)} suggestions={suggestions} rows={3} maxLength={4000} placeholder="Kamu membantu tim penjualan." />
    </>
  );
}

/** Connecting without dragging a line, for keyboards and small screens. */
function Connections({ node }: { node: WorkflowNode }) {
  const { definition } = useInfo();
  const connect = useEditor((s) => s.connect);
  const removeEdge = useEditor((s) => s.removeEdge);
  const branches: (Branch | undefined)[] = node.type === "IF_ELSE" ? ["true", "false"] : [undefined];
  return (
    <section className="space-y-4 border-t pt-5">
      {branches.map((branch): ReactNode => {
        const label = branch === "true" ? "Kalau ya, lanjut ke" : branch === "false" ? "Kalau tidak, lanjut ke" : "Lanjut ke";
        const outgoing = definition.edges.filter((e) => e.source === node.id && e.sourceHandle === branch);
        const options = definition.nodes.filter((n) => !connectionProblem(definition, node.id, n.id, branch));
        return (
          <div key={branch ?? "next"} className="space-y-2">
            <p className="font-medium">{label}</p>
            {outgoing.map((e) => {
              const target = definition.nodes.find((n) => n.id === e.target)!;
              return (
                <div key={e.id} className="flex items-center gap-2 text-sm">
                  <NodeIcon type={target.type} className="size-6 shrink-0" /><span className="min-w-0 flex-1 truncate">{target.data.label}</span>
                  <Button variant="ghost" size="sm" aria-label={`Putuskan sambungan ke ${target.data.label}`} onClick={() => removeEdge(e.id)}><X aria-hidden /></Button>
                </div>
              );
            })}
            {options.length > 0 && (
              <Select aria-label={`${label}: pilih langkah`} className="h-10 text-sm" value="" onChange={(e) => connect({ source: node.id, target: e.target.value, sourceHandle: branch ?? null })}>
                <option value="" disabled>Sambungkan ke langkah lain</option>
                {options.map((n) => <option key={n.id} value={n.id}>{n.data.label}</option>)}
              </Select>
            )}
            {!outgoing.length && !options.length && <p className="text-sm text-muted">Belum ada langkah lain. Tambahkan dari daftar langkah.</p>}
          </div>
        );
      })}
    </section>
  );
}
