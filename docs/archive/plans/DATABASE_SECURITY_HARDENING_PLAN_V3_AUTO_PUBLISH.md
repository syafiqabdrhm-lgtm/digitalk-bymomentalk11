# DATABASE SECURITY HARDENING PLAN — DIGITALK BY MOMENTALK (VERSI 3)

**Arsitektur Target:** **Model B — Auto Publish dengan Hybrid Moderation**  
**Project Target:** `digitalk-production` (`project_ref`: `<PROD_PROJECT_REF>`)  
**Status Dokumen:** **Rancangan Arsitektur & Keamanan (Belum Dieksekusi)**  
**Tanggal Penyusunan:** 2026-12-17  
**Referensi Kondisi Awal:**
- [01_PRE_CHANGE_DATABASE_BACKUP_STATE.md](supabase/docs/01_PRE_CHANGE_DATABASE_BACKUP_STATE.md)
- [20261210000100_baseline_schema.sql](supabase/migrations/20261210000100_baseline_schema.sql)
- [backup_schema_before_hardening.sql](supabase/backups/backup_schema_before_hardening.sql)
- [BACKUP_VERIFICATION.txt](supabase/backups/BACKUP_VERIFICATION.txt)
- Prototype frontend: [index.html](digitalk_by_momentalk/index.html)

> **Batasan Ruang Lingkup Dokumen V3:**
> Dokumen ini adalah pembaruan rancangan keamanan database, Storage, Edge Functions, moderasi otomatis, dan Admin Dashboard. **Belum ada SQL yang dijalankan, belum ada file migration baru yang dibuat, dan tidak ada perubahan pada database production, `baseline_schema.sql`, konfigurasi PAT/MCP, maupun frontend prototype.**

---

## Ringkasan Eksekutif & Perubahan dari Baseline / Pendekatan Sebelumnya

Pada kondisi baseline saat ini (dan pendekatan moderasi manual sebelumnya), seluruh kiriman tamu memiliki default status `pending`, tidak ada jalur `INSERT` tamu yang aman tanpa membuka celah RLS, bucket `digitalk-media` belum memiliki policy sama sekali, tabel `public` masih memiliki privilege `TRUNCATE/TRIGGER/REFERENCES/MAINTAIN` untuk `anon` dan `authenticated`, serta tampilan publik hanya mengizinkan status `approved`.

Berdasarkan keputusan produk resmi, **Digitalk beralih ke Model B: Auto Publish dengan Hybrid Moderation**:
- Kiriman tamu (foto wajib + ucapan wajib + audio opsional) yang **lolos seluruh pemeriksaan otomatis** langsung berstatus `published` dan tampil di galeri publik tanpa menunggu admin.
- Kiriman yang **mencurigakan, tidak pasti, atau gagal diperiksa** (termasuk ketika layanan moderasi tidak tersedia atau belum terintegrasi) **ditahan ke status `pending`** (fail-safe) dan tidak boleh dapat diakses publik.
- Admin tetap memiliki kendali penuh untuk meninjau antrean `pending`, menyetujui (`approved`), menolak/menyembunyikan kiriman yang sudah tayang (`rejected`), menerbitkan kembali (`approved`), menghapus permanen, serta meninjau riwayat audit.
- Pengunjung dapat melaporkan konten `published` agar otomatis dipindahkan sementara ke `pending` sampai ditinjau admin.

| Aspek | Kondisi Baseline / Pendekatan Sebelumnya | Rancangan Versi 3 (Model B: Auto Publish + Hybrid) |
|---|---|---|
| **Model Publikasi** | Semua kiriman masuk `pending`, menunggu approval manual admin (`approved`) sebelum tampil | Lolos moderasi otomatis -> langsung `published` (tampil); mencurigakan/uncertain/gagal cek -> ditahan di `pending` |
| **Enum `memory_status`** | `'pending'`, `'approved'`, `'rejected'` | Ditambah `'published'` melalui migration terpisah (batas transaksi PostgreSQL) |
| **Akses `anon` ke `memories`** | Policy `SELECT` langsung untuk `approved` (via Data API), belum ada `INSERT` | **Dievaluasi & direkomendasikan:** cabut akses `SELECT`/`INSERT`/`UPDATE`/`DELETE` `anon` langsung pada `memories`; akses publik disalurkan lewat Edge Function `get-public-gallery` |
| **Validasi & Moderasi** | Hanya `CHECK` panjang teks di DB & MIME/size di bucket | Pipeline backend berlapis: event aktif, ukuran & magic bytes file, foto, teks, audio (+ transkripsi bila tersedia), anti-spam, serta fail-safe `pending` jika layanan gagal |
| **Galeri & Media Private** | Bucket `digitalk-media` private (`0` policy); prototype memakai IndexedDB lokal | Tetap private bucket; signed URL publik diterbitkan server-side **hanya** untuk `published`/`approved` pada event `active` lewat `get-public-gallery` |
| **Pelaporan Konten** | Belum ada | Edge Function `report-memory` memindahkan item `published` yang dilaporkan ke `pending` untuk tinjauan admin |
| **Audit & Metadata Moderasi** | Tidak ada metadata alasan penahanan maupun riwayat aksi admin | Kolom terukur pada `memories` (`moderation_reason`, `moderation_details`, `moderated_at`, `moderated_by`) + tabel `moderation_logs` & `memory_reports` |
| **Advisors Keamanan Baseline** | 7 advisor aktif (`search_path`, `SECURITY DEFINER` callable oleh `anon`/`authenticated`, `initplan`, multiple permissive policies, dll.) | Seluruh advisor ditutup pada migration hardening; fungsi helper diperketat dan hak `TRUNCATE` dicabut dari `anon`/`authenticated` |

---

## Penanda Keputusan Belum Final

Bagian yang ditandai **`[BELUM FINAL]`** di seluruh dokumen memerlukan keputusan produk, bisnis, atau teknis lanjutan sebelum fase implementasi kode:

1. **`[BELUM FINAL]` Pemilihan Provider Moderasi Otomatis:** Belum ada provider AI moderasi (foto, teks bahasa Indonesia, transkripsi audio) yang dipilih atau diintegrasikan. Pemilihan harus melalui evaluasi biaya, akurasi konteks bahasa Indonesia, kebijakan privasi/zero-data-retention atas foto tamu, dan latensi.
2. **`[BELUM FINAL]` Kebijakan Masa Transisi Pra-Integrasi AI:** Menentukan apakah sebelum provider AI foto/audio terintegrasi seluruh kiriman wajib masuk `pending` (paling ketat) atau apakah aturan deterministik teks + validasi file dianggap cukup untuk skenario uji internal saja (tidak direkomendasikan untuk produksi publik terbuka).
3. **`[BELUM FINAL]` Perilaku Laporan pada Kiriman `approved`:** Menentukan apakah kiriman yang sudah diverifikasi manual admin (`approved`) ikut diturunkan otomatis ke `pending` saat dilaporkan, atau tetap tayang sampai ambang batas N pelapor unik / tinjauan admin agar kebal terhadap penyalahgunaan *mass-reporting*.
4. **`[BELUM FINAL]` Backend Rate Limiting Edge Functions:** Memilih antara Upstash Redis (REST-based, sesuai pola resmi Supabase Edge Functions) atau tabel internal `private.rate_limits` di Postgres + pembersihan terjadwal.
5. **`[BELUM FINAL]` Mekanisme Anti-Bot Form Tamu:** Memilih Cloudflare Turnstile atau hCaptcha untuk melindungi `create-guest-upload`, `submit-memory`, dan `report-memory`, serta menentukan perlu tidaknya PIN acara opsional per event.
6. **`[BELUM FINAL]` Akses `anon` terhadap `public.events`:** Menentukan apakah `anon` masih membaca metadata event aktif langsung via Data API atau seluruh bacaan publik (event + galeri) disatukan melalui Edge Function.
7. **`[BELUM FINAL]` Parameter TTL & Batas Media Spesifik:** Menentukan TTL persis signed URL publik (rekomendasi awal 5–15 menit), signed URL admin (rekomendasi awal 2–5 menit), TTL cleanup file yatim (rekomendasi awal 24 jam), serta batas ukuran/durasi per tipe file (foto vs audio) di dalam batas global bucket 10 MB.

---

## 1. Keputusan Produk Resmi: Model B (Auto Publish dengan Hybrid Moderation)

### 1.1 Prinsip Dasar Model B
1. **Immediate Gratification dengan Guardrail:** Tamu yang hadir di acara dapat langsung melihat foto dan ucapan mereka di Digital Album (`published`) apabila seluruh komponen lolos pemeriksaan otomatis.
2. **Fail-Safe ke `pending`:** Setiap keraguan, skor moderasi di zona abu-abu, error jaringan/API moderasi, atau ketiadaan layanan pemeriksa untuk komponen tertentu (mis. audio belum terverifikasi) **wajib menahan kiriman ke `pending`**. Sistem **tidak boleh** melakukan *fail-open* (auto-publish saat gagal memeriksa).
3. **All-or-Nothing per Paket Kenangan:** Satu kiriman adalah satu paket atomik (`photo` + `wish` + `guest_name` + optional `audio`). Jika salah satu komponen bermasalah atau gagal diperiksa, **seluruh paket ditahan** di `pending`.
4. **Zero Public Exposure untuk Konten Tertahan/Ditolak:** Kiriman berstatus `pending` atau `rejected` (termasuk metadata dan file medianya di Storage) tidak pernah muncul di galeri publik dan tidak pernah mendapatkan signed download URL publik.
5. **Kendali Penuh Admin & Mekanisme Laporan:**
   - Admin dapat menyembunyikan kiriman yang sudah `published` atau `approved` kapan saja (`rejected` atau `pending`).
   - Admin dapat menerbitkan kembali kiriman dari `pending` atau `rejected` menjadi `approved`.
   - Laporan pengunjung terhadap konten `published` memicu pengamanan sementara (memindahkannya ke `pending`) hingga admin memutuskan nasib akhirnya.

### 1.2 Fitur Prototype yang Dipertahankan
Sesuai audit pada [index.html](digitalk_by_momentalk/index.html), fitur inti prototype tetap dipertahankan dan dipetakan ke arsitektur produksi:
- **Halaman Beranda & Cara Kerja (`#view-home`, `#how`):** Menampilkan nama mempelai (`events.couple_names`), tanggal acara (`events.event_date`), pesan pembuka (`events.welcome_message`), dan cover/ilustrasi acara (`events.cover_image_path` jika ada).
- **Capture the Moment (`#view-capture`):**
  - Foto wajib (`photo_path NOT NULL`): kamera langsung (`getUserMedia`) atau upload galeri (JPG, PNG, WebP) dengan kompresi opsional di klien sebelum upload.
  - Nama tamu wajib (`guest_name`, 1–70 karakter) dan ucapan/doa wajib (`wish`, 1–600 karakter).
  - Pesan suara opsional (`audio_path NULL`) melalui `MediaRecorder` + audio preview.
  - Notice privasi dan halaman sukses (`#view-success`) yang menyesuaikan copy ketika kiriman langsung `published` vs sedang ditinjau (`pending`).
- **Digital Memory Album (`#view-album`):** Counter jumlah kenangan, pencarian berdasarkan nama tamu atau isi ucapan, kartu kenangan dengan foto, ucapan, timestamp, dan pemutar audio.
- **Admin Workspace (`#view-admin`):** Statistik ringkas (total kiriman, antrean pending, terbit, ditolak, pesan suara), pengelolaan daftar kiriman, pengaturan info acara, dan ekspor backup JSON (khusus admin terautentikasi).

---

## 2. Alur Lengkap Tamu dan Admin

### 2.1 Alur Pengiriman Kenangan Tamu (End-to-End)

```mermaid
flowchart TD
    A["Tamu buka halaman event (slug)"] --> B["Frontend muat info event aktif & galeri via get-public-gallery"]
    B --> C["Tamu isi foto (wajib), nama, ucapan, audio (opsional) + token anti-bot"]
    C --> D["Step 1: Panggil Edge Function create-guest-upload"]
    D --> E{"Event active, rate limit OK, metadata file valid?"}
    E -- "Tidak" --> F["Tolak HTTP 400/403/429 (belum ada file/row)"]
    E -- "Ya" --> G["Server terbitkan path terisolasi + Signed Upload URLs (upsert=false)"]
    G --> H["Step 2: Browser upload file langsung ke bucket private digitalk-media"]
    H --> I{"Upload ke Storage berhasil?"}
    I -- "Gagal" --> J["Tampilkan error upload; tidak ada row memories dibuat"]
    I -- "Berhasil" --> K["Step 3: Browser panggil Edge Function submit-memory"]
    K --> L["Server cek event active, validasi teks, cek file & magic bytes di Storage"]
    L --> M{"File valid & sesuai batas?"}
    M -- "Tidak" --> N["Hapus objek invalid dari Storage; tolak HTTP 422"]
    M -- "Ya" --> O["Jalankan Automated Moderation (teks + foto + audio + spam)"]
    O --> P{"Semua komponen LOLOS & provider aktif?"}
    P -- "Ya" --> Q["INSERT memories status='published' + log sistem"]
    P -- "Mencurigakan / Uncertain / Error / Provider belum aktif" --> R["INSERT memories status='pending' + moderation_reason + log sistem"]
    Q --> S["Tamu lihat halaman sukses (langsung tampil di galeri)"]
    R --> T["Tamu lihat konfirmasi diterima (menunggu pemeriksaan moderator)"]
```

### 2.2 Alur Penayangan Galeri Publik & Pelaporan Pengunjung

```mermaid
sequenceDiagram
    actor Visitor as Pengunjung / Tamu
    participant FE as Frontend Publik
    participant Gallery as Edge Function: get-public-gallery
    participant Report as Edge Function: report-memory
    participant DB as Postgres (Service Role)
    participant Storage as Bucket: digitalk-media (Private)

    Visitor->>FE: Buka Digital Album / cari nama
    FE->>Gallery: GET/POST { slug, cursor, search }
    Gallery->>DB: Query events (status='active') + memories (status IN ('published','approved'))
    Note over Gallery,DB: Hanya kolom publik yang diseleksi; metadata moderasi internal TIDAK diambil
    Gallery->>Storage: createSignedUrls(paths, TTL pendek)
    Storage-->>Gallery: Signed download URLs
    Gallery-->>FE: Event info + daftar memories publik + signed URLs
    FE-->>Visitor: Tampilkan galeri (foto + ucapan + audio)

    opt Pengunjung melaporkan kiriman tidak pantas
        Visitor->>FE: Klik Laporkan + isi alasan + anti-bot token
        FE->>Report: POST { memory_id, reason, captcha_token }
        Report->>DB: Validasi memory milik event active & dedup reporter_hash
        alt Status saat ini 'published'
            Report->>DB: UPDATE status = 'pending', moderation_reason = 'reported_by_visitor'
            Report->>DB: INSERT moderation_logs (actor_type='guest_report')
            Report-->>FE: Laporan diterima, kiriman disembunyikan sementara
        else Status saat ini 'approved'
            Note over Report,DB: [BELUM FINAL] Mengikuti kebijakan anti-griefing (lihat Seksi Penanda Belum Final)
        end
    end
```

### 2.3 Alur Admin Dashboard & Moderasi

```mermaid
flowchart LR
    A["Admin login via Supabase Auth (Email/Password + MFA/Leaked Password Protection)"] --> B["Admin buka Dashboard"]
    B --> C["Verifikasi JWT + cek admin_profiles di Backend Edge Functions"]
    C --> D["Lihat Tab: Antrean Pending | Terbit (Published/Approved) | Ditolak (Rejected) | Log Audit"]
    D --> E["Ambil preview foto/audio via admin-media-url (Signed URL TTL sangat pendek)"]
    E --> F["Inspeksi alasan ditahan (moderation_reason & moderation_details) + transkrip/laporan"]
    F --> G{"Keputusan Admin via admin-moderate-memory"}
    G -- "Terbitkan / Setujui (dari pending)" --> H["status -> 'approved' + log audit"]
    G -- "Terbitkan Kembali (dari rejected)" --> H
    G -- "Tolak (dari pending)" --> I["status -> 'rejected' + simpan alasan + log audit"]
    G -- "Sembunyikan (dari published/approved)" --> I
    G -- "Hapus Permanen" --> J["Hapus file di Storage via API + hapus row memories + simpan log audit"]
```

---

## 3. Perubahan Status dan Desain Database

### 3.1 Perubahan Enum `public.memory_status`
Nilai enum saat ini pada baseline:
- `'pending'`
- `'approved'`
- `'rejected'`

Nilai tambahan yang direncanakan:
- `'published'`

Definisi operasional resmi:

| Status | Sumber Penetapan | Tampil di Galeri Publik? | Definisi |
|---|---|---|---|
| `pending` | Default DB, `submit-memory` (fail-safe/flag), `report-memory` (quarantine), atau `admin-moderate-memory` | **Tidak** | Belum diterbitkan atau ditahan sementara untuk menunggu pemeriksaan admin. |
| `published` | `submit-memory` (lolos semua pemeriksaan otomatis) | **Ya** (jika event `active`) | Lolos pemeriksaan otomatis dan langsung tampil di galeri publik. |
| `approved` | `admin-moderate-memory` | **Ya** (jika event `active`) | Disetujui atau diterbitkan kembali secara manual oleh admin setelah pemeriksaan. |
| `rejected` | `admin-moderate-memory` | **Tidak** | Ditolak atau disembunyikan oleh admin dan tidak tampil di galeri publik. |

**Aturan Pengendalian Status:**
- Nilai default kolom `public.memories.status` tetap `'pending'::public.memory_status` sebagai lapisan pengaman terakhir bila terjadi penyisipan di luar pipeline normal.
- Frontend **tidak pernah** diizinkan mengirim atau mengubah kolom `status`. Payload `status` dari request tamu diabaikan/ditolak.
- Seluruh transisi status dilakukan di backend Edge Functions dengan validasi state machine:
  - `pending` -> `approved` (admin) | `rejected` (admin)
  - `published` -> `pending` (laporan tamu / penahanan ulang) | `rejected` (admin sembunyikan)
  - `approved` -> `rejected` (admin sembunyikan) | `pending` (admin tahan ulang / `[BELUM FINAL]` jika laporan >= threshold)
  - `rejected` -> `approved` (admin terbitkan kembali — bukan kembali ke `published`, karena statusnya sudah melalui putusan manual)

### 3.2 Evaluasi & Perubahan Skema Tabel

Prinsip V3: **Jangan menambah kolom tanpa alasan yang jelas.** Setiap penambahan kolom atau tabel baru di bawah ini memiliki fungsi keamanan/operasional langsung untuk Model B:

#### A. `public.events` (Tetap sesuai baseline, tambah proteksi)
Kolom existing dipertahankan (`id`, `slug`, `couple_names`, `event_date`, `welcome_message`, `status`, `cover_image_path`, `created_at`, `updated_at`) beserta seluruh constraint (`events_slug_format`, `events_couple_names_length`, `events_welcome_message_length`) dan trigger `events_set_updated_at`.

#### B. `public.memories` (Tambahan kolom moderasi terukur)
Kolom existing tetap (`id`, `event_id`, `guest_name`, `wish`, `photo_path NOT NULL`, `audio_path NULL`, `status`, `submitted_at`).

Penambahan kolom yang direncanakan:
1. `moderation_reason text NULL` *(CHECK `char_length(moderation_reason) <= 500`)* — Alasan ringkas penahanan/penolakan untuk Admin Dashboard (mis. `image_flagged`, `text_profanity`, `audio_moderation_unavailable`, `reported_by_visitor`, atau catatan admin).
2. `moderation_details jsonb NULL` — Payload terstruktur hasil pemeriksaan otomatis per komponen (`{ photo, text, audio, spam, provider, checked_at }`) dan transkrip opsional, menghindari penambahan puluhan kolom per sinyal.
3. `moderated_at timestamptz NULL` — Waktu keputusan moderasi terakhir (otomatis atau manual).
4. `moderated_by uuid NULL REFERENCES public.admin_profiles(user_id) ON DELETE SET NULL` — Admin yang melakukan tindakan moderasi manual terakhir (`NULL` jika oleh sistem otomatis).

> **Mengapa tidak menambah `is_published`, `ai_score`, `audio_flagged`, `photo_flagged`, `admin_note`, `report_count` secara terpisah di `memories`?**
> `status` sudah menyatukan visibilitas publik (`published`/`approved` vs `pending`/`rejected`), sinyal per komponen dikonsolidasikan di `moderation_details jsonb`, riwayat catatan & perubahan tersimpan lengkap di `moderation_logs`, dan jumlah laporan terlindungi anti-duplikasi di `memory_reports`.

#### C. `public.moderation_logs` (Tabel Baru — Audit Trail Admin & Sistem)
Diperlukan karena kolom pada `memories` hanya menyimpan kondisi terakhir dan akan terhapus apabila kiriman dihapus permanen.
- `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
- `memory_id uuid NOT NULL` *(sengaja **tidak** memakai `ON DELETE CASCADE` agar jejak audit tidak hilang saat `memories` dihapus admin; cukup diindeks)*
- `event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE`
- `actor_type text NOT NULL CHECK (actor_type IN ('system', 'admin', 'guest_report'))`
- `actor_id uuid NULL` *(ID admin jika `actor_type = 'admin'`, `NULL` untuk sistem/tamu)*
- `action text NOT NULL CHECK (action IN ('auto_publish', 'auto_hold', 'approve', 'reject', 'hide', 'republish', 'delete', 'report_quarantine', 'report_flagged'))`
- `previous_status public.memory_status NULL`
- `new_status public.memory_status NULL`
- `reason text NULL CHECK (char_length(reason) <= 500)`
- `metadata jsonb NULL` *(snapshot ringkas saat penghapusan atau detail laporan)*
- `created_at timestamptz NOT NULL DEFAULT now()`

#### D. `public.memory_reports` (Tabel Baru — Anti-Spam Laporan Pengunjung)
Diperlukan agar fitur pelaporan konten `published` tidak dapat disalahgunakan oleh satu pelaku yang mengirim puluhan request berulang.
- `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
- `memory_id uuid NOT NULL REFERENCES public.memories(id) ON DELETE CASCADE`
- `reason text NOT NULL CHECK (char_length(reason) >= 3 AND char_length(reason) <= 300)`
- `reporter_hash text NOT NULL` *(HMAC/SHA-256 hash dari IP + User-Agent + salt rahasia server; tidak menyimpan IP mentah demi privasi)*
- `created_at timestamptz NOT NULL DEFAULT now()`
- Constraint unik: `UNIQUE (memory_id, reporter_hash)` untuk mencegah satu pelapor memicu penahanan/duplikasi berulang pada item yang sama.

#### E. Schema Non-Exposed `private` (Internal Keamanan)
- `private.upload_intents` (opsional sangat direkomendasikan): mencatat token/path upload yang diterbitkan `create-guest-upload` (`id`, `event_id`, `photo_path`, `audio_path`, `expires_at`, `consumed_at`, `created_at`) untuk memvalidasi di `submit-memory` bahwa path benar-benar berasal dari sesi upload sah dan memudahkan pembersihan file yatim.
- `private.rate_limits` *(hanya jika tidak memakai Upstash Redis — `[BELUM FINAL]`)*: mencatat counter per kunci (`bucket_key`, `window_start`, `request_count`).

### 3.3 Index Database (Mempertahankan Index Production)
Sesuai temuan pada [backup_schema_before_hardening.sql](supabase/backups/backup_schema_before_hardening.sql) dan [BACKUP_VERIFICATION.txt](supabase/backups/BACKUP_VERIFICATION.txt), **dua index tambahan di production wajib dipertahankan** bersama index baseline:

1. `events_status_idx` ON `public.events` (`status`) — *(dipertahankan dari production)*
2. `memories_event_status_idx` ON `public.memories` (`event_id`, `status`) — *(dipertahankan dari production)*
3. `memories_event_submitted_idx` ON `public.memories` (`event_id`, `submitted_at` DESC) — *(dipertahankan dari baseline)*
4. **Index baru yang direkomendasikan:**
   - `memories_public_gallery_idx` ON `public.memories` (`event_id`, `submitted_at` DESC) `WHERE status IN ('published', 'approved')` — Partial index untuk mempercepat query galeri publik per event aktif.
   - `memories_pending_queue_idx` ON `public.memories` (`event_id`, `submitted_at` ASC) `WHERE status = 'pending'` — Partial index untuk antrean moderasi admin (FIFO).
   - `moderation_logs_memory_created_idx` ON `public.moderation_logs` (`memory_id`, `created_at` DESC).
   - `moderation_logs_event_created_idx` ON `public.moderation_logs` (`event_id`, `created_at` DESC).
   - `memory_reports_memory_created_idx` ON `public.memory_reports` (`memory_id`, `created_at` DESC).

---

## 4. Permission Matrix (SQL Grants & Privileges)

Mengikuti panduan resmi Supabase (*Securing your API* & *API keys*), akses Data API bekerja dalam dua lapis: **Database GRANTs** (apakah role boleh menyentuh objek) dan **RLS Policies** (baris mana yang boleh diakses).

Pada snapshot production saat ini ([01_PRE_CHANGE_DATABASE_BACKUP_STATE.md](supabase/docs/01_PRE_CHANGE_DATABASE_BACKUP_STATE.md)), role `anon` dan `authenticated` masih memiliki privilege `TRUNCATE`, `TRIGGER`, `REFERENCES`, `MAINTAIN` pada seluruh tabel akibat `ALTER DEFAULT PRIVILEGES`. Pada V3 seluruh privilege berbahaya tersebut dicabut.

### 4.1 Evaluasi Akses `SELECT` Langsung `anon` pada `public.memories`
**Keputusan Arsitektur V3: Cabut akses `SELECT` langsung `anon` pada `public.memories` (Opsi A — Direkomendasikan).**

Alasan teknis dan keamanan:
1. **Perlindungan Kolom Internal:** `public.memories` menyimpan kolom sensitif moderasi (`moderation_reason`, `moderation_details`, `moderated_by`, `moderated_at`) serta `photo_path`/`audio_path` mentah. Apabila `anon` diberi `SELECT` via PostgREST, klien publik dapat meminta `?select=*` dan membaca alasan penolakan atau detail deteksi kecuali diterapkan Column-Level Privileges yang menurut dokumentasi resmi Supabase bersifat *advanced*, tidak kompatibel dengan `select *`, dan berisiko bila ada penambahan kolom baru di masa depan.
2. **Media Tetap Privat:** Bucket `digitalk-media` bersifat `public = false`, sehingga `anon` tetap tidak dapat menampilkan foto/audio hanya dari query tabel `memories`; klien tetap membutuhkan signed URL dari server (`get-public-gallery`).
3. **Kontrol Anti-Scraping & Konsistensi:** Menyalurkan seluruh bacaan galeri publik melalui Edge Function `get-public-gallery` memungkinkan allowlist kolom eksplisit di kode server, pagination wajib, rate limiting per IP, dan pembuatan signed URL dalam satu panggilan.

> **Catatan `[BELUM FINAL]` untuk `public.events`:** Secara default V3 juga dapat membatasi akses baca event aktif melalui `get-public-gallery` (atau mempertahankan `SELECT` terbatas `anon` pada `public.events` untuk event `active` saja karena seluruh kolom `events` bersifat publik kecuali `cover_image_path` yang tetap membutuhkan signed URL dari server).

### 4.2 Matriks Privileges per Role Postgres

| Objek Database | `PUBLIC` | `anon` | `authenticated` | `service_role` (Edge Functions / Server) |
|---|---|---|---|---|
| `SCHEMA public` | `REVOKE ALL` | `USAGE` | `USAGE` | `USAGE` |
| `SCHEMA private` | `REVOKE ALL` | **NONE** | **NONE** | `USAGE` (atau owner only) |
| `public.events` | `REVOKE ALL` | `NONE` *(atau `SELECT` saja `[BELUM FINAL]`)* | `SELECT, INSERT, UPDATE, DELETE` *(hanya admin via RLS, atau via Edge Functions)* | `ALL` (bypass RLS) |
| `public.memories` | `REVOKE ALL` | **NONE** *(cabut `SELECT`, `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, `TRIGGER`, `REFERENCES`, `MAINTAIN`)* | `SELECT` saja *(hanya admin via RLS untuk baca langsung bila dibutuhkan; mutasi moderasi via Edge Functions)* | `ALL` (bypass RLS) |
| `public.admin_profiles` | `REVOKE ALL` | **NONE** | `SELECT` *(hanya baris sendiri via RLS)* | `ALL` (bypass RLS) |
| `public.moderation_logs` | `REVOKE ALL` | **NONE** | `SELECT` *(hanya admin via RLS; append-only melalui server)* | `ALL` (bypass RLS) |
| `public.memory_reports` | `REVOKE ALL` | **NONE** | `SELECT` *(hanya admin via RLS)* | `ALL` (bypass RLS) |
| `private.upload_intents` / `private.rate_limits` | `REVOKE ALL` | **NONE** | **NONE** | `ALL` |
| `public.set_updated_at()` | `REVOKE EXECUTE` | **NONE** | **NONE** | `REVOKE` *(berjalan sebagai trigger)* |
| `public.is_digitalk_admin()` *(atau pengganti non-exposed)* | `REVOKE EXECUTE` | **NONE** | `EXECUTE` *(hanya jika dipakai RLS `TO authenticated`; jika seluruh cek di Edge Functions / RLS langsung ke `admin_profiles`, fungsi `SECURITY DEFINER` ini dapat dihapus atau dipindah ke `private`)* | `EXECUTE` |

**Kebijakan API Keys Terbaru (Sesuai Dokumentasi Resmi Supabase):**
- Frontend publik/admin hanya menggunakan **Publishable Key (`sb_publishable_...`)** (atau legacy `anon` selama masa transisi sebelum akhir 2026) pada header `apikey`, dan khusus admin mengirim user session JWT di header `Authorization: Bearer <jwt>`.
- **Secret Key (`sb_secret_...`)** / legacy `service_role` **hanya** disimpan sebagai environment secret di Edge Functions / backend server. Secret key otomatis menolak panggilan dari browser (HTTP 401 berdasarkan `User-Agent`) dan tidak boleh pernah dikirim ke frontend.

---

## 5. RLS Policy Matrix

Seluruh tabel pada schema `public` (dan `private` sebagai *defense in depth*) wajib `ENABLE ROW LEVEL SECURITY`. Sesuai rekomendasi performa dan keamanan Supabase terbaru:
- Gunakan klausa `TO authenticated` / `TO anon` secara eksplisit; **jangan** gunakan `auth.role()` yang sudah deprecated.
- Bungkus fungsi Auth dengan `(select auth.uid())` dan `(select auth.jwt())` agar Postgres optimizer menjalankan `initPlan` sekali per query, bukan per baris (mengatasi advisor `0003_auth_rls_initplan`).
- Hindari kebijakan `FOR ALL` yang tumpang tindih dengan kebijakan `FOR SELECT` untuk role yang sama agar tidak memicu advisor `0006_multiple_permissive_policies`; pisahkan per operasi (`SELECT`, `INSERT`, `UPDATE`, `DELETE`) atau gabungkan kondisi `OR` dengan rapi.
- Menghapus kebutuhan `SECURITY DEFINER` yang dapat dipanggil `anon` (menutup advisor `0028` dan `0029`) dengan memeriksa keanggotaan admin langsung terhadap `public.admin_profiles` (karena `admin_profiles` mengizinkan `authenticated` membaca baris miliknya sendiri `user_id = (select auth.uid())`) atau memindah helper ke schema `private`.

### 5.1 Tabel `public`

| Tabel | Nama Policy (Rencana) | Operasi | Role (`TO`) | Kondisi `USING` | Kondisi `WITH CHECK` |
|---|---|---|---|---|---|
| `public.admin_profiles` | `"admin reads own profile"` | `SELECT` | `authenticated` | `user_id = (select auth.uid()) AND coalesce(((select auth.jwt())->>'is_anonymous')::boolean, false) = false` | — |
| `public.events` | `"admins select all events"` | `SELECT` | `authenticated` | `EXISTS (SELECT 1 FROM public.admin_profiles ap WHERE ap.user_id = (select auth.uid()))` *(dan bukan anonymous user)* | — |
| `public.events` | `"admins insert events"` | `INSERT` | `authenticated` | — | `EXISTS (SELECT 1 FROM public.admin_profiles ap WHERE ap.user_id = (select auth.uid()))` |
| `public.events` | `"admins update events"` | `UPDATE` | `authenticated` | `EXISTS (SELECT 1 FROM public.admin_profiles ap WHERE ap.user_id = (select auth.uid()))` | `EXISTS (SELECT 1 FROM public.admin_profiles ap WHERE ap.user_id = (select auth.uid()))` |
| `public.events` | `"admins delete events"` | `DELETE` | `authenticated` | `EXISTS (SELECT 1 FROM public.admin_profiles ap WHERE ap.user_id = (select auth.uid()))` | — |
| `public.events` | *(Opsional `[BELUM FINAL]`)* `"public reads active events"` | `SELECT` | `anon` | `status = 'active'::public.event_status` | — |
| `public.memories` | `"admins select memories"` | `SELECT` | `authenticated` | `EXISTS (SELECT 1 FROM public.admin_profiles ap WHERE ap.user_id = (select auth.uid()))` | — |
| `public.memories` | *(Tidak ada policy `anon`)* | `ALL` | `anon` | *Ditolak default (0 policy + REVOKE semua privilege)* | *Ditolak default* |
| `public.memories` | *(Tidak ada policy write `authenticated`)* | `INSERT/UPDATE/DELETE` | `authenticated` | *Mutasi & moderasi wajib melalui Edge Function `admin-moderate-memory` agar audit log & Storage removal atomik* | — |
| `public.moderation_logs` | `"admins select moderation logs"` | `SELECT` | `authenticated` | `EXISTS (SELECT 1 FROM public.admin_profiles ap WHERE ap.user_id = (select auth.uid()))` | — |
| `public.memory_reports` | `"admins select memory reports"` | `SELECT` | `authenticated` | `EXISTS (SELECT 1 FROM public.admin_profiles ap WHERE ap.user_id = (select auth.uid()))` | — |

> **Catatan Advisor `0006_multiple_permissive_policies`:** Jika `public.events` mempertahankan `"public reads active events"` untuk `anon` saja (bukan `anon, authenticated`), dan `"admins select all events"` untuk `authenticated` saja, maka setiap role hanya memiliki **1** policy `SELECT` sehingga tidak ada multiple permissive policies!

### 5.2 Storage (`storage.buckets` dan `storage.objects`)
Bucket `digitalk-media` tetap **`public = false`** dengan `file_size_limit = 10485760` (10 MB) dan `allowed_mime_types = ['image/jpeg', 'image/png', 'image/webp', 'audio/webm', 'audio/mp4', 'audio/mpeg', 'audio/ogg']`.

| Tabel Storage | Role (`TO`) | Policy | Penjelasan Teknis (Sesuai Docs Storage Supabase) |
|---|---|---|---|
| `storage.buckets` | `anon`, `authenticated` | **0 policy (Tertutup)** | Publik dan client tidak perlu melakukan enumerasi bucket. |
| `storage.objects` | `anon` | **0 policy (Tertutup)** | `anon` tidak dapat list bucket, download langsung, upload langsung, menimpa (`upsert`), atau menghapus file. Upload tamu **hanya** bisa dilakukan menggunakan signed upload token terbatas dari `create-guest-upload` (`uploadToSignedUrl`), dan download **hanya** melalui signed download URL berbatas waktu dari `get-public-gallery`. |
| `storage.objects` | `authenticated` | **0 policy (atau opsional `SELECT` khusus admin dengan `storage.allow_only_operation`)** | Karena seluruh preview admin memakai `admin-media-url` dan upload cover memakai `admin-event-cover` lewat Edge Functions (`service_role`/secret key), membiarkan `storage.objects` tertutup bagi client langsung menghilangkan risiko user `authenticated` biasa (termasuk jika anonymous sign-in diaktifkan) mengakses/menimpa objek Storage secara langsung. |

---

## 6. Automated Moderation (Rancangan Pipeline Pemeriksaan)

### 6.1 Posisi Kejujuran Kapabilitas Saat Ini
**Saat ini BELUM ada provider atau layanan moderasi AI yang terintegrasi ke proyek Digitalk.**  
Dokumen ini **tidak mengklaim** moderasi AI telah tersedia. Selama provider moderasi foto, NLP teks lanjutan, dan STT/moderasi audio belum terintegrasi dan teruji:
- Sistem **tidak boleh** menetapkan status `published` secara otomatis untuk kiriman yang belum diperiksa layanan moderasi konten yang nyata.
- Dalam kondisi pra-integrasi AI, fallback aman adalah mengarahkan seluruh kiriman yang lolos validasi struktural ke status **`pending`** (dengan alasan `moderation_provider_not_configured`), sehingga perilaku Model B tetap aman dari konten berbahaya sambil menunggu modul AI diaktifkan.
- **`[BELUM FINAL]`** Pengecualian sementara untuk lingkungan *staging/testing* internal saja dapat menggunakan feature flag server (`AUTO_PUBLISH_ENABLED=false` secara default di production).

### 6.2 Tujuh Layer Pemeriksaan di `submit-memory`

1. **Validasi Event Aktif:**
   - Query `public.events` berdasarkan `event_id` (dan verifikasi kecocokan dengan `upload_intent` jika ada).
   - Event dengan status `draft` atau `archived` atau tidak ditemukan -> **Tolak keras** (HTTP 403/404), jangan simpan row, bersihkan file jika ada.
2. **Validasi Format dan Ukuran File (Non-Bypassable):**
   - Verifikasi objek `photo_path` (wajib) dan `audio_path` (jika dikirim) benar-benar ada pada prefix `events/<event_id>/submissions/` di bucket `digitalk-media`.
   - Unduh/baca header & ukuran aktual file di server menggunakan secret key:
     - Pastikan ukuran byte aktual > 0 dan <= batas per tipe (`[BELUM FINAL]`: mis. foto <= 5–10 MB, audio <= 5 MB, di dalam batas bucket 10 MB).
     - Verifikasi **magic bytes** file biner (bukan hanya `Content-Type` atau ekstensi):
       - JPEG: `FF D8 FF`
       - PNG: `89 50 4E 47 0D 0A 1A 0A`
       - WebP: `RIFF....WEBP`
       - WebM/Matroska: `1A 45 DF A3`
       - MP4/M4A: `....ftyp`
       - MP3: `ID3` atau frame sync `FF FB`/`FF F3`/`FF F2`
       - OGG: `OggS`
   - **Ketentuan Keras:** File yang gagal validasi format/ukuran/magic bytes **ditolak** (HTTP 422), objek Storage dihapus segera, dan tidak masuk ke `memories`.
   - **Peringatan Keamanan:** Validasi MIME, ukuran, dan magic bytes **BUKAN bukti bahwa isi gambar/audio aman secara konten** — hanya memastikan file tidak corrupt atau disamarkan sebagai tipe berbahaya (mis. HTML/SVG/EXE).
3. **Pemeriksaan Foto:**
   - Periksa konten visual melalui API moderasi gambar (ketegori: ketelanjangan/NSFW eksplisit & sugestif, kekerasan/gore, kebencian/simbol ekstrem, konten ilegal).
   - Perhatikan batas runtime Edge Functions Supabase (**256 MB RAM, 2 detik CPU time per request**, wall clock 150s Free / 400s Paid — tidak mendukung library multithreaded native seperti `sharp` atau `libvips`):
     - Manfaatkan foto yang sudah dikompresi klien (<= 1600px sesuai perilaku prototype) atau kirim signed URL berdurasi sangat pendek (mis. 60 detik) / stream buffer langsung ke endpoint API moderasi eksternal sebagai async I/O (waktu tunggu network I/O tidak memakan kuota CPU 2 detik).
   - Ambang keputusan:
     - Skor aman di bawah ambang batas -> komponent foto `clean`.
     - Skor di zona abu-abu / mencurigakan / tidak pasti -> komponent foto `flagged` -> tahan ke `pending`.
4. **Pemeriksaan Teks Ucapan (`guest_name` + `wish`):**
   - **Layer 1 (Deterministik lokal):** Normalisasi Unicode (NFKC), hapus zero-width characters, deteksi URL/domain/tautan promosi (judi online, pinjol, phishing), pola nomor telepon/WhatsApp spam, pengulangan karakter ekstrem, serta daftar kata kasar/SARA bahasa Indonesia & Inggris.
   - **Layer 2 (NLP / AI Text Moderation):** Deteksi ujaran kebencian, pelecehan, ancaman, konten seksual, dan spam kontekstual berbahasa Indonesia.
   - Jika salah satu layer menandai mencurigakan atau tidak pasti -> komponen teks `flagged` -> tahan ke `pending`.
5. **Pemeriksaan Audio (Bila `audio_path` Disertakan):**
   - Validasi integritas header audio & perkiraan durasi/ukuran (`[BELUM FINAL]`: mis. batas maksimal 60–120 detik).
   - Jika layanan Speech-to-Text (STT) tersedia dan diaktifkan: transkripsikan audio (mendukung bahasa Indonesia) lalu jalankan hasil transkrip melewati **Pemeriksaan Teks (Layer 1 + Layer 2)**. Simpan transkrip secara internal di `moderation_details` agar admin dapat membacanya saat peninjauan.
   - Jika audio melampaui batas wajar, gagal ditranskripsi, hasil STT kosong mencurigakan/error, atau layanan moderasi audio belum tersedia -> komponen audio `uncertain/unavailable` -> **tahan seluruh paket ke `pending`**.
6. **Deteksi Spam dan Penyalahgunaan:**
   - Verifikasi token anti-bot (Turnstile/hCaptcha — `[BELUM FINAL]`) pada `create-guest-upload` / `submit-memory`.
   - Rate limit per IP / event (mis. max X upload intent per menit, max Y submit sukses per 10 menit).
   - Deteksi duplikasi cepat: checksum/hash SHA-256 file foto atau `wish` yang identik berulang pada event yang sama dalam rentang waktu singkat -> tahan ke `pending` atau tolak dengan 429.
7. **Penanganan Kegagalan Layanan Moderasi & Paket Atomik:**
   - Tetapkan timeout ketat per panggilan eksternal (mis. 5–8 detik).
   - Jika provider moderasi mengembalikan error 4xx/5xx, timeout, atau format respons tidak dikenali -> tangkap error dengan aman, catat kode error ke `moderation_details`, dan **tetapkan status `pending`** (JANGAN pernah auto-publish).
   - **Aturan Paket Atomik:** Keputusan `published` **hanya** terjadi jika `text === 'clean' AND photo === 'clean' AND (audio_path === null OR audio === 'clean') AND spam === 'clean'`. Jika ada satu saja status `'flagged' | 'uncertain' | 'error' | 'not_configured'`, seluruh baris `memories` disimpan sebagai `'pending'`.

### 6.3 Matriks Keputusan Status Otomatis

| Event Active? | File Valid (Magic Bytes + Size)? | Foto | Teks (`name` + `wish`) | Audio (jika ada) | Anti-Spam | Hasil Akhir (`memories.status`) |
|---|---|---|---|---|---|---|
| Tidak (`draft`/`archived`) | — | — | — | — | — | **Ditolak** (HTTP 403, tidak disimpan) |
| Ya | Tidak (corrupt/spoof/overlimit) | — | — | — | — | **Ditolak** (HTTP 422, hapus file Storage) |
| Ya | Ya | Clean | Clean | Tidak ada / Clean | Clean | **`published`** |
| Ya | Ya | Flagged / Uncertain | Clean | Tidak ada / Clean | Clean | **`pending`** |
| Ya | Ya | Clean | Flagged / Uncertain | Tidak ada / Clean | Clean | **`pending`** |
| Ya | Ya | Clean | Clean | Flagged / Gagal STT / Belum tersedia | Clean | **`pending`** |
| Ya | Ya | Error / Timeout / Belum ada AI | Error / Timeout / Belum ada AI | Error / Belum ada AI | Clean | **`pending`** |
| Ya | Ya | Clean | Clean | Clean | Terindikasi spam / duplikat | **`pending`** *(atau HTTP 429 jika flood berat)* |

### 6.4 Rekomendasi Kebutuhan Layanan Moderasi Otomatis `[BELUM FINAL]`

> **Catatan:** Bagian ini adalah rekomendasi spesifikasi kebutuhan untuk evaluasi vendor, **bukan keputusan pemilihan atau integrasi provider**.

Kriteria wajib sebelum memilih vendor:
1. **Dukungan Bahasa Indonesia:** Akurasi tinggi untuk bahasa Indonesia formal, gaul/slang, singkatan, serta transliterasi kata kasar/SARA pada teks dan transkripsi audio (STT).
2. **Privasi & Retensi Data:** Acara pernikahan memuat foto keluarga dan tamu (termasuk anak-anak). Vendor **wajib** memiliki opsi *zero data retention* (data tidak dipakai melatih model) dan kepatuhan privasi yang jelas.
3. **Biaya & Skalabilitas:** Model *pay-per-use* yang ekonomis untuk lonjakan akhir pekan saat hari acara pernikahan.
4. **Latensi & Keandalan:** Latensi moderasi gambar + teks < 2–3 detik agar pengalaman tamu di halaman sukses tidak terasa macet (atau strategi STT cepat untuk audio berdurasi pendek).

| Kebutuhan Komponen | Kriteria Teknis yang Harus Dievaluasi | Contoh Kandidat untuk Dievaluasi (Belum Dipilih) |
|---|---|---|
| **Moderasi Foto** | Klasifikasi NSFW, kekerasan, simbol kebencian; dukungan input bytes/URL; zero-retention; biaya per 1.000 gambar | Azure AI Content Safety, Google Cloud Vision SafeSearch, AWS Rekognition Moderation, OpenAI Multimodal Moderation |
| **Moderasi Teks** | Dukungan bahasa Indonesia (termasuk slang & context-aware hate speech), skor probabilitas per kategori agar bisa menetapkan zona abu-abu -> `pending` | OpenAI Moderation / LLM classifier dengan guardrails, Azure AI Content Safety Text, Perspective API (cek dukungan ID terbaru) |
| **Transkripsi Audio (STT)** | Pengenalan suara bahasa Indonesia dengan latar suara bising resepsi pernikahan, dukungan `audio/webm` & `audio/mp4`, biaya per menit | Whisper API / Groq Whisper, Deepgram Nova, Google Cloud Speech-to-Text |

---

## 7. Storage dan Signed URL (`digitalk-media`)

### 7.1 Desain Bucket dan Struktur Path
- **Bucket:** `digitalk-media` (`public = false`, `file_size_limit = 10485760`, `allowed_mime_types` sesuai baseline).
- **Konvensi Path yang Ditetapkan Server (Tidak Pernah dari Input Klien):**
  - Foto kiriman tamu: `events/<event_id>/submissions/<submission_uuid>/photo.<ext>`
  - Audio kiriman tamu: `events/<event_id>/submissions/<submission_uuid>/audio.<ext>`
  - Cover event: `events/<event_id>/cover/<cover_uuid>.<ext>`
- Penggunaan `<submission_uuid>` acak (UUIDv4) mencegah tebakan path, path traversal (`../`), dan tabrakan nama file.

### 7.2 Mekanisme Signed Upload URL (Tamu & Cover Admin)
Mengacu pada dokumentasi resmi Supabase Storage (`createSignedUploadUrl` & `uploadToSignedUrl`):
- `createSignedUploadUrl(path)` dipanggil **di sisi server (Edge Function)** menggunakan secret key (`sb_secret_...` / `service_role`).
- Token upload berlaku selama **2 jam** (default platform Supabase Storage) dan tidak memerlukan autentikasi tambahan atau policy `INSERT` terbuka untuk `anon` pada `storage.objects`.
- Atur opsi **`upsert: false`** (default) agar tamu tidak dapat menimpa file milik tamu lain atau file yang sudah lolos moderasi.
- Karena signed upload URL memvalidasi bucket limit (`file_size_limit` & `allowed_mime_types`), `submit-memory` tetap wajib memverifikasi **keberadaan file, ukuran per tipe, dan magic bytes** sebelum memproses moderasi.

### 7.3 Mekanisme Signed Download URL (Publik vs Admin)
Mengacu pada dokumentasi resmi Supabase Storage (*Serving assets from Storage*):
- Aset di bucket private **hanya** dapat diakses melalui `createSignedUrl` / `createSignedUrls` dari server atau endpoint `/object/authenticated/...` dengan JWT yang lolos RLS.
- Storage signed URL ditandatangani oleh internal signing key Storage yang terpisah dari Auth JWT signing key dan berlaku hingga waktu kedaluwarsa (`expiresIn`) habis. **Oleh karena itu, TTL harus pendek!**
  - **Publik (`get-public-gallery`):** Gunakan `createSignedUrls(paths, ttlSeconds)` secara batch hanya untuk media milik row `memories` berstatus `'published'` atau `'approved'` pada event `'active'`. Rekomendasi TTL `[BELUM FINAL]`: **300–900 detik (5–15 menit)** — cukup lama untuk tamu menjelajahi album, cukup singkat sehingga jika kiriman disembunyikan/ditolak admin, akses tautan lama segera kedaluwarsa.
  - **Admin (`admin-media-url`):** Gunakan `createSignedUrls` untuk media berstatus apa pun (`pending`, `published`, `approved`, `rejected`) **hanya** setelah verifikasi JWT + `admin_profiles`. Rekomendasi TTL `[BELUM FINAL]`: **120–300 detik (2–5 menit)**.

### 7.4 Penanganan Kegagalan Upload & File Yatim (Orphan Files)
1. **Upload gagal sebelum `submit-memory`:** Tidak ada row `memories` yang terbuat; tidak ada konten rusak di galeri.
2. **Upload berhasil, namun `submit-memory` gagal validasi atau tamu menutup browser:**
   - Jika `submit-memory` mendeteksi file invalid (magic bytes gagal / ukuran berlebih), `submit-memory` langsung menghapus objek via `supabaseAdmin.storage.from('digitalk-media').remove([paths])`.
   - Jika tamu menutup browser di antara Step 2 (upload) dan Step 3 (`submit-memory`), file akan menjadi *orphan file* di Storage.
   - **Mitigasi:** Gunakan tabel `private.upload_intents` (`expires_at = now() + interval '2 hours'`) dan jadwalkan pembersih berkala (mis. `pg_cron` memanggil Edge Function internal dengan secret key / `auth: 'secret'`) untuk mencari intent yang belum `consumed_at` melewati 24 jam (atau membandingkan objek prefix `submissions/` yang berusia > 24 jam terhadap `memories.photo_path`/`audio_path`), lalu **menghapus objek via Storage API** (bukan `DELETE FROM storage.objects` lewat SQL agar file fisik di S3 ikut terhapus sesuai peringatan resmi dokumentasi Storage Supabase).
3. **Database `INSERT` gagal setelah moderasi di `submit-memory`:** Tangkap error DB dan lakukan kompensasi penghapusan file di Storage.

---

## 8. Rancangan Edge Functions

### 8.1 Standar Keamanan & Autentikasi Global (Mengikuti Docs Terbaru Supabase)
1. **Service Role / Secret Key Server-Side Only:** Seluruh Edge Functions menginisialisasi admin client memakai `SUPABASE_SECRET_KEYS` (atau fallback `SUPABASE_SERVICE_ROLE_KEY` selama masa transisi) hanya di runtime Deno server. Tidak pernah dikembalikan ke response atau ditanam di frontend.
2. **Kesesuaian `verify_jwt` & Signing Keys:**
   - Mengacu pada dokumentasi Supabase (*Authorization headers*, *Securing Edge Functions*, *Migrating to publishable and secret API keys*):
     - Platform `verify_jwt = true` memeriksa header `Authorization: Bearer <user-jwt>`. Ia **tidak menerima** `sb_publishable_...` atau `sb_secret_...` di header `Authorization`.
     - Untuk **Fungsi Publik Tamu** (`create-guest-upload`, `submit-memory`, `get-public-gallery`, `report-memory`): set `verify_jwt = false` pada `supabase/config.toml` karena tamu tidak login ke Supabase Auth, lalu wajibkan verifikasi `apikey` / CORS origin allowlist, validasi input ketat, CAPTCHA (untuk fungsi mutasi/lapor), dan rate limiting di dalam handler.
     - Untuk **Fungsi Admin** (`admin-media-url`, `admin-moderate-memory`, `admin-event-cover`): **JANGAN pernah mematikan pemeriksaan autentikasi untuk mengatasi error.** Gunakan `verify_jwt = true` (atau jika project memakai asymmetric JWT signing keys / `@supabase/server` `withSupabase({ auth: 'user' })`, pastikan verifikasi JWT selalu dijalankan secara ketat pada baris pertama handler via `supabase.auth.getClaims()` / `getUser()`), tolak jika tidak ada token, tolak jika `is_anonymous === true`, lalu cek apakah `user_id` (`sub`) ada di `public.admin_profiles`.
3. **CORS Allowlist:** Jangan gunakan `*` secara sembarangan untuk fungsi mutasi/admin; batasi `Access-Control-Allow-Origin` ke domain produksi Digitalk (dan `localhost` khusus dev).

### 8.2 Spesifikasi Masing-Masing Edge Function

| Fungsi | Akses & Auth | Otorisasi | Validasi Input & Keamanan | Rate Limiting & Anti-Abuse | Tanggung Jawab Utama |
|---|---|---|---|---|---|
| **`create-guest-upload`** | Publik (`verify_jwt = false`), CORS allowlist | Cek `events.status = 'active'` | `event_slug` / `event_id` valid; `photo_mime` dalam whitelist gambar; `photo_size` <= limit; `audio_mime` & `audio_size` opsional dalam whitelist; wajib token CAPTCHA (`[BELUM FINAL]`) | Rate limit ketat per IP & per event (mis. 10 req/10 menit per IP) | Terbitkan path server-generated (`events/<id>/submissions/<uuid>/...`), catat `upload_intent`, buat Signed Upload URL (`upsert: false`) |
| **`submit-memory`** | Publik (`verify_jwt = false`), CORS allowlist | Cek `events.status = 'active'`; tidak pernah terima `status` dari request | Cek `upload_intent` valid & belum dipakai; sanitasi `guest_name` (1–70) & `wish` (1–600); cek keberadaan file di Storage; cek ukuran aktual & **magic bytes** | Rate limit per IP & dedup hash konten/gambar | Jalankan 7 layer moderasi otomatis; tetapkan `'published'` atau `'pending'`; `INSERT` ke `memories` & `moderation_logs`; bersihkan file jika invalid/gagal |
| **`get-public-gallery`** | Publik (`verify_jwt = false`), read-only | Hanya `events.status = 'active'` & `memories.status IN ('published', 'approved')` | Validasi `slug`, `limit` (max 50), `cursor`/`offset`, sanitasi `q` | Rate limit baca per IP (mencegah scraping/signed-URL abuse) | Ambil data event & memories dengan **kolom publik eksplisit** (tanpa metadata moderasi); generate batch `createSignedUrls` (TTL 5–15 mnt) untuk foto, audio, & cover |
| **`report-memory`** | Publik (`verify_jwt = false`), CORS allowlist | Hanya target `memories` milik event `active` yang berstatus `published` (atau `approved` `[BELUM FINAL]`) | Validasi `memory_id` (UUID), `reason` (3–300 char), wajib CAPTCHA token; buat `reporter_hash` HMAC IP+UA | Rate limit ketat per IP + `UNIQUE(memory_id, reporter_hash)` | Simpan laporan di `memory_reports`; jika target `published`, pindahkan ke `'pending'` (`reported_by_visitor`) & catat `moderation_logs` |
| **`admin-media-url`** | Admin only (`Authorization: Bearer <user-jwt>`) | Validasi JWT (`getClaims()`/`getUser()`, non-anonymous) + cek `public.admin_profiles` | Validasi array `memory_ids` (max batch 50) atau `event_id` (cover) | Rate limit normal per `admin_user_id` | Generate batch `createSignedUrls` TTL sangat pendek (2–5 mnt) untuk media berstatus apa pun (`pending`, `published`, `approved`, `rejected`) |
| **`admin-moderate-memory`** | Admin only (`Authorization: Bearer <user-jwt>`) | Validasi JWT + cek `public.admin_profiles` | Validasi `memory_id`, `action` whitelist (`approve`, `reject`, `hide`, `republish`, `delete`), validasi state transition, `reason` wajib saat reject/hide | Rate limit per `admin_user_id` | Perbarui `status` + metadata moderasi; untuk `delete` hapus objek Storage via Storage API lalu hapus row `memories`; selalu catat `moderation_logs` |
| **`admin-event-cover`** | Admin only (`Authorization: Bearer <user-jwt>`) | Validasi JWT + cek `public.admin_profiles` | Validasi `event_id`, `action` (`create_upload_url`, `confirm`, `remove`), MIME gambar & magic bytes saat konfirmasi | Rate limit per `admin_user_id` | Kelola signed upload URL cover ke `events/<id>/cover/<uuid>.<ext>`, update `events.cover_image_path`, hapus cover lama via Storage API |

---

## 9. Rancangan Admin Dashboard (Sesuai Model B)

Mengintegrasikan fitur prototype `#view-admin` di [index.html](digitalk_by_momentalk/index.html) dengan kebutuhan operasional Model B:

1. **Ringkasan Statistik Acara:** Total kiriman, jumlah `published` (otomatis), `approved` (manual), `pending` (antrean tinjauan), `rejected` (ditolak/disembunyikan), pesan suara, dan total laporan terbuka.
2. **Bagian/Tab 1 — Galeri Sudah Dipublikasikan (`published` & `approved`):**
   - Menampilkan kiriman yang saat ini tayang di galeri publik, lengkap dengan badge sumber (`Lolos Otomatis` vs `Disetujui Admin`).
   - Tombol aksi: **Sembunyikan** (`-> rejected`), **Hapus** (permanen).
3. **Bagian/Tab 2 — Antrean Pemeriksaan (`pending`):**
   - Diurutkan dari terlama (atau prioritas yang berasal dari laporan tamu / `reported_by_visitor` di paling atas).
   - Menampilkan badge pemicu penahanan (Foto dicurigai / Teks dicurigai / Audio gagal diperiksa / Layanan moderasi tidak tersedia / Dilaporkan pengunjung).
   - Tombol aksi: **Terbitkan** (`-> approved`), **Tolak** (`-> rejected`), **Hapus**.
4. **Bagian/Tab 3 — Ditolak / Disembunyikan (`rejected`):**
   - Menyimpan arsip kiriman yang ditolak atau disembunyikan.
   - Tombol aksi: **Terbitkan Kembali** (`-> approved`), **Hapus**.
5. **Panel Detail Alasan & Preview Media Aman:**
   - Menampilkan `moderation_reason`, ringkasan `moderation_details` (skor/kategori tiap komponen, hasil transkrip audio bila ada, serta daftar alasan laporan dari `memory_reports`).
   - Preview foto dan pemutar audio dimuat **hanya melalui signed URL dari `admin-media-url`** saat item dibuka/ditampilkan di daftar admin.
6. **Bagian/Tab 4 — Riwayat Tindakan Moderasi Admin (`moderation_logs`):**
   - Tabel kronologis berisi waktu, nama admin (`admin_profiles.display_name`) atau sistem, ID/nama tamu kiriman, aksi, transisi status (`previous -> new`), dan alasan/catatan.
7. **Pengaturan Acara & Ekspor JSON:**
   - Mempertahankan form pengaturan (`couple_names`, `event_date`, `welcome_message`) + status event (`draft`/`active`/`archived`) dan unggah/hapus cover event (`admin-event-cover`).
   - Tombol **Ekspor JSON** tetap dipertahankan bagi admin terautentikasi (mengambil data via jalur admin aman, bukan dari IndexedDB lokal).

---

## 10. Risiko Keamanan dan Perlindungan (Threat Model)

| Risiko / Vektor Serangan | Dampak | Perlindungan di Rancangan V3 |
|---|---|---|
| **Tamu memanipulasi payload untuk langsung `status = 'published'` / `'approved'`** | Bypass moderasi; konten terlarang tayang publik | `anon` tidak punya `INSERT`/`UPDATE` pada `memories`; `submit-memory` mengabaikan/menolak field `status` dari klien; `status` dihitung 100% di backend; default DB `'pending'`. |
| **Layanan moderasi AI down / timeout / belum terpasang** | Konten berbahaya lolos otomatis (*fail-open*) | Aturan keras *fail-safe*: setiap error/timeout/unconfigured menghasilkan `status = 'pending'`. |
| **Upload file palsu / polyglot / berbahaya dengan spoofing MIME `image/jpeg`** | File non-gambar atau script tersimpan di bucket | Verifikasi ukuran & **magic bytes** file biner aktual di `submit-memory` setelah upload; tolak & hapus jika tidak cocok; `digitalk-media` tetap private (tidak disajikan sebagai `text/html`). |
| **Akses langsung foto `pending` / `rejected` via Storage URL atau Data API** | Kebocoran foto yang ditahan/ditolak ke publik | Bucket `public = false`, 0 policy `anon` pada `storage.objects`, `REVOKE SELECT` dari `anon` pada `memories`, `get-public-gallery` hanya menandatangani URL untuk `published`/`approved` pada event `active`, TTL pendek. |
| **Kebocoran `moderation_reason` atau catatan internal ke publik** | Mempermudah penyerang menguji bypass filter; kebocoran info sensitif | Kolom internal tidak pernah diseleksi di `get-public-gallery` dan tidak bisa dibaca `anon` lewat PostgREST. |
| **Spam upload / DoS kuota Storage (file yatim berulang)** | Pembengkakan biaya Storage & gangguan layanan | Anti-bot CAPTCHA + rate limit di `create-guest-upload`; `upload_intents` dengan expiry; job cleanup menghapus objek yatim via Storage API setelah TTL. |
| **Penyalahgunaan tombol Laporkan (*Mass-Report Griefing*)** | Penyerang menyembunyikan seluruh galeri acara | Rate limit ketat per IP + CAPTCHA + dedup `UNIQUE(memory_id, reporter_hash)`; evaluasi kebijakan khusus untuk kiriman `approved` (`[BELUM FINAL]`). |
| **Pengguna login biasa / `anonymous` auth memanggil fungsi admin** | Non-admin memoderasi atau melihat foto `pending` | Setiap fungsi admin memverifikasi JWT (`getClaims()`/`getUser()`), menolak `is_anonymous = true`, dan memverifikasi keberadaan `sub` di `public.admin_profiles`. |
| **Kebocoran `service_role` / `sb_secret_...` ke frontend** | Bypass total RLS & kontrol penuh DB/Storage | Secret hanya disimpan di Supabase Edge Function Secrets; frontend hanya memakai `sb_publishable_...`; secret key Supabase secara native menolak request browser (`User-Agent`). |
| **Fungsi `SECURITY DEFINER` / `TRUNCATE` terbuka ke `anon`** | Surface area serangan SQL / eskalasi | Cabut `TRUNCATE/TRIGGER/REFERENCES/MAINTAIN` dari `anon` & `authenticated`; tutup seluruh Security Advisor baseline (`0011`, `0028`, `0029`, `0003`, `0006`). |

---

## 11. Test Plan (14 Skenario Pengujian Wajib)

Pengujian wajib dijalankan pada **Supabase Local / Staging Branch** sebelum deployment ke production:

| No | Skenario Pengujian | Langkah / Input | Hasil yang Diharapkan |
|---|---|---|---|
| **1** | **Kiriman normal otomatis `published`** | Mock/provider moderasi mengembalikan `clean` untuk foto, teks, dan audio (jika ada) pada event `active`. | `submit-memory` mengembalikan `201`, row tersimpan dengan `status = 'published'`, log `auto_publish` tercatat, kiriman langsung muncul di `get-public-gallery`. |
| **2** | **Foto mencurigakan menjadi `pending`** | Upload foto valid (JPEG) namun hasil moderasi foto mengembalikan `flagged`/`uncertain`. | Row tersimpan dengan `status = 'pending'`, `moderation_reason` terisi, tidak muncul di `get-public-gallery`, muncul di antrean `pending` admin. |
| **3** | **Ucapan mencurigakan menjadi `pending`** | Upload foto bersih, namun `wish` atau `guest_name` mengandung kata terlarang / link spam. | **Seluruh paket** ditahan dengan `status = 'pending'`; foto tidak mendapat signed URL publik di `get-public-gallery`. |
| **4** | **Audio gagal diperiksa menjadi `pending`** | Kiriman menyertakan audio valid, namun STT/moderasi audio mengembalikan error/timeout atau belum tersedia. | **Seluruh paket** ditahan dengan `status = 'pending'` (`audio_moderation_unavailable`/`failed`), tidak auto-publish. |
| **5** | **Layanan moderasi gagal tidak boleh auto-publish** | Simulasikan provider moderasi HTTP 500 / timeout / network error / env key kosong. | `submit-memory` tidak gagal crash dan **tidak** mengembalikan `published`; status wajib `'pending'` dengan alasan kegagalan layanan. |
| **6** | **Event `draft` atau `archived` tidak menerima kiriman** | Panggil `create-guest-upload` dan `submit-memory` dengan `event_id`/`slug` berstatus `draft` atau `archived`. | Ditolak dengan HTTP `403`/`404`, tidak ada upload URL maupun row `memories` yang dibuat. |
| **7** | **Admin dapat memeriksa dan menyetujui kiriman `pending`** | Admin login memanggil `admin-media-url` lalu `admin-moderate-memory` dengan `action: 'approve'`. | Admin menerima signed URL preview; status berubah `pending` -> `approved`, `moderated_by` & `moderated_at` terisi, log `approve` tercatat, kiriman tampil di `get-public-gallery`. |
| **8** | **Admin dapat menolak / menyembunyikan kiriman** | Admin memanggil `admin-moderate-memory` (`reject` pada `pending`, atau `hide` pada `published`/`approved`) dengan alasan. | Status berubah menjadi `rejected`, langsung hilang dari `get-public-gallery`, log `reject`/`hide` tercatat. |
| **9** | **Foto/kiriman yang dilaporkan dapat disembunyikan** | Pengunjung memanggil `report-memory` pada item `published` dengan alasan & token anti-bot valid. | Item berpindah `published` -> `pending`, `memory_reports` bertambah 1, log `report_quarantine` tercatat, item hilang dari `get-public-gallery`; laporan duplikat dari `reporter_hash` sama ditolak. |
| **10** | **Pengunjung tidak dapat mengakses foto `pending` atau `rejected`** | `anon` memanggil Data API `/rest/v1/memories`, `get-public-gallery`, dan endpoint Storage `/object/public/` atau `/object/authenticated/` untuk file `pending`/`rejected`. | Data API menolak (`401`/`403`/permission denied), `get-public-gallery` tidak menyertakan item, dan Storage mengembalikan `400`/`403`/`404`. |
| **11** | **Pengunjung hanya menerima signed URL untuk media `published`/`approved` pada event `active`** | Panggil `get-public-gallery` untuk event `active` yang memiliki campuran item `published`, `approved`, `pending`, `rejected`, serta uji signed URL sebelum & sesudah TTL habis. | Hanya item `published` dan `approved` yang menerima signed URL; item event `draft`/`archived` tidak dikembalikan; signed URL gagal diakses setelah TTL kedaluwarsa. |
| **12** | **Tamu tidak dapat mengubah status melalui manipulasi request** | Kirim `status: 'published'` / `'approved'` pada payload `submit-memory`, atau coba `POST`/`PATCH` langsung ke `/rest/v1/memories` sebagai `anon`. | `submit-memory` mengabaikan/menolak manipulasi status dari klien; PostgREST `INSERT`/`UPDATE` langsung oleh `anon` gagal (`42501` permission denied). |
| **13** | **Pengguna non-admin tidak dapat mengakses fungsi moderasi** | Panggil `admin-media-url`, `admin-moderate-memory`, `admin-event-cover` tanpa token, dengan publishable key saja, dengan user `authenticated` biasa (tidak di `admin_profiles`), dan dengan anonymous user. | Semua ditolak dengan HTTP `401` atau `403`; tidak ada perubahan DB maupun signed URL yang diterbitkan. |
| **14** | **Sistem menangani kegagalan upload dan file yatim** | (a) Upload file berformat palsu (mis. file teks di-rename `.jpg`) lalu panggil `submit-memory`; (b) Upload sukses ke Storage lalu batalkan `submit-memory` dan jalankan cleanup job melewati TTL. | (a) `submit-memory` menolak dengan `422` dan menghapus objek Storage segera; (b) tidak ada row `memories` yatim dan cleanup job menghapus objek Storage yatim via Storage API. |

---

## 12. Migration Plan (Bertahap & Aman Terhadap Transaksi PostgreSQL)

### 12.1 Aturan Baku Migration
1. **`20261210000100_baseline_schema.sql` TIDAK BOLEH DIUBAH.** File baseline ini hanya perlu ditandai sebagai *applied* (atau disinkronkan melalui `supabase migration repair --status applied 20261210000100` setelah verifikasi drift) sesuai catatan pada file baseline tersebut.
2. **Jangan Jalankan DDL Langsung di SQL Editor Production:** Seluruh perubahan harus melalui file migration di `supabase/migrations/`, diuji pada Supabase local (`supabase db reset`) dan staging branch terlebih dahulu, serta diawali verifikasi backup fisik (lihat prosedur di [01_PRE_CHANGE_DATABASE_BACKUP_STATE.md](supabase/docs/01_PRE_CHANGE_DATABASE_BACKUP_STATE.md) dan catatan kehilangan data `events` pada dump lama di [BACKUP_VERIFICATION.txt](supabase/backups/BACKUP_VERIFICATION.txt) — wajib ambil ulang fresh dump sebelum eksekusi!).

### 12.2 Urutan Migration yang Direncanakan (Belum Dibuat / Belum Dijalankan)

> **Peringatan Teknis PostgreSQL (`ALTER TYPE ... ADD VALUE`):**
> Di PostgreSQL 12+, `ALTER TYPE ... ADD VALUE` dapat berjalan di dalam blok transaksi, namun nilai enum baru **tidak boleh direferensikan** di dalam transaksi yang sama sebelum `COMMIT` (akan memicu error `55P04: unsafe use of new value "published" of enum type memory_status`). Karena Supabase CLI mengeksekusi setiap file migration dalam transaksinya sendiri, penambahan enum `'published'` **wajib dipisahkan** ke file migration tersendiri sebelum migration yang mulai menggunakan `'published'`.

1. **Migration A — Sync Index Production (Jika Diperlukan Rekonsiliasi Baseline):**
   - Menjamin idempotensi dua index production yang sudah ada (`CREATE INDEX IF NOT EXISTS events_status_idx ...` dan `CREATE INDEX IF NOT EXISTS memories_event_status_idx ...`) agar local/staging identik dengan production.
2. **Migration B — Extend Enum `memory_status` (Transaksi Terpisah):**
   - Hanya berisi: `ALTER TYPE public.memory_status ADD VALUE IF NOT EXISTS 'published';`
   - Selesai dan ter-commit sebelum Migration C berjalan.
3. **Migration C — Skema Moderasi, Audit Log, Pelaporan, & Index Pendukung:**
   - Menambah kolom terukur pada `public.memories` (`moderation_reason`, `moderation_details`, `moderated_at`, `moderated_by`).
   - Membuat tabel `public.moderation_logs` dan `public.memory_reports`.
   - Membuat schema `private` + `private.upload_intents` (dan `private.rate_limits` jika dipilih).
   - Mempertahankan 3 index existing (`events_status_idx`, `memories_event_status_idx`, `memories_event_submitted_idx`) dan menambahkan partial index galeri publik (`WHERE status IN ('published', 'approved')`), partial index antrean `pending`, serta index log/report.
4. **Migration D — Functions Hardening, Privileges/GRANT, RLS, & Storage Policies:**
   - Memperbarui `public.set_updated_at()` dengan `SET search_path = ''` dan mencabut `EXECUTE` dari `PUBLIC`, `anon`, `authenticated`.
   - Menghapus/memperketat `public.is_digitalk_admin()` (menutup advisor `0028` & `0029`).
   - Mencabut `TRUNCATE`, `TRIGGER`, `REFERENCES`, `MAINTAIN` dari `anon` dan `authenticated` pada seluruh tabel `public`, serta memperbaiki `ALTER DEFAULT PRIVILEGES`.
   - Mencabut seluruh akses `anon` pada `public.memories` dan menghapus policy lama `"public reads approved memories for active events"`.
   - Menerapkan seluruh RLS policy V3 pada `admin_profiles`, `events`, `memories`, `moderation_logs`, `memory_reports` dengan `(select auth.uid())` dan pengecekan `is_anonymous = false`.
   - Memastikan bucket `digitalk-media` tetap private (`public = false`) dan 0 policy terbuka untuk `anon`.

---

## 13. Tahap Implementasi yang Direkomendasikan

| Fase | Ruang Lingkup Pekerjaan | Prasyarat / Gate Keluar |
|---|---|---|
| **Fase 0: Finalisasi Keputusan & Backup Segar** | Tutup seluruh butir `[BELUM FINAL]` (provider moderasi AI atau mode transisi `pending`, perilaku `report-memory` pada `approved`, backend rate limit, anti-bot, TTL). Ambil dump schema & data terbaru dari production (mengatasi temuan dump `events` kosong di `BACKUP_VERIFICATION.txt`). | Keputusan tertulis disetujui; backup fresh terverifikasi. |
| **Fase 1: Database Migrations (Local & Staging)** | Buat Migration A–D, uji `supabase db reset`, jalankan Security & Performance Advisors (`get_advisors` / `supabase db advisors`) hingga bersih dari temuan kritikal. | Seluruh migration sukses di staging; 0 advisor warning untuk `search_path`, `SECURITY DEFINER`, `initplan`, multiple policies. |
| **Fase 2: Edge Functions & Shared Moderation Module** | Bangun `_shared/` (auth admin verifier, magic bytes validator, rate limiter, moderasi lokal + adapter moderasi eksternal) serta 7 Edge Functions + job cleanup orphan files. | Unit & integration test untuk seluruh 7 fungsi lulus di lokal/staging. |
| **Fase 3: Integrasi Frontend (Tamu, Galeri, & Admin Dashboard)** | Migrasikan `digitalk_by_momentalk` dari IndexedDB prototype ke Supabase Auth (admin), `sb_publishable_...`, `get-public-gallery`, alur 3-langkah tamu, `report-memory`, dan Admin Dashboard V3. | Seluruh fitur prototype lama tetap berjalan dengan backend online. |
| **Fase 4: Verifikasi Test Plan & Cutover Production** | Jalankan 14 skenario Test Plan di staging, audit tidak ada secret key di bundle frontend, aktifkan Leaked Password Protection di Auth Dashboard, lalu deploy terurut (DB migrations -> Edge Functions -> Frontend). | 14/14 test case lulus; monitoring log Edge Functions & Storage aktif pasca-rilis. |
