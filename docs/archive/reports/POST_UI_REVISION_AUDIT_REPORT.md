# Post-UI Revision Audit Report — Digitalk by Momentalk

Tanggal: 24 Desember 2026
Mode: **100% READ-ONLY AUDIT** (tidak ada perubahan kode aplikasi, database, migration, Supabase secrets/Auth/Storage/RLS, maupun deployment).
Target yang diperiksa: **Supabase Staging (`<STAGING_PROJECT_REF>`)** secara eksplisit melalui `--remote=<STAGING_PROJECT_REF> --read-only`.
**Supabase Production (`<PROD_PROJECT_REF>`):** **TIDAK disentuh dan TIDAK diakses.**

> Catatan verifikasi target: file lokal `supabase/.temp/project-ref` masih menunjuk ke Production (`<PROD_PROJECT_REF>`). Seluruh perintah CLI audit ini memakai flag eksplisit `--remote=<STAGING_PROJECT_REF>`.

---

## A. Executive Summary

Status keseluruhan: **Stabil, kompatibel penuh dengan database Staging, dan aman untuk tahap pengujian Staging lanjutan.**

Seluruh revisi UI/UX terbaru (penyembunyian navigasi Admin di URL acara, halaman **Cara kerja** dengan ikon & tombol `Mulai`, halaman **Pilih bingkai** berbentuk carousel `4:5`, pemisahan **Foto kenangan** dan **Ucapan & pesan suara** menjadi 2 langkah khusus mobile, serta editor posisi/zoom Bingkai Khusus Acara) **tidak mengubah kontrak field database maupun memperlemah keamanan**. Seluruh **10/10 migrations** tersinkron, **0** overflow di `320px` s.d. `1440px` across seluruh view, dan **`28/28` unit tests + `32/32` Playwright E2E scenarios** sebelumnya sudah hijau.

Temuan utama yang perlu ditinjau sebelum rilis produksi bersifat **`MEDIUM`** dan **`LOW`** (bukan blocker fungsional database/security): belum ada tombol switch kamera depan/belakang, perlu uji rekaman audio nyata di iOS Safari fisik, dan `ALLOWED_ORIGINS` Staging sementara masih memuat IP LAN lokal `http://<LAN_IP>:3000`.

**Deployment Readiness: `READY FOR STAGING TEST`**

---

## B. UI Change Inventory

| Komponen / Halaman | Perubahan Aktual | Status |
|---|---|---|
| Navigasi URL Acara (`/e/:slug`, `/?event=...`) | Skrip inline `<head>` memasang `html.event-url`; CSS & `applyEventUrlChrome()` menyembunyikan tombol `Kelola Album` dan `#mode-badge`; `showView()` & `openAdminView()` memblokir akses Admin di URL acara. Root `/` tetap normal. | Fungsional (bukan pengganti security backend) |
| Beranda (`#view-home`) | Hero full-bleed tanpa inline Cara Kerja dan tanpa Hero Frame Overlay. Hanya menampilkan Hero Image (`#hero-cover-img` + `cover_settings`) atau ilustrasi fallback. | Fungsional |
| Cara Kerja (`#view-how`) | Dipindahkan ke view tersendiri tanpa kotak `.editorial-callout`; menampilkan `← Kembali`, 3 kartu ikon inline SVG (`01 · Foto`, `02 · Ucapan`, `03 · Album`), dan tombol **`Mulai`** → `#view-frame`. | Fungsional |
| Pilih Bingkai (`#view-frame`) | View baru berbentuk **carousel horizontal `4:5`** (`scroll-snap-type: x mandatory`), checker transparency, tombol panah kiri/kanan, dot indikator, keyboard arrow navigation, guard `frameProgrammaticScrollUntil` + `resize` sync, dan tombol **`Lanjut foto`** → `#view-capture`. | Fungsional |
| Capture Tamu (`#view-capture`) | Mobile (`≤ 900px`) dipisah menjadi **`Langkah 2 dari 3` (`Foto kenangan`)** → **`Lanjut ucapan`** (wajib ada foto dulu) → **`Langkah 3 dari 3` (`Ucapan & pesan suara`)**. Desktop (`> 900px`) tetap berdampingan 2 kolom (`Langkah 2 dari 2`). Tidak ada field baru/hilang; ID unik (`0` duplikat). | Fungsional |
| Bingkai Khusus Acara (Admin `#admin-frames-panel`) | Editor posisi/zoom `4:5` (`#admin-frame-stage`, checkerboard, drag pointer, slider X/Y/zoom, `Reset Posisi`, tombol `Atur posisi` tanpa unggah ulang PNG). | Fungsional (sinkron ke Staging) |
| Hero Image Editor (Admin `#cover-editor`) | Tidak berubah (`cover_settings`: desktop/mobile X/Y/zoom). | Fungsional |
| Hero Frame Overlay | Dihapus seluruhnya dari frontend dan Edge Functions (`0` referensi aktif); kolom DB di Staging dibiarkan dormant. | Dihapus sesuai keputusan |
| Digital Album (`#view-album`) | Tombol `Tambah kenangan` dan tombol kosong `Kirim kenangan` kini mengarah ke `#view-how`. Rendering, search, dan ZIP tidak berubah. | Fungsional |

- **Field baru / diganti nama / dihapus:** tidak ada perubahan nama field payload API maupun kolom DB akibat revisi UI terbaru (satu-satunya kolom tambahan sebelumnya adalah `event_frames.transform_settings` yang sudah termigrasi di Staging).
- **Elemen tampil tanpa implementasi fungsional:** tidak ditemukan.

---

## C. Database Compatibility Report (Staging `<STAGING_PROJECT_REF>`)

Migration history: **`10 / 10` sinkron** (`20261210000100` s.d. `20261223000300`).
Ringkasan data aktual Staging: `1` event (`active`), `1` frame (`is_active: true`), `8` memories (`approved: 8`), `2` admin_profiles (`orphaned_admin_profiles: 0`).

| Nama Fitur / UI | Field Frontend / Edge | Field Database Aktual | Status | Temuan |
|---|---|---|---|---|
| Info Acara & Slug | `id`, `slug`, `couple_names`, `event_date`, `welcome_message`, `status` | `events.id (uuid)`, `slug (text, UNIQUE, regex CHECK)`, `couple_names (text, 2..120)`, `event_date (date, NULL)`, `welcome_message (text, <=500)`, `status (event_status, default 'draft')` | **COMPATIBLE** | Tidak ada ketidaksesuaian nama/tipe. |
| Couple Hero Cover | `cover_image_url` (signed), `cover_settings.{desktop,mobile}_{x,y,zoom}` | `events.cover_image_path (text, NULL)`, `cover_desktop_{x,y,zoom} (numeric)`, `cover_mobile_{x,y,zoom} (numeric)` + CHECK `events_cover_focal_bounds` (`0..100`, zoom `1..3`) | **COMPATIBLE** | Batas frontend/backend identik dengan constraint DB. |
| Retensi & Penguncian Arsip | `purge_at`, `purged_at`, `completed_at` | `events.completed_at/purge_at/purged_at (timestamptz, NULL)` + index `events_purge_due_idx` | **COMPATIBLE** | Tidak ada perubahan UI yang memengaruhi kolom retensi. |
| Bingkai Khusus Acara | `id`, `event_id`, `label`, `image_url` (signed), `sort_order`, `is_active`, `transform_settings.{position_x,position_y,scale}` | `event_frames.id (uuid)`, `event_id (FK events ON DELETE CASCADE)`, `label (text, 1..60)`, `image_path (text, 1..500)`, `sort_order (int4)`, `is_active (bool)`, `transform_settings (jsonb NOT NULL, default {50,50,1}, CHECK object)` | **COMPATIBLE** | Tersinkron penuh antara UI, `admin-manage` v7, `get-public-gallery` v7, dan DB. |
| Submit Memori Tamu | `upload_intent_id`, `event_id`, `frame_id`, `guest_name`, `wish`, `photo_path`, `audio_path` | `memories.upload_intent_id (UNIQUE)`, `event_id (FK CASCADE)`, `frame_id (FK event_frames SET NULL)`, `guest_name (1..70)`, `wish (1..600)`, `photo_path (text NOT NULL)`, `audio_path (text NULL)`, `status (default 'pending')`, `submitted_at (timestamptz)` | **COMPATIBLE** | Seluruh FK dan CHECK cocok. |
| Admin Profile | Auth `auth.uid()` | `admin_profiles.user_id (PK, FK auth.users ON DELETE CASCADE)`, `display_name`, `created_at` | **COMPATIBLE** | `2` admin terdaftar, `0` orphan terhadap `auth.users`. |
| Kolom Dormant Hero Frame | *(tidak dikirim / tidak dibaca)* | `events.hero_frame_path`, `hero_frame_enabled`, `hero_frame_settings` + 2 CHECK constraints | **DORMANT** | Aman dibiarkan dormant sesuai keputusan; **tidak** perlu migration sekarang. |

- **Indexes terkonfirmasi (12 index):** seluruh PK, FK (`memories_frame_id_idx`, `memories_hidden_by_idx`), `event_frames_event_sort_idx`, `events_purge_due_idx`, `memories_event_submitted_idx`, `memories_public_album_idx`, dan `memories_upload_intent_id_key` aktif.
- **Triggers:** file migration lokal mendefinisikan `events_set_updated_at`, `events_sync_retention_dates`, dan `event_frames_reject_purged_event`. *(Catatan read-only: `information_schema.triggers` mengembalikan `[]` untuk role query CLI; verifikasi via `pg_trigger` disarankan jika ingin audit privilege level postgres.)*

---

## D. Storage and Security Report

| Pemeriksaan | Hasil Aktual di Staging | Status |
|---|---|---|
| Bucket `digitalk-media` | `public = false` (PRIVATE), `file_size_limit = 10485760` (10 MB) | **PASS** |
| `allowed_mime_types` bucket | `image/jpeg`, `image/png`, `image/webp`, `audio/webm`, `audio/mp4`, `audio/mpeg`, `audio/ogg` | **PASS** |
| Path penyimpanan | Terisolasi per `event_id`: `cover/{uuid}.{ext}`, `frames/{frameId}.png`, `submissions/...` | **PASS** |
| Direct `storage.objects` policies | `0` policy untuk `anon`/`authenticated` (default deny; seluruh akses lewat signed URL Edge Functions) | **PASS** |
| Penggunaan signed URL | TTL `180` detik via `createSignedUrl(s)`, `0` penggunaan `getPublicUrl` | **PASS** |
| RLS pada 4 tabel inti | `rls = true` untuk `admin_profiles`, `event_frames`, `events`, `memories` | **PASS** |
| Enforcement MFA `aal2` & non-anon | Policy `require aal2 for ...` (peran `authenticated`, `aal = 'aal2'`) + `is_anonymous = false` + cek `admin_profiles` | **PASS** |
| Akses publik ke `pending`/`rejected` | `anon` tidak punya policy `SELECT` pada `memories`; `get-public-gallery` memfilter `.eq('status', 'approved')` | **PASS** |
| Edge Functions `verify_jwt` & status | `admin-manage` (`ACTIVE`, v7, `verify_jwt: true`, `requireAdminAal2(req)`); 4 fungsi lain (`ACTIVE`, v4/v7, `verify_jwt: false` + CORS/rate limit/cron secret) | **PASS** |
| Frontend secret protection | `config.js` hanya memuat `sb_publishable_...`; `0` `service_role` / `sb_secret` di frontend | **PASS** |
| `ALLOWED_ORIGINS` Staging | Masih memuat sementara `http://<LAN_IP>:3000` (untuk preview HP LAN) | **MEDIUM** |
| `supabase/.temp/project-ref` lokal | Masih menunjuk ke Production (`<PROD_PROJECT_REF>`) | **MEDIUM** |

---

## E. Functional and Responsive Report

### Functional Review

| Alur | Implementasi / Bukti | Status |
|---|---|---|
| 1. Membuka event dengan slug (`/e/:slug` & `/?event=...`) | `resolveEventSlug()`, `html.event-url`, `get-public-gallery` | **PASS** |
| 2. Membaca data event | `refreshPublicData()` memetakan `event`, `frames` (`transform_settings`), `items`, `urls_expire_at` | **PASS** |
| 3. Upload foto (kamera & galeri) | Canvas composite `4:5` + `uploadToSignedUrl` (`upsert: false`). *(Kamera fisik headless tidak teruji.)* | **PASS (code/demo)** / **NOT VERIFIED (kamera fisik)** |
| 4. Upload audio | `MediaRecorder` maks. 60 detik / 5 MB, fallback `audioMime` di `app.js:1437`. *(Rekaman fisik iOS Safari belum diuji nyata.)* | **NOT VERIFIED (iOS fisik)** |
| 5. Submit ucapan | Validasi `guest_name` (`1..70`), `wish` (`1..600`), `frame_id` wajib, `photo` wajib | **PASS (demo)** / **NOT VERIFIED (online write)** |
| 6. Pencegahan double submission | `submitBtn.disabled = true` + DB `UNIQUE (upload_intent_id)` + response idempoten `already_committed: true` | **PASS** |
| 7. Status sukses & gagal | `#view-success`, `#capture-alert`, inline `#*-error`, `#toast` error persisten + tombol `Muat ulang` | **PASS** |
| 8. Login admin & MFA `aal2` | Email/password + `mfa.enroll`/`challengeAndVerify` + `requireAdminAal2(req)` | **PASS (code)** / **NOT VERIFIED (manual online MFA)** |
| 9. Membuat & mengubah event | `save_event`, `create_cover_upload_url`, `update_cover_settings`, `list_frames`, `update_frame_settings` | **PASS (code/contract)** |
| 10. Moderasi memori | `moderate_memory` (`hide`, `unhide`, `delete`) | **PASS (code)** |
| 11. Menampilkan album approved | `get-public-gallery` `.eq('status', 'approved')` + paginasi `limit: 200` (`has_more`) | **PASS** |
| 12. Menghapus memori | `moderate_memory` `decision: 'delete'` dengan `#confirm-dialog` | **PASS (code)** |
| **Switch kamera depan / belakang** | `app.js:1177` hardcodes `facingMode: 'user'` (tidak ada toggle `environment`) | **MEDIUM (belum ada)** |
| **Loading state, empty state, pagination** | Tersedia (`album-count`, `.empty`, `has_more` loop hingga 25 halaman) | **PASS** |

### Responsive Matrix (Diukur Aktual: `scrollWidth - innerWidth`)

| Viewport | `home` | `how` | `frame` | `capPhoto` | `capWish` | `album` | `admin` |
|---|---|---|---|---|---|---|---|
| `320px` | `0` | `0` | `0` | `0` | `0` | `0` | `0` |
| `375px` | `0` | `0` | `0` | `0` | `0` | `0` | `0` |
| `390px` | `0` | `0` | `0` | `0` | `0` | `0` | `0` |
| `430px` | `0` | `0` | `0` | `0` | `0` | `0` | `0` |
| `768px` (Tablet) | `0` | `0` | `0` | `0` | `0` | `0` | `0` |
| `1440px` (Desktop) | `0` | `0` | `0` | `0` | *(n/a)* | `0` | `0` |

Seluruh **`41 / 41` kombinasi viewport × view memiliki `0 px` horizontal overflow.**
Catatan visual minor pre-existing (tidak memblokir): eyebrow mobile fallback hero sedikit bersinggungan dengan sepatu ilustrasi, titik setelah `config.js` di banner demo Admin turun baris, dan `.album-actions` di `1440px` bertumpuk vertikal.

---

## F. Issue Classification

- **CRITICAL:** *Tidak ada.*
- **HIGH:** *Tidak ada.*
- **MEDIUM:**
  1. **`ALLOWED_ORIGINS` Staging masih memuat IP LAN sementara (`http://<LAN_IP>:3000`).** Kembalikan ke origin resmi setelah selesai uji coba di HP.
  2. **`supabase/.temp/project-ref` lokal menunjuk ke Production (`<PROD_PROJECT_REF>`).** Risiko salah target jika perintah CLI dijalankan tanpa `--remote=<STAGING_PROJECT_REF>`.
  3. **Belum ada switch kamera depan/belakang.** `app.js:1177` hanya meminta `facingMode: 'user'`; tamu di HP yang ingin memotret orang lain dengan kamera belakang saat ini harus memakai tombol `Unggah foto`.
  4. **Kompatibilitas rekaman audio iOS Safari fisik belum teruji nyata.** `app.js:1437` fallback ke `'audio/webm'` bila `audioBlob.type` kosong; disarankan memeriksa `MediaRecorder.isTypeSupported` dan menguji 1 kali di iPhone nyata.
- **LOW:**
  1. Kolom dormant `hero_frame_*` di `public.events` (tidak dipakai aplikasi; aman dibiarkan sampai cleanup migration terpisah bila diinginkan).
  2. `information_schema.triggers` mengembalikan `[]` di query CLI (trigger tetap tercatat pada file migration lokal; konfirmasi via `pg_trigger` opsional).
  3. 3 catatan kosmetik UI pre-existing (fallback mobile hero label, wrap titik `config.js.`, dan alignment `.album-actions` desktop).
- **NO ISSUE:**
  - Kompatibilitas skema & constraint `events`, `memories`, `admin_profiles`, `event_frames`.
  - Privasi Storage `digitalk-media`, signed URL TTL `180` detik, zero `getPublicUrl`, zero `service_role` di frontend.
  - RLS, `aal2`, dan penyaringan `status = 'approved'` di album publik.
  - Zero duplicate IDs di `index.html`, zero horizontal overflow across `320px–1440px`.
  - Pencegahan double submission (`submitBtn.disabled` + `UNIQUE (upload_intent_id)`).

---

## G. Recommended Action Plan (Urutan Prioritas)

1. **Database & data integrity:** Tidak ada perubahan mendesak; biarkan kolom dormant `hero_frame_*` apa adanya untuk sekarang.
2. **Security & RLS:** Setelah selesai uji HP, kembalikan `ALLOWED_ORIGINS` Staging ke `http://localhost:3000,http://127.0.0.1:3000` (dan pastikan Production `ALLOWED_ORIGINS` hanya berisi domain produksi resmi). Selalu gunakan `--remote=<STAGING_PROJECT_REF>`.
3. **Backend & Storage:** Tidak ada perubahan mendesak; opsional cek `pg_trigger` read-only dengan role owner bila diperlukan.
4. **Frontend integration:** *(Opsional sebelum produksi)* tambahkan tombol **Ganti kamera** (`user` ↔ `environment`) dan deteksi eksplisit `MediaRecorder.isTypeSupported` untuk iOS Safari.
5. **Responsive UI:** *(Opsional)* rapikan 3 catatan visual minor pre-existing (jarak label fallback mobile hero, wrap `config.js.`, alignment `.album-actions`).
6. **Regression testing:** Lakukan 1 kali uji manual end-to-end di HP fisik nyata (iOS/Android) dengan akun Admin MFA `aal2` di Staging: login → `Simpan posisi` bingkai → buka `/e/<slug>` → pilih bingkai carousel → foto kamera + rekam suara + kirim → cek album publik → hapus memori uji → logout.

*(Catatan test suite: seluruh `28` unit tests dan `32` E2E tests sudah diperbarui mengikuti alur `#view-how` → `#view-frame` → `#view-capture` 2-langkah mobile dan seluruhnya lulus; tidak ada test lama yang dihapus.)*

---

## H. Deployment Readiness

**Status: `READY FOR STAGING TEST`**

Seluruh revisi UI telah terverifikasi kompatibel dengan skema database, Storage, RLS, dan Edge Functions Staging (`<STAGING_PROJECT_REF>`) tanpa isu `CRITICAL` maupun `HIGH`. Sebelum naik ke tahap `READY FOR PRODUCTION REVIEW`, selesaikan uji manual HP fisik + MFA `aal2` di Staging serta bersihkan IP LAN sementara dari `ALLOWED_ORIGINS`.

*(Tidak ada perubahan kode, database, Supabase, maupun deployment yang dilakukan pada tahap audit ini.)*
