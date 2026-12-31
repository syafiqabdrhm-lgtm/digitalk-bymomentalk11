export const MAX_PHOTO_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_AUDIO_BYTES = 5 * 1024 * 1024;  // 5 MB
export const MAX_IMAGE_DIMENSION = 8000;

export const ALLOWED_PHOTO_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export const ALLOWED_FRAME_MIMES = new Set([
  'image/png',
]);

const VALID_PNG_COLOR_TYPES = new Set([0, 2, 3, 4, 6]);

export const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/mp4',
  'audio/mpeg',
  'audio/ogg',
]);

export function mimeToExtension(mime: string): string {
  switch (mime) {
    case 'image/jpeg':
      return 'jpg';
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
    case 'audio/webm':
      return 'webm';
    case 'audio/mp4':
      return 'm4a';
    case 'audio/mpeg':
      return 'mp3';
    case 'audio/ogg':
      return 'ogg';
    default:
      return 'bin';
  }
}

function startsWithBytes(buf: Uint8Array, prefix: number[], offset = 0): boolean {
  if (buf.length < offset + prefix.length) return false;
  for (let i = 0; i < prefix.length; i++) {
    if (buf[offset + i] !== prefix[i]) return false;
  }
  return true;
}

function asciiAt(buf: Uint8Array, offset: number, text: string): boolean {
  if (buf.length < offset + text.length) return false;
  for (let i = 0; i < text.length; i++) {
    if (buf[offset + i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

/**
 * Memeriksa keaslian isi file dari header biner (magic bytes), bukan sekadar ekstensi nama file.
 */
export function detectMediaMimeFromBytes(bytes: Uint8Array): string | null {
  if (bytes.length < 12) return null;

  if (startsWithBytes(bytes, [0xff, 0xd8, 0xff])) {
    return 'image/jpeg';
  }

  if (startsWithBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return 'image/png';
  }

  if (asciiAt(bytes, 0, 'RIFF') && asciiAt(bytes, 8, 'WEBP')) {
    return 'image/webp';
  }

  if (startsWithBytes(bytes, [0x1a, 0x45, 0xdf, 0xa3])) {
    return 'audio/webm';
  }

  if (asciiAt(bytes, 4, 'ftyp')) {
    return 'audio/mp4';
  }

  if (asciiAt(bytes, 0, 'OggS')) {
    return 'audio/ogg';
  }

  if (
    asciiAt(bytes, 0, 'ID3') ||
    startsWithBytes(bytes, [0xff, 0xfb]) ||
    startsWithBytes(bytes, [0xff, 0xf3]) ||
    startsWithBytes(bytes, [0xff, 0xf2]) ||
    startsWithBytes(bytes, [0xff, 0xe3])
  ) {
    return 'audio/mpeg';
  }

  return null;
}

export function isFourByFiveRatio(width: number, height: number): boolean {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return false;
  }
  return Math.abs(width / height - 0.8) <= 0.005;
}

export interface PngFrameInspection {
  valid: boolean;
  reason?: 'invalid_png' | 'invalid_aspect_ratio' | 'missing_transparency';
  width?: number;
  height?: number;
  colorType?: number;
  hasTransparency?: boolean;
}

/**
 * Memeriksa keaslian PNG, struktur chunk (IHDR pertama, batas chunk valid, IEND ada),
 * dan dukungan transparansi (colorType 4/6 atau chunk tRNS), dengan opsi wajib rasio 4:5.
 */
function inspectTransparentPng(bytes: Uint8Array, { requireFourByFive = false } = {}): PngFrameInspection {
  if (bytes.length < 33 || !startsWithBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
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

/**
 * Memeriksa keaslian PNG, struktur chunk (IHDR pertama, batas chunk valid, IEND ada),
 * rasio 4:5 (dari chunk IHDR), dan dukungan transparansi (colorType 4/6 atau chunk tRNS).
 */
export function inspectPngFrame(bytes: Uint8Array): PngFrameInspection {
  return inspectTransparentPng(bytes, { requireFourByFive: true });
}

export interface ImageHeaderInspection {
  valid: boolean;
  mime: string | null;
  reason?: 'invalid_format' | 'corrupted_image';
}

/**
 * Validasi struktur header ringan untuk gambar Hero (JPG/PNG/WebP) tanpa mewajibkan rasio 4:5 atau transparansi.
 */
export function inspectImageHeader(bytes: Uint8Array): ImageHeaderInspection {
  const mime = detectMediaMimeFromBytes(bytes);
  if (!mime || !ALLOWED_PHOTO_MIMES.has(mime)) {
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

export function isValidUuid(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
  );
}

export function isValidSlug(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
}

export interface CoverSettings {
  desktop_x: number;
  desktop_y: number;
  desktop_zoom: number;
  mobile_x: number;
  mobile_y: number;
  mobile_zoom: number;
}

export const DEFAULT_COVER_SETTINGS: CoverSettings = {
  desktop_x: 50,
  desktop_y: 20,
  desktop_zoom: 1,
  mobile_x: 50,
  mobile_y: 20,
  mobile_zoom: 1,
};

/**
 * Validasi path file cover strictly di bawah prefix `events/{eventId}/cover/{uuid}.{ext}`
 * agar satu event tidak pernah dapat membaca atau menghapus file event lain maupun media tamu.
 */
export function isValidCoverPathForEvent(eventId: string, imagePath: unknown): imagePath is string {
  if (!isValidUuid(eventId) || typeof imagePath !== 'string') return false;
  const escapedId = eventId.replace(/-/g, '\\-');
  const pattern = new RegExp(`^events/${escapedId}/cover/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\\.(jpg|png|webp)$`, 'i');
  return pattern.test(imagePath);
}

/**
 * Validasi path file bingkai strictly di bawah prefix `events/{eventId}/frames/{frameId}.png`
 * agar satu event tidak pernah dapat membaca, mengganti, atau menghapus bingkai event lain.
 */
export function isValidFramePathForEvent(
  eventId: string,
  imagePath: unknown,
  expectedFrameId?: string,
): imagePath is string {
  if (!isValidUuid(eventId) || typeof imagePath !== 'string') return false;
  const escapedEventId = eventId.replace(/-/g, '\\-');
  if (expectedFrameId !== undefined) {
    if (!isValidUuid(expectedFrameId)) return false;
    const escapedFrameId = expectedFrameId.replace(/-/g, '\\-');
    const exact = new RegExp(`^events/${escapedEventId}/frames/${escapedFrameId}\\.png$`, 'i');
    return exact.test(imagePath);
  }
  const pattern = new RegExp(`^events/${escapedEventId}/frames/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\\.png$`, 'i');
  return pattern.test(imagePath);
}

export function parseCoverSettings(
  raw: unknown,
  base: CoverSettings = DEFAULT_COVER_SETTINGS,
): { ok: true; value: CoverSettings } | { ok: false; error: string } {
  if (raw === undefined || raw === null) {
    return { ok: true, value: { ...base } };
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Pengaturan posisi foto cover tidak valid.' };
  }
  const src = raw as Record<string, unknown>;
  const fields: Array<{ key: keyof CoverSettings; min: number; max: number; label: string }> = [
    { key: 'desktop_x', min: 0, max: 100, label: 'Posisi horizontal desktop' },
    { key: 'desktop_y', min: 0, max: 100, label: 'Posisi vertikal desktop' },
    { key: 'desktop_zoom', min: 1, max: 3, label: 'Zoom desktop' },
    { key: 'mobile_x', min: 0, max: 100, label: 'Posisi horizontal mobile' },
    { key: 'mobile_y', min: 0, max: 100, label: 'Posisi vertikal mobile' },
    { key: 'mobile_zoom', min: 1, max: 3, label: 'Zoom mobile' },
  ];

  const out: CoverSettings = { ...base };
  for (const f of fields) {
    if (src[f.key] === undefined) continue;
    const num = Number(src[f.key]);
    if (!Number.isFinite(num) || num < f.min || num > f.max) {
      return { ok: false, error: `${f.label} harus di antara ${f.min} dan ${f.max}.` };
    }
    out[f.key] = Math.round(num * 100) / 100;
  }
  return { ok: true, value: out };
}

export function extractCoverSettingsFromRow(row: Record<string, unknown> | null | undefined): CoverSettings {
  const parsed = parseCoverSettings({
    desktop_x: row?.cover_desktop_x ?? DEFAULT_COVER_SETTINGS.desktop_x,
    desktop_y: row?.cover_desktop_y ?? DEFAULT_COVER_SETTINGS.desktop_y,
    desktop_zoom: row?.cover_desktop_zoom ?? DEFAULT_COVER_SETTINGS.desktop_zoom,
    mobile_x: row?.cover_mobile_x ?? DEFAULT_COVER_SETTINGS.mobile_x,
    mobile_y: row?.cover_mobile_y ?? DEFAULT_COVER_SETTINGS.mobile_y,
    mobile_zoom: row?.cover_mobile_zoom ?? DEFAULT_COVER_SETTINGS.mobile_zoom,
  });
  return parsed.ok ? parsed.value : { ...DEFAULT_COVER_SETTINGS };
}

export interface FrameTransformSettings {
  position_x: number;
  position_y: number;
  scale: number;
}

export const DEFAULT_FRAME_TRANSFORM: FrameTransformSettings = {
  position_x: 50,
  position_y: 50,
  scale: 1,
};

export function parseFrameTransformSettings(
  raw: unknown,
  base: FrameTransformSettings = DEFAULT_FRAME_TRANSFORM,
): { ok: true; value: FrameTransformSettings } | { ok: false; error: string } {
  if (raw === undefined || raw === null) {
    return { ok: true, value: { ...base } };
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Pengaturan posisi dan zoom bingkai tidak valid.' };
  }
  const src = raw as Record<string, unknown>;
  const fields: Array<{ key: keyof FrameTransformSettings; min: number; max: number; label: string }> = [
    { key: 'position_x', min: 0, max: 100, label: 'Fokus horizontal bingkai' },
    { key: 'position_y', min: 0, max: 100, label: 'Fokus vertikal bingkai' },
    { key: 'scale', min: 0.5, max: 3, label: 'Zoom / crop bingkai' },
  ];
  const out: FrameTransformSettings = { ...base };
  for (const f of fields) {
    if (src[f.key] === undefined) continue;
    const num = Number(src[f.key]);
    if (!Number.isFinite(num) || num < f.min || num > f.max) {
      return { ok: false, error: `${f.label} harus di antara ${f.min} dan ${f.max}.` };
    }
    out[f.key] = Math.round(num * 100) / 100;
  }
  return { ok: true, value: out };
}

export function extractFrameTransform(raw: unknown): FrameTransformSettings {
  const parsed = parseFrameTransformSettings(raw);
  return parsed.ok ? parsed.value : { ...DEFAULT_FRAME_TRANSFORM };
}

/**
 * Membersihkan input pencarian agar aman dipakai pada filter PostgREST `.or(...)`.
 */
export function sanitizePostgrestSearch(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[%_,().:"'\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100);
}

/**
 * Ambil IP klien tepercaya tanpa mempercayai hop paling kiri X-Forwarded-For yang bisa dipalsukan.
 */
export function getTrustedClientIp(headers: Headers): string {
  const cfIp = headers.get('cf-connecting-ip')?.trim();
  if (cfIp) return cfIp;

  const realIp = headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;

  const xff = headers.get('x-forwarded-for');
  if (xff) {
    const hops = xff
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (hops.length > 0) return hops[hops.length - 1];
  }

  return 'unknown';
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Pembandingan secret secara constant-time menggunakan digest SHA-256 berpanjang tetap.
 */
export async function constantTimeEqual(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ]);
  const bytesA = new Uint8Array(hashA);
  const bytesB = new Uint8Array(hashB);
  let diff = 0;
  for (let i = 0; i < bytesA.length; i++) {
    diff |= bytesA[i] ^ bytesB[i];
  }
  return diff === 0;
}
