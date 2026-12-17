import type { WorkflowDefinition, WorkflowEdge } from "./definition";

type Graph = { nodes: { id: string }[]; edges: Pick<WorkflowEdge, "source" | "target">[] };

/**
 * Finds a circle with a depth-first search and returns the ids along it, or null.
 * A node is "open" while the search is still inside it. Reaching an open node again means the path leads back to itself.
 */
export function findCycle({ nodes, edges }: Graph): string[] | null {
  const state = new Map<string, "open" | "done">();
  const path: string[] = [];

  const visit = (id: string): string[] | null => {
    if (state.get(id) === "done") return null;
    if (state.get(id) === "open") return path.slice(path.indexOf(id));
    state.set(id, "open");
    path.push(id);
    for (const edge of edges) {
      const cycle = edge.source === id ? visit(edge.target) : null;
      if (cycle) return cycle;
    }
    path.pop();
    state.set(id, "done");
    return null;
  };

  for (const { id } of nodes) {
    const cycle = visit(id);
    if (cycle) return cycle;
  }
  return null;
}

function walk(start: string, next: (id: string) => string[]): Set<string> {
  const seen = new Set<string>();
  const queue = next(start);
  while (queue.length) {
    const id = queue.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    queue.push(...next(id));
  }
  return seen;
}

/** Every step that runs before this one. Only their output can be used here. */
export const ancestors = ({ edges }: Graph, id: string) => walk(id, (n) => edges.filter((e) => e.target === n).map((e) => e.source));
export const descendants = ({ edges }: Graph, id: string) => walk(id, (n) => edges.filter((e) => e.source === n).map((e) => e.target));

/** An order in which every step comes after all the steps that lead to it (Kahn's algorithm). */
export function topologicalOrder({ nodes, edges }: Graph): string[] {
  const waiting = new Map(nodes.map((n) => [n.id, edges.filter((e) => e.target === n.id).length]));
  const ready = nodes.filter((n) => waiting.get(n.id) === 0).map((n) => n.id);
  // `ready` grows while it is read: finishing a step may free the next one.
  for (const id of ready) {
    for (const e of edges) {
      if (e.source !== id) continue;
      const left = waiting.get(e.target)! - 1;
      waiting.set(e.target, left);
      if (left === 0) ready.push(e.target);
    }
  }
  if (ready.length !== nodes.length) throw new Error("The graph has a cycle");
  return ready;
}

/** Distance of each node from the start, counted along the longest route. */
export function depths({ nodes, edges }: Graph): Map<string, number> {
  const depth = new Map(nodes.map((n) => [n.id, 0]));
  // The longest path has at most nodes - 1 edges, so this ends even for a circular graph.
  for (let pass = 1; pass < nodes.length; pass++) {
    for (const e of edges) depth.set(e.target, Math.max(depth.get(e.target) ?? 0, Math.min(pass, (depth.get(e.source) ?? 0) + 1)));
  }
  return depth;
}

export const COLUMN = 220;
export const ROW = 130;

/** Puts every step in the column of its distance from the trigger. The "no" branch of a condition drops one row. */
export function autoLayout(definition: WorkflowDefinition): Map<string, { x: number; y: number }> {
  const depth = depths(definition);
  const row = new Map<string, number>();
  const columns = Map.groupBy(definition.nodes, (n) => depth.get(n.id) ?? 0);

  for (const column of [...columns.keys()].toSorted((a, b) => a - b)) {
    const wanted = columns.get(column)!.map((n) => {
      const rows = definition.edges.filter((e) => e.target === n.id).map((e) => (row.get(e.source) ?? 0) + (e.sourceHandle === "false" ? 1 : 0));
      return { id: n.id, row: rows.length ? Math.max(...rows) : 0 };
    });
    let free = -Infinity;
    for (const n of wanted.toSorted((a, b) => a.row - b.row)) {
      free = Math.max(free, n.row);
      row.set(n.id, free);
      free += 1;
    }
  }
  return new Map(definition.nodes.map((n) => [n.id, { x: (depth.get(n.id) ?? 0) * COLUMN, y: (row.get(n.id) ?? 0) * ROW }]));
}
