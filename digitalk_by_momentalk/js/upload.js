(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.DigitalkUpload = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const MAX_PHOTO_BYTES = 10 * 1024 * 1024; // 10 MB
  const MAX_COVER_DIMENSION = 1200;
  const MAX_IMAGE_DIMENSION = 8000;

  const ALLOWED_HERO_MIMES = new Set([
    'image/jpeg',
    'image/png',
    'image/webp',
  ]);

  const ALLOWED_FRAME_MIMES = new Set([
    'image/png',
  ]);

  const AUDIO_MIME_CANDIDATES = [
    'audio/webm;codecs=opus',
    'audio/mp4;codecs=mp4a.40.2',
    'audio/mp4',
    'audio/webm',
  ];

  const ALLOWED_AUDIO_MIMES = new Set([
    'audio/webm',
    'audio/mp4',
    'audio/mpeg',
    'audio/ogg',
  ]);

  const VALID_PNG_COLOR_TYPES = new Set([0, 2, 3, 4, 6]);

  function startsWithBytes(buf, prefix, offset) {
    const start = offset || 0;
    if (!buf || buf.length < start + prefix.length) return false;
    for (let i = 0; i < prefix.length; i++) {
      if (buf[start + i] !== prefix[i]) return false;
    }
    return true;
  }

  function asciiAt(buf, offset, text) {
    if (!buf || buf.length < offset + text.length) return false;
    for (let i = 0; i < text.length; i++) {
      if (buf[offset + i] !== text.charCodeAt(i)) return false;
    }
    return true;
  }

  function detectImageMimeFromBytes(bytes) {
    if (!bytes || bytes.length < 12) return null;
    if (startsWithBytes(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg';
    if (startsWithBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
    if (asciiAt(bytes, 0, 'RIFF') && asciiAt(bytes, 8, 'WEBP')) return 'image/webp';
    return null;
  }

  function isFourByFiveRatio(width, height) {
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
      return false;
    }
    return Math.abs(width / height - 0.8) <= 0.005;
  }

  function formatFileSize(bytes) {
    const size = Number(bytes);
    if (!Number.isFinite(size) || size < 0) return '0 B';
    if (size < 1024) return `${Math.round(size)} B`;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(1).replace(/\.0$/, '')} KB`;
    return `${(size / (1024 * 1024)).toFixed(2).replace(/\.?0+$/, '')} MB`;
  }

  function formatAspectRatioLabel(width, height) {
    if (isFourByFiveRatio(width, height)) return '4:5';
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return '-';
    return `${(width / height).toFixed(2)}:1`;
  }

  function hasTransparentAlphaPixel(pixelData) {
    if (!pixelData || pixelData.length < 4) return false;
    for (let i = 3; i < pixelData.length; i += 4) {
      if (pixelData[i] < 250) return true;
    }
    return false;
  }

  function inspectTransparentPngBytes(bytes, options) {
    const requireFourByFive = Boolean(options && options.requireFourByFive);
    if (!bytes || bytes.length < 33 || !startsWithBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
      return { valid: false, reason: 'invalid_png' };
    }

    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let pos = 8;
    let width = 0;
    let height = 0;
    let colorType = -1;
    let hasIhdr = false;
    let hasIend = false;
    let hasTrns = false;

    for (let i = 0; i < 10000 && pos + 12 <= bytes.length; i++) {
      const chunkLen = dv.getUint32(pos, false);
      const type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]);
      const dataStart = pos + 8;
      const nextPos = dataStart + chunkLen + 4;
      if (nextPos > bytes.length || nextPos <= pos) {
        return { valid: false, reason: 'invalid_png' };
      }

      if (i === 0 && type !== 'IHDR') {
        return { valid: false, reason: 'invalid_png' };
      }

      if (type === 'IHDR') {
        if (i !== 0 || chunkLen !== 13) return { valid: false, reason: 'invalid_png' };
        width = dv.getUint32(dataStart, false);
        height = dv.getUint32(dataStart + 4, false);
        colorType = bytes[dataStart + 9];
        if (!VALID_PNG_COLOR_TYPES.has(colorType)) {
          return { valid: false, reason: 'invalid_png' };
        }
        hasIhdr = true;
      } else if (type === 'tRNS') {
        hasTrns = true;
      } else if (type === 'IEND') {
        hasIend = true;
        break;
      }

      pos = nextPos;
    }

    if (!hasIhdr || !hasIend || width <= 0 || height <= 0 || width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION) {
      return { valid: false, reason: 'invalid_png' };
    }
    if (requireFourByFive && !isFourByFiveRatio(width, height)) {
      return { valid: false, reason: 'invalid_aspect_ratio', width, height, colorType };
    }

    const hasTransparency = colorType === 4 || colorType === 6 || hasTrns;
    if (!hasTransparency) {
      return { valid: false, reason: 'missing_transparency', width, height, colorType, hasTransparency: false };
    }

    return { valid: true, width, height, colorType, hasTransparency: true };
  }

  function inspectPngHeaderBytes(bytes) {
    return inspectTransparentPngBytes(bytes, { requireFourByFive: true });
  }

  function inspectImageHeaderBytes(bytes) {
    const mime = detectImageMimeFromBytes(bytes);
    if (!mime || !ALLOWED_HERO_MIMES.has(mime)) {
      return { valid: false, mime: null, reason: 'invalid_format' };
    }

    if (mime === 'image/png') {
      if (bytes.length < 33) return { valid: false, mime, reason: 'corrupted_image' };
      const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      let pos = 8;
      let hasIhdr = false;
      let hasIend = false;
      for (let i = 0; i < 10000 && pos + 12 <= bytes.length; i++) {
        const chunkLen = dv.getUint32(pos, false);
        const type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]);
        const dataStart = pos + 8;
        const nextPos = dataStart + chunkLen + 4;
        if (nextPos > bytes.length || nextPos <= pos) return { valid: false, mime, reason: 'corrupted_image' };
        if (i === 0 && type !== 'IHDR') return { valid: false, mime, reason: 'corrupted_image' };
        if (type === 'IHDR') {
          if (chunkLen !== 13) return { valid: false, mime, reason: 'corrupted_image' };
          const w = dv.getUint32(dataStart, false);
          const h = dv.getUint32(dataStart + 4, false);
          const colorType = bytes[dataStart + 9];
          if (w <= 0 || h <= 0 || w > MAX_IMAGE_DIMENSION || h > MAX_IMAGE_DIMENSION || !VALID_PNG_COLOR_TYPES.has(colorType)) {
            return { valid: false, mime, reason: 'corrupted_image' };
          }
          hasIhdr = true;
        } else if (type === 'IEND') {
          hasIend = true;
          break;
        }
        pos = nextPos;
      }
      return hasIhdr && hasIend
        ? { valid: true, mime }
        : { valid: false, mime, reason: 'corrupted_image' };
    }

    if (mime === 'image/jpeg') {
      if (bytes.length < 16) return { valid: false, mime, reason: 'corrupted_image' };
      return { valid: true, mime };
    }

    if (mime === 'image/webp') {
      if (bytes.length < 20) return { valid: false, mime, reason: 'corrupted_image' };
      const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const riffSize = dv.getUint32(4, true);
      if (riffSize < 12 || riffSize + 8 > bytes.length) {
        return { valid: false, mime, reason: 'corrupted_image' };
      }
      return { valid: true, mime };
    }

    return { valid: false, mime: null, reason: 'invalid_format' };
  }

  async function readFileBytes(file) {
    if (file && typeof file.arrayBuffer === 'function') {
      return new Uint8Array(await file.arrayBuffer());
    }
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(new Uint8Array(reader.result));
      reader.onerror = () => reject(new Error('Gagal membaca isi file.'));
      reader.readAsArrayBuffer(file);
    });
  }

  async function validateHeroFileMeta(file) {
    if (!file) {
      throw new Error('Pilih file foto terlebih dahulu.');
    }
    const declaredMime = String(file.type || '').trim().toLowerCase();
    const fileName = String(file.name || '');

    if (declaredMime && !ALLOWED_HERO_MIMES.has(declaredMime)) {
      throw new Error('Format foto harus JPG, PNG, atau WebP.');
    }
    if (!declaredMime && fileName && !/\.(jpe?g|png|webp)$/i.test(fileName)) {
      throw new Error('Format foto harus JPG, PNG, atau WebP.');
    }
    if (!Number.isFinite(file.size) || file.size <= 0) {
      throw new Error('File foto kosong atau rusak.');
    }
    if (file.size > MAX_PHOTO_BYTES) {
      throw new Error('Ukuran file foto maksimal 10 MB.');
    }

    const bytes = await readFileBytes(file);
    const header = inspectImageHeaderBytes(bytes);
    if (!header.valid) {
      if (header.reason === 'invalid_format') {
        throw new Error('Isi file bukan gambar JPG, PNG, atau WebP asli.');
      }
      throw new Error('File gambar rusak atau strukturnya tidak valid.');
    }

    return {
      mime: header.mime,
      size: file.size,
      name: fileName || 'foto-sampul',
    };
  }

  async function validateFrameFileMeta(file) {
    if (!file) {
      throw new Error('Pilih file bingkai PNG transparan (.png) terlebih dahulu.');
    }
    const declaredMime = String(file.type || '').trim().toLowerCase();
    const fileName = String(file.name || '');

    if (declaredMime && !ALLOWED_FRAME_MIMES.has(declaredMime)) {
      throw new Error('Bingkai wajib berformat PNG transparan (.png). JPG dan WebP tidak didukung.');
    }
    if (!declaredMime && fileName && !/\.png$/i.test(fileName)) {
      throw new Error('Bingkai wajib berformat PNG transparan (.png). JPG dan WebP tidak didukung.');
    }
    if (fileName && /\.(jpe?g|webp|gif|svg|bmp)$/i.test(fileName)) {
      throw new Error('Bingkai wajib berformat PNG transparan (.png). JPG dan WebP tidak didukung.');
    }
    if (!Number.isFinite(file.size) || file.size <= 0) {
      throw new Error('File bingkai kosong atau rusak.');
    }
    if (file.size > MAX_PHOTO_BYTES) {
      throw new Error('Ukuran file bingkai maksimal 10 MB.');
    }

    const bytes = await readFileBytes(file);
    const detectedMime = detectImageMimeFromBytes(bytes);
    if (detectedMime !== 'image/png') {
      throw new Error('Isi file bukan PNG asli (.png). JPG dan WebP tidak dapat digunakan sebagai bingkai.');
    }

    const inspection = inspectPngHeaderBytes(bytes);
    if (!inspection.valid) {
      if (inspection.reason === 'invalid_aspect_ratio') {
        throw new Error('Bingkai wajib berasio 4:5 (contoh: 1200×1500 px atau 1600×2000 px).');
      }
      if (inspection.reason === 'missing_transparency') {
        throw new Error('File PNG bingkai wajib memiliki area transparan (alpha channel) agar foto tamu terlihat.');
      }
      throw new Error('File PNG bingkai rusak atau strukturnya tidak valid.');
    }

    return {
      mime: 'image/png',
      size: file.size,
      name: fileName || 'bingkai.png',
      width: inspection.width,
      height: inspection.height,
      colorType: inspection.colorType,
      hasTransparencyHeader: true,
    };
  }

  function describeUploadError(err, fallbackMessage, isOnline) {
    const online = isOnline !== undefined
      ? Boolean(isOnline)
      : (typeof navigator === 'undefined' || navigator.onLine !== false);
    const rawMsg = String(err?.message || '').trim();
    const code = String(err?.code || '').trim();

    if (
      !online ||
      err?.name === 'AbortError' ||
      /failed to fetch|networkerror|load failed|network request failed|err_network|timeout|timed out/i.test(rawMsg)
    ) {
      return 'Koneksi internet terputus saat mengunggah. Periksa koneksi Anda lalu tekan simpan lagi; file yang dipilih tetap tersimpan di pratinjau.';
    }

    const codeMessages = {
      archive_locked: 'Arsip acara ini sudah dikunci permanen dan tidak dapat diubah.',
      mfa_required: 'Sesi verifikasi kunci ganda berakhir. Silakan masuk ulang sebagai admin.',
      invalid_frame_mime: 'Bingkai wajib berformat PNG transparan (.png). JPG dan WebP tidak didukung.',
      invalid_frame_ratio: 'Bingkai wajib berasio 4:5 (contoh: 1200×1500 px atau 1600×2000 px).',
      frame_not_transparent: 'File PNG bingkai wajib memiliki latar transparan (alpha channel).',
      invalid_frame_png: 'File PNG bingkai rusak atau bukan gambar PNG asli.',
      invalid_cover_file: 'File foto sampul rusak atau bukan gambar JPG, PNG, atau WebP asli.',
      invalid_cover_path: 'Lokasi file foto sampul tidak sesuai dengan acara aktif.',
      invalid_path: 'Lokasi file bingkai tidak sesuai dengan acara aktif.',
      frame_not_found: 'Bingkai tidak ditemukan pada acara ini.',
    };
    if (code && codeMessages[code]) return codeMessages[code];

    return rawMsg || fallbackMessage || 'Terjadi kesalahan saat mengunggah file. Coba lagi.';
  }

  function chooseSupportedAudioMime(isTypeSupportedFn) {
    if (typeof isTypeSupportedFn !== 'function') return '';
    for (const candidate of AUDIO_MIME_CANDIDATES) {
      try {
        if (isTypeSupportedFn(candidate)) return candidate;
      } catch {
        // Ignore browser exceptions on unsupported MIME strings.
      }
    }
    return '';
  }

  function normalizeRecordedAudioMime(rawMime, fallbackMime = '') {
    const clean = (val) => String(val || '').split(';')[0].trim().toLowerCase();
    for (const candidate of [clean(rawMime), clean(fallbackMime)]) {
      if (!candidate) continue;
      if (ALLOWED_AUDIO_MIMES.has(candidate)) return candidate;
      if (candidate === 'audio/x-m4a' || candidate === 'audio/m4a' || candidate === 'video/mp4') {
        return 'audio/mp4';
      }
      if (candidate === 'video/webm') {
        return 'audio/webm';
      }
      if (candidate === 'audio/mp3') {
        return 'audio/mpeg';
      }
    }
    return 'audio/webm';
  }

  function audioMimeToExtension(mime) {
    const base = normalizeRecordedAudioMime(mime);
    switch (base) {
      case 'audio/mp4':
        return 'm4a';
      case 'audio/mpeg':
        return 'mp3';
      case 'audio/ogg':
        return 'ogg';
      case 'audio/webm':
      default:
        return 'webm';
    }
  }

  function describeCameraError(err) {
    const name = String(err?.name || '');
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return 'Izin kamera ditolak. Aktifkan izin kamera di pengaturan browser atau gunakan Unggah foto.';
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return 'Kamera tidak ditemukan pada perangkat ini. Silakan gunakan tombol Unggah foto.';
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return 'Kamera sedang digunakan aplikasi lain. Tutup aplikasi tersebut lalu coba lagi.';
    }
    if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
      return 'Mode kamera yang dipilih tidak didukung perangkat ini. Coba ganti kamera atau unggah foto.';
    }
    return String(err?.message || '').trim() || 'Kamera tidak dapat diakses. Silakan gunakan tombol Unggah foto.';
  }

  return {
    MAX_PHOTO_BYTES,
    MAX_COVER_DIMENSION,
    MAX_IMAGE_DIMENSION,
    ALLOWED_HERO_MIMES,
    ALLOWED_FRAME_MIMES,
    AUDIO_MIME_CANDIDATES,
    ALLOWED_AUDIO_MIMES,
    detectImageMimeFromBytes,
    isFourByFiveRatio,
    formatFileSize,
    formatAspectRatioLabel,
    hasTransparentAlphaPixel,
    inspectPngHeaderBytes,
    inspectImageHeaderBytes,
    validateHeroFileMeta,
    validateFrameFileMeta,
    describeUploadError,
    chooseSupportedAudioMime,
    normalizeRecordedAudioMime,
    audioMimeToExtension,
    describeCameraError,
  };
});
