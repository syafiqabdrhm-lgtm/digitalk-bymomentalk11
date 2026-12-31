# DATABASE SECURITY HARDENING PLAN — DIGITALK BY MOMENTALK (VERSI 4 — REVIEWED)

**Arsitektur Target:** **Model B — Auto Publish dengan Hybrid Moderation**  
**Project Target:** `digitalk-production` (`project_ref`: `<PROD_PROJECT_REF>`)  
**Status Dokumen:** **Rancangan Revisi Terkini — Siap Review Final (Belum Dieksekusi)**  
**Tanggal Penyusunan:** 2026-12-17  
**Dokumen Sebelumnya:** [DATABASE_SECURITY_HARDENING_PLAN_V3_AUTO_PUBLISH.md](DATABASE_SECURITY_HARDENING_PLAN_V3_AUTO_PUBLISH.md)  
**Referensi Kondisi Awal:**
- [01_PRE_CHANGE_DATABASE_BACKUP_STATE.md](supabase/docs/01_PRE_CHANGE_DATABASE_BACKUP_STATE.md)
- [20261210000100_baseline_schema.sql](supabase/migrations/20261210000100_baseline_schema.sql)
- [backup_schema_before_hardening.sql](supabase/backups/backup_schema_before_hardening.sql)
- [BACKUP_VERIFICATION.txt](supabase/backups/BACKUP_VERIFICATION.txt)
- Prototype frontend: [index.html](digitalk_by_momentalk/index.html)

> **Batasan Ruang Lingkup Dokumen V4:**
> Dokumen ini adalah revisi menyeluruh atas rancangan V3 berdasarkan hasil tinjauan keamanan dan operasional. **Belum ada file migration aktual yang dibuat, belum ada SQL yang dijalankan, dan tidak ada perubahan pada database production, `baseline_schema.sql`, frontend prototype, PAT, maupun konfigurasi MCP.**

---

## Ringkasan Perubahan dari Versi 3 ke Versi 4

Revisi V4 menutup lima temuan kritis dari tinjauan V3 serta memastikan konsistensi penuh antara Permission Matrix, RLS, Storage, Edge Functions, dan skema audit:

| Area Evaluasi | Kondisi pada V3 | Perbaikan pada V4 (Reviewed) |
|---|---|---|
| **1. `service_role` Privileges** | Masih mencantumkan `GRANT ALL` pada tabel-tabel `public` dan `private` untuk `service_role` | Diganti dengan `GRANT` eksplisit minimal per tabel (`SELECT, INSERT, UPDATE, DELETE` hanya bila diperlukan; `SELECT` saja pada `admin_profiles`; `SELECT, INSERT` saja pada `moderation_logs` dan `memory_reports`). Privilege `TRUNCATE`, `REFERENCES`, `TRIGGER`, dan `MAINTAIN` dicabut dari seluruh role aplikasi (`anon`, `authenticated`, `service_role`). |
| **2. Report Abuse Protection** | Satu laporan tamu pada item `published` langsung memindahkan status menjadi `pending` (rentan penyalahgunaan massal) | Satu laporan biasa **tidak** otomatis menyembunyikan foto. Ditambahkan klasifikasi tingkat keseriusan (`severity`), threshold laporan unik (berdasarkan `reporter_hash` unik + jendela waktu), anti-bot wajib, rate limit bertingkat, circuit breaker per event, serta aturan khusus untuk quarantine sementara. |
| **3. Signed URL Revocation** | Hanya menyebut TTL pendek secara ringkas tanpa menjelaskan mekanisme pencabutan dan dampak CDN/cache | Dijelaskan secara eksplisit sesuai dokumentasi Supabase Storage: signed URL individual **tidak dapat dicabut** (dan tidak terpengaruh rotasi Auth JWT), masa berlaku token independen dari `cacheControl` CDN/browser, dampak URL lama pasca-`hide`/`reject`, serta mitigasi TTL pendek (2–5 mnt), `cacheControl` rendah, penghapusan objek via Storage API, dan `purgeCache` bila mendesak. |
| **4. Moderation Audit Log** | `moderation_logs.event_id` memakai `ON DELETE CASCADE` (menghapus event ikut memusnahkan seluruh audit log) | `ON DELETE CASCADE` dihapus dari `moderation_logs` (`memory_id` dan `event_id` disimpan sebagai UUID persisten tanpa cascade delete + snapshot metadata aman). Ditetapkan sifat *append-only* (`REVOKE UPDATE, DELETE`) dan prinsip retensi audit berjenjang. |
| **5. Provider Moderation** | Sudah menyebut belum terintegrasi, namun masih membuka celah opsi transisi yang belum cukup tegas | Ditegaskan sebagai aturan keras: **auto-publish dilarang aktif di production** sebelum provider moderasi benar-benar terintegrasi dan lulus uji. Selama masa transisi (atau untuk komponen yang belum terhubung providernya, mis. audio), seluruh kiriman wajib berstatus `pending`. Tidak ada klaim bahwa moderasi AI sudah berjalan. |

---

## Daftar Keputusan yang Masih Belum Final `[BELUM FINAL]`

Seluruh butir berikut ditandai **`[BELUM FINAL]`** dan wajib diputuskan sebelum fase implementasi kode dimulai:

1. **`[BELUM FINAL]` Pemilihan Vendor/Provider Moderasi Otomatis:** Belum ada provider moderasi foto, teks bahasa Indonesia, maupun STT/moderasi audio yang dipilih atau diintegrasikan. Pemilihan menunggu evaluasi biaya, akurasi bahasa Indonesia (termasuk slang), latensi, dan jaminan *zero data retention* privasi tamu.
2. **`[BELUM FINAL]` Aktivasi Bertahap Komponen Tanpa Audio vs Dengan Audio:** Menentukan apakah pada tahap awal pasca-integrasi provider foto + teks (jika STT audio belum siap), kiriman **tanpa audio** boleh masuk jalur `published` sementara kiriman **dengan audio** tetap ditahan ke `pending`, atau seluruhnya menunggu modul audio siap.
3. **`[BELUM FINAL]` Angka Threshold & Jendela Waktu `report-memory`:** Menentukan angka pasti threshold laporan unik untuk auto-quarantine (rekomendasi awal V4: `>= 3` pelapor unik dalam 30 menit untuk kategori standar, atau `>= 2` pelapor unik untuk kategori berat yang terkonfirmasi ulang oleh sinyal risiko, serta perilaku untuk item `approved` yang sudah diverifikasi admin).
4. **`[BELUM FINAL]` Backend Rate Limiting Edge Functions:** Memilih antara **Upstash Redis** (REST-based, sesuai contoh resmi Supabase Edge Functions) atau tabel Postgres **`private.rate_limits`** dengan pembersihan terjadwal.
5. **`[BELUM FINAL]` Mekanisme Anti-Bot Form Tamu:** Memilih **Cloudflare Turnstile** atau **hCaptcha** untuk `create-guest-upload`, `submit-memory`, dan `report-memory`, serta menentukan apakah diperlukan PIN acara opsional per event.
6. **`[BELUM FINAL]` Akses `anon` pada `public.events`:** Menentukan apakah seluruh pembacaan metadata event aktif juga disalurkan melalui `get-public-gallery` (paling seragam dan minim permukaan Data API) atau tetap mengizinkan `SELECT` `anon` khusus kolom aman pada event `active`.
7. **`[BELUM FINAL]` Nilai TTL & Batas Media Spesifik:** Menentukan TTL pasti signed URL publik (rekomendasi V4: 120–300 detik), signed URL admin (60–180 detik), nilai `cacheControl` objek Storage (60–300 detik), retensi log audit (rekomendasi awal 12–24 bulan pasca-event `archived`), retensi file yatim (24 jam), serta batas ukuran/durasi per jenis media (foto vs audio) di dalam batas global bucket 10 MB.
8. **`[BELUM FINAL]` Kewajiban MFA Admin (`aal2`):** Menentukan apakah akun admin diwajibkan mengaktifkan TOTP MFA dengan policy/validasi `aal2` sebelum memoderasi.

---

## 1. Keputusan Produk Resmi: Model B (Auto Publish dengan Hybrid Moderation)

### 1.1 Prinsip Dasar Model B
1. **Auto Publish Terkondisi (Hanya Setelah Provider Aktif & Teruji):** Foto, ucapan, dan audio yang lolos seluruh pemeriksaan otomatis **langsung berstatus `published`** dan tampil di galeri publik. Namun, **auto-publish dilarang diaktifkan di production sebelum layanan moderasi konten benar-benar terintegrasi dan diuji**.
2. **Fail-Safe Menuju `pending`:** Kiriman yang mencurigakan, berada di zona abu-abu, gagal diperiksa (timeout/error provider), atau dikirim selama masa transisi sebelum provider tersedia **wajib ditahan dengan status `pending`**.
3. **All-or-Nothing per Paket Kenangan:** Satu kiriman adalah satu paket atomik (`photo` wajib + `guest_name` + `wish` + `audio` opsional). Jika satu komponen bermasalah atau gagal diperiksa, seluruh paket ditahan di `pending`.
4. **Zero Public Exposure untuk Konten Tertahan/Ditolak:** Kiriman berstatus `pending` atau `rejected` tidak boleh muncul di galeri publik dan tidak boleh memperoleh signed URL publik.
5. **Kendali Admin & Perlindungan Laporan:** Admin dapat menyembunyikan kiriman yang sudah `published`/`approved`, menyetujui kiriman `pending`, menerbitkan kembali kiriman `rejected`, serta menghapus permanen. Laporan pengunjung melindungi galeri melalui ambang batas terverifikasi (bukan 1 laporan tunggal yang mudah disalahgunakan).

### 1.2 Fitur Prototype yang Dipertahankan
Seluruh fitur inti pada [index.html](digitalk_by_momentalk/index.html) tetap dipertahankan dalam rancangan backend V4:
- **Beranda & Cara Kerja (`#view-home`, `#how`):** Menampilkan `couple_names`, `event_date`, `welcome_message`, dan cover acara (`cover_image_path`).
- **Capture the Moment (`#view-capture`):** Kamera langsung (`getUserMedia`) atau upload galeri (JPG/PNG/WebP, kompresi klien opsional), nama tamu (`1–70` karakter), ucapan/doa (`1–600` karakter), pesan suara opsional (`MediaRecorder` + preview), dan halaman sukses (`#view-success`) yang membedakan pesan saat langsung tayang (`published`) vs menunggu pemeriksaan (`pending`).
- **Digital Memory Album (`#view-album`):** Counter jumlah kenangan, pencarian nama tamu/ucapan, kartu kenangan (foto, nama, ucapan, waktu, pemutar audio), ditambah tombol *Laporkan* yang aman.
- **Admin Workspace (`#view-admin`):** Statistik acara, pengelolaan daftar kiriman dengan alur moderasi Model B, pengaturan informasi acara, upload cover acara, dan ekspor backup JSON khusus admin terautentikasi.

---

## 2. Alur Lengkap Tamu, Pelaporan, dan Admin

### 2.1 Alur Pengiriman Kenangan Tamu

```mermaid
flowchart TD
    A["Tamu buka halaman event aktif"] --> B["Muat event & galeri via get-public-gallery"]
    B --> C["Siapkan foto (wajib), nama, ucapan, audio (opsional) + token anti-bot"]
    C --> D["Step 1: POST create-guest-upload"]
    D --> E{"Event active, CAPTCHA OK, rate limit OK, metadata file valid?"}
    E -- "Tidak" --> F["Tolak HTTP 400/403/429 (tidak ada file/row dibuat)"]
    E -- "Ya" --> G["Server buat upload_intent + path terisolasi + Signed Upload URL (upsert=false)"]
    G --> H["Step 2: Browser upload file ke bucket private digitalk-media"]
    H --> I{"Upload Storage sukses?"}
    I -- "Gagal" --> J["Tampilkan error upload; tidak ada row memories dibuat"]
    I -- "Sukses" --> K["Step 3: POST submit-memory"]
    K --> L["Validasi event active, upload_intent, teks, keberadaan file, ukuran & magic bytes"]
    L --> M{"File valid?"}
    M -- "Tidak" --> N["Hapus file invalid dari Storage via API; tolak HTTP 422"]
    M -- "Ya" --> O{"Provider moderasi aktif & AUTO_PUBLISH_ENABLED=true?"}
    O -- "Tidak (Masa Transisi)" --> P["INSERT memories status='pending' (reason: moderation_transition_pending) + audit log"]
    O -- "Ya" --> Q["Jalankan pipeline moderasi (teks + foto + audio + anti-spam)"]
    Q --> R{"Semua komponen LOLOS bersih?"}
    R -- "Ya" --> S["INSERT memories status='published' + audit log auto_publish"]
    R -- "Flagged / Uncertain / Error / Audio belum didukung" --> T["INSERT memories status='pending' + moderation_reason + audit log auto_hold"]
```

### 2.2 Alur Galeri Publik & Pelaporan Anti-Abuse (`report-memory`)

```mermaid
sequenceDiagram
    actor Guest as Pengunjung
    participant FE as Frontend Publik
    participant Gallery as Edge Function: get-public-gallery
    participant Report as Edge Function: report-memory
    participant DB as Postgres (service_role)
    participant Storage as digitalk-media (Private)

    Guest->>FE: Buka Digital Album
    FE->>Gallery: Request galeri (slug, cursor, q)
    Gallery->>DB: SELECT kolom publik events(active) & memories(published, approved)
    Gallery->>Storage: createSignedUrls(paths, TTL 120-300 detik)
    Storage-->>Gallery: Signed URLs berumur pendek
    Gallery-->>FE: Data galeri aman (tanpa metadata internal) + signed URLs

    opt Pengunjung melaporkan kiriman tayang
        Guest->>FE: Pilih kategori laporan + alasan + selesaikan anti-bot
        FE->>Report: POST { memory_id, severity_category, reason, captcha_token }
        Report->>DB: Verifikasi CAPTCHA, rate limit IP/reporter, & status memory in ('published','approved')
        Report->>DB: INSERT memory_reports (UNIQUE memory_id, reporter_hash)
        alt Laporan tunggal biasa / belum mencapai threshold
            Report->>DB: INSERT moderation_logs (action='report_flagged', status tetap)
            Report-->>FE: Laporan tercatat untuk prioritas tinjauan admin (galeri tidak langsung disembunyikan)
        else Threshold laporan unik tercapai pada item 'published' (dan tidak dalam circuit-breaker mass-attack)
            Report->>DB: UPDATE memories SET status='pending', moderation_reason='report_threshold_quarantine'
            Report->>DB: INSERT moderation_logs (action='report_quarantine', published -> pending)
            Report-->>FE: Kiriman ditahan sementara untuk tinjauan admin
        end
    end
```

### 2.3 Alur Admin Dashboard & Moderasi

```mermaid
flowchart LR
    A["Admin login Supabase Auth (non-anonymous)"] --> B["Dashboard verifikasi JWT + admin_profiles di Edge Functions"]
    B --> C["Tab: Antrean Pending | Dilaporkan | Terbit (Published/Approved) | Ditolak (Rejected) | Audit Log"]
    C --> D["Minta preview media via admin-media-url (Signed URL TTL 60-180 detik)"]
    D --> E["Periksa foto, audio, moderation_reason, moderation_details, & laporan"]
    E --> F{"Keputusan via admin-moderate-memory"}
    F -- "Terbitkan (pending -> approved)" --> G["Update status='approved' + audit log"]
    F -- "Terbitkan Kembali (rejected -> approved)" --> G
    F -- "Tolak / Sembunyikan" --> H["Update status='rejected' + alasan + audit log (URL publik lama habis saat TTL)"]
    F -- "Hapus Permanen" --> I["Hapus file via Storage API (+ purgeCache jika Pro) + delete row memories + audit log persisten"]
```

---

## 3. Perubahan Status dan Skema Database

### 3.1 Enum `public.memory_status` dan Aturan Transisi
Enum existing: `'pending'`, `'approved'`, `'rejected'`.  
Tambahan pada migration terpisah: **`'published'`**.

| Status | Penetapan | Tampil Publik? | Makna Operasional |
|---|---|---|---|
| `pending` | Default DB, `submit-memory` (flag/error/transisi), `report-memory` (saat threshold quarantine tercapai), atau `admin-moderate-memory` | **Tidak** | Belum diterbitkan atau ditahan sementara untuk menunggu pemeriksaan admin. |
| `published` | `submit-memory` *(hanya jika seluruh provider aktif & seluruh komponen bersih)* | **Ya** (event `active`) | Lolos pemeriksaan otomatis dan tampil di galeri publik. |
| `approved` | `admin-moderate-memory` | **Ya** (event `active`) | Disetujui atau diterbitkan kembali secara manual oleh admin. |
| `rejected` | `admin-moderate-memory` | **Tidak** | Ditolak atau disembunyikan oleh admin dan tidak tampil di galeri publik. |

**Kontrol Backend:**
- Kolom `public.memories.status` tetap memiliki `DEFAULT 'pending'::public.memory_status`.
- Frontend **tidak boleh** mengirim atau memodifikasi `status`; nilai `status` pada request tamu diabaikan/ditolak.
- State machine di `admin-moderate-memory` memvalidasi transisi yang sah (`pending -> approved | rejected`, `published -> rejected | pending`, `approved -> rejected | pending`, `rejected -> approved`). Pengembalian dari `rejected` selalu ke `approved` (bukan `published`), menandakan keputusan manual admin.

### 3.2 Perubahan Skema Tabel & Evaluasi Audit Log

#### A. `public.events` & `public.admin_profiles`
Struktur kolom dan constraint pada [20261210000100_baseline_schema.sql](supabase/migrations/20261210000100_baseline_schema.sql) dipertahankan utuh.

#### B. `public.memories` (Kolom Tambahan Beralasan Jelas)
Kolom existing (`id`, `event_id`, `guest_name`, `wish`, `photo_path NOT NULL`, `audio_path NULL`, `status`, `submitted_at`) dipertahankan, ditambah 4 kolom terukur:
1. `moderation_reason text NULL CHECK (char_length(moderation_reason) <= 500)` — Alasan ringkas penahanan/penolakan untuk admin.
2. `moderation_details jsonb NULL` — Hasil terstruktur per komponen (`photo`, `text`, `audio`, `spam`, `provider`, `transcript` opsional, `checked_at`) tanpa menambah kolom terpisah per sinyal.
3. `moderated_at timestamptz NULL` — Timestamp keputusan moderasi terakhir.
4. `moderated_by uuid NULL REFERENCES public.admin_profiles(user_id) ON DELETE SET NULL` — Admin pemutus terakhir (`NULL` untuk keputusan otomatis sistem).

#### C. `public.moderation_logs` (Evaluasi Relasi, Ketahanan Penghapusan, & Retensi Audit)

**Evaluasi atas V3:** Pada V3, `moderation_logs.event_id` memiliki `ON DELETE CASCADE`, yang berarti menghapus satu event akan menghapus seluruh jejak audit moderasi event tersebut. Hal ini bertentangan dengan integritas audit trail.

**Desain V4 yang Diperbaiki:**
- `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
- `memory_id uuid NOT NULL` — **Tanpa FK `ON DELETE CASCADE`**. Jika baris di `public.memories` dihapus permanen oleh admin (`delete`), seluruh riwayat modifikasi dan penghapusan untuk `memory_id` tersebut **tetap utuh** dan dapat dikorelasikan.
- `event_id uuid NOT NULL` — **Tanpa FK `ON DELETE CASCADE`** (berbeda dari V3). Jika suatu saat sebuah event dihapus (misalnya oleh maintenance/owner), riwayat audit tidak ikut terhapus secara diam-diam. (Sebagai gantinya, operasional normal menggunakan `events.status = 'archived'` dan hanya mengambil ringkasan `event_slug` ke dalam `metadata` saat event atau memory dihapus.)
- `actor_type text NOT NULL CHECK (actor_type IN ('system', 'admin', 'guest_report'))`
- `actor_id uuid NULL` — UUID admin (tanpa `ON DELETE CASCADE`; referensi historis tetap tersimpan walau admin dinonaktifkan, atau dipasangkan snapshot `actor_name` di `metadata`).
- `action text NOT NULL CHECK (action IN ('auto_publish', 'auto_hold', 'approve', 'reject', 'hide', 'republish', 'delete', 'report_flagged', 'report_quarantine', 'report_dismissed'))`
- `previous_status public.memory_status NULL`
- `new_status public.memory_status NULL`
- `reason text NULL CHECK (char_length(reason) <= 500)`
- `metadata jsonb NULL` — Menyimpan snapshot konteks aman saat penghapusan/aksi (mis. `event_slug`, `had_audio`, `report_count_at_action`, `actor_display_name`, hash path) — **dilarang** menyimpan salinan file atau teks penuh konten ilegal yang sengaja dihapus demi kepatuhan privasi.
- `created_at timestamptz NOT NULL DEFAULT now()`

**Prinsip Retensi & Immutability Audit Log:**
1. **Append-Only Mutlak di Aplikasi:** Role `anon`, `authenticated`, dan bahkan `service_role` hanya memiliki `INSERT` (untuk `service_role`) dan `SELECT`; tidak ada privilege `UPDATE` atau `DELETE` pada `public.moderation_logs`. Sebagai *defense in depth*, trigger `BEFORE UPDATE OR DELETE` dapat memblokir perubahan dari sesi aplikasi biasa.
2. **Retensi Berjenjang `[BELUM FINAL]`:** Log audit dipertahankan minimal **12–24 bulan** setelah status event menjadi `'archived'` (atau sejak event dibuat) untuk keperluan akuntabilitas admin, investigasi penyalahgunaan, dan sengketa konten. Setelah melewati masa retensi, penghapusan/anonimisasi hanya dilakukan oleh proses retensi terjadwal milik role pemilik database (`postgres`), bukan melalui cascade delete.

#### D. `public.memory_reports` (Mendukung Anti-Abuse & Severity)
- `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
- `memory_id uuid NOT NULL REFERENCES public.memories(id) ON DELETE CASCADE`
- `category text NOT NULL CHECK (category IN ('spam_or_offtopic', 'inappropriate_or_harassment', 'privacy_request', 'severe_safety'))`
- `severity text NOT NULL CHECK (severity IN ('low', 'medium', 'high'))` *(ditetapkan server berdasarkan `category`, bukan bebas dari klien)*
- `reason text NOT NULL CHECK (char_length(reason) >= 3 AND char_length(reason) <= 300)`
- `reporter_hash text NOT NULL` *(HMAC-SHA256 dari IP + User-Agent + server pepper; tidak menyimpan IP mentah)*
- `ip_prefix_hash text NOT NULL` *(hash prefix jaringan `/24` IPv4 atau `/48` IPv6 untuk mendeteksi laporan terkoordinasi dari jaringan yang sama)*
- `created_at timestamptz NOT NULL DEFAULT now()`
- `UNIQUE (memory_id, reporter_hash)` — Satu pelapor hanya dapat melaporkan satu kiriman satu kali.

#### E. Schema Non-Exposed `private`
- `private.upload_intents` (`id`, `event_id`, `photo_path`, `audio_path`, `expires_at`, `consumed_at`, `created_at`) — Memvalidasi path server-generated dan melacak file yatim.
- `private.rate_limits` *(hanya jika memakai backend rate limit Postgres — `[BELUM FINAL]`)* (`bucket_key`, `window_start`, `request_count`).

### 3.3 Index Database (Mempertahankan Index Production)
Seluruh index yang ada di production wajib dipertahankan (`CREATE INDEX IF NOT EXISTS ...`), ditambah index V4:
- **Existing Production:** `events_status_idx` (`public.events(status)`), `memories_event_status_idx` (`public.memories(event_id, status)`), `memories_event_submitted_idx` (`public.memories(event_id, submitted_at DESC)`).
- **Index Baru V4:**
  - `memories_public_gallery_idx` ON `public.memories` (`event_id`, `submitted_at` DESC) `WHERE status IN ('published', 'approved')`
  - `memories_pending_queue_idx` ON `public.memories` (`event_id`, `submitted_at` ASC) `WHERE status = 'pending'`
  - `moderation_logs_memory_created_idx` ON `public.moderation_logs` (`memory_id`, `created_at` DESC)
  - `moderation_logs_event_created_idx` ON `public.moderation_logs` (`event_id`, `created_at` DESC)
  - `memory_reports_memory_created_idx` ON `public.memory_reports` (`memory_id`, `created_at` DESC)

---

## 4. Permission Matrix (Least Privilege — Tanpa `GRANT ALL`)

Mengacu pada dokumentasi resmi Supabase (*Securing your API*, *API keys*) dan aturan *Principle of Least Privilege*:
1. **Tidak ada `GRANT ALL`** pada role mana pun (`anon`, `authenticated`, maupun `service_role`).
2. **Cabut privilege berbahaya (`TRUNCATE`, `REFERENCES`, `TRIGGER`, `MAINTAIN`)** dari `PUBLIC`, `anon`, `authenticated`, dan `service_role` pada seluruh tabel `public` (serta `private`), sekaligus memperbaiki `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public` agar tabel baru tidak otomatis mendapatkan privilege tersebut.
3. **Cabut akses `SELECT` langsung `anon` pada `public.memories`:** Seluruh bacaan galeri publik disalurkan melalui `get-public-gallery` agar kolom internal moderasi (`moderation_reason`, `moderation_details`, `moderated_by`) tidak pernah dapat diminta via PostgREST `?select=*`, serta agar rate limiting dan signed URL berjalan seragam di satu pintu.

### 4.1 Matriks Privileges Eksplisit per Role Postgres

| Objek | `PUBLIC` | `anon` | `authenticated` | `service_role` (Backend / Edge Functions) |
|---|---|---|---|---|
| `SCHEMA public` | `REVOKE ALL` | `USAGE` | `USAGE` | `USAGE` |
| `SCHEMA private` | `REVOKE ALL` | **NONE** | **NONE** | `USAGE` |
| `public.events` | `REVOKE ALL` | **NONE** *(atau `SELECT` saja jika opsi Data API event dipilih `[BELUM FINAL]`)* | `SELECT, INSERT, UPDATE, DELETE` *(hanya admin via RLS)* | `SELECT, INSERT, UPDATE, DELETE` *(tanpa `TRUNCATE, REFERENCES, TRIGGER, MAINTAIN`)* |
| `public.memories` | `REVOKE ALL` | **NONE** *(seluruh hak termasuk `SELECT` dan `TRUNCATE` dicabut)* | `SELECT` *(hanya admin via RLS; seluruh mutasi melalui Edge Functions)* | `SELECT, INSERT, UPDATE, DELETE` *(tanpa `TRUNCATE, REFERENCES, TRIGGER, MAINTAIN`)* |
| `public.admin_profiles` | `REVOKE ALL` | **NONE** | `SELECT` *(baris sendiri via RLS)* | `SELECT` saja *(read-only di runtime; tanpa `INSERT, UPDATE, DELETE, TRUNCATE`)* |
| `public.moderation_logs` | `REVOKE ALL` | **NONE** | `SELECT` *(hanya admin via RLS)* | `SELECT, INSERT` saja *(append-only; tanpa `UPDATE, DELETE, TRUNCATE`)* |
| `public.memory_reports` | `REVOKE ALL` | **NONE** | `SELECT` *(hanya admin via RLS)* | `SELECT, INSERT` saja *(tanpa `UPDATE, DELETE, TRUNCATE`)* |
| `private.upload_intents` | `REVOKE ALL` | **NONE** | **NONE** | `SELECT, INSERT, UPDATE, DELETE` *(tanpa `TRUNCATE, REFERENCES, TRIGGER, MAINTAIN`)* |
| `private.rate_limits` | `REVOKE ALL` | **NONE** | **NONE** | `SELECT, INSERT, UPDATE, DELETE` *(tanpa `TRUNCATE, REFERENCES, TRIGGER, MAINTAIN`)* |
| `public.set_updated_at()` | `REVOKE EXECUTE` | **NONE** | **NONE** | `NONE` *(dijalankan otomatis oleh trigger)* |
| `public.is_digitalk_admin()` *(bila dipertahankan atau dipindah ke `private`)* | `REVOKE EXECUTE` | **NONE** | `NONE` *(jika RLS mengecek langsung `public.admin_profiles`; bila masih dipakai RLS `authenticated`, batasi hanya `authenticated` dengan `SET search_path = ''` dan cek `(select auth.uid())`)* | `EXECUTE` |

> **Catatan API Keys:** Frontend publik & admin hanya menggunakan **Publishable Key (`sb_publishable_...`)** (atau legacy `anon` hingga masa transisi akhir 2026) pada header `apikey`. Admin juga mengirim user JWT di `Authorization: Bearer <jwt>`. **Secret Key (`sb_secret_...`)** / legacy `service_role` hanya ada di Edge Function Secrets (dan ditolak otomatis oleh API Gateway Supabase dengan HTTP 401 jika dipakai dari browser).

---

## 5. RLS Policy Matrix (Konsisten dengan Permission Matrix & Edge Functions)

Seluruh tabel pada `public` dan `private` mengaktifkan RLS (`ENABLE ROW LEVEL SECURITY`). Setiap policy:
- Menggunakan klausa `TO` eksplisit (`TO authenticated` / `TO anon`), bukan `auth.role()`.
- Membungkus `auth.uid()` dan `auth.jwt()` dalam `(select ...)` untuk mengaktifkan `initPlan` (mengatasi advisor `0003_auth_rls_initplan`).
- Memeriksa `coalesce(((select auth.jwt())->>'is_anonymous')::boolean, false) = false` agar user anonymous sign-in (jika suatu saat diaktifkan) tidak pernah lolos sebagai admin.
- Menghindari tumpang tindih policy `FOR ALL` + `FOR SELECT` pada role yang sama (mengatasi advisor `0006_multiple_permissive_policies`).
- Menghilangkan ketergantungan pada fungsi `SECURITY DEFINER` yang dapat dieksekusi `anon`/`authenticated` di schema `public` (mengatasi advisor `0028` dan `0029`) dengan melakukan pengecekan `EXISTS (SELECT 1 FROM public.admin_profiles ap WHERE ap.user_id = (select auth.uid()))` langsung pada policy.

### 5.1 RLS Tabel `public` & `private`

| Tabel | Policy | Operasi | Role (`TO`) | Kondisi `USING` | Kondisi `WITH CHECK` |
|---|---|---|---|---|---|
| `public.admin_profiles` | `"admin reads own profile"` | `SELECT` | `authenticated` | `user_id = (select auth.uid()) AND coalesce(((select auth.jwt())->>'is_anonymous')::boolean, false) = false` | — |
| `public.events` | `"admins select events"` | `SELECT` | `authenticated` | `coalesce(((select auth.jwt())->>'is_anonymous')::boolean, false) = false AND EXISTS (SELECT 1 FROM public.admin_profiles ap WHERE ap.user_id = (select auth.uid()))` | — |
| `public.events` | `"admins insert events"` | `INSERT` | `authenticated` | — | Sama seperti di atas |
| `public.events` | `"admins update events"` | `UPDATE` | `authenticated` | Sama seperti di atas | Sama seperti di atas |
| `public.events` | `"admins delete events"` | `DELETE` | `authenticated` | Sama seperti di atas | — |
| `public.events` | *(Opsional `[BELUM FINAL]`)* `"anon reads active events"` | `SELECT` | `anon` | `status = 'active'::public.event_status` *(atau 0 policy bila event juga lewat `get-public-gallery`)* | — |
| `public.memories` | `"admins select memories"` | `SELECT` | `authenticated` | `coalesce(((select auth.jwt())->>'is_anonymous')::boolean, false) = false AND EXISTS (SELECT 1 FROM public.admin_profiles ap WHERE ap.user_id = (select auth.uid()))` | — |
| `public.memories` | *(Tidak ada policy `anon`, tidak ada write policy `authenticated`)* | `ALL` | `anon`, `authenticated` (write) | *Ditolak mutlak; seluruh insert tamu lewat `submit-memory` & moderasi admin lewat `admin-moderate-memory`* | *Ditolak mutlak* |
| `public.moderation_logs` | `"admins select moderation logs"` | `SELECT` | `authenticated` | `coalesce(((select auth.jwt())->>'is_anonymous')::boolean, false) = false AND EXISTS (SELECT 1 FROM public.admin_profiles ap WHERE ap.user_id = (select auth.uid()))` | — |
| `public.memory_reports` | `"admins select memory reports"` | `SELECT` | `authenticated` | `coalesce(((select auth.jwt())->>'is_anonymous')::boolean, false) = false AND EXISTS (SELECT 1 FROM public.admin_profiles ap WHERE ap.user_id = (select auth.uid()))` | — |
| `private.*` | *(0 policy untuk `anon`/`authenticated`)* | `ALL` | `anon`, `authenticated` | *Ditolak mutlak; schema `private` tidak diekspos di Data API* | *Ditolak mutlak* |

### 5.2 Storage (`storage.buckets` dan `storage.objects`)
- Bucket `digitalk-media`: `public = false`, `file_size_limit = 10485760` (10 MB), `allowed_mime_types = ['image/jpeg', 'image/png', 'image/webp', 'audio/webm', 'audio/mp4', 'audio/mpeg', 'audio/ogg']`.
- **`storage.buckets` & `storage.objects`:** **0 policy terbuka untuk `anon` maupun `authenticated`.**
  - Tamu mengunggah file **hanya** menggunakan signed upload URL (`createSignedUploadUrl` dengan `upsert: false`) dari `create-guest-upload`.
  - Pengunjung mengunduh file **hanya** menggunakan signed download URL dari `get-public-gallery`.
  - Admin mempreview media & mengelola cover **hanya** melalui `admin-media-url` dan `admin-event-cover`.

---

## 6. Automated Moderation & Aturan Masa Transisi

### 6.1 Aturan Keras Masa Transisi (Pre-Provider Integration)
1. **Tidak Ada Klaim AI Aktif:** Sampai dokumen ini disusun, **belum ada provider moderasi AI (foto, teks NLP, atau STT/audio) yang diintegrasikan**. Tidak boleh ada dokumentasi, komentar kode, atau pesan UI yang menyatakan moderasi AI sudah berjalan.
2. **Auto-Publish Dilarang Aktif Sebelum Provider Teruji:** Di production, flag server `AUTO_PUBLISH_ENABLED` **wajib bernilai `false`** hingga provider moderasi konten nyata selesai diintegrasikan, diuji akurasinya pada data bahasa Indonesia, dan lulus uji *fail-safe* di staging.
3. **Mode Transisi Fail-Safe:** Selama `AUTO_PUBLISH_ENABLED = false` (atau bila provider belum terhubung), `submit-memory` tetap menjalankan seluruh validasi keamanan keras (event aktif, ukuran, *magic bytes*, panjang teks, anti-spam, CAPTCHA), kemudian menyimpan seluruh kiriman yang valid dengan status **`pending`** dan `moderation_reason = 'moderation_transition_pending'`.
4. **Celah Audio Paruh-Jalan:** Apabila di masa depan provider moderasi foto dan teks sudah aktif sementara STT/moderasi audio belum siap, kiriman yang menyertakan `audio_path` **wajib tetap masuk `pending`** (`audio_moderation_unavailable`) agar tidak terjadi penyelundupan ujaran terlarang lewat pesan suara (`[BELUM FINAL]` untuk izin auto-publish foto+teks saja sementara itu).

### 6.2 Pipeline 7 Layer Pemeriksaan di `submit-memory`
1. **Validasi Event Aktif:** Tolak (`403`/`404`) jika event berstatus `draft`, `archived`, atau tidak cocok dengan `upload_intent`.
2. **Validasi Format & Ukuran File Aktual:**
   - Periksa keberadaan file pada prefix terisolasi `events/<event_id>/submissions/<submission_uuid>/`.
   - Verifikasi ukuran byte aktual dan **magic bytes** biner (JPEG `FF D8 FF`, PNG `89 50 4E 47 0D 0A 1A 0A`, WebP `RIFF....WEBP`, WebM `1A 45 DF A3`, MP4 `....ftyp`, MP3 `ID3`/`FF FB`, OGG `OggS`).
   - File invalid ditolak (`422`) dan **langsung dihapus** dari Storage via Storage API.
   - **Prinsip Penting:** Validasi MIME, ukuran, dan *magic bytes* hanya membuktikan keaslian format file, **bukan keamanan isi konten**.
3. **Pemeriksaan Foto:** Deteksi NSFW/eksplisit, kekerasan, simbol kebencian melalui API moderasi gambar eksternal (async I/O untuk menghormati batas CPU 2 detik dan RAM 256 MB Edge Functions Supabase). Flagged/uncertain -> `pending`.
4. **Pemeriksaan Teks (`guest_name` + `wish`):** Normalisasi Unicode/zero-width char + filter deterministik lokal (kata terlarang ID/EN, URL spam/judi/phishing) + NLP/AI text moderation bahasa Indonesia. Flagged/uncertain -> `pending`.
5. **Pemeriksaan Audio (Jika Ada `audio_path`):** Validasi durasi/ukuran + transkripsi STT bahasa Indonesia -> teruskan transkrip ke pipeline pemeriksaan teks. Gagal STT/belum tersedia/flagged -> `pending`.
6. **Deteksi Spam & Penyalahgunaan:** Verifikasi anti-bot token, rate limit per IP/event, serta deteksi duplikasi hash foto atau teks berulang dalam jendela waktu singkat.
7. **Penanganan Kegagalan Provider & Paket Atomik:** Timeout ketat (5–8 detik). Error/timeout/rate-limit provider **tidak pernah** menyebabkan auto-publish; status wajib `'pending'`. Status `'published'` hanya diberikan jika **semua** komponen bersih (`All-or-Nothing`).

### 6.3 Rekomendasi Kriteria Layanan Moderasi `[BELUM FINAL]`
Evaluasi vendor dilakukan sebelum memilih/mengintegrasikan provider berdasarkan:
- **Akurasi Bahasa Indonesia:** Pemahaman kata kasar, singkatan, bahasa gaul, dan konteks SARA pada teks maupun audio resepsi pernikahan.
- **Privasi & Zero Data Retention:** Foto tamu pernikahan dan anak-anak tidak boleh dipakai untuk pelatihan model pihak ketiga; retensi payload di vendor harus nol/minimal.
- **Biaya & Latensi:** Biaya per gambar/teks/menit audio yang terukur untuk lonjakan akhir pekan, serta latensi total < 2–3 detik.

---

## 7. Storage, Signed URL Revocation, & Mitigasi Cache

### 7.1 Keterbatasan Teknis Signed URL pada Supabase Storage
Mengacu langsung pada dokumentasi resmi Supabase Storage (*Serving assets from Storage* & *Smart CDN*):
1. **Tidak Ada Pencabutan Individual:** Storage signed URL ditandatangani dengan *internal Storage signing key* proyek yang terpisah dari Auth JWT signing key. **Signed URL individual tidak dapat di-revoke setelah dibuat.** Mengubah status row DB (`published` -> `rejected`/`pending`), menonaktifkan legacy API keys, atau merotasi Auth JWT signing key **tidak** membatalkan signed URL yang sudah terlanjur dikirim ke klien.
2. **Independensi Token Expiry vs Cache CDN/Browser:** Pada Smart CDN (Pro Plan ke atas), setiap signed URL (`?token=...`) di-cache secara terpisah di edge node CDN. Masa berlaku token (`expiresIn`) dan durasi cache respons (`cacheControl`) bersifat **independen**. Respons yang sudah ter-cache di edge CDN atau browser dapat terus disajikan sampai `cacheControl` habis, meskipun token URL sudah kedaluwarsa.

### 7.2 Dampak Operasional Saat Konten Disembunyikan / Ditolak
- Saat admin menekan **Sembunyikan** (`rejected`) atau sistem melakukan *auto-quarantine* (`pending`), `get-public-gallery` **seketika berhenti** menyertakan item tersebut dan tidak lagi menerbitkan signed URL baru.
- Namun, pengunjung yang sebelumnya sudah memuat galeri (atau menyalin URL gambar/audio) **masih memiliki jendela akses sementara** hingga batas `max(expiresIn, cacheControl)` berakhir.

### 7.3 Mitigasi Berlapis di V4
1. **Perpendek TTL Signed URL:**
   - **Publik (`get-public-gallery`):** Rekomendasi `[BELUM FINAL]` **`expiresIn = 120–300` detik (2–5 menit)** (diperketat dari 5–15 menit di V3). Frontend cukup meminta refresh batch URL bila pengguna aktif melihat album melebihi 4 menit.
   - **Admin (`admin-media-url`):** Rekomendasi `[BELUM FINAL]` **`expiresIn = 60–180` detik (1–3 menit)**.
2. **Atur `cacheControl` Rendah saat Upload:**
   - Pada `digitalk-media` (bucket private dengan moderasi dinamis), **jangan** gunakan `cacheControl` panjang (seperti default 3600 detik / 1 jam atau lebih). Tetapkan `cacheControl` rendah saat `uploadToSignedUrl`, misalnya **`60–300` detik** (`[BELUM FINAL]`), agar edge CDN dan browser tidak menahan salinan foto yang baru ditarik moderator.
3. **Prosedur Pemutusan Akses Darurat (Penghapusan Objek + CDN Purge):**
   - Jika konten bersifat sangat berbahaya/ilegal sehingga **tidak boleh menunggu** sisa TTL 2–5 menit, admin tidak cukup hanya menekan **Sembunyikan** (`rejected`), melainkan harus menjalankan **Hapus Permanen** (`delete`).
   - Sesuai dokumentasi *Smart CDN*: **menghapus objek dari bucket via Storage API** (`supabaseAdmin.storage.from('digitalk-media').remove([paths])`) memutus seluruh signed URL objek tersebut sekaligus memicu invalidasi CDN di seluruh edge node (propagasi hingga **60 detik**). Pada Pro Plan ke atas, backend juga memanggil `supabaseAdmin.storage.from('digitalk-media').purgeCache(path)` (membutuhkan secret key) untuk mempercepat purge cache edge.
4. **Penanganan Kegagalan Upload & File Yatim:**
   - Gunakan `upsert: false` pada `createSignedUploadUrl`.
   - File invalid di `submit-memory` langsung dihapus via Storage API.
   - `private.upload_intents` yang kedaluwarsa (> 24 jam dan `consumed_at IS NULL`) dibersihkan oleh job terjadwal yang memanggil Storage API `remove()` (tidak pernah `DELETE FROM storage.objects` lewat SQL agar objek fisik di S3 tidak tertinggal).

---

## 8. Perlindungan Penyalahgunaan Laporan (`report-memory`)

### 8.1 Prinsip Anti-Abuse
Satu pengunjung biasa **tidak boleh** memiliki kemampuan menyembunyikan foto tamu lain secara sepihak dengan satu klik *Laporkan*. Mekanisme `report-memory` di V4 dirancang dengan empat lapis perlindungan:

1. **Anti-Bot & Validasi Target:**
   - Wajib menyertakan token CAPTCHA (`[BELUM FINAL]`: Turnstile/hCaptcha) yang diverifikasi server.
   - Target `memory_id` wajib milik event `active` dan berstatus `'published'` atau `'approved'` (menolak item `pending`/`rejected` agar penyerang tidak bisa memetakan ID kiriman tersembunyi).
2. **Rate Limit & Deduplikasi Ketat:**
   - `UNIQUE (memory_id, reporter_hash)` pada `public.memory_reports`: 1 pelapor (`IP + User-Agent` hash) hanya dihitung 1 kali per kiriman.
   - Rate limit per `reporter_hash` / IP (mis. maks 5 laporan per jam) dan per `ip_prefix_hash` (`/24` IPv4 atau `/48` IPv6) untuk meredam laporan dari satu Wi-Fi acara / botnet lokal yang sama.
3. **Klasifikasi Keseriusan & Threshold Quarantine `[BELUM FINAL]`:**
   - **Laporan Biasa (`severity: 'low'` / `'medium'`):** 1–2 laporan **tidak** menyembunyikan foto. Status tetap `'published'`, log `report_flagged` dicatat, dan item naik ke tab/indikator *"Dilaporkan"* di Admin Dashboard.
   - **Auto-Quarantine Sementara (`published` -> `pending`):** Hanya dipicu apabila:
     - Mencapai **`>= 3` pelapor unik** (dengan `ip_prefix_hash` berbeda atau terverifikasi non-burst) dalam jendela 30 menit pada item `'published'`; **ATAU**
     - Ada laporan kategori **`high` (`severe_safety`)** yang memenuhi syarat ganda: **`>= 2` pelapor unik**, atau `1` laporan yang memicu **re-evaluasi otomatis provider moderasi** dan menghasilkan skor risiko di atas ambang batas (jadi klaim sepihak tanpa konfirmasi tidak pernah langsung menyembunyikan galeri).
   - **Perlindungan Item `approved`:** Item yang sudah disetujui manual oleh admin (`approved`) **tidak** di-quarantine otomatis oleh laporan tamu (atau hanya di-flag prioritas tinggi untuk admin), mencegah aksi *mass-report* menjatuhkan konten yang telah diverifikasi admin.
4. **Circuit Breaker Tingkat Event:**
   - Jika dalam waktu singkat (mis. 5 menit) terjadi lonjakan laporan pada banyak item sekaligus dalam satu event (indikasi serangan sabotase galeri), sistem **menonaktifkan sementara auto-quarantine** untuk event tersebut, tetap mencatat laporan ke `memory_reports`, dan mengirim peringatan prioritas ke Admin Dashboard.

---

## 9. Spesifikasi Edge Functions (Konsisten dengan Auth & Privileges)

### 9.1 Standar Autentikasi & Keamanan
- **Secret Key Server-Side Only:** Memakai `SUPABASE_SECRET_KEYS` (atau `SUPABASE_SERVICE_ROLE_KEY` selama transisi) hanya di Edge Function.
- **`verify_jwt` & Verifikasi Token:**
  - Fungsi tamu publik (`create-guest-upload`, `submit-memory`, `get-public-gallery`, `report-memory`): `verify_jwt = false` pada `supabase/config.toml` karena dipanggil tanpa user JWT (memakai `sb_publishable_...` pada `apikey`), dilindungi dengan CORS origin allowlist, validasi payload ketat, CAPTCHA, dan rate limiting.
  - Fungsi admin (`admin-media-url`, `admin-moderate-memory`, `admin-event-cover`): **JANGAN pernah mematikan verifikasi auth untuk mengatasi error.** Gunakan verifikasi JWT ketat (`verify_jwt = true` atau verifikasi eksplisit di awal handler via `supabase.auth.getClaims()`/`getUser()` jika memakai asymmetric JWT signing keys / `@supabase/server` `withSupabase({ auth: 'user' })`), tolak jika `is_anonymous === true`, dan wajib cek keberadaan `sub` di `public.admin_profiles`.

### 9.2 Ringkasan Tanggung Jawab per Edge Function

| Fungsi | Auth & Otorisasi | Rate Limit & Anti-Bot | Tanggung Jawab & Akses DB/Storage |
|---|---|---|---|
| **`create-guest-upload`** | Publik (`verify_jwt = false`); cek `events.status = 'active'` | CAPTCHA wajib + rate limit ketat per IP & per event | Validasi metadata MIME/size; catat `private.upload_intents`; buat path terisolasi + `createSignedUploadUrl(..., { upsert: false })` |
| **`submit-memory`** | Publik (`verify_jwt = false`); cek `events.status = 'active'`; abaikan/tolak `status` dari request | Rate limit per IP + dedup hash foto/ucapan | Cek `upload_intent`; cek ukuran aktual & **magic bytes**; hapus jika invalid; hormati `AUTO_PUBLISH_ENABLED` & 7 layer moderasi; `INSERT` `memories` & `moderation_logs` |
| **`get-public-gallery`** | Publik (`verify_jwt = false`); hanya `events.status = 'active'` & `memories.status IN ('published', 'approved')` | Rate limit baca per IP | Allowlist kolom publik (tanpa metadata moderasi/alasan); pagination; batch `createSignedUrls` TTL 120–300 dtk untuk foto, audio, & cover event |
| **`report-memory`** | Publik (`verify_jwt = false`); target harus `events.status = 'active'` & `memories.status IN ('published', 'approved')` | CAPTCHA wajib + rate limit per IP/prefix + `UNIQUE(memory_id, reporter_hash)` + circuit breaker | Simpan `memory_reports`; hanya quarantine (`published -> pending`) jika threshold/konfirmasi risiko terpenuhi; catat `moderation_logs` |
| **`admin-media-url`** | JWT valid (`getClaims()`/`getUser()`, non-anonymous) + `admin_profiles` | Rate limit per `admin_user_id` | Batch `createSignedUrls` TTL 60–180 dtk untuk media status apa pun (`pending`, `published`, `approved`, `rejected`, cover event) |
| **`admin-moderate-memory`** | JWT valid + `admin_profiles` | Rate limit per `admin_user_id` | Validasi state transition (`approve`, `reject`, `hide`, `republish`, `delete`); update `memories`; bila `delete`, hapus file Storage via API (+ `purgeCache` opsional) sebelum/bersama hapus row; selalu `INSERT` `moderation_logs` |
| **`admin-event-cover`** | JWT valid + `admin_profiles` | Rate limit per `admin_user_id` | Kelola signed upload URL cover event, validasi magic bytes, update `events.cover_image_path`, hapus cover lama via Storage API |

---

## 10. Rancangan Admin Dashboard

Mengacu pada layout prototype `#view-admin` di [index.html](digitalk_by_momentalk/index.html) dengan pengelompokan operasional Model B:
1. **Ringkasan Statistik:** Total kiriman, `published`, `approved`, `pending` (antrean tinjauan), `dilaporkan` (termasuk item `published`/`approved` yang memiliki laporan aktif), `rejected`, pesan suara.
2. **Bagian Galeri Sudah Dipublikasikan (`published` & `approved`):** Badge pembeda otomatis vs disetujui manual + indikator jumlah laporan jika ada. Tombol: **Sembunyikan** (`-> rejected`), **Hapus** (permanen).
3. **Bagian Antrean Pemeriksaan (`pending`):** Memprioritaskan item hasil `report_threshold_quarantine` di urutan teratas, diikuti antrean moderasi tertahan/transisi. Tombol: **Terbitkan** (`-> approved`), **Tolak** (`-> rejected`), **Hapus**.
4. **Bagian Ditolak / Disembunyikan (`rejected`):** Tombol: **Terbitkan Kembali** (`-> approved`), **Hapus**.
5. **Detail Alasan Penahanan & Preview Aman:** Menampilkan `moderation_reason`, rincian `moderation_details` (termasuk transkrip audio bila ada), daftar alasan dari `memory_reports`, serta preview foto & audio melalui signed URL `admin-media-url` (TTL 60–180 detik).
6. **Riwayat Tindakan Moderasi Admin (`moderation_logs`):** Menampilkan log kronologis yang tetap utuh meskipun item atau event terkait mengalami perubahan/penghapusan.
7. **Pengaturan Acara & Ekspor JSON:** Form pengaturan acara (`couple_names`, `event_date`, `welcome_message`, `status`, cover event via `admin-event-cover`) dan tombol **Ekspor JSON** khusus admin terautentikasi.

---

## 11. Test Plan (16 Skenario Pengujian Wajib)

Seluruh skenario berikut diuji pada Supabase Local / Staging Branch sebelum cutover production:

| No | Skenario | Kondisi / Aksi | Hasil yang Diharapkan |
|---|---|---|---|
| **1** | Kiriman normal otomatis `published` *(saat provider aktif & `AUTO_PUBLISH_ENABLED=true`)* | Foto, teks, dan audio (atau tanpa audio) lolos seluruh pemeriksaan otomatis pada event `active`. | Row `memories` tersimpan dengan `status = 'published'`, log `auto_publish` tercatat, tampil di `get-public-gallery`. |
| **2** | Masa transisi pra-provider (`AUTO_PUBLISH_ENABLED=false`) | Kirim foto & teks valid saat provider moderasi belum terintegrasi. | Row `memories` **wajib** berstatus `'pending'` (`moderation_transition_pending`), tidak tampil di `get-public-gallery`. |
| **3** | Foto mencurigakan menjadi `pending` | Foto valid (JPEG) namun hasil moderasi gambar flagged/uncertain. | Status `'pending'`, `moderation_reason` terisi, tidak tampil di `get-public-gallery`. |
| **4** | Ucapan mencurigakan menjadi `pending` | Foto bersih namun `wish`/`guest_name` terdeteksi kata terlarang/spam. | **Seluruh paket** ditahan di `'pending'`; foto tidak mendapat signed URL publik. |
| **5** | Audio gagal diperiksa / STT belum siap menjadi `pending` | Kiriman dengan `audio_path` saat STT gagal/timeout atau belum terintegrasi. | **Seluruh paket** ditahan di `'pending'` (`audio_moderation_unavailable`/`failed`). |
| **6** | Layanan moderasi gagal tidak boleh auto-publish | Simulasikan HTTP 500 / timeout / network error pada provider moderasi. | `submit-memory` menahan ke `'pending'`, tidak pernah `'published'`. |
| **7** | Event `draft` atau `archived` tidak menerima kiriman | Panggil `create-guest-upload` & `submit-memory` untuk event non-aktif. | Ditolak HTTP `403`/`404`, tidak ada upload URL maupun row DB. |
| **8** | Admin memeriksa dan menyetujui kiriman `pending` | Admin memanggil `admin-media-url` & `admin-moderate-memory` (`approve`). | Signed URL preview terbit (TTL pendek); status `pending -> approved`, log tercatat, tampil di galeri publik. |
| **9** | Admin menolak / menyembunyikan & menerbitkan kembali kiriman | Admin memanggil `reject` / `hide` -> lalu `republish`. | Status berubah ke `rejected` (hilang dari `get-public-gallery`) lalu ke `approved` saat `republish`. |
| **10** | Satu laporan biasa tidak langsung menyembunyikan foto | 1 pengunjung mengirim laporan kategori `low`/`medium` pada item `published`. | Laporan tercatat di `memory_reports` & log `report_flagged`, tetapi status tetap `'published'` (galeri aman dari sabotase 1 orang). |
| **11** | Threshold laporan unik memicu quarantine & circuit breaker aktif saat flood | Simulasikan `>= N` pelapor unik (`reporter_hash` berbeda) vs simulasi flood massal banyak item dalam 5 menit. | Mencapai threshold unik memindahkan `published -> pending` (`report_quarantine`); duplikat `reporter_hash` ditolak; flood massal memicu circuit breaker & tidak menyembunyikan seluruh galeri. |
| **12** | Pengunjung tidak dapat mengakses foto `pending` / `rejected` & dampak pencabutan signed URL | (a) Uji `/rest/v1/memories`, `get-public-gallery`, Storage `/object/authenticated/` oleh `anon`; (b) Uji signed URL lama setelah `hide` (`rejected`) vs setelah `delete` permanen. | (a) Semua ditolak; (b) `get-public-gallery` berhenti menyertakan item seketika, URL lama hanya bertahan maksimal sisa TTL pendek saat `hide`, dan mati setelah objek dihapus via Storage API pada `delete`. |
| **13** | Pengunjung hanya menerima signed URL untuk `published`/`approved` pada event `active` | Panggil `get-public-gallery` pada campuran status & verifikasi expiry setelah TTL. | Hanya `published`/`approved` event `active` yang mendapat signed URL dan gagal diakses setelah TTL habis. |
| **14** | Tamu tidak dapat memanipulasi `status` atau privilege `TRUNCATE`/`GRANT` | Kirim `status: 'published'` di `submit-memory`; coba `INSERT`/`UPDATE`/`TRUNCATE` sebagai `anon` atau `TRUNCATE` sebagai `service_role`. | Manipulasi diabaikan/ditolak; privilege DB menolak `anon` & `TRUNCATE` (`42501`). |
| **15** | Non-admin tidak dapat mengakses fungsi moderasi & `moderation_logs` bertahan pasca-hapus | Panggil fungsi admin tanpa JWT / dengan user non-admin / anonymous user; lalu admin menghapus `memories` (dan uji hapus `event`). | Fungsi admin menolak (`401`/`403`); setelah `delete`, file Storage hilang dan entri `moderation_logs` tetap utuh. |
| **16** | Kegagalan upload & pembersihan file yatim | Upload file teks ber-ekstensi `.jpg` lalu `submit-memory`; serta upload sukses tanpa `submit-memory` + jalankan cleanup job. | File spoof ditolak `422` & langsung dihapus; file yatim > 24 jam dihapus via Storage API. |

---

## 12. Migration Plan (Struktur Bertahap V3 Dipertahankan & Diperketat)

### 12.1 Aturan Migration
1. **`20261210000100_baseline_schema.sql` tidak diubah.**
2. **Jangan jalankan DDL mentah di production;** seluruh migration diuji via `supabase db reset` dan staging branch dengan fresh dump backup terlebih dahulu (mengingat catatan kosongnya data `events` pada dump lama di [BACKUP_VERIFICATION.txt](supabase/backups/BACKUP_VERIFICATION.txt)).

### 12.2 Urutan Migration yang Direncanakan (Belum Dibuat / Belum Dijalankan)

1. **Migration A — Rekonsiliasi Index Production (Idempotent):**
   - `CREATE INDEX IF NOT EXISTS events_status_idx ON public.events (status);`
   - `CREATE INDEX IF NOT EXISTS memories_event_status_idx ON public.memories (event_id, status);`
   - Memastikan dua index production tetap ada di seluruh environment.
2. **Migration B — Penambahan Enum `'published'` (Transaksi Terpisah):**
   - Hanya berisi: `ALTER TYPE public.memory_status ADD VALUE IF NOT EXISTS 'published';`
   - Wajib terpisah dari Migration C/D karena aturan PostgreSQL (`55P04: unsafe use of new value "published" of enum type memory_status` jika dipakai dalam transaksi yang sama sebelum `COMMIT`).
3. **Migration C — Skema Moderasi, Audit Log Persisten, Laporan, & Index:**
   - Tambah 4 kolom pada `public.memories` (`moderation_reason`, `moderation_details`, `moderated_at`, `moderated_by`).
   - Buat `public.moderation_logs` **tanpa `ON DELETE CASCADE`** pada `memory_id` dan `event_id` (+ trigger proteksi *append-only*).
   - Buat `public.memory_reports` (dengan `category`, `severity`, `reporter_hash`, `ip_prefix_hash`, `UNIQUE(memory_id, reporter_hash)`).
   - Buat schema `private` + `private.upload_intents` (dan `private.rate_limits` bila dipilih).
   - Pertahankan 3 index existing dan tambahkan partial index galeri publik, antrean `pending`, serta index log/report.
4. **Migration D — Privileges Eksplisit (`GRANT` Minimum), Hardening Functions, RLS, & Storage:**
   - `REVOKE ALL` dan cabut eksplisit `TRUNCATE, REFERENCES, TRIGGER, MAINTAIN` dari `PUBLIC`, `anon`, `authenticated`, dan `service_role` pada seluruh tabel `public` dan `private`, serta perbaiki `ALTER DEFAULT PRIVILEGES`.
   - Terapkan `GRANT` eksplisit sesuai Tabel Seksi 4.1 (tanpa `GRANT ALL`, `service_role` hanya mendapat hak minimal per tabel).
   - Perbarui `public.set_updated_at()` (`SET search_path = ''`, revoke `EXECUTE` dari `PUBLIC`/`anon`/`authenticated`) dan tutup `is_digitalk_admin()` (menutup advisor `0011`, `0028`, `0029`).
   - Terapkan seluruh RLS policy V4 dengan `(select auth.uid())`, cek non-anonymous, dan tanpa multiple permissive policies (menutup advisor `0003`, `0006`).
   - Pastikan bucket `digitalk-media` tetap `public = false` dan `0` policy terbuka pada `storage.objects`/`storage.buckets`.

---

## 13. Tahap Implementasi yang Direkomendasikan

| Fase | Aktivitas Utama | Gate Keluar |
|---|---|---|
| **Fase 0: Finalisasi Keputusan & Fresh Backup** | Tutup seluruh 8 butir `[BELUM FINAL]`; ambil fresh dump schema & data production (termasuk verifikasi row `events`). | Seluruh parameter final disepakati; backup segar terverifikasi. |
| **Fase 1: Database Migrations (Local & Staging)** | Susun & uji Migration A–D (`supabase db reset`), jalankan `supabase db advisors` / `get_advisors`, audit `pg_class.relacl` untuk memastikan `Dxtm` (`TRUNCATE` dll.) hilang dari `anon`/`authenticated`/`service_role`. | 0 advisor warning kritikal; ACL & RLS sesuai matriks V4. |
| **Fase 2: Edge Functions & Mode Transisi Aman** | Implementasikan 7 Edge Functions + cleanup job dengan `AUTO_PUBLISH_ENABLED=false` di production secara default hingga modul moderasi terhubung. | Lulus uji otorisasi admin, `report-memory` anti-abuse, magic bytes, & orphan cleanup. |
| **Fase 3: Integrasi & Kalibrasi Provider Moderasi** | Integrasikan provider foto, teks bahasa Indonesia, dan STT audio terpilih; uji akurasi & *fail-safe* ke `pending` sebelum mengaktifkan `AUTO_PUBLISH_ENABLED=true`. | Provider terverifikasi lulus skenario 1–6 & 10–16 pada Test Plan. |
| **Fase 4: Integrasi Frontend & Cutover Production** | Migrasikan [index.html](digitalk_by_momentalk/index.html) dari IndexedDB ke Supabase (mempertahankan seluruh fitur prototype), aktifkan Leaked Password Protection di Auth Dashboard, jalankan seluruh 16 skenario Test Plan di staging, lalu deploy terurut. | 16/16 Test Plan lulus; tidak ada secret key di frontend. |
