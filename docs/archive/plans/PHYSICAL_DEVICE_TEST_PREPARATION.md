# Phase 2.5: Physical Device Test Preparation (Digitalk by Momentalk)

Tanggal: 24 Desember 2026
Lingkup: **Persiapan lingkungan pengujian perangkat fisik (READ-ONLY).**
Perubahan source code, database, migration, `db push`, RLS, Storage policies, Auth/MFA, Secrets, deployment, upload data uji, dan Supabase Production: **TIDAK dilakukan.**

---

## Ringkasan Status Kesiapan

| Area | Status | Catatan |
|---|---|---|
| Konfigurasi lokal menuju Staging (`<STAGING_PROJECT_REF>`) | **PASS** | `supabase/.temp/project-ref` dan `digitalk_by_momentalk/config.js` mengarah ke Staging |
| Kunci publik aman (publishable key saja) | **PASS** | Tidak ada `service_role` atau `sb_secret_` di frontend |
| Hasil otomatis lokal (Phase 2) | **PASS** | Syntax `5/5`, Unit `29/29`, Playwright `34/34` (`17` desktop + `17` mobile) |
| HTTPS untuk pengujian HP fisik | **BLOCKED / PERLU DIPILIH** | Belum ada tool tunnel/HTTPS lokal terpasang; URL LAN `http://<LAN_IP>:3000` bukan secure context |
| CORS Staging untuk origin HTTPS uji | **PERLU DISESUAIKAN SAAT SIAP** | Saat ini `http://localhost:3000`, `http://127.0.0.1:3000`, dan `http://<LAN_IP>:3000` |
| Event khusus pengujian di Staging | **BELUM DIBUAT** | Direkomendasikan membuat event khusus (mis. slug `uji-perangkat-staging`) saat pengujian dimulai |
| Pengujian fisik Android Chrome | **NOT VERIFIED** | Belum diuji pada perangkat Android nyata via HTTPS |
| Pengujian fisik iPhone Safari | **NOT VERIFIED** | Belum diuji pada perangkat iPhone nyata via HTTPS |
| Supabase Production (`<PROD_PROJECT_REF>`) | **TIDAK DISENTUH** | Zero akses dan zero mutasi |

---

## 1. URL dan Konfigurasi Pengujian

### A. Konfigurasi Frontend Saat Ini
File [config.js](../../../digitalk_by_momentalk/config.js) (gitignored):

```js
window.DIGITALK_CONFIG = {
  supabaseUrl: "https://<STAGING_PROJECT_REF>.supabase.co",
  supabasePublishableKey: "<SUPABASE_PUBLISHABLE_KEY>",
  defaultEventSlug: "",
};
```

- **Target backend:** Supabase Staging (`https://<STAGING_PROJECT_REF>.supabase.co`).
- **Keamanan kunci:** hanya `sb_publishable_...` (tidak ada `service_role` maupun `sb_secret_`).
- **Validasi fail-closed build:** [generate-config.mjs](../../../scripts/generate-config.mjs) menolak `sb_secret_`/`service_role`, URL non-HTTPS (selain `localhost`), dan environment variable Vercel yang hilang.

### B. URL Lokal Saat Ini (Bukan untuk Kamera/Mikrofon HP)
- Laptop: `http://localhost:3000` (secure context di desktop).
- LAN Wi-Fi saat ini: `http://<LAN_IP>:3000` (**HTTP polos**, hanya cocok untuk memeriksa layout UI, **bukan** untuk pengujian kamera dan mikrofon fisik di HP).
- **Catatan proses server lokal:** daemon lokal `task-772` sebelumnya dijalankan dengan `HOST=0.0.0.0 PORT=3000 node tests/e2e/static-server.mjs`, namun pemeriksaan `netstat -ano | Select-String ":3000"` pada sesi Phase 2.5 mengembalikan hasil kosong. Sebelum menjalankan tunnel atau preview lokal, pastikan server aktif:
  ```powershell
  $env:HOST = "0.0.0.0"
  $env:PORT = "3000"
  node tests/e2e/static-server.mjs
  ```

### C. Format URL Acara Uji yang Direkomendasikan
- **Event khusus pengujian Staging (rekomendasi):** gunakan event uji terpisah, misalnya slug **`uji-perangkat-staging`** dengan 1 bingkai PNG `4:5` khusus uji, agar event aktif Staging saat ini beserta `8` memori approved tetap bersih.
- URL yang diuji di HP:
  - `https://<DOMAIN-HTTPS-UJI>/e/uji-perangkat-staging` (utama, menyembunyikan `Kelola Album` dan `#mode-badge`)
  - Atau `https://<DOMAIN-HTTPS-UJI>/?event=uji-perangkat-staging` (alternatif query parameter)

---

## 2. HTTPS Verification (Secure Context vs CORS `ALLOWED_ORIGINS`)

### A. Perbedaan Penting: Secure Context vs CORS

Dua mekanisme ini berbeda dan **keduanya wajib terpenuhi** agar pengujian fisik berjalan penuh:

| Aspek | Siapa yang Memeriksa | Syarat | Dampak Jika Gagal |
|---|---|---|---|
| **Secure Context** | Browser HP (Android Chrome / iOS Safari) | Wajib **HTTPS dengan sertifikat valid** (atau `localhost` di perangkat itu sendiri) | `navigator.mediaDevices.getUserMedia` **diblokir**. Kamera live dan perekaman mikrofon `MediaRecorder` tidak bisa digunakan di `http://<LAN_IP>:3000`. |
| **CORS (`ALLOWED_ORIGINS`)** | Supabase Staging Edge Functions (`get-public-gallery`, `create-guest-upload`, `submit-memory`, `admin-manage`) | Nilai header `Origin` dari halaman uji wajib tercantum persis di secret `ALLOWED_ORIGINS` Staging | Request `fetch()` dari HP ke Edge Function ditolak **`403`** (tampil `Load failed` di Safari iOS atau `Failed to fetch` di Chrome). |

> **Penting:** walaupun `http://<LAN_IP>:3000` sudah mendapat CORS `200` dari Staging, ia tetap **gagal secure context** sehingga kamera dan mikrofon tetap tidak bisa diuji. Sebaliknya, URL HTTPS yang valid tetap akan gagal `403` ke Edge Function jika origin HTTPS tersebut belum ditambahkan ke `ALLOWED_ORIGINS` Staging.

### B. Pemeriksaan Tool HTTPS Lokal Saat Ini
Pemeriksaan ketersediaan CLI di mesin lokal (read-only):

| Tool | Status Terpasang |
|---|---|
| `cloudflared` | `NOT INSTALLED` |
| `ngrok` | `NOT INSTALLED` |
| `mkcert` | `NOT INSTALLED` |
| `tailscale` | `NOT INSTALLED` |
| `vercel` | `NOT INSTALLED` |

### C. Opsi Lingkungan HTTPS yang Direkomendasikan

*(Belum ada satu pun perintah di bawah ini yang dijalankan. Pilih salah satu setelah Anda menyetujuinya.)*

#### Opsi A (Direkomendasikan untuk mendekati kondisi rilis): Vercel Staging Preview
- Deploy preview terpisah dari branch uji ke Vercel dengan environment variable khusus **Staging**:
  - `DIGITALK_SUPABASE_URL=https://<STAGING_PROJECT_REF>.supabase.co`
  - `DIGITALK_SUPABASE_PUBLISHABLE_KEY=<publishable key Staging>`
  - `DIGITALK_DEFAULT_EVENT_SLUG=` (kosong)
- Kelebihan: HTTPS otomatis dengan sertifikat publik valid yang langsung dipercaya Android Chrome dan iPhone Safari tanpa perlu install sertifikat maupun menyalakan laptop terus-menerus.
- Setelah URL preview didapatkan (mis. `https://<preview>.vercel.app`), tambahkan **origin persis tersebut** ke `ALLOWED_ORIGINS` Staging sementara.

#### Opsi B (Cepat untuk server lokal): Tunnel HTTPS Sementara (`cloudflared`)
- Pasang `cloudflared` secara lokal, pastikan server statis berjalan di `127.0.0.1:3000`, lalu jalankan:
  ```powershell
  cloudflared tunnel --url http://127.0.0.1:3000
  ```
- Anda akan mendapat URL HTTPS sementara dengan sertifikat valid (`https://<subdomain>.trycloudflare.com`).
- Tambahkan origin persis tersebut ke `ALLOWED_ORIGINS` Staging sementara selama sesi uji, lalu **hapus kembali segera setelah selesai**.
- Alternatif serupa: `ngrok http 3000`.

#### Opsi yang Tidak Disarankan sebagai Pilihan Utama: `mkcert` Self-Signed
- Mengharuskan instalasi manual sertifikat root CA di Android dan iPhone (serta pengaktifan *Certificate Trust Settings* di iOS). Gunakan hanya jika jaringan tidak mengizinkan tunnel dan preview Vercel.

### D. Contoh Perintah Penyesuaian CORS Staging Sementara (BELUM Dijalankan)

**Jangan dijalankan sekarang.** Hanya dijalankan setelah URL HTTPS pasti tersedia dan Anda memberi persetujuan eksplisit:

```powershell
# Contoh (ganti <ORIGIN-HTTPS-UJI> dengan origin persis tanpa trailing slash):
.\node_modules\.bin\supabase.cmd secrets set ALLOWED_ORIGINS=http://localhost:3000,http://127.0.0.1:3000,https://<ORIGIN-HTTPS-UJI> --remote=<STAGING_PROJECT_REF> --yes
```

*(Pastikan memakai `--remote=<STAGING_PROJECT_REF>` agar tidak pernah menyentuh Production.)*

---

## 3. Staging Project Verification

### A. Verifikasi Target Workspace & Backend
| Komponen | Nilai / Status Terverifikasi | Sumber Verifikasi |
|---|---|---|
| `supabase/.temp/project-ref` | `<STAGING_PROJECT_REF>` (Staging) | Pembacaan file lokal |
| `digitalk_by_momentalk/config.js` | `https://<STAGING_PROJECT_REF>.supabase.co` | Pembacaan file lokal |
| Publishable key | `sb_publishable_...` (bukan `service_role`/`sb_secret_`) | Pembacaan file lokal |
| Migrations Staging | `10 / 10` sinkron (`20261210000100` sampai `20261223000300`) | Hasil Phase 1 (`migration list --remote=<STAGING_PROJECT_REF>`) |
| `admin-manage` | Versi `7`, `ACTIVE`, `verify_jwt: true`, `requireAdminAal2(req)` | Deployment Staging sebelumnya |
| `get-public-gallery` | Versi `7`, `ACTIVE`, `verify_jwt: false`, bucket private signed URL | Deployment Staging sebelumnya |
| Storage `digitalk-media` | `public = false`, maks `10485760` byte (`10 MB`), MIME diizinkan: `image/jpeg`, `image/png`, `image/webp`, `audio/webm`, `audio/mp4`, `audio/mpeg`, `audio/ogg` | Hasil audit Post-UI Phase 1 |
| Data Staging eksisting | `1` event aktif, `1` frame aktif (`transform_settings: {"position_x":50,"position_y":50,"scale":1}`), `8` memori approved, `2` `admin_profiles` (`0` orphan) | Hasil audit Post-UI Phase 1 |
| Target Production | `<PROD_PROJECT_REF>` (tidak ada referensi aktif di `.temp/` maupun `config.js`) | Phase 1 & Phase 2.5 |

### B. Hasil Probe CORS `OPTIONS` Live Staging (Read-Only)
Endpoint: `https://<STAGING_PROJECT_REF>.supabase.co/functions/v1/get-public-gallery`

| Header `Origin` Uji | Status HTTP | `access-control-allow-origin` | Keterangan |
|---|---|---|---|
| `http://localhost:3000` | **`200`** | `http://localhost:3000` | Diizinkan |
| `http://<LAN_IP>:3000` | **`200`** | `http://<LAN_IP>:3000` | Diizinkan sementara (hapus setelah uji HP selesai) |
| `https://example-staging.vercel.app` | **`403`** | `null` | Ditolak sampai domain HTTPS uji ditambahkan ke `ALLOWED_ORIGINS` Staging |

### C. Ringkasan Kontrak Audio & Kamera untuk Diuji Fisik
- **Kamera ([app.js](../../../digitalk_by_momentalk/js/app.js)):** default `user` (depan, mirror), tombol `#switch-camera` beralih `user` ↔ `environment` (belakang, tanpa mirror), constraint `ideal` (tidak memaksa `exact`), menghentikan video track lama tanpa memutus `audioStream`, membersihkan stream saat keluar Capture, menyembunyikan tombol ganti kamera jika perangkat hanya memiliki 1 kamera, dan menampilkan pesan error ramah Bahasa Indonesia.
- **Audio ([upload.js](../../../digitalk_by_momentalk/js/upload.js)):** prioritas `MediaRecorder.isTypeSupported()`:
  1. `audio/webm;codecs=opus` → kanonik `audio/webm` (`.webm`) *(umumnya Android Chrome)*
  2. `audio/mp4;codecs=mp4a.40.2` → kanonik `audio/mp4` (`.m4a`) *(umumnya iOS Safari)*
  3. `audio/mp4` → kanonik `audio/mp4` (`.m4a`)
  4. `audio/webm` → kanonik `audio/webm` (`.webm`)
  - Format `audio/mpeg` (`.mp3`) dan `audio/ogg` (`.ogg`) diterima backend & Storage, tetapi tidak diminta sebagai kandidat `MediaRecorder`.
  - Server (`submit-memory`) tetap memverifikasi magic bytes biner nyata melalui `detectMediaMimeFromBytes()`.

---

## 4. Android Testing Checklist (Chrome, HTTPS)

> Status saat ini: **`NOT VERIFIED`**. Isi hasil `[PASS]` / `[FAIL]` beserta merek HP, versi Android, dan versi Chrome saat pengujian nyata dilakukan.

Prasyarat:
- URL HTTPS valid sudah aktif dan origin-nya diizinkan `ALLOWED_ORIGINS` Staging.
- Event uji Staging khusus (mis. `uji-perangkat-staging`) sudah disiapkan.

Langkah uji:
- [ ] **Akses & navigasi URL event:** buka `https://<DOMAIN-HTTPS-UJI>/e/uji-perangkat-staging` di Chrome Android. Pastikan tombol **Kelola Album** dan `#mode-badge` **tidak tampil** (tidak ada kedipan/flash saat reload).
- [ ] **Halaman Cara Kerja:** ketuk **Kirim kenangan**. Pastikan tampil 3 kartu berikon (`01 · Foto`, `02 · Ucapan`, `03 · Album`) tanpa `.editorial-callout`, dan tombol **Mulai** berada rapi di tengah.
- [ ] **Halaman Pilih Bingkai:** ketuk **Mulai**. Geser carousel bingkai `4:5` (swipe kiri/kanan, tombol panah, dan indikator titik). Ketuk **Lanjut foto**.
- [ ] **Langkah 2 dari 3 (Foto kenangan) dan tombol lanjut:** pastikan hanya panel foto yang muncul dan tombol **Lanjut ucapan** menolak lanjut jika foto belum dipilih/diambil.
- [ ] **Kamera depan:** ketuk **Buka kamera** dan izinkan akses. Pastikan muncul indikator **`Kamera depan aktif`**, preview tampil **bercermin**, dan overlay bingkai `4:5` proporsional tanpa memotong subjek secara aneh.
- [ ] **Pergantian ke kamera belakang:** ketuk **Kamera belakang**. Pastikan stream berpindah mulus tanpa layar hitam permanen, indikator berubah ke **`Kamera belakang aktif`**, dan preview **tidak** bercermin.
- [ ] **Pengambilan & kompresi foto:** ambil foto dari kamera belakang. Pastikan hasil foto tidak terbalik, komposisi bingkai sesuai (`transform_settings`), dan tetap tajam.
- [ ] **Ambil ulang / ganti foto:** uji tombol ulangi foto (kembali ke live preview atau pilih file dari galeri). Pastikan tidak ada kamera macet.
- [ ] **Langkah 3 dari 3 (Ucapan & pesan suara):** ketuk **Lanjut ucapan**. Pastikan nama, ucapan, dan perekam suara mudah digunakan saat keyboard Android terbuka (tidak menutupi tombol kirim secara fatal).
- [ ] **Perekaman audio:** izinkan mikrofon, rekam suara 5 sampai 10 detik, lalu berhenti. Pastikan label menampilkan **`Rekaman siap diputar (WEBM)`** (atau sesuai MIME aktual Android) dan audio **bisa diputar kembali** dengan jelas sebelum kirim.
- [ ] **Upload & submit memori:** isi nama & ucapan (tambahkan awalan `[TEST ANDROID]` agar mudah dibersihkan), ketuk kirim. Pastikan tombol terkunci selama proses upload (anti double-submit) dan pesan sukses tampil tanpa error CORS/network.
- [ ] **Cek Album Digital:** buka Album pada event uji. Pastikan foto berbingkai muncul, ucapan terbaca, dan audio dapat diputar ulang di Android Chrome.
- [ ] **Penolakan izin kamera (permission denied):** reset/tolak izin kamera di setelan situs Chrome, lalu ketuk **Buka kamera**. Pastikan pesan error ramah Bahasa Indonesia tampil dan tombol **Unggah foto** tetap berfungsi sebagai alternatif.
- [ ] **Pembersihan indikator kamera:** saat kamera aktif, pindah ke Beranda / Album atau tutup tab. Pastikan indikator titik hijau kamera Android langsung mati.
- [ ] **Responsif & overflow:** putar layar atau cek posisi teks/tombol di ukuran HP nyata. Tidak ada horizontal scroll maupun tombol terpotong.

---

## 5. iPhone Testing Checklist (Safari iOS, HTTPS)

> Status saat ini: **`NOT VERIFIED`**. Isi hasil `[PASS]` / `[FAIL]` beserta model iPhone, versi iOS, dan versi Safari saat pengujian nyata dilakukan.

Prasyarat:
- URL HTTPS valid (disarankan Vercel Preview atau `cloudflared` valid, **bukan** HTTP polos dan **bukan** sertifikat self-signed yang belum dipercaya) dan origin-nya diizinkan `ALLOWED_ORIGINS` Staging.
- Event uji Staging khusus (mis. `uji-perangkat-staging`) sudah disiapkan.

Langkah uji:
- [ ] **Akses & tanpa `Load failed`:** buka `https://<DOMAIN-HTTPS-UJI>/e/uji-perangkat-staging` di Safari iOS. Pastikan event termuat normal tanpa pesan **`Load failed`**, tanpa **Kelola Album**, dan tanpa `#mode-badge`.
- [ ] **Cara Kerja & Pilih Bingkai:** ketuk **Kirim kenangan** → **Mulai**. Uji swipe horizontal carousel `4:5` (scroll-snap terasa mulus, bingkai berhenti tepat di tengah) → ketuk **Lanjut foto**.
- [ ] **Langkah 2 dari 3 (Kamera depan):** ketuk **Buka kamera** dan izinkan akses. Pastikan video live langsung bermain inline (tidak otomatis fullscreen di iOS), indikator **`Kamera depan aktif`**, preview bercermin, dan overlay bingkai `4:5` tepat.
- [ ] **Pergantian ke kamera belakang:** ketuk **Kamera belakang**. Pastikan berpindah mulus tanpa layar hitam/freeze, indikator berubah ke **`Kamera belakang aktif`**, dan preview **tidak** bercermin.
- [ ] **Pengambilan foto:** jepret foto dari kamera belakang (dan uji juga pilih foto dari galeri / kamera iOS melalui **Unggah foto**). Pastikan orientasi foto tidak terbalik atau miring 90 derajat.
- [ ] **Langkah 3 dari 3 & keyboard iOS:** ketuk **Lanjut ucapan**. Ketuk kolom nama dan ucapan. Pastikan Safari tidak melakukan zoom paksa yang merusak layout dan user tetap bisa menggulir menuju tombol rekam & kirim saat keyboard iOS terbuka.
- [ ] **Perekaman audio iOS (`M4A` / `audio/mp4`):** izinkan mikrofon, rekam suara 5 sampai 10 detik, lalu berhenti. Pastikan label menampilkan **`Rekaman siap diputar (M4A)`** (atau sesuai MIME aktual Safari iOS) dan audio **bisa diputar kembali** langsung di Safari tanpa error decode.
- [ ] **Upload & submit memori:** beri awalan `[TEST IPHONE]`, lalu kirim. Pastikan tidak terjadi `Load failed`, error MIME, maupun penolakan `detectMediaMimeFromBytes()` dari `submit-memory`.
- [ ] **Playback lintas perangkat:** buka Album event uji di **iPhone Safari** dan di **Desktop Chrome / Android Chrome**. Pastikan audio hasil rekaman iPhone (`.m4a`) dan foto berbingkai dapat diputar serta tampil normal di kedua perangkat.
- [ ] **Penolakan izin kamera:** blokir izin kamera di Safari (ikon `AA` / Website Settings → Camera → Deny), lalu ketuk **Buka kamera**. Pastikan pesan error Bahasa Indonesia tampil dan fallback **Unggah foto** tetap berjalan.
- [ ] **Pembersihan indikator kamera iOS:** saat kamera aktif, berpindah ke Album / Beranda atau kunci layar/tutup tab. Pastikan indikator **titik hijau kamera** di status bar iPhone segera mati.
- [ ] **Safe area & bar bawah Safari:** periksa bahwa tombol aksi bawah (`Lanjut foto`, `Lanjut ucapan`, tombol kirim) tidak tertutup address bar / home indicator iPhone.

---

## 6. Prosedur Pencatatan Error

Jika ditemukan kegagalan saat pengujian fisik, catat dengan format berikut:

```markdown
### Temuan Error #N
- **Tanggal & Waktu (WIB):** ...
- **Perangkat / OS / Browser:** (mis. iPhone 13, iOS 18.x, Safari / Samsung A54, Android 14, Chrome 13x)
- **URL yang Dibuka (tanpa token/query rahasia):** ...
- **Langkah Reproduksi:** 1. ... 2. ... 3. ...
- **Hasil yang Diharapkan:** ...
- **Hasil Aktual / Pesan UI Persis:** ...
- **Status HTTP / Kode Error (jika terlihat di DevTools / Remote Inspector):**
  - Endpoint: (mis. `get-public-gallery` / `create-guest-upload` / `submit-memory`)
  - HTTP status & `error` code: (mis. `403`, `415`, `500`, `Load failed`)
  - MIME aktual yang ditampilkan UI (jika audio): `WEBM` / `M4A` / lainnya
- **Bukti Visual:** lampirkan screenshot atau rekaman layar singkat.
```

Aturan keamanan saat mencatat log:
- **DILARANG** menempelkan JWT, access token, refresh token, kode TOTP/MFA, password admin, cookie sesi, `service_role` key, maupun data pribadi tamu asli dalam laporan error.
- Gunakan **Chrome Remote Debugging (`chrome://inspect`)** untuk Android atau **Safari Web Inspector** (macOS) untuk iOS jika perlu membaca Console & Network.

---

## 7. Prosedur Pembersihan Data Pengujian (Setelah Pengujian Fisik Selesai)

Lakukan pembersihan secara berurutan agar Staging kembali bersih dan aman:

1. **Hapus data uji di Staging melalui Dashboard Admin (MFA `aal2`):**
   - Login ke Admin Staging dari browser desktop yang diizinkan (`http://localhost:3000`) menggunakan akun admin dan verifikasi kode MFA 6 digit (`aal2`).
   - Hapus seluruh memori uji berawalan `[TEST ANDROID]` dan `[TEST IPHONE]` melalui tombol **Hapus** di panel moderasi (memastikan record database dan objek di Storage `digitalk-media` ikut dibersihkan).
   - Arsipkan atau hapus event uji `uji-perangkat-staging` beserta bingkai uji terkait agar tidak tersisa data dummy.
   - Jangan menghapus event aktif eksisting atau `8` memori approved sebelumnya.

2. **Kembalikan `ALLOWED_ORIGINS` Staging ke default aman (BELUM dijalankan sekarang):**
   ```powershell
   .\node_modules\.bin\supabase.cmd secrets set ALLOWED_ORIGINS=http://localhost:3000,http://127.0.0.1:3000 --remote=<STAGING_PROJECT_REF> --yes
   ```
   *(Menghapus `http://<LAN_IP>:3000` dan domain HTTPS tunnel/preview sementara. Jika nanti tetap memakai Vercel Staging Preview permanen, cantumkan hanya origin preview resmi tersebut.)*

3. **Matikan server lokal / tunnel sementara:**
   - Hentikan proses `cloudflared` / `ngrok` (jika dipakai).
   - Hentikan server lokal `node tests/e2e/static-server.mjs` (port `3000`) jika sudah tidak digunakan.

---

## 8. Konfirmasi Tidak Ada Perubahan Production & Lingkup Phase 2.5

- **Supabase Production (`<PROD_PROJECT_REF>`):** **TIDAK disentuh.** Tidak ada query, migration, secret change, maupun deployment ke Production.
- **Supabase Staging (`<STAGING_PROJECT_REF>`):** hanya menerima probe read-only `OPTIONS` CORS (zero INSERT, UPDATE, DELETE, upload, maupun perubahan secret).
- **Source code aplikasi (`digitalk_by_momentalk/`, `supabase/functions/`, `tests/`):** **TIDAK diubah.**
- **Database schema, migrations, RLS, Storage policies, Auth/MFA, Secrets:** **TIDAK diubah.**
- **Pengujian fisik Android & iPhone:** tetap berstatus **`NOT VERIFIED`** sampai ada bukti pengujian nyata dari perangkat fisik via HTTPS.

*(Berhenti di tahap ini sesuai instruksi. Menunggu arahan Anda untuk memilih opsi HTTPS: Vercel Staging Preview atau `cloudflared` tunnel sementara, serta persetujuan penyesuaian `ALLOWED_ORIGINS` Staging dan pembuatan event uji.)*
