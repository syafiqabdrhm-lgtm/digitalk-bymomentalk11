# Laporan Eksekusi Migration `event_frames.transform_settings` — Supabase Staging

Tanggal: 23 Desember 2026
Status keseluruhan: **`PASS`** (migration berhasil diterapkan dan terverifikasi penuh secara read-only).

---

## 1. Target Project Reference

- **Workspace:** `<REPO_ROOT>`
- **Project Target:** `digitalk-staging`
- **Project Ref (eksplisit):** `<STAGING_PROJECT_REF>` (melalui `--remote=<STAGING_PROJECT_REF>`, bukan linked project)
- **Production (`<PROD_PROJECT_REF>`):** **TIDAK disentuh.**

---

## 2. Nama Migration

- **Satu-satunya migration yang diterapkan:** `20261223000300_event_frame_transform_settings.sql`
- **Ukuran file:** `1514` byte
- **Terakhir diubah:** `12/23/2026 8:15:44 PM`

---

## 3. SHA-256 File Migration

```text
F36BE52585128E78412376C269D90ABA0C1851A8B75083D287DD99C27FD8BD46
```

---

## 4. Perintah yang Dijalankan

1. Pra-eksekusi (pemeriksaan hash & dry-run ulang):
   ```powershell
   Get-FileHash -Algorithm SHA256 supabase/migrations/20261223000300_event_frame_transform_settings.sql
   .\node_modules\.bin\supabase.cmd db push --remote=<STAGING_PROJECT_REF> --dry-run
   ```
2. Eksekusi migration (tepat 1 kali):
   ```powershell
   .\node_modules\.bin\supabase.cmd db push --remote=<STAGING_PROJECT_REF> --yes
   ```
3. Verifikasi read-only pasca-migration:
   ```powershell
   .\node_modules\.bin\supabase.cmd migration list --remote=<STAGING_PROJECT_REF>
   .\node_modules\.bin\supabase.cmd db query --remote=<STAGING_PROJECT_REF> --read-only --file "<scratch>/verify-migration.sql" --output-format json
   ```

---

## 5. Output Terminal Asli

### A. Dry-run ulang sebelum eksekusi
```text
Target: project <STAGING_PROJECT_REF> (not the linked project)
Initialising login role...
DRY RUN: migrations will *not* be pushed to the database.
Would push these migrations:
 • 20261223000300_event_frame_transform_settings.sql
{"upToDate":false,"dryRun":true,"migrations":["20261223000300_event_frame_transform_settings.sql"],"seeds":[],"roles":[],"message":"Finished supabase db push.","target":{"kind":"linked","project_ref":"<STAGING_PROJECT_REF>","environment":"unverified"}}
```

### B. Eksekusi `db push --yes`
```text
Target: project <STAGING_PROJECT_REF> (not the linked project)
Initialising login role...
Confirmed by --yes: Apply 1 migration on project <STAGING_PROJECT_REF> (not the linked project)
Applying migration 20261223000300_event_frame_transform_settings.sql...
{"upToDate":false,"dryRun":false,"migrations":["20261223000300_event_frame_transform_settings.sql"],"seeds":[],"roles":[],"message":"Finished supabase db push.","target":{"kind":"linked","project_ref":"<STAGING_PROJECT_REF>","environment":"unverified"}}
```

---

## 6. Status Migration History (`10 / 10` Sinkron)

Status: **`PASS`**

| Local | Remote Staging | Time | Status |
|---|---|---|---|
| `20261210000100` | `20261210000100` | `2026-12-10 00:01:00` | **PASS** |
| `20261218115420` | `20261218115420` | `2026-12-18 11:54:20` | **PASS** |
| `20261219013837` | `20261219013837` | `2026-12-19 01:38:37` | **PASS** |
| `20261219064455` | `20261219064455` | `2026-12-19 06:44:55` | **PASS** |
| `20261219074500` | `20261219074500` | `2026-12-19 07:45:00` | **PASS** |
| `20261219083000` | `20261219083000` | `2026-12-19 08:30:00` | **PASS** |
| `20261219090000` | `20261219090000` | `2026-12-19 09:00:00` | **PASS** |
| `20261223000100` | `20261223000100` | `2026-12-23 00:01:00` | **PASS** |
| `20261223000200` | `20261223000200` | `2026-12-23 00:02:00` | **PASS** *(kolom `hero_frame_*` dibiarkan dormant)* |
| **`20261223000300`** | **`20261223000300`** | `2026-12-23 00:03:00` | **PASS** *(baru diterapkan)* |

Tidak ada migration tambahan yang tidak disetujui; `seeds: []`, `roles: []`.

---

## 7. Struktur Kolom `public.event_frames.transform_settings`

Status: **`PASS`**

| Properti | Nilai Aktual di Staging |
|---|---|
| `column_name` | `transform_settings` |
| `data_type` | `jsonb` |
| `is_nullable` | `NO` (`NOT NULL`) |

---

## 8. Default Value

Status: **`PASS`**

```sql
'{"scale": 1, "position_x": 50, "position_y": 50}'::jsonb
```

*(JSONB Postgres menyimpan urutan key secara kanonik; nilainya ekuivalen 100% dengan `{"position_x": 50, "position_y": 50, "scale": 1}`.)*

---

## 9. Constraint

Status: **`PASS`**

| Properti | Nilai Aktual di Staging |
|---|---|
| `conname` | `event_frames_transform_settings_object` |
| `convalidated` | `true` |
| `definition` | `CHECK ((jsonb_typeof(transform_settings) = 'object'::text))` |

---

## 10. Hasil Pemeriksaan Kompatibilitas Data Lama

Status: **`PASS`**

Seluruh bingkai lama tetap utuh dan menerima default `transform_settings` yang valid:

| `id` | `label` | `is_active` | `transform_settings` |
|---|---|---|---|
| `2fc74aa6-5702-4bb2-bdb4-29fe18779526` | `Gemini Generated Image c7f5ccc070a80485` | `true` | `{"position_x": 50, "position_y": 50, "scale": 1}` |

Tidak ada data bingkai yang hilang maupun berubah di luar default kolom baru.

---

## 11. Status RLS, Storage, dan Kolom `public.events`

Status: **`PASS`**

| Pemeriksaan | Nilai Aktual | Status |
|---|---|---|
| RLS `public.admin_profiles` | `rls_enabled = true` | **PASS** |
| RLS `public.event_frames` | `rls_enabled = true` | **PASS** |
| RLS `public.events` | `rls_enabled = true` | **PASS** |
| RLS `public.memories` | `rls_enabled = true` | **PASS** |
| Bucket `digitalk-media` | `public = false`, `file_size_limit = 10485760` | **PASS** |
| Kolom Hero Image (`cover_*`) | `cover_desktop_x`, `cover_desktop_y`, `cover_desktop_zoom`, `cover_image_path`, `cover_mobile_x`, `cover_mobile_y`, `cover_mobile_zoom` tetap utuh | **PASS** |
| Kolom dormant Hero Frame (`hero_frame_*`) | `hero_frame_enabled`, `hero_frame_path`, `hero_frame_settings` tetap ada tanpa rollback | **PASS** |

---

## 12. Konfirmasi Keamanan & Production

- **Supabase Production (`<PROD_PROJECT_REF>`):** **TIDAK disentuh.** (`PASS`)
- **`db reset`, migration repair, hapus migration history, ubah Storage/secrets/RLS/Vercel, Git commit/push:** **TIDAK dilakukan.** (`PASS`)
- **Deploy Edge Functions:** **TIDAK dilakukan** pada tahap ini. (`PASS`)
- **Uji simpan `Simpan posisi` dari UI Admin ke Staging:** **`NOT VERIFIED`** *(menunggu deployment Edge Functions `admin-manage` dan `get-public-gallery`)*.

---

## 13. Rekomendasi Deployment Berikutnya (Menunggu Persetujuan)

Database Staging kini sudah siap untuk menerima kode Edge Functions terbaru (yang **menambahkan `update_frame_settings` / `transform_settings`** dan **menghapus handler Hero Frame Overlay**):

1. Deploy `admin-manage` ke Staging (**WAJIB tanpa `--no-verify-jwt`** agar `verify_jwt = true` dan `requireAdminAal2(req)` tetap aktif):
   ```powershell
   .\node_modules\.bin\supabase.cmd functions deploy admin-manage --remote=<STAGING_PROJECT_REF> --use-api --yes
   ```
2. Deploy `get-public-gallery` ke Staging:
   ```powershell
   .\node_modules\.bin\supabase.cmd functions deploy get-public-gallery --remote=<STAGING_PROJECT_REF> --use-api --yes
   ```
3. Verifikasi online Staging:
   - Probe `admin-manage` tanpa JWT → harus `401`.
   - Probe `get-public-gallery` → harus `200`, `event.cover_settings` ada, `frames[0].transform_settings` ada, dan `event.hero_frame` **tidak ada**.
   - Login Admin MFA `aal2` di `http://localhost:3000` dan uji **Simpan posisi** pada Bingkai Khusus Acara.

*(Berhenti di sini sesuai instruksi. Tidak ada deployment Edge Functions maupun perubahan source code yang dijalankan.)*
