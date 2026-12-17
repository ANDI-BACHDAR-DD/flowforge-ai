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
