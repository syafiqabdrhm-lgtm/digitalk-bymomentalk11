# Panduan Migrasi Hybrid Storage: Guest Submissions ke Cloudflare R2

Panduan ini telah diperbarui mengikuti keputusan arsitektur **hybrid** pada codebase **`main` (`3995f97`)**:

- **Pindah ke Cloudflare R2 (Privat + Presigned URL 180–300s + `aws4fetch`):**
  - `events/<event_id>/submissions/<submission_id>/photo.jpg` (maks. 10 MB)
  - `events/<event_id>/submissions/<submission_id>/audio.webm|m4a|mp3|ogg` (maks. 5 MB)
- **Tetap di Supabase Storage (`digitalk-media`, Privat):**
  - `events/<event_id>/cover/<cover_id>.<ext>` (Hero Cover admin)
  - `events/<event_id>/frames/<frame_id>.png` (Bingkai PNG 4:5 admin)
- **Tetap di PostgreSQL 17:**
  - Semua metadata acara, path string, nama tamu, ucapan/doa, status moderasi, RLS `aal2`, RPC, dan Auth/MFA TOTP.

> **Alasan desain hybrid:** file kenangan tamu (`submissions/`) adalah volume terbesar dan paling sering diunduh saat tamu membuka galeri & mengunduh album `.zip` (**\$0 biaya egress di R2**), sedangkan alur upload/editor admin (`hero-cover.js` dan `admin.js` untuk `cover/` & `frames/`) tidak perlu dirombak dan **tidak memerlukan migrasi skema database baru**.

> **Status akun Cloudflare saat ini (30 Des 2026):** plugin Cloudflare sudah memiliki izin R2, tetapi `GET /r2/buckets` masih mengembalikan kode **`10042` ("Please enable R2 through the Cloudflare Dashboard.")**. Aktifkan R2 di Dashboard terlebih dahulu sebelum uji coba langsung.

---

## 1. Arsitektur Hybrid

```mermaid
flowchart LR
  GUEST["Browser Tamu\n(capture.js / album.js)"]
  ADMIN["Browser Admin\n(hero-cover.js / admin.js)"]
  EF["Supabase Edge Functions\n(Deno v2 + aws4fetch)"]
  DB[("PostgreSQL 17\n(hanya path string)")]
  SB[("Supabase Storage\ndigitalk-media\ncover/ & frames/")]
  R2[("Cloudflare R2 Privat\n$0 egress\nsubmissions/photo & audio")]

  GUEST -->|"1. create-guest-upload"| EF
  EF -->|"2. Presigned PUT URL (R2)"| GUEST
  GUEST -->|"3. HTTP PUT + Content-Type"| R2
  GUEST -->|"4. submit-memory"| EF
  EF -->|"5. GET bytes (magic bytes)"| R2
  EF -->|"6. Simpan path"| DB

  ADMIN -->|"Upload cover/ & frames/"| SB
  EF -->|"Signed GET (cover/ & frames/)"| SB
  EF -->|"Presigned GET 180-300s (submissions/)"| R2
  EF -->|"cleanup-expired-events\n(pilah path)"| R2
  EF -->|"cleanup-expired-events\n(pilah path)"| SB
```

### Aturan Pemilahan Path (Satu Sumber Kebenaran)
Gunakan satu helper bersama di `supabase/functions/_shared/r2.ts`:

```ts
export function isSubmissionPath(path: string): boolean {
  return /^events\/[^/]+\/submissions\//i.test(String(path || '').trim());
}
```

- `true` → arahkan ke **Cloudflare R2**.
- `false` → arahkan ke **Supabase Storage (`digitalk-media`)**.

---

## 2. Daftar Lengkap File yang Berubah vs Tidak Disentuh

### A. File Baru (1 file)
| File | Tugas |
| :--- | :--- |
| `supabase/functions/_shared/r2.ts` | Helper tunggal `isSubmissionPath(path)` + adapter Cloudflare R2 berbasis `aws4fetch` (`createPresignedUploadUrl`, `createPresignedDownloadUrl`, `createPresignedDownloadUrls`, `downloadObjectBytes`, `deleteObjects`). |

### B. Backend Edge Functions (6 file diubah)
| File | Bagian yang Diubah | Yang Tetap di Supabase Storage |
| :--- | :--- | :--- |
| `supabase/functions/deno.json` *(+ `*/deno.json`)* | Tambahkan `"aws4fetch": "npm:aws4fetch@1.0.20"` *(verifikasi versi terbaru saat implementasi)*. | `@supabase/supabase-js@2.49.4` tetap dipakai. |
| `supabase/functions/create-guest-upload/index.ts` | Ganti `createSignedUploadUrl` foto & audio → `createPresignedUploadUrl` R2. Kembalikan `photo_upload_url` & `audio_upload_url` *(serta `upload_provider: 'r2'` bila membantu debugging)*. | Validasi event/frame, rate limit, `rpc_create_upload_intent` tetap sama. |
| `supabase/functions/submit-memory/index.ts` | Ganti `.download()` → `downloadObjectBytes()` R2 (cek ukuran & *magic bytes*) dan `.remove()` → `deleteObjects()` R2. | `rpc_commit_memory_submission`, idempotensi, & batas 10 MB / 5 MB tetap sama. |
| `supabase/functions/get-public-gallery/index.ts` | Pisahkan `mediaPaths` dengan `isSubmissionPath()`: **`submissions/`** → `createPresignedDownloadUrls()` R2 (`TTL 180s`), **`cover/` & `frames/`** → `createSignedUrls()` Supabase (`TTL 180s`). | Pengambilan data acara, bingkai, & filter galeri tetap sama. |
| `supabase/functions/admin-manage/index.ts` | Khusus action **`list_memories`**, **`moderate_memory` (`delete`)**, dan **`export_event`**: arahkan path `submissions/` ke R2 (`createPresignedDownloadUrls` / `deleteObjects`). | **`cover/` & `frames/` 100% tetap di Supabase Storage** (`create_cover_upload_url`, `confirm_cover`, `delete_cover`, `create_frame_upload_url`, `confirm_frame`, `update_frame_settings`, `delete_frame`). |
| `supabase/functions/_shared/cleanup.ts` & `cleanup-expired-events/index.ts` | Pisahkan `pathsToDelete` menjadi `r2Paths` (`isSubmissionPath`) dan `supabasePaths` (sisanya). **Hapus dari keduanya terlebih dahulu**; jika salah satu gagal, batalkan sebelum `rpc_finalize_cleanup` agar aman di-retry. | Jadwal `pg_cron` + `pg_net` + Vault tidak perlu diubah. |

### C. Frontend (Perubahan Sangat Minimal)
| File | Bagian yang Diubah |
| :--- | :--- |
| `digitalk_by_momentalk/js/app.js` | **Biarkan `uploadToSignedStorage()` utuh** (dipakai admin `cover/` & `frames/` ke Supabase Storage). Tambahkan 1 helper kecil **`uploadToPresignedR2(uploadUrl, fileOrBlob, contentType)`** memakai `fetch(uploadUrl, { method: 'PUT', headers: { 'Content-Type': contentType }, body: fileOrBlob })` dengan validasi `if (!res.ok) throw ...`. |
| `digitalk_by_momentalk/js/capture.js` | Di handler `#submit-memory`, arahkan unggah foto & audio tamu ke `uploadToPresignedR2(intent.photo_upload_url, ...)` & `uploadToPresignedR2(intent.audio_upload_url, ...)`. |

> **Tidak disentuh sama sekali:** `js/hero-cover.js`, `js/admin.js`, `js/album.js` *(tetap mengunduh dari `photo_url` presigned GET)*, `js/demo-db.js`, `js/frames.js`, `js/upload.js`, `js/zip.js`, `styles.css`, dan `index.html`.

### D. Tes & Migrasi SQL
| File | Bagian yang Diubah |
| :--- | :--- |
| `tests/digitalk.test.mjs` | Pertahankan cek `uploadToSignedStorage`/`uploadToSignedUrl` (karena masih dipakai `cover/` & `frames/`), pastikan **0 `R2_SECRET_ACCESS_KEY` / `service_role`** di frontend, dan tambah unit test `isSubmissionPath()`, `r2.ts` (mock `fetch`/SigV4), serta skenario `cleanup.ts` hybrid (gagal di R2 **atau** gagal di Supabase → finalisasi DB dihentikan). |
| `supabase/migrations/*.sql` | **Tidak ada migrasi baru yang diperlukan.** |

---

## 3. Setup Dashboard Cloudflare R2 (Prasyarat)

1. **Aktifkan R2** di `dash.cloudflare.com` → pilih akun Anda → **R2 Object Storage → Enable R2 / Add R2 subscription** *(free tier 10 GB/bulan, \$0 egress)*.
2. **Buat bucket privat** (nonaktifkan *Public access / `r2.dev`*):
   - Staging: `digitalk-media-staging`
   - Production: `digitalk-media-prod`
3. **Buat R2 API Token (S3-Compatible):**
   - Permission: **Object Read & Write** khusus untuk bucket yang sesuai.
   - Catat 4 nilai (simpan langsung di Supabase Secrets, **jangan** tempelkan ke chat atau repo Git):
     - `R2_ACCOUNT_ID`
     - `R2_ACCESS_KEY_ID`
     - `R2_SECRET_ACCESS_KEY`
     - `R2_BUCKET_NAME`
4. **Atur CORS Policy di bucket R2** (wajib agar browser bisa `PUT` upload & `GET` unduh album `.zip`):
   ```json
   [
     {
       "AllowedOrigins": [
         "http://localhost:3000",
         "https://<URL-VERCEL-PREVIEW-ATAU-PROD>"
       ],
       "AllowedMethods": ["GET", "PUT", "HEAD"],
       "AllowedHeaders": ["Content-Type"],
       "ExposeHeaders": ["ETag"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```
5. **Pasang secrets di Supabase Edge Functions Staging:**
   ```powershell
   npx supabase secrets set --project-ref <STAGING_PROJECT_REF> R2_ACCOUNT_ID="..." R2_ACCESS_KEY_ID="..." R2_SECRET_ACCESS_KEY="..." R2_BUCKET_NAME="digitalk-media-staging"
   ```

---

## 4. Urutan Eksekusi Aman (di Branch Baru)

1. Buat branch fitur dari `main`:
   ```powershell
   git switch -c feat/r2-guest-submissions
   ```
2. Implementasi `supabase/functions/_shared/r2.ts` + update `deno.json`, `cleanup.ts`, `cleanup-expired-events`, `create-guest-upload`, `submit-memory`, `get-public-gallery`, dan 3 *action* memori di `admin-manage`.
3. Tambahkan `uploadToPresignedR2` di `js/app.js` dan perbarui pemanggilan di `js/capture.js`.
4. Tambahkan unit test hybrid di `tests/digitalk.test.mjs`, lalu jalankan:
   - `node --check digitalk_by_momentalk/js/*.js`
   - `node --test tests/digitalk.test.mjs`
   - `npx playwright test --reporter=list`
5. Deploy Edge Functions ke Supabase **Staging** (`--use-api`) + uji end-to-end nyata:
   - Kirim foto + suara tamu → pastikan file muncul di **Cloudflare R2** (`events/<id>/submissions/...`), bukan di Supabase Storage.
   - Pastikan **Hero Cover** & **Bingkai PNG 4:5** tetap tersimpan & tampil normal dari **Supabase Storage**.
   - Buka album galeri & uji **Unduh album (.zip)** (memastikan CORS `GET` R2 lancar).
   - Uji sembunyikan & hapus permanen di **Admin** (memastikan file terhapus dari R2).
   - Uji **`cleanup-expired-events`** menghapus objek di kedua storage sebelum baris DB di-*purge*.
6. Setelah Staging terbukti stabil, ulangi setup bucket/CORS/secrets untuk **Production**, lalu `merge --no-ff` ke `main`.

---

## 5. Risiko Teknis yang Wajib Diperhatikan

1. **CORS mismatch di R2:** Tanpa origin persis (`http://localhost:3000` dan URL Preview/Production Vercel) di `AllowedOrigins`, upload foto & download `.zip` akan gagal di browser.
2. **`SignatureDoesNotMatch` pada Presigned `PUT`:** Pastikan header `Content-Type` saat `fetch(..., { method: 'PUT' })` **identik** dengan MIME yang ditandatangani `create-guest-upload`.
3. **Cleanup parsial:** `cleanup.ts` wajib memeriksa error dari **R2 maupun Supabase Storage**; jika salah satu gagal, hentikan sebelum `rpc_finalize_cleanup` agar pembersihan berikutnya bisa mengulang (*idempotent retry*).
4. **Kebocoran secret R2:** Jangan pernah menaruh `R2_ACCESS_KEY_ID` atau `R2_SECRET_ACCESS_KEY` di `digitalk_by_momentalk/`, `config.js`, atau `scripts/generate-config.mjs`.
5. **Batas memori Edge Function saat `downloadObjectBytes()`:** Tetap enforce batas ukuran (`10 MB` foto, `5 MB` audio) dan timeout saat validasi *magic bytes* di `submit-memory`.
