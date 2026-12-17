import Link from "next/link";
import { DemoButton } from "@/components/auth-forms";
import { LandingDemo } from "@/components/landing-demo";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { landingExample } from "@/lib/demo/data";

const steps = [
  ["Ada yang memicu", "Form di situsmu mengirim data ke alamat webhook, atau jadwal harian tiba waktunya."],
  ["Langkahnya berjalan", "AI membaca isinya, cabang jika/maka memilih jalur, lalu pesan dikirim ke Slack, email, atau API lain."],
  ["Jejaknya tersimpan", "Setiap langkah mencatat data masuk, data keluar, dan lamanya. Kalau gagal, terlihat persis di langkah mana."],
];

const safeguards = [
  ["Terkunci per ruang kerja", "Aturan akses dijalankan oleh PostgreSQL sendiri lewat row-level security, jadi kueri yang lupa menyaring pun tidak bisa membaca data tim lain."],
  ["Kredensial terenkripsi", "Kunci API disimpan dengan AES-256-GCM dan terikat pada ruang kerja serta namanya. Halaman web tidak punya izin membacanya kembali."],
  ["Riwayat tidak berubah", "Setiap eksekusi menyimpan salinan jalurnya. Mengubah workflow hari ini tidak mengubah catatan kemarin."],
];

export default function HomePage() {
  return (
    <>
      <header className="on-ink bg-ink text-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
          <Logo />
          <nav aria-label="Utama" className="-mr-3.5 flex">
            <Button asChild variant="ghost" size="sm" className="hover:bg-ink-soft"><a href="#tentang">Tentang</a></Button>
            <Button asChild variant="ghost" size="sm" className="hover:bg-ink-soft"><Link href="/login">Masuk</Link></Button>
          </nav>
        </div>
      </header>
      <main>
        <section className="panel-tiles border-b">
          <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-20">
            <h1 className="max-w-4xl text-4xl leading-[1.08] font-bold sm:text-6xl">Pasang jalurnya sekali, biarkan pekerjaannya berjalan sendiri</h1>
            <p className="mt-5 max-w-2xl text-xl text-muted">FlowForge menyambungkan webhook, AI, cabang logika, dan email menjadi satu alur kerja yang setiap langkahnya bisa diperiksa.</p>
            <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-3">
              <DemoButton size="lg" />
              <p className="max-w-sm text-muted">Proyek ini dibangun bertahap. Editor, webhook, AI, dan uji langsung sudah bisa dicoba. Jadwal otomatis dan jalankan ulang menyusul.</p>
            </div>
            <div className="mt-12"><LandingDemo {...landingExample} /></div>
          </div>
        </section>

        <section className="bg-paper">
          <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
            <h2 className="text-3xl font-bold sm:text-4xl">Dari pesan masuk sampai jejaknya</h2>
            <ol className="mt-10 grid gap-x-10 gap-y-8 md:grid-cols-3">
              {steps.map(([title, text], i) => (
                <li key={title} className="border-t-[7px] border-ink pt-5">
                  <h3 className="text-xl font-semibold">{i + 1}. {title}</h3>
                  <p className="mt-2 text-lg text-muted">{text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="on-ink bg-ink text-white">
          <div className="mx-auto grid max-w-6xl gap-x-16 gap-y-10 px-4 py-20 sm:px-6 lg:grid-cols-[1fr_1.5fr]">
            <h2 className="text-3xl font-bold sm:text-4xl">Dibuat untuk menyimpan hal yang tidak boleh bocor</h2>
            <dl className="space-y-7">
              {safeguards.map(([title, text]) => (
                <div key={title}><dt className="text-xl font-semibold">{title}</dt><dd className="mt-1 text-lg text-[#c3cfe0]">{text}</dd></div>
              ))}
            </dl>
          </div>
        </section>

        <section id="tentang" className="scroll-mt-6 bg-paper">
          <div className="mx-auto grid max-w-6xl gap-x-16 gap-y-8 px-4 py-20 sm:px-6 lg:grid-cols-[1fr_1.5fr]">
            <div>
              <h2 className="text-lg text-muted">Tentang pembuat</h2>
              <p className="mt-1 text-3xl font-bold sm:text-4xl">ANDI BACHDAR DD</p>
              <p className="mt-2 text-lg text-muted">Back end developer, Yogyakarta</p>
            </div>
            <div className="space-y-4 text-lg leading-relaxed">
              <p>Saya mahasiswa Magister Teknologi Informasi di Universitas Gadjah Mada. Sebelumnya saya membangun API dan basis data sebagai back end developer freelance di PT Stechoq Robotika Indonesia.</p>
              <p>FlowForge adalah proyek portofolio saya tentang struktur graf, pekerjaan asinkron, dan penyimpanan kredensial yang aman.</p>
              <div className="flex flex-wrap gap-3 pt-2">
                <Button asChild><a href="https://www.linkedin.com/in/andi-bachdar-dd-62084a380" target="_blank" rel="me noopener noreferrer">Profil LinkedIn</a></Button>
                <Button asChild variant="outline"><a href="https://github.com/ANDI-BACHDAR-DD" target="_blank" rel="me noopener noreferrer">Profil GitHub</a></Button>
              </div>
            </div>
          </div>
        </section>
      </main>
      <footer className="border-t bg-paper">
        <p className="mx-auto max-w-6xl px-4 py-6 text-muted sm:px-6">Proyek portofolio oleh Andi Bachdar DD. Semua orang dan perusahaan di demo fiktif.</p>
      </footer>
    </>
  );
}
