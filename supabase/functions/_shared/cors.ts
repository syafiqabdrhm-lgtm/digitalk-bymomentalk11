export function parseAllowedOrigins(rawAllowed = ''): string[] {
  return rawAllowed
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter((s) => Boolean(s) && s !== '*');
}

export function isLocalSupabaseUrl(url = ''): boolean {
  return /^https?:\/\/(127\.0\.0\.1|localhost|kong)(:\d+)?(\/|$)/i.test(url.trim());
}

export function resolveAllowedOrigin(
  requestOrigin: string,
  rawAllowed = '',
  supabaseUrl = '',
): string | null {
  const normalizedOrigin = requestOrigin.trim().replace(/\/+$/, '');
  if (!normalizedOrigin) return null;

  const allowedList = parseAllowedOrigins(rawAllowed);
  if (allowedList.length > 0) {
    return allowedList.includes(normalizedOrigin) ? normalizedOrigin : null;
  }

  // Tanpa wildcard: hanya izinkan localhost/127.0.0.1 ketika terhubung ke stack Supabase lokal.
  if (
    isLocalSupabaseUrl(supabaseUrl) &&
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(normalizedOrigin)
  ) {
    return normalizedOrigin;
  }

  return null;
}

export function getCorsHeaders(req: Request): Record<string, string> {
  const rawAllowed = Deno.env.get('ALLOWED_ORIGINS') ?? '';
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const requestOrigin = req.headers.get('origin') ?? '';
  const matchedOrigin = resolveAllowedOrigin(requestOrigin, rawAllowed, supabaseUrl);

  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cleanup-secret',
    'Vary': 'Origin',
  };

  if (matchedOrigin) {
    headers['Access-Control-Allow-Origin'] = matchedOrigin;
  }

  return headers;
}

function originForbiddenResponse(): Response {
  return new Response(
    JSON.stringify({ error: { code: 'origin_not_allowed', message: 'Origin tidak diizinkan.' } }),
    {
      status: 403,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Vary': 'Origin',
      },
    },
  );
}

export function enforceAllowedOrigin(req: Request): Response | null {
  const requestOrigin = req.headers.get('origin') ?? '';
  if (!requestOrigin) return null;

  const headers = getCorsHeaders(req);
  if (!headers['Access-Control-Allow-Origin']) {
    return originForbiddenResponse();
  }
  return null;
}

export function requireJsonContentType(req: Request): Response | null {
  if (req.method !== 'POST') return null;
  const ct = (req.headers.get('content-type') ?? '').toLowerCase();
  if (!ct.includes('application/json')) {
    return errorResponse(req, 415, 'unsupported_media_type', 'Content-Type harus application/json.');
  }
  return null;
}

export function handleCorsPreflight(req: Request): Response | null {
  if (req.method !== 'OPTIONS') return null;

  const originErr = enforceAllowedOrigin(req);
  if (originErr) return originErr;

  return new Response('ok', { status: 200, headers: getCorsHeaders(req) });
}

export function jsonResponse(
  req: Request,
  body: unknown,
  status = 200,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...getCorsHeaders(req),
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export function errorResponse(
  req: Request,
  status: number,
  code: string,
  message: string,
): Response {
  return jsonResponse(req, { error: { code, message } }, status);
}
