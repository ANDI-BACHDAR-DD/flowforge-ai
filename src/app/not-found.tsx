import Link from "next/link";
import { Logo } from "@/components/logo";

export default function NotFound() {
  return <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6"><Logo /><h1 className="mt-20 text-4xl font-semibold">Halaman ini tidak ada</h1><p className="mt-3 text-xl text-muted">Tautannya mungkin salah, atau isinya sudah dihapus.</p><p className="mt-6"><Link href="/" className="font-medium underline underline-offset-4">Ke halaman depan</Link></p></main>;
}
