import { createContext, useContext } from "react";
import type { Json } from "@/lib/db/schema";
import type { RunDetail } from "@/lib/runs";
import type { WorkflowDefinition } from "@/lib/workflow/definition";
import type { Problem } from "@/lib/workflow/validate";

/** Facts derived from the current graph, worked out once for the whole editor. */
export type EditorInfo = {
  definition: WorkflowDefinition;
  problems: Problem[];
  /** Empty fields are only marked once someone tries to activate. Before that they are simply not filled in yet. */
  showEmpty: boolean;
  /** The test being watched, if any. */
  run: RunDetail | undefined;
  samples: Record<string, Json>;
  secretNames: string[];
  webhookUrl: string;
  isDemo: boolean;
  /** Shows a message above the canvas, or clears it. */
  notify: (message: string | null) => void;
};

export const InfoContext = createContext<EditorInfo | null>(null);

export function useInfo(): EditorInfo {
  const info = useContext(InfoContext);
  if (!info) throw new Error("This component belongs inside the editor");
  return info;
}
