import type { Metadata } from "next";
import type { ReactNode } from "react";
import { logout } from "@/app/auth/actions";
import { AppNav } from "@/components/app-nav";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { ResetDemo, WorkspaceSwitcher } from "@/components/workspace";
import { requireWorkspace } from "@/lib/auth";

export const metadata: Metadata = { robots: { index: false } };

export default async function AppLayout({ children }: { children: ReactNode }) {
  const { workspace, workspaces } = await requireWorkspace();
  return (
    <div className="min-h-dvh">
      <header className="on-ink bg-ink text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 px-4 pt-3 sm:px-6 sm:pt-0">
          <Logo href="/workflows" />
          <AppNav />
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden sm:block"><WorkspaceSwitcher current={workspace.id} workspaces={workspaces.map(({ id, name }) => ({ id, name }))} /></span>
            <form action={logout}><Button variant="ghost" size="sm" className="-mr-3 hover:bg-ink-soft">Keluar</Button></form>
          </div>
        </div>
      </header>
      {workspace.isDemo && (
        <div className="border-b bg-paper">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-2 text-sm sm:px-6">
            <p>Ruang kerja demo dipakai bersama pengunjung lain. Isinya fiktif dan kembali ke awal secara berkala.</p>
            <ResetDemo />
          </div>
        </div>
      )}
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">{children}</main>
    </div>
  );
}
