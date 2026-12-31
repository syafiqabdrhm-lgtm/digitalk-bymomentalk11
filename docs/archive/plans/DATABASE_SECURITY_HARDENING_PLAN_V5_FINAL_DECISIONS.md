# DATABASE SECURITY HARDENING PLAN — DIGITALK BY MOMENTALK (VERSI 5 — FINAL DECISIONS)

**Arsitektur Target:** **Model B — Auto Publish dengan Hybrid Moderation**  
**Project Target:** `digitalk-production` (`project_ref`: `<PROD_PROJECT_REF>`)  
**Status Dokumen:** **Keputusan Arsitektur & Keamanan Final (Siap Menuju Fase Evaluasi Vendor & Implementasi)**  
**Tanggal Penyusunan:** 2026-12-17  
**Riwayat Dokumen:**
- [DATABASE_SECURITY_HARDENING_PLAN_V3_AUTO_PUBLISH.md](DATABASE_SECURITY_HARDENING_PLAN_V3_AUTO_PUBLISH.md)
- [DATABASE_SECURITY_HARDENING_PLAN_V4_REVIEWED.md](DATABASE_SECURITY_HARDENING_PLAN_V4_REVIEWED.md)
- Referensi Kondisi Awal: [01_PRE_CHANGE_DATABASE_BACKUP_STATE.md](supabase/docs/01_PRE_CHANGE_DATABASE_BACKUP_STATE.md), [20261210000100_baseline_schema.sql](supabase/migrations/20261210000100_baseline_schema.sql), [backup_schema_before_hardening.sql](supabase/backups/backup_schema_before_hardening.sql), [BACKUP_VERIFICATION.txt](supabase/backups/BACKUP_VERIFICATION.txt)
- Prototype Frontend: [index.html](digitalk_by_momentalk/index.html)

> **Batasan Ruang Lingkup Dokumen V5:**
> Dokumen ini mengunci keputusan arsitektur dan keamanan final dari tinjauan V4. **Belum ada file migration aktual yang dibuat, belum ada SQL yang dijalankan, belum ada integrasi provider eksternal yang dipasang, dan tidak ada perubahan pada database production, `baseline_schema.sql`, frontend prototype, PAT, maupun konfigurasi MCP.**

---

## Ringkasan Perubahan dari V4 ke V5

Pada versi 5 ini, seluruh butir arsitektur operasional yang sebelumnya berstatus `[BELUM FINAL]` pada V4 telah dikunci menjadi keputusan desain resmi, sementara pemilihan vendor eksternal (provider moderasi AI, serta provisioning akun/biaya layanan pendukung) dipisahkan secara tegas ke daftar evaluasi vendor:

1. **Aturan Audio Opsional (`AUDIO OPTIONAL`):** Kiriman **tanpa audio** (`audio_path IS NULL`) boleh berstatus `published` apabila foto dan teks lolos moderasi (dan provider foto + teks sudah aktif). Jika audio dikirim (`audio_path IS NOT NULL`) tetapi layanan moderasinya belum tersedia atau gagal, **seluruh kiriman** menjadi `pending`.
2. **Ambang & Anti-Abuse Laporan (`REPORT PROTECTION`):** Ambang awal quarantine ditetapkan **3 pelapor unik dalam 30 menit** pada item `published`, bersifat **konfigurabel tanpa mengubah alur utama**. Satu laporan tidak otomatis menyembunyikan foto, dan item `approved` dilindungi agar tidak dijatuhkan oleh *mass-report*.
3. **Rate Limiting (`UPSTASH REDIS`):** Menetapkan **Upstash Redis** sebagai pilihan arsitektur utama untuk rate limiting Edge Functions dengan rancangan kebutuhan biaya dan konfigurasi, tanpa mengintegrasikan provider saat ini.
4. **Anti-Bot (`CLOUDFLARE TURNSTILE`):** Menetapkan **Cloudflare Turnstile** sebagai kandidat utama dengan verifikasi **server-side wajib**, serta menegaskan bahwa **CORS bukan pengganti autentikasi maupun anti-bot**.
5. **Public Event Data (`NO ANON DB READ`):** Menutup akses `SELECT` `anon` pada `public.events` (selain `public.memories`) sehingga seluruh metadata event publik disajikan melalui **`get-public-gallery`** (atau endpoint publik khusus).
6. **Signed URL & Pembaruan Frontend:** Mengunci nilai awal **Public `180` detik**, **Admin `120` detik**, dan **`Cache-Control: 60` detik**, menjelaskan sifat tidak dapat dicabutnya URL kecuali objek dihapus, serta menetapkan mekanisme refresh URL di frontend.
7. **Batas Media Ketat Server-Side:** Foto maksimal **10 MB**, Audio maksimal **5 MB** dan maksimal **60 detik**, seluruhnya divalidasi di server.
8. **Retensi Audit Log & Archive-First:** Retensi awal **24 bulan setelah event berstatus `archived`**, event wajib diarsipkan (bukan langsung dihapus) selama masih memiliki audit log dalam masa retensi, dan penghapusan permanen mengikuti prosedur retensi data.
9. **MFA Admin (`TOTP` + `AAL2`):** Mewajibkan MFA TOTP dengan syarat **`aal2`** pada RLS dan Edge Functions operasi admin sensitif, lengkap dengan konsekuensi alur login dan Admin Dashboard.
10. **Provider Moderation & Konsistensi Teknis:** Mengonfirmasi aturan keras tidak memilih provider AI tanpa evaluasi, *fail-safe* `pending` per komponen yang belum tersedia, dan audit konsistensi penuh antara `GRANT`, `RLS`, `Edge Functions`, dan `Storage`.

---

## 1. Keputusan Produk Resmi: Model B (Auto Publish dengan Hybrid Moderation)

### 1.1 Prinsip Inti & Aturan Audio Opsional
1. **Model B (Auto Publish + Hybrid Moderation):**
   - Kiriman yang seluruh komponennya diperiksa dan lolos moderasi otomatis langsung berstatus `published` dan tampil di galeri publik.
   - Kiriman yang mencurigakan, tidak pasti, gagal diperiksa, atau komponennya belum memiliki provider aktif ditahan ke status `pending` (*fail-safe*).
2. **Aturan Audio Opsional (All-or-Nothing):**
   - **Tanpa Audio (`audio_path IS NULL`):** Apabila provider moderasi foto dan teks sudah terintegrasi, aktif, dan kedua komponen lolos bersih, kiriman **boleh** berstatus `published`.
   - **Dengan Audio (`audio_path IS NOT NULL`):** **Semua komponen yang dikirim harus lolos pemeriksaan.** Jika audio dikirim tetapi layanan moderasi/STT audio belum tersedia, error, atau timeout, **seluruh paket kiriman** (termasuk foto dan ucapan) ditahan menjadi `pending`.
3. **Zero Public Exposure untuk Konten Tertahan/Ditolak:** Status `pending` dan `rejected` tidak pernah tampil di galeri publik dan tidak pernah memperoleh signed URL publik.
4. **Kendali Admin Berkelanjutan:** Admin tetap dapat menyembunyikan kiriman `published`/`approved` (`-> rejected`), menyetujui `pending` (`-> approved`), menerbitkan kembali `rejected` (`-> approved`), serta menghapus permanen (`delete`).

### 1.2 Fitur Prototype yang Dipertahankan
Seluruh fitur inti pada [index.html](digitalk_by_momentalk/index.html) tetap dipertahankan:
- **Beranda & Cara Kerja (`#view-home`, `#how`):** `couple_names`, `event_date`, `welcome_message`, `cover_image_path` (via signed URL).
- **Capture the Moment (`#view-capture`):** Kamera (`getUserMedia`) & upload foto (JPG/PNG/WebP), `guest_name` (1–70 karakter), `wish` (1–600 karakter), pesan suara opsional (`MediaRecorder` + preview, dibatasi UX 60 detik & 5 MB), notice privasi, dan halaman sukses (`#view-success`) yang membedakan pesan *langsung tayang* vs *sedang ditinjau*.
- **Digital Memory Album (`#view-album`):** Counter jumlah kenangan, pencarian nama/ucapan, kartu galeri + pemutar audio, plus tombol *Laporkan*.
- **Admin Workspace (`#view-admin`):** Statistik acara, tab moderasi Model B, pengaturan acara, upload cover acara, riwayat audit, dan ekspor backup JSON khusus admin terautentikasi (`aal2`).

---

## 2. Alur Lengkap Tamu, Pelaporan, dan Admin (Final)

### 2.1 Alur Pengiriman Tamu (3-Langkah dengan Turnstile, Rate Limit, & Audio Opsional)

```mermaid
flowchart TD
    A["Tamu buka halaman event (slug)"] --> B["Frontend panggil get-public-gallery -> muat metadata event aktif & galeri"]
    B --> C["Tamu siapkan foto (<=10MB), nama, ucapan, audio opsional (<=5MB, <=60dtk) + token Turnstile"]
    C --> D["Step 1: POST create-guest-upload"]
    D --> E{"Turnstile valid, Upstash rate limit OK, event active, metadata size/MIME valid?"}
    E -- "Tidak" --> F["Tolak HTTP 400/403/429 (belum ada file/row)"]
    E -- "Ya" --> G["Server catat private.upload_intents + terbitkan Signed Upload URL (upsert=false)"]
    G --> H["Step 2: Upload file ke bucket private digitalk-media (Cache-Control: 60)"]
    H --> I{"Upload Storage berhasil?"}
    I -- "Gagal" --> J["Tampilkan error upload; tidak ada row DB"]
    I -- "Sukses" --> K["Step 3: POST submit-memory"]
    K --> L["Server cek upload_intent, event active, teks, ukuran aktual, magic bytes, & durasi audio <=60dtk"]
    L --> M{"Semua validasi teknis file & teks lulus?"}
    M -- "Tidak" --> N["Hapus file dari Storage via API; tolak HTTP 422"]
    M -- "Ya" --> O{"Tamu mengirim audio?"}
    O -- "Tidak (Foto + Teks saja)" --> P{"Provider foto & teks aktif?"}
    P -- "Belum aktif" --> Q["INSERT memories status='pending' (reason: moderation_provider_not_ready)"]
    P -- "Aktif" --> R{"Foto & Teks & Anti-Spam lolos bersih?"}
    R -- "Ya" --> S["INSERT memories status='published' + audit log"]
    R -- "Tidak / Error" --> Q
    O -- "Ya (Foto + Teks + Audio)" --> T{"Provider foto, teks, DAN audio aktif?"}
    T -- "Salah satu belum aktif" --> U["INSERT memories status='pending' (reason: audio_moderation_unavailable)"]
    T -- "Semua aktif" --> V{"Foto, Teks, Audio, & Anti-Spam semua lolos bersih?"}
    V -- "Ya" --> S
    V -- "Tidak / Error" --> Q
```

### 2.2 Alur Admin dengan MFA TOTP & AAL2

```mermaid
sequenceDiagram
    actor Admin as Admin Momentalk
    participant UI as Admin Dashboard UI
    participant Auth as Supabase Auth
    participant EF as Edge Functions Admin
    participant DB as Postgres (RLS AAL2)

    Admin->>UI: Login email + password
    UI->>Auth: signInWithPassword() -> Session AAL1
    UI->>Auth: mfa.getAuthenticatorAssuranceLevel()
    alt Belum pernah enroll TOTP (current=aal1, next=aal1)
        UI-->>Admin: Wajibkan Setup MFA TOTP (QR Code + Secret)
        Admin->>UI: Scan QR & masukkan kode 6 digit
        UI->>Auth: mfa.enroll() -> challenge() -> verify() -> Session AAL2
    else Sudah enroll TOTP (current=aal1, next=aal2)
        UI-->>Admin: Tampilkan layar Challenge MFA TOTP
        Admin->>UI: Masukkan kode 6 digit authenticator
        UI->>Auth: mfa.challenge() -> verify() -> Session AAL2
    end
    UI->>EF: Request admin-media-url / admin-moderate-memory / admin-event-cover (Bearer JWT AAL2)
    EF->>EF: Verifikasi JWT (getClaims/getUser), aal==='aal2', is_anonymous===false, cek admin_profiles
    EF->>DB: Jalankan query/mutasi sesuai privilege eksplisit
    DB-->>EF: Sukses (RLS AS RESTRICTIVE aal='aal2' terpenuhi)
```

---

## 3. Desain Status, Skema Database, dan Retensi Audit Log

### 3.1 Enum `public.memory_status` & Kontrol State Machine
Enum target: `'pending'`, `'approved'`, `'rejected'`, dan tambahan `'published'`.
- `DEFAULT` kolom `memories.status` tetap `'pending'::public.memory_status`.
- Frontend tidak pernah diizinkan mengirim atau mengubah `status`.
- Transisi status hanya terjadi di Edge Functions (`submit-memory`, `report-memory`, `admin-moderate-memory`):
  - `pending` -> `approved` (admin) | `rejected` (admin)
  - `published` -> `pending` (quarantine threshold laporan) | `rejected` (admin sembunyikan)
  - `approved` -> `rejected` (admin sembunyikan) | `pending` (admin tahan ulang)
  - `rejected` -> `approved` (admin terbitkan kembali)

### 3.2 Tabel & Kolom Tambahan + Konfigurasi Terpusat
1. **`public.memories`** *(kolom tambahan terukur)*:
   - `moderation_reason text NULL CHECK (char_length(moderation_reason) <= 500)`
   - `moderation_details jsonb NULL`
   - `moderated_at timestamptz NULL`
   - `moderated_by uuid NULL REFERENCES public.admin_profiles(user_id) ON DELETE SET NULL`
2. **`public.memory_reports`** *(anti-spam & klasifikasi laporan)*:
   - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
   - `memory_id uuid NOT NULL REFERENCES public.memories(id) ON DELETE CASCADE`
   - `category text NOT NULL CHECK (category IN ('spam_or_offtopic', 'inappropriate_or_harassment', 'privacy_request', 'severe_safety'))`
   - `severity text NOT NULL CHECK (severity IN ('low', 'medium', 'high'))` *(ditetapkan server dari `category`)*
   - `reason text NOT NULL CHECK (char_length(reason) >= 3 AND char_length(reason) <= 300)`
   - `reporter_hash text NOT NULL`
   - `ip_prefix_hash text NOT NULL`
   - `created_at timestamptz NOT NULL DEFAULT now()`
   - `UNIQUE (memory_id, reporter_hash)`
3. **`public.moderation_logs`** *(Audit Trail Persisten & Append-Only)*:
   - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
   - `memory_id uuid NOT NULL` *(tanpa `ON DELETE CASCADE`)*
   - `event_id uuid NOT NULL` *(tanpa `ON DELETE CASCADE`)*
   - `actor_type text NOT NULL CHECK (actor_type IN ('system', 'admin', 'guest_report'))`
   - `actor_id uuid NULL`
   - `action text NOT NULL CHECK (action IN ('auto_publish', 'auto_hold', 'approve', 'reject', 'hide', 'republish', 'delete', 'report_flagged', 'report_quarantine', 'report_dismissed', 'retention_purge'))`
   - `previous_status public.memory_status NULL`
   - `new_status public.memory_status NULL`
   - `reason text NULL CHECK (char_length(reason) <= 500)`
   - `metadata jsonb NULL`
   - `created_at timestamptz NOT NULL DEFAULT now()`
   - **Perlindungan Retensi & Archive-First:**
     - **Kebijakan Awal Retensi:** Audit log dipertahankan selama **24 bulan setelah event berstatus `'archived'`**.
     - **Archive-First Rule:** Event **harus diarsipkan (`status = 'archived'`) dan tidak langsung dihapus (`DELETE`)** apabila masih memiliki audit log dalam masa retensi 24 bulan. Guard di database (trigger `BEFORE DELETE` pada `public.events`) dan aplikasi menolak penghapusan event yang masih memiliki `moderation_logs` berumur < 24 bulan pasca-archive.
     - **Prosedur Penghapusan Permanen:** Setelah masa retensi 24 bulan pasca-archive terlampaui, pembersihan event/log dilakukan oleh prosedur retensi data terjadwal yang dijalankan dengan otoritas pemilik database (`postgres`), bukan dari UI operasional harian atau cascade delete.
4. **Schema Non-Exposed `private`:**
   - `private.upload_intents` (`id`, `event_id`, `photo_path`, `audio_path`, `expires_at`, `consumed_at`, `created_at`).
   - `private.moderation_config` *(opsional bila parameter perlu diubah dinamis tanpa redeploy Edge Function)*: menyimpan parameter terukur seperti `report_quarantine_threshold` (default `3`), `report_window_minutes` (default `30`), `auto_publish_photo_text_enabled` (default `false`), `auto_publish_audio_enabled` (default `false`), sehingga ambang batas dapat disesuaikan tanpa mengubah alur utama.

### 3.3 Index Database (Mempertahankan Index Production)
- **Dipertahankan dari Production & Baseline:** `events_status_idx`, `memories_event_status_idx`, `memories_event_submitted_idx`.
- **Index Baru V5:** partial index galeri publik `memories_public_gallery_idx` (`WHERE status IN ('published', 'approved')`), partial index antrean `memories_pending_queue_idx` (`WHERE status = 'pending'`), serta index `moderation_logs_memory_created_idx`, `moderation_logs_event_created_idx`, dan `memory_reports_memory_created_idx` (termasuk `memory_reports(memory_id, created_at DESC)` untuk hitung cepat jendela 30 menit).

---

## 4. Permission Matrix (Least Privilege — Tanpa `GRANT ALL`)

Seluruh privilege berlebih (`ALL`, `TRUNCATE`, `REFERENCES`, `TRIGGER`, `MAINTAIN`) dicabut dari `PUBLIC`, `anon`, `authenticated`, dan `service_role`. `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public` juga diubah agar objek baru tidak otomatis memberi izin ke role API.

| Objek Database | `PUBLIC` | `anon` | `authenticated` *(Wajib JWT valid; `aal2` untuk data sensitif)* | `service_role` *(Hanya Server / Edge Functions)* |
|---|---|---|---|---|
| `SCHEMA public` | `REVOKE ALL` | **NONE** *(atau `USAGE` minimal hanya jika dibutuhkan PostgREST; `anon` tidak punya akses ke satu pun tabel/fungsi di `public`)* | `USAGE` | `USAGE` |
| `SCHEMA private` | `REVOKE ALL` | **NONE** | **NONE** | `USAGE` |
| `public.events` | `REVOKE ALL` | **NONE** *(seluruh data publik event disalurkan lewat `get-public-gallery`)* | `SELECT, INSERT, UPDATE, DELETE` *(hanya admin `aal2` via RLS; tanpa `TRUNCATE`)* | `SELECT, INSERT, UPDATE, DELETE` |
| `public.memories` | `REVOKE ALL` | **NONE** | `SELECT` *(hanya admin `aal2` via RLS; mutasi via Edge Functions)* | `SELECT, INSERT, UPDATE, DELETE` |
| `public.admin_profiles` | `REVOKE ALL` | **NONE** | `SELECT` *(baris sendiri; diizinkan pada `aal1`/`aal2` untuk deteksi admin & alur enrollment/challenge MFA)* | `SELECT` saja |
| `public.moderation_logs` | `REVOKE ALL` | **NONE** | `SELECT` *(hanya admin `aal2` via RLS)* | `SELECT, INSERT` saja *(append-only)* |
| `public.memory_reports` | `REVOKE ALL` | **NONE** | `SELECT` *(hanya admin `aal2` via RLS)* | `SELECT, INSERT` saja *(tanpa `UPDATE, DELETE`)* |
| `private.upload_intents` | `REVOKE ALL` | **NONE** | **NONE** | `SELECT, INSERT, UPDATE, DELETE` |
| `private.moderation_config` | `REVOKE ALL` | **NONE** | **NONE** | `SELECT, UPDATE` *(atau `SELECT` saja, diubah oleh migration/`postgres`)* |
| `public.set_updated_at()` | `REVOKE EXECUTE` | **NONE** | **NONE** | **NONE** *(trigger internal)* |
| `public.is_digitalk_admin()` | *(Dihapus atau dipindah ke `private` dengan `REVOKE EXECUTE` dari `PUBLIC`, `anon`, `authenticated` — menutup advisor `0028` & `0029`)* | **NONE** | **NONE** | **NONE** *(RLS langsung memeriksa `admin_profiles`)* |

> **Konsistensi API Key:** Frontend publik & admin hanya memakai **Publishable Key (`sb_publishable_...`)** (atau legacy `anon` hingga masa transisi akhir 2026) pada header `apikey`. **Secret Key (`sb_secret_...`)** / legacy `service_role` hanya ada di Edge Function Secrets dan tidak pernah ada di frontend.

---

## 5. RLS Policy Matrix & Storage (Konsisten dengan MFA `aal2` & Public Event Data)

Seluruh tabel pada `public` dan `private` mengaktifkan RLS. Semua policy memakai `TO` eksplisit, `(select auth.uid())` / `(select auth.jwt())` untuk `initPlan`, serta `is_anonymous = false`.

### 5.1 RLS Tabel `public` & `private`

| Tabel | Jenis & Nama Policy | Operasi | Role (`TO`) | Kondisi |
|---|---|---|---|---|
| `public.admin_profiles` | `PERMISSIVE` `"admin reads own profile"` | `SELECT` | `authenticated` | `USING (user_id = (select auth.uid()) AND coalesce(((select auth.jwt())->>'is_anonymous')::boolean, false) = false)` *(mengizinkan `aal1` agar dashboard dapat mendeteksi kebutuhan enrollment/challenge TOTP)* |
| `public.events` | `RESTRICTIVE` `"require aal2 for events"` | `ALL` | `authenticated` | `USING ((select auth.jwt()->>'aal') = 'aal2') WITH CHECK ((select auth.jwt()->>'aal') = 'aal2')` |
| `public.events` | `PERMISSIVE` `"admins manage events"` *(atau terpisah SELECT/INSERT/UPDATE/DELETE)* | `SELECT, INSERT, UPDATE, DELETE` | `authenticated` | `coalesce(((select auth.jwt())->>'is_anonymous')::boolean, false) = false AND EXISTS (SELECT 1 FROM public.admin_profiles ap WHERE ap.user_id = (select auth.uid()))` |
| `public.events` | *(0 policy `anon`)* | `ALL` | `anon` | **Ditolak mutlak** — Metadata event publik disediakan eksklusif melalui `get-public-gallery`. |
| `public.memories` | `RESTRICTIVE` `"require aal2 for memories"` | `ALL` | `authenticated` | `USING ((select auth.jwt()->>'aal') = 'aal2')` |
| `public.memories` | `PERMISSIVE` `"admins select memories"` | `SELECT` | `authenticated` | `coalesce(((select auth.jwt())->>'is_anonymous')::boolean, false) = false AND EXISTS (SELECT 1 FROM public.admin_profiles ap WHERE ap.user_id = (select auth.uid()))` |
| `public.memories` | *(0 policy `anon`, 0 write policy `authenticated`)* | `ALL` | `anon`, `authenticated` (write) | **Ditolak mutlak** — Insert/update/delete melalui Edge Functions. |
| `public.moderation_logs` | `RESTRICTIVE` `"require aal2 for logs"` | `SELECT` | `authenticated` | `USING ((select auth.jwt()->>'aal') = 'aal2')` |
| `public.moderation_logs` | `PERMISSIVE` `"admins select moderation logs"` | `SELECT` | `authenticated` | `coalesce(((select auth.jwt())->>'is_anonymous')::boolean, false) = false AND EXISTS (SELECT 1 FROM public.admin_profiles ap WHERE ap.user_id = (select auth.uid()))` |
| `public.memory_reports` | `RESTRICTIVE` `"require aal2 for reports"` | `SELECT` | `authenticated` | `USING ((select auth.jwt()->>'aal') = 'aal2')` |
| `public.memory_reports` | `PERMISSIVE` `"admins select memory reports"` | `SELECT` | `authenticated` | `coalesce(((select auth.jwt())->>'is_anonymous')::boolean, false) = false AND EXISTS (SELECT 1 FROM public.admin_profiles ap WHERE ap.user_id = (select auth.uid()))` |
| `private.*` | *(0 policy untuk `anon`/`authenticated`)* | `ALL` | `anon`, `authenticated` | **Ditolak mutlak.** |

> **Catatan Teknis Docs Supabase MFA:** Policy `AS RESTRICTIVE` wajib dipasangkan dengan policy `PERMISSIVE`; ia tidak berdiri sendiri dan memastikan bahwa tidak ada akses apa pun pada `events`, `memories`, `moderation_logs`, maupun `memory_reports` sebelum sesi admin mencapai `aal2`.

### 5.2 Storage (`digitalk-media`)
- `public = false`, `file_size_limit = 10485760` (10 MB), `allowed_mime_types = ['image/jpeg', 'image/png', 'image/webp', 'audio/webm', 'audio/mp4', 'audio/mpeg', 'audio/ogg']`.
- **`storage.buckets` & `storage.objects`:** `0` policy untuk `anon` maupun `authenticated`.
- Upload tamu hanya lewat `createSignedUploadUrl` (`upsert: false`) dari `create-guest-upload` dengan opsi `cacheControl: '60'` saat upload.
- Download hanya lewat signed URL dari `get-public-gallery` (180s) atau `admin-media-url` (120s).

---

## 6. Spesifikasi Keputusan Teknis Terkunci

### 6.1 Report Protection (Anti-Abuse Konfigurabel)
- **Ambang Awal Standar:** **3 pelapor unik dalam 30 menit** (`report_quarantine_threshold = 3`, `report_window_minutes = 30`) pada item berstatus `'published'`.
- **Satu Laporan Biasa Tidak Menyembunyikan Foto:** Laporan ke-1 dan ke-2 hanya mencatat baris pada `public.memory_reports`, menulis log `report_flagged`, dan menaikkan indikator prioritas di Admin Dashboard. Status item tetap `'published'`.
- **Konfigurabel Tanpa Mengubah Alur Utama:** Ambang batas (`threshold`, `window_minutes`, dan batas circuit breaker) dibaca dari konfigurasi terpusat (`private.moderation_config` atau Edge Function env vars), sehingga dapat disesuaikan per kebutuhan operasional tanpa mengubah kode alur utama `report-memory`.
- **Perlindungan Tambahan untuk Foto `approved`:** Item berstatus `'approved'` telah diverifikasi manual oleh admin, sehingga **tidak** diturunkan otomatis oleh threshold laporan standar pengunjung (hanya mencatat laporan & flag prioritas tinggi untuk admin, serta dilindungi *circuit breaker* saat lonjakan massal agar *mass-report* tidak dapat menyembunyikan konten terverifikasi).
- **Lapisan Anti-Abuse Tambahan:** Wajib Turnstile valid, `UNIQUE(memory_id, reporter_hash)`, rate limit per `reporter_hash` dan `ip_prefix_hash` (`/24` atau `/48`), penolakan target `pending`/`rejected`, dan *circuit breaker* tingkat event saat banyak item dilaporkan serentak.

### 6.2 Rate Limiting — Evaluasi Arsitektur Upstash Redis (Belum Diintegrasikan)
- **Pilihan Utama:** **Upstash Redis** (HTTP/REST API kompatibel penuh dengan runtime serverless Deno Edge Functions Supabase dan direkomendasikan dalam dokumentasi resmi Supabase *Rate Limiting Edge Functions*).
- **Alasan Memilih Upstash Redis daripada Tabel Postgres:**
  - Operasi `INCR` + `EXPIRE` / *sliding window* atomik berjalan dalam hitungan milidetik di memori Redis tanpa membebani connection pool Postgres atau menimbulkan lock/bloat tabel saat trafik resepsi pernikahan memuncak bersamaan.
- **Kebutuhan Biaya & Konfigurasi (Untuk Perencanaan Sebelum Integrasi):**
  - **Biaya:** Model *Pay-As-You-Go* / Free Tier berbasis jumlah perintah (*commands*) dan penyimpanan kecil. Untuk pola tamu acara pernikahan (ribuan hingga puluhan ribu request per bulan), konsumsi perintah tetap kecil, namun memerlukan akun Upstash terpisah dengan peringatan kuota/billing aktif.
  - **Konfigurasi:**
    1. Buat database Redis di region terdekat dengan project Supabase (Asia Tenggara / Singapore) untuk menekan latensi.
    2. Simpan `UPSTASH_REDIS_REST_URL` dan `UPSTASH_REDIS_REST_TOKEN` **hanya** di Supabase Edge Function Secrets (tidak pernah di client).
    3. Skema key terisolasi per fungsi: `rl:upload:<ip>:<event_id>`, `rl:submit:<ip>:<event_id>`, `rl:gallery:<ip>:<slug>`, `rl:report:<ip_prefix>:<memory_id>`.
    4. Kebijakan kegagalan Redis: jika Upstash tidak dapat dijangkau/timeout pada fungsi mutasi sensitif (`create-guest-upload`, `report-memory`), terapkan *fail-safe* penolakan sementara atau fallback pembatasan konservatif; pada bacaan (`get-public-gallery`), gunakan batas konservatif atau *graceful degrade* yang termonitor.
- **Status:** **Belum diintegrasikan** pada tahap dokumen ini.

### 6.3 Anti-Bot — Cloudflare Turnstile & Peran CORS
- **Kandidat Utama:** **Cloudflare Turnstile** (didukung contoh resmi Edge Function Supabase `cloudflare-turnstile` dan integrasi Auth CAPTCHA Supabase).
- **Verifikasi Server-Side Wajib:** Setiap request mutasi publik (`create-guest-upload`, `submit-memory`, `report-memory`) wajib menyertakan `captcha_token` (untuk `create-guest-upload` & `report-memory`, serta token sesi/Turnstile pada `submit-memory`), yang diverifikasi server-side melalui `https://challenges.cloudflare.com/turnstile/v0/siteverify` menggunakan `CLOUDFLARE_TURNSTILE_SECRET_KEY` di Edge Function Secrets beserta `remoteip` dari header `x-forwarded-for`.
- **Posisi Keamanan CORS:** CORS **hanya** mengontrol domain browser yang diizinkan membaca respons lewat *fetch/XHR* (`Access-Control-Allow-Origin` allowlist domain Digitalk). **CORS BUKAN pengganti autentikasi dan BUKAN perlindungan anti-bot**, karena bot, script `curl`, maupun klien non-browser dapat memanggil endpoint Edge Function secara langsung tanpa mengirim atau mematuhi header CORS.

### 6.4 Public Event Data
- **Keputusan Final:** Seluruh metadata event publik (`id`, `slug`, `couple_names`, `event_date`, `welcome_message`, `status`, `cover_url` hasil signed URL) disediakan melalui **`get-public-gallery`** (atau endpoint publik khusus event bila diperlukan pemisahan ringan untuk halaman landing).
- `anon` memiliki **0 akses langsung** ke tabel `public.events` maupun `public.memories` di Postgres/PostgREST, sehingga permukaan Data API publik menjadi nol.

### 6.5 Signed URL, Cache-Control, dan Pembaruan URL di Frontend
- **Nilai Awal Resmi:**
  - **Public Signed URL (`get-public-gallery`):** `expiresIn = 180` detik (3 menit).
  - **Admin Signed URL (`admin-media-url`):** `expiresIn = 120` detik (2 menit).
  - **Cache-Control saat Upload (`uploadToSignedUrl`):** `cacheControl = '60'` (60 detik).
- **Sifat Pencabutan (Sesuai Docs Resmi Supabase Storage):**
  - Signed URL yang sudah diterbitkan **tetap valid dan dapat digunakan hingga waktu kedaluwarsa (`expiresIn`) habis** (dan cache edge/browser tetap bertahan hingga `cacheControl` habis), tidak terpengaruh oleh perubahan status DB atau rotasi Auth JWT signing key — **kecuali objek fisik dihapus dari bucket melalui Storage API** (`remove()`, plus `purgeCache()` pada Pro Plan ke atas yang berpropagasi <= 60 detik).
  - Konsekuensi operasional: aksi **Sembunyikan** (`rejected`) menghentikan penerbitan URL baru seketika namun menyisakan jendela maksimal ~180 detik pada URL yang sudah terpegang; untuk konten darurat/ilegal yang harus diputus seketika, admin menggunakan **Hapus Permanen** (`delete`).
- **Mekanisme Pembaruan URL di Frontend:**
  1. **Metadata Expiry di State Frontend:** Response `get-public-gallery` dan `admin-media-url` menyertakan `urls_expire_at` (epoch/ISO timestamp = waktu server + TTL).
  2. **Proactive Silent Refresh (Tab Aktif):** Untuk galeri publik (TTL 180s), frontend menjadwalkan pembaruan batch URL sekitar 30 detik sebelum kedaluwarsa (pada detik ke-150) **hanya** ketika `document.visibilityState === 'visible'` dan pengguna masih berada di halaman galeri/admin.
  3. **On-Demand / Visibility Resume Refresh:** Jika tab sempat dibiarkan di background lalu dibuka kembali setelah `Date.now() >= urls_expire_at - 15_000`, frontend langsung me-refresh batch signed URL sebelum memuat gambar/audio baru.
  4. **Reactive Error Fallback (Anti-Loop):** Jika elemen `<img>` atau `<audio>` memicu `onerror` karena URL kedaluwarsa (400/403), frontend melakukan **maksimal 1 kali** retry refresh URL per sesi item (dengan *debounce* batch) agar tidak memicu loop request apabila file memang sudah dihapus oleh moderator.

### 6.6 Media Limit & Validasi Server-Side Wajib
- **Batas Resmi:**
  - **Foto (Wajib):** Maksimal **10 MB** (`10.485.760` bytes), format `image/jpeg`, `image/png`, `image/webp`.
  - **Audio (Opsional):** Maksimal **5 MB** (`5.242.880` bytes) dan durasi maksimal **60 detik**, format `audio/webm`, `audio/mp4`, `audio/mpeg`, `audio/ogg`.
- **Penegakan Server-Side:**
  - Kompresi foto dan timer rekam 60 detik di frontend hanya membantu kenyamanan pengguna (*UX*).
  - `create-guest-upload` memvalidasi deklarasi tipe dan ukuran awal sebelum menerbitkan signed upload URL.
  - `submit-memory` memvalidasi file biner aktual di Storage: ukuran byte nyata (`<= 10 MB` foto, `<= 5 MB` audio), **magic bytes** header biner, dan durasi audio aktual `<= 60` detik (diperiksa di server dari header/kontainer media atau hasil STT/parser audio ringan; jika durasi tidak dapat diverifikasi pasti di server -> tahan ke `pending` atau tolak jika melebihi batas/corrupt). File invalid ditolak (`422`) dan langsung dihapus via Storage API.

### 6.7 MFA Admin (TOTP + AAL2) & Konsekuensi Implementasi
- **Kebijakan Resmi:**
  - Admin **direkomendasikan dan diwajibkan menggunakan MFA TOTP (App Authenticator)** bawaan Supabase Auth.
  - Operasi admin sensitif (membaca/memoderasi `memories`, mengelola `events`, melihat `moderation_logs` & `memory_reports`, memanggil `admin-media-url`, `admin-moderate-memory`, `admin-event-cover`) **wajib memiliki sesi `aal2`** yang ditegakkan di dua lapis: RLS `AS RESTRICTIVE` (`(select auth.jwt()->>'aal') = 'aal2'`) dan validasi JWT claims di Edge Functions.
- **Konsekuensi Implementasi pada Login & Dashboard:**
  1. **Alur Login Bertahap:** Setelah `signInWithPassword` (`aal1`), dashboard memanggil `supabase.auth.mfa.getAuthenticatorAssuranceLevel()`. Jika `nextLevel === 'aal1'` (belum enroll), admin **wajib diarahkan ke layar Enrollment TOTP** (scan QR / input secret -> `challenge` -> `verify`) sebelum dashboard menampilkan data acara/kiriman. Jika `currentLevel === 'aal1'` dan `nextLevel === 'aal2'`, admin diarahkan ke **layar Challenge TOTP** (kode 6 digit).
  2. **Manajemen Faktor di Dashboard:** Dashboard perlu menyediakan panel keamanan untuk melihat dan mencabut faktor TOTP lama (`listFactors` / `unenroll`), yang sesuai docs Supabase juga mensyaratkan sesi `aal2`.
  3. **Penanganan 403 `mfa_required`:** Apabila token `aal1` mencoba memanggil Edge Function admin, fungsi mengembalikan HTTP `403` dengan kode `mfa_required` sehingga UI mengarahkan ke verifikasi TOTP (bukan logout paksa yang membingungkan).
  4. **Pemulihan Darurat:** Harus tersedia SOP pemulihan apabila perangkat authenticator admin hilang (mis. memiliki minimal 2 akun admin terdaftar di `admin_profiles` atau reset faktor melalui Supabase Dashboard oleh pemilik proyek).

### 6.8 Provider Moderation & Masa Transisi
- **Tidak memilih provider AI tanpa evaluasi:** Pemilihan provider moderasi foto, teks bahasa Indonesia, dan STT/moderasi audio dilakukan pada fase evaluasi vendor terpisah (menilai biaya, akurasi bahasa Indonesia, privasi/*zero data retention*, dan latensi).
- **Aturan Fail-Safe Masa Transisi:**
  - Selama provider foto/teks belum terintegrasi dan teruji, `AUTO_PUBLISH_PHOTO_TEXT_ENABLED = false` -> **seluruh kiriman** berstatus `pending`.
  - Setelah provider foto dan teks terintegrasi serta teruji, `AUTO_PUBLISH_PHOTO_TEXT_ENABLED` dapat diaktifkan untuk **kiriman tanpa audio (`audio_path IS NULL`)**.
  - Selama provider STT/moderasi audio belum tersedia atau gagal, `AUTO_PUBLISH_AUDIO_ENABLED = false` -> **setiap kiriman yang menyertakan audio (`audio_path IS NOT NULL`) wajib berstatus `pending`**.
  - Dilarang mengklaim moderasi AI aktif sebelum integrasi nyata selesai dan diverifikasi.

---

## 7. Ringkasan Konsistensi Edge Functions (Final V5)

| Edge Function | `verify_jwt` & Auth | Verifikasi Keamanan | Rate Limit (Upstash Redis) | Akses DB (`service_role` Minimum) & Storage |
|---|---|---|---|---|
| **`create-guest-upload`** | `false` (Publik, `apikey` publishable) | Turnstile server-side wajib + CORS allowlist + cek `events.status = 'active'` + cek MIME & ukuran awal (foto <=10MB, audio <=5MB) | Ketat per IP & per event | `SELECT` `events`; `INSERT` `private.upload_intents`; `createSignedUploadUrl` (`upsert: false`, `cacheControl: '60'`) |
| **`submit-memory`** | `false` (Publik, `apikey` publishable) | Validasi `upload_intent`, `events.status = 'active'`, Turnstile/session, abaikan `status` dari klien, cek ukuran aktual + magic bytes + durasi audio <=60s | Ketat per IP + dedup hash konten | `SELECT, INSERT` `memories`; `UPDATE` `private.upload_intents`; `INSERT` `moderation_logs`; `remove()` Storage jika file invalid |
| **`get-public-gallery`** | `false` (Publik, `apikey` publishable) | Hanya `events.status = 'active'` & `memories.status IN ('published', 'approved')`; allowlist kolom publik (termasuk metadata event publik); tanpa kolom internal | Rate limit baca per IP | `SELECT` `events`, `memories`; batch `createSignedUrls(..., 180)` untuk foto, audio, & cover event |
| **`report-memory`** | `false` (Publik, `apikey` publishable) | Turnstile server-side wajib + cek target `events.status = 'active'` & `memories.status IN ('published','approved')` + `UNIQUE(memory_id, reporter_hash)` | Ketat per IP, `ip_prefix_hash`, & circuit breaker per event | `SELECT, INSERT` `memory_reports`; `UPDATE` `memories` (hanya jika `published` & threshold tercapai); `INSERT` `moderation_logs`; `SELECT` `private.moderation_config` |
| **`admin-media-url`** | `true` / `withSupabase({auth:'user'})` | JWT valid + `aal === 'aal2'` + `is_anonymous === false` + cek `public.admin_profiles` | Per `admin_user_id` | `SELECT` `admin_profiles`, `memories`, `events`; batch `createSignedUrls(..., 120)` |
| **`admin-moderate-memory`** | `true` / `withSupabase({auth:'user'})` | JWT valid + `aal === 'aal2'` + `is_anonymous === false` + cek `public.admin_profiles` + validasi state transition | Per `admin_user_id` | `SELECT, UPDATE, DELETE` `memories`; `INSERT` `moderation_logs`; `remove()` (+ `purgeCache()` Pro) Storage saat `delete` |
| **`admin-event-cover`** | `true` / `withSupabase({auth:'user'})` | JWT valid + `aal === 'aal2'` + `is_anonymous === false` + cek `public.admin_profiles` + cek magic bytes & ukuran <=10MB | Per `admin_user_id` | `SELECT, UPDATE` `events`; `createSignedUploadUrl` / `remove()` cover di Storage |

---

## 8. Migration Plan & Tahap Implementasi (Tetap Terstruktur, Belum Dieksekusi)

Struktur migration bertahap dari V4 dipertahankan sepenuhnya (tanpa mengubah [20261210000100_baseline_schema.sql](supabase/migrations/20261210000100_baseline_schema.sql), tanpa menjalankan SQL saat ini):
- **Migration A:** Rekonsiliasi idempotent index production (`events_status_idx`, `memories_event_status_idx`).
- **Migration B (Transaksi Terpisah):** `ALTER TYPE public.memory_status ADD VALUE IF NOT EXISTS 'published';`.
- **Migration C:** Penambahan 4 kolom moderasi pada `public.memories`, pembuatan `public.moderation_logs` (tanpa `ON DELETE CASCADE`, trigger *append-only*, trigger *archive-first* pada `public.events` selama masa retensi 24 bulan), pembuatan `public.memory_reports`, schema `private` (`upload_intents`, `moderation_config`), dan partial/audit indexes.
- **Migration D:** Pencabutan `ALL` & `TRUNCATE/REFERENCES/TRIGGER/MAINTAIN` untuk semua role termasuk `service_role`, penerapan `GRANT` eksplisit minimal per tabel, penghapusan akses `anon` pada `public.events` & `public.memories`, hardening `set_updated_at()` & penutupan `is_digitalk_admin()`, penerapan RLS `AS RESTRICTIVE` (`aal = 'aal2'`) untuk admin, serta penguncian `storage.objects`/`storage.buckets`.

*(Rujukan pengujian lengkap mengacu pada 16 skenario Test Plan V4 pada [DATABASE_SECURITY_HARDENING_PLAN_V4_REVIEWED.md](DATABASE_SECURITY_HARDENING_PLAN_V4_REVIEWED.md), dengan penyesuaian batas media 10 MB / 5 MB / 60 dtk, `anon` 0 akses ke `events`, verifikasi `aal2` pada fungsi & RLS admin, serta uji jalur tanpa audio vs dengan audio.)*

---

## 9. Ringkasan Status Keputusan Akhir

### 9.1 Daftar Keputusan yang Sudah Ditutup (Final — V5)

| No | Domain | Keputusan Final |
|---|---|---|
| **1** | **Model Publikasi** | Model B: Auto Publish dengan Hybrid Moderation; *fail-safe* ke `pending` apabila mencurigakan, gagal diperiksa, atau modul belum tersedia. |
| **2** | **Audio Opsional** | Kiriman tanpa audio (`audio_path IS NULL`) boleh berstatus `published` jika foto & teks lolos (saat provider foto & teks aktif). Kiriman dengan audio wajib lolos semua komponen; jika moderasi audio tidak tersedia/gagal -> seluruh kiriman menjadi `pending`. |
| **3** | **Ambang & Proteksi Laporan** | Ambang awal standar: **3 pelapor unik dalam 30 menit** pada item `published`, bersifat konfigurabel tanpa mengubah alur utama. Satu laporan tidak menyembunyikan foto; item `approved` tidak di-quarantine otomatis oleh laporan standar; tersedia *circuit breaker* event. |
| **4** | **Arsitektur Rate Limiting** | **Upstash Redis** dipilih sebagai arsitektur utama rate limiting Edge Functions (belum diintegrasikan). |
| **5** | **Arsitektur Anti-Bot & CORS** | **Cloudflare Turnstile** dipilih sebagai kandidat utama dengan verifikasi server-side wajib; CORS ditegaskan bukan pengganti autentikasi maupun anti-bot. |
| **6** | **Akses Data Event Publik** | Seluruh metadata event publik disajikan lewat **`get-public-gallery`** (atau endpoint publik khusus); `anon` tidak memiliki akses `SELECT` langsung ke `public.events` maupun `public.memories`. |
| **7** | **Signed URL & Cache-Control** | Nilai awal: Public **`180` detik**, Admin **`120` detik**, Upload **`Cache-Control: 60` detik**. URL lama tetap aktif sampai kedaluwarsa kecuali objek dihapus via Storage API; frontend menerapkan silent refresh + visibility refresh + retry max 1x. |
| **8** | **Batas Media** | Foto maksimal **10 MB**; Audio maksimal **5 MB** dan maksimal **60 detik**; seluruh batas divalidasi wajib di server (ukuran aktual, *magic bytes*, durasi). |
| **9** | **Audit Log & Retensi** | `moderation_logs` tanpa `ON DELETE CASCADE` (*append-only*), retensi awal **24 bulan setelah event `archived`**, event wajib diarsipkan dan tidak boleh langsung dihapus selama log retensi masih aktif, penghapusan permanen mengikuti prosedur retensi `postgres`. |
| **10** | **MFA Admin** | Menggunakan **MFA TOTP** Supabase Auth dengan kewajiban **`aal2`** di Edge Functions dan RLS `AS RESTRICTIVE` pada operasi admin sensitif (`admin_profiles` own-row `SELECT` diizinkan pada `aal1` untuk alur enrollment/challenge). |
| **11** | **Prinsip Privileges (`GRANT`)** | Tidak ada `GRANT ALL`; `service_role` hanya mendapat `GRANT` eksplisit minimal per tabel (`SELECT, INSERT` saja untuk audit/reports; `SELECT` saja untuk `admin_profiles`); `TRUNCATE/REFERENCES/TRIGGER/MAINTAIN` dicabut dari seluruh role. |

### 9.2 Daftar Keputusan yang Masih Membutuhkan Evaluasi Vendor / Pra-Implementasi

| No | Item | Apa yang Harus Dievaluasi sebelum Implementasi |
|---|---|---|
| **1** | **Vendor Moderasi Foto** | Evaluasi biaya per 1.000 gambar, akurasi deteksi NSFW/kekerasan/simbol kebencian, latensi, dan jaminan *zero data retention* privasi tamu pernikahan. |
| **2** | **Vendor Moderasi Teks (Bahasa Indonesia)** | Evaluasi akurasi pada bahasa Indonesia formal, slang/singkatan, konteks SARA, ketersediaan skor probabilitas zona abu-abu, biaya, dan privasi. |
| **3** | **Vendor Transkripsi / Moderasi Audio (STT)** | Evaluasi akurasi pengenalan suara bahasa Indonesia dengan latar bising acara pernikahan (`audio/webm`, `audio/mp4`, `audio/mpeg`, `audio/ogg`), biaya per menit, dan kecepatan proses (agar sesuai batas request Edge Functions). |
| **4** | **Provisioning & Tier Upstash Redis** | Penentuan paket (Free vs Pay-as-you-go), region cluster terdekat, batas anggaran bulanan, serta kebijakan batas rate limit per endpoint pasca-uji beban. |
| **5** | **Konfigurasi Widget Cloudflare Turnstile** | Pemilihan mode widget (*Managed* vs *Invisible*) pada UI tamu serta domain allowlist production/staging untuk Sitekey. |
