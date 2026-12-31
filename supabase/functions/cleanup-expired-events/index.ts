import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { runCleanup } from '../_shared/cleanup.ts';
import { errorResponse, jsonResponse } from '../_shared/cors.ts';
import { constantTimeEqual } from '../_shared/media.ts';
import { getAdminClient, getValidSecretKeys, MEDIA_BUCKET } from '../_shared/supabase.ts';

async function isAuthorizedCleanupRequest(req: Request): Promise<boolean> {
  const cronSecret = Deno.env.get('CLEANUP_CRON_SECRET')?.trim() ?? '';
  const headerSecret = req.headers.get('x-cleanup-secret')?.trim() ?? '';
  if (cronSecret && headerSecret && (await constantTimeEqual(headerSecret, cronSecret))) {
    return true;
  }

  const secretKeys = getValidSecretKeys();
  if (secretKeys.length === 0) return false;

  const bearer = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  const apiKey = req.headers.get('apikey')?.trim() ?? '';

  for (const key of secretKeys) {
    if (bearer && (await constantTimeEqual(bearer, key))) return true;
    if (apiKey && (await constantTimeEqual(apiKey, key))) return true;
  }

  return false;
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return errorResponse(req, 405, 'method_not_allowed', 'Gunakan metode POST.');
  }

  if (!(await isAuthorizedCleanupRequest(req))) {
    return errorResponse(req, 401, 'unauthorized', 'Akses pembersih otomatis ditolak.');
  }

  try {
    const adminClient = getAdminClient();
    const result = await runCleanup(adminClient, { bucketName: MEDIA_BUCKET });

    if (!result.ok) {
      return errorResponse(
        req,
        result.status ?? 500,
        result.code ?? 'cleanup_error',
        result.message ?? 'Terjadi kesalahan pada pembersih otomatis.',
      );
    }

    return jsonResponse(req, result);
  } catch (err) {
    console.error('cleanup-expired-events error:', err);
    return errorResponse(req, 500, 'internal_error', 'Terjadi kesalahan pada pembersih otomatis.');
  }
});
