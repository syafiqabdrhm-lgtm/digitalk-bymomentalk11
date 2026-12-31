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
  detectMediaMimeFromBytes,
  getTrustedClientIp,
  hmacSha256Hex,
  isValidUuid,
  MAX_AUDIO_BYTES,
  MAX_PHOTO_BYTES,
} from '../_shared/media.ts';
import { getAdminClient, getRateLimitPepper, MEDIA_BUCKET } from '../_shared/supabase.ts';

async function cleanupUploadedFiles(paths: Array<string | null | undefined>): Promise<void> {
  const validPaths = paths.filter((p): p is string => typeof p === 'string' && p.length > 0);
  if (validPaths.length === 0) return;
  try {
    const adminClient = getAdminClient();
    const { error } = await adminClient.storage.from(MEDIA_BUCKET).remove(validPaths);
    if (error) {
      console.error('cleanupUploadedFiles remove error:', error.message);
    }
  } catch (err) {
    console.error('cleanupUploadedFiles error:', err);
  }
}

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
      return errorResponse(req, 400, 'invalid_json', 'Data kiriman tidak valid.');
    }

    const uploadIntentId = typeof body.upload_intent_id === 'string' ? body.upload_intent_id.trim() : '';
    const eventId = typeof body.event_id === 'string' ? body.event_id.trim() : '';
    const frameId = typeof body.frame_id === 'string' ? body.frame_id.trim() : '';
    const guestName = typeof body.guest_name === 'string' ? body.guest_name.trim() : '';
    const wish = typeof body.wish === 'string' ? body.wish.trim() : '';
    const photoPath = typeof body.photo_path === 'string' ? body.photo_path.trim() : '';
    const audioPath = typeof body.audio_path === 'string' && body.audio_path.trim()
      ? body.audio_path.trim()
      : null;

    if (!isValidUuid(uploadIntentId) || !isValidUuid(eventId)) {
      return errorResponse(req, 400, 'invalid_ids', 'Tiket unggah atau ID acara tidak valid.');
    }
    if (!isValidUuid(frameId)) {
      return errorResponse(req, 400, 'frame_required', 'Pilih bingkai acara terlebih dahulu.');
    }
    if (guestName.length < 1 || guestName.length > 70) {
      return errorResponse(req, 422, 'invalid_guest_name', 'Nama tamu wajib diisi (1–70 karakter).');
    }
    if (wish.length < 1 || wish.length > 600) {
      return errorResponse(req, 422, 'invalid_wish', 'Ucapan / doa wajib diisi (1–600 karakter).');
    }
    if (!photoPath.startsWith(`events/${eventId}/submissions/`)) {
      return errorResponse(req, 403, 'invalid_path', 'Lokasi file foto tidak sesuai dengan acara.');
    }
    if (audioPath && !audioPath.startsWith(`events/${eventId}/submissions/`)) {
      return errorResponse(req, 403, 'invalid_path', 'Lokasi file suara tidak sesuai dengan acara.');
    }

    const adminClient = getAdminClient();

    const pepper = await getRateLimitPepper();
    const ipHash = await hmacSha256Hex(pepper, `${eventId}:${getTrustedClientIp(req.headers)}`);
    const { data: allowed, error: rlErr } = await adminClient.rpc('rpc_check_rate_limit', {
      p_bucket_key: `sub:${eventId}:${ipHash}`,
      p_max_hits: 25,
      p_window_seconds: 900,
    });
    if (rlErr) {
      console.error('rpc_check_rate_limit (submit) error:', rlErr.message);
      return errorResponse(req, 503, 'rate_limit_unavailable', 'Layanan sedang sibuk. Coba beberapa saat lagi.');
    }
    if (allowed === false) {
      return errorResponse(
        req,
        429,
        'rate_limited',
        'Terlalu banyak kiriman beruntun. Tunggu sebentar lalu coba lagi.',
      );
    }

    // Ambil detail upload_intent lewat RPC `public` khusus `service_role` (tanpa ekspos schema `private`).
    const { data: intentRow, error: intentErr } = await adminClient
      .rpc('rpc_get_upload_intent', { p_upload_intent_id: uploadIntentId })
      .maybeSingle();

    if (intentErr) {
      console.error('rpc_get_upload_intent error:', intentErr.message);
      return errorResponse(req, 500, 'intent_lookup_error', 'Gagal memeriksa tiket unggah.');
    }
    if (!intentRow) {
      return errorResponse(req, 404, 'intent_not_found', 'Tiket unggah tidak ditemukan.');
    }

    if (
      intentRow.event_id !== eventId ||
      intentRow.photo_path !== photoPath ||
      (intentRow.audio_path ?? null) !== audioPath
    ) {
      return errorResponse(req, 403, 'intent_mismatch', 'Data unggahan tidak cocok dengan tiket unggah.');
    }

    if (intentRow.consumed_at) {
      const { data: existingMemory } = await adminClient
        .from('memories')
        .select('id, status')
        .eq('upload_intent_id', uploadIntentId)
        .maybeSingle();

      if (existingMemory) {
        return jsonResponse(req, {
          memory_id: existingMemory.id,
          status: existingMemory.status,
          already_committed: true,
          message: 'Kenangan sudah tersimpan sebelumnya.',
        });
      }
      return errorResponse(req, 409, 'intent_consumed', 'Tiket unggah sudah terpakai.');
    }

    if (intentRow.frame_id !== frameId) {
      await cleanupUploadedFiles([photoPath, audioPath]);
      return errorResponse(
        req,
        422,
        'invalid_frame',
        'Bingkai acara yang dipilih sudah tidak tersedia. Silakan pilih bingkai lain lalu kirim ulang.',
      );
    }

    if (new Date(intentRow.expires_at).getTime() <= Date.now()) {
      await cleanupUploadedFiles([photoPath, audioPath]);
      return errorResponse(req, 410, 'intent_expired', 'Tiket unggah sudah kedaluwarsa (lebih dari 15 menit). Silakan kirim ulang.');
    }

    // Unduh & cek isi asli file foto di Storage (ukuran & magic bytes).
    const { data: photoBlob, error: photoDlErr } = await adminClient.storage
      .from(MEDIA_BUCKET)
      .download(photoPath);

    if (photoDlErr || !photoBlob) {
      await cleanupUploadedFiles([photoPath, audioPath]);
      return errorResponse(req, 422, 'photo_missing', 'File foto belum terunggah. Silakan coba lagi.');
    }

    const photoBytes = new Uint8Array(await photoBlob.arrayBuffer());
    if (photoBytes.byteLength === 0 || photoBytes.byteLength > MAX_PHOTO_BYTES) {
      await cleanupUploadedFiles([photoPath, audioPath]);
      return errorResponse(req, 422, 'photo_too_large', 'Ukuran foto melebihi batas 10 MB.');
    }

    const detectedPhotoMime = detectMediaMimeFromBytes(photoBytes);
    if (!detectedPhotoMime || !ALLOWED_PHOTO_MIMES.has(detectedPhotoMime)) {
      await cleanupUploadedFiles([photoPath, audioPath]);
      return errorResponse(req, 422, 'invalid_photo_magic', 'Isi file foto tidak valid (harus JPG, PNG, atau WebP asli).');
    }

    if (audioPath) {
      const { data: audioBlob, error: audioDlErr } = await adminClient.storage
        .from(MEDIA_BUCKET)
        .download(audioPath);

      if (audioDlErr || !audioBlob) {
        await cleanupUploadedFiles([photoPath, audioPath]);
        return errorResponse(req, 422, 'audio_missing', 'File pesan suara belum terunggah. Silakan coba lagi.');
      }

      const audioBytes = new Uint8Array(await audioBlob.arrayBuffer());
      if (audioBytes.byteLength === 0 || audioBytes.byteLength > MAX_AUDIO_BYTES) {
        await cleanupUploadedFiles([photoPath, audioPath]);
        return errorResponse(req, 422, 'audio_too_large', 'Ukuran pesan suara melebihi batas 5 MB.');
      }

      const detectedAudioMime = detectMediaMimeFromBytes(audioBytes);
      if (!detectedAudioMime || !ALLOWED_AUDIO_MIMES.has(detectedAudioMime)) {
        await cleanupUploadedFiles([photoPath, audioPath]);
        return errorResponse(req, 422, 'invalid_audio_magic', 'Isi file pesan suara tidak valid.');
      }
    }

    const { data: committed, error: rpcErr } = await adminClient.rpc('rpc_commit_memory_submission', {
      p_upload_intent_id: uploadIntentId,
      p_event_id: eventId,
      p_guest_name: guestName,
      p_wish: wish,
      p_photo_path: photoPath,
      p_audio_path: audioPath,
      p_frame_id: frameId,
    });

    if (rpcErr) {
      const msg = rpcErr.message ?? '';
      if (msg.includes('EVENT_NOT_ACTIVE')) {
        await cleanupUploadedFiles([photoPath, audioPath]);
        return errorResponse(req, 403, 'event_not_active', 'Acara ini sudah tidak menerima kiriman baru.');
      }
      if (msg.includes('FRAME_REQUIRED') || msg.includes('INVALID_FRAME')) {
        await cleanupUploadedFiles([photoPath, audioPath]);
        return errorResponse(req, 422, 'invalid_frame', 'Bingkai acara tidak valid atau sudah tidak aktif.');
      }
      if (msg.includes('UPLOAD_INTENT_EXPIRED')) {
        await cleanupUploadedFiles([photoPath, audioPath]);
        return errorResponse(req, 410, 'intent_expired', 'Tiket unggah sudah kedaluwarsa.');
      }
      if (msg.includes('UPLOAD_INTENT_ALREADY_CONSUMED')) {
        return errorResponse(req, 409, 'intent_consumed', 'Tiket unggah sudah terpakai.');
      }
      console.error('rpc_commit_memory_submission error:', rpcErr.message);
      return errorResponse(req, 500, 'commit_error', 'Gagal menyimpan kenangan ke server.');
    }

    return jsonResponse(
      req,
      {
        memory_id: committed.memory_id,
        status: committed.status,
        already_committed: Boolean(committed.already_committed),
        message: 'Kenangan berhasil dikirim dan langsung tampil di Album Digital.',
      },
      201,
    );
  } catch (err) {
    console.error('submit-memory error:', err);
    return errorResponse(req, 500, 'internal_error', 'Terjadi kesalahan saat menyimpan kenangan.');
  }
});
