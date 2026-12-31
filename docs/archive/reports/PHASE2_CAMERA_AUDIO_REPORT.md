# Phase 2 Report — Camera Switching & Audio Cross-Browser Compatibility

Tanggal: 24 Desember 2026
Lingkup: **Perubahan kode lokal saja.**
Database, migration, `db push`, RLS policies, Storage bucket/policies, Auth/MFA settings, Secrets, deployment, dan Production (`<PROD_PROJECT_REF>`): **TIDAK diubah.**

---

## 1. File yang Berubah

| File | Ringkasan Perubahan |
|---|---|
| [upload.js](../../../digitalk_by_momentalk/js/upload.js) | Menambahkan & mengekspor helper murni `AUDIO_MIME_CANDIDATES`, `ALLOWED_AUDIO_MIMES`, `chooseSupportedAudioMime()`, `normalizeRecordedAudioMime()`, `audioMimeToExtension()`, dan `describeCameraError()`. |
| [index.html](../../../digitalk_by_momentalk/index.html) | Menambahkan indikator `#camera-active-label` (`aria-live="polite"`) dan tombol `#switch-camera` di dalam `.capture-actions` pada `#view-capture`. |
| [app.js](../../../digitalk_by_momentalk/js/app.js) | Menambahkan state `cameraFacingMode`, `hasMultipleCameras`, `cameraBusy`, `audioStream`, `audioMime`, `audioExt`; `openCameraStream()`, `detectMultipleCameras()`, `updateCameraStatusUI()`, `stopAudioStream()`; tombol `#switch-camera`; mirror hanya untuk kamera depan; deteksi MIME `MediaRecorder.isTypeSupported()`; fallback constructor; handler `recorder.onerror`; penolakan rekaman kosong; dan upload memakai `state.audioMime` kanonik. |
| [digitalk.test.mjs](../../../tests/digitalk.test.mjs) | Menambah 1 unit test baru (`Phase 2: camera switching helpers & cross-browser audio MIME selection match backend/Storage`). Total: **`29` unit tests**. |
| [digitalk.spec.js](../../../tests/e2e/digitalk.spec.js) | Menambah 1 E2E test baru (`Phase 2: camera switching (user <-> environment), track cleanup, single-camera hide, dan error handling`) pada `desktop-chromium` dan `mobile-chromium`. Total: **`34` E2E tests**. |
| `PHASE2_CAMERA_AUDIO_REPORT.md` | Laporan Phase 2 ini (file baru). |

Tidak ada dependency baru dan tidak ada perubahan pada `supabase/functions/`, `supabase/migrations/`, maupun `styles.css`.

---

## 2. Implementasi Pergantian Kamera

- **Default awal:** kamera depan (`facingMode: 'user'`), konsisten dengan perilaku sebelumnya.
- **Toggle depan ↔ belakang (`#switch-camera`):** beralih antara `'user'` dan `'environment'` dengan constraint **`{ video: { facingMode: { ideal: resolvedFacing } }, audio: false }`** (non-strict `ideal` sehingga tidak gagal `OverconstrainedError` di perangkat yang tidak mendukung constraint ketat).
- **Fallback perangkat satu kamera:**
  - Bila request `'environment'` melempar `OverconstrainedError` / `NotFoundError` / `DevicesNotFoundError`, otomatis fallback ke `{ video: true, audio: false }`.
  - `detectMultipleCameras()` memeriksa `enumerateDevices()` (`kind === 'videoinput'`). Bila hanya terdapat 1 kamera, tombol `#switch-camera` otomatis disembunyikan.
- **Indikator & mirror:**
  - `#camera-active-label` menampilkan `Kamera depan aktif` atau `Kamera belakang aktif`.
  - Label tombol menampilkan aksi tujuan (`Kamera belakang` / `Kamera depan`).
  - Efek cermin (`.mirrored` pada `<video>` dan parameter `mirrored` pada `take-shot` Canvas) **hanya aktif untuk kamera depan**; hasil jepretan kamera belakang **tidak terbalik**.
- **Pembersihan MediaStream & isolasi audio:**
  - `stopCamera()` hanya menghentikan `getVideoTracks()` dari `state.cameraStream` — **tidak pernah menyentuh `state.audioStream`**.
  - Track video lama selalu dihentikan sebelum meminta kamera baru, saat Capture ditutup, saat berpindah halaman (`showView`), dan bila attach `video.srcObject` gagal (`catch` membersihkan `state.cameraStream`).
  - `cameraBusy` mencegah klik ganda saat proses pergantian kamera sedang berlangsung.
- **Penanganan error Bahasa Indonesia (`describeCameraError`):**
  - `NotAllowedError` / `PermissionDeniedError` → izin kamera ditolak.
  - `NotFoundError` / `DevicesNotFoundError` → kamera tidak ditemukan.
  - `NotReadableError` / `TrackStartError` → kamera sedang digunakan aplikasi lain.
  - `OverconstrainedError` / `ConstraintNotSatisfiedError` → mode kamera tidak didukung perangkat.
- **Kompresi & preview foto:** tidak diubah (`MAX 1600px`, `image/jpeg`, `0.92`, komposit bingkai `4:5` tetap utuh).

---

## 3. Implementasi Deteksi MIME Audio (`MediaRecorder`)

1. Memeriksa keberadaan `navigator.mediaDevices?.getUserMedia` dan `typeof window.MediaRecorder === 'function'`.
2. Menguji urutan prioritas via `MediaRecorder.isTypeSupported(...)`:
   1. `audio/webm;codecs=opus`
   2. `audio/mp4;codecs=mp4a.40.2`
   3. `audio/mp4`
   4. `audio/webm`
3. Membungkus `new MediaRecorder(stream, { mimeType: preferredMime })` dalam `try/catch` dengan fallback ke `new MediaRecorder(stream)`. Bila keduanya gagal, `stream` mikrofon langsung dihentikan (`stopAudioStream()`).
4. Memasang handler `recorder.onerror` yang menghentikan timer & track mikrofon, membersihkan state, dan menampilkan pesan error.
5. Di `recorder.onstop`:
   - Menghentikan seluruh track mikrofon (`stopAudioStream()`).
   - Menentukan MIME aktual dari `recorder.mimeType` (fallback ke `preferredMime`) melalui `normalizeRecordedAudioMime()`.
   - Menentukan ekstensi kanonik melalui `audioMimeToExtension()`.
   - Menolak rekaman kosong (`audioChunks.length === 0 || blob.size === 0`) dan rekaman `> 5 MB`.
   - Menyimpan `state.audioBlob`, `state.audioMime`, `state.audioExt` dan memutar ulang pratinjau lewat `URL.createObjectURL(blob)` (`#audio-preview`).
6. Saat submit online, frontend mengirim `audio_mime: state.audioMime` (kanonik tanpa suffix `;codecs=...`) ke `create-guest-upload` dan `contentType` yang sama ke `uploadToSignedStorage()`.

---

## 4. Tabel Kompatibilitas Format Audio (End-to-End)

Pemeriksaan kecocokan antara frontend (`upload.js`), Edge Functions (`_shared/media.ts`, `create-guest-upload`, `submit-memory`), dan bucket Storage `digitalk-media`:

| MIME Kandidat / Browser | Normalisasi Frontend | Ekstensi Frontend | `media.mimeToExtension` (Backend) | `ALLOWED_AUDIO_MIMES` (Backend) | `digitalk-media` Bucket | Status |
|---|---|---|---|---|---|---|
| `audio/webm;codecs=opus` (Android Chrome / Desktop) | `audio/webm` | `webm` | `webm` | Diizinkan | Diizinkan | **COMPATIBLE** |
| `audio/webm` | `audio/webm` | `webm` | `webm` | Diizinkan | Diizinkan | **COMPATIBLE** |
| `audio/mp4;codecs=mp4a.40.2` (iOS Safari) | `audio/mp4` | `m4a` | `m4a` | Diizinkan | Diizinkan | **COMPATIBLE** |
| `audio/mp4` (iOS Safari) | `audio/mp4` | `m4a` | `m4a` | Diizinkan | Diizinkan | **COMPATIBLE** |
| `audio/x-m4a` / `audio/m4a` / `video/mp4` (edge browser) | `audio/mp4` | `m4a` | `m4a` | Diizinkan | Diizinkan | **COMPATIBLE** |
| `audio/mpeg` | `audio/mpeg` | `mp3` | `mp3` | Diizinkan | Diizinkan | **COMPATIBLE** |
| `audio/ogg` | `audio/ogg` | `ogg` | `ogg` | Diizinkan | Diizinkan | **COMPATIBLE** |

**Tidak ditemukan ketidaksesuaian MIME** antara frontend, Edge Functions, dan konfigurasi Storage `digitalk-media`.

---

## 5. Hasil Unit Test

Perintah: `node --check digitalk_by_momentalk/js/upload.js; node --check digitalk_by_momentalk/js/app.js; node --test tests/digitalk.test.mjs`
- **Status:** **`PASS` (`29 / 29`, `0` gagal, `~0.99s`)**
- Termasuk verifikasi urutan `AUDIO_MIME_CANDIDATES`, `chooseSupportedAudioMime()` (Chrome WebM, Safari MP4, fallback kosong, exception safety), `normalizeRecordedAudioMime()`, kesetaraan ekstensi frontend ↔ `media.mimeToExtension()`, pemetaan pesan error kamera Bahasa Indonesia, dan kontrak statis `app.js` / `index.html`.

---

## 6. Hasil Regression Test (Playwright E2E)

- **Full run (`npx playwright test --reporter=list`, `34` tests):** **`32 / 34 PASS`**
  - Seluruh 32 test regresi lama (Homepage, `/e/:slug`, `/?event=...`, `pageerror`, navigasi, responsif multi-viewport, config Staging, `Tahap D`, Hero Cover, Frame upload standardization, Event Frame Editor, isolasi multi-event, Mobile 2-step Capture) **lulus 100%**.
  - 2 kegagalan pertama hanya terjadi pada test baru `Phase 2: camera switching` (`desktop-chromium` & `mobile-chromium`) karena mock di test mengembalikan plain object alih-alih instance `MediaStream` (sehingga `video.srcObject = stream` melempar `TypeError`).
- **Targeted re-run setelah memperbaiki mock `new MediaStream()` di test & pembersihan stream di `catch` `app.js`:**
  - `npx playwright test -g "Phase 2: camera switching" --reporter=list` → **`2 / 2 PASS`** (`desktop-chromium` `4.0s`, `mobile-chromium` `3.9s`).
  - Memverifikasi: buka kamera depan (default + mirrored) → ganti ke kamera belakang (track lama dihentikan, `.mirrored` dilepas) → pindah halaman menghentikan track → perangkat 1 kamera menyembunyikan tombol ganti kamera → `NotAllowedError` menampilkan pesan error Bahasa Indonesia.

---

## 7. Risiko yang Belum Terselesaikan

1. **Perangkat fisik Android & iOS belum diuji nyata.** Pengujian di atas dilakukan dengan simulasi browser Chromium (`desktop-chromium` & `mobile-chromium`). **Pengujian iOS Safari dan Android fisik tetap wajib dilakukan sebelum dinyatakan lolos di perangkat nyata.**
2. **Akses kamera & mikrofon butuh HTTPS di HP:** membuka `http://<LAN_IP>:3000` (HTTP biasa) di browser HP akan memblokir `getUserMedia` (kamera live & rekaman suara). Untuk menguji kamera & mic nyata di HP, gunakan preview HTTPS (mis. Vercel Staging Preview).
3. **Bug pre-existing `window.name` pada `resetCaptureStage` & `showCapturedRaw`:** sengaja dipertahankan karena diuji oleh test regresi `Tahap D` (`showCapturedRaw & resetCaptureStage menghentikan rekaman aktif karena global window.name`). Dapat diperbaiki pada task terpisah bila disetujui.
4. **Deteksi `enumerateDevices()` sebelum izin pertama di Safari:** di beberapa versi Safari/Chrome, label/jumlah perangkat bisa terbatas sebelum izin diberikan; karena itulah `detectMultipleCameras()` dipanggil **setelah** `getUserMedia()` berhasil.

---

## 8. Daftar Pengujian Manual Android (Chrome, HTTPS)

1. Buka URL acara Staging HTTPS (`/e/<slug>`) → `Kirim kenangan` → `Mulai` → pilih bingkai → `Lanjut foto`.
2. Ketuk **Buka kamera** → izinkan akses → pastikan **Kamera depan aktif** dan preview bercermin.
3. Ketuk **Kamera belakang** → pastikan indikator berubah menjadi **Kamera belakang aktif**, preview **tidak** bercermin, dan kamera depan berhenti.
4. Ambil foto dari kamera belakang → pastikan orientasi foto benar (tidak terbalik) dan bingkai `4:5` tepat.
5. Ketuk **Lanjut ucapan** → rekam suara 5–10 detik → berhenti → pastikan status menampilkan **`Rekaman siap diputar (WEBM)`** dan audio dapat diputar ulang dengan jelas.
6. Uji **Kirim kenangan** → pastikan berhasil tampil di Album Digital dan audio dapat diputar kembali.
7. Uji **tolak izin kamera** → pastikan pesan error Bahasa Indonesia muncul dan tombol **Unggah foto** tetap berfungsi.

---

## 9. Daftar Pengujian Manual iPhone (Safari iOS, HTTPS)

1. Buka URL acara Staging HTTPS (`/e/<slug>`) di Safari → ikuti alur sampai **Foto kenangan**.
2. Ketuk **Buka kamera** → izinkan akses → pastikan **Kamera depan aktif** dan bingkai `4:5` tepat di atas video.
3. Ketuk **Kamera belakang** → pastikan berpindah mulus tanpa layar hitam/freeze dan foto jepretan tidak terbalik.
4. Ketuk **Lanjut ucapan** → rekam suara 5–10 detik → berhenti → pastikan status menampilkan **`Rekaman siap diputar (M4A)`** (atau format yang didukung versi iOS terkait) dan dapat diputar ulang langsung di Safari.
5. Uji **Kirim kenangan** → pastikan `submit-memory` menerima file audio (`detectMediaMimeFromBytes` lulus) dan audio dapat diputar dari Album Digital di iPhone maupun desktop.
6. Uji keluar dari halaman Capture saat kamera aktif → pastikan indikator hijau kamera iOS mati.

---

## 10. Konfirmasi Keamanan

- **Database, migration, `db push`:** **TIDAK diubah.**
- **RLS policies:** **TIDAK diubah.**
- **Storage bucket `digitalk-media` & policies:** **TIDAK diubah.**
- **Auth settings & MFA `aal2`:** **TIDAK diubah.**
- **Secrets (`ALLOWED_ORIGINS`, dll.):** **TIDAK diubah.**
- **Deployment (Edge Functions / Vercel):** **TIDAK dilakukan.**
- **Supabase Production (`<PROD_PROJECT_REF>`):** **TIDAK disentuh.**

*(Berhenti di sini sesuai instruksi. Tidak melanjutkan ke Phase 3 maupun Production deployment.)*
