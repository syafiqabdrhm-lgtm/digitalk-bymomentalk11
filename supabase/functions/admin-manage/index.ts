import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import {
  enforceAllowedOrigin,
  errorResponse,
  handleCorsPreflight,
  jsonResponse,
  requireJsonContentType,
} from '../_shared/cors.ts';
import {
  ALLOWED_FRAME_MIMES,
  ALLOWED_PHOTO_MIMES,
  detectMediaMimeFromBytes,
  extractCoverSettingsFromRow,
  extractFrameTransform,
  inspectImageHeader,
  inspectPngFrame,
  isValidCoverPathForEvent,
  isValidFramePathForEvent,
  isValidSlug,
  isValidUuid,
  MAX_PHOTO_BYTES,
  mimeToExtension,
  parseCoverSettings,
  parseFrameTransformSettings,
} from '../_shared/media.ts';
import { MEDIA_BUCKET, requireAdminAal2 } from '../_shared/supabase.ts';

const VALID_EVENT_STATUSES = new Set(['draft', 'active', 'archived']);

function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

type AdminDbClient = Awaited<ReturnType<typeof requireAdminAal2>> extends { ok: true; ctx: infer C } ? C['adminClient'] : never;

async function ensureEventMutable(
  adminClient: AdminDbClient,
  req: Request,
  eventId: string,
): Promise<{ ok: true; event: { id: string; cover_image_path: string | null; purged_at: string | null } } | { ok: false; res: Response }> {
  const { data, error } = await adminClient
    .from('events')
    .select('id, cover_image_path, purged_at')
    .eq('id', eventId)
    .maybeSingle();

  if (error) {
    console.error('ensureEventMutable lookup error:', error.message);
    return { ok: false, res: errorResponse(req, 500, 'db_error', 'Gagal memeriksa status acara.') };
  }
  if (!data) {
    return { ok: false, res: errorResponse(req, 404, 'event_not_found', 'Acara tidak ditemukan.') };
  }
  if (data.purged_at) {
    return {
      ok: false,
      res: errorResponse(
        req,
        409,
        'archive_locked',
        'Arsip acara ini sudah dibersihkan dan dikunci permanen. Buat acara baru untuk menggunakan layanan lagi.',
      ),
    };
  }
  return { ok: true, event: data };
}

async function removeStoragePaths(
  adminClient: AdminDbClient,
  paths: Array<string | null | undefined>,
): Promise<void> {
  const valid = paths.filter((p): p is string => typeof p === 'string' && p.length > 0);
  for (let i = 0; i < valid.length; i += 100) {
    const { error } = await adminClient.storage.from(MEDIA_BUCKET).remove(valid.slice(i, i + 100));
    if (error) {
      throw new Error(`Storage remove failed: ${error.message}`);
    }
  }
}

const COVER_EVENT_COLUMNS =
  'id, slug, couple_names, event_date, welcome_message, status, cover_image_path, cover_desktop_x, cover_desktop_y, cover_desktop_zoom, cover_mobile_x, cover_mobile_y, cover_mobile_zoom, completed_at, purge_at, purged_at, created_at, updated_at';

async function decorateEventWithSignedCover(
  adminClient: AdminDbClient,
  row: Record<string, unknown>,
  ttlSeconds = 180,
): Promise<Record<string, unknown>> {
  let coverImageUrl: string | null = null;
  const coverPath = typeof row.cover_image_path === 'string' && row.cover_image_path.trim()
    ? row.cover_image_path.trim()
    : null;
  if (coverPath) {
    const { data: signed } = await adminClient.storage
      .from(MEDIA_BUCKET)
      .createSignedUrl(coverPath, ttlSeconds);
    if (signed?.signedUrl) coverImageUrl = signed.signedUrl;
  }
  return {
    ...row,
    cover_image_url: coverImageUrl,
    cover_settings: extractCoverSettingsFromRow(row),
  };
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

  const authResult = await requireAdminAal2(req);
  if (!authResult.ok) return authResult.res;
  const { ctx } = authResult;

  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object' || typeof body.action !== 'string') {
      return errorResponse(req, 400, 'invalid_request', 'Parameter action wajib diisi.');
    }

    const action = body.action;

    if (action === 'list_events') {
      const { data: events, error } = await ctx.adminClient
        .from('events')
        .select('id, slug, couple_names, event_date, welcome_message, status, cover_image_path, cover_desktop_x, cover_desktop_y, cover_desktop_zoom, cover_mobile_x, cover_mobile_y, cover_mobile_zoom, completed_at, purge_at, purged_at, created_at, updated_at')
        .order('created_at', { ascending: false });

      if (error) {
        console.error('admin-manage list_events error:', error.message);
        return errorResponse(req, 500, 'db_error', 'Gagal memuat daftar acara.');
      }

      const coverPaths = (events ?? [])
        .map((e) => e.cover_image_path)
        .filter((p): p is string => typeof p === 'string' && p.trim().length > 0);
      const coverUrlMap = new Map<string, string>();
      for (let i = 0; i < coverPaths.length; i += 100) {
        const { data: signed } = await ctx.adminClient.storage
          .from(MEDIA_BUCKET)
          .createSignedUrls(coverPaths.slice(i, i + 100), 180);
        for (const s of signed ?? []) {
          if (s.path && s.signedUrl) coverUrlMap.set(s.path, s.signedUrl);
        }
      }

      return jsonResponse(req, {
        events: (events ?? []).map((ev) => ({
          ...ev,
          cover_image_url: ev.cover_image_path ? (coverUrlMap.get(ev.cover_image_path) ?? null) : null,
          cover_settings: extractCoverSettingsFromRow(ev as Record<string, unknown>),
        })),
      });
    }

    if (action === 'save_event') {
      const eventId = typeof body.id === 'string' && body.id.trim() ? body.id.trim() : null;
      const slug = typeof body.slug === 'string' ? body.slug.trim().toLowerCase() : '';
      const coupleNames = typeof body.couple_names === 'string' ? body.couple_names.trim() : '';
      const eventDate = typeof body.event_date === 'string' && body.event_date.trim()
        ? body.event_date.trim()
        : null;
      const welcomeMessage = typeof body.welcome_message === 'string' && body.welcome_message.trim()
        ? body.welcome_message.trim()
        : 'Every moment has a story, every guest has a word.';
      const status = typeof body.status === 'string' ? body.status.trim() : 'draft';

      if (eventId && !isValidUuid(eventId)) {
        return errorResponse(req, 400, 'invalid_event_id', 'ID acara tidak valid.');
      }
      if (!isValidSlug(slug)) {
        return errorResponse(req, 422, 'invalid_slug', 'Slug acara hanya boleh huruf kecil, angka, dan tanda hubung (-).');
      }
      if (coupleNames.length < 2 || coupleNames.length > 120) {
        return errorResponse(req, 422, 'invalid_couple_names', 'Nama mempelai harus 2–120 karakter.');
      }
      if (welcomeMessage.length > 500) {
        return errorResponse(req, 422, 'invalid_welcome_message', 'Pesan pembuka maksimal 500 karakter.');
      }
      if (!VALID_EVENT_STATUSES.has(status)) {
        return errorResponse(req, 422, 'invalid_status', 'Status acara harus draft, active, atau archived.');
      }
      if (eventDate && !isValidIsoDate(eventDate)) {
        return errorResponse(req, 422, 'invalid_event_date', 'Tanggal acara tidak valid (format YYYY-MM-DD).');
      }

      if (eventId) {
        const mutCheck = await ensureEventMutable(ctx.adminClient, req, eventId);
        if (!mutCheck.ok) return mutCheck.res;

        const { data, error } = await ctx.adminClient
          .from('events')
          .update({
            slug,
            couple_names: coupleNames,
            event_date: eventDate,
            welcome_message: welcomeMessage,
            status,
          })
          .eq('id', eventId)
          .select('*')
          .single();

        if (error) {
          console.error('admin-manage save_event update error:', error.code, error.message);
          if (error.message?.includes('PURGED_EVENT_LOCKED')) {
            return errorResponse(req, 409, 'archive_locked', 'Arsip acara ini sudah dikunci permanen. Buat acara baru untuk menggunakan layanan lagi.');
          }
          if (error.code === '23505') {
            return errorResponse(req, 409, 'slug_taken', 'Slug acara sudah digunakan oleh acara lain.');
          }
          return errorResponse(req, 400, 'save_event_failed', 'Gagal memperbarui data acara.');
        }
        return jsonResponse(req, { event: await decorateEventWithSignedCover(ctx.adminClient, data as Record<string, unknown>) });
      }

      const { data, error } = await ctx.adminClient
        .from('events')
        .insert({
          slug,
          couple_names: coupleNames,
          event_date: eventDate,
          welcome_message: welcomeMessage,
          status,
        })
        .select('*')
        .single();

      if (error) {
        console.error('admin-manage save_event insert error:', error.code, error.message);
        if (error.code === '23505') {
          return errorResponse(req, 409, 'slug_taken', 'Slug acara sudah digunakan oleh acara lain.');
        }
        return errorResponse(req, 400, 'create_event_failed', 'Gagal membuat acara baru.');
      }
      return jsonResponse(req, { event: await decorateEventWithSignedCover(ctx.adminClient, data as Record<string, unknown>) }, 201);
    }

    if (action === 'create_cover_upload_url') {
      const eventId = typeof body.event_id === 'string' ? body.event_id.trim() : '';
      const size = Number(body.size ?? 0);
      const mime = typeof body.mime === 'string' ? body.mime.trim().toLowerCase() : '';

      if (!isValidUuid(eventId)) return errorResponse(req, 400, 'invalid_event_id', 'ID acara tidak valid.');
      if (!ALLOWED_PHOTO_MIMES.has(mime)) {
        return errorResponse(req, 422, 'invalid_cover_mime', 'Foto sampul harus berformat JPG, PNG, atau WebP.');
      }
      if (!Number.isFinite(size) || size <= 0 || size > MAX_PHOTO_BYTES) {
        return errorResponse(req, 422, 'invalid_cover_size', 'Ukuran foto sampul maksimal 10 MB.');
      }

      const mutCheck = await ensureEventMutable(ctx.adminClient, req, eventId);
      if (!mutCheck.ok) return mutCheck.res;

      const coverId = crypto.randomUUID();
      const ext = mimeToExtension(mime);
      const imagePath = `events/${eventId}/cover/${coverId}.${ext}`;
      const { data: signed, error } = await ctx.adminClient.storage
        .from(MEDIA_BUCKET)
        .createSignedUploadUrl(imagePath, { upsert: false });

      if (error || !signed) {
        console.error('create_cover_upload_url sign error:', error?.message);
        return errorResponse(req, 500, 'storage_sign_error', 'Gagal membuat tautan unggah foto sampul.');
      }

      return jsonResponse(req, {
        cover_id: coverId,
        image_path: imagePath,
        upload_token: signed.token,
        signed_url: signed.signedUrl,
      });
    }

    if (action === 'confirm_cover') {
      const eventId = typeof body.event_id === 'string' ? body.event_id.trim() : '';
      const imagePath = typeof body.image_path === 'string' ? body.image_path.trim() : '';
      const settingsParsed = parseCoverSettings(body.cover_settings);

      if (!isValidUuid(eventId)) return errorResponse(req, 400, 'invalid_event_id', 'ID acara tidak valid.');
      if (!isValidCoverPathForEvent(eventId, imagePath)) {
        return errorResponse(req, 403, 'invalid_cover_path', 'Lokasi file foto sampul tidak sesuai acara.');
      }
      if (!settingsParsed.ok) {
        await removeStoragePaths(ctx.adminClient, [imagePath]).catch((e) => console.error(e));
        return errorResponse(req, 422, 'invalid_cover_settings', settingsParsed.error);
      }

      const mutCheck = await ensureEventMutable(ctx.adminClient, req, eventId);
      if (!mutCheck.ok) {
        await removeStoragePaths(ctx.adminClient, [imagePath]).catch((e) => console.error(e));
        return mutCheck.res;
      }

      const { data: blob, error: dlErr } = await ctx.adminClient.storage
        .from(MEDIA_BUCKET)
        .download(imagePath);

      if (dlErr || !blob) {
        return errorResponse(req, 422, 'cover_missing', 'File foto sampul belum terunggah.');
      }

      const bytes = new Uint8Array(await blob.arrayBuffer());
      const detectedMime = detectMediaMimeFromBytes(bytes);
      const headerCheck = inspectImageHeader(bytes);
      if (bytes.byteLength === 0 || bytes.byteLength > MAX_PHOTO_BYTES || !detectedMime || !ALLOWED_PHOTO_MIMES.has(detectedMime)) {
        await removeStoragePaths(ctx.adminClient, [imagePath]).catch((e) => console.error(e));
        return errorResponse(req, 422, 'invalid_cover_file', 'File bukan gambar JPG, PNG, atau WebP asli atau melebihi 10 MB.');
      }
      if (!headerCheck.valid) {
        await removeStoragePaths(ctx.adminClient, [imagePath]).catch((e) => console.error(e));
        return errorResponse(req, 422, 'invalid_cover_file', 'File gambar rusak atau strukturnya tidak valid.');
      }

      const oldPath = mutCheck.event.cover_image_path;
      const cs = settingsParsed.value;
      const { data: updated, error: updErr } = await ctx.adminClient
        .from('events')
        .update({
          cover_image_path: imagePath,
          cover_desktop_x: cs.desktop_x,
          cover_desktop_y: cs.desktop_y,
          cover_desktop_zoom: cs.desktop_zoom,
          cover_mobile_x: cs.mobile_x,
          cover_mobile_y: cs.mobile_y,
          cover_mobile_zoom: cs.mobile_zoom,
        })
        .eq('id', eventId)
        .select(COVER_EVENT_COLUMNS)
        .single();

      if (updErr) {
        console.error('confirm_cover update error:', updErr.message);
        await removeStoragePaths(ctx.adminClient, [imagePath]).catch((e) => console.error(e));
        if (updErr.message?.includes('PURGED_EVENT_LOCKED')) {
          return errorResponse(req, 409, 'archive_locked', 'Arsip acara ini sudah dikunci permanen.');
        }
        return errorResponse(req, 500, 'db_error', 'Gagal menyimpan foto sampul acara.');
      }

      // Hapus file cover lama hanya jika milik event yang sama & berada di prefix /cover/
      if (oldPath && oldPath !== imagePath && isValidCoverPathForEvent(eventId, oldPath)) {
        await removeStoragePaths(ctx.adminClient, [oldPath]).catch((e) => console.error(e));
      }

      return jsonResponse(req, { event: await decorateEventWithSignedCover(ctx.adminClient, updated as Record<string, unknown>) });
    }

    if (action === 'update_cover_settings') {
      const eventId = typeof body.event_id === 'string' ? body.event_id.trim() : '';
      const settingsParsed = parseCoverSettings(body.cover_settings);

      if (!isValidUuid(eventId)) return errorResponse(req, 400, 'invalid_event_id', 'ID acara tidak valid.');
      if (!settingsParsed.ok) {
        return errorResponse(req, 422, 'invalid_cover_settings', settingsParsed.error);
      }

      const mutCheck = await ensureEventMutable(ctx.adminClient, req, eventId);
      if (!mutCheck.ok) return mutCheck.res;

      const cs = settingsParsed.value;
      const { data: updated, error: updErr } = await ctx.adminClient
        .from('events')
        .update({
          cover_desktop_x: cs.desktop_x,
          cover_desktop_y: cs.desktop_y,
          cover_desktop_zoom: cs.desktop_zoom,
          cover_mobile_x: cs.mobile_x,
          cover_mobile_y: cs.mobile_y,
          cover_mobile_zoom: cs.mobile_zoom,
        })
        .eq('id', eventId)
        .select(COVER_EVENT_COLUMNS)
        .single();

      if (updErr) {
        console.error('update_cover_settings error:', updErr.message);
        return errorResponse(req, 500, 'db_error', 'Gagal memperbarui posisi foto sampul.');
      }

      return jsonResponse(req, { event: await decorateEventWithSignedCover(ctx.adminClient, updated as Record<string, unknown>) });
    }

    if (action === 'delete_cover') {
      const eventId = typeof body.event_id === 'string' ? body.event_id.trim() : '';
      if (!isValidUuid(eventId)) return errorResponse(req, 400, 'invalid_event_id', 'ID acara tidak valid.');

      const mutCheck = await ensureEventMutable(ctx.adminClient, req, eventId);
      if (!mutCheck.ok) return mutCheck.res;

      const oldPath = mutCheck.event.cover_image_path;
      const { data: updated, error: updErr } = await ctx.adminClient
        .from('events')
        .update({
          cover_image_path: null,
          cover_desktop_x: 50,
          cover_desktop_y: 20,
          cover_desktop_zoom: 1,
          cover_mobile_x: 50,
          cover_mobile_y: 20,
          cover_mobile_zoom: 1,
        })
        .eq('id', eventId)
        .select(COVER_EVENT_COLUMNS)
        .single();

      if (updErr) {
        console.error('delete_cover update error:', updErr.message);
        return errorResponse(req, 500, 'db_error', 'Gagal menghapus referensi foto sampul.');
      }

      if (oldPath && isValidCoverPathForEvent(eventId, oldPath)) {
        await removeStoragePaths(ctx.adminClient, [oldPath]).catch((e) => console.error(e));
      }

      return jsonResponse(req, { event: await decorateEventWithSignedCover(ctx.adminClient, updated as Record<string, unknown>) });
    }

    if (action === 'list_frames') {
      const eventId = typeof body.event_id === 'string' ? body.event_id.trim() : '';
      if (!isValidUuid(eventId)) return errorResponse(req, 400, 'invalid_event_id', 'ID acara tidak valid.');

      const { data: rows, error } = await ctx.adminClient
        .from('event_frames')
        .select('id, event_id, label, image_path, sort_order, is_active, transform_settings, created_at')
        .eq('event_id', eventId)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true });

      if (error) {
        console.error('admin-manage list_frames error:', error.message);
        return errorResponse(req, 500, 'db_error', 'Gagal memuat daftar bingkai.');
      }

      const paths = (rows ?? []).map((r) => r.image_path).filter(Boolean);
      const urlMap = new Map<string, string>();
      if (paths.length > 0) {
        const { data: signed } = await ctx.adminClient.storage
          .from(MEDIA_BUCKET)
          .createSignedUrls(paths, 180);
        for (const s of signed ?? []) {
          if (s.path && s.signedUrl) urlMap.set(s.path, s.signedUrl);
        }
      }

      return jsonResponse(req, {
        frames: (rows ?? []).map((r) => ({
          ...r,
          image_url: urlMap.get(r.image_path) ?? null,
          transform_settings: extractFrameTransform((r as Record<string, unknown>).transform_settings),
        })),
      });
    }

    if (action === 'create_frame_upload_url') {
      const eventId = typeof body.event_id === 'string' ? body.event_id.trim() : '';
      const label = typeof body.label === 'string' ? body.label.trim() : '';
      const replaceFrameId = typeof body.replace_frame_id === 'string' && body.replace_frame_id.trim()
        ? body.replace_frame_id.trim()
        : null;
      const size = Number(body.size ?? 0);
      const mime = typeof body.mime === 'string' ? body.mime.trim().toLowerCase() : '';

      if (!isValidUuid(eventId)) return errorResponse(req, 400, 'invalid_event_id', 'ID acara tidak valid.');
      if (replaceFrameId && !isValidUuid(replaceFrameId)) {
        return errorResponse(req, 400, 'invalid_frame_id', 'ID bingkai yang diganti tidak valid.');
      }
      if (label.length < 1 || label.length > 60) {
        return errorResponse(req, 422, 'invalid_label', 'Nama bingkai wajib diisi (1-60 karakter).');
      }
      if (!ALLOWED_FRAME_MIMES.has(mime)) {
        return errorResponse(req, 422, 'invalid_frame_mime', 'Bingkai foto harus berformat PNG transparan (.png). JPG dan WebP tidak didukung.');
      }
      if (!Number.isFinite(size) || size <= 0 || size > MAX_PHOTO_BYTES) {
        return errorResponse(req, 422, 'invalid_frame_size', 'Ukuran file bingkai maksimal 10 MB.');
      }

      const mutCheck = await ensureEventMutable(ctx.adminClient, req, eventId);
      if (!mutCheck.ok) return mutCheck.res;

      if (replaceFrameId) {
        const { data: existingFrame, error: existingErr } = await ctx.adminClient
          .from('event_frames')
          .select('id, event_id')
          .eq('id', replaceFrameId)
          .eq('event_id', eventId)
          .maybeSingle();
        if (existingErr) {
          console.error('create_frame_upload_url replace lookup error:', existingErr.message);
          return errorResponse(req, 500, 'db_error', 'Gagal memeriksa bingkai yang akan diganti.');
        }
        if (!existingFrame) {
          return errorResponse(req, 404, 'frame_not_found', 'Bingkai yang akan diganti tidak ditemukan pada acara ini.');
        }
      }

      const frameId = crypto.randomUUID();
      const imagePath = `events/${eventId}/frames/${frameId}.png`;
      const { data: signed, error } = await ctx.adminClient.storage
        .from(MEDIA_BUCKET)
        .createSignedUploadUrl(imagePath, { upsert: false });

      if (error || !signed) {
        console.error('create_frame_upload_url sign error:', error?.message);
        return errorResponse(req, 500, 'storage_sign_error', 'Gagal membuat tautan unggah bingkai.');
      }

      return jsonResponse(req, {
        frame_id: frameId,
        replace_frame_id: replaceFrameId,
        image_path: imagePath,
        upload_token: signed.token,
        signed_url: signed.signedUrl,
      });
    }

    if (action === 'confirm_frame') {
      const eventId = typeof body.event_id === 'string' ? body.event_id.trim() : '';
      const frameId = typeof body.frame_id === 'string' ? body.frame_id.trim() : '';
      const replaceFrameId = typeof body.replace_frame_id === 'string' && body.replace_frame_id.trim()
        ? body.replace_frame_id.trim()
        : null;
      const label = typeof body.label === 'string' ? body.label.trim() : '';
      const imagePath = typeof body.image_path === 'string' ? body.image_path.trim() : '';
      const sortOrder = Number.isFinite(Number(body.sort_order)) ? Number(body.sort_order) : 0;
      const transformParsed = parseFrameTransformSettings(body.transform_settings);

      if (!isValidUuid(eventId) || !isValidUuid(frameId)) {
        return errorResponse(req, 400, 'invalid_ids', 'ID acara atau ID bingkai tidak valid.');
      }
      if (replaceFrameId && !isValidUuid(replaceFrameId)) {
        return errorResponse(req, 400, 'invalid_frame_id', 'ID bingkai yang diganti tidak valid.');
      }
      if (label.length < 1 || label.length > 60) {
        return errorResponse(req, 422, 'invalid_label', 'Nama bingkai wajib diisi (1-60 karakter).');
      }
      if (!isValidFramePathForEvent(eventId, imagePath, frameId)) {
        return errorResponse(req, 403, 'invalid_path', 'Lokasi file bingkai tidak sesuai acara.');
      }
      if (!transformParsed.ok) {
        await removeStoragePaths(ctx.adminClient, [imagePath]).catch((e) => console.error(e));
        return errorResponse(req, 422, 'invalid_frame_transform', transformParsed.error);
      }

      const mutCheck = await ensureEventMutable(ctx.adminClient, req, eventId);
      if (!mutCheck.ok) {
        await removeStoragePaths(ctx.adminClient, [imagePath]).catch((e) => console.error(e));
        return mutCheck.res;
      }

      const { data: blob, error: dlErr } = await ctx.adminClient.storage
        .from(MEDIA_BUCKET)
        .download(imagePath);

      if (dlErr || !blob) {
        return errorResponse(req, 422, 'frame_missing', 'File bingkai belum terunggah.');
      }

      const bytes = new Uint8Array(await blob.arrayBuffer());
      if (bytes.byteLength === 0 || bytes.byteLength > MAX_PHOTO_BYTES || detectMediaMimeFromBytes(bytes) !== 'image/png') {
        await removeStoragePaths(ctx.adminClient, [imagePath]).catch((e) => console.error(e));
        return errorResponse(req, 422, 'invalid_frame_png', 'File bingkai bukan gambar PNG asli atau melebihi 10 MB.');
      }

      const pngMeta = inspectPngFrame(bytes);
      if (!pngMeta.valid) {
        await removeStoragePaths(ctx.adminClient, [imagePath]).catch((e) => console.error(e));
        if (pngMeta.reason === 'invalid_aspect_ratio') {
          return errorResponse(
            req,
            422,
            'invalid_frame_ratio',
            'Bingkai foto wajib berasio 4:5 (contoh: 1200x1500 px atau 1600x2000 px).',
          );
        }
        if (pngMeta.reason === 'missing_transparency') {
          return errorResponse(
            req,
            422,
            'frame_not_transparent',
            'File PNG bingkai wajib memiliki latar transparan (alpha channel).',
          );
        }
        return errorResponse(req, 422, 'invalid_frame_png', 'Struktur file PNG bingkai tidak valid atau rusak.');
      }

      let frameRow: Record<string, unknown> | null = null;
      if (replaceFrameId) {
        const { data: existingFrame, error: findErr } = await ctx.adminClient
          .from('event_frames')
          .select('id, event_id, image_path')
          .eq('id', replaceFrameId)
          .eq('event_id', eventId)
          .maybeSingle();

        if (findErr) {
          await removeStoragePaths(ctx.adminClient, [imagePath]).catch((e) => console.error(e));
          return errorResponse(req, 500, 'db_error', 'Gagal memeriksa bingkai yang akan diganti.');
        }
        if (!existingFrame) {
          await removeStoragePaths(ctx.adminClient, [imagePath]).catch((e) => console.error(e));
          return errorResponse(req, 404, 'frame_not_found', 'Bingkai yang akan diganti tidak ditemukan pada acara ini.');
        }

        const oldPath = existingFrame.image_path;
        const { data: updatedFrame, error: updErr } = await ctx.adminClient
          .from('event_frames')
          .update({
            label,
            image_path: imagePath,
            transform_settings: transformParsed.value,
          })
          .eq('id', replaceFrameId)
          .eq('event_id', eventId)
          .select('*')
          .single();

        if (updErr) {
          console.error('confirm_frame replace update error:', updErr.message);
          await removeStoragePaths(ctx.adminClient, [imagePath]).catch((e) => console.error(e));
          if (updErr.message?.includes('PURGED_EVENT_LOCKED')) {
            return errorResponse(req, 409, 'archive_locked', 'Arsip acara ini sudah dikunci permanen. Buat acara baru untuk menggunakan layanan lagi.');
          }
          return errorResponse(req, 500, 'db_error', 'Gagal mengganti bingkai acara.');
        }

        // Hapus file bingkai lama hanya jika milik event yang sama & lolos validasi prefix /frames/
        if (oldPath && oldPath !== imagePath && isValidFramePathForEvent(eventId, oldPath)) {
          await removeStoragePaths(ctx.adminClient, [oldPath]).catch((e) => console.error(e));
        }
        frameRow = updatedFrame as Record<string, unknown>;
      } else {
        const { data: insertedFrame, error: insertErr } = await ctx.adminClient
          .from('event_frames')
          .insert({
            id: frameId,
            event_id: eventId,
            label,
            image_path: imagePath,
            sort_order: sortOrder,
            is_active: true,
            transform_settings: transformParsed.value,
          })
          .select('*')
          .single();

        if (insertErr) {
          console.error('confirm_frame insert error:', insertErr.message);
          await removeStoragePaths(ctx.adminClient, [imagePath]).catch((e) => console.error(e));
          if (insertErr.message?.includes('PURGED_EVENT_LOCKED')) {
            return errorResponse(req, 409, 'archive_locked', 'Arsip acara ini sudah dikunci permanen. Buat acara baru untuk menggunakan layanan lagi.');
          }
          return errorResponse(req, 500, 'db_error', 'Gagal menyimpan bingkai acara.');
        }
        frameRow = insertedFrame as Record<string, unknown>;
      }

      const { data: signed } = await ctx.adminClient.storage
        .from(MEDIA_BUCKET)
        .createSignedUrl(imagePath, 180);

      return jsonResponse(
        req,
        {
          frame: {
            ...frameRow,
            image_url: signed?.signedUrl ?? null,
            transform_settings: extractFrameTransform(frameRow.transform_settings),
          },
        },
        replaceFrameId ? 200 : 201,
      );
    }

    if (action === 'update_frame_settings') {
      const eventId = typeof body.event_id === 'string' ? body.event_id.trim() : '';
      const frameId = typeof body.frame_id === 'string' ? body.frame_id.trim() : '';
      const labelRaw = typeof body.label === 'string' ? body.label.trim() : '';
      const transformParsed = parseFrameTransformSettings(body.transform_settings);

      if (!isValidUuid(eventId) || !isValidUuid(frameId)) {
        return errorResponse(req, 400, 'invalid_ids', 'ID acara atau ID bingkai tidak valid.');
      }
      if (!transformParsed.ok) {
        return errorResponse(req, 422, 'invalid_frame_transform', transformParsed.error);
      }
      if (labelRaw && (labelRaw.length < 1 || labelRaw.length > 60)) {
        return errorResponse(req, 422, 'invalid_label', 'Nama bingkai wajib 1-60 karakter.');
      }

      const mutCheck = await ensureEventMutable(ctx.adminClient, req, eventId);
      if (!mutCheck.ok) return mutCheck.res;

      const patch: Record<string, unknown> = {
        transform_settings: transformParsed.value,
      };
      if (labelRaw) patch.label = labelRaw;

      const { data: updatedFrame, error: updErr } = await ctx.adminClient
        .from('event_frames')
        .update(patch)
        .eq('id', frameId)
        .eq('event_id', eventId)
        .select('*')
        .maybeSingle();

      if (updErr) {
        console.error('update_frame_settings error:', updErr.message);
        return errorResponse(req, 500, 'db_error', 'Gagal memperbarui posisi bingkai.');
      }
      if (!updatedFrame) {
        return errorResponse(req, 404, 'frame_not_found', 'Bingkai tidak ditemukan pada acara ini.');
      }

      const { data: signed } = await ctx.adminClient.storage
        .from(MEDIA_BUCKET)
        .createSignedUrl(updatedFrame.image_path, 180);

      return jsonResponse(req, {
        frame: {
          ...updatedFrame,
          image_url: signed?.signedUrl ?? null,
          transform_settings: extractFrameTransform(updatedFrame.transform_settings),
        },
      });
    }

    if (action === 'delete_frame') {
      const frameId = typeof body.frame_id === 'string' ? body.frame_id.trim() : '';
      const eventId = typeof body.event_id === 'string' && body.event_id.trim() ? body.event_id.trim() : null;
      if (!isValidUuid(frameId)) return errorResponse(req, 400, 'invalid_frame_id', 'ID bingkai tidak valid.');
      if (eventId && !isValidUuid(eventId)) return errorResponse(req, 400, 'invalid_event_id', 'ID acara tidak valid.');

      let query = ctx.adminClient
        .from('event_frames')
        .select('id, event_id, image_path')
        .eq('id', frameId);
      if (eventId) query = query.eq('event_id', eventId);

      const { data: frameRow, error: findErr } = await query.maybeSingle();

      if (findErr || !frameRow) {
        return errorResponse(req, 404, 'frame_not_found', 'Bingkai tidak ditemukan.');
      }

      const mutCheck = await ensureEventMutable(ctx.adminClient, req, frameRow.event_id);
      if (!mutCheck.ok) return mutCheck.res;

      const { error: delErr } = await ctx.adminClient
        .from('event_frames')
        .delete()
        .eq('id', frameId)
        .eq('event_id', frameRow.event_id);

      if (delErr) return errorResponse(req, 500, 'db_error', 'Gagal menghapus bingkai.');

      if (frameRow.image_path && isValidFramePathForEvent(frameRow.event_id, frameRow.image_path)) {
        await removeStoragePaths(ctx.adminClient, [frameRow.image_path]).catch((e) => console.error(e));
      }
      return jsonResponse(req, { deleted: true, frame_id: frameId });
    }

    if (action === 'list_memories') {
      const eventId = typeof body.event_id === 'string' ? body.event_id.trim() : '';
      if (!isValidUuid(eventId)) return errorResponse(req, 400, 'invalid_event_id', 'ID acara tidak valid.');

      let limit = Number(body.limit ?? 200);
      let offset = Number(body.offset ?? 0);
      if (!Number.isFinite(limit) || limit < 1) limit = 200;
      if (limit > 500) limit = 500;
      if (!Number.isFinite(offset) || offset < 0) offset = 0;

      const { data: rows, count, error } = await ctx.adminClient
        .from('memories')
        .select('id, event_id, guest_name, wish, photo_path, audio_path, status, frame_id, submitted_at, hidden_at', { count: 'exact' })
        .eq('event_id', eventId)
        .order('submitted_at', { ascending: false })
        .range(offset, offset + limit - 1);

      if (error) {
        console.error('admin-manage list_memories error:', error.message);
        return errorResponse(req, 500, 'db_error', 'Gagal memuat kiriman tamu.');
      }

      const mediaPaths: string[] = [];
      for (const r of rows ?? []) {
        if (r.photo_path) mediaPaths.push(r.photo_path);
        if (r.audio_path) mediaPaths.push(r.audio_path);
      }

      const urlMap = new Map<string, string>();
      const ADMIN_TTL = 120;
      for (let i = 0; i < mediaPaths.length; i += 100) {
        const { data: signed } = await ctx.adminClient.storage
          .from(MEDIA_BUCKET)
          .createSignedUrls(mediaPaths.slice(i, i + 100), ADMIN_TTL);
        for (const s of signed ?? []) {
          if (s.path && s.signedUrl) urlMap.set(s.path, s.signedUrl);
        }
      }

      return jsonResponse(req, {
        memories: (rows ?? []).map((r) => ({
          ...r,
          photo_url: urlMap.get(r.photo_path) ?? null,
          audio_url: r.audio_path ? (urlMap.get(r.audio_path) ?? null) : null,
        })),
        total_count: count ?? (rows ?? []).length,
        has_more: offset + (rows ?? []).length < (count ?? 0),
        urls_expire_at: new Date(Date.now() + ADMIN_TTL * 1000).toISOString(),
      });
    }

    if (action === 'moderate_memory') {
      const memoryId = typeof body.memory_id === 'string' ? body.memory_id.trim() : '';
      const decision = typeof body.decision === 'string' ? body.decision.trim() : '';
      if (!isValidUuid(memoryId)) return errorResponse(req, 400, 'invalid_memory_id', 'ID kiriman tidak valid.');
      if (!['hide', 'unhide', 'delete'].includes(decision)) {
        return errorResponse(req, 400, 'invalid_decision', 'Keputusan harus hide, unhide, atau delete.');
      }

      const { data: memRow, error: findErr } = await ctx.adminClient
        .from('memories')
        .select('id, photo_path, audio_path')
        .eq('id', memoryId)
        .maybeSingle();

      if (findErr || !memRow) {
        return errorResponse(req, 404, 'memory_not_found', 'Kiriman tidak ditemukan.');
      }

      if (decision === 'delete') {
        await removeStoragePaths(ctx.adminClient, [memRow.photo_path, memRow.audio_path]);
        const { error: delErr } = await ctx.adminClient.from('memories').delete().eq('id', memoryId);
        if (delErr) return errorResponse(req, 500, 'db_error', 'Gagal menghapus kiriman.');
        return jsonResponse(req, { memory_id: memoryId, deleted: true });
      }

      const isHide = decision === 'hide';
      const { data: updated, error: updErr } = await ctx.adminClient
        .from('memories')
        .update({
          status: isHide ? 'rejected' : 'approved',
          hidden_at: isHide ? new Date().toISOString() : null,
          hidden_by: isHide ? ctx.userId : null,
        })
        .eq('id', memoryId)
        .select('id, status, hidden_at')
        .single();

      if (updErr) return errorResponse(req, 500, 'db_error', 'Gagal mengubah status kiriman.');
      return jsonResponse(req, { memory: updated });
    }

    if (action === 'export_event') {
      const eventId = typeof body.event_id === 'string' ? body.event_id.trim() : '';
      if (!isValidUuid(eventId)) return errorResponse(req, 400, 'invalid_event_id', 'ID acara tidak valid.');

      const { data: eventRow } = await ctx.adminClient
        .from('events')
        .select('*')
        .eq('id', eventId)
        .maybeSingle();

      if (!eventRow) return errorResponse(req, 404, 'event_not_found', 'Acara tidak ditemukan.');

      const pageSize = 1000;
      const memories: Array<{
        id: string;
        guest_name: string;
        wish: string;
        status: string;
        submitted_at: string;
        frame_id: string | null;
        photo_path: string;
        audio_path: string | null;
      }> = [];
      for (let offset = 0; ; offset += pageSize) {
        const { data: batch, error: memErr } = await ctx.adminClient
          .from('memories')
          .select('id, guest_name, wish, status, submitted_at, frame_id, photo_path, audio_path')
          .eq('event_id', eventId)
          .order('submitted_at', { ascending: false })
          .range(offset, offset + pageSize - 1);

        if (memErr) {
          console.error('admin-manage export_event memories error:', memErr.message);
          return errorResponse(req, 500, 'db_error', 'Gagal mengekspor daftar kenangan.');
        }
        if (!batch || batch.length === 0) break;
        memories.push(...batch);
        if (batch.length < pageSize) break;
      }

      const mediaPaths: string[] = [];
      for (const m of memories ?? []) {
        if (m.photo_path) mediaPaths.push(m.photo_path);
        if (m.audio_path) mediaPaths.push(m.audio_path);
      }

      const urlMap = new Map<string, string>();
      for (let i = 0; i < mediaPaths.length; i += 100) {
        const { data: signed } = await ctx.adminClient.storage
          .from(MEDIA_BUCKET)
          .createSignedUrls(mediaPaths.slice(i, i + 100), 300);
        for (const s of signed ?? []) {
          if (s.path && s.signedUrl) urlMap.set(s.path, s.signedUrl);
        }
      }

      return jsonResponse(req, {
        brand: 'digitalk by momentalk',
        exported_at: new Date().toISOString(),
        event: eventRow,
        memories: (memories ?? []).map((m) => ({
          ...m,
          photo_url: urlMap.get(m.photo_path) ?? null,
          audio_url: m.audio_path ? (urlMap.get(m.audio_path) ?? null) : null,
        })),
      });
    }

    if (action === 'delete_event') {
      const eventId = typeof body.event_id === 'string' ? body.event_id.trim() : '';
      if (!isValidUuid(eventId)) return errorResponse(req, 400, 'invalid_event_id', 'ID acara tidak valid.');

      const mutCheck = await ensureEventMutable(ctx.adminClient, req, eventId);
      if (!mutCheck.ok) return mutCheck.res;

      const { data: allMediaPaths, error: pathsErr } = await ctx.adminClient.rpc(
        'rpc_get_event_all_media_paths',
        { p_event_id: eventId },
      );

      if (pathsErr) {
        console.error('admin-manage delete_event paths error:', pathsErr.message);
        return errorResponse(req, 500, 'db_error', 'Gagal mengumpulkan daftar file media acara.');
      }

      const paths = Array.isArray(allMediaPaths) ? allMediaPaths : [];
      await removeStoragePaths(ctx.adminClient, paths);
      const { error: delErr } = await ctx.adminClient.from('events').delete().eq('id', eventId);
      if (delErr) return errorResponse(req, 500, 'db_error', 'Gagal menghapus acara.');

      return jsonResponse(req, { deleted: true, event_id: eventId, removed_paths: paths.length });
    }

    return errorResponse(req, 400, 'unknown_action', 'Aksi admin tidak dikenal.');
  } catch (err) {
    console.error('admin-manage error:', err);
    return errorResponse(req, 500, 'internal_error', 'Terjadi kesalahan pada layanan admin.');
  }
});
