# Phase 2 — Final Regression Verification Report

Tanggal: 24 Desember 2026
Lingkup: **Verifikasi murni tanpa mengubah source code aplikasi**, database, migration, `db push`, Supabase Staging/Production, Storage, RLS, Auth, MFA, Secrets, maupun deployment.

---

## Ringkasan Eksekutif

Status akhir: **`PASS` (seluruh verifikasi otomatis lokal lulus dalam 1 full run bersih).**

- **JavaScript syntax checks (`5 / 5`):** **`PASS`** (`config.js`, `js/app.js`, `js/frames.js`, `js/upload.js`, `js/zip.js`).
- **Unit tests (`29 / 29`):** **`PASS`** (`~999ms`, `0` gagal, `0` skipped).
- **Full Playwright E2E single run (`34 / 34`):** **`PASS`** (`2.6m`, `0` gagal, `0` skipped):
  - **Desktop Chromium (`1280×720`):** **`17 / 17 PASS`**
  - **Mobile Chromium (`390×844`):** **`17 / 17 PASS`**
- **Uji perangkat fisik Android & iPhone:** **`NOT VERIFIED`** *(belum diuji pada hardware HP nyata via HTTPS).*

---

## 1. File yang Diperiksa

- [app.js](../../../digitalk_by_momentalk/js/app.js) — `openCameraStream()`, `detectMultipleCameras()`, `updateCameraStatusUI()`, `stopCamera()`, `stopAudioStream()`, `recorder.onerror`, `recorder.onstop`, `uploadToSignedStorage()`.
- [upload.js](../../../digitalk_by_momentalk/js/upload.js) — `AUDIO_MIME_CANDIDATES`, `ALLOWED_AUDIO_MIMES`, `chooseSupportedAudioMime()`, `normalizeRecordedAudioMime()`, `audioMimeToExtension()`, `describeCameraError()`.
- [index.html](../../../digitalk_by_momentalk/index.html) — `#camera-active-label`, `#switch-camera`, dan struktur `#view-capture`.
- [digitalk.test.mjs](../../../tests/digitalk.test.mjs) — `29` unit tests (termasuk kontrak statis & helper Phase 2).
- [digitalk.spec.js](../../../tests/e2e/digitalk.spec.js) — `34` E2E tests (`17` desktop + `17` mobile, dengan pagar keamanan `attachSafetyGuards`).
- [media.ts](../../../supabase/functions/_shared/media.ts), [create-guest-upload/index.ts](../../../supabase/functions/create-guest-upload/index.ts), dan [submit-memory/index.ts](../../../supabase/functions/submit-memory/index.ts) — keselarasan MIME & ekstensi backend.

---

## 2. Hasil Seluruh Unit Tests (`29 / 29 PASS`)

Perintah:
```powershell
node --check digitalk_by_momentalk/config.js; node --check digitalk_by_momentalk/js/app.js; node --check digitalk_by_momentalk/js/frames.js; node --check digitalk_by_momentalk/js/upload.js; node --check digitalk_by_momentalk/js/zip.js; node --test tests/digitalk.test.mjs
```

- `tests`: `29`
- `pass`: **`29`**
- `fail`: `0`
- `skipped / cancelled / todo`: `0`
- `duration_ms`: `998.77`

*(Catatan kosmetik: peringatan `[MODULE_TYPELESS_PACKAGE_JSON]` pada `_shared/media.ts` tidak memengaruhi hasil pengujian.)*

---

## 3. Hasil Full Playwright E2E Run (`34 / 34 PASS`)

Perintah tunggal:
```powershell
npx playwright test --reporter=list
```

- `duration`: **`2.6m`** (`exit code 0`)
- **`desktop-chromium`:** **`17 / 17 PASS`**
- **`mobile-chromium`:** **`17 / 17 PASS`**
- **Daftar test gagal:** **`0` (tidak ada kegagalan).**

Ringkasan cakupan per kelompok test (masing-masing lulus di desktop & mobile):
1. Homepage, aset HTTP 200, dan route `/e/:slug` (`#1–2`, `#3`) — **PASS**.
2. Zero `pageerror`, navigasi utama, dan 2-step mobile Capture (`#4`, `#5`) — **PASS**.
3. Responsif `320/375/390/430/desktop` tanpa horizontal overflow (`#6–7`) — **PASS**.
4. Config mengarah ke Staging bukan Production (`#8`) — **PASS**.
5. `Tahap D` (`window.name` bug reproduction) — **PASS**.
6. Hero cover photo upload, persist, arch, hapus, dan isolasi multi-event — **PASS**.
7. Frame upload standardization (`PNG 4:5` transparan) & isolasi multi-event — **PASS**.
8. Tablet Hero padding (`768×1024`) & penghapusan Hero Frame Overlay — **PASS**.
9. Event Frame Position & Zoom Editor (`sliders`, `drag`, `reset`, `edit-only`, `Capture overlay`, isolasi) — **PASS**.
10. URL acara (`?event=...`) menyembunyikan `Kelola Album` & `#mode-badge` dan memblokir Admin — **PASS**.
11. Mobile Capture memisahkan Foto kenangan & Ucapan menjadi 2 langkah (wajib foto dulu) — **PASS**.
12. **Phase 2: camera switching (`user ↔ environment`), track cleanup, single-camera hide, dan error handling** — **PASS** (`desktop: 3.6s`, `mobile: 3.7s`).

---

## 4. Konsistensi Audio MIME End-to-End

Tabel berikut membedakan secara tegas antara format yang **benar-benar diminta/dihasilkan `MediaRecorder`** di aplikasi versus format yang **hanya diterima/dinormalisasi** oleh lapisan backend & Storage:

| Kategori | MIME String | `Blob.type` (`normalizeRecordedAudioMime`) | Ekstensi File (`audioMimeToExtension` ↔ `media.mimeToExtension`) | `contentType` Upload | Diterima `create-guest-upload` / `submit-memory`? | Diizinkan Bucket `digitalk-media`? |
|---|---|---|---|---|---|---|
| **Dihasilkan `MediaRecorder` (Android Chrome / Desktop)** | `audio/webm;codecs=opus` | `audio/webm` | `.webm` | `audio/webm` | Ya (`ALLOWED_AUDIO_MIMES`) | Ya |
| **Dihasilkan `MediaRecorder` (iOS Safari)** | `audio/mp4;codecs=mp4a.40.2` | `audio/mp4` | `.m4a` | `audio/mp4` | Ya (`ALLOWED_AUDIO_MIMES`) | Ya |
| **Dihasilkan `MediaRecorder` (fallback kandidat)** | `audio/mp4` | `audio/mp4` | `.m4a` | `audio/mp4` | Ya (`ALLOWED_AUDIO_MIMES`) | Ya |
| **Dihasilkan `MediaRecorder` (fallback kandidat)** | `audio/webm` | `audio/webm` | `.webm` | `audio/webm` | Ya (`ALLOWED_AUDIO_MIMES`) | Ya |
| **Alias normalisasi frontend saja** *(bila browser mengeluarkan string non-kanonik)* | `audio/x-m4a`, `audio/m4a`, `video/mp4` | `audio/mp4` | `.m4a` | `audio/mp4` | Ya (sebagai `audio/mp4`) | Ya (sebagai `audio/mp4`) |
| **Alias normalisasi frontend saja** | `video/webm` | `audio/webm` | `.webm` | `audio/webm` | Ya (sebagai `audio/webm`) | Ya (sebagai `audio/webm`) |
| **Alias normalisasi frontend saja** | `audio/mp3` | `audio/mpeg` | `.mp3` | `audio/mpeg` | Ya (sebagai `audio/mpeg`) | Ya (sebagai `audio/mpeg`) |
| **Diterima sistem saja** *(tidak diminta di `AUDIO_MIME_CANDIDATES`)* | `audio/mpeg` | `audio/mpeg` | `.mp3` | `audio/mpeg` | Ya | Ya |
| **Diterima sistem saja** *(tidak diminta di `AUDIO_MIME_CANDIDATES`)* | `audio/ogg` | `audio/ogg` | `.ogg` | `audio/ogg` | Ya | Ya |

- **Keselarasan kode:** `app.js:1427-1428` menormalisasi `recorder.mimeType` (fallback `preferredMime`), membuat `Blob` dengan `type: actualMime`, lalu `app.js:1606-1617` mengirim `audio_mime` kanonik yang **identik** dengan `contentType` pada `uploadToSignedStorage()` dan dengan `mimeToExtension()` pada `create-guest-upload/index.ts:136`.
- **Verifikasi biner server:** `submit-memory/index.ts:199` tetap memeriksa magic bytes nyata lewat `detectMediaMimeFromBytes()` sebelum menyimpan ke database.

---

## 5. Konfirmasi Tidak Ada Perubahan

- **Source code aplikasi (`digitalk_by_momentalk/`, `supabase/functions/`, `tests/`):** **TIDAK diubah** selama verification ini.
- **Database, migration, `db push`:** **TIDAK diubah / dijalankan.**
- **Supabase Production (`<PROD_PROJECT_REF>`):** **TIDAK disentuh.**
- **Supabase Staging (`<STAGING_PROJECT_REF>`):** hanya dibaca read-only oleh E2E guard (`get-public-gallery`); **0** upload data pengujian atau mutasi.
- **Storage, RLS, Auth, MFA, Secrets, deployment:** **TIDAK diubah.**

---

## 6. Checklist Pengujian Perangkat Fisik (Belum Terverifikasi / `NOT VERIFIED`)

*(Wajib dilakukan lewat URL **HTTPS** agar browser HP mengizinkan `getUserMedia` untuk kamera & mikrofon.)*

### Android (Chrome)
- [ ] Buka `/e/<slug>` (HTTPS) → `Kirim kenangan` → `Mulai` → pilih bingkai carousel → `Lanjut foto`.
- [ ] Ketuk **Buka kamera** → pastikan indikator `Kamera depan aktif` dan preview bercermin.
- [ ] Ketuk **Kamera belakang** → pastikan indikator berubah menjadi `Kamera belakang aktif` dan preview **tidak** bercermin.
- [ ] Ambil foto dari kamera belakang → pastikan hasil tidak terbalik dan bingkai `4:5` tepat.
- [ ] Ketuk **Lanjut ucapan** → rekam suara 5–10 detik → pastikan muncul `Rekaman siap diputar (WEBM)` dan bisa diputar ulang.
- [ ] Kirim kenangan → pastikan muncul di Album Digital dan audio dapat diputar.
- [ ] Tolak izin kamera → pastikan pesan error Bahasa Indonesia muncul dan **Unggah foto** tetap berfungsi.

### iPhone (Safari iOS)
- [ ] Buka `/e/<slug>` (HTTPS) di Safari → ikuti alur sampai **Foto kenangan**.
- [ ] Ketuk **Buka kamera** → pastikan `Kamera depan aktif` dan overlay bingkai `4:5` tepat.
- [ ] Ketuk **Kamera belakang** → pastikan berpindah mulus tanpa layar hitam dan hasil jepretan tidak terbalik.
- [ ] Ketuk **Lanjut ucapan** → rekam suara 5–10 detik → pastikan muncul `Rekaman siap diputar (M4A)` dan bisa diputar ulang di Safari.
- [ ] Kirim kenangan → pastikan `submit-memory` menerima file audio dan audio dapat diputar baik di iPhone maupun desktop.
- [ ] Tinggalkan halaman Capture saat kamera aktif → pastikan indikator hijau kamera iOS mati.

*(Berhenti di sini sesuai instruksi. Tidak ada perubahan kode maupun deployment yang dilakukan.)*
