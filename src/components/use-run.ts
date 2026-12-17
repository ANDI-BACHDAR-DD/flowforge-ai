import { useQuery } from "@tanstack/react-query";
import type { ApiResult } from "@/lib/http";
import type { RunDetail } from "@/lib/runs";

async function get<T>(url: string): Promise<T> {
  const response = await fetch(url, { cache: "no-store" });
  const result = (await response.json()) as ApiResult<T>;
  if (!result.ok) throw new Error(result.error.message);
  return result.data;
}

const isOver = (run: RunDetail | undefined) => run?.status === "SUCCESS" || run?.status === "FAILED";

/** Asks for a run again until it is over. */
export const useRun = (runId: string | null, initial?: RunDetail) =>
  useQuery({
    queryKey: ["run", runId],
    queryFn: () => get<RunDetail>(`/api/runs/${runId}`),
    enabled: runId !== null && !isOver(initial),
    ...(initial && { initialData: initial }),
    refetchInterval: ({ state }) => (isOver(state.data) ? false : 700),
  });

/** Either a run that has started, or the moment the webhook began to wait for one. */
export type Test = { runId: string } | { since: string; until: number } | null;

/** Follows a test from "waiting for data" to the last step, by asking the server again until it is over. */
export function useTestRun(workflowId: string, test: Test) {
  const since = test && "since" in test ? test : null;
  const incoming = useQuery({
    queryKey: ["latest-run", workflowId, since?.since],
    queryFn: async () => ({ ...(await get<{ runId: string | null }>(`/api/workflows/${workflowId}/latest-run?after=${encodeURIComponent(since!.since)}`)), expired: Date.now() > since!.until }),
    enabled: since !== null,
    refetchInterval: ({ state }) => (state.data?.runId || state.data?.expired ? false : 1500),
  });
  const runId = test && "runId" in test ? test.runId : (incoming.data?.runId ?? null);
  const run = useRun(runId);
  return {
    run: runId ? run.data : undefined,
    phase: !test ? ("idle" as const) : runId ? (isOver(run.data) ? ("done" as const) : ("running" as const)) : incoming.data?.expired ? ("expired" as const) : ("waiting" as const),
    error: (incoming.error ?? run.error)?.message,
  };
}
