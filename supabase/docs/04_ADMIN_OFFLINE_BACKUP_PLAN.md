# Rencana Ekspor Cadangan Offline Admin — **digitalk by momentalk**

**Status:** **RENCANA (BELUM DIIMPLEMENTASIKAN PENUH & BELUM DIUJI)**.

## Latar Belakang
Setelah masa simpan 1 bulan sejak acara diarsipkan (`completed_at`), penghapus otomatis membersihkan seluruh media pelanggan (`memories`, foto, pesan suara, bingkai acara, dan cover media) serta menganonimisasi catatan acara menjadi arsip minimal. Sebelum batas 1 bulan berakhir, admin Momentalk perlu menyimpan salinan lengkap acara secara offline (tanpa layanan backup pihak ketiga permanen).

## Kondisi Saat Ini
- Tombol **Unduh album (.zip)** untuk tamu/pasangan/admin sudah tersedia di frontend menggunakan `DigitalkZip` (foto berbingkai saja).
- Action `export_event` pada `admin-manage` menghasilkan file JSON berisi informasi acara, metadata kenangan (dengan paginasi 1000 baris), serta signed URL sementara (berlaku 300 detik) untuk foto dan pesan suara.

## Rancangan Paket Cadangan Offline Admin (Tahap Berikutnya)
1. **Format Keluaran:** Satu file arsip `digitalk-full-backup-<slug>-<YYYY-MM-DD>.zip` yang diunduh langsung ke perangkat admin.
2. **Isi Arsip:**
   - `event.json` — informasi acara lengkap.
   - `memories.json` — daftar metadata seluruh kenangan (nama tamu, ucapan, waktu kirim, status moderasi, bingkai, nama file foto & audio).
   - `photos/<urutan>-<nama>-<id>.jpg` — seluruh file foto berbingkai (termasuk yang berstatus disembunyikan agar cadangan lengkap).
   - `audio/<urutan>-<nama>-<id>.<ext>` — seluruh file pesan suara yang ada (`.webm` / `.m4a` / `.mp3` / `.ogg`).
3. **Alur Teknis Tanpa Pihak Ketiga:**
   - Admin (sudah login `aal2`) memanggil `export_event` per halaman (atau menyegarkan signed URL tiap batch agar tidak kedaluwarsa saat acara sangat besar).
   - Browser admin mengunduh foto dan pesan suara secara bertahap (batch konkuren kecil), memvalidasi `failedCount === 0`, lalu mengemas seluruh blob + JSON memakai `DigitalkZip.buildZipBytes()` langsung di perangkat admin.
4. **Pengujian Wajib Sebelum Diklaim Selesai:**
   - Uji arsip berisi 0 kenangan, kenangan foto saja, foto + berbagai format pesan suara, kenangan berstatus disembunyikan (`rejected`), dan kegagalan jaringan di tengah unduhan.
