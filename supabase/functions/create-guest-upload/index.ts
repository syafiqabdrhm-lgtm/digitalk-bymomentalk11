import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import {
  enforceAllowedOrigin,
  errorResponse,
  handleCorsPreflight,
  jsonResponse,
  requireJsonContentType,
} from '../_shared/cors.ts';
import {
  ALLOWED_AUDIO_MIMES,
  ALLOWED_PHOTO_MIMES,
  getTrustedClientIp,
  hmacSha256Hex,
  isValidSlug,
  isValidUuid,
  MAX_AUDIO_BYTES,
  MAX_PHOTO_BYTES,
  mimeToExtension,
} from '../_shared/media.ts';
import { getAdminClient, getRateLimitPepper, MEDIA_BUCKET } from '../_shared/supabase.ts';

Deno.serve(async (req: Request) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  const originErr = enforceAllowedOrigin(req);
  if (originErr) return originErr;

  if (req.method !== 'POST') {
    return errorResponse(req, 405, 'method_not_allowed', 'Gunakan metode POST.');
  }

  const ctErr = requireJsonContentType(req);
  if (ctErr) return ctErr;

  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return errorResponse(req, 400, 'invalid_json', 'Data permintaan tidak valid.');
    }

    const eventId = typeof body.event_id === 'string' ? body.event_id.trim() : '';
    const eventSlug = typeof body.event_slug === 'string' ? body.event_slug.trim().toLowerCase() : '';
    const frameId = typeof body.frame_id === 'string' ? body.frame_id.trim() : '';
    const photoMime = typeof body.photo_mime === 'string' ? body.photo_mime.trim().toLowerCase() : '';
    const photoSize = Number(body.photo_size);
    const hasAudio = Boolean(body.has_audio);
    const audioMime = typeof body.audio_mime === 'string' ? body.audio_mime.trim().toLowerCase() : '';
    const audioSize = Number(body.audio_size ?? 0);

    if (!eventId && !eventSlug) {
      return errorResponse(req, 400, 'missing_event', 'Acara belum dipilih.');
    }
    if (eventId && !isValidUuid(eventId)) {
      return errorResponse(req, 400, 'invalid_event_id', 'ID acara tidak valid.');
    }
    if (eventSlug && !isValidSlug(eventSlug)) {
      return errorResponse(req, 400, 'invalid_slug', 'Tautan acara tidak valid.');
    }
    if (!isValidUuid(frameId)) {
      return errorResponse(req, 400, 'frame_required', 'Pilih bingkai acara terlebih dahulu.');
    }
    if (!ALLOWED_PHOTO_MIMES.has(photoMime)) {
      return errorResponse(req, 422, 'invalid_photo_type', 'Format foto harus JPG, PNG, atau WebP.');
    }
    if (!Number.isFinite(photoSize) || photoSize <= 0 || photoSize > MAX_PHOTO_BYTES) {
      return errorResponse(req, 422, 'invalid_photo_size', 'Ukuran foto maksimal 10 MB.');
    }
    if (hasAudio) {
      if (!ALLOWED_AUDIO_MIMES.has(audioMime)) {
        return errorResponse(req, 422, 'invalid_audio_type', 'Format pesan suara tidak didukung.');
      }
      if (!Number.isFinite(audioSize) || audioSize <= 0 || audioSize > MAX_AUDIO_BYTES) {
        return errorResponse(req, 422, 'invalid_audio_size', 'Ukuran pesan suara maksimal 5 MB.');
      }
    }

    const adminClient = getAdminClient();

    let eventQuery = adminClient
      .from('events')
      .select('id, status')
      .eq('status', 'active');
    eventQuery = eventId ? eventQuery.eq('id', eventId) : eventQuery.eq('slug', eventSlug);

    const { data: eventRow, error: eventErr } = await eventQuery.maybeSingle();
    if (eventErr) {
      console.error('create-guest-upload event error:', eventErr.message);
      return errorResponse(req, 500, 'db_error', 'Gagal memeriksa status acara.');
    }
    if (!eventRow) {
      return errorResponse(req, 403, 'event_not_active', 'Acara tidak ditemukan atau sudah tidak menerima kiriman.');
    }

    // Cek bingkai wajib aktif dan milik acara tersebut.
    const { data: frameRow, error: frameErr } = await adminClient
      .from('event_frames')
      .select('id')
      .eq('id', frameId)
      .eq('event_id', eventRow.id)
      .eq('is_active', true)
      .maybeSingle();

    if (frameErr) {
      console.error('create-guest-upload frame error:', frameErr.message);
      return errorResponse(req, 500, 'db_error', 'Gagal memeriksa bingkai acara.');
    }
    if (!frameRow) {
      return errorResponse(req, 422, 'invalid_frame', 'Bingkai yang dipilih tidak tersedia untuk acara ini.');
    }

    // Batas kirim sederhana per IP & acara (maksimal 25 tiket unggah per 15 menit).
    const pepper = await getRateLimitPepper();
    const clientIpHash = await hmacSha256Hex(pepper, `${eventRow.id}:${getTrustedClientIp(req.headers)}`);
    const { data: allowed, error: rlErr } = await adminClient.rpc('rpc_check_rate_limit', {
      p_bucket_key: `up:${eventRow.id}:${clientIpHash}`,
      p_max_hits: 25,
      p_window_seconds: 900,
    });
    if (rlErr) {
      console.error('rpc_check_rate_limit (upload) error:', rlErr.message);
      return errorResponse(req, 503, 'rate_limit_unavailable', 'Layanan sedang sibuk. Coba beberapa saat lagi.');
    }
    if (allowed === false) {
      return errorResponse(
        req,
        429,
        'rate_limited',
        'Terlalu banyak kiriman dari perangkat ini. Tunggu beberapa menit lalu coba lagi.',
      );
    }

    const submissionUuid = crypto.randomUUID();
    const photoPath = `events/${eventRow.id}/submissions/${submissionUuid}/photo.${mimeToExtension(photoMime)}`;
    const audioPath = hasAudio
      ? `events/${eventRow.id}/submissions/${submissionUuid}/audio.${mimeToExtension(audioMime)}`
      : null;

    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

    const { data: intentId, error: intentErr } = await adminClient.rpc('rpc_create_upload_intent', {
      p_event_id: eventRow.id,
      p_frame_id: frameRow.id,
      p_photo_path: photoPath,
      p_audio_path: audioPath,
      p_client_ip_hash: clientIpHash,
      p_expires_at: expiresAt,
    });

    if (intentErr || !intentId) {
      console.error('rpc_create_upload_intent error:', intentErr?.message);
      return errorResponse(req, 500, 'intent_error', 'Gagal menyiapkan tiket unggah.');
    }

    const { data: photoSigned, error: photoSignErr } = await adminClient.storage
      .from(MEDIA_BUCKET)
      .createSignedUploadUrl(photoPath, { upsert: false });

    if (photoSignErr || !photoSigned) {
      console.error('createSignedUploadUrl (photo) error:', photoSignErr?.message);
      return errorResponse(req, 500, 'storage_sign_error', 'Gagal menyiapkan tautan unggah foto.');
    }

    let audioSigned: { signedUrl: string; token: string; path: string } | null = null;
    if (audioPath) {
      const { data, error } = await adminClient.storage
        .from(MEDIA_BUCKET)
        .createSignedUploadUrl(audioPath, { upsert: false });
      if (error || !data) {
        console.error('createSignedUploadUrl (audio) error:', error?.message);
        return errorResponse(req, 500, 'storage_sign_error', 'Gagal menyiapkan tautan unggah pesan suara.');
      }
      audioSigned = data;
    }

    return jsonResponse(req, {
      upload_intent_id: intentId,
      event_id: eventRow.id,
      frame_id: frameRow.id,
      expires_at: expiresAt,
      photo_path: photoPath,
      photo_upload_token: photoSigned.token,
      photo_signed_url: photoSigned.signedUrl,
      audio_path: audioPath,
      audio_upload_token: audioSigned?.token ?? null,
      audio_signed_url: audioSigned?.signedUrl ?? null,
    });
  } catch (err) {
    console.error('create-guest-upload error:', err);
    return errorResponse(req, 500, 'internal_error', 'Terjadi kesalahan saat menyiapkan unggahan.');
  }
});
