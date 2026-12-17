import type { Json, RunTrigger, StepStatus } from "@/lib/db/schema";
import type { WorkflowDefinition } from "@/lib/workflow/definition";
import { branchOf } from "@/lib/workflow/trace";

// Fictional people, companies and news. Addresses use example.com, so nothing real can ever be contacted.

export type DemoStep = { nodeId: string; status: StepStatus; input?: Json; output?: Json; error?: string; ms: number };
export type DemoRun = {
  at: Date;
  trigger: RunTrigger;
  payload: Json;
  steps: DemoStep[];
  error?: string;
  /** Position of the original run in the same list. */
  replayOf?: number;
};
export type DemoWorkflow = { name: string; description: string; cron?: string; definition: WorkflowDefinition; runs: (now: number) => DemoRun[] };

// The services live in this app, under /api/demo. The address is filled in by `at` below.
const HOST = "https://example.com";

export const demoSecrets = {
  SLACK_WEBHOOK_URL: `${HOST}/api/demo/slack`,
  CRM_API_TOKEN: "demo-crm-token-not-a-real-credential",
  SALES_EMAIL: "sales@example.com",
};

const HOUR = 3600_000;
const DAY = 24 * HOUR;
// Says what each column holds. Column names alone leave the model guessing where HOT belongs.
const TASK = "Nilai pesan ini. Isi category dengan HOT kalau pengirim berniat membeli, selain itu COLD. Isi score dengan angka 0 sampai 100. Isi summary dengan satu kalimat.";
const ok = (nodeId: string, ms: number, input: Json, output: Json): DemoStep => ({ nodeId, status: "SUCCESS", ms, input, output });
const failed = (nodeId: string, ms: number, input: Json, error: string): DemoStep => ({ nodeId, status: "FAILED", ms, input, error });
const skipped = (...nodeIds: string[]): DemoStep[] => nodeIds.map((nodeId) => ({ nodeId, status: "SKIPPED", ms: 0 }));

// 1. Lead qualifier ------------------------------------------------------------

type Lead = { name: string; email: string; company: string; message: string; hot: boolean; summary: string };
const leads: Lead[] = [
  { name: "Ratna Dewi", email: "ratna@example.com", company: "Kopi Senja", hot: true, message: "Kami butuh 200 lisensi sebelum akhir bulan. Bisa kirim penawaran minggu ini?", summary: "Butuh 200 lisensi sebelum akhir bulan dan minta penawaran minggu ini." },
  { name: "Bayu Saputro", email: "bayu@example.com", company: "Mahasiswa", hot: false, message: "Saya cuma lihat-lihat dulu untuk tugas kuliah.", summary: "Mencari referensi untuk tugas kuliah, belum ada rencana membeli." },
  { name: "Laras Wening", email: "laras@example.com", company: "Batik Larasati", hot: true, message: "Anggaran sudah disetujui direksi. Kapan bisa demo untuk 12 orang?", summary: "Anggaran sudah disetujui dan minta jadwal demo untuk 12 orang." },
  { name: "Doni Kurnia", email: "doni@example.com", company: "Toko Doni", hot: false, message: "Ada versi gratisnya? Belum ada rencana langganan.", summary: "Menanyakan versi gratis, belum berencana berlangganan." },
  { name: "Mega Puspa", email: "mega@example.com", company: "Klinik Sehati", hot: true, message: "Kontrak vendor lama kami habis tanggal 30. Mau pindah secepatnya.", summary: "Kontrak vendor lama habis tanggal 30 dan ingin segera pindah." },
];

function leadRun(lead: Lead, outcome: "ok" | "slack-down" | "ai-busy" = "ok"): Pick<DemoRun, "payload" | "steps" | "error"> {
  const { name, email, company, message, hot, summary } = lead;
  const payload = { body: { name, email, company, message }, query: {} };
  const category = hot ? "HOT" : "COLD";
  const trigger = ok("form", 3, payload, payload);
  const prompt = { system: "Kamu membantu tim penjualan menilai pesan masuk.", prompt: `${TASK} Pesan dari ${name} (${company}): ${message}` };
  if (outcome === "ai-busy") {
    const error = "Layanan AI membalas 429 (terlalu banyak permintaan) setelah 3 percobaan.";
    return { payload, error, steps: [trigger, failed("qualify", 7412, prompt, error), ...skipped("is_hot", "slack", "sales_email", "welcome_email")] };
  }
  const steps = [
    trigger,
    ok("qualify", 1180 + message.length * 6, prompt, { category, score: hot ? 88 : 24, summary }),
    ok("is_hot", 2, { condition: `'${category}' == 'HOT'` }, { result: hot }),
  ];
  if (!hot) {
    return { payload, steps: [...steps, ok("welcome_email", 412, { to: email, subject: `Halo ${name}, terima kasih sudah menghubungi kami`, body: "Ini panduan singkat untuk mulai mencoba." }, { accepted: [email], simulated: true }), ...skipped("slack", "sales_email")] };
  }
  const slack = { method: "POST", url: "***", headers: { "Content-Type": "application/json" }, body: { text: `Prospek panas: ${name}, ${company}. ${summary}` } };
  if (outcome === "slack-down") {
    const error = "Slack membalas 503 (layanan tidak tersedia) setelah 3 percobaan.";
    return { payload, error, steps: [...steps, failed("slack", 7236, slack, error), ...skipped("sales_email", "welcome_email")] };
  }
  return {
    payload,
    steps: [
      ...steps,
      ok("slack", 286, slack, { status: 200, body: { ok: true, channel: "#prospek" } }),
      ok("sales_email", 431, { to: "***", subject: `Hubungi ${name} hari ini`, body: summary }, { accepted: ["***"], simulated: true }),
      ...skipped("welcome_email"),
    ],
  };
}

const leadQualifier: DemoWorkflow = {
  name: "AI Lead Qualifier & Slack/Email Alert",
  description: "Menilai pesan dari form kontak dengan AI. Prospek panas langsung masuk Slack dan email tim sales, sisanya dapat email perkenalan.",
  definition: {
    nodes: [
      { id: "form", type: "WEBHOOK_TRIGGER", position: { x: 0, y: 110 }, data: { label: "Form kontak masuk" } },
      { id: "qualify", type: "AI_TRANSFORM", position: { x: 220, y: 110 }, data: {
        label: "Nilai prospek", output: "json", fields: "category, score, summary", system: "Kamu membantu tim penjualan menilai pesan masuk.",
        prompt: `${TASK} Pesan dari {{form.output.body.name}} ({{form.output.body.company}}): {{form.output.body.message}}`,
      } },
      { id: "is_hot", type: "IF_ELSE", position: { x: 440, y: 110 }, data: { label: "Prospek panas?", condition: "{{qualify.output.category}} == 'HOT'" } },
      { id: "slack", type: "HTTP_REQUEST", position: { x: 660, y: 0 }, data: {
        label: "Kabari Slack", method: "POST", url: "{{secrets.SLACK_WEBHOOK_URL}}", headers: [{ name: "Content-Type", value: "application/json" }],
        body: '{"text": "Prospek panas: {{form.output.body.name}}, {{form.output.body.company}}. {{qualify.output.summary}}"}',
      } },
      { id: "sales_email", type: "SEND_EMAIL", position: { x: 880, y: 0 }, data: { label: "Email tim sales", to: "{{secrets.SALES_EMAIL}}", subject: "Hubungi {{form.output.body.name}} hari ini", body: "{{qualify.output.summary}}" } },
      { id: "welcome_email", type: "SEND_EMAIL", position: { x: 660, y: 220 }, data: { label: "Email perkenalan", to: "{{form.output.body.email}}", subject: "Halo {{form.output.body.name}}, terima kasih sudah menghubungi kami", body: "Ini panduan singkat untuk mulai mencoba." } },
    ],
    edges: [
      { id: "e1", source: "form", target: "qualify" },
      { id: "e2", source: "qualify", target: "is_hot" },
      { id: "e3", source: "is_hot", target: "slack", sourceHandle: "true" },
      { id: "e4", source: "slack", target: "sales_email" },
      { id: "e5", source: "is_hot", target: "welcome_email", sourceHandle: "false" },
    ],
  },
  runs: (now) => {
    const at = (hoursAgo: number) => new Date(now - hoursAgo * HOUR);
    return [
      { at: at(1.3), trigger: "WEBHOOK", ...leadRun(leads[4]!, "slack-down") },
      { at: at(3.8), trigger: "WEBHOOK", ...leadRun(leads[3]!) },
      { at: at(6.1), trigger: "WEBHOOK", ...leadRun(leads[2]!) },
      { at: at(21.4), trigger: "REPLAY", replayOf: 4, ...leadRun(leads[0]!) },
      { at: at(22.7), trigger: "WEBHOOK", ...leadRun(leads[0]!, "ai-busy") },
      { at: at(27.2), trigger: "WEBHOOK", ...leadRun(leads[1]!) },
      { at: at(46.5), trigger: "MANUAL_TEST", ...leadRun(leads[2]!) },
      { at: at(47.1), trigger: "MANUAL_TEST", ...leadRun(leads[3]!) },
    ];
  },
};

// 2. News digest ---------------------------------------------------------------

const headlines = [
  ["Bahasa pemrograman buatan komunitas merilis versi 2.0", "Kampus di Bandung membuka data cuaca per jam", "Panduan mengecilkan ukuran image container"],
  ["Basis data sumber terbuka mempercepat pencarian teks", "Komunitas lokal mengadakan lokakarya keamanan web", "Cara tim kecil memangkas tagihan cloud"],
  ["Peramban populer menguji mode hemat baterai baru", "Peneliti merilis kumpulan data suara bahasa daerah", "Catatan pindah dari monolit ke layanan kecil"],
];

function digestRun(day: number, down = false): Pick<DemoRun, "payload" | "steps" | "error"> {
  const payload = { scheduled: "0 8 * * *", timezone: "Asia/Jakarta" };
  const trigger = ok("every_morning", 2, payload, payload);
  const request = { method: "GET", url: `${HOST}/api/demo/tech-news?limit=3`, headers: {} };
  if (down) {
    const error = "Tidak ada balasan dari layanan berita dalam 10 detik setelah 3 percobaan.";
    return { payload, error, steps: [trigger, failed("fetch_news", 33_050, request, error), ...skipped("digest", "send_digest")] };
  }
  const titles = headlines[day % headlines.length]!;
  const digest = `Tiga kabar hari ini: ${titles.map((t) => t.charAt(0).toLowerCase() + t.slice(1)).join("; ")}.`;
  return {
    payload,
    steps: [
      trigger,
      ok("fetch_news", 540 + day * 23, request, { status: 200, body: { items: titles.map((title) => ({ title })) } }),
      ok("digest", 1630 + day * 41, { system: "Tulis ringkasan singkat dalam Bahasa Indonesia.", prompt: `Ringkas berita ini: ${titles.join(" | ")}` }, { text: digest }),
      ok("send_digest", 398, { to: "***", subject: "Kabar teknologi pagi ini", body: digest }, { accepted: ["***"], simulated: true }),
    ],
  };
}

const newsDigest: DemoWorkflow = {
  name: "Daily Tech News AI Digest",
  description: "Setiap pagi mengambil berita teknologi, meringkasnya dengan AI, lalu mengirimnya lewat email.",
  cron: "CRON_TZ=Asia/Jakarta 0 8 * * *",
  definition: {
    nodes: [
      { id: "every_morning", type: "CRON_TRIGGER", position: { x: 0, y: 0 }, data: { label: "Setiap hari 08.00", cron: "0 8 * * *", timezone: "Asia/Jakarta" } },
      { id: "fetch_news", type: "HTTP_REQUEST", position: { x: 220, y: 0 }, data: { label: "Ambil berita", method: "GET", url: `${HOST}/api/demo/tech-news?limit=3`, headers: [], body: "" } },
      { id: "digest", type: "AI_TRANSFORM", position: { x: 440, y: 0 }, data: { label: "Ringkas berita", output: "text", fields: "", system: "Tulis ringkasan singkat dalam Bahasa Indonesia.", prompt: "Ringkas berita ini: {{fetch_news.output.body.items}}" } },
      { id: "send_digest", type: "SEND_EMAIL", position: { x: 660, y: 0 }, data: { label: "Kirim ringkasan", to: "{{secrets.SALES_EMAIL}}", subject: "Kabar teknologi pagi ini", body: "{{digest.output.text}}" } },
    ],
    edges: [
      { id: "e1", source: "every_morning", target: "fetch_news" },
      { id: "e2", source: "fetch_news", target: "digest" },
      { id: "e3", source: "digest", target: "send_digest" },
    ],
  },
  runs: (now) => {
    // 08.00 in Jakarta is 01.00 UTC.
    const latest = Math.floor((now - HOUR) / DAY) * DAY + HOUR;
    return Array.from({ length: 8 }, (_, day) => ({ at: new Date(latest - day * DAY), trigger: "CRON" as const, ...digestRun(day, day === 2) }));
  },
};

// 3. Webhook validator ---------------------------------------------------------

type Order = { order_id: string; email: string; amount: number };

function orderRun(order: Order, crmDown = false): Pick<DemoRun, "payload" | "steps" | "error"> {
  const payload = { body: order, query: {} };
  const hasEmail = order.email !== "";
  const amountOk = order.amount > 0;
  const steps = [ok("order", 2, payload, payload), ok("has_email", 1, { condition: `'${order.email}' != ''` }, { result: hasEmail })];
  if (hasEmail) steps.push(ok("amount_ok", 1, { condition: `${order.amount} > 0` }, { result: amountOk }));
  else steps.push(...skipped("amount_ok"));

  if (hasEmail && amountOk) {
    const request = { method: "POST", url: `${HOST}/api/demo/orders`, headers: { Authorization: "Bearer ***" }, body: order };
    if (crmDown) {
      const error = "CRM membalas 503 (layanan tidak tersedia) setelah 3 percobaan.";
      return { payload, error, steps: [...steps, failed("save_crm", 7305, request, error), ...skipped("report")] };
    }
    return { payload, steps: [...steps, ok("save_crm", 224, request, { status: 201, body: { saved: true, order_id: order.order_id } }), ...skipped("report")] };
  }
  const report = { to: "***", subject: `Pesanan ${order.order_id} perlu diperiksa`, body: "Email kosong atau jumlah pesanan tidak wajar." };
  return { payload, steps: [...steps, ok("report", 377, report, { accepted: ["***"], simulated: true }), ...skipped("save_crm")] };
}

const orderValidator: DemoWorkflow = {
  name: "Webhook Data Validator",
  description: "Memeriksa pesanan dari toko online. Data yang lengkap masuk CRM, yang janggal dilaporkan lewat email.",
  definition: {
    nodes: [
      { id: "order", type: "WEBHOOK_TRIGGER", position: { x: 0, y: 0 }, data: { label: "Pesanan masuk" } },
      { id: "has_email", type: "IF_ELSE", position: { x: 220, y: 0 }, data: { label: "Ada email?", condition: "{{order.output.body.email}} != ''" } },
      { id: "amount_ok", type: "IF_ELSE", position: { x: 440, y: 0 }, data: { label: "Jumlah wajar?", condition: "{{order.output.body.amount}} > 0" } },
      { id: "save_crm", type: "HTTP_REQUEST", position: { x: 660, y: 0 }, data: {
        label: "Simpan ke CRM", method: "POST", url: `${HOST}/api/demo/orders`,
        headers: [{ name: "Authorization", value: "Bearer {{secrets.CRM_API_TOKEN}}" }], body: "{{order.output.body}}",
      } },
      { id: "report", type: "SEND_EMAIL", position: { x: 660, y: 140 }, data: { label: "Laporkan data janggal", to: "{{secrets.SALES_EMAIL}}", subject: "Pesanan {{order.output.body.order_id}} perlu diperiksa", body: "Email kosong atau jumlah pesanan tidak wajar." } },
    ],
    edges: [
      { id: "e1", source: "order", target: "has_email" },
      { id: "e2", source: "has_email", target: "amount_ok", sourceHandle: "true" },
      { id: "e3", source: "has_email", target: "report", sourceHandle: "false" },
      { id: "e4", source: "amount_ok", target: "save_crm", sourceHandle: "true" },
      { id: "e5", source: "amount_ok", target: "report", sourceHandle: "false" },
    ],
  },
  runs: (now) => {
    const at = (hoursAgo: number) => new Date(now - hoursAgo * HOUR);
    const orders: [number, Order, boolean?][] = [
      [0.6, { order_id: "NT-1048", email: "putri@example.com", amount: 185_000 }],
      [2.2, { order_id: "NT-1047", email: "", amount: 92_000 }],
      [4.9, { order_id: "NT-1046", email: "yusuf@example.com", amount: 410_000 }],
      [9.5, { order_id: "NT-1045", email: "sari@example.com", amount: 0 }],
      [14.3, { order_id: "NT-1044", email: "hendra@example.com", amount: 1_250_000 }, true],
      [19.8, { order_id: "NT-1043", email: "nita@example.com", amount: 76_000 }],
      [25.1, { order_id: "NT-1042", email: "agus@example.com", amount: 230_000 }],
      [30.6, { order_id: "NT-1041", email: "", amount: 54_000 }],
      [38.4, { order_id: "NT-1040", email: "wati@example.com", amount: 318_000 }],
    ];
    return orders.map(([hours, order, down]) => ({ at: at(hours), trigger: "WEBHOOK" as const, ...orderRun(order, down) }));
  },
};

export const demoWorkflows: DemoWorkflow[] = [leadQualifier, newsDigest, orderValidator];

/** Any part of the demo data with its addresses pointing at this deployment. */
export const at = <T>(origin: string, data: T): T => JSON.parse(JSON.stringify(data).replaceAll(HOST, origin)) as T;

/** The two example messages on the landing page, run through the same data as the demo workspace. */
export const landingExample = {
  definition: leadQualifier.definition,
  choices: [leads[0]!, leads[1]!].map((lead) => ({
    name: lead.name, message: lead.message,
    steps: leadRun(lead).steps.map(({ nodeId, status, output }) => ({ nodeId, status, branch: branchOf(output) })),
  })),
};
