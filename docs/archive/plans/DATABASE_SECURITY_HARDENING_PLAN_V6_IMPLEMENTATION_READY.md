# DATABASE SECURITY HARDENING PLAN — DIGITALK BY MOMENTALK (VERSI 6 — IMPLEMENTATION READY)

**Arsitektur Target:** **Model B — Auto Publish with Hybrid Moderation**  
**Project Target:** `digitalk-production` (`project_ref`: `<PROD_PROJECT_REF>`)  
**Status Dokumen:** **Spesifikasi Teknis Siap Implementasi — Planning Document (Belum Dieksekusi)**  
**Tanggal Penyusunan:** 2026-12-17  
**Dokumen Sebelumnya (Tidak Ditimpa):**
- [DATABASE_SECURITY_HARDENING_PLAN_V3_AUTO_PUBLISH.md](DATABASE_SECURITY_HARDENING_PLAN_V3_AUTO_PUBLISH.md)
- [DATABASE_SECURITY_HARDENING_PLAN_V4_REVIEWED.md](DATABASE_SECURITY_HARDENING_PLAN_V4_REVIEWED.md)
- [DATABASE_SECURITY_HARDENING_PLAN_V5_FINAL_DECISIONS.md](DATABASE_SECURITY_HARDENING_PLAN_V5_FINAL_DECISIONS.md)

**Referensi Kondisi Database & Prototype Saat Ini:**
- [01_PRE_CHANGE_DATABASE_BACKUP_STATE.md](supabase/docs/01_PRE_CHANGE_DATABASE_BACKUP_STATE.md)
- [20261210000100_baseline_schema.sql](supabase/migrations/20261210000100_baseline_schema.sql)
- [backup_schema_before_hardening.sql](supabase/backups/backup_schema_before_hardening.sql)
- [BACKUP_VERIFICATION.txt](supabase/backups/BACKUP_VERIFICATION.txt)
- [index.html](digitalk_by_momentalk/index.html)

> **PERINGATAN RUANG LINGKUP (PLANNING ONLY):**
> Dokumen ini merupakan spesifikasi teknis perencanaan sebelum implementasi dimulai. **Belum ada SQL yang dijalankan, belum ada file migration baru yang dibuat, belum ada Edge Function yang dibuat atau di-deploy, dan tidak ada perubahan pada database Supabase, `20261210000100_baseline_schema.sql`, frontend prototype, PAT, maupun konfigurasi MCP.**

---

## 1. Tujuan dan Ruang Lingkup

### 1.1 Tujuan
Dokumen V6 menyempurnakan [DATABASE_SECURITY_HARDENING_PLAN_V5_FINAL_DECISIONS.md](DATABASE_SECURITY_HARDENING_PLAN_V5_FINAL_DECISIONS.md) menjadi spesifikasi teknis tingkat implementasi untuk mengamankan database PostgreSQL, Supabase Storage, Supabase Auth (Admin MFA), dan seluruh Edge Functions pada platform **Digitalk by Momentalk**, sekaligus menutup delapan temuan teknis kritis dari V5 (`archived_at`, token Turnstile sekali pakai, transaksi atomik, batas signed upload URL, verifikasi durasi audio di Deno, imutabilitas `moderation_logs`, identitas pelapor anti-abuse, serta pemulihan MFA admin).

### 1.2 Ruang Lingkup & Batasan
- **Termasuk dalam spesifikasi:** Skema database target, audit ulang terhadap kondisi production (`events`, `memories`, `admin_profiles`, `is_digitalk_admin()`, `set_updated_at()`, 5 policy awal, 3 index production, bucket `digitalk-media`), Permission/GRANT matrix, RLS matrix, spesifikasi lengkap 7 Edge Functions, rencana migration bertahap A–D, kontrak integrasi provider eksternal (moderasi, Upstash Redis, Cloudflare Turnstile), test plan lengkap, risiko, dan readiness checklist.
- **Di luar ruang lingkup pekerjaan dokumen ini:** Eksekusi DDL/SQL, pembuatan file `.sql` di `supabase/migrations/`, deployment Edge Functions, perubahan kode [index.html](digitalk_by_momentalk/index.html), maupun modifikasi kredensial/PAT/MCP.
- **Fitur prototype yang dipertahankan:** Seluruh fitur inti pada [index.html](digitalk_by_momentalk/index.html) (Beranda/Cara Kerja, kamera & upload foto wajib, nama + ucapan 1–600 karakter, pesan suara opsional, Digital Memory Album dengan pencarian, halaman sukses, dan Admin Workspace lengkap beserta pengaturan acara dan ekspor JSON) dipetakan penuh ke backend online.

---

## 2. Arsitektur Digitalk

Digitalk adalah platform **multi-event digital wedding guestbook** yang dikelola oleh admin Momentalk. Setiap acara direpresentasikan sebagai satu record di `public.events` (diisolasi per `event_id` dan `slug`), sedangkan kiriman tamu disimpan di `public.memories` dan media fisiknya disimpan di private bucket `digitalk-media`.

```mermaid
flowchart LR
    subgraph Client ["Browser (Tanpa Secret Key)"]
        GuestUI["Guest UI (Publishable Key + Turnstile)"]
        AdminUI["Admin Dashboard (Publishable Key + User JWT AAL2)"]
    end

    subgraph Edge ["Supabase Edge Functions (Deno Runtime)"]
        EF1["create-guest-upload"]
        EF2["submit-memory"]
        EF3["get-public-gallery"]
        EF4["report-memory"]
        EF5["admin-media-url"]
        EF6["admin-moderate-memory"]
        EF7["admin-event-cover"]
        EF8["cleanup-orphan-media (Internal Cron)"]
    end

    subgraph External ["Layanan Eksternal (Evaluasi / Belum Terintegrasi)"]
        Turnstile["Cloudflare Turnstile (siteverify)"]
        Redis["Upstash Redis (Rate Limit REST)"]
        ModAI["Provider Moderasi (Foto, Teks ID, STT Audio)"]
    end

    subgraph SupabaseCore ["Supabase Platform"]
        Auth["Supabase Auth (Email/Password + Mandatory TOTP AAL2)"]
        PG["PostgreSQL (RLS + GRANT Minimal + RPC Atomik)"]
        Storage["Supabase Storage (Bucket Private: digitalk-media)"]
    end

    GuestUI --> EF1 & EF2 & EF3 & EF4
    AdminUI --> Auth
    AdminUI --> EF5 & EF6 & EF7
    AdminUI -. "SELECT terbatas (AAL2) / events & own admin_profiles" .-> PG

    EF1 & EF2 & EF4 --> Turnstile
    EF1 & EF2 & EF3 & EF4 & EF5 & EF6 & EF7 --> Redis
    EF2 --> ModAI

    EF1 & EF2 & EF3 & EF4 & EF5 & EF6 & EF7 & EF8 --> PG
    EF1 & EF2 & EF3 & EF5 & EF6 & EF7 & EF8 --> Storage
```

---

## 3. Keputusan Final V5 yang Dipertahankan

Seluruh keputusan inti V5 berikut dipertahankan secara penuh tanpa pelemahan:

1. **Multi-Event Platform:** Dikelola admin Momentalk (`public.admin_profiles`), dengan isolasi data per `event_id`.
2. **Model Moderasi:** **Model B — Auto Publish with Hybrid Moderation**.
3. **Paket Foto + Teks:** Paket foto dan teks yang lolos seluruh pemeriksaan otomatis dapat berstatus `published` (hanya setelah provider terintegrasi & diaktifkan).
4. **Audio Opsional (`All-or-Nothing`):** Jika `audio_path IS NULL`, pemeriksaan foto dan teks yang berhasil menjadi dasar publikasi (`published`). Jika `audio_path IS NOT NULL` tetapi pemeriksaan audio gagal atau belum tersedia, **seluruh paket masuk `pending`**.
5. **Isolasi Konten Non-Publik:** Konten berstatus `pending` atau `rejected` tidak pernah muncul di galeri publik maupun memperoleh signed URL publik.
6. **Gerbang Production Auto-Publish:** `AUTO_PUBLISH` tetap **dinonaktifkan** di production sampai seluruh provider moderasi yang relevan benar-benar terintegrasi, terkonfigurasi, dan lulus pengujian.
7. **Report Abuse Protection:** Ambang awal tetap **3 pelapor unik dalam 30 menit** untuk konten `published` (konfigurabel tanpa mengubah alur utama); 1 laporan tidak otomatis menyembunyikan foto; konten `approved` mendapat perlindungan tambahan terhadap *mass-report*.
8. **Kandidat Layanan Pendukung:** **Upstash Redis** sebagai kandidat utama rate limiting; **Cloudflare Turnstile** sebagai kandidat utama anti-bot.
9. **Penutupan Akses Langsung `anon`:** Tidak ada akses langsung `anon` ke `public.events` maupun `public.memories`; seluruh bacaan publik melalui Edge Function (`get-public-gallery`).
10. **Private Storage & TTL:** Bucket `digitalk-media` tetap `public = false`; target signed URL publik **180 detik**, admin **120 detik**, dan `Cache-Control` upload **60 detik**.
11. **Batas Media:** Foto maks **10 MB**, audio maks **5 MB**, durasi audio maks **60 detik**, wajib divalidasi di server.
12. **Retensi Audit Log:** `moderation_logs` dipertahankan **24 bulan setelah `events.archived_at`**.
13. **MFA Admin:** **MFA TOTP dan `aal2` wajib** untuk seluruh akun admin pada operasi sensitif.
14. **Least Privilege `service_role`:** Tidak ada `GRANT ALL`; `service_role` hanya mendapat privilege eksplisit minimal per tabel.

---

## 4. Koreksi dan Penyelesaian Temuan V5

Setiap temuan kritis V5 diselesaikan dengan format: **Masalah**, **Keputusan Teknis**, **Alasan**, dan **Cara Pengujian**.

### A. `archived_at` dan Retensi

- **Masalah:** Pada baseline dan V5, tabel `public.events` belum memiliki kolom `archived_at`, sehingga retensi 24 bulan pasca-arsip belum memiliki jangkar waktu yang presisi. Memakai `updated_at` keliru karena perubahan metadata lain ikut mengubah `updated_at`.
- **Keputusan Teknis:**
  - Tambahkan kolom `archived_at timestamptz NULL` pada `public.events`.
  - Tambahkan constraint konsistensi tabel:
    `CONSTRAINT events_archived_at_consistency CHECK ((status = 'archived'::public.event_status AND archived_at IS NOT NULL) OR (status <> 'archived'::public.event_status AND archived_at IS NULL))`
  - Tambahkan trigger `BEFORE INSERT OR UPDATE` (`private.sync_event_archived_at()`) pada `public.events`:
    1. **Pertama kali masuk `'archived'`:** Jika `OLD` belum `'archived'` (atau `INSERT` langsung `'archived'`) dan `NEW.status = 'archived'`, set `NEW.archived_at = now()`.
    2. **Tetap berada dalam `'archived'`:** Jika `OLD.status = 'archived'` dan `NEW.status = 'archived'` (mis. admin mengubah `welcome_message` atau `couple_names`), pertahankan `NEW.archived_at = OLD.archived_at` (tidak di-overwrite oleh `now()` maupun `updated_at`).
    3. **Keluar dari `'archived'`:** Jika `OLD.status = 'archived'` dan `NEW.status <> 'archived'` (`'active'` atau `'draft'`), set `NEW.archived_at = NULL`.
    4. **Diarsipkan kembali:** Jika `OLD.status <> 'archived'` dan `NEW.status = 'archived'`, set `NEW.archived_at = now()` sehingga hitungan retensi 24 bulan dimulai dari penutupan arsip terbaru.
  - Gunakan `events.archived_at <= now() - interval '24 months'` sebagai dasar kelayakan retensi, dan tolak `DELETE` pada `public.events` (lewat trigger `BEFORE DELETE`) apabila masih ada `moderation_logs` dengan `event_id = OLD.id` dan event belum melewati masa retensi 24 bulan sejak `archived_at`.
- **Alasan:** Memisahkan waktu pengarsipan dari `updated_at` menjaga integritas hukum/audit retensi 24 bulan walaupun ada pembaruan data acara.
- **Cara Pengujian:** Uji keempat transisi status pada `events` (`active -> archived`, `archived -> update kolom lain`, `archived -> active`, `active -> archived` kembali), verifikasi `archived_at` tepat sesuai aturan dan `CHECK` constraint menolak inkonsistensi manual, serta verifikasi `DELETE` event ditolak sebelum `archived_at + 24 bulan`.

### B. Cloudflare Turnstile (Single-Use Token)

- **Masalah:** Token Turnstile bersifat **sekali pakai** (*single-use*) dengan masa berlaku terbatas (~300 detik) pada server Cloudflare (`siteverify`). Jika token dari `create-guest-upload` dipakai ulang pada `submit-memory`, Cloudflare akan menolak dengan error `timeout-or-duplicate`.
- **Keputusan Teknis:**
  - Setiap endpoint mutasi publik wajib menerima dan memverifikasi **token Turnstile baru yang independen**:
    1. **`create-guest-upload`:** Meminta token Turnstile #1 (`turnstile.execute()` / widget ter-reset) tepat sebelum membuat `upload_intent`.
    2. **`submit-memory`:** Setelah upload Storage selesai, frontend memicu `turnstile.reset()` + memperoleh **token Turnstile #2 yang baru** sebelum memanggil `submit-memory`.
    3. **`report-memory`:** Memicu widget/token Turnstile baru untuk setiap aksi pelaporan.
  - **Validasi Server-Side:** Edge Function mengirim `secret` (`CLOUDFLARE_TURNSTILE_SECRET_KEY`), `response` (token), `remoteip` (`cf-connecting-ip`), serta memeriksa `outcome.success === true`, kecocokan `outcome.hostname` terhadap domain Digitalk yang diizinkan, dan (bila diset) `outcome.action` (`guest_upload`, `guest_submit`, `guest_report`) agar token dari satu aksi tidak bisa ditukar ke aksi lain.
  - **Penanganan Token Kedaluwarsa / Gagal:**
    - Jika `siteverify` mengembalikan `false` (`timeout-or-duplicate`, invalid, hostname mismatch), kembalikan HTTP `403` (`turnstile_failed` / `captcha_expired`).
    - Khusus `submit-memory`, kegagalan Turnstile **tidak langsung menghapus file Storage** yang sudah terunggah jika `upload_intent` masih valid; frontend me-reset Turnstile dan meminta tamu mencoba ulang submit dengan token baru tanpa mengunggah ulang foto. Jika tamu batal, orphan cleanup akan membersihkan file setelah intent + URL upload kedaluwarsa.
    - Jika layanan `siteverify` Cloudflare timeout/error jaringan -> *fail-closed* dengan HTTP `503` (jangan lewati verifikasi bot).
- **Alasan:** Mencegah *replay attack* token dan memastikan setiap operasi mutasi publik melewati tantangan anti-bot yang sah.
- **Cara Pengujian:** Uji replay token yang sama dari `create-guest-upload` ke `submit-memory` (harus `403`), uji token kedaluwarsa/acak (`403`), uji salah `action`/`hostname` (`403`), dan uji retry `submit-memory` dengan token segar memakai `upload_intent` yang sama (harus berhasil).

### C. Transaksi Atomik (`submit-memory` & `report-memory`)

- **Masalah:** Panggilan CRUD terpisah via `supabase-js` (`INSERT memories`, `UPDATE upload_intents`, `INSERT moderation_logs`) berjalan dalam transaksi HTTP terpisah. Kegagalan di tengah jalan dapat menghasilkan memory tanpa log, intent terpakai tanpa memory, atau *race condition* ketika dua laporan masuk bersamaan.
- **Keputusan Teknis:**
  - Bungkus seluruh operasi multi-tabel ke dalam **PostgreSQL RPC** (`SECURITY INVOKER`, `SET search_path = ''`, `REVOKE EXECUTE FROM PUBLIC, anon, authenticated; GRANT EXECUTE TO service_role;`) sehingga hanya dapat dipanggil oleh Edge Functions dengan secret key:
    1. **`public.rpc_commit_memory_submission(...)`** untuk `submit-memory`:
       - Mengunci baris `private.upload_intents` dengan `SELECT ... FOR UPDATE`.
       - Mengunci baris `public.events` dengan `SELECT ... FOR SHARE` untuk memastikan `events.status = 'active'` selama transaksi berlangsung.
       - Memverifikasi `intent.consumed_at IS NULL`, `intent.expires_at > now()`, kecocokan `event_id`, `photo_path`, dan `audio_path`.
       - Memanfaatkan kolom `upload_intent_id uuid NOT NULL UNIQUE` pada `public.memories` untuk idempotensi mutlak (jika retry mengirim `intent_id` yang sudah dipakai atau tab ganda mengirim bersamaan, transaksi kedua terblokir oleh `FOR UPDATE` lalu mengembalikan status idempoten / error `intent_already_consumed` tanpa membuat baris ganda).
       - Melakukan `INSERT INTO public.memories`, `UPDATE private.upload_intents SET consumed_at = now()`, dan `INSERT INTO public.moderation_logs` dalam **1 transaksi atomik**.
    2. **`public.rpc_submit_memory_report(...)`** untuk `report-memory`:
       - Mengunci baris target pada `public.memories` dengan `SELECT ... FOR UPDATE` untuk menserialisasi laporan yang datang bersamaan.
       - Memverifikasi `memories.status IN ('published', 'approved')` dan `events.status = 'active'`.
       - Melakukan `INSERT INTO public.memory_reports ... ON CONFLICT (memory_id, reporter_hash) DO NOTHING` (mendeteksi duplikat secara atomik).
       - Menghitung jumlah laporan unik (`COUNT(*)`) dalam jendela `report_window_minutes` (default `30` menit) serta beban circuit breaker per `event_id` di dalam transaksi yang sudah terkunci.
       - Hanya jika laporan baru masuk, `memories.status = 'published'`, circuit breaker tidak aktif, dan `unique_count >= report_quarantine_threshold` (default `3`): memperbarui `memories.status = 'pending'` (`moderation_reason = 'report_threshold_quarantine'`) dan menulis `report_quarantine`; jika tidak memenuhi ambang, menulis `report_flagged` tanpa mengubah status.
- **Alasan:** `FOR UPDATE` + `UNIQUE` constraints + transaksi tunggal PostgreSQL menghilangkan kondisi balapan (*race condition*) dan data setengah jadi.
- **Cara Pengujian:** Kirim 2 request `submit-memory` bersamaan dengan `upload_intent_id` sama (hanya 1 memory & 1 log terbuat); kirim 2 request `report-memory` bersamaan tepat pada batas laporan ke-2 dan ke-3 (hasil hitungan konsisten, transisi `published -> pending` terjadi tepat sekali); simulasikan kegagalan constraint di langkah akhir (seluruh rollback terjadi bersih).

### D. Signed Upload URL & Orphan Files

- **Masalah:** Di Supabase Storage, `createSignedUploadUrl` menerbitkan token upload yang berlaku **2 jam** dan **tidak dapat dicabut satu per satu** setelah diterbitkan. Perubahan status event menjadi `archived` atau pembatalan `upload_intent` di Postgres tidak menghentikan klien yang masih memegang URL tersebut dari mengunggah file ke Storage selama jendela 2 jam.
- **Keputusan Teknis:**
  - **Masa Berlaku `upload_intent`:** Ditetapkan **15 menit** (`expires_at = now() + interval '15 minutes'`), lebih pendek dari masa berlaku 2 jam signed upload URL Storage.
  - **Masa Berlaku Signed Upload URL:** Mengakui batasan resmi Supabase bahwa `createSignedUploadUrl` berlaku 2 jam, `upsert: false` (mencegah penimpaan objek existing), dan URL tersebut **tidak diklaim bisa dicabut individual**.
  - **Pencegahan Penggunaan Ulang Intent:** `consumed_at` + row lock `FOR UPDATE` + `UNIQUE (upload_intent_id)` pada `memories` memastikan satu `upload_intent` maksimal menghasilkan 1 memory.
  - **Validasi Ulang Penuh saat `submit-memory`:** Walaupun file sudah terlanjur terunggah ke Storage, file **tidak pernah terlihat publik** (bucket `public = false`, 0 policy `anon`, belum ada baris di `memories`). Saat `submit-memory` dipanggil, server memvalidasi ulang: `events.status = 'active'`, `upload_intent` belum kedaluwarsa & belum dipakai, kecocokan prefix path `events/<event_id>/submissions/<submission_uuid>/`, keberadaan & ukuran file, magic bytes, dan durasi audio. Jika gagal validasi -> tolak & langsung hapus objek via Storage API `remove()`.
  - **Penanganan Upload Tidak Selesai & Pembersihan Orphan Files:**
    - Job internal terjadwal (`pg_cron` memicu Edge Function `cleanup-orphan-media` setiap 1 jam, diautentikasi dengan secret key / `auth: 'secret'`) mencari baris `private.upload_intents` di mana `consumed_at IS NULL AND created_at < now() - interval '2 hours 15 minutes'` (melewati jendela 2 jam signed upload URL agar tidak menghapus file milik sesi upload yang baru saja dimulai!).
    - Job memanggil `supabaseAdmin.storage.from('digitalk-media').remove(paths)` (via Storage API agar file fisik di S3 terhapus bersih) lalu menandai/membersihkan intent kedaluwarsa.
- **Alasan:** Memisahkan lapisan upload sementara (15 mnt intent, bucket tertutup, cleanup > 2 jam) dari penerbitan data publik membuat signed upload URL yang tidak bisa dicabut tetap aman karena file yatim tidak pernah dapat diakses siapa pun.
- **Cara Pengujian:** Ubah event menjadi `archived` setelah `create-guest-upload` diterbitkan, coba upload ke Storage lalu panggil `submit-memory` (harus ditolak `403`, file dibersihkan); uji `submit-memory` setelah 15 menit intent kedaluwarsa (`410`/`400`); uji job `cleanup-orphan-media` pada intent > 2 jam 15 menit dan verifikasi objek terhapus dari Storage API.

### E. Pemeriksaan Durasi Audio di Supabase Edge Functions (Deno)

- **Masalah:** Batas browser, ekstensi, `file.size`, atau hasil STT tidak dapat dipercaya sebagai validasi durasi audio (`<= 60` detik). Lebih jauh, rekaman `MediaRecorder` dari browser (khususnya `audio/webm` di Chrome) sering tidak menulis field `Duration` pada header EBML `Info`, sedangkan hosted Supabase Edge Functions berjalan di sandbox **Deno** tanpa binary eksternal (`ffmpeg`/`ffprobe` tidak tersedia) dan dibatasi **2 detik CPU time** serta **256 MB RAM** per request.
- **Keputusan Teknis:**
  - Gunakan validasi multi-strategi murni TypeScript/JavaScript yang berjalan di Deno dalam batas 5 MB audio:
    1. **Magic Bytes Validation:** Verifikasi biner awal buffer (`1A 45 DF A3` WebM, `ftyp` MP4/M4A, `ID3`/`FF FB`/`FF F3`/`FF F2` MP3, `OggS` OGG).
    2. **Container Header Parser (`npm:music-metadata` ter-pin versinya):** Membaca `format.duration` untuk MP4 (`mvhd`/`moov`), MP3 (frame/Xing/bitrate), Ogg (granule position), dan WebM (jika `Info/Duration` ada).
    3. **Fallback Pure-TS Scanner untuk WebM & Ogg:** Karena `MediaRecorder` WebM sering menghilangkan `Info/Duration`, tambahkan scanner ringan WebM EBML murni TypeScript yang membaca `TimecodeScale` (ID `0x2AD7B1`, default 1.000.000 ns) dan nilai `Timecode` pada `Cluster` (`0xE7`) pertama & terakhir (ditambah durasi blok terakhir bila ada) pada buffer <= 5 MB; untuk Ogg, baca `absolute granule position` dari halaman `OggS` terakhir dibagi sample rate header Opus/Vorbis (48.000 Hz untuk Opus).
  - **Aturan Keputusan Ketat:**
    - Jika format/magic bytes tidak valid atau corrupt -> **Tolak HTTP `422`** dan hapus file Storage via API.
    - Jika durasi terverifikasi `> 60.0` detik -> **Tolak HTTP `422`** dan hapus file Storage via API.
    - Jika durasi **tidak dapat diverifikasi** secara pasti oleh parser/scanner (atau `<= 0` / `NaN` / melampaui batas CPU parser) -> **Jangan izinkan auto-publish**; simpan paket sebagai **`pending`** (`moderation_reason = 'audio_duration_unverified'`), atau tolak bila format kontainer rusak berat. *(Dan tetap ingat: selama provider moderasi audio/STT belum aktif, semua kiriman dengan audio tetap masuk `pending`.)*
- **Alasan:** Tidak bergantung pada binary OS (`ffmpeg`) yang tidak ada di Supabase Edge Runtime dan mengatasi bug `MediaRecorder` WebM tanpa mengorbankan *fail-safe*.
- **Cara Pengujian:** Uji upload file audio valid 15 detik (WebM tanpa `Info/Duration`, MP4, OGG, MP3) -> durasi terbaca `<= 60s`; uji audio 65 detik -> ditolak `422` & file dihapus; uji header audio terpotong/tanpa `Cluster` -> tidak pernah `published` (ditolak `422` atau ditahan `pending`); ukur CPU time Deno tetap jauh di bawah 2 detik.

### F. `moderation_logs` Append-Only & Prosedur Retensi

- **Masalah:** Pada Postgres/Supabase, `service_role` memiliki atribut `BYPASSRLS` dan pada V3–V5 masih perlu mekanisme teknis eksplisit agar Edge Functions (yang memakai `service_role`) pun tidak dapat melakukan `UPDATE` atau `DELETE` pada `public.moderation_logs`, sekaligus tetap memungkinkan penghapusan resmi saat masa retensi 24 bulan habis.
- **Keputusan Teknis:**
  - **Tiga Lapis Imutabilitas:**
    1. **Privilege Level:** `REVOKE UPDATE, DELETE, TRUNCATE ON public.moderation_logs FROM PUBLIC, anon, authenticated, service_role;`. (`service_role` hanya mendapat `GRANT SELECT, INSERT`.)
    2. **Trigger Guard (`private.prevent_moderation_log_mutation()`):** Trigger `BEFORE UPDATE OR DELETE ON public.moderation_logs` yang memeriksa:
       - Jika operasi adalah `UPDATE` -> selalu `RAISE EXCEPTION 'moderation_logs is append-only' USING ERRCODE = '42501';`.
       - Jika operasi adalah `DELETE` -> tolak dengan `SQLSTATE 42501` **kecuali** dijalankan oleh `current_user = 'postgres'` (atau role maintenance terotorisasi, bukan `service_role`/`authenticator`/`anon`/`authenticated`) **DAN** variable sesi lokal `current_setting('digitalk.retention_purge', true) = 'on'` aktif!
    3. **Prosedur Retensi Terisolasi:** Fungsi retensi `private.purge_expired_moderation_data()` dimiliki oleh `postgres` (`REVOKE ALL ON FUNCTION ... FROM PUBLIC, anon, authenticated, service_role`), dipanggil **hanya** oleh `pg_cron` (yang berjalan sebagai `postgres` di internal DB) setelah objek media event terkait terlebih dahulu dibersihkan via Storage API oleh job retensi. Di dalam transaksi retensi tersebut, fungsi men-set `SET LOCAL digitalk.retention_purge = 'on'`, menghapus log & event yang `archived_at <= now() - interval '24 months'`, dan mencatat ringkasan di log sistem/maintenance.
- **Alasan:** `service_role` hanya melewati RLS, **bukan** table `GRANT` maupun trigger Postgres. Dengan kombinasi `REVOKE` + trigger cek `current_user` + `SET LOCAL`, Edge Function biasa tidak bisa mengubah atau menghapus jejak audit meskipun terjadi bug kode atau kompromi satu Edge Function.
- **Cara Pengujian:** Jalankan `UPDATE` dan `DELETE` pada `public.moderation_logs` memakai koneksi `service_role` (harus gagal dengan `42501`); coba panggil fungsi `private.purge_expired_moderation_data()` dari `service_role`/`authenticated` (ditolak); verifikasi `pg_cron` / role `postgres` dengan `archived_at > 24 bulan lalu` berhasil membersihkan data kadaluarsa sementara data < 24 bulan tetap terlindungi.

### G. Identitas Pelapor, Trusted IP, dan Anti-Abuse

- **Masalah:** Header `x-forwarded-for` dapat dipalsukan oleh klien dengan menyisipkan IP palsu di awal header. Selain itu, tamu di satu gedung resepsi pernikahan sering berbagi satu alamat IP Wi-Fi publik (NAT), sehingga identitas pelapor berbasis IP saja akan memblokir tamu lain yang sah, sementara identitas berbasis cookie/storage saja mudah direset penyerang.
- **Keputusan Teknis:**
  - **Sumber IP Terpercaya:**
    - Pada production (Supabase Edge Gateway di belakang Cloudflare), baca **`cf-connecting-ip`** terlebih dahulu (ditetapkan & ditimpa oleh edge Cloudflare sehingga tidak dapat dipalsukan oleh browser/`curl`).
    - Gunakan `x-real-ip` (atau hop paling kanan tepercaya dari `x-forwarded-for`) **hanya** sebagai fallback pada lingkungan pengembangan lokal ketika `cf-connecting-ip` tidak tersedia. **Dilarang** mengambil `x-forwarded-for.split(',')[0]`.
  - **Identitas Anonim & Hash HMAC (Tanpa Menyimpan IP Mentah):**
    - Frontend menghasilkan `visitor_id` acak (UUIDv4 di `localStorage`/session storage) yang dikirim bersama laporan.
    - Server menghitung dua hash dengan secret `REPORT_HASH_PEPPER` (tersimpan hanya di Edge Function Secrets):
      1. `reporter_hash = HMAC-SHA256(REPORT_HASH_PEPPER, "${event_id}|${client_ip}|${ua_normalized}|${visitor_id}")`
      2. `ip_prefix_hash = HMAC-SHA256(REPORT_HASH_PEPPER, "${event_id}|${ip_subnet_prefix}")` (IPv4 `/24` atau IPv6 `/48`).
    - Tidak ada alamat IP mentah maupun `User-Agent` mentah yang disimpan di `public.memory_reports` atau `public.moderation_logs`.
  - **Penanganan Tamu di Jaringan Wi-Fi yang Sama vs Penyerang Reset `visitor_id`:**
    - Tamu berbeda di Wi-Fi gedung yang sama memiliki `visitor_id` (dan sering `ua_normalized`) berbeda + melewati tantangan Cloudflare Turnstile -> menghasilkan `reporter_hash` berbeda sehingga tetap bisa melapor secara sah.
    - Penyerang di satu perangkat/IP yang menghapus `localStorage` untuk mengganti `visitor_id` dibatasi oleh **tiga pengaman**:
      1. Wajib token Turnstile baru per laporan;
      2. Rate limit Upstash Redis per `client_ip` (maks 5 laporan/jam) dan per `ip_prefix` (maks 20 laporan/jam per subnet `/24` untuk seluruh event);
      3. **Batas Bobot IP pada Quarantine:** Dalam `rpc_submit_memory_report`, syarat auto-quarantine `>= 3` pelapor unik dapat mensyaratkan **minimal 2 `ip_prefix_hash` atau `ip_exact_hash` berbeda** (`[BELUM FINAL]` untuk tuning saat acara dengan 1 Wi-Fi gedung: bila seluruh tamu di 1 Wi-Fi, boleh 3 `reporter_hash` berbeda asalkan `client_ip` rate limit ketat + Turnstile mencegah satu browser melakukan burst). Keputusan V6: tetap mengizinkan `3` `reporter_hash` berbeda dengan **maksimal 1 suara quarantine per `(memory_id, ip_ua_hash)`** (`HMAC(PEPPER, "${memory_id}|${client_ip}|${ua_normalized}")` — sehingga me-reset `localStorage` di browser & IP yang sama tetap hanya dihitung sebagai **1 suara** quarantine!).
- **Alasan:** Menutup celah spoofing `X-Forwarded-For`, menghapus penyimpanan IP mentah, tetap ramah terhadap tamu satu Wi-Fi resepsi (perangkat berbeda), namun kebal terhadap satu penyerang yang me-reset `localStorage`.
- **Cara Pengujian:** Uji pengiriman `X-Forwarded-For: 9.9.9.9` palsu (diabaikan jika `cf-connecting-ip` ada); uji 1 browser mereset `visitor_id` 3 kali dari IP & UA sama -> tercatat maks 1 suara quarantine atau diblok rate limit; uji 3 perangkat berbeda di IP Wi-Fi yang sama dengan token Turnstile masing-masing -> dapat memicu quarantine pada laporan ke-3; periksa tabel DB tidak mengandung IP mentah.

### H. MFA TOTP Wajib & Pemulihan Akun Admin

- **Masalah:** Dokumen V5 masih mengandung kalimat ambigu ("direkomendasikan dan diwajibkan") dan belum merinci prosedur pemulihan jika satu faktor hilang atau seluruh faktor admin terkunci tanpa menciptakan jalan pintas yang melemahkan keamanan.
- **Keputusan Teknis:**
  - **Kewajiban Mutlak (Tidak Opsional):** **MFA TOTP dan sesi `aal2` WAJIB untuk seluruh akun admin Momentalk** pada semua akses data sensitif (`events`, `memories`, `moderation_logs`, `memory_reports`, `admin-media-url`, `admin-moderate-memory`, `admin-event-cover`).
  - **Onboarding Multi-Admin & Dual-Factor:**
    - Minimal **2 akun admin terdaftar** di `public.admin_profiles` pada lingkungan production.
    - Setiap admin dianjurkan mendaftarkan 2 faktor TOTP terpisah (mis. authenticator ponsel + password manager TOTP tim) agar kehilangan 1 perangkat tidak langsung mengunci akun.
  - **Alur Pemulihan 1 — Kehilangan Satu Faktor (Faktor Cadangan Masih Ada):**
    - Admin login menggunakan email + password (`aal1`), memverifikasi kode dari faktor TOTP cadangan untuk mencapai **`aal2`**, lalu mencabut faktor perangkat yang hilang lewat `supabase.auth.mfa.unenroll()` (sesuai docs Supabase, `unenroll` wajib `aal2`) dan mendaftarkan perangkat baru.
  - **Alur Pemulihan 2 — Kehilangan Seluruh Faktor pada Satu Akun Admin (Atau Semua Admin Terkunci):**
    - **Dilarang** menyediakan bypass `aal2` via email/magic link atau Edge Function publik.
    - Pemulihan dilakukan secara *out-of-band* oleh **Organization Owner Momentalk** yang memiliki akses ke Supabase Dashboard / Auth Admin API (`service_role`):
      1. Verifikasi identitas admin secara langsung di luar sistem.
      2. Operator pemilik proyek membuka **Supabase Dashboard > Authentication > Users** (atau menjalankan prosedur operator terotorisasi memakai `supabase.auth.admin.mfa.listFactors` + `supabase.auth.admin.mfa.deleteFactor`) untuk menghapus faktor TOTP yang hilang.
      3. Sesuai docs Supabase Auth Admin API, menghapus faktor yang terverifikasi menurunkan/mencabut sesi `aal2` yang bergantung padanya; admin wajib login ulang, otomatis tertahan di `aal1`, dipaksa **enroll TOTP baru** sebelum mendapatkan `aal2`, dan kejadian dicatat pada log insiden operasional.
- **Alasan:** Menjamin tidak ada *backdoor* MFA di lapisan aplikasi sekaligus memberikan jalur pemulihan yang teraudit dan terkendali.
- **Cara Pengujian:** Uji login admin tanpa TOTP terpasang (hanya bisa baca `admin_profiles` sendiri, seluruh query tabel & Edge Function admin ditolak `403 mfa_required`/RLS); uji sesi `aal1` sebelum challenge (`403`/0 baris); uji setelah TOTP verify (`aal2` berhasil); uji simulasi `admin.mfa.deleteFactor` memaksa re-enrollment TOTP saat login berikutnya.

---

## 5. Struktur Database yang Dituju

### 5.1 Audit Kondisi Eksisting vs Target
Berdasarkan [backup_schema_before_hardening.sql](supabase/backups/backup_schema_before_hardening.sql), [20261210000100_baseline_schema.sql](supabase/migrations/20261210000100_baseline_schema.sql), dan [01_PRE_CHANGE_DATABASE_BACKUP_STATE.md](supabase/docs/01_PRE_CHANGE_DATABASE_BACKUP_STATE.md):
- **Tabel existing:** `public.admin_profiles`, `public.events`, `public.memories` (tetap dipertahankan; `baseline_schema.sql` tidak diubah).
- **Index existing di production (wajib diverifikasi definisinya sebelum Migration A):**
  1. `events_status_idx` ON `public.events` USING `btree` (`status`)
  2. `memories_event_status_idx` ON `public.memories` USING `btree` (`event_id`, `status`)
  3. `memories_event_submitted_idx` ON `public.memories` USING `btree` (`event_id`, `submitted_at` DESC)

### 5.2 Skema Target Lengkap

| Tabel / Schema | Kolom & Constraint Baru / Perubahan | Tujuan Teknis |
|---|---|---|
| **`public.memory_status`** *(Enum)* | Tambah `'published'` (nilai lengkap: `'pending'`, `'published'`, `'approved'`, `'rejected'`) | Membedakan terbit otomatis vs disetujui manual admin. |
| **`public.events`** | Tambah `archived_at timestamptz NULL` + `CHECK` konsistensi dengan `status = 'archived'` + trigger `sync_event_archived_at` + trigger proteksi `BEFORE DELETE` retensi 24 bulan | Jangkar akurat retensi 24 bulan dan pencegahan penghapusan event yang masih berlog aktif. |
| **`public.memories`** | Tambah `upload_intent_id uuid NOT NULL UNIQUE`, `moderation_reason text NULL CHECK (char_length(moderation_reason) <= 500)`, `moderation_details jsonb NULL`, `moderated_at timestamptz NULL`, `moderated_by uuid NULL REFERENCES public.admin_profiles(user_id) ON DELETE SET NULL` | Idempotensi submit (`upload_intent_id UNIQUE`), jejak alasan & metadata moderasi internal. |
| **`public.memory_reports`** | `id`, `memory_id` (`ON DELETE CASCADE`), `category`, `severity`, `reason`, `reporter_hash`, `ip_ua_hash`, `ip_prefix_hash`, `created_at`; `UNIQUE (memory_id, reporter_hash)` | Anti-abuse pelaporan tanpa menyimpan IP mentah. |
| **`public.moderation_logs`** | `id`, `memory_id uuid NOT NULL` (tanpa FK cascade), `event_id uuid NOT NULL` (tanpa FK cascade), `actor_type`, `actor_id`, `action`, `previous_status`, `new_status`, `reason`, `metadata jsonb`, `created_at` + trigger *append-only* | Audit trail persisten yang tidak ikut terhapus oleh delete memory/event maupun diubah oleh `service_role`. |
| **`private.upload_intents`** | `id uuid PRIMARY KEY`, `event_id uuid NOT NULL`, `photo_path text NOT NULL`, `audio_path text NULL`, `expires_at timestamptz NOT NULL`, `consumed_at timestamptz NULL`, `created_at timestamptz NOT NULL DEFAULT now()` | Validasi kepemilikan path upload dan pembersihan orphan files. |
| **`private.moderation_config`** | `key text PRIMARY KEY`, `value jsonb NOT NULL`, `updated_at timestamptz NOT NULL DEFAULT now()` | Konfigurasi ambang laporan (`3` unik / `30` mnt), circuit breaker, dan feature flags tanpa mengubah alur kode. |

**Index Tambahan Target:**
- `memories_public_gallery_idx` ON `public.memories` (`event_id`, `submitted_at` DESC) `WHERE status IN ('published', 'approved')`
- `memories_pending_queue_idx` ON `public.memories` (`event_id`, `submitted_at` ASC) `WHERE status = 'pending'`
- `moderation_logs_memory_created_idx` ON `public.moderation_logs` (`memory_id`, `created_at` DESC)
- `moderation_logs_event_created_idx` ON `public.moderation_logs` (`event_id`, `created_at` DESC)
- `memory_reports_memory_created_idx` ON `public.memory_reports` (`memory_id`, `created_at` DESC)
- `memory_reports_ip_ua_idx` ON `public.memory_reports` (`memory_id`, `ip_ua_hash`, `created_at` DESC)
- `upload_intents_orphan_idx` ON `private.upload_intents` (`created_at`) `WHERE consumed_at IS NULL`

---

## 6. Status dan Lifecycle Memory

| Status | Sumber | Tampil Publik? | Transisi Sah Berikutnya |
|---|---|---|---|
| **`pending`** | Default DB; `submit-memory` (provider belum aktif / foto, teks, atau audio flagged/error/durasi tak terverifikasi); `report-memory` (threshold quarantine tercapai) | **Tidak** | `-> approved` (admin Terbitkan) \| `-> rejected` (admin Tolak) \| `delete` (admin Hapus) |
| **`published`** | `submit-memory` (hanya jika provider aktif & semua komponen dikirim lolos bersih) | **Ya** (event `active`) | `-> pending` (threshold laporan / admin tahan) \| `-> rejected` (admin Sembunyikan) \| `delete` |
| **`approved`** | `admin-moderate-memory` (setujui `pending` atau terbitkan kembali `rejected`) | **Ya** (event `active`) | `-> rejected` (admin Sembunyikan) \| `-> pending` (admin tahan) \| `delete` |
| **`rejected`** | `admin-moderate-memory` (tolak `pending` atau sembunyikan `published`/`approved`) | **Tidak** | `-> approved` (admin Terbitkan Kembali) \| `delete` |

- **Kontrol Backend:** Frontend tidak boleh mengirim `status`; `rpc_commit_memory_submission` dan `admin-moderate-memory` memvalidasi setiap transisi.
- **Perlindungan `approved`:** Laporan pengunjung pada item `approved` tidak menurunkan status otomatis secara sepihak; tetap dicatat sebagai `report_flagged` berprioritas tinggi untuk ditinjau admin.

---

## 7. Alur Upload dan Moderasi

1. **Pre-Upload (`create-guest-upload`):** Turnstile #1 valid -> Upstash rate limit lulus -> `events.status = 'active'` -> metadata foto (`<= 10 MB`, `image/jpeg|png|webp`) & audio opsional (`<= 5 MB`, `audio/webm|mp4|mpeg|ogg`) valid -> catat `private.upload_intents` (TTL 15 mnt) -> buat path terisolasi `events/<event_id>/submissions/<submission_uuid>/...` -> terbitkan `createSignedUploadUrl(..., { upsert: false })`.
2. **Direct Storage Upload:** Browser mengunggah ke `digitalk-media` dengan `cacheControl: '60'`.
3. **Finalisasi & Moderasi (`submit-memory`):**
   - Verifikasi Turnstile #2 baru + rate limit Upstash.
   - Verifikasi event `active`, `upload_intent` valid, belum expired, belum dikonsumsi, dan path cocok.
   - Unduh/inspeksi file aktual di Storage: ukuran biner (`<= 10 MB` foto, `<= 5 MB` audio), **magic bytes**, dan jika ada audio verifikasi durasi `<= 60 detik` (pure-TS `music-metadata` + WebM EBML/Ogg scanner). File invalid ditolak (`422`) & langsung dihapus via Storage API `remove()`.
   - Jalankan moderasi (anti-spam/duplikasi + teks + foto + audio STT bila ada):
     - Jika salah satu provider untuk komponen yang dikirim belum aktif/gagal/flagged/durasi audio tak terverifikasi -> `status = 'pending'`.
     - Jika tidak ada audio dan provider foto+teks aktif & lolos semua -> `status = 'published'`.
     - Jika ada audio dan provider foto+teks+audio aktif & lolos semua -> `status = 'published'`.
   - Eksekusi `public.rpc_commit_memory_submission(...)` secara atomik (insert `memories` + consume `upload_intent` + insert `moderation_logs`).
4. **Galeri & Pelaporan (`get-public-gallery`, `report-memory`):**
   - `get-public-gallery` menyajikan metadata event aktif + item `published`/`approved` (hanya kolom publik) + batch signed URL **180 detik**. Frontend menyegarkan URL secara proaktif sebelum kedaluwarsa (`T - 30s` saat tab aktif), saat kembali dari background, dan maks 1x retry saat `onerror`.
   - `report-memory` memverifikasi Turnstile baru + rate limit + `rpc_submit_memory_report` (`3` pelapor unik berbeda dalam `30` menit + maks 1 suara quarantine per `ip_ua_hash` + circuit breaker event).

---

## 8. Spesifikasi Keamanan

- **API Keys & Secrets:** Frontend hanya memakai `sb_publishable_...` (atau legacy `anon` selama masa transisi) pada header `apikey`, serta Turnstile Sitekey publik. `SUPABASE_SECRET_KEYS`, `UPSTASH_REDIS_REST_TOKEN`, `CLOUDFLARE_TURNSTILE_SECRET_KEY`, `REPORT_HASH_PEPPER`, dan API key provider moderasi **hanya** berada di Edge Function Secrets.
- **CORS vs Auth/Anti-Bot:** CORS dibatasi ke domain Digitalk untuk proteksi browser, namun ditegaskan **bukan** autentikasi dan **bukan** anti-bot.
- **Signed URL Revocation:** Signed URL publik (180s) & admin (120s) tidak dapat dicabut per URL setelah diterbitkan dan cache CDN/browser mengikuti `cacheControl` (60s). Untuk pemutusan akses darurat sebelum kedaluwarsa, admin menjalankan **Hapus Permanen** (Storage API `remove()` + `purgeCache()` pada Pro Plan ke atas, propagasi <= 60 detik).
- **Hardening Functions Existing:**
  - `public.set_updated_at()`: perbaiki menjadi `SET search_path = ''`, cabut `EXECUTE` dari `PUBLIC`, `anon`, `authenticated` (menutup advisor `0011_function_search_path_mutable`).
  - `public.is_digitalk_admin()`: cabut `EXECUTE` dari `PUBLIC`, `anon`, `authenticated` (atau hapus/pindahkan ke `private` setelah RLS langsung mengecek `admin_profiles`), menutup advisor `0028` & `0029`.
  - RPC baru (`rpc_commit_memory_submission`, `rpc_submit_memory_report`): `SECURITY INVOKER`, `SET search_path = ''`, `REVOKE EXECUTE FROM PUBLIC, anon, authenticated; GRANT EXECUTE TO service_role;`.
- **Auth Hardening Dashboard:** Aktifkan *Leaked Password Protection* di Auth Settings (menutup advisor `auth_leaked_password_protection`), nonaktifkan anonymous sign-in jika tidak dibutuhkan, dan wajibkan MFA TOTP `aal2` untuk seluruh admin.

---

## 9. RLS dan GRANT Matrix

### 9.1 GRANT Matrix (Tanpa `GRANT ALL`, Tanpa `TRUNCATE`/`REFERENCES`/`TRIGGER`/`MAINTAIN`)

| Objek | `PUBLIC` | `anon` | `authenticated` | `service_role` |
|---|---|---|---|---|
| `SCHEMA public` | `REVOKE ALL` | **NONE** | `USAGE` | `USAGE` |
| `SCHEMA private` | `REVOKE ALL` | **NONE** | **NONE** | `USAGE` |
| `public.events` | `REVOKE ALL` | **NONE** | `SELECT, INSERT, UPDATE, DELETE` *(via RLS `aal2`)* | `SELECT, INSERT, UPDATE, DELETE` |
| `public.memories` | `REVOKE ALL` | **NONE** | `SELECT` *(via RLS `aal2`; mutasi lewat Edge Functions)* | `SELECT, INSERT, UPDATE, DELETE` |
| `public.admin_profiles` | `REVOKE ALL` | **NONE** | `SELECT` *(baris sendiri; `aal1`/`aal2`)* | `SELECT` |
| `public.moderation_logs` | `REVOKE ALL` | **NONE** | `SELECT` *(via RLS `aal2`)* | `SELECT, INSERT` *(ditambah trigger blok `UPDATE`/`DELETE`)* |
| `public.memory_reports` | `REVOKE ALL` | **NONE** | `SELECT` *(via RLS `aal2`)* | `SELECT, INSERT` |
| `private.upload_intents` | `REVOKE ALL` | **NONE** | **NONE** | `SELECT, INSERT, UPDATE, DELETE` |
| `private.moderation_config` | `REVOKE ALL` | **NONE** | **NONE** | `SELECT` *(diubah via migration / `postgres`)* |
| `public.rpc_commit_memory_submission` & `public.rpc_submit_memory_report` | `REVOKE EXECUTE` | **NONE** | **NONE** | `EXECUTE` |
| `public.set_updated_at()` & `public.is_digitalk_admin()` | `REVOKE EXECUTE` | **NONE** | **NONE** | **NONE** |

*(Ditambah `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES/FUNCTIONS/SEQUENCES FROM PUBLIC, anon, authenticated, service_role;`.)*

### 9.2 RLS Policy Matrix (`public`, `private`, dan `storage`)

| Tabel | Policy | Tipe & Operasi | Role (`TO`) | Ekspresi Utama |
|---|---|---|---|---|
| `public.admin_profiles` | `"admin reads own profile"` | `PERMISSIVE` `SELECT` | `authenticated` | `user_id = (select auth.uid()) AND coalesce(((select auth.jwt())->>'is_anonymous')::boolean, false) = false` |
| `public.events` | `"require aal2 for events"` | `RESTRICTIVE` `ALL` | `authenticated` | `USING ((select auth.jwt()->>'aal') = 'aal2') WITH CHECK ((select auth.jwt()->>'aal') = 'aal2')` |
| `public.events` | `"admins select/insert/update/delete events"` *(4 policy terpisah per aksi)* | `PERMISSIVE` | `authenticated` | `coalesce(((select auth.jwt())->>'is_anonymous')::boolean, false) = false AND EXISTS (SELECT 1 FROM public.admin_profiles ap WHERE ap.user_id = (select auth.uid()))` |
| `public.memories` | `"require aal2 for memories"` | `RESTRICTIVE` `SELECT` | `authenticated` | `(select auth.jwt()->>'aal') = 'aal2'` |
| `public.memories` | `"admins select memories"` | `PERMISSIVE` `SELECT` | `authenticated` | `coalesce(((select auth.jwt())->>'is_anonymous')::boolean, false) = false AND EXISTS (SELECT 1 FROM public.admin_profiles ap WHERE ap.user_id = (select auth.uid()))` |
| `public.moderation_logs` | `"require aal2 for logs"` + `"admins select moderation logs"` | `RESTRICTIVE` + `PERMISSIVE` `SELECT` | `authenticated` | `aal = 'aal2'` + non-anonymous + `EXISTS` di `admin_profiles` |
| `public.memory_reports` | `"require aal2 for reports"` + `"admins select memory reports"` | `RESTRICTIVE` + `PERMISSIVE` `SELECT` | `authenticated` | `aal = 'aal2'` + non-anonymous + `EXISTS` di `admin_profiles` |
| `public.*` (untuk `anon`) | *0 policy `anon`* | `ALL` | `anon` | Ditolak mutlak (cabut `GRANT` + 0 policy, termasuk menghapus `"public reads active events"` dan `"public reads approved memories for active events"`). |
| `private.*` | *0 policy klien* | `ALL` | `anon, authenticated` | Ditolak mutlak + schema tidak diekspos di Data API. |
| `storage.objects` & `storage.buckets` | *0 policy klien* | `ALL` | `anon, authenticated` | Bucket `digitalk-media` private; akses upload/download hanya lewat Edge Functions berotorisasi. |

---

## 10. Spesifikasi Edge Functions

> **Prinsip Penting Endpoint Publik:** Edge Function publik dengan `verify_jwt = false` **tidak otomatis aman hanya karena memakai Publishable Key (`sb_publishable_...`)**, karena Publishable Key bersifat publik di kode browser siapa pun. Keamanan endpoint publik dibangun dari kombinasi: verifikasi **Cloudflare Turnstile** per request mutasi, **Upstash Redis rate limiting** berbasis trusted IP (`cf-connecting-ip`), validasi **status `active` event**, validasi **struktur & biner payload**, serta **pembatasan kolom output**.

| Fungsi | Auth & `verify_jwt` | Input Utama | Validasi & Keamanan | Akses DB & Storage | Output & Error Handling |
|---|---|---|---|---|---|---|
| **1. `create-guest-upload`** | Publik (`verify_jwt=false`); cek header `apikey` publishable | `event_slug`/`event_id`, `photo_mime`, `photo_size`, `has_audio`, `audio_mime`, `audio_size`, `turnstile_token` | Verifikasi Turnstile #1 (`action: guest_upload`); Upstash rate limit per IP & event; `events.status = 'active'`; photo `<=10MB` & MIME whitelist; audio `<=5MB` & MIME whitelist | `SELECT events`; `INSERT private.upload_intents` (15 mnt); `createSignedUploadUrl` (`upsert: false`) | `200 { upload_intent_id, photo_path, photo_upload_token, photo_signed_url, audio_... }`; `400/403/422/429/503` |
| **2. `submit-memory`** | Publik (`verify_jwt=false`) | `upload_intent_id`, `event_id`, `guest_name`, `wish`, `photo_path`, `audio_path?`, `turnstile_token` | Verifikasi Turnstile #2 (`action: guest_submit`); Upstash rate limit; tolak field `status` jika dikirim klien; cek file di Storage (actual size, magic bytes, audio duration `<=60s`); jalankan moderasi + rule audio opsional | Storage download header/buffer & `remove()` jika invalid; `CALL public.rpc_commit_memory_submission` (`memories` + `upload_intents` + `moderation_logs`) | `201 { memory_id, status: 'published' \| 'pending', message }`; `400/403/409/410/422/429/503` |
| **3. `get-public-gallery`** | Publik (`verify_jwt=false`) | `slug`, `cursor?`, `limit` (`<=50`), `q?` | Upstash rate limit baca per IP; hanya `events.status = 'active'` & `memories.status IN ('published','approved')`; allowlist kolom publik | `SELECT events`, `SELECT memories`; batch `createSignedUrls(..., 180)` | `200 { event, items, next_cursor, urls_expire_at }`; `404/429` |
| **4. `report-memory`** | Publik (`verify_jwt=false`) | `memory_id`, `category`, `reason`, `visitor_id`, `turnstile_token` | Verifikasi Turnstile (`action: guest_report`); Upstash rate limit IP & subnet; HMAC `reporter_hash`, `ip_ua_hash`, `ip_prefix_hash` dari `cf-connecting-ip` | `CALL public.rpc_submit_memory_report` (`memory_reports` + lock `memories` + `moderation_logs` + `private.moderation_config`) | `200 { accepted: true, quarantined: boolean }`; `400/403/404/409/429/503` |
| **5. `admin-media-url`** | Admin (`verify_jwt=true` / `withSupabase({auth:'user'})`) | `memory_ids[]` (`<=50`) atau `event_id` | Verifikasi JWT (`getClaims()`/`getUser()`), `aal === 'aal2'`, `is_anonymous === false`, `EXISTS` di `admin_profiles`; rate limit admin | `SELECT admin_profiles, memories, events`; batch `createSignedUrls(..., 120)` | `200 { urls, urls_expire_at }`; `401` (no/bad JWT), `403` (`mfa_required` / bukan admin) |
| **6. `admin-moderate-memory`** | Admin (`verify_jwt=true` / `withSupabase({auth:'user'})`) | `memory_id`, `action` (`approve\|reject\|hide\|republish\|delete`), `reason?` | Verifikasi JWT + `aal === 'aal2'` + `is_anonymous === false` + `admin_profiles`; validasi state transition; `reason` wajib saat `reject`/`hide` | `SELECT, UPDATE, DELETE memories`; `INSERT moderation_logs`; saat `delete`: Storage `remove()` (+ `purgeCache()` Pro) | `200 { memory_id, new_status }`; `401/403/404/409` |
| **7. `admin-event-cover`** | Admin (`verify_jwt=true` / `withSupabase({auth:'user'})`) | `event_id`, `action` (`create_upload_url\|confirm\|remove`), `mime?`, `size?`, `cover_path?` | Verifikasi JWT + `aal === 'aal2'` + `is_anonymous === false` + `admin_profiles`; validasi gambar `<=10MB` & magic bytes saat `confirm` | `SELECT, UPDATE events`; `createSignedUploadUrl` / `remove()` cover di `digitalk-media` | `200 { ... }`; `401/403/422` |
| *(Internal Cron)* **`cleanup-orphan-media`** | `verify_jwt=false` + `auth: 'secret'` (`sb_secret_...`) | `{}` (dari `pg_cron` / internal scheduler) | Hanya menerima secret key yang valid pada header `apikey` | `SELECT/DELETE private.upload_intents` (`consumed_at IS NULL AND created_at < now() - 2h15m`); Storage `remove()` | `200 { cleaned_count }` |

---

## 11. Rencana Migration A–D (Belum Dibuat / Belum Dijalankan)

1. **Prinsip Utama:** Jangan ubah [20261210000100_baseline_schema.sql](supabase/migrations/20261210000100_baseline_schema.sql) dan jangan ubah riwayat migration. Ambil fresh dump production (`schema` + `data`) sebelum eksekusi staging/production.
2. **Migration A — Verifikasi & Sinkronisasi Index Production:**
   - **Pre-check Wajib (sebelum eksekusi):** Inspeksi `pg_indexes` / `pg_index` untuk memastikan definisi aktual `events_status_idx` (`btree (status)`), `memories_event_status_idx` (`btree (event_id, status)`), `memories_event_submitted_idx` (`btree (event_id, submitted_at DESC)`), `indisunique = false`, `indpred IS NULL`, dan `indisvalid = true`. Jangan pernah men-drop index existing yang valid.
   - Terapkan `CREATE INDEX IF NOT EXISTS` hanya jika definisi identik dan belum tercatat pada environment baru/staging.
3. **Migration B — Extend Enum `memory_status` (Transaksi Terpisah):**
   - Hanya berisi `ALTER TYPE public.memory_status ADD VALUE IF NOT EXISTS 'published';`. Wajib dipisah dari Migration C/D agar ter-commit sebelum `'published'` direferensikan (menghindari `SQLSTATE 55P04`).
4. **Migration C — Skema Moderasi, `archived_at`, Audit Log Persisten, Laporan, & RPC:**
   - Tambah `archived_at` + `CHECK` + trigger `sync_event_archived_at` + trigger proteksi `BEFORE DELETE` retensi 24 bulan pada `public.events`.
   - Tambah kolom moderasi + `upload_intent_id UNIQUE` pada `public.memories`.
   - Buat `public.memory_reports`, `public.moderation_logs` (tanpa `ON DELETE CASCADE` + trigger *append-only* blok `UPDATE`/`DELETE` bagi semua role aplikasi termasuk `service_role`), schema `private` (`upload_intents`, `moderation_config`, fungsi retensi `postgres`), partial/audit indexes, dan RPC atomik `rpc_commit_memory_submission` & `rpc_submit_memory_report`.
5. **Migration D — Privileges Minimum, Function Hardening, RLS `aal2`, & Storage Lockdown:**
   - Cabut `ALL`, `TRUNCATE`, `REFERENCES`, `TRIGGER`, `MAINTAIN` pada tabel/sequence/fungsi `public` & `private` untuk `PUBLIC`, `anon`, `authenticated`, `service_role`, serta ubah `ALTER DEFAULT PRIVILEGES`.
   - Terapkan `GRANT` eksplisit sesuai Tabel 9.1.
   - Harden `set_updated_at()`, tutup `is_digitalk_admin()`, hapus policy `anon` lama (`"public reads active events"`, `"public reads approved memories for active events"`), terapkan seluruh policy `PERMISSIVE` + `RESTRICTIVE` (`aal = 'aal2'`, `(select auth.uid())`, `is_anonymous = false`), serta pastikan `0` policy terbuka pada `storage.objects`/`storage.buckets`.

---

## 12. Integrasi Provider Eksternal (Pemisahan Status Terkunci vs Evaluasi)

### 12.1 Keputusan Arsitektur yang Sudah Final
- Pilihan arsitektur rate limiting: **Upstash Redis**.
- Pilihan arsitektur anti-bot: **Cloudflare Turnstile**.
- Aturan moderasi AI: *fail-safe* ke `pending` per komponen yang belum tersedia/gagal; dilarang mengklaim AI aktif sebelum integrasi nyata lulus uji; kiriman tanpa audio diizinkan auto-publish jika foto+teks aktif & lolos, sedangkan kiriman dengan audio ditahan `pending` sampai STT/moderasi audio aktif.

### 12.2 Pilihan Vendor yang Masih Perlu Diverifikasi (Belum Diintegrasikan)
1. **Provider Moderasi Foto:** Evaluasi biaya per 1.000 gambar, akurasi NSFW/kekerasan/kebencian, latensi, dan kebijakan *zero data retention*.
2. **Provider Moderasi Teks Bahasa Indonesia:** Evaluasi akurasi bahasa Indonesia formal, slang/singkatan, SARA, skor ambang abu-abu, dan privasi.
3. **Provider STT & Moderasi Audio:** Evaluasi akurasi suara bahasa Indonesia di suasana resepsi bising (`webm`, `mp4`, `mpeg`, `ogg`), biaya per menit, dan waktu respon di dalam batas timeout Edge Function.
4. **Tier & Konfigurasi Upstash Redis:** Penentuan paket (Free vs Pay-as-you-go), region cluster Singapore/Asia Tenggara, dan tuning batas rate per endpoint.
5. **Mode Widget Cloudflare Turnstile:** Penentuan mode (*Managed* vs *Invisible*) pada UI tamu dan daftar domain allowlist.

### 12.3 Persyaratan Wajib Sebelum Production & Risiko Jika Belum Tersedia
- **Wajib sebelum `AUTO_PUBLISH` diaktifkan:** Minimal 100+ sampel uji lokal Indonesia (bersih, ambigu, spam, NSFW, audio bising) diuji di staging dengan tingkat *false-positive* & *false-negative* terukur, serta uji simulasi timeout/500 provider.
- **Risiko jika provider belum tersedia:** Selama fase pra-integrasi, **seluruh kiriman tamu akan masuk ke antrean `pending`** sehingga admin perlu melakukan moderasi manual sementara waktu; hal ini adalah perilaku aman yang disengaja dan jauh lebih aman dibanding *auto-publish* tanpa pemeriksaan konten.

---

## 13. Test Plan (18 Skenario Wajib)

| No | Skenario | Pengujian / Simulasi | Hasil yang Diharapkan |
|---|---|---|---|
| **1** | **Guest flow normal (tanpa audio)** | Turnstile valid, foto JPEG <= 10MB, teks bersih, tanpa audio; (a) mode transisi `AUTO_PUBLISH=false`, (b) provider foto+teks aktif `AUTO_PUBLISH=true`. | (a) `pending`; (b) `published`, intent terpakai, log `auto_publish` tercatat, tampil di `get-public-gallery`. |
| **2** | **Guest flow dengan audio (provider audio belum aktif / gagal)** | Foto + teks lolos, namun menyertakan audio valid 15 dtk saat modul audio belum aktif/timeout. | **Seluruh paket** masuk `pending` (`audio_moderation_unavailable`), foto tidak tampil di galeri publik. |
| **3** | **File palsu / format tidak sesuai** | Upload file teks/HTML di-rename `.jpg` atau `image/svg+xml` lalu panggil `submit-memory`. | Ditolak `422` oleh validasi *magic bytes*, file Storage langsung dihapus via API, tidak ada row `memories`. |
| **4** | **Upload melebihi batas ukuran** | Foto > 10 MB atau audio > 5 MB di `create-guest-upload` dan bypass langsung ke Storage / `submit-memory`. | Ditolak `413`/`422`, objek invalid dibersihkan dari Storage. |
| **5** | **Audio melebihi durasi (> 60 detik)** | Upload audio 65 detik (ukuran < 5 MB) lalu panggil `submit-memory`; uji juga WebM tanpa `Info/Duration`. | Audio > 60 dtk ditolak `422` & file dihapus; WebM tanpa durasi terbaca oleh EBML scanner atau (jika gagal dibaca) ditahan ke `pending`. |
| **6** | **Turnstile gagal atau token dipakai ulang** | Pakai token `create-guest-upload` lagi di `submit-memory`, atau kirim token kadaluarsa/invalid. | Ditolak `403`, tidak ada mutasi DB. |
| **7** | **Upload intent kedaluwarsa** | Terbitkan intent, tunggu > 15 menit (atau ubah `expires_at`), lalu panggil `submit-memory`. | Ditolak `410`/`400`, orphan cleanup membersihkan file setelah > 2 jam 15 mnt. |
| **8** | **Request duplikat (`submit-memory`)** | Kirim 2 request `submit-memory` bersamaan dengan `upload_intent_id` yang sama. | Hanya 1 row `memories` dan 1 log terbuat; request kedua ditolak/idempoten tanpa duplikasi. |
| **9** | **Dua report bersamaan** | Kirim 2 request `report-memory` serentak dari 2 pelapor unik pada laporan ke-2 dan ke-3. | Row lock `FOR UPDATE` menserialisasi hitungan; transisi `published -> pending` terjadi tepat sekali saat ke-3. |
| **10** | **Report abuse (1 laporan & mass-report)** | (a) 1 laporan biasa pada `published`; (b) 1 browser reset `visitor_id` 3x dari IP+UA sama; (c) flood banyak item sekaligus; (d) laporan pada item `approved`. | (a) tetap `published` (`report_flagged`); (b) maks 1 suara `ip_ua_hash` / diblok rate limit; (c) circuit breaker aktif; (d) `approved` tidak otomatis turun. |
| **11** | **Auto-publish saat provider tidak tersedia** | Simulasikan API moderasi foto/teks HTTP 500 atau timeout saat `AUTO_PUBLISH=true`. | *Fail-safe* ke `pending`, tidak pernah `published`. |
| **12** | **Konten `pending` & `rejected` tidak muncul di galeri** | Panggil `get-public-gallery` saat event memiliki item `published`, `approved`, `pending`, dan `rejected`. | Hanya `published` & `approved` yang dikembalikan dengan signed URL; `moderation_reason` tidak bocor. |
| **13** | **Admin tanpa MFA atau baru `aal1`** | Login admin baru (`aal1` belum enroll) dan admin (`aal1` belum challenge) memanggil RLS `memories`/`events` & fungsi admin. | Ditolak `403 mfa_required` / RLS 0 baris; hanya `admin_profiles` own-row terbaca untuk mengarahkan ke MFA. |
| **14** | **Signed URL kedaluwarsa & pasca-hide/delete** | Tunggu > 180s (publik) / > 120s (admin); uji akses URL lama setelah `hide` (`rejected`) vs `delete` permanen. | URL expired ditolak Storage; setelah `hide`, `get-public-gallery` berhenti menerbitkan URL (URL lama mati setelah TTL); setelah `delete`, objek langsung hilang dari Storage. |
| **15** | **Penyalahgunaan `service_role` & `TRUNCATE`** | Uji `TRUNCATE`/`UPDATE`/`DELETE` pada `moderation_logs` dengan `service_role`; uji `anon`/`authenticated` memanggil `rpc_commit_memory_submission`. | `moderation_logs` menolak `UPDATE`/`DELETE` (`42501`); RPC menolak `anon`/`authenticated`. |
| **16** | **Retensi & `archived_at`** | Uji 4 transisi `archived_at`; coba `DELETE events` yang masih memiliki log < 24 bulan; uji purge `postgres` > 24 bulan. | `archived_at` konsisten & tidak ikut berubah saat edit kolom lain; `DELETE` awal ditolak; purge resmi berhasil setelah 24 bulan. |
| **17** | **Isolasi data antar-event** | Kirim `upload_intent` Event A dengan `event_id` Event B di `submit-memory`; cari `memories` Event A lewat slug Event B. | Ditolak `403`/`422`; galeri hanya mengembalikan item milik event aktif yang diminta. |
| **18** | **Akses tanpa izin melalui Data API & Storage** | `anon` mengakses `/rest/v1/events`, `/rest/v1/memories`, `/rest/v1/moderation_logs`, serta `/storage/v1/object/...`. | Seluruh request ditolak (`401`/`403`/`42501` permission denied). |

---

## 14. Risiko dan Hal yang Masih Harus Diverifikasi

1. **Verifikasi Teknis Parser WebM di Deno:** Perlu prototipe uji kecil di fase implementasi untuk memastikan `music-metadata` + scanner EBML `Cluster.Timecode` bekerja akurat pada rekaman `MediaRecorder` dari Chrome Android, Chrome Desktop, Safari iOS (`audio/mp4`), dan Firefox (`audio/ogg`).
2. **Verifikasi Definisi Index Production:** Sebelum menulis Migration A, definisi aktual `events_status_idx` dan `memories_event_status_idx` di `digitalk-production` harus dicek ulang via `pg_indexes` (read-only) untuk menjamin kesesuaian persisnya.
3. **Verifikasi Pengaturan `supabase/config.jsonc`:** Pada [config.jsonc](supabase/config.jsonc), `[auth.mfa.totp]` saat ini `enroll_enabled = false`, `verify_enabled = false` untuk lokal; wajib diaktifkan pada fase implementasi lokal dan dipastikan aktif di Supabase Dashboard production.
4. **Dampak Latency Moderator Pipeline:** Jika gabungan pemeriksaan foto + teks + audio STT mendekati 3–5 detik, UX halaman submit tamu perlu indikator progres yang jelas dan timeout ketat di Edge Function agar tidak menyentuh idle timeout atau membuat tamu menekan submit berkali-kali.
5. **Risiko Ketersediaan Vendor:** Evaluasi SLA dan *fallback* bila salah satu vendor (Upstash, Turnstile, AI Moderation) mengalami gangguan sementara.

---

## 15. Implementation Readiness Checklist

- [ ] Keputusan vendor moderasi foto, teks bahasa Indonesia, dan STT audio telah dievaluasi dan disetujui.
- [ ] Akun Upstash Redis (region Asia Tenggara) dan Cloudflare Turnstile (Sitekey + Secret) telah disiapkan.
- [ ] Fresh backup schema & data dari `digitalk-production` telah diambil dan diverifikasi (mengatasi temuan dump `events` kosong di [BACKUP_VERIFICATION.txt](supabase/backups/BACKUP_VERIFICATION.txt)).
- [ ] Definisi index production (`events_status_idx`, `memories_event_status_idx`, `memories_event_submitted_idx`) terverifikasi identik di `pg_indexes`.
- [ ] Minimal 2 akun admin terdaftar di `public.admin_profiles`, *Leaked Password Protection* aktif, dan alur TOTP `aal2` teruji di staging.
- [ ] Migration A–D lulus `supabase db reset` di local dan staging dengan `0` security advisor warning kritikal.
- [ ] Seluruh 18 skenario Test Plan lulus di staging (dengan `AUTO_PUBLISH` tetap `false` sampai provider lulus uji akurasi).

---

## 16. Urutan Implementasi Berikutnya

1. **Tahap 1 — Evaluasi & Provisioning Vendor:** Uji dan pilih vendor moderasi (foto, teks ID, STT audio), siapkan Upstash Redis & Cloudflare Turnstile.
2. **Tahap 2 — Fresh Backup & Verifikasi Katalog Production:** Ambil dump terbaru production dan verifikasi `pg_indexes` / `relacl` secara read-only.
3. **Tahap 3 — Authoring & Uji Migration A–D di Local/Staging:** Buat file migration bertahap tanpa menyentuh `baseline_schema.sql`, aktifkan TOTP lokal di `config.jsonc`, uji `supabase db reset` dan advisors.
4. **Tahap 4 — Implementasi Edge Functions & Shared Guards:** Bangun `_shared/` (Turnstile verifier, `cf-connecting-ip` extractor + HMAC, Upstash rate limiter, magic bytes + audio duration parser, moderation adapters) dan 7 Edge Functions + `cleanup-orphan-media`.
5. **Tahap 5 — Migrasi Frontend & Admin Dashboard:** Hubungkan [index.html](digitalk_by_momentalk/index.html) ke backend Supabase (Turnstile, signed upload/download + refresh URL, MFA TOTP enrollment/challenge `aal2`, fitur prototype tetap utuh).
6. **Tahap 6 — Eksekusi 18 Skenario Test Plan & Cutover Bertahap:** Jalankan seluruh test plan di staging, audit tidak ada secret di frontend, deploy DB -> Edge Functions -> Frontend dengan `AUTO_PUBLISH` awal `false` hingga kalibrasi provider selesai.
