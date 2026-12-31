# DESIGN.md: digitalk by momentalk (Steep Editorial + Brand Palette)

> Design Read: Reading this as a digital wedding guestbook web app for wedding guests and event hosts, in a warm-paper editorial spread style (Steep layout, typography, spacing, and component system mapped strictly onto the digitalk by momentalk brand palette), dial `ENERGY 2 / RHYTHM 3 / MOTION 1`.

---

## 1. Dials & Identity Decisions (R-31 / R-37)

| Dial | Value | Reason |
|---|---|---|
| **ENERGY** | `2` (Balanced) | Celebratory wedding keepsake with magazine-spread calm: bold serif scale and crisp ink pills without loud marketing hype. |
| **RHYTHM** | `3` (Asymmetric, varied) | Home pairs an editorial hero collage with an asymmetric featured-panel + hairline list section (`#how`); Capture uses a stage-plus-form split; Album uses a responsive editorial gallery; Admin uses flat stat strip + moderation list + settings stack. |
| **MOTION** | `1` (Calm) | Subtle hover/press feedback, view fade-in, and active audio waveform only while recording; all non-essential motion stops under `prefers-reduced-motion: reduce`. |

- **Identity motif:** Warm cream paper canvas, weight-`400` serif display headlines with italic focal words, flat `24px` sand/paper containers, and `9999px` solid-ink pill actions paired with ghost-ink pills.
- **One deliberate accent:** Brand gold (`--gold-strong` `#875f24` for accessible text/focus, `--gold` `#9a7031` for decorative strokes/icons) reserved for focus indicators, active frame selection, and restrained metadata highlights, while primary actions use deep brand `--ink` (`#382925`) following Steep's dark-lozenge CTA discipline.

---

## 2. Color Palette (Locked to digitalk by momentalk Brand)

All colors from Steep's monochrome/peach system are **remapped strictly** to the existing brand tokens of `digitalk by momentalk`. No blue, purple, cool gray, or Steep `#fbe1d1`/`#17191c` literals are introduced.

### Brand Core & Surface Mapping

| Steep Role | Brand Token | Hex | Measured Contrast | Usage |
|---|---|---|---|---|
| Canvas (`#ffffff`) | `--cream` | `#f7f1e8` | Base | Default page canvas (warm paper ground). |
| Elevated White / Card (`#ffffff`) | `--paper` | `#fffdf9` | Base | Primary cards, form inputs, floating artifacts, dialogs, alternating band contrast. |
| Card Mist (`#f2f2f3`) | `--sand` | `#eadfce` | Base | Rare editorial highlight card (max 1 prominent accent card per page), stat tiles, privacy notice, subtle nested wells. |
| Fog White (`#fafafb`) | `--paper-soft` | `#fbf7f0` | Base | Quiet secondary section band (subtle warmth step between `--cream` and `--paper`). |
| Hairline Border (`#ececec`) | `--line` | `#e4d5c0` | `1.42:1` on paper | Subtle structural dividers, card hairlines (decorative only, never text). |
| Input Boundary | `--input-border` | `#92785f` | `4.07:1` on paper | Form input borders and ghost outlines (passes WCAG 3:1 UI boundary). |
| Ink Black (`#17191c`) | `--ink` | `#382925` | `12.37:1` on cream, `13.67:1` on paper, `10.55:1` on sand | Headlines, body text, filled primary pill buttons, nav active emphasis, dark toast fill. |
| Slate Gray (`#777b86`) | `--muted` | `#635245` | `6.62:1` on cream, `7.32:1` on paper, `5.65:1` on sand | Secondary body, helper hints, metadata, footer copy, inactive nav links. |
| Accent (Brand Gold) | `--gold-strong` | `#875f24` | `5.06:1` on cream, `5.60:1` on paper | Accessible accent text, selected frame ring, active indicator, link hover cue. |
| Accent (Decorative Gold) | `--gold` | `#9a7031` | `3.95:1` on cream, `4.36:1` on paper | Focus ring, audio waveform bars, large decorative borders/icons (`>= 3:1` only, never small body text). |
| Outline Secondary | `--gold2` | `#9b7952` | `3.56:1` on cream | Secondary decorative borders (not used for text). |
| Error / Destructive | `--danger` / `--danger-bg` | `#923a31` / `#fdf1ef` | `6.62:1` pair, `7.20:1` paper on danger | Validation errors, destructive buttons, rejected status badge. |
| Success | `--success` / `--success-bg` | `#2f6844` / `#eef7f1` | `6.03:1` pair | Success banners, approved status badge. |

**Contrast lock (R-25):** Never use `--gold` (`#9a7031`) or `--gold2` (`#9b7952`) for normal body text (`< 18px`). Use `--ink`, `--muted`, or `--gold-strong`.

---

## 3. Typography (Steep Scale via Open-Source Substitutes)

- **Display / Headings (`--serif`):** `'Source Serif 4', Georgia, serif` (weight `400` regular and italic only). Chosen explicitly because Steep specifies `Signifier` weight `400` and recommends `Source Serif 4` as the open-source substitute. Never use `600`/`700` bold on `--serif`; weight `400` whispering authority is the signature.
- **Body / UI / Nav (`--sans`):** `'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif` (weights `400`, `450`, `500`, `600` variable/loaded). Chosen explicitly because Steep specifies `Söhne` with half-step weights (`430/450/480`) and recommends `Inter` as the open-source substitute (documented per R-06).
- **Scale (rem-based, unitless line-height, em tracking):**
  - Display (`h1` home): `clamp(2.5rem, 6.2vw, 4.75rem)` (`40px` to `76px`), weight `400`, line-height `1.08`, tracking `-0.025em`
  - Subhero / Section Heading (`h1` subviews, `h2` home): `clamp(1.875rem, 3.8vw, 3rem)` (`30px` to `48px`), weight `400`, line-height `1.15`, tracking `-0.015em`
  - Panel Heading (`h2` panels/dialog): `1.5rem` (`24px`), weight `400`, line-height `1.25`, tracking `-0.01em`
  - Feature / Card Title (`h3`): `1.25rem` (`20px`), weight `500` (`--sans`) or `400` (`--serif`), line-height `1.25`
  - Lead / Subhead: `1.125rem` (`18px`), weight `400`, line-height `1.45`
  - Body: `0.9375rem` (`15px`) to `1rem` (`16px`), weight `400`, line-height `1.55`, measure capped `60–75ch`
  - Inputs on mobile (`<= 850px`): `16px` minimum (prevents iOS Safari auto-zoom)
  - Typographic Category Label (replaces uppercase wide-tracked eyebrow): `0.875rem` (`14px`), weight `400`, natural case, `--muted`, tracking `0`, no background/border/dot (per Steep + R-06 + R-09)
  - Numeric counters, timers, stats: `font-variant-numeric: tabular-nums`

---

## 4. Spacing, Shape & Elevation

- **Base unit:** `4px` (`4, 8, 12, 16, 20, 24, 28, 32, 40, 48, 64, 80px`).
- **Page max-width:** `1200px` centered.
- **Border Radius Hierarchy (R-11: deliberate variation):**
  - Content cards & panels: `24px` (`--radius-card`)
  - Elevated floating artifacts: `20px` (`--radius-artifact`)
  - Inputs, textareas, selects, small cards, banners: `16px` (`--radius-input`)
  - Photos inside cards / frame thumbs: `12px` (`--radius-media`)
  - Buttons & primary action pills: `9999px` (`--radius-pill`)
  - Hero couple photo frame (arch motif kept for brand + E2E): `999px 999px 24px 24px`
- **Elevation (R-12: flat by default, shadow earned only by floating layers):**
  - Standard panels, cards, accent sand cards, stat tiles: **no drop shadow** (separated by surface tone and `1px` `--line` hairline where needed).
  - Floating artifacts (hero preview/polaroid, success polaroid): `--shadow-artifact`: `0 0 0 1px rgba(56, 41, 37, 0.06), 0 20px 25px -5px rgba(56, 41, 37, 0.09), 0 8px 10px -6px rgba(56, 41, 37, 0.06)`.
  - Dialog / toast overlays: `--shadow-overlay`: `0 0 0 1px rgba(56, 41, 37, 0.06), 0 10px 36px rgba(56, 41, 37, 0.16)`.

---

## 5. Components & Layout Rules

- **Topbar:** Transparent background, no border, no shadow. Brand mark + wordmark left, quiet text nav links right (`44px` min tap target on mobile), single bordered pill for `Kelola Album`. Mode status badge stays plain and quiet (real runtime state, no pulsing dot).
- **Primary & Secondary Actions (Steep matched pair):**
  - Filled pill: `background: var(--ink)`, `color: var(--paper)`, `border: 1px solid var(--ink)`, `border-radius: 9999px`, `min-height: 44px`, `padding: 0 22px`.
  - Ghost pill: `background: transparent`, `color: var(--ink)`, `border: 1px solid var(--ink)`, `border-radius: 9999px`, `min-height: 44px`, `padding: 0 22px`.
  - Danger pill: `background: var(--danger)`, `color: var(--paper)`, `border: 1px solid var(--danger)`.
  - No decorative arrows on CTA buttons (R-08). Keep `← Kembali` / `← Lihat halaman` where directional navigation clarifies returning home.
- **#home (Revisi v2, detail lengkap di Bagian 7):** Hero menggunakan komposisi **berlapis (layered)** dengan foto/ilustrasi pasangan di belakang teks (`.hero-art` sebagai layer latar, `.hero-copy` di layer depan). Saat foto sampul aktif (`.has-photo`), gunakan *gradient scrim* hangat berbasis `--ink` agar teks terang (`--paper`/`--cream`) dan pasangan tombol pill tetap memenuhi WCAG AA. Saat belum ada foto (fallback ilustrasi), teks tetap `--ink` di atas wash `--cream`. Tidak menyalin elemen countdown, script "Save The Date", "Simpan Tanggal", atau tombol musik dari referensi luar.
- **#how:** Asymmetric 2-column editorial band (R-05, R-14): left side is the single rare `--sand` editorial callout card (`24px` radius, flat, zero shadow) with brand promise + direct action button; right side is a clean flat list separated by `1px` `--line` hairlines (zero icon circles, zero nested boxes, zero sparkle glyphs).
- **#capture, #album, #success, #admin:** Flat editorial subhero (no heavy gradient banner), `24px` flat `--paper` panels separated by whitespace, `16px` crisp inputs, real empty/loading/error states naming cause and next action.

---

## 6. Anti-Slop Filter Guardrails

- **R-02:** Zero em dash (`—`) characters anywhere in HTML/JS UI text.
- **R-03:** Zero horizontal overflow from `320px` to `1280px+`; `>= 44px` tap targets on interactive controls.
- **R-04 / R-22:** Zero sparkle/generic glyphs (`✧`, `✦`, `▣`) as feature icons; keep only real wedding couple illustration/cover photo and momentalk brand logo.
- **R-05 / R-14:** No identical 3-card "How It Works" template; asymmetric editorial spread instead.
- **R-06 / R-09:** No wide-tracked uppercase eyebrow pill above H1; natural-case quiet typographic labels only.
- **R-12:** Flat cards by default; shadow only on floating artifacts, dialogs, and toasts.
- **R-16:** Natural, specific Indonesian/brand-blended copy; no empty AI buzzwords.
- **R-25 / R-32 / R-39 / R-40:** Measured WCAG AA contrast, `:focus-visible`, `cursor: pointer`, reduced motion respected, `fetchpriority="high"` and dimensions on hero media.

---

## 7. Revisi Desain: Hero Foto Pasangan di Belakang Teks (Status: Menunggu Persetujuan)

> Cakupan revisi: **hanya** bagian Hero pada `#view-home` (`.hero`). Header/topbar, `#how`, `#view-capture`, `#view-album`, `#view-success`, `#view-admin`, `#confirm-dialog`, `#toast`, fungsi backend/database, dependency, dan framework **tidak diubah**.

### 7.1 Referensi Gambar yang Digunakan

1. **Gambar 1 (`media_1798008422073_26794139.jpg`):** Digunakan **hanya** sebagai referensi komposisi lapisan (*layering*): foto pasangan memenuhi belakang area hero dengan gradasi gelap hangat (*scrim*) naik dari bawah agar teks di depan tetap terbaca jelas sementara wajah pasangan tetap terang dan utuh di bagian atas. Elemen lain pada gambar ini (tulisan kaligrafi "Save The Date", 4 kotak countdown, tombol "Simpan Tanggal", tombol ikon musik) **bukan** bagian dari Digitalk dan **tidak** diadopsi.
2. **Gambar 2 (`media_1798008568779_5eda1186.png`):** Acuan **persis** konten teks yang wajib tampil di depan gambar:
   - Label kategori: `Digital wedding keepsake` (`.label-tag`)
   - Judul utama: `The Wedding of` + *`Syafiq & Hafsah`* (`#home-title` / `#hero-couple`, dinamis dari data acara)
   - Tanggal opsional jika diisi: `#hero-date`
   - Lead copy: `Every moment has a story, every guest has a word.` (`#hero-message`)
   - Tombol aksi berpasangan: `Kirim kenangan` (filled pill) & `Lihat album` (ghost pill)
   - Catatan bantu: `Ambil foto berbingkai khusus acara dan tinggalkan ucapan untuk disimpan dalam satu album bersama.` (`.hero-note`)

### 7.2 Perbandingan Desain Lama vs Revisi Terbaru

| Aspek | Desain Lama (Side-by-Side) | Revisi Terbaru (Layered Background) | Status |
|---|---|---|---|
| **Layout** | Grid 2 kolom berdampingan (`.hero-copy` kiri, `.hero-art` kanan); di mobile ditumpuk atas-bawah | Satu kontainer hero berlapis (`position: relative; border-radius: 24px; overflow: hidden`): `#hero-art` mengisi latar belakang penuh (`inset: 0`), `.hero-copy` duduk di atas (`z-index: 2`) di bagian bawah-kiri (desktop) / bawah-tengah atau bawah-kiri (HP) | **Berubah** |
| **Warna & Kontras** | Teks gelap `--ink` (`#382925`) & `--muted` (`#635245`) di atas kanvas `--cream` (`#f7f1e8`) | **Mode `.has-photo`:** teks terang `--paper` (`#fffdf9`) & `--cream` (`#f7f1e8`) di atas *scrim* hangat berbasis `--ink`. **Mode fallback ilustrasi:** tetap teks gelap `--ink` & `--muted` di atas *scrim* `--cream` agar ilustrasi multiply tetap alami | **Berubah (hanya `.has-photo`)** |
| **Tipografi** | `Source Serif 4` weight `400` + *italic* `#hero-couple`, `Inter` untuk `.label-tag`, `.lead`, `.hero-note`, tombol | Sama persis. Tidak mengganti font, tidak memakai script "Save The Date", tetap tanpa em dash dan tanpa uppercase ber-tracking lebar | **Dipertahankan** |
| **Komponen & Copy** | `.label-tag`, `#home-title`, `#hero-couple`, `#hero-date`, `#hero-message`, 2 tombol pill, `.hero-note`, `#hero-photo-frame`, `#hero-cover-img`, `#hero-fallback-img` | Semua elemen & copy sama persis (sesuai Gambar 2). Hanya gaya tombol pill di atas foto gelap dibalik: primer diisi `--paper` (teks `--ink`), sekunder ghost `--paper` (border `1px solid rgba(255,253,249,0.85)`, teks `--paper`, latar transparan/scrim tipis) | **Dipertahankan + penyesuaian kontras CTA** |
| **Spacing & Proporsi** | `padding: 48px 0 64px`, gap kolom `48px` | Hero punya tinggi terkendali responsif tanpa `100vh` (per `antislop-layoutmobile`): desktop `min-height: 540px` (atau `clamp(480px, 68dvh, 640px)`), mobile `min-height: 520px` (atau `clamp(480px, 78dvh, 600px)`), ruang atas dijaga kosong agar wajah pasangan tidak tertutup teks (`padding-top: clamp(180px, 34%, 280px)` atau `justify-content: flex-end`), `padding` bawah & samping nyaman (`24px` HP, `48px` desktop) | **Berubah** |
| **Interaksi & Gerak** | Hover/active pada tombol pill, `prefers-reduced-motion` | Sama persis. Tanpa parallax, tanpa animasi zoom berulang, tanpa efek kaca berat (`R-10`, `R-19`) | **Dipertahankan** |

### 7.3 Aturan Desain Terbaru (Wajib Saat Implementasi)

1. **Tumpukan Layer (`z-index`):**
   - Layer 0: `#hero-art` (`position: absolute; inset: 0; z-index: 0; overflow: hidden`) menampilkan `#hero-cover-img` (`.has-photo`) atau `#hero-fallback-img` (fallback).
   - Layer 1: Pseudo-element `::after` sebagai *gradient scrim* (`pointer-events: none; z-index: 1`).
   - Layer 2: `.hero-copy` (`position: relative; z-index: 2`).
2. **Scrim Terukur (WCAG AA `>= 4.5:1`, dihitung terhadap foto putih murni `#ffffff` terburuk):**
   - Mode **`.has-photo`** (teks `--paper` `#fffdf9` / `--cream` `#f7f1e8`):
     - `rgba(56, 41, 37, 0.70)` menghasilkan **`5.23:1`** (`--paper`) dan **`4.73:1`** (`--cream`).
     - `rgba(56, 41, 37, 0.82)` menghasilkan **`7.64:1`** (`--paper`) dan **`6.91:1`** (`--cream`).
     - Arah gradasi: di **HP** vertikal dari bawah `rgba(56, 41, 37, 0.84) 0%` → `rgba(56, 41, 37, 0.72) 48%` → `rgba(56, 41, 37, 0.10) 100%` (menjaga wajah di atas tetap terang). Di **desktop**, kombinasikan scrim bawah-ke-atas dengan scrim lembut kiri-ke-kanan agar seluruh teks kiri (`Digital wedding keepsake` s.d. `.hero-note`) duduk di area minimal opacity `0.70`, sementara wajah pasangan tetap jelas di sisi kanan/atas.
   - Mode **fallback ilustrasi (`#hero-fallback-img`)**:
     - Tetap terang mengikuti brand `--cream` (`#f7f1e8`) / `--paper-soft` (`#fbf7f0`), dengan *scrim* `--cream` (`rgba(247, 241, 232, 0.90)` di area teks → `transparan` ke arah ilustrasi) sehingga kontras `--ink` tetap `>= 9.89:1` bahkan di titik tergelap.
3. **Fokus Subjek Foto:**
   - Pertahankan `object-fit: cover`, `object-position: center 20%`, dan `mix-blend-mode: normal` pada `#hero-cover-img` agar kepala/wajah pasangan tidak terpotong di HP maupun desktop.
   - Pertahankan `fetchpriority="high"` dan atribut `width`/`height` pada media hero (`R-40`).
4. **Tombol Pill di Atas Foto (`.has-photo`):**
   - Tombol primer (`Kirim kenangan`): latar `--paper` (`#fffdf9`), teks `--ink` (`#382925`), border `--paper` (kontras **`13.67:1`**).
   - Tombol sekunder (`Lihat album`): latar `rgba(56, 41, 37, 0.25)` atau transparan di atas scrim `>= 0.72`, border `1px solid var(--paper)`, teks `--paper` (`#fffdf9`), `min-height: 44px`.
   - Focus ring pada mode `.has-photo`: gunakan `outline: 2px solid var(--paper); outline-offset: 2px` agar tetap kontras di atas scrim gelap (`--gold-strong` gelap akan tenggelam di atas `--ink`).
5. **Responsivitas HP & Desktop (`R-03`):**
   - Pada HP (`320px–560px`): hero tetap satu kartu rounded `24px` (atau `20px` di layar kecil) dengan wajah pasangan terlihat di separuh atas dan blok teks tertata rapi di separuh bawah tanpa horizontal overflow dan tanpa teks keluar batas; ukuran tombol tetap `>= 44px`.
   - Pada tablet/desktop (`>= 900px`): `.hero-copy` dibatasi lebar nyaman (`max-width: 560px` / ~`55ch`) di sisi kiri bawah, memberi ruang visual yang lapang bagi foto pasangan di kanan dan atas.

### 7.4 Komponen & Tes yang Terdampak

- **HTML ([digitalk_by_momentalk/index.html](digitalk_by_momentalk/index.html)):** tidak wajib mengubah ID atau urutan teks; cukup memastikan struktur `#view-home .hero` mendukung layer latar (kemungkinan tanpa perubahan HTML sama sekali karena `.hero`, `.hero-copy`, dan `#hero-art` sudah terpisah rapi!).
- **CSS ([digitalk_by_momentalk/styles.css](digitalk_by_momentalk/styles.css)):** aturan `.hero`, `.hero::after` (scrim), `.hero-copy`, `.hero-art`, `.hero-art.has-photo`, `.hero-photo-frame`, `.hero-cover-photo`, `.couple-illustration`, dan variasi kontras `.hero.has-photo` (atau selector `:has(.hero-art.has-photo)` dengan fallback class agar aman lintas browser!).
- **JS ([digitalk_by_momentalk/js/app.js](digitalk_by_momentalk/js/app.js)):** minimal atau tanpa perubahan. Jika tidak ingin bergantung pada `:has()`, cukup sinkronkan class `has-photo` juga pada elemen `.hero` saat `renderHeroCover()` berjalan (tanpa mengubah logika backend/database).
- **Perhatian Kontrak Tes E2E ([tests/e2e/digitalk.spec.js](tests/e2e/digitalk.spec.js#L408-L426)):**
  - Tes saat ini memeriksa `parseFloat(borderTopLeftRadius) > 100` pada `#hero-photo-frame` (motif lengkung/arch versi lama).
  - Saat `#hero-photo-frame` menjadi latar penuh persegi-rounded (`24px`) di belakang teks, assertion `> 100` tersebut akan bentrok.
  - **Pilihan untuk disetujui user sebelum implementasi:**
    1. *(Direkomendasikan)* Jadikan `#hero-photo-frame` full-bleed rounded `24px` sesuai Gambar 1 (paling bersih & modern di belakang teks), lalu perbarui 1 baris ekspektasi radius pada tes E2E tersebut; **atau**
    2. Pertahankan `border-radius: 999px 999px 24px 24px` hanya pada `#hero-photo-frame` di dalam `.hero` (sehingga tes lama tetap lulus tanpa diubah, namun sudut atas foto melengkung arch bukan penuh seperti Gambar 1).
