# Phase 2.5: Physical Device Test Execution Report (Digitalk by Momentalk)

Tanggal: 24 Desember 2026
Lingkup: Menyiapkan lingkungan HTTPS Cloudflare Quick Tunnel dengan proteksi Email OTP, memverifikasi keamanan server lokal, dan menambahkan origin tunnel sementara ke `ALLOWED_ORIGINS` Supabase Staging (`<STAGING_PROJECT_REF>`).

---

## Ringkasan Status Eksekusi

| Tahap | Status | Keterangan |
|---|---|---|
| **Task A: `cloudflared` Installation** | **PASS** | Binary resmi Cloudflare `2026.12.2` (signed valid oleh `Cloudflare, Inc.`), mendukung `--allowed-mail`, tidak dipasang sebagai Windows Service |
| **Task B: Local Server Safety (`127.0.0.1:3000`)** | **PASS** | Root hanya `digitalk_by_momentalk`; bind loopback `127.0.0.1:3000` (dan `[::1]:3000`); path traversal ditolak `403`/`404` |
| **Task C: Cloudflare Quick Tunnel + OTP** | **PASS (AKTIF)** | `https://<TEMP_TUNNEL>.trycloudflare.com` aktif, protected by Cloudflare Access OTP untuk `<ADMIN_EMAIL>` |
| **Task D: Staging `ALLOWED_ORIGINS` CORS** | **PASS** | Origin tunnel ditambahkan tanpa menghapus origin lama & tanpa wildcard; `20/20` preflight `OPTIONS` sesuai |
| **Task E: Create Test Event (`uji-perangkat-staging`)** | **WAITING USER ACTION** | Event belum ada di Staging; **tidak** dibuat via SQL langsung sesuai aturan keamanan. Menunggu login Admin + MFA `aal2` oleh pengguna |
| **Pengujian fisik Android Chrome** | **NOT VERIFIED** | Belum diuji pada perangkat Android nyata |
| **Pengujian fisik iPhone Safari** | **NOT VERIFIED** | Belum diuji pada perangkat iPhone nyata |
| **Supabase Production (`<PROD_PROJECT_REF>`)** | **TIDAK DISENTUH** | Zero akses, zero mutasi |

---

## 1. Detail `cloudflared` (Task A)

- **Lokasi binary:** `$env:LOCALAPPDATA\cloudflared\cloudflared.exe`
- **Sumber unduhan:** rilis resmi Cloudflare GitHub (`https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe`).
- **Tanda tangan digital (Authenticode):** **`Valid`**, Subject: `CN="Cloudflare, Inc.", O="Cloudflare, Inc.", L=San Francisco, S=California, C=US, SERIALNUMBER=4710875`.
- **Versi:** **`cloudflared version 2026.12.2 (built 2026-12-17T05:15 UTC)`** (memenuhi minimum `2026.9.2`).
- **Flag `--allowed-mail`:** terverifikasi tersedia via `cloudflared tunnel --help`.
- **Windows Service:** **tidak** dipasang sebagai Windows Service (berjalan sebagai proses foreground/background sementara saja).

---

## 2. Status & Verifikasi Keamanan Local Server (Task B)

- **Script server:** [static-server.mjs](../../../tests/e2e/static-server.mjs)
- **Root directory:** `ROOT_DIR = path.resolve(__dirname, '..', '..', 'digitalk_by_momentalk')` (hanya folder aplikasi `digitalk_by_momentalk`, bukan root workspace).
- **Isi `digitalk_by_momentalk/`:** hanya aset web publik (`index.html`, `styles.css`, `config.js` publishable key, `config.example.js`, `js/*.js`, `assets/*`, `README.txt`, `JALANKAN_WEBSITE.bat`). Tidak ada `.env`, `docs/`, `backup/`, `.agents/`, maupun `supabase/.temp/`.
- **Binding proses:** daemon `task-1109` (`HOST=127.0.0.1`, `PORT=3000`). Daemon lama `task-772` (`0.0.0.0:3000`) sudah dihentikan.
  - `TCP 127.0.0.1:3000  0.0.0.0:0  LISTENING`
  - `TCP [::1]:3000       [::]:0     LISTENING`
- **Hasil pengujian akses & path traversal:**

| Path Uji | HTTP Status | Keterangan |
|---|---|---|
| `/` | `200` | `text/html; charset=utf-8` |
| `/e/uji-perangkat-staging` | `200` | Rewrite SPA ke `index.html` |
| `/styles.css` | `200` | `text/css; charset=utf-8` |
| `/js/app.js` | `200` | `application/javascript; charset=utf-8` |
| `/config.js` | `200` | Hanya publishable key Staging |
| `/.env` | `404` | Tidak terekspos |
| `/../.env` & `/%2e%2e/.env` | `404` | Diblokir |
| `/supabase/.temp/project-ref` | `404` | Tidak terekspos |
| `/docs/`, `/backup/`, `/.agents/` | `404` | Tidak terekspos |
| `/docs/FULL_REGRESSION_TEST_REPORT.md` | `404` | Tidak terekspos |
| `/..%2fpackage.json` (raw HTTP) | **`403`** | Ditolak guard `resolveFilePath` |
| `/..%2f.env` (raw HTTP) | **`403`** | Ditolak guard `resolveFilePath` |
| `/..%2fsupabase/.temp/project-ref` (raw HTTP) | **`403`** | Ditolak guard `resolveFilePath` |
| `/..%2fdocs/FULL_REGRESSION_TEST_REPORT.md` (raw HTTP) | **`403`** | Ditolak guard `resolveFilePath` |
| `/..%2fbackup/` (raw HTTP) | **`403`** | Ditolak guard `resolveFilePath` |

---

## 3. Cloudflare Quick Tunnel & Verifikasi HTTPS (Task C)

- **Tunnel URL (HTTPS):** **`https://<TEMP_TUNNEL>.trycloudflare.com`**
- **Allowed email (dikonfirmasi user):** **`<ADMIN_EMAIL>`** *(mengkoreksi typo `<ADMIN_EMAIL>` pada baris perintah TASK C).*
- **Perintah dijalankan (daemon `task-1127`, tetap aktif):**
  ```powershell
  & "$env:LOCALAPPDATA\cloudflared\cloudflared.exe" tunnel --url http://127.0.0.1:3000 --allowed-mail <ADMIN_EMAIL>
  ```
- **Output `cloudflared`:**
  - `Authentication: One-Time PIN (using Cloudflare Access)`
  - `Allowed recipients: 1 address`
  - `Local origin: http://127.0.0.1:3000`
  - `Registered tunnel connection connIndex=0 ... location=sin20 protocol=quic`
- **Verifikasi HTTPS TLS & OTP gate (`curl.exe -sS -D - -o NUL https://<TEMP_TUNNEL>.trycloudflare.com`):**
  - Exit code: `0` (sertifikat TLS valid, tanpa `-k`).
  - Status: **`HTTP/1.1 302 Found`**
  - `Location:` `https://login.trycloudflare.com/authorize?hostname=<TEMP_TUNNEL>.trycloudflare.com&state=...`
  - Cookie: `__Secure-cloudflared-qt-auth-state-...; HttpOnly; Secure; SameSite=None`
- **Catatan OTP:** Agen **tidak** meminta, melihat, maupun membaca OTP. Pengguna memasukkan email `<ADMIN_EMAIL>` dan OTP langsung di browser perangkat masing-masing (sesi berlaku hingga 4 jam atau sampai tunnel dihentikan).
- **Status proses:** local server (`task-1109`) dan tunnel (`task-1127`) **dibiarkan tetap berjalan**.

---

## 4. Supabase Staging CORS (`ALLOWED_ORIGINS`) Before/After (Task D)

- **Target project ref eksplisit:** `<STAGING_PROJECT_REF>` (`digitalk-staging`).
- **Mekanisme baca:** [cors.ts](../../../supabase/functions/_shared/cors.ts) membaca `Deno.env.get('ALLOWED_ORIGINS')` secara dinamis dan menolak wildcard `*`. **Tidak ada perubahan kode maupun redeployment Edge Function.**

| Kondisi | Nilai `ALLOWED_ORIGINS` | SHA-256 Digest (`supabase secrets list`) |
|---|---|---|
| **Sebelum (disimpan untuk rollback)** | `http://localhost:3000,http://127.0.0.1:3000,http://<LAN_IP>:3000` | `07873d6c4857c94858e6ee3719c0a00de78e8ba8d1957c0319bf73b71f8aebf7` |
| **Sesudah (aktif sementara)** | `http://localhost:3000,http://127.0.0.1:3000,http://<LAN_IP>:3000,https://<TEMP_TUNNEL>.trycloudflare.com` | `3ebe874aec48aca2715341a4135d591e5fd87caaf98495cf0671f0634a388f5c` |

- **Secret lain:** seluruh `9` secret Staging lainnya (`CLEANUP_CRON_SECRET`, `RATE_LIMIT_PEPPER`, `SUPABASE_*`) terverifikasi **tidak berubah** (digest & `updated_at` identik).
- **Hasil matriks preflight `OPTIONS` live Staging (`20/20` sesuai):**

| Edge Function | `trycloudflare.com` | `http://localhost:3000` | `http://127.0.0.1:3000` | `http://<LAN_IP>:3000` | `https://evil-unlisted.example.com` |
|---|---|---|---|---|---|
| `get-public-gallery` | `200` (ACAO cocok) | `200` (ACAO cocok) | `200` (ACAO cocok) | `200` (ACAO cocok) | **`403`** (ACAO kosong) |
| `create-guest-upload` | `200` (ACAO cocok) | `200` (ACAO cocok) | `200` (ACAO cocok) | `200` (ACAO cocok) | **`403`** (ACAO kosong) |
| `submit-memory` | `200` (ACAO cocok) | `200` (ACAO cocok) | `200` (ACAO cocok) | `200` (ACAO cocok) | **`403`** (ACAO kosong) |
| `admin-manage` | `200` (ACAO cocok) | `200` (ACAO cocok) | `200` (ACAO cocok) | `200` (ACAO cocok) | **`403`** (ACAO kosong) |

---

## 5. Verifikasi Project Ref & Data Event Uji (Task E)

- **Project ref lokal:** [project-ref](../../../supabase/.temp/project-ref) = `<STAGING_PROJECT_REF>` (Staging).
- **Config frontend:** [config.js](../../../digitalk_by_momentalk/config.js) mengarah ke `https://<STAGING_PROJECT_REF>.supabase.co` dengan `sb_publishable_...` saja.
- **Pemeriksaan data Staging (read-only):**
  - Event eksisting: `1` baris (`raka-dinda-2026`, `Raka & Dinda`, `active`).
  - Memories approved eksisting: **`8` baris** (tidak diubah).
  - Slug **`uji-perangkat-staging`**: **belum ada** (tidak ada duplikat).
- **Status pembuatan event `uji-perangkat-staging`:** **`WAITING USER ACTION`**.
  - Sesuai aturan keamanan (dilarang direct SQL dan wajib memakai jalur resmi Admin Dashboard + MFA `aal2`), agen **berhenti** untuk langkah ini karena tidak memiliki sesi login maupun kode MFA Admin Anda.
  - **Langkah manual untuk Anda (di laptop `http://localhost:3000`):**
    1. Buka `http://localhost:3000` di browser desktop → klik **Kelola Album**.
    2. Login akun Admin Staging dan selesaikan verifikasi **MFA TOTP (`aal2`)**.
    3. Klik **Buat acara baru** (`#new-event-btn`), lalu isi:
       - **Nama mempelai *:** `Digitalk Device Test`
       - **Tanggal acara:** *(kosongkan / nullable)*
       - **Slug tautan acara *:** `uji-perangkat-staging`
       - **Status acara:** `Aktif (menerima kiriman)` (`active`)
       - **Pesan pembuka:** `Selamat datang di halaman pengujian perangkat Digitalk by Momentalk.`
    4. Klik **Simpan acara** (`#save-settings`).
    5. *(Opsional)* Unggah 1 bingkai PNG `4:5` khusus uji bila ingin menguji overlay bingkai Capture (tanpa foto/audio palsu).

---

## 6. Checklist Pengujian Fisik (Belum Terverifikasi / `NOT VERIFIED`)

Setelah event `uji-perangkat-staging` dibuat, buka di HP:
**`https://<TEMP_TUNNEL>.trycloudflare.com/e/uji-perangkat-staging`**
*(Masukkan email `<ADMIN_EMAIL>` pada layar Cloudflare Access, lalu masukkan OTP yang masuk ke Gmail Anda.)*

### Android (Chrome)
- [ ] OTP berhasil → halaman `/e/uji-perangkat-staging` tampil tanpa **Kelola Album** dan tanpa `#mode-badge`.
- [ ] **Kirim kenangan** → **Cara Kerja** (3 kartu berikon) → **Mulai** → **Pilih Bingkai** (swipe & tombol panah) → **Lanjut foto**.
- [ ] **Langkah 2 dari 3:** `Lanjut ucapan` menolak lanjut sebelum ada foto.
- [ ] **Buka kamera** → `Kamera depan aktif` (bercermin) → **Kamera belakang** → `Kamera belakang aktif` (tidak bercermin).
- [ ] Ambil foto → hasil tidak terbalik & bingkai `4:5` tepat.
- [ ] **Lanjut ucapan** → rekam suara 5–10 detik → `Rekaman siap diputar (WEBM)` dan bisa diputar ulang.
- [ ] Kirim memori (beri awalan `[TEST ANDROID]`) → cek muncul di Album Digital & audio terputar.
- [ ] Tolak izin kamera → error Bahasa Indonesia muncul & **Unggah foto** tetap berfungsi.
- [ ] Keluar dari Capture → titik hijau kamera Android mati.

### iPhone (Safari iOS)
- [ ] OTP berhasil → halaman `/e/uji-perangkat-staging` tampil tanpa `Load failed`, tanpa **Kelola Album**, dan tanpa `#mode-badge`.
- [ ] **Kirim kenangan** → **Cara Kerja** → **Mulai** → swipe carousel `4:5` → **Lanjut foto**.
- [ ] **Buka kamera** → video bermain inline (bukan fullscreen) → `Kamera depan aktif` → **Kamera belakang** → `Kamera belakang aktif`.
- [ ] Ambil foto (dan uji **Unggah foto**) → orientasi benar.
- [ ] **Lanjut ucapan** → keyboard iOS tidak merusak form / zoom paksa → rekam suara 5–10 detik → `Rekaman siap diputar (M4A)` dan dapat diputar ulang di Safari.
- [ ] Kirim memori (beri awalan `[TEST IPHONE]`) → cek tanpa error MIME/CORS; putar audio di iPhone **dan** Desktop/Android.
- [ ] Tolak izin kamera → error Bahasa Indonesia muncul & **Unggah foto** tetap berfungsi.
- [ ] Keluar dari Capture → titik hijau kamera iOS mati.

---

## 7. Prosedur Rollback (Lakukan Hanya Setelah Pengujian Selesai)

**Jangan dijalankan sekarang.** Setelah Anda selesai menguji di Android & iPhone:

1. Hapus seluruh memori uji (`[TEST ANDROID]`, `[TEST IPHONE]`) dan arsipkan/hapus event `uji-perangkat-staging` lewat **Admin Dashboard (MFA `aal2`)**. Pastikan `raka-dinda-2026` dan `8` memori approved tetap utuh.
2. Kembalikan `ALLOWED_ORIGINS` Staging ke nilai sebelum pengujian (atau ke default tanpa LAN IP jika sudah tidak dipakai):
   ```powershell
   # Rollback persis ke nilai sebelum Phase 2.5:
   .\node_modules\.bin\supabase.cmd secrets set ALLOWED_ORIGINS=http://localhost:3000,http://127.0.0.1:3000,http://<LAN_IP>:3000 --remote=<STAGING_PROJECT_REF> --yes

   # Atau rekomendasi akhir tanpa IP LAN:
   .\node_modules\.bin\supabase.cmd secrets set ALLOWED_ORIGINS=http://localhost:3000,http://127.0.0.1:3000 --remote=<STAGING_PROJECT_REF> --yes
   ```
3. Hentikan proses daemon `cloudflared` (`task-1127`) dan local static server (`task-1109`).
4. *(Opsional)* Hapus `$env:LOCALAPPDATA\cloudflared\cloudflared.exe` bila sudah tidak diperlukan.

---

## 8. File yang Berubah & Konfirmasi Keamanan

- **File laporan baru:** [PHYSICAL_DEVICE_TEST_EXECUTION_REPORT.md](../../../PHYSICAL_DEVICE_TEST_EXECUTION_REPORT.md)
- **Binary eksternal (non-workspace):** `$env:LOCALAPPDATA\cloudflared\cloudflared.exe` (`2026.12.2`, resmi Cloudflare, tidak dipasang sebagai Windows Service).
- **Source code aplikasi (`digitalk_by_momentalk/`, `supabase/functions/`, `tests/`):** **TIDAK diubah.**
- **Supabase Staging (`<STAGING_PROJECT_REF>`):** hanya secret **`ALLOWED_ORIGINS`** yang diperbarui sementara (9 secret lainnya, schema, migrations, RLS, Storage, Auth/MFA, Edge Functions, dan data tidak diubah).
- **Supabase Production (`<PROD_PROJECT_REF>`):** **TIDAK disentuh.**
- **Deployment / `db push` / migration / direct SQL:** **TIDAK dilakukan.**
