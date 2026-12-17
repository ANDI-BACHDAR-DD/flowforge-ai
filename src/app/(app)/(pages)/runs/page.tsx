import type { Metadata } from "next";
import Link from "next/link";
import { HistoryFilterForm } from "@/components/history-filters";
import { ReplayButton } from "@/components/replay-button";
import { StatusMark } from "@/components/run-steps";
import { statusWords, triggerWords } from "@/components/run-words";
import { Button } from "@/components/ui/button";
import { requireWorkspace } from "@/lib/auth";
import { historyFilters, listRuns, listWorkflowNames, type HistoryRow } from "@/lib/runs";
import { formatDateTime, formatMs } from "@/lib/utils";

export const metadata: Metadata = { title: "Riwayat" };

export default async function RunsPage({ searchParams }: PageProps<"/runs">) {
  const { user, workspace } = await requireWorkspace();
  const filters = historyFilters.parse(await searchParams);
  const [{ rows, next }, workflows] = await Promise.all([listRuns(user.id, workspace.id, filters), listWorkflowNames(user.id, workspace.id)]);
  const { before, ...chosen } = filters;
  const address = (extra: Record<string, string>) => `/runs?${new URLSearchParams({ ...JSON.parse(JSON.stringify(chosen)), ...extra })}`;
  const filtered = Object.values(chosen).some(Boolean);

  return (
    <>
      <h1 className="text-3xl font-bold">Riwayat eksekusi</h1>
      <HistoryFilterForm key={JSON.stringify(chosen)} workflows={workflows} filters={chosen} />
      {rows.length ? (
        <div className="mt-5 overflow-hidden rounded-lg bg-paper">
          <table className="block w-full text-left md:table">
            <thead className="hidden border-b text-sm text-muted md:table-header-group">
              <tr>{["Hasil", "Workflow", "Pemicu", "Mulai", "Lama"].map((h) => <th key={h} scope="col" className="px-5 py-3 font-medium nth-5:text-right">{h}</th>)}<th scope="col"><span className="sr-only">Tindakan</span></th></tr>
            </thead>
            <tbody className="block divide-y md:table-row-group">{rows.map((run) => <Row key={run.id} run={run} />)}</tbody>
          </table>
        </div>
      ) : (
        <div className="panel-tiles mt-5 rounded-lg border px-6 py-12">
          <h2 className="text-xl font-semibold">{filtered ? "Tidak ada eksekusi yang cocok" : before ? "Tidak ada eksekusi yang lebih lama" : "Belum ada eksekusi"}</h2>
          <p className="mt-1 mb-5 max-w-xl text-muted">{filtered ? "Longgarkan saringannya untuk melihat eksekusi lain." : "Kirim data ke alamat webhook, atau jalankan workflow lewat tombol Uji di editor."}</p>
          <Button asChild variant="outline"><Link href={filtered || before ? "/runs" : "/workflows"}>{filtered || before ? "Tampilkan semua" : "Buka daftar workflow"}</Link></Button>
        </div>
      )}
      {(before || next) && (
        <nav aria-label="Halaman riwayat" className="mt-5 flex flex-wrap gap-3">
          {before && <Button asChild variant="outline"><Link href={address({})}>Ke yang terbaru</Link></Button>}
          {next && <Button asChild variant="outline"><Link href={address({ before: next })}>Lebih lama</Link></Button>}
        </nav>
      )}
    </>
  );
}

function Row({ run: { id, workflowName, status, trigger, error, failedAt, at, durationMs } }: { run: HistoryRow }) {
  return (
    <tr className="relative block px-4 py-4 hover:bg-[#f6f8fa] md:table-row md:p-0">
      <td className="flex items-center gap-2.5 font-medium md:table-cell md:w-36 md:px-5 md:py-3.5 md:align-top">
        <span className="flex items-center gap-2.5"><StatusMark status={status} /><span aria-hidden>{statusWords[status]}</span></span>
      </td>
      <td className="block max-w-md pt-2 md:table-cell md:px-5 md:py-3.5 md:align-top">
        {/* The link covers the whole row, so a click anywhere opens the run. */}
        <Link href={`/runs/${id}`} className="font-semibold after:absolute after:inset-0 hover:underline hover:underline-offset-4">{workflowName}</Link>
        {error && <p className="text-sm text-muted">{failedAt && <span className="font-medium text-fail">{failedAt}: </span>}{error}</p>}
      </td>
      <td className="inline pt-1 text-muted after:content-[',_'] md:table-cell md:px-5 md:py-3.5 md:align-top md:whitespace-nowrap md:text-ink md:after:content-none">{triggerWords[trigger]}</td>
      <td className="inline text-muted md:table-cell md:px-5 md:py-3.5 md:align-top md:whitespace-nowrap md:text-ink"><time dateTime={at.toISOString()}>{formatDateTime(at)}</time></td>
      <td className="inline text-muted before:content-[',_'] md:table-cell md:px-5 md:py-3.5 md:text-right md:align-top md:whitespace-nowrap md:text-ink md:before:content-none">{durationMs === null ? "belum selesai" : formatMs(durationMs)}</td>
      <td className="block md:table-cell md:w-48 md:px-5 md:py-2.5 md:text-right md:align-top">
        {status === "FAILED" && <div className="relative z-10 mt-3 inline-block md:mt-0"><ReplayButton runId={id} small label={`Jalankan ulang ${workflowName}, ${formatDateTime(at)}`} /></div>}
      </td>
    </tr>
  );
}
