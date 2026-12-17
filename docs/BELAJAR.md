# Panduan belajar

Baca satu bagian, buka filenya, lalu coba jawab pertanyaannya tanpa melihat teks ini.

## Fase 1

### 1. Pemisahan data antar ruang kerja
File: `supabase/migrations/0002_security.sql`, `src/lib/db/client.ts`

Setiap kueri atas nama pengguna berjalan di dalam `asUser`. Fungsi ini menyimpan id pengguna di transaksi, lalu pindah ke role `flowforge_member`. PostgreSQL kemudian menyaring baris dengan policy, bukan kode aplikasi.

- Kenapa pengaturannya harus berlaku untuk satu transaksi saja? Petunjuk: satu koneksi dipakai bergantian oleh banyak pengguna.
- Kenapa `is_member` memakai `security definer`? Petunjuk: policy di `workspace_members` memanggil fungsi yang membaca `workspace_members`.
- Coba hapus `where` di `listSecrets`, lalu jalankan tes. Apa yang terjadi, dan kenapa?

### 2. Enkripsi kredensial
File: `src/lib/crypto.ts`, `test/crypto.test.ts`

Formatnya `iv:authTag:ciphertext`. IV dibuat acak setiap kali, auth tag membuktikan isinya tidak diubah.

- Kenapa nilai yang sama menghasilkan teks terenkripsi yang berbeda?
- Apa gunanya `setAAD` dengan id ruang kerja dan nama kredensial? Petunjuk: bayangkan orang menyalin baris ke ruang kerja lain.
- Apa akibatnya kalau `ENCRYPTION_MASTER_KEY` hilang?

### 3. Mencegah data yang salah di database
File: `supabase/migrations/0001_schema.sql`

- Kenapa `execution_runs` merujuk `(workflow_id, workspace_id)`, bukan hanya `workflow_id`?
- Kenapa setiap eksekusi menyimpan salinan `definition`?
- Untuk apa `unique (run_id, node_id)`? Petunjuk: antrean bisa mengirim tugas yang sama dua kali.

### 4. Demo yang dipakai bersama
File: `src/lib/demo/reset.ts`

- Tiga orang membuka demo bersamaan. Kenapa data hanya dibuat sekali? Petunjuk: `for update`.
- Kenapa pengunjung demo tidak boleh menyimpan kunci API sungguhan?

## Fase 2

### 5. Mencari putaran di graf
File: `src/lib/workflow/graph.ts`, `test/workflow.test.ts`

`findCycle` memakai depth-first search. Setiap langkah punya status: belum dikunjungi, `open` (masih di jalur yang sedang ditelusuri), atau `done`.

- Kenapa bertemu langkah `open` berarti ada putaran, tetapi bertemu langkah `done` tidak? Petunjuk: gambar dua cabang yang bertemu lagi di satu langkah.
- Berapa kali setiap langkah dikunjungi? Apa yang terjadi pada graf yang lebar kalau status `done` dihapus?
- Coba gambar `a>b b>c c>d d>b` di kertas, lalu tulis isi `path` di setiap langkah.

### 6. Pemeriksaan di browser dan di server
File: `src/lib/workflow/validate.ts`, `src/lib/workflows.ts`

- Editor sudah menolak putaran. Kenapa `saveWorkflow` memeriksanya lagi?
- Kenapa workflow yang belum lengkap boleh disimpan, tetapi tidak boleh diaktifkan?

### 7. Kondisi tanpa `eval`
File: `src/lib/workflow/expression.ts`

Teks dipecah menjadi token, lalu setiap fungsi membaca satu tingkat: `or`, `and`, `not`, `compare`, `value`.

- Apa yang bisa dilakukan orang jahat kalau kondisi dijalankan dengan `eval()` di server?
- Kenapa `&&` dibaca lebih dalam daripada `||`? Petunjuk: lihat siapa memanggil siapa.
- Untuk apa `MAX_DEPTH`?

### 8. Dua orang menyimpan bersamaan
File: `saveWorkflow` di `src/lib/workflows.ts`

- Apa fungsi `version` di bagian `where`? Teknik ini disebut optimistic locking.
- Kenapa versinya dikirim sebagai teks, bukan `Date`? Petunjuk: PostgreSQL menyimpan mikrodetik.

### 9. Urungkan dan ulangi
File: `src/components/editor/store.ts`

- `past` dan `future` berisi salinan graf. Kenapa `future` dikosongkan setiap ada perubahan baru?
- Untuk apa `tag` di `remember`? Coba ketik satu kata di nama langkah, lalu tekan urungkan sekali.

## Fase 3

### 10. Kenapa ada antrean
File: `src/app/api/webhooks/[webhookToken]/route.ts`, `src/lib/engine/queue.ts`

Webhook hanya menyimpan data, menaruh pesan di antrean, lalu membalas 202.

- Apa yang dialami pengirim kalau workflow langsung dijalankan sebelum membalas, padahal AI butuh 20 detik?
- Bagaimana worker tahu pesannya benar-benar dari QStash? Petunjuk: `isFromQueue` memeriksa tanda tangan, isi, dan alamat.

### 11. Aman diulang (idempoten)
File: `executeRun` di `src/lib/engine/run.ts`, `test/engine.test.ts`

- Dua worker menerima pesan yang sama bersamaan. Kenapa hanya satu yang bekerja? Petunjuk: baca bagian `where` di `update` pertama.
- Server mati setelah langkah ketiga. Dari mana worker berikutnya tahu harus mulai dari langkah keempat?
- Kenapa masa berlaku `LEASE` harus lebih panjang daripada `maxDuration`?
- Kapan sebuah email bisa terkirim dua kali, dan apa gunanya `Idempotency-Key`?

### 12. Urutan topologis
File: `topologicalOrder` di `src/lib/workflow/graph.ts`

- Jalankan algoritma Kahn di kertas untuk workflow "Webhook Data Validator".
- Kenapa langkah "Laporkan data janggal" hanya berjalan sekali, padahal ada dua jalur ke sana?

### 13. Percobaan ulang
File: `withRetry` di `src/lib/engine/errors.ts`

- Kenapa 503 dicoba lagi, tetapi 404 tidak?
- Kenapa jedanya makin panjang, dan kenapa ditambah angka acak?

### 14. SSRF
File: `src/lib/engine/safe-fetch.ts`

- Apa yang ada di `169.254.169.254` pada server cloud, dan kenapa berbahaya?
- Kenapa memeriksa nama domain saja tidak cukup? Petunjuk: siapa pun bisa membuat domain yang mengarah ke `127.0.0.1`.
- Kenapa setiap pengalihan harus diperiksa lagi?

### 15. Jawaban AI yang bentuknya benar tetapi isinya salah
File: `askAi` di `src/lib/engine/ai.ts`, `TASK` di `src/lib/demo/data.ts`

Saat diuji dengan Gemini sungguhan, "HOT" ditaruh di `score`, bukan di `category`. Semua langkah berstatus berhasil, tetapi prospek panas masuk cabang "tidak".

- Skema JSON menjamin apa, dan tidak menjamin apa?
- Kenapa tes dengan AI tiruan tidak bisa menemukan kesalahan ini?
- Bagaimana kamu mengetahuinya kalau terjadi pada pengguna? Petunjuk: lihat data keluar setiap langkah.

### 16. Mengisi template
File: `src/lib/engine/render.ts`

- Pelanggan menulis namanya `"}, "admin": true, "x": {"`. Apa yang terjadi di `renderJson`?
- Kenapa hasil template tidak diproses sebagai template lagi? Petunjuk: bayangkan pelanggan menulis `{{secrets.CRM_API_TOKEN}}` di formulir.

## Fase 4

### 17. Jadwal yang selalu cocok dengan isi database
File: `src/lib/engine/schedule.ts`, `test/schedule.test.ts`

`syncSchedule` tidak mencatat "apa yang baru berubah". Ia membaca keadaan sekarang, lalu menyamakan QStash dengan keadaan itu.

- Kenapa cara ini lebih aman kalau fungsi yang sama dipanggil dua kali?
- QStash menolak jadwal, tetapi perubahan sudah tersimpan. Kenapa workflow dinonaktifkan, bukan dibiarkan aktif?
- Penghapusan jadwal gagal karena internet putus. Siapa yang membereskannya nanti? Petunjuk: baca `route.ts` di `src/app/api/engine/cron`.

### 18. Satu pesan, satu eksekusi
File: `runIdFor` di `src/lib/engine/schedule.ts`, `createRun` di `src/lib/engine/run.ts`

- QStash mengirim pesan yang sama dua kali. Kenapa eksekusinya tetap satu? Petunjuk: hash dari masukan yang sama selalu sama, dan `id` adalah primary key.
- Kenapa `randomUUID()` tidak bisa dipakai di sini?

### 19. Halaman riwayat dengan kursor
File: `listRuns` di `src/lib/runs.ts`, `supabase/migrations/0005_history.sql`

- Kamu membuka halaman 2 dengan `OFFSET 25`, lalu 3 eksekusi baru masuk. Baris apa yang muncul dua kali?
- Kenapa kursornya berisi waktu dan id, bukan waktu saja?
- Kenapa urutan kolom di indeks harus sama dengan urutan di kueri?

### 20. Jalankan ulang
File: `getReplay` di `src/lib/runs.ts`, `src/app/(app)/runs/actions.ts`

- Kenapa ulangan dibuat sebagai eksekusi baru, bukan menimpa yang lama?
- Datanya dari eksekusi lama, tetapi isi workflow-nya yang terbaru. Kapan pilihan ini membantu, dan kapan bisa membingungkan?

### 21. Pemeriksaan otomatis
File: `.github/workflows/ci.yml`

- Kenapa tes memakai PostgreSQL sungguhan, bukan tiruan? Petunjuk: di mana aturan row-level security dijalankan?
- Apa bedanya `npm ci` dengan `npm install`?
