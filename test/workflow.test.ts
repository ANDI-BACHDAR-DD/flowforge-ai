import { describe, expect, it } from "vitest";
import { demoSecrets, demoWorkflows } from "@/lib/demo/data";
import { isValidCron, readSchedule, writeSchedule } from "@/lib/workflow/cron";
import type { NodeType, WorkflowDefinition, WorkflowEdge, WorkflowNode } from "@/lib/workflow/definition";
import { parseExpression } from "@/lib/workflow/expression";
import { ancestors, autoLayout, findCycle } from "@/lib/workflow/graph";
import { newNode } from "@/lib/workflow/nodes";
import { suggestionsFor } from "@/lib/workflow/outputs";
import { sampleBody } from "@/lib/workflow/sample";
import { references } from "@/lib/workflow/template";
import { setupProblems, structureProblems } from "@/lib/workflow/validate";

/** graph("a>b b>c") is enough to describe a shape. */
const graph = (text: string) => {
  const edges = text.split(" ").filter(Boolean).map((e) => { const [source, target] = e.split(">"); return { source: source!, target: target! }; });
  return { nodes: [...new Set(edges.flatMap((e) => [e.source, e.target]))].map((id) => ({ id })), edges };
};

const step = (id: string, type: NodeType, data: object = {}) => {
  const node = newNode(type, { x: 0, y: 0 }, []);
  return { ...node, id, data: { ...node.data, label: id, ...data } } as WorkflowNode;
};
const edge = (source: string, target: string, sourceHandle?: "true" | "false"): WorkflowEdge => ({ id: `${source}-${target}-${sourceHandle}`, source, target, ...(sourceHandle && { sourceHandle }) });
const messages = (nodes: WorkflowNode[], edges: WorkflowEdge[], secrets: string[] = []) => setupProblems({ nodes, edges }, secrets).map((p) => `${p.nodeId}.${p.field}: ${p.message}`);

describe("cycle detection", () => {
  it.each([["a>b b>c a>c", null], ["a>b a>c b>d c>d", null], ["a>a", ["a"]], ["a>b b>a", ["a", "b"]], ["a>b b>c c>d d>b", ["b", "c", "d"]], ["a>b x>y y>z z>x", ["x", "y", "z"]]])("%s", (shape, cycle) => {
    expect(findCycle(graph(shape))).toEqual(cycle);
  });

  it("stays fast on a wide graph with many shared routes", () => {
    const layers = Array.from({ length: 16 }, (_, i) => [0, 1, 2].flatMap((a) => [0, 1, 2].map((b) => `n${i}${a}>n${i + 1}${b}`))).flat();
    const start = performance.now();
    expect(findCycle(graph(layers.join(" ")))).toBeNull();
    expect(performance.now() - start).toBeLessThan(100);
  });
});

it("knows which steps run before another", () => {
  expect([...ancestors(graph("a>b b>d c>d d>e"), "d")].toSorted()).toEqual(["a", "b", "c"]);
});

describe("structure", () => {
  const [hook, mail] = [step("hook", "WEBHOOK_TRIGGER"), step("mail", "SEND_EMAIL")];
  it.each<[string, WorkflowDefinition, string | null]>([
    ["accepts a simple workflow", { nodes: [hook, mail], edges: [edge("hook", "mail")] }, null],
    ["needs a trigger", { nodes: [mail], edges: [] }, "tepat satu pemicu"],
    ["allows only one trigger", { nodes: [hook, step("cron", "CRON_TRIGGER")], edges: [] }, "tepat satu pemicu"],
    ["rejects an edge into the trigger", { nodes: [hook, mail], edges: [edge("mail", "hook")] }, "tidak bisa menerima"],
    ["rejects an edge to a missing step", { nodes: [hook], edges: [edge("hook", "gone")] }, "sudah dihapus"],
    ["rejects a branch on a step without branches", { nodes: [hook, mail], edges: [edge("hook", "mail", "true")] }, "cabang"],
    ["rejects a condition edge without a branch", { nodes: [hook, step("if", "IF_ELSE"), mail], edges: [edge("if", "mail")] }, "cabang"],
    ["rejects duplicate ids", { nodes: [hook, mail, mail], edges: [] }, "id yang sama"],
    ["names the steps in a circle", { nodes: [hook, step("x", "HTTP_REQUEST"), step("y", "HTTP_REQUEST")], edges: [edge("hook", "x"), edge("x", "y"), edge("y", "x")] }, "x → y → x"],
  ])("%s", (_, definition, expected) => {
    const found = structureProblems(definition).map((p) => p.message).join(" ");
    if (expected) expect(found).toContain(expected);
    else expect(found).toBe("");
  });
});

describe("setup", () => {
  const hook = step("hook", "WEBHOOK_TRIGGER");
  const mail = (data: object = {}) => step("mail", "SEND_EMAIL", { to: "a@example.com", subject: "Hai", body: "Isi", ...data });

  it("accepts every demo workflow", () => {
    for (const w of demoWorkflows) {
      expect(structureProblems(w.definition)).toEqual([]);
      expect(setupProblems(w.definition, Object.keys(demoSecrets))).toEqual([]);
    }
  });

  it("reports empty fields, a lonely trigger and a step that is never reached", () => {
    expect(messages([hook], [])).toEqual([expect.stringContaining("minimal satu langkah")]);
    expect(messages([hook, step("mail", "SEND_EMAIL")], []).map((m) => m.split(":")[0])).toEqual(["mail.undefined", "mail.to", "mail.subject", "mail.body"]);
  });

  it("checks that a template points to something that exists by then", () => {
    const run = (subject: string, secrets: string[] = []) => messages([hook, mail({ subject }), step("late", "AI_TRANSFORM", { prompt: "x" })], [edge("hook", "mail"), edge("mail", "late")], secrets).join();
    expect(run("{{hook.output.body.name}}")).toBe("");
    expect(run("{{late.output.text}}")).toContain("tidak berjalan sebelum");
    expect(run("{{ghost.output.text}}")).toContain("Tidak ada langkah");
    expect(run("{{secrets.KEY}}")).toContain("Kredensial KEY belum ada");
    expect(run("{{secrets.KEY}}", ["KEY"])).toBe("");
    expect(run("{{hook.body")).toContain("belum benar");
  });

  it("accepts templates inside a JSON body, but not broken JSON", () => {
    const run = (body: string) => messages([hook, step("api", "HTTP_REQUEST", { url: "https://example.com", body })], [edge("hook", "api")]).join();
    for (const ok of ["", "{{hook.output.body}}", '{"a": "Halo {{hook.output.body.name}}", "b": {{hook.output.body.n}}}']) expect(run(ok)).toBe("");
    expect(run("{a: 1}")).toContain("JSON yang valid");
  });

  it("only accepts web addresses", () => {
    const run = (url: string) => messages([hook, step("api", "HTTP_REQUEST", { url })], [edge("hook", "api")]).join();
    expect(run("https://example.com/x")).toBe("");
    for (const bad of ["", "ftp://x", "javascript:alert(1)", "example.com"]) expect(run(bad)).not.toBe("");
  });
});

describe("conditions", () => {
  it("parses comparisons with the usual precedence", () => {
    expect(parseExpression("{{a.output.x}} == 'HOT' && 3 > 2 || !false")).toMatchObject({
      kind: "or",
      left: { kind: "and", left: { kind: "compare", operator: "==", left: { reference: { nodeId: "a", path: ["x"] } }, right: { value: "HOT" } } },
      right: { kind: "not", of: { value: false } },
    });
    expect(parseExpression("({{a.output.tags}} contains \"vip\") && -1.5 <= 0")).toMatchObject({ kind: "and" });
  });

  it.each([
    ["{{a.output.x}} = 'HOT'", "=="], ["{{a.output.x}} == HOT", "'HOT'"], ["'{{a.output.x}}' == 'HOT'", "Hapus tanda kutip"], ["{{a.output.x}} ==", "belum selesai"],
    ["(1 == 1", "kurung"], ["1 < 2 < 3", "Pisahkan"], ["1 2", "tidak pada tempatnya"], ["'a", "kutip"], ["{{a", "}}"], ["fetch('x')", "fetch"], ["a.constructor", "tidak dikenali"],
    [`${"(".repeat(500)}1${")".repeat(500)}`, "bertingkat"],
  ])("explains what is wrong with %s", (source, hint) => {
    expect(() => parseExpression(source)).toThrow(hint);
  });
});

it("finds templates, including broken ones", () => {
  expect(references("Halo {{ form.output.body.name }}, {{secrets.KEY}} {{x {{form.output}} {{end").map((r) => r.kind)).toEqual(["output", "secret", "invalid", "output", "invalid"]);
});

describe("schedules", () => {
  it.each([["0 8 * * *", true], ["*/15 9-17 * * 1-5", true], ["0,30 * 1 1,6 0", true], ["60 * * * *", false], ["* * * *", false], ["*/0 * * * *", false], ["5-1 * * * *", false], ["0 8 * * MON", false]])("%s", (cron, ok) => {
    expect(isValidCron(cron)).toBe(ok);
  });

  it("round-trips the ones the menu can build", () => {
    for (const cron of ["0 * * * *", "30 8 * * *", "5 17 * * 1-5"]) expect(writeSchedule(readSchedule(cron))).toBe(cron);
    expect(readSchedule("*/5 * * * *").every).toBe("custom");
  });
});

it("lays out branches in columns without overlap", () => {
  for (const { definition } of demoWorkflows) {
    const places = autoLayout(definition);
    expect(new Set([...places.values()].map((p) => `${p.x},${p.y}`)).size).toBe(definition.nodes.length);
    for (const e of definition.edges) expect(places.get(e.target)!.x).toBeGreaterThan(places.get(e.source)!.x);
  }
});

it("suggests only data that exists by then, with examples from a real run", () => {
  const { definition } = demoWorkflows[0]!;
  const found = suggestionsFor(definition, "is_hot", { form: { body: { email: "ratna@example.com" } } }, ["KEY"]);
  expect(found.map((s) => s.value)).toEqual(["qualify.output.category", "qualify.output.score", "qualify.output.summary", "form.output.body", "form.output.query", "form.output.body.email", "secrets.KEY"]);
  expect(found.find((s) => s.value.endsWith("email"))?.example).toBe("ratna@example.com");
});

it("gives new steps the first free id", () => {
  expect(newNode("AI_TRANSFORM", { x: 0, y: 0 }, ["ai_1", "ai_3"]).id).toBe("ai_2");
});

describe("sample data for a first test", () => {
  const reading = (text: string): WorkflowDefinition => ({
    nodes: [{ ...newNode("WEBHOOK_TRIGGER", { x: 0, y: 0 }, []), id: "in" }, { ...newNode("SEND_EMAIL", { x: 1, y: 0 }, []), id: "out", data: { label: "x", to: "a@example.com", subject: "x", body: text } }] as WorkflowDefinition["nodes"],
    edges: [],
  });

  it("has every field the examples read, with a number where one is compared", () => {
    expect(sampleBody(demoWorkflows[2]!.definition)).toEqual({ order_id: "A-1001", email: "ani@example.com", amount: 150_000 });
    expect(Object.keys(sampleBody(demoWorkflows[0]!.definition) as object).toSorted()).toEqual(["company", "email", "message", "name"]);
  });

  it("builds nested data in any order, and falls back to a plain form", () => {
    expect(sampleBody(reading("{{in.output.body.buyer}} {{in.output.body.buyer.email}} {{in.output.body.buyer}}"))).toEqual({ buyer: { email: "ani@example.com" } });
    expect(Object.keys(sampleBody(reading("{{in.output.body}} {{in.output.query.x}} {{out.output.body.y}}")) as object)).toEqual(["nama", "email", "pesan"]);
    sampleBody(reading("{{in.output.body.__proto__.polluted}}"));
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});
