import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.49.4';
import { errorResponse } from './cors.ts';
import { collectSecretKeysFromEnv, resolveApiKeyFromJsonDict } from './keys.ts';

export const MEDIA_BUCKET = 'digitalk-media';
export { collectSecretKeysFromEnv, resolveApiKeyFromJsonDict };

export function getSupabaseUrl(): string {
  const url = Deno.env.get('SUPABASE_URL');
  if (!url) throw new Error('SUPABASE_URL is missing');
  return url;
}

export function getServiceKey(): string {
  const key = resolveApiKeyFromJsonDict(
    Deno.env.get('SUPABASE_SECRET_KEYS'),
    (name) => Deno.env.get(name),
    ['SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY'],
  );
  if (!key) throw new Error('SUPABASE_SECRET_KEYS / SUPABASE_SERVICE_ROLE_KEY is missing');
  return key;
}

export function getValidSecretKeys(): string[] {
  return collectSecretKeysFromEnv((name) => Deno.env.get(name));
}

export function getPublishableOrAnonKey(): string {
  const key = resolveApiKeyFromJsonDict(
    Deno.env.get('SUPABASE_PUBLISHABLE_KEYS'),
    (name) => Deno.env.get(name),
    ['SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_ANON_KEY'],
  );
  if (!key) throw new Error('SUPABASE_PUBLISHABLE_KEYS / SUPABASE_ANON_KEY is missing');
  return key;
}

let warnedMissingPepper = false;
export async function getRateLimitPepper(): Promise<string> {
  const configured = Deno.env.get('RATE_LIMIT_PEPPER')?.trim();
  if (configured) return configured;

  if (!warnedMissingPepper) {
    warnedMissingPepper = true;
    console.warn('RATE_LIMIT_PEPPER is not set; using derived fallback key for local/transitional safety.');
  }
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`digitalk-rate-limit-fallback:${getServiceKey()}`),
  );
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function getAdminClient(): SupabaseClient {
  return createClient(getSupabaseUrl(), getServiceKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export interface AdminContext {
  userId: string;
  email: string | null;
  aal: string;
  adminClient: SupabaseClient;
}

/**
 * Memastikan pemanggil adalah akun admin Momentalk yang sudah lolos login DAN kunci ganda (aal2).
 */
export async function requireAdminAal2(
  req: Request,
): Promise<{ ok: true; ctx: AdminContext } | { ok: false; res: Response }> {
  const authHeader = req.headers.get('authorization') ?? '';
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();

  if (!token) {
    return {
      ok: false,
      res: errorResponse(req, 401, 'unauthorized', 'Silakan masuk sebagai admin terlebih dahulu.'),
    };
  }

  const userClient = createClient(getSupabaseUrl(), getPublishableOrAnonKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });

  const { data: claimsData, error: claimsError } = await userClient.auth.getClaims(token);
  const claims = claimsData?.claims as Record<string, unknown> | undefined;

  if (claimsError || !claims || typeof claims.sub !== 'string') {
    return {
      ok: false,
      res: errorResponse(req, 401, 'invalid_token', 'Sesi login admin tidak valid atau sudah berakhir.'),
    };
  }

  const { data: userData, error: userError } = await userClient.auth.getUser(token);
  if (userError || !userData.user || userData.user.id !== claims.sub) {
    return {
      ok: false,
      res: errorResponse(req, 401, 'invalid_session', 'Sesi admin sudah tidak aktif. Silakan masuk ulang.'),
    };
  }

  if (claims.is_anonymous === true || userData.user.is_anonymous) {
    return {
      ok: false,
      res: errorResponse(req, 403, 'forbidden', 'Akun anonim tidak diizinkan mengakses ruang admin.'),
    };
  }

  const adminClient = getAdminClient();
  const { data: profile, error: profileError } = await adminClient
    .from('admin_profiles')
    .select('user_id')
    .eq('user_id', userData.user.id)
    .maybeSingle();

  if (profileError || !profile) {
    return {
      ok: false,
      res: errorResponse(req, 403, 'not_admin', 'Akun ini tidak terdaftar sebagai admin Momentalk.'),
    };
  }

  const aal = typeof claims.aal === 'string' ? claims.aal : 'aal1';
  if (aal !== 'aal2') {
    return {
      ok: false,
      res: errorResponse(
        req,
        403,
        'mfa_required',
        'Verifikasi kunci ganda (kode 6 digit Authenticator) wajib diselesaikan terlebih dahulu.',
      ),
    };
  }

  return {
    ok: true,
    ctx: {
      userId: userData.user.id,
      email: userData.user.email ?? null,
      aal,
      adminClient,
    },
  };
}
