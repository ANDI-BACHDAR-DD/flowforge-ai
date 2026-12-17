import { fieldNames, isTrigger, type WorkflowDefinition, type WorkflowNode } from "./definition";
import { isValidCron, shortestPause, timezones } from "./cron";
import { ExpressionError, parseExpression } from "./expression";
import { ancestors, descendants, findCycle } from "./graph";
import { templateFields } from "./nodes";
import { references } from "./template";

/** Keeps one schedule from using up the daily messages of the whole app. */
const MIN_PAUSE = 15;

/** Something to fix. `nodeId` and `field` let the editor point at the exact spot. */
export type Problem = { message: string; nodeId?: string; field?: string };

/** Faults that make the graph meaningless. A workflow with one of these is never stored. */
export function structureProblems({ nodes, edges }: WorkflowDefinition): Problem[] {
  const problems: Problem[] = [];
  const byId = new Map(nodes.map((n) => [n.id, n]));
  if (byId.size !== nodes.length) problems.push({ message: "Ada dua langkah dengan id yang sama." });
  if (nodes.filter((n) => isTrigger(n.type)).length !== 1) problems.push({ message: "Workflow harus punya tepat satu pemicu." });

  const seen = new Set<string>();
  for (const e of edges) {
    const source = byId.get(e.source);
    const target = byId.get(e.target);
    if (!source || !target) problems.push({ message: "Ada sambungan ke langkah yang sudah dihapus." });
    else if (isTrigger(target.type)) problems.push({ message: "Pemicu selalu berada di awal, jadi tidak bisa menerima sambungan.", nodeId: target.id });
    else if ((source.type === "IF_ELSE") !== (e.sourceHandle !== undefined)) problems.push({ message: `Sambungan dari "${source.data.label}" tidak punya cabang yang benar.`, nodeId: source.id });
    const key = [e.source, e.sourceHandle, e.target].join(" ");
    if (seen.has(key)) problems.push({ message: "Ada sambungan yang dobel." });
    seen.add(key);
  }

  const cycle = findCycle({ nodes, edges });
  if (cycle) {
    const names = [...cycle, cycle[0]!].map((id) => byId.get(id)?.data.label ?? id);
    problems.push({ message: `Jalurnya berputar dan tidak akan pernah selesai: ${names.join(" → ")}.`, nodeId: cycle[0]! });
  }
  return problems;
}

/** Why two steps cannot be connected, or null when they can. Used while a line is being drawn. */
export function connectionProblem({ nodes, edges }: WorkflowDefinition, source: string, target: string, branch?: string): string | null {
  const to = nodes.find((n) => n.id === target);
  if (source === target) return "Langkah tidak bisa disambungkan ke dirinya sendiri.";
  if (!to || isTrigger(to.type)) return "Pemicu selalu berada di awal, jadi tidak bisa menerima sambungan.";
  if (edges.some((e) => e.source === source && e.target === target && e.sourceHandle === branch)) return "Dua langkah ini sudah tersambung.";
  if (findCycle({ nodes, edges: [...edges, { source, target }] })) return "Sambungan ini membuat jalurnya berputar, jadi workflow tidak akan pernah selesai.";
  return null;
}

/** What is still missing before the workflow can run. Saving an unfinished workflow is fine, activating it is not. */
export function setupProblems(definition: WorkflowDefinition, secretNames: string[]): Problem[] {
  const trigger = definition.nodes.find((n) => isTrigger(n.type));
  const reached = trigger ? descendants(definition, trigger.id).add(trigger.id) : new Set<string>();
  const problems: Problem[] = [];
  if (definition.nodes.length < 2) problems.push({ message: "Tambahkan minimal satu langkah setelah pemicu." });

  for (const node of definition.nodes) {
    const add = (message: string, field?: string) => problems.push({ message, nodeId: node.id, ...(field && { field }) });
    if (!node.data.label.trim()) add("Beri nama untuk langkah ini.", "label");
    if (!reached.has(node.id)) add("Langkah ini belum tersambung dari pemicu.");
    for (const [message, field] of fieldProblems(node, definition)) add(message, field);

    const before = ancestors(definition, node.id);
    for (const [field, value] of templateFields(node)) {
      for (const ref of references(value)) {
        if (ref.kind === "invalid") add(`{{${ref.raw}}} belum benar. Contoh yang benar: {{${trigger?.id ?? "trigger"}.output.body}}.`, field);
        else if (ref.kind === "secret" && !secretNames.includes(ref.name)) add(`Kredensial ${ref.name} belum ada. Tambahkan di halaman Kredensial.`, field);
        else if (ref.kind === "output" && !definition.nodes.some((n) => n.id === ref.nodeId)) add(`Tidak ada langkah bernama ${ref.nodeId}.`, field);
        else if (ref.kind === "output" && !before.has(ref.nodeId)) add(`${ref.nodeId} tidak berjalan sebelum langkah ini, jadi hasilnya belum ada.`, field);
      }
    }
  }
  return problems;
}

function fieldProblems(node: WorkflowNode, { edges }: WorkflowDefinition): [message: string, field?: string][] {
  const found: [string, string?][] = [];
  switch (node.type) {
    case "WEBHOOK_TRIGGER":
      break;
    case "CRON_TRIGGER":
      if (!isValidCron(node.data.cron)) found.push(["Jadwal cron harus berisi lima bagian, misalnya 0 8 * * *.", "cron"]);
      else if (shortestPause(node.data.cron) < MIN_PAUSE) found.push([`Jadwal paling sering tiap ${MIN_PAUSE} menit.`, "cron"]);
      if (!(node.data.timezone in timezones)) found.push(["Pilih zona waktu dari daftar.", "timezone"]);
      break;
    case "HTTP_REQUEST": {
      const { url, headers, body, method } = node.data;
      if (!url.trim()) found.push(["Isi alamat tujuan.", "url"]);
      else if (!/^(https?:\/\/[^\s/]|\{\{)/.test(url.trim())) found.push(["Alamat harus diawali https:// atau http://.", "url"]);
      headers.forEach((h, i) => {
        if (!/^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/.test(h.name)) found.push(["Nama header hanya boleh berisi huruf, angka, dan tanda hubung.", `headers.${i}`]);
      });
      if (method !== "GET" && body.trim() && !isJsonTemplate(body)) found.push(["Isi harus berupa JSON yang valid. Teks perlu tanda kutip ganda.", "body"]);
      break;
    }
    case "AI_TRANSFORM":
      if (!node.data.prompt.trim()) found.push(["Tulis perintah untuk AI.", "prompt"]);
      if (node.data.output === "json") {
        const names = fieldNames(node.data.fields);
        if (!names.length) found.push(["Tulis minimal satu nama kolom hasil.", "fields"]);
        else if (names.length > 20 || names.some((f) => !/^[a-z][a-z0-9_]*$/.test(f))) found.push(["Pakai paling banyak 20 nama berisi huruf kecil, angka, atau garis bawah, dipisah koma.", "fields"]);
      }
      break;
    case "IF_ELSE":
      if (!node.data.condition.trim()) found.push(["Tulis kondisi yang diperiksa.", "condition"]);
      else {
        try {
          parseExpression(node.data.condition);
        } catch (error) {
          if (!(error instanceof ExpressionError)) throw error;
          found.push([error.message, "condition"]);
        }
      }
      if (!edges.some((e) => e.source === node.id)) found.push(["Sambungkan cabang ya atau tidak ke langkah berikutnya."]);
      break;
    case "SEND_EMAIL":
      if (!/^(\{\{.+\}\}|[^\s@]+@[^\s@]+\.[^\s@]+)$/.test(node.data.to.trim())) found.push(["Isi satu alamat email, atau pilih dari data sebelumnya.", "to"]);
      if (!node.data.subject.trim()) found.push(["Isi judul email.", "subject"]);
      if (!node.data.body.trim()) found.push(["Isi pesan emailnya.", "body"]);
  }
  return found;
}

/** Templates become a plain 0, which is valid both inside a JSON string and on its own. */
function isJsonTemplate(body: string): boolean {
  try {
    JSON.parse(body.replace(/\{\{[^{}]*\}\}/g, "0"));
    return true;
  } catch {
    return false;
  }
}
