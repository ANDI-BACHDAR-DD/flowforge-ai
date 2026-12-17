import type { Connection, Edge, EdgeChangeset, Node, NodeChangeset } from "@xyflow/react";
import { createContext, useContext } from "react";
import { createStore, useStore, type StoreApi } from "zustand";
import { isTrigger, type NodeOf, type NodeType, type WorkflowDefinition, type WorkflowNode } from "@/lib/workflow/definition";
import { autoLayout, COLUMN, descendants, ROW } from "@/lib/workflow/graph";
import { emptyData, newNode, nodeNames } from "@/lib/workflow/nodes";

export type FlowNode = { [T in NodeType]: Node<NodeOf<T>["data"], T> }[NodeType];
export type FlowEdge = Edge<Record<string, never>, "track">;
type Graph = { nodes: FlowNode[]; edges: FlowEdge[] };
export type Branch = "true" | "false";

const MAX_HISTORY = 100;

export type EditorState = Graph & {
  name: string;
  description: string;
  past: Graph[];
  future: Graph[];
  /** What the latest history entry was for, so typing one word is one undo step instead of five. */
  tag: string | null;
  setDetails: (details: { name?: string; description?: string }) => void;
  changeNodes: (changes: NodeChangeset<FlowNode>) => void;
  changeEdges: (changes: EdgeChangeset<FlowEdge>) => void;
  /** Remembers the current graph. Called just before something changes it. */
  remember: (tag?: string) => void;
  select: (id: string | null) => void;
  editNode: (id: string, field: string, data: Partial<WorkflowNode["data"]>) => void;
  setTrigger: (type: "WEBHOOK_TRIGGER" | "CRON_TRIGGER") => void;
  add: (type: NodeType, position?: { x: number; y: number }) => void;
  connect: (connection: Pick<Connection, "source" | "target" | "sourceHandle">) => void;
  removeNode: (id: string) => void;
  removeEdge: (id: string) => void;
  tidy: () => void;
  undo: () => void;
  redo: () => void;
};

const toFlowNode = (node: WorkflowNode) =>
  ({ ...node, ariaLabel: `${nodeNames[node.type]}: ${node.data.label}`, deletable: !isTrigger(node.type) }) as FlowNode;

const toFlowEdge = (source: string, target: string, branch?: Branch): FlowEdge => ({
  id: crypto.randomUUID(), type: "track", source, target, ...(branch && { sourceHandle: branch }),
});

/** Drops everything the canvas adds for itself, such as measurements and the selection. */
export const toDefinition = ({ nodes, edges }: Graph): WorkflowDefinition => ({
  nodes: nodes.map(({ id, type, position, data }) => ({ id, type, data, position: { x: Math.round(position.x), y: Math.round(position.y) } }) as WorkflowNode),
  edges: edges.map(({ id, source, target, sourceHandle }) => ({ id, source, target, ...(sourceHandle && { sourceHandle: sourceHandle as Branch }) })),
});

export function createEditorStore(workflow: { name: string; description: string; definition: WorkflowDefinition }) {
  return createStore<EditorState>()((set, get) => {
    const selectOnly = (nodes: FlowNode[], id: string | null) => nodes.map((n) => ((n.selected ?? false) === (n.id === id) ? n : { ...n, selected: n.id === id }));
    const travel = (from: "past" | "future", to: "past" | "future") => {
      const { nodes, edges, ...state } = get();
      const target = state[from].at(-1);
      if (target) set({ ...target, [from]: state[from].slice(0, -1), [to]: [...state[to], { nodes, edges }], tag: null });
    };

    return {
      name: workflow.name,
      description: workflow.description,
      nodes: workflow.definition.nodes.map(toFlowNode),
      edges: workflow.definition.edges.map((e): FlowEdge => ({ ...e, type: "track" })),
      past: [],
      future: [],
      tag: null,

      setDetails: (details) => set(details),
      changeNodes: (changes) => set({ nodes: changes.applyTo(get().nodes) }),
      changeEdges: (changes) => set({ edges: changes.applyTo(get().edges) }),

      remember: (tag) => {
        const { nodes, edges, past, tag: previous } = get();
        if (tag && tag === previous) return;
        set({ past: [...past, { nodes, edges }].slice(-MAX_HISTORY), future: [], tag: tag ?? null });
      },

      select: (id) => set({ nodes: selectOnly(get().nodes, id), edges: get().edges.map((e) => (e.selected ? { ...e, selected: false } : e)) }),

      editNode: (id, field, data) => {
        get().remember(`${id}.${field}`);
        set({ nodes: get().nodes.map((n) => (n.id === id ? toFlowNode({ ...n, data: { ...n.data, ...data } } as WorkflowNode) : n)) });
      },

      setTrigger: (type) => {
        get().remember();
        set({
          nodes: get().nodes.map((n) => {
            if (!isTrigger(n.type) || n.type === type) return n;
            // The id stays, so templates that use the trigger keep working. A name the person chose stays too.
            const label = n.data.label === emptyData[n.type].label ? emptyData[type].label : n.data.label;
            return toFlowNode({ ...n, type, data: { ...emptyData[type], label } } as WorkflowNode);
          }),
        });
      },

      // Dropped on the canvas: exactly there, unconnected. Pressed in the list: straight after the selected step.
      add: (type, position) => {
        get().remember();
        const { nodes, edges } = get();
        const ids = nodes.map((n) => n.id);
        const after = position ? undefined : nodes.find((n) => n.selected);
        const outgoing = after ? edges.filter((e) => e.source === after.id) : [];
        const create = (at: { x: number; y: number }) => toFlowNode(newNode(type, at, ids));
        const finish = (node: FlowNode, others: FlowNode[], newEdges: FlowEdge[]) => set({ nodes: [...selectOnly(others, null), { ...node, selected: true }], edges: newEdges });

        if (!after) {
          return finish(create(position ?? { x: Math.max(...nodes.map((n) => n.position.x)) + COLUMN, y: 0 }), nodes, edges);
        }
        const { x, y } = after.position;
        if (after.type === "IF_ELSE") {
          const branch = (["true", "false"] as const).find((b) => !outgoing.some((e) => e.sourceHandle === b));
          const node = create({ x: x + COLUMN, y: branch === "true" ? y : y + ROW });
          return finish(node, nodes, branch ? [...edges, toFlowEdge(after.id, node.id, branch)] : edges);
        }
        const node = create({ x: x + COLUMN, y });
        if (!outgoing.length) return finish(node, nodes, [...edges, toFlowEdge(after.id, node.id)]);
        // Something already follows: the new step goes in between, and everything behind it makes room.
        const later = descendants({ nodes, edges }, after.id);
        return finish(
          node,
          nodes.map((n) => (later.has(n.id) ? { ...n, position: { ...n.position, x: n.position.x + COLUMN } } : n)),
          [...edges.map((e) => (e.source === after.id ? { ...toFlowEdge(node.id, e.target, type === "IF_ELSE" ? "true" : undefined), id: e.id } : e)), toFlowEdge(after.id, node.id)],
        );
      },

      connect: ({ source, target, sourceHandle }) => {
        get().remember();
        set({ edges: [...get().edges, toFlowEdge(source, target, (sourceHandle as Branch | null) ?? undefined)] });
      },
      removeNode: (id) => {
        get().remember();
        set({ nodes: get().nodes.filter((n) => n.id !== id), edges: get().edges.filter((e) => e.source !== id && e.target !== id) });
      },
      removeEdge: (id) => {
        get().remember();
        set({ edges: get().edges.filter((e) => e.id !== id) });
      },
      tidy: () => {
        get().remember();
        const places = autoLayout(toDefinition(get()));
        set({ nodes: get().nodes.map((n) => ({ ...n, position: places.get(n.id)! })) });
      },
      undo: () => travel("past", "future"),
      redo: () => travel("future", "past"),
    };
  });
}

export const EditorContext = createContext<StoreApi<EditorState> | null>(null);

export function useEditorStore(): StoreApi<EditorState> {
  const store = useContext(EditorContext);
  if (!store) throw new Error("This component belongs inside the editor");
  return store;
}
export const useEditor = <T>(selector: (state: EditorState) => T): T => useStore(useEditorStore(), selector);
