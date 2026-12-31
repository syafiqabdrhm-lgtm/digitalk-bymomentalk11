# Final Staging Deployment Readiness Audit — Hero Frame Editor

Tanggal: 2026-12-23
Mode: **READ-ONLY AUDIT** (tidak ada `db push`, migration remote, deploy Edge Function, perubahan DB/Storage/secrets/Vercel, maupun Git commit/push).
Target yang diperiksa: **Supabase Staging (`<STAGING_PROJECT_REF>`)** secara eksplisit melalui `--remote=<STAGING_PROJECT_REF>`.
Supabase Production (`<PROD_PROJECT_REF>`): **TIDAK disentuh dan TIDAK diakses**.

> Pengingat target: file lokal `supabase/.temp/project-ref` masih menunjuk ke Production (`<PROD_PROJECT_REF>`). Seluruh perintah CLI pada audit ini (dan seluruh perintah deployment yang direkomendasikan) wajib menggunakan `--remote=<STAGING_PROJECT_REF>` secara eksplisit tanpa `supabase link`.

---

## 1. Status Migration (Lokal vs Staging `<STAGING_PROJECT_REF>`)

Hasil `.\node_modules\.bin\supabase.cmd migration list --remote=<STAGING_PROJECT_REF>`:

| Local | Remote Staging | Timestamp | Status |
|---|---|---|---|
| `20261210000100` | `20261210000100` | `2026-12-10 00:01:00` | Tersinkron |
| `20261218115420` | `20261218115420` | `2026-12-18 11:54:20` | Tersinkron |
| `20261219013837` | `20261219013837` | `2026-12-19 01:38:37` | Tersinkron |
| `20261219064455` | `20261219064455` | `2026-12-19 06:44:55` | Tersinkron |
| `20261219074500` | `20261219074500` | `2026-12-19 07:45:00` | Tersinkron |
| `20261219083000` | `20261219083000` | `2026-12-19 08:30:00` | Tersinkron |
| `20261219090000` | `20261219090000` | `2026-12-19 09:00:00` | Tersinkron |
| `20261223000100` | `20261223000100` | `2026-12-23 00:01:00` | Tersinkron |
| **`20261223000200`** | *(belum ada)* | `2026-12-23 00:02:00` | **BELUM DITERAPKAN (1 migration pending)** |

Verifikasi kompatibilitas `20261223000200_hero_frame_settings.sql` terhadap skema Staging saat ini:
- Kolom `hero_frame%` pada `public.events` di Staging saat ini: **kosong (`[]`)** → tidak ada konflik nama kolom.
- Menambahkan 3 kolom baru yang backward-compatible:
  - `hero_frame_path text NULL` (constraint panjang `1..500` bila tidak NULL)
  - `hero_frame_enabled boolean NOT NULL DEFAULT false`
  - `hero_frame_settings jsonb NOT NULL DEFAULT '{"desktop":{"scale":1,"position_x":50,"position_y":50},"mobile":{"scale":0.75,"position_x":50,"position_y":50}}'::jsonb` (constraint `jsonb_typeof(...) = 'object'`)
- Dependency pada `20261223000100_hero_cover_focal_settings.sql` **terpenuhi**: seluruh kolom `cover_desktop_*` / `cover_mobile_*` dipertahankan di `rpc_finalize_cleanup` (termasuk reset slug anonim `arsip-<uuid>`).
- Tanda tangan dan return type ketiga RPC cleanup pada Staging (`pg_proc`) **cocok 100%** dengan definisi migration baru:
  - `rpc_get_event_all_media_paths(p_event_id uuid)` → `text[]`, `is_security_definer = false`
  - `rpc_get_due_cleanup_targets(p_event_limit integer, p_orphan_limit integer)` → `jsonb`, `is_security_definer = false`
  - `rpc_finalize_cleanup(p_purged_event_ids uuid[], p_purged_intent_ids uuid[], p_rate_limit_max_age_hours integer)` → `jsonb`, `is_security_definer = false`
- Seluruh 3 RPC tetap diakhiri `REVOKE ALL ... FROM PUBLIC, anon, authenticated` dan `GRANT EXECUTE ... TO service_role`.

---

## 2. Status Seluruh Edge Function Terkait & Dependency `_shared/media.ts`

Pemeriksaan statis seluruh `supabase/functions/*/index.ts` dan `supabase/functions/_shared/*.ts` memastikan tidak ada indirect import `_shared/media.ts` (`_shared/supabase.ts` hanya mengimpor `./cors.ts` dan `./keys.ts`).

| Edge Function | Status Staging | Version Staging | `verify_jwt` Staging | Impor dari `_shared/media.ts` | Perlu Deploy Ulang? | Alasan |
|---|---|---|---|---|---|---|
| **`admin-manage`** | `ACTIVE` | `2` | **`true`** | `ALLOWED_FRAME_MIMES`, `DEFAULT_HERO_FRAME_SETTINGS`, `extractHeroFrameFromRow`, `inspectImageHeader`, `inspectPngFrame`, `inspectTransparentPng`, `isValidFramePathForEvent`, `isValidHeroFramePathForEvent`, `parseHeroFrameSettings`, + helper lama | **WAJIB** | Memuat 4 aksi Hero Frame baru + standarisasi validasi Frame/Hero terbaru (`ezbr_sha256` remote masih `b6a2322ef699...`). |
| **`get-public-gallery`** | `ACTIVE` | `2` | **`false`** | `extractCoverSettingsFromRow`, **`extractHeroFrameFromRow`**, `getTrustedClientIp`, `hmacSha256Hex`, `isValidSlug`, `sanitizePostgrestSearch` | **WAJIB** | Kode lokal membaca `hero_frame_path/enabled/settings`, menandatangani URL privat (TTL 180 detik), dan mengembalikan `event.hero_frame` (`ezbr_sha256` remote masih `2202c45addc4...`). |
| `create-guest-upload` | `ACTIVE` | `1` | `false` | `ALLOWED_AUDIO_MIMES`, `ALLOWED_PHOTO_MIMES`, `getTrustedClientIp`, `hmacSha256Hex`, `isValidSlug`, `isValidUuid`, `MAX_AUDIO_BYTES`, `MAX_PHOTO_BYTES`, `mimeToExtension` | **Tidak** | Tidak ada simbol yang diimpor berubah. |
| `submit-memory` | `ACTIVE` | `1` | `false` | `ALLOWED_AUDIO_MIMES`, `ALLOWED_PHOTO_MIMES`, `detectMediaMimeFromBytes`, `getTrustedClientIp`, `hmacSha256Hex`, `isValidUuid`, `MAX_AUDIO_BYTES`, `MAX_PHOTO_BYTES` | **Tidak** | Tidak ada simbol yang diimpor berubah. |
| `cleanup-expired-events` | `ACTIVE` | `1` | `false` | `constantTimeEqual` | **Tidak** | Hanya mengimpor `constantTimeEqual` yang tidak berubah; perubahan cleanup terjadi di RPC DB. |

---

## 3. Perbandingan Lokal vs Staging

| Komponen | Status Lokal | Status Staging | Tindakan |
|---|---|---|---|
| **Migration** | 9 file (`20261210000100` s.d. `20261223000200`) | 8 file (`20261210000100` s.d. `20261223000100`) | Jalankan migration **`20261223000200_hero_frame_settings.sql`** ke Staging |
| **`admin-manage`** | Lokal memuat standarisasi Frame/Hero + 4 aksi Hero Frame | `ACTIVE` v2 (`verify_jwt: true`, versi Couple Hero sebelumnya) | Deploy ulang `admin-manage` ke Staging (**tanpa** `--no-verify-jwt`) |
| **`get-public-gallery`** | Lokal mengembalikan `event.hero_frame` dengan signed URL 180 detik | `ACTIVE` v2 (`verify_jwt: false`, belum memuat `hero_frame`) | Deploy ulang `get-public-gallery` ke Staging (`verify_jwt: false` sesuai `config.jsonc`) |
| **Storage (`digitalk-media`)** | Kontrak path baru `events/{eventId}/hero-frame/{uuid}.png`, `image/png`, `<= 10 MB` | `public = false`, `file_size_limit = 10485760`, `image/png` sudah diizinkan | **Tidak perlu perubahan** (tetap private) |
| **Frontend / Vercel** | Implementasi Hero Frame Editor, `#hero-frame-overlay`, & perbaikan `var(--space-7)` aktif di lokal (`http://localhost:3000`) | Belum terdeploy di Vercel (deploy Edge Function **tidak** memperbarui frontend) | Deploy frontend/Vercel secara terpisah bila sudah siap diuji lewat domain publik |

---

## 4. Pemeriksaan Keamanan (Staging Read-Only & Kode Lokal)

| Aspek Keamanan | Status | Bukti |
|---|---|---|
| `verify_jwt = true` pada `admin-manage` | **PASS** | Terkonfirmasi di `supabase/config.jsonc` dan remote Staging `functions list`. |
| Guard `requireAdminAal2(req)` | **PASS** | Dipanggil di awal `admin-manage/index.ts:121` sebelum semua aksi (termasuk 4 aksi Hero Frame). |
| RLS aktif pada tabel inti | **PASS** | Query `pg_class`: `relrowsecurity = true` untuk `admin_profiles`, `event_frames`, `events`, dan `memories`. |
| Akses tulis publik | **PASS** | Tidak ada policy `anon` atau akses tulis klien langsung; unggahan Hero Frame hanya via signed upload token yang dibuat `admin-manage` (AAL2). |
| Bucket Storage tetap private | **PASS** | Query `storage.buckets`: `id = 'digitalk-media'`, `public = false`, `file_size_limit = 10485760`. |
| Signed URL tanpa `getPublicUrl` | **PASS** | Hasil pemindaian `app.js`, `frames.js`, `upload.js`, `admin-manage/index.ts`, dan `get-public-gallery/index.ts`: **0** kemunculan `getPublicUrl`, `service_role`, atau `sb_secret`. TTL signed URL = `180` detik. |
| Keamanan RPC cleanup | **PASS** | Query `pg_proc` + `has_function_privilege`: ketiga RPC berstatus `SECURITY INVOKER` (`is_security_definer = false`), `anon_exec = false`, `auth_exec = false`, `sr_exec = true`; migration baru mempertahankan `REVOKE`/`GRANT` yang sama dan `SET search_path = ''`. |
| Isolasi path antar-event & antar-fitur | **PASS** | `events/{eventId}/hero-frame/{uuid}.png` tervalidasi regex ketat `isValidHeroFramePathForEvent()`, terpisah penuh dari `cover/`, `frames/`, dan `submissions/`. |

---

## 5. Pemeriksaan Kontrak Frontend ↔ Backend

| Alur / Fitur | Kontrak Frontend (`app.js` / `frames.js` / `upload.js`) | Kontrak Backend (`admin-manage` / `get-public-gallery` / `media.ts`) | Status |
|---|---|---|---|
| **Upload Hero Frame** | `create_hero_frame_upload_url` (`event_id`, `mime`, `size`) → `uploadToSignedUrl` (`upsert: false`) → `confirm_hero_frame` (`event_id`, `image_path`, `enabled`, `hero_frame_settings`) | Semua nama aksi & field identik; validasi `ALLOWED_FRAME_MIMES`, `isValidHeroFramePathForEvent`, `inspectTransparentPng({ requireFourByFive: false })` | **PASS** |
| **Simpan Desktop & Mobile** | `hero_frame_settings: { desktop: { scale, position_x, position_y }, mobile: { scale, position_x, position_y } }` | `parseHeroFrameSettings()` memvalidasi `scale` (`0.25..2.5`), `position_x` (`0..100`), `position_y` (`0..100`) | **PASS** |
| **Update / Toggle Enable** | `update_hero_frame_settings` (`event_id`, `enabled`, `hero_frame_settings`) | Memperbarui `hero_frame_enabled` & `hero_frame_settings` tanpa menyentuh `cover_*` atau `event_frames` | **PASS** |
| **Hapus Hero Frame** | `delete_hero_frame` (`event_id`) + `#confirm-dialog` | Mereset kolom `hero_frame_*`, menghapus file Storage lama hanya jika lolos `isValidHeroFramePathForEvent`, membiarkan `cover_*` utuh | **PASS** |
| **Reset Posisi & Samakan dari Desktop** | Diubah di `state.heroFrameDraft` saja sampai Admin menekan Simpan | Tidak ada efek samping ke server sebelum Simpan ditekan | **PASS** |
| **Ambil konfigurasi halaman publik** | `refreshPublicData()` → `applyHeroFrame(ev.hero_frame)` membaca `{ enabled, image_url, desktop, mobile }` | `get-public-gallery` mengembalikan `event.hero_frame` tanpa `hero_frame_path` mentah | **PASS** |
| **Isolasi antar-event** | `state.heroFrameDraft` memeriksa `eventId` sebelum dan sesudah `await`, direset saat ganti event | Query `events` difilter `id = eventId` (`admin-manage`) / `slug` aktif (`get-public-gallery`), path dikunci per `eventId` | **PASS** |
| **Pemisahan dari Hero Image & Capture `4:5`** | Key demo terpisah (`digitalk-hero-frame`), layer DOM terpisah (`#hero-frame-overlay`), Capture tetap pakai `validatePngFrameFile` (`4:5`) | Kolom terpisah (`hero_frame_*` vs `cover_*` vs tabel `event_frames`), `inspectPngFrame` tetap wajib `4:5` | **PASS** |

---

## 6. Daftar Deployment yang Diperlukan & Urutannya

Deployment wajib dijalankan **berurutan sesuai dependency** (target **Staging `<STAGING_PROJECT_REF>` saja**):

1. **Tahap 1 — Database Migration (wajib pertama):**
   Menerapkan `20261223000200_hero_frame_settings.sql` terlebih dahulu agar kolom `hero_frame_path`, `hero_frame_enabled`, dan `hero_frame_settings` sudah tersedia sebelum Edge Functions membacanya. *(Jika Edge Functions dideploy lebih dulu sebelum migration, `list_events` dan `get-public-gallery` akan gagal query kolom yang belum ada!)*
2. **Tahap 2 — Supabase Edge Functions (wajib kedua):**
   - Deploy `admin-manage` (mempertahankan `verify_jwt = true`, **tanpa** `--no-verify-jwt`).
   - Deploy `get-public-gallery` (endpoint publik ber-rate-limit & CORS allowlist; pertahankan `verify_jwt = false` sesuai `supabase/config.jsonc`).
3. **Tahap 3 — Frontend Website / Vercel (terpisah, bukan bagian dari deploy Supabase):**
   Deployment Edge Function **tidak** otomatis memperbarui website yang di-host di Vercel. Setelah Tahap 1–2 lolos verifikasi di Staging, frontend (`digitalk_by_momentalk/`) diuji lewat server lokal `http://localhost:3000` (yang sudah terhubung ke Staging) atau dideploy terpisah ke Vercel Staging bila diperlukan.

*(Tidak ada perubahan pada bucket Storage `digitalk-media`, secrets, maupun 3 Edge Function lain.)*

---

## 7. Perintah Deployment yang Direkomendasikan (JANGAN DIJALANKAN sebelum persetujuan)

> Catatan: perintah di bawah ini **tidak dijalankan** pada audit ini. Gunakan hanya setelah Anda memberikan persetujuan eksplisit.

```powershell
# Tahap 1: Database Migration (khusus Staging <STAGING_PROJECT_REF>)
.\node_modules\.bin\supabase.cmd db push --remote=<STAGING_PROJECT_REF> --dry-run
.\node_modules\.bin\supabase.cmd db push --remote=<STAGING_PROJECT_REF> --yes

# Tahap 2a: Deploy admin-manage (WAJIB tanpa --no-verify-jwt agar verify_jwt = true)
.\node_modules\.bin\supabase.cmd functions deploy admin-manage --remote=<STAGING_PROJECT_REF> --use-api --yes

# Tahap 2b: Deploy get-public-gallery (sesuai config.jsonc verify_jwt = false)
.\node_modules\.bin\supabase.cmd functions deploy get-public-gallery --remote=<STAGING_PROJECT_REF> --use-api --yes
```

*(Catatan teknis: untuk `get-public-gallery`, `supabase/config.jsonc` sudah menetapkan `"verify_jwt": false`; jangan pernah menambahkan `--no-verify-jwt` pada `admin-manage`. Pastikan setelah deploy, verifikasi ulang `functions list --remote=<STAGING_PROJECT_REF>` mengonfirmasi `admin-manage` tetap `verify_jwt: true` dan `get-public-gallery` `verify_jwt: false`.)*

---

## 8. Risiko dan Hal yang Belum Terverifikasi

1. **Dry-run `db push --dry-run` belum dijalankan** karena instruksi audit melarang `db push`. Disarankan selalu jalankan `--dry-run` sesaat sebelum push sesungguhnya.
2. **Validasi `confirm_hero_frame` di server** masih berbasis metadata transparansi PNG (`colorType 4/6` atau `tRNS`), sementara pengecekan piksel nyata dilakukan di frontend.
3. **Uji upload nyata dengan akun Admin MFA `aal2` di Staging** (Hero Image + Hero Frame PNG + Capture Frame `4:5` pada dua event berbeda) belum dapat dilakukan sebelum Tahap 1–2 dideploy.
4. **Asset final Hero Frame PNG dari tim desain** belum tersedia di repo maupun Staging (`frame_objects = 0`).
5. **Risiko operasional CLI:** `supabase/.temp/project-ref` lokal tetap berisi ref Production (`<PROD_PROJECT_REF>`). Selalu sertakan `--remote=<STAGING_PROJECT_REF>` pada setiap perintah CLI.
6. **Bug lama `Tahap D` (`window.name`)** pada perekaman audio Capture berada di luar cakupan Hero Frame Editor dan tidak diubah.

---

## 9. Rekomendasi Keputusan: **GO (Khusus Staging, dengan urutan wajib)**

Implementasi lokal **Hero Frame Editor** dinyatakan **GO untuk deployment ke Supabase Staging (`<STAGING_PROJECT_REF>`)** karena:
- Skema Staging & tanda tangan RPC cleanup kompatibel penuh dengan `20261223000200_hero_frame_settings.sql`.
- Seluruh kontrak aksi/payload frontend ↔ backend cocok 100%, terpisah dari `cover_settings` dan `event_frames` `4:5`.
- Seluruh pagar keamanan (`verify_jwt = true`, `requireAdminAal2`, RLS aktif, bucket private, zero `getPublicUrl`, zero `service_role` di frontend) tetap utuh.
- **26 / 26 unit tests** dan **24 / 24 Playwright E2E tests** telah lulus.
- Urutan deploy wajib: **Migration → `admin-manage` + `get-public-gallery` → verifikasi frontend terpisah (`localhost:3000` / Vercel)**.

Berhenti di sini dan menunggu persetujuan eksplisit Anda sebelum menjalankan perintah deployment Staging mana pun.
