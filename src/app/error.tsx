"use client";

import { Button } from "@/components/ui/button";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return <main className="mx-auto max-w-3xl px-4 py-24 sm:px-6"><h1 className="text-4xl font-semibold">Halaman gagal dimuat</h1><p className="mt-3 text-xl text-muted">Datamu aman. Coba muat lagi, dan kalau masih gagal tunggu beberapa menit.</p><Button className="mt-6" onClick={reset}>Muat lagi</Button></main>;
}
