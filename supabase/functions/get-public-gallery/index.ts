import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import {
  enforceAllowedOrigin,
  errorResponse,
  handleCorsPreflight,
  jsonResponse,
  requireJsonContentType,
} from '../_shared/cors.ts';
import {
  extractCoverSettingsFromRow,
  extractFrameTransform,
  getTrustedClientIp,
  hmacSha256Hex,
  isValidSlug,
  sanitizePostgrestSearch,
} from '../_shared/media.ts';
import { getAdminClient, getRateLimitPepper, MEDIA_BUCKET } from '../_shared/supabase.ts';

Deno.serve(async (req: Request) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  const originErr = enforceAllowedOrigin(req);
  if (originErr) return originErr;

  if (req.method !== 'GET' && req.method !== 'POST') {
    return errorResponse(req, 405, 'method_not_allowed', 'Gunakan GET atau POST.');
  }

  const ctErr = requireJsonContentType(req);
  if (ctErr) return ctErr;

  try {
    const url = new URL(req.url);
    let slug = url.searchParams.get('slug')?.trim().toLowerCase() ?? '';
    let search = url.searchParams.get('q')?.trim() ?? '';
    let limit = Number(url.searchParams.get('limit') ?? '50');
    let offset = Number(url.searchParams.get('offset') ?? '0');

    if (req.method === 'POST') {
      const body = await req.json().catch(() => ({}));
      if (typeof body.slug === 'string') slug = body.slug.trim().toLowerCase();
      if (typeof body.q === 'string') search = body.q.trim();
      if (body.limit !== undefined) limit = Number(body.limit);
      if (body.offset !== undefined) offset = Number(body.offset);
    }

    if (!Number.isFinite(limit) || limit < 1) limit = 50;
    if (limit > 200) limit = 200;
    if (!Number.isFinite(offset) || offset < 0) offset = 0;

    if (slug && !isValidSlug(slug)) {
      return errorResponse(req, 400, 'invalid_slug', 'Format tautan acara tidak valid.');
    }

    const adminClient = getAdminClient();
    const pepper = await getRateLimitPepper();
    const ipHash = await hmacSha256Hex(pepper, `gallery:${getTrustedClientIp(req.headers)}`);

    const { data: allowed, error: rlErr } = await adminClient.rpc('rpc_check_rate_limit', {
      p_bucket_key: `gal:${ipHash}`,
      p_max_hits: 180,
      p_window_seconds: 60,
    });
    if (rlErr) {
      console.error('rpc_check_rate_limit (gallery) error:', rlErr.message);
      return errorResponse(req, 503, 'rate_limit_unavailable', 'Layanan sedang sibuk. Coba beberapa saat lagi.');
    }
    if (allowed === false) {
      return errorResponse(req, 429, 'rate_limited', 'Terlalu banyak permintaan. Coba beberapa saat lagi.');
    }

    let eventQuery = adminClient
      .from('events')
      .select('id, slug, couple_names, event_date, welcome_message, cover_image_path, cover_desktop_x, cover_desktop_y, cover_desktop_zoom, cover_mobile_x, cover_mobile_y, cover_mobile_zoom, purge_at')
      .eq('status', 'active');

    if (slug) {
      eventQuery = eventQuery.eq('slug', slug);
    } else {
      eventQuery = eventQuery.order('created_at', { ascending: false }).limit(1);
    }

    const { data: eventRow, error: eventErr } = await eventQuery.maybeSingle();
    if (eventErr) {
      console.error('get-public-gallery event error:', eventErr.message);
      return errorResponse(req, 500, 'db_error', 'Gagal memuat informasi acara.');
    }
    if (!eventRow) {
      return errorResponse(req, 404, 'event_not_found', 'Acara tidak ditemukan atau belum aktif.');
    }

    const { data: frameRows, error: framesErr } = await adminClient
      .from('event_frames')
      .select('id, label, image_path, sort_order, transform_settings')
      .eq('event_id', eventRow.id)
      .eq('is_active', true)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true });

    if (framesErr) {
      console.error('get-public-gallery frames error:', framesErr.message);
      return errorResponse(req, 500, 'db_error', 'Gagal memuat daftar bingkai acara.');
    }

    let memQuery = adminClient
      .from('memories')
      .select('id, guest_name, wish, photo_path, audio_path, frame_id, submitted_at', { count: 'exact' })
      .eq('event_id', eventRow.id)
      .eq('status', 'approved')
      .order('submitted_at', { ascending: false })
      .range(offset, offset + limit - 1);

    const safeQ = sanitizePostgrestSearch(search);
    if (safeQ) {
      memQuery = memQuery.or(`guest_name.ilike.%${safeQ}%,wish.ilike.%${safeQ}%`);
    }

    const { data: memRows, count, error: memErr } = await memQuery;
    if (memErr) {
      console.error('get-public-gallery memories error:', memErr.message);
      return errorResponse(req, 500, 'db_error', 'Gagal memuat daftar kenangan.');
    }

    const mediaPaths: string[] = [];
    if (eventRow.cover_image_path) mediaPaths.push(eventRow.cover_image_path);
    for (const f of frameRows ?? []) {
      if (f.image_path) mediaPaths.push(f.image_path);
    }
    for (const m of memRows ?? []) {
      if (m.photo_path) mediaPaths.push(m.photo_path);
      if (m.audio_path) mediaPaths.push(m.audio_path);
    }

    const signedUrlMap = new Map<string, string>();
    const TTL_SECONDS = 180;

    if (mediaPaths.length > 0) {
      for (let i = 0; i < mediaPaths.length; i += 100) {
        const batch = mediaPaths.slice(i, i + 100);
        const { data: signedList, error: signErr } = await adminClient.storage
          .from(MEDIA_BUCKET)
          .createSignedUrls(batch, TTL_SECONDS);
        if (signErr) {
          console.error('createSignedUrls error:', signErr.message);
          continue;
        }
        for (const item of signedList ?? []) {
          if (item.path && item.signedUrl) {
            signedUrlMap.set(item.path, item.signedUrl);
          }
        }
      }
    }

    const frames = (frameRows ?? []).map((f) => ({
      id: f.id,
      label: f.label,
      sort_order: f.sort_order,
      image_url: signedUrlMap.get(f.image_path) ?? null,
      transform_settings: extractFrameTransform((f as Record<string, unknown>).transform_settings),
    }));

    const items = (memRows ?? []).map((m) => ({
      id: m.id,
      guest_name: m.guest_name,
      wish: m.wish,
      frame_id: m.frame_id,
      submitted_at: m.submitted_at,
      photo_url: signedUrlMap.get(m.photo_path) ?? null,
      audio_url: m.audio_path ? (signedUrlMap.get(m.audio_path) ?? null) : null,
    }));

    const urlsExpireAt = new Date(Date.now() + TTL_SECONDS * 1000).toISOString();

    return jsonResponse(req, {
      event: {
        id: eventRow.id,
        slug: eventRow.slug,
        couple_names: eventRow.couple_names,
        event_date: eventRow.event_date,
        welcome_message: eventRow.welcome_message,
        cover_image_url: eventRow.cover_image_path
          ? (signedUrlMap.get(eventRow.cover_image_path) ?? null)
          : null,
        cover_settings: extractCoverSettingsFromRow(eventRow as Record<string, unknown>),
        purge_at: eventRow.purge_at,
      },
      frames,
      items,
      total_count: count ?? items.length,
      has_more: offset + items.length < (count ?? 0),
      urls_expire_at: urlsExpireAt,
    });
  } catch (err) {
    console.error('get-public-gallery error:', err);
    return errorResponse(req, 500, 'internal_error', 'Terjadi kesalahan saat memuat album.');
  }
});
