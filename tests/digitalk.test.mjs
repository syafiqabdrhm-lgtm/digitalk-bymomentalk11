import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as media from '../supabase/functions/_shared/media.ts';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.join(__dirname, '..');

const DigitalkZip = require('../digitalk_by_momentalk/js/zip.js');
const DigitalkUpload = require('../digitalk_by_momentalk/js/upload.js');
const DigitalkFrames = require('../digitalk_by_momentalk/js/frames.js');
const DigitalkDemoDb = require('../digitalk_by_momentalk/js/demo-db.js');
const DigitalkAlbum = require('../digitalk_by_momentalk/js/album.js');
const DigitalkHeroCover = require('../digitalk_by_momentalk/js/hero-cover.js');
const DigitalkCapture = require('../digitalk_by_momentalk/js/capture.js');
const DigitalkAdmin = require('../digitalk_by_momentalk/js/admin.js');

function readAllFrontendJs() {
  const jsDir = path.join(rootDir, 'digitalk_by_momentalk', 'js');
  return fs.readdirSync(jsDir)
    .filter((f) => f.endsWith('.js'))
    .sort()
    .map((f) => fs.readFileSync(path.join(jsDir, f), 'utf8'))
    .join('\n');
}

// Stub minimal `Deno` global agar modul Edge Function (`cors.ts`, `supabase.ts`) bisa diuji lokal di Node.
if (!globalThis.Deno) {
  const mockEnv = new Map();
  globalThis.Deno = {
    env: {
      get: (k) => mockEnv.get(k),
      set: (k, v) => mockEnv.set(k, v),
      delete: (k) => mockEnv.delete(k),
    },
  };
}

const cors = await import('../supabase/functions/_shared/cors.ts');
const supaKeys = await import('../supabase/functions/_shared/keys.ts');

test('DigitalkZip: crc32 cocok dengan vektor standar IEEE 802.3', () => {
  const bytes = new TextEncoder().encode('123456789');
  assert.equal(DigitalkZip.crc32(bytes), 0xcbf43926);
});

test('DigitalkZip: sanitizeZipFilename membersihkan karakter terlarang', () => {
  assert.equal(DigitalkZip.sanitizeZipFilename('Raka/Dinda:foto*?.jpg'), 'Raka_Dinda_foto__.jpg');
  assert.equal(DigitalkZip.sanitizeZipFilename('   ', 'fallback.jpg'), 'fallback.jpg');
});

test('DigitalkZip: buildZipBytes menghasilkan header PKZIP dan EOCD yang valid', () => {
  const payloadA = new TextEncoder().encode('hello-wedding');
  const payloadB = new Uint8Array([1, 2, 3, 4, 5]);
  const zip = DigitalkZip.buildZipBytes([
    { name: '001-raka.jpg', data: payloadA },
    { name: '002-dinda.jpg', data: payloadB },
  ]);

  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  assert.equal(view.getUint32(0, true), 0x04034b50);
  const eocdOffset = zip.length - 22;
  assert.equal(view.getUint32(eocdOffset, true), 0x06054b50);
  assert.equal(view.getUint16(eocdOffset + 8, true), 2);
  assert.equal(view.getUint16(eocdOffset + 10, true), 2);
});

test('DigitalkFrames: computeCoverCrop memotong proporsional tanpa melar', () => {
  const cropWide = DigitalkFrames.computeCoverCrop(1600, 900, 800, 1000);
  assert.equal(cropWide.sh, 900);
  assert.equal(cropWide.sw, 720);
  assert.equal(cropWide.sx, 440);
  assert.equal(cropWide.sy, 0);

  const cropTall = DigitalkFrames.computeCoverCrop(900, 1800, 800, 1000);
  assert.equal(cropTall.sw, 900);
  assert.equal(cropTall.sh, 1125);
  assert.equal(cropTall.sx, 0);
  assert.equal(cropTall.sy, 337.5);
});

test('Media magic bytes: mengenali format valid & menolak file palsu', () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
  const webm = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0, 0, 0]);
  const ogg = new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0, 0, 0, 0, 0, 0, 0, 0]);
  const mp4 = new Uint8Array([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20]);
  const mp3 = new Uint8Array([0x49, 0x44, 0x33, 0x03, 0, 0, 0, 0, 0, 0, 0, 0]);
  const fakeTextAsJpg = new TextEncoder().encode('<script>alert(1)</script>');

  assert.equal(media.detectMediaMimeFromBytes(jpeg), 'image/jpeg');
  assert.equal(media.detectMediaMimeFromBytes(png), 'image/png');
  assert.equal(media.detectMediaMimeFromBytes(webp), 'image/webp');
  assert.equal(media.detectMediaMimeFromBytes(webm), 'audio/webm');
  assert.equal(media.detectMediaMimeFromBytes(ogg), 'audio/ogg');
  assert.equal(media.detectMediaMimeFromBytes(mp4), 'audio/mp4');
  assert.equal(media.detectMediaMimeFromBytes(mp3), 'audio/mpeg');
  assert.equal(media.detectMediaMimeFromBytes(fakeTextAsJpg), null);
});

test('Trusted IP extractor & search sanitization & constantTimeEqual', async () => {
  const h1 = new Headers({
    'cf-connecting-ip': '203.0.113.50',
    'x-forwarded-for': '9.9.9.9, 10.0.0.1',
  });
  assert.equal(media.getTrustedClientIp(h1), '203.0.113.50');

  const h2 = new Headers({ 'x-forwarded-for': '9.9.9.9, 198.51.100.22' });
  assert.equal(media.getTrustedClientIp(h2), '198.51.100.22');

  assert.equal(media.sanitizePostgrestSearch('Raka,status.eq.rejected,(id)'), 'Raka status eq rejected id');

  assert.equal(await media.constantTimeEqual('secret-abc-123', 'secret-abc-123'), true);
  assert.equal(await media.constantTimeEqual('secret-abc-123', 'secret-abc-124'), false);
  assert.equal(await media.constantTimeEqual('short', 'much-longer-secret'), false);
});

test('CORS: menolak wildcard dan hanya mengizinkan origin yang terkonfirmasi', () => {
  // Ketika ALLOWED_ORIGINS kosong di production, fail-closed (null, bukan '*')
  assert.equal(cors.resolveAllowedOrigin('https://evil.example', '', 'https://ushvtpbquxvzgfbdjrmn.supabase.co'), null);
  assert.equal(cors.resolveAllowedOrigin('https://digitalk.example', 'https://digitalk.example/', 'https://ushvtpbquxvzgfbdjrmn.supabase.co'), 'https://digitalk.example');
  assert.equal(cors.resolveAllowedOrigin('https://other.example', 'https://digitalk.example', 'https://ushvtpbquxvzgfbdjrmn.supabase.co'), null);
  // Wildcard literal di env diabaikan
  assert.equal(cors.parseAllowedOrigins('*, https://app.example/').includes('*'), false);
  // Localhost hanya diizinkan otomatis saat SUPABASE_URL lokal
  assert.equal(cors.resolveAllowedOrigin('http://127.0.0.1:3000', '', 'http://127.0.0.1:54321'), 'http://127.0.0.1:3000');
});

test('API Key resolver: membaca langsung nilai JSON SUPABASE_PUBLISHABLE_KEYS & SUPABASE_SECRET_KEYS', () => {
  const pubVal = supaKeys.resolveApiKeyFromJsonDict(
    JSON.stringify({ default: 'sb_publishable_demo_123' }),
    (k) => (k === 'SUPABASE_ANON_KEY' ? 'legacy-anon' : undefined),
    ['SUPABASE_ANON_KEY'],
  );
  assert.equal(pubVal, 'sb_publishable_demo_123');

  const secVal = supaKeys.resolveApiKeyFromJsonDict(
    JSON.stringify({ default: 'sb_secret_demo_456' }),
    (k) => (k === 'SUPABASE_SERVICE_ROLE_KEY' ? 'legacy-sr' : undefined),
    ['SUPABASE_SERVICE_ROLE_KEY'],
  );
  assert.equal(secVal, 'sb_secret_demo_456');

  const fallbackVal = supaKeys.resolveApiKeyFromJsonDict(
    undefined,
    (k) => (k === 'SUPABASE_SERVICE_ROLE_KEY' ? 'legacy-sr' : undefined),
    ['SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY'],
  );
  assert.equal(fallbackVal, 'legacy-sr');

  const allSecrets = supaKeys.collectSecretKeysFromEnv((k) => {
    if (k === 'SUPABASE_SECRET_KEYS') return JSON.stringify({ default: 'sb_secret_new', cron: 'sb_secret_cron' });
    if (k === 'SUPABASE_SERVICE_ROLE_KEY') return 'legacy-sr';
    return undefined;
  });
  assert.deepEqual(allSecrets, ['sb_secret_new', 'sb_secret_cron', 'legacy-sr']);
});

test('Migrasi SQL Tahap 2 & Tahap 3A: RPC aman untuk private.upload_intents dan index FK', () => {
  const sql2 = fs.readFileSync(
    path.join(rootDir, 'supabase', 'migrations', '20261218115420_v2_frames_retention_security_hardening.sql'),
    'utf8',
  );
  assert.match(sql2, /CREATE TABLE IF NOT EXISTS public\.event_frames/);
  assert.match(sql2, /ADD COLUMN IF NOT EXISTS purge_at timestamptz NULL/);
  assert.match(sql2, /DROP FUNCTION IF EXISTS public\.is_digitalk_admin\(\)/);
  assert.match(sql2, /AS RESTRICTIVE[\s\S]*?'aal'\)\s*=\s*'aal2'/);

  const sql3a = fs.readFileSync(
    path.join(rootDir, 'supabase', 'migrations', '20261219064455_rpc_upload_intents_and_indexes.sql'),
    'utf8',
  );
  assert.match(sql3a, /CREATE INDEX IF NOT EXISTS upload_intents_frame_id_idx/);
  assert.match(sql3a, /CREATE OR REPLACE FUNCTION public\.rpc_create_upload_intent/);
  assert.match(sql3a, /CREATE OR REPLACE FUNCTION public\.rpc_get_upload_intent/);
  assert.match(sql3a, /SECURITY INVOKER/);
  assert.match(sql3a, /SET search_path = ''/);
  assert.match(sql3a, /REVOKE ALL ON FUNCTION public\.rpc_create_upload_intent[\s\S]*?FROM PUBLIC, anon, authenticated/);
  assert.match(sql3a, /GRANT EXECUTE ON FUNCTION public\.rpc_create_upload_intent[\s\S]*?TO service_role/);
  assert.match(sql3a, /REVOKE ALL ON FUNCTION public\.rpc_get_upload_intent\(uuid\)\s+FROM PUBLIC, anon, authenticated/);
  assert.match(sql3a, /GRANT EXECUTE ON FUNCTION public\.rpc_get_upload_intent\(uuid\)\s+TO service_role/);
});

test('Edge Functions: bebas .schema("private"), punya deno.json per-function, dan admin wajib aal2', () => {
  const fnNames = [
    'get-public-gallery',
    'create-guest-upload',
    'submit-memory',
    'admin-manage',
    'cleanup-expired-events',
  ];

  for (const fn of fnNames) {
    const fnDir = path.join(rootDir, 'supabase', 'functions', fn);
    assert.equal(fs.existsSync(path.join(fnDir, 'deno.json')), true, `${fn}/deno.json harus ada`);
    const code = fs.readFileSync(path.join(fnDir, 'index.ts'), 'utf8');
    assert.doesNotMatch(code, /\.schema\(\s*['"]private['"]\s*\)/, `${fn} tidak boleh memanggil .schema('private')`);
  }

  const adminCode = fs.readFileSync(path.join(rootDir, 'supabase', 'functions', 'admin-manage', 'index.ts'), 'utf8');
  assert.match(adminCode, /requireAdminAal2\(req\)/);
});

test('Frontend & Konfigurasi: pakai uploadToSignedUrl, tanpa service_role, aksesibel, dan siap Vercel', () => {
  const html = fs.readFileSync(path.join(rootDir, 'digitalk_by_momentalk', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(rootDir, 'digitalk_by_momentalk', 'styles.css'), 'utf8');
  const appJs = fs.readFileSync(path.join(rootDir, 'digitalk_by_momentalk', 'js', 'app.js'), 'utf8');
  const vercelJson = JSON.parse(fs.readFileSync(path.join(rootDir, 'vercel.json'), 'utf8'));

  assert.match(html, /<html lang="id">/);
  assert.match(html, /class="skip-link"/);
  assert.match(html, /<main id="main-content"/);
  assert.match(html, /<dialog id="confirm-dialog"/);
  assert.doesNotMatch(html, /type="module"/);

  const allFrontendJs = readAllFrontendJs();
  assert.match(allFrontendJs, /uploadToSignedUrl\(/);
  assert.doesNotMatch(allFrontendJs, /putSignedUpload/);
  assert.doesNotMatch(allFrontendJs, /service_role|sb_secret/);

  assert.match(css, /:focus-visible/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /@media \(hover: hover\)/);
  assert.match(css, /font-size:\s*16px/);

  assert.equal(vercelJson.outputDirectory, 'digitalk_by_momentalk');
  assert.ok(Array.isArray(vercelJson.rewrites) && vercelJson.rewrites.some((r) => r.source === '/e/:slug'));
});

test('Tahap 3B.2 (CRITICAL): index.html memakai root-relative asset paths agar /e/:slug tidak rusak', () => {
  const html = fs.readFileSync(path.join(rootDir, 'digitalk_by_momentalk', 'index.html'), 'utf8');
  assert.match(html, /<link\s+rel="stylesheet"\s+href="\/styles\.css">/);
  assert.match(html, /src="\/assets\/logo-momentalk\.png"/);
  assert.match(html, /src="\/assets\/wedding-couple-illustration\.png"/);
  assert.match(html, /<script\s+defer\s+src="\/config\.js"><\/script>/);
  assert.match(html, /<script\s+defer\s+src="\/js\/zip\.js"><\/script>/);
  assert.match(html, /<script\s+defer\s+src="\/js\/frames\.js"><\/script>/);
  assert.match(html, /<script\s+defer\s+src="\/js\/app\.js"><\/script>/);
});

test('Tahap 3B.2 (HIGH): CORS menolak request non-preflight dari Origin asing & Edge Functions wajibkan Origin/Content-Type', () => {
  assert.equal(typeof cors.enforceAllowedOrigin, 'function');

  Deno.env.set('SUPABASE_URL', 'https://ushvtpbquxvzgfbdjrmn.supabase.co');
  Deno.env.set('ALLOWED_ORIGINS', 'https://digitalk.example');

  const blockedPost = new Request('https://ushvtpbquxvzgfbdjrmn.supabase.co/functions/v1/submit-memory', {
    method: 'POST',
    headers: { origin: 'https://evil.example', 'content-type': 'text/plain' },
    body: '{}',
  });
  const blockedRes = cors.enforceAllowedOrigin(blockedPost);
  assert.ok(blockedRes instanceof Response);
  assert.equal(blockedRes.status, 403);

  const allowedPost = new Request('https://ushvtpbquxvzgfbdjrmn.supabase.co/functions/v1/submit-memory', {
    method: 'POST',
    headers: { origin: 'https://digitalk.example', 'content-type': 'application/json' },
    body: '{}',
  });
  assert.equal(cors.enforceAllowedOrigin(allowedPost), null);

  const serverToServer = new Request('https://ushvtpbquxvzgfbdjrmn.supabase.co/functions/v1/get-public-gallery', {
    method: 'GET',
  });
  assert.equal(cors.enforceAllowedOrigin(serverToServer), null);

  assert.equal(cors.requireJsonContentType(blockedPost)?.status, 415);
  assert.equal(cors.requireJsonContentType(allowedPost), null);
  assert.equal(cors.requireJsonContentType(serverToServer), null);

  Deno.env.delete('SUPABASE_URL');
  Deno.env.delete('ALLOWED_ORIGINS');

  for (const fn of ['get-public-gallery', 'create-guest-upload', 'submit-memory', 'admin-manage']) {
    const code = fs.readFileSync(path.join(rootDir, 'supabase', 'functions', fn, 'index.ts'), 'utf8');
    assert.match(code, /enforceAllowedOrigin\(req\)/, `${fn} harus memanggil enforceAllowedOrigin(req)`);
    assert.match(code, /requireJsonContentType\(req\)/, `${fn} harus memanggil requireJsonContentType(req)`);
  }

  const galleryCode = fs.readFileSync(path.join(rootDir, 'supabase', 'functions', 'get-public-gallery', 'index.ts'), 'utf8');
  assert.match(galleryCode, /503,\s*['"]rate_limit_unavailable['"]/);
});

test('Tahap 3B.2 (MEDIUM): frame_id wajib di submit-memory, SQL RPC, dan trigger retensi recalculate saat ubah tanggal', () => {
  const submitCode = fs.readFileSync(path.join(rootDir, 'supabase', 'functions', 'submit-memory', 'index.ts'), 'utf8');
  assert.match(submitCode, /if\s*\(\s*!isValidUuid\(frameId\)\s*\)/);
  assert.match(submitCode, /intentRow\.frame_id\s*!==\s*frameId/);
  assert.doesNotMatch(submitCode, /frameId\s*\|\|\s*intentRow\.frame_id\s*\|\|\s*null/);

  const migFiles = fs.readdirSync(path.join(rootDir, 'supabase', 'migrations')).sort();
  const sql3b2 = fs.readFileSync(
    path.join(rootDir, 'supabase', 'migrations', '20261219074500_harden_frame_enforcement_and_retention.sql'),
    'utf8',
  );
  assert.match(sql3b2, /IF p_frame_id IS NULL THEN\s+RAISE EXCEPTION 'FRAME_REQUIRED'/);
  assert.match(sql3b2, /v_intent\.frame_id IS NULL OR v_intent\.frame_id <> p_frame_id/);
  assert.match(sql3b2, /AND ef\.is_active = true/);
  assert.match(sql3b2, /REVOKE ALL ON FUNCTION public\.rpc_create_upload_intent[\s\S]*?FROM PUBLIC, anon, authenticated/);
  assert.match(sql3b2, /REVOKE ALL ON FUNCTION public\.rpc_commit_memory_submission[\s\S]*?FROM PUBLIC, anon, authenticated/);
  assert.ok(migFiles.length >= 5);
});

test('Tahap 3B.2 (MEDIUM/HIGH): admin validasi tanggal kalender & paginasi, frontend paginasi & ZIP ketat, panduan Cron ada timeout', () => {
  const adminCode = fs.readFileSync(path.join(rootDir, 'supabase', 'functions', 'admin-manage', 'index.ts'), 'utf8');
  assert.match(adminCode, /isValidIsoDate/);
  assert.match(adminCode, /action === 'export_event'[\s\S]*?\.range\(/);

  const allFrontendJs = readAllFrontendJs();
  assert.match(allFrontendJs, /has_more/);
  assert.match(allFrontendJs, /failedCount/);
  assert.doesNotMatch(allFrontendJs, /if\s*\(!res\.ok\)\s*continue;/);
  assert.match(allFrontendJs, /stopRecorderIfActive/);

  const doc3 = fs.readFileSync(path.join(rootDir, 'supabase', 'docs', '03_TAHAP_3_EDGE_FUNCTIONS_AND_CRON.md'), 'utf8');
  assert.match(doc3, /db push/);
  assert.match(doc3, /--use-api/);
  assert.match(doc3, /timeout_milliseconds\s*:=\s*\d{5}/);
});

test('Tahap 3B.4 (Pekerjaan 1): admin-manage wajib verify_jwt = true di config & panduan deploy', () => {
  const cfgRaw = fs.readFileSync(path.join(rootDir, 'supabase', 'config.jsonc'), 'utf8')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/,\s*([}\]])/g, '$1');
  const cfg = JSON.parse(cfgRaw);
  assert.equal(cfg.functions['admin-manage'].verify_jwt, true);
  assert.equal(cfg.functions['get-public-gallery'].verify_jwt, false);
  assert.equal(cfg.functions['create-guest-upload'].verify_jwt, false);
  assert.equal(cfg.functions['submit-memory'].verify_jwt, false);
  assert.equal(cfg.functions['cleanup-expired-events'].verify_jwt, false);

  const doc3 = fs.readFileSync(path.join(rootDir, 'supabase', 'docs', '03_TAHAP_3_EDGE_FUNCTIONS_AND_CRON.md'), 'utf8');
  assert.match(doc3, /functions deploy admin-manage --use-api(?!\s+--no-verify-jwt)/);
  assert.match(doc3, /functions deploy get-public-gallery --use-api --no-verify-jwt/);
  assert.match(doc3, /functions deploy cleanup-expired-events --use-api --no-verify-jwt/);
});

test('Tahap 3B.4 (Pekerjaan 2): skenario cleanup idempoten, orphan intent, gagal batch ke-2, & delete_event/submit-memory', async () => {
  const cleanupMod = await import('../supabase/functions/_shared/cleanup.ts');
  assert.equal(typeof cleanupMod.runCleanup, 'function');

  // Skenario 1: Event kedaluwarsa dengan upload intent menggantung + file normal
  {
    const removedBatches = [];
    let finalizeArgs = null;
    const mockAdmin = {
      rpc: async (name, args) => {
        if (name === 'rpc_get_due_cleanup_targets') {
          return {
            data: {
              expired_events: [
                {
                  event_id: 'ev-1',
                  media_paths: ['events/ev-1/submissions/m1/photo.jpg', 'events/ev-1/submissions/orphan/photo.jpg'],
                },
              ],
              orphan_intents: [
                { intent_id: 'int-1', photo_path: 'events/ev-2/submissions/int1/photo.jpg', audio_path: 'events/ev-2/submissions/int1/audio.webm' },
              ],
            },
            error: null,
          };
        }
        if (name === 'rpc_finalize_cleanup') {
          finalizeArgs = args;
          return { data: { purged_events: 1, deleted_intents: 1, deleted_rate_limits: 0 }, error: null };
        }
        throw new Error(`Unexpected rpc: ${name}`);
      },
      storage: {
        from: () => ({
          remove: async (batch) => {
            assert.equal(finalizeArgs, null, 'Storage harus dihapus SEBELUM rpc_finalize_cleanup');
            removedBatches.push(batch);
            return { data: batch.map((name) => ({ name })), error: null };
          },
        }),
      },
    };

    const res = await cleanupMod.runCleanup(mockAdmin);
    assert.equal(res.ok, true);
    assert.equal(removedBatches.flat().length, 4);
    assert.deepEqual(finalizeArgs.p_purged_event_ids, ['ev-1']);
    assert.deepEqual(finalizeArgs.p_purged_intent_ids, ['int-1']);
  }

  // Skenario 4 & 6: Storage gagal dihapus (termasuk gagal pada batch kedua) -> DB TIDAK di-finalize
  {
    let batchNum = 0;
    let finalizeCalled = false;
    const manyPaths = Array.from({ length: 150 }, (_, i) => `events/ev-big/submissions/${i}/photo.jpg`);
    const mockAdminFailBatch2 = {
      rpc: async (name) => {
        if (name === 'rpc_get_due_cleanup_targets') {
          return { data: { expired_events: [{ event_id: 'ev-big', media_paths: manyPaths }], orphan_intents: [] }, error: null };
        }
        if (name === 'rpc_finalize_cleanup') {
          finalizeCalled = true;
          return { data: {}, error: null };
        }
      },
      storage: {
        from: () => ({
          remove: async (batch) => {
            batchNum += 1;
            if (batchNum === 2) return { data: null, error: { message: 'Storage network timeout' } };
            return { data: batch.map((name) => ({ name })), error: null };
          },
        }),
      },
    };

    const res = await cleanupMod.runCleanup(mockAdminFailBatch2);
    assert.equal(res.ok, false);
    assert.equal(res.code, 'storage_cleanup_error');
    assert.equal(finalizeCalled, false, 'Finalize DB dilarang berjalan bila batch ke-2 gagal');
  }

  // Skenario 5: Cleanup dijalankan dua kali berturut-turut (idempoten)
  {
    let runCount = 0;
    const mockIdempotent = {
      rpc: async (name) => {
        if (name === 'rpc_get_due_cleanup_targets') {
          runCount += 1;
          return runCount === 1
            ? { data: { expired_events: [{ event_id: 'ev-1', media_paths: ['p1.jpg'] }], orphan_intents: [] }, error: null }
            : { data: { expired_events: [], orphan_intents: [] }, error: null };
        }
        if (name === 'rpc_finalize_cleanup') {
          return { data: { purged_events: runCount === 1 ? 1 : 0, deleted_intents: 0, deleted_rate_limits: 0 }, error: null };
        }
      },
      storage: {
        from: () => ({ remove: async (batch) => ({ data: batch, error: null }) }),
      },
    };
    const r1 = await cleanupMod.runCleanup(mockIdempotent);
    const r2 = await cleanupMod.runCleanup(mockIdempotent);
    assert.equal(r1.ok, true);
    assert.equal(r2.ok, true);
    assert.equal(r2.removed_storage_files, 0);
  }

  // Skenario 2 & 3 (kode admin-manage & submit-memory)
  const adminCode = fs.readFileSync(path.join(rootDir, 'supabase', 'functions', 'admin-manage', 'index.ts'), 'utf8');
  assert.match(adminCode, /rpc_get_event_all_media_paths/);

  const submitCode = fs.readFileSync(path.join(rootDir, 'supabase', 'functions', 'submit-memory', 'index.ts'), 'utf8');
  assert.match(submitCode, /intentRow\.frame_id !== frameId[\s\S]*?cleanupUploadedFiles/);
});

test('Tahap 3B.4 (Pekerjaan 3): retensi arsip minimal 1 bulan hanya untuk archived, draft/active aman', () => {
  const sql3b4 = fs.readFileSync(
    path.join(rootDir, 'supabase', 'migrations', '20261219083000_retention_minimal_archive_and_orphan_cleanup.sql'),
    'utf8',
  );

  assert.match(sql3b4, /ADD COLUMN IF NOT EXISTS purged_at timestamptz NULL/);
  assert.match(sql3b4, /CREATE OR REPLACE FUNCTION public\.rpc_get_event_all_media_paths/);
  assert.match(sql3b4, /FROM private\.upload_intents ui[\s\S]*?WHERE ui\.event_id =/);
  assert.match(sql3b4, /status = 'archived'::public\.event_status[\s\S]*?purged_at IS NULL[\s\S]*?purge_at <= now\(\)/);
  assert.match(sql3b4, /UPDATE public\.events[\s\S]*?purged_at = now\(\)/);
  assert.doesNotMatch(sql3b4, /DELETE FROM public\.events/);
  assert.match(sql3b4, /NEW\.completed_at \+ interval '1 month'/);
});

test('Tahap 3B.4 (Pekerjaan 4): WCAG 1.4.11 kontras >= 3:1, semantik label, error toast/banner, & radiogroup keyboard', () => {
  function lum(h) {
    const [r, g, b] = h.slice(1).match(/../g).map((x) => parseInt(x, 16) / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  function cr(a, b) {
    const l1 = lum(a);
    const l2 = lum(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  const css = fs.readFileSync(path.join(rootDir, 'digitalk_by_momentalk', 'styles.css'), 'utf8');
  const gold2Match = css.match(/--gold2:\s*(#[0-9a-fA-F]{6})/);
  const inputBorderMatch = css.match(/--input-border:\s*(#[0-9a-fA-F]{6})/);
  assert.ok(gold2Match, '--gold2 hex token harus terdefinisi');
  assert.ok(inputBorderMatch, '--input-border hex token harus terdefinisi');
  assert.ok(cr(gold2Match[1], '#fffdf9') >= 3.0, `Kontras --gold2 harus >= 3:1, aktual ${cr(gold2Match[1], '#fffdf9').toFixed(2)}`);
  assert.ok(cr(inputBorderMatch[1], '#fffdf9') >= 3.0, `Kontras --input-border harus >= 3:1, aktual ${cr(inputBorderMatch[1], '#fffdf9').toFixed(2)}`);

  const html = fs.readFileSync(path.join(rootDir, 'digitalk_by_momentalk', 'index.html'), 'utf8');
  assert.doesNotMatch(html, /<label>Pesan suara/);
  assert.match(html, /aria-labelledby="audio-field-label"/);
  assert.match(html, /id="public-load-error"/);
  assert.match(html, /id="toast-close"/);

  const allFrontendJs = readAllFrontendJs();
  assert.match(allFrontendJs, /ArrowRight/);
  assert.match(allFrontendJs, /ArrowLeft/);
  assert.match(allFrontendJs, /aria-describedby',\s*'admin-alert'/);
  assert.match(allFrontendJs, /type === 'error' \|\| persistent/);
});

test('Tahap 3B.4 (Pekerjaan 5): responsivitas 320px & validasi PNG bingkai 4:5 + transparansi', () => {
  const css = fs.readFileSync(path.join(rootDir, 'digitalk_by_momentalk', 'styles.css'), 'utf8');
  assert.match(css, /\.frame-overlay\s*\{[\s\S]*?object-fit:\s*contain/);
  assert.match(css, /\.album-tools input\s*\{[\s\S]*?min-width:\s*0/);
  assert.match(css, /\.mode-pill\s*\{[\s\S]*?text-overflow:\s*ellipsis/);

  assert.equal(DigitalkFrames.isFourByFiveRatio(1200, 1500), true);
  assert.equal(DigitalkFrames.isFourByFiveRatio(1600, 2000), true);
  assert.equal(DigitalkFrames.isFourByFiveRatio(1000, 1000), false);
  assert.equal(typeof DigitalkFrames.validatePngFrameFile, 'function');

  assert.equal(typeof media.inspectPngFrame, 'function');
  function makeTestPng(w, h, colorType, includeTrns = false) {
    const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    const ihdr = new Uint8Array(25);
    const dv = new DataView(ihdr.buffer);
    dv.setUint32(0, 13, false);
    ihdr.set([0x49, 0x48, 0x44, 0x52], 4); // IHDR
    dv.setUint32(8, w, false);
    dv.setUint32(12, h, false);
    ihdr[16] = 8; // bit depth
    ihdr[17] = colorType;
    const chunks = [new Uint8Array(sig), ihdr];
    if (includeTrns) {
      const trns = new Uint8Array([0, 0, 0, 1, 0x74, 0x52, 0x4e, 0x53, 0, 0, 0, 0, 0]);
      chunks.push(trns);
    }
    const iend = new Uint8Array([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0, 0, 0, 0]);
    chunks.push(iend);
    const total = chunks.reduce((a, b) => a + b.length, 0);
    const out = new Uint8Array(total);
    let pos = 0;
    for (const c of chunks) { out.set(c, pos); pos += c.length; }
    return out;
  }

  assert.equal(media.inspectPngFrame(makeTestPng(1200, 1500, 6)).valid, true);
  assert.equal(media.inspectPngFrame(makeTestPng(1600, 2000, 3, true)).valid, true);
  assert.equal(media.inspectPngFrame(makeTestPng(1200, 1200, 6)).reason, 'invalid_aspect_ratio');
  assert.equal(media.inspectPngFrame(makeTestPng(1200, 1500, 2, false)).reason, 'missing_transparency');

  const adminCode = fs.readFileSync(path.join(rootDir, 'supabase', 'functions', 'admin-manage', 'index.ts'), 'utf8');
  assert.match(adminCode, /inspectPngFrame/);
});

test('Tahap 3C.0b (GitHub Safety): .gitignore mengabaikan backup SQL dan ekspor JSON tanpa memblokir Markdown', () => {
  const gitignore = fs.readFileSync(path.join(rootDir, '.gitignore'), 'utf8');
  const lines = gitignore.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  for (const required of [
    '.env',
    '.env.*',
    'node_modules/',
    'supabase/.temp/',
    'supabase/backups/*.sql',
    'supabase/backups/*.dump',
    '*.backup.sql',
    'digitalk-*-backup-*.json',
    'digitalk-*-20*.json',
  ]) {
    assert.ok(lines.includes(required), `.gitignore wajib memiliki pola: ${required}`);
  }

  assert.equal(lines.includes('*.md'), false, '.gitignore tidak boleh memblokir file dokumentasi Markdown');

  // Simulasi kecocokan pola file terhadap aturan .gitignore
  const isBackupOrExportIgnored = (relPath) =>
    /^supabase\/backups\/[^/]+\.(sql|dump)$/.test(relPath) ||
    /\.backup\.sql$/.test(relPath) ||
    /^digitalk-.*-backup-.*\.json$/.test(relPath) ||
    /^digitalk-.*-20.*\.json$/.test(relPath);

  assert.equal(isBackupOrExportIgnored('supabase/backups/backup_data_public_before_hardening.sql'), true);
  assert.equal(isBackupOrExportIgnored('supabase/backups/staging.dump'), true);
  assert.equal(isBackupOrExportIgnored('dump.backup.sql'), true);
  assert.equal(isBackupOrExportIgnored('digitalk-raka-dinda-backup-2026-12-19.json'), true);
  assert.equal(isBackupOrExportIgnored('digitalk-raka-dinda-2026-12-19.json'), true);
  assert.equal(isBackupOrExportIgnored('DEPLOY_GITHUB_VERCEL.md'), false);
  assert.equal(isBackupOrExportIgnored('supabase/README.md'), false);
});

test('Tahap 3C.0b (Privasi & Penguncian Arsip): anonimisasi slug, kunci arsip purged_at di SQL & admin-manage', () => {
  const migFiles = fs.readdirSync(path.join(rootDir, 'supabase', 'migrations')).sort();
  const lockSqlFile = migFiles.find((f) => f.startsWith('20261219090000_'));
  assert.ok(lockSqlFile && lockSqlFile > '20261219083000', 'Harus memakai migration 20261219090000 setelah 20261219083000');

  const latestSql = fs.readFileSync(path.join(rootDir, 'supabase', 'migrations', lockSqlFile), 'utf8');
  assert.match(latestSql, /slug\s*=\s*'arsip-'\s*\|\|\s*id::text/);
  assert.match(latestSql, /OLD IS NOT NULL AND OLD\.purged_at IS NOT NULL[\s\S]*?RAISE EXCEPTION 'PURGED_EVENT_LOCKED'/);
  assert.match(latestSql, /BEFORE INSERT OR UPDATE ON public\.event_frames/);
  assert.match(latestSql, /REVOKE ALL ON FUNCTION public\.rpc_finalize_cleanup[\s\S]*?FROM PUBLIC, anon, authenticated/);

  // Uji dua UUID berbeda menghasilkan slug anonim unik & membebaskan slug/nama mempelai untuk acara baru
  const sampleUuid = '3c6489ef-7a9d-4897-925f-139e4362d2bc';
  const sampleUuid2 = '9c817b72-d668-487f-8ad4-06047062a418';
  const anonSlug = `arsip-${sampleUuid}`;
  const anonSlug2 = `arsip-${sampleUuid2}`;
  assert.match(anonSlug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  assert.notEqual(anonSlug, 'raka-dinda-2026');
  assert.notEqual(anonSlug, anonSlug2);

  const baselineSql = fs.readFileSync(
    path.join(rootDir, 'supabase', 'migrations', '20261210000100_baseline_schema.sql'),
    'utf8',
  );
  assert.doesNotMatch(baselineSql, /couple_names\s+text\s+NOT NULL\s+UNIQUE/i, 'Acara baru boleh memakai couple_names yang sama');

  // Uji di admin-manage: ensureEventMutable dipanggil pada save_event, create_frame_upload_url, confirm_frame, delete_event
  const adminCode = fs.readFileSync(path.join(rootDir, 'supabase', 'functions', 'admin-manage', 'index.ts'), 'utf8');
  assert.match(adminCode, /list_events[\s\S]*?purged_at/);
  assert.match(adminCode, /archive_locked/);
  assert.match(adminCode, /save_event[\s\S]*?ensureEventMutable/);
  assert.match(adminCode, /create_frame_upload_url[\s\S]*?ensureEventMutable/);
  assert.match(adminCode, /confirm_frame[\s\S]*?ensureEventMutable/);
  assert.match(adminCode, /delete_event[\s\S]*?ensureEventMutable/);
});

test('Tahap 3C.4A: Fail-closed frontend config tanpa fallback Production & config.js diabaikan Git', () => {
  const prodRef = 'ushvtpbquxvzgfbdjrmn';
  for (const rel of [
    'scripts/generate-config.mjs',
    'digitalk_by_momentalk/config.js',
    'digitalk_by_momentalk/config.example.js',
    'digitalk_by_momentalk/js/demo-db.js',
    'digitalk_by_momentalk/js/hero-cover.js',
    'digitalk_by_momentalk/js/album.js',
    'digitalk_by_momentalk/js/capture.js',
    'digitalk_by_momentalk/js/admin.js',
    'digitalk_by_momentalk/js/app.js',
  ]) {
    const fullPath = path.join(rootDir, rel);
    // config.js bersifat lokal (di-gitignore) dan opsional pada fresh clone / mode demo.
    if (rel === 'digitalk_by_momentalk/config.js' && !fs.existsSync(fullPath)) continue;
    const content = fs.readFileSync(fullPath, 'utf8');
    assert.equal(
      content.includes(prodRef),
      false,
      `${rel} tidak boleh mengandung hardcoded project reference Production`,
    );
  }

  const gitignoreLines = fs
    .readFileSync(path.join(rootDir, '.gitignore'), 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim());
  assert.ok(
    gitignoreLines.includes('digitalk_by_momentalk/config.js'),
    '.gitignore wajib mengabaikan digitalk_by_momentalk/config.js',
  );
  assert.equal(
    gitignoreLines.includes('digitalk_by_momentalk/config.example.js'),
    false,
    'config.example.js tetap harus boleh dilacak Git',
  );

  const genScript = path.join(rootDir, 'scripts', 'generate-config.mjs');
  const expectFailClosed = (envOverrides, label) => {
    const env = { ...process.env, ...envOverrides };
    assert.throws(
      () =>
        execFileSync(process.execPath, [genScript], {
          env,
          stdio: 'pipe',
        }),
      (err) => err && typeof err.status === 'number' && err.status !== 0,
      `generate-config.mjs wajib fail-closed saat ${label}`,
    );
  };

  expectFailClosed(
    { DIGITALK_SUPABASE_URL: '', DIGITALK_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_dummy' },
    'key diisi tanpa URL',
  );
  expectFailClosed(
    { DIGITALK_SUPABASE_URL: 'https://lyyypgwqchflhrhsbyoj.supabase.co', DIGITALK_SUPABASE_PUBLISHABLE_KEY: '' },
    'URL diisi tanpa key',
  );
  expectFailClosed(
    { DIGITALK_SUPABASE_URL: 'http://example.com', DIGITALK_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_dummy' },
    'URL non-HTTPS non-localhost',
  );
  expectFailClosed(
    { DIGITALK_SUPABASE_URL: 'https://lyyypgwqchflhrhsbyoj.supabase.co', DIGITALK_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_forbidden' },
    'kunci sb_secret dipakai di frontend',
  );
  expectFailClosed(
    { DIGITALK_SUPABASE_URL: 'https://lyyypgwqchflhrhsbyoj.supabase.co', DIGITALK_SUPABASE_PUBLISHABLE_KEY: 'x' },
    'kunci terpotong atau tidak valid',
  );
  expectFailClosed(
    { VERCEL: '1', DIGITALK_SUPABASE_URL: '', DIGITALK_SUPABASE_PUBLISHABLE_KEY: '' },
    'build Vercel tanpa env vars',
  );

  const appJs = fs.readFileSync(path.join(rootDir, 'digitalk_by_momentalk', 'js', 'app.js'), 'utf8');
  assert.match(appJs, /evaluateClientConfig/);
  assert.match(appJs, /state\.mode === 'config_error'/);
});

test('Hero Cover Admin Integration: path isolation, focal/zoom bounds, migration, dan private Storage', () => {
  const eventA = '11111111-1111-4111-8111-111111111111';
  const eventB = '22222222-2222-4222-8222-222222222222';
  const coverId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

  assert.equal(media.isValidCoverPathForEvent(eventA, `events/${eventA}/cover/${coverId}.jpg`), true);
  assert.equal(media.isValidCoverPathForEvent(eventA, `events/${eventA}/cover/${coverId}.png`), true);
  assert.equal(media.isValidCoverPathForEvent(eventA, `events/${eventA}/cover/${coverId}.webp`), true);
  // Isolasi lintas acara, traversal, media tamu, dan ekstensi non-gambar wajib ditolak
  assert.equal(media.isValidCoverPathForEvent(eventA, `events/${eventB}/cover/${coverId}.jpg`), false);
  assert.equal(media.isValidCoverPathForEvent(eventA, `events/${eventA}/cover/../memories/${coverId}.jpg`), false);
  assert.equal(media.isValidCoverPathForEvent(eventA, `events/${eventA}/memories/${coverId}.jpg`), false);
  assert.equal(media.isValidCoverPathForEvent(eventA, `events/${eventA}/frames/${coverId}.png`), false);
  assert.equal(media.isValidCoverPathForEvent(eventA, `events/${eventA}/cover/${coverId}.svg`), false);

  const okSettings = media.parseCoverSettings({
    desktop_x: 62.5,
    desktop_y: 18,
    desktop_zoom: 1.35,
    mobile_x: 48,
    mobile_y: 15,
    mobile_zoom: 1.15,
  });
  assert.equal(okSettings.ok, true);
  assert.equal(okSettings.value.desktop_x, 62.5);
  assert.equal(okSettings.value.desktop_zoom, 1.35);

  assert.equal(media.parseCoverSettings({ desktop_x: -1 }).ok, false);
  assert.equal(media.parseCoverSettings({ desktop_y: 101 }).ok, false);
  assert.equal(media.parseCoverSettings({ desktop_zoom: 0.9 }).ok, false);
  assert.equal(media.parseCoverSettings({ mobile_zoom: 3.1 }).ok, false);
  assert.equal(media.parseCoverSettings({ mobile_x: 'invalid' }).ok, false);

  const extracted = media.extractCoverSettingsFromRow({
    cover_desktop_x: 35,
    cover_desktop_y: 25,
    cover_desktop_zoom: 1.2,
    cover_mobile_x: 55,
    cover_mobile_y: 10,
    cover_mobile_zoom: 1.0,
  });
  assert.deepEqual(extracted, {
    desktop_x: 35,
    desktop_y: 25,
    desktop_zoom: 1.2,
    mobile_x: 55,
    mobile_y: 10,
    mobile_zoom: 1,
  });

  const migrationSql = fs.readFileSync(
    path.join(rootDir, 'supabase', 'migrations', '20261223000100_hero_cover_focal_settings.sql'),
    'utf8',
  );
  assert.match(migrationSql, /cover_desktop_x/);
  assert.match(migrationSql, /cover_mobile_zoom/);
  assert.match(migrationSql, /events_cover_focal_bounds/);
  assert.match(migrationSql, /SECURITY INVOKER/);
  assert.doesNotMatch(migrationSql, /public\s*=\s*true/i);

  const adminCode = fs.readFileSync(path.join(rootDir, 'supabase', 'functions', 'admin-manage', 'index.ts'), 'utf8');
  assert.match(adminCode, /action === 'create_cover_upload_url'/);
  assert.match(adminCode, /action === 'confirm_cover'/);
  assert.match(adminCode, /action === 'update_cover_settings'/);
  assert.match(adminCode, /action === 'delete_cover'/);
  assert.match(adminCode, /isValidCoverPathForEvent/);
  assert.match(adminCode, /ALLOWED_PHOTO_MIMES\.has\(detectedMime\)/);

  const galleryCode = fs.readFileSync(path.join(rootDir, 'supabase', 'functions', 'get-public-gallery', 'index.ts'), 'utf8');
  assert.match(galleryCode, /cover_settings:\s*extractCoverSettingsFromRow/);
  assert.doesNotMatch(galleryCode, /getPublicUrl/);
});

test('Standardized Upload (Hero & Frame): magic bytes, struktur PNG, transparansi, 4:5, batas 10 MB, dan isolasi path', async () => {
  const eventA = '11111111-1111-4111-8111-111111111111';
  const eventB = '22222222-2222-4222-8222-222222222222';
  const frameA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const frameB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

  function makeChunk(type, data) {
    const out = new Uint8Array(12 + data.length);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, data.length, false);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    return out;
  }

  function makePng(w, h, colorType, { includeTrns = false, includeIend = true, corruptIhdrFirst = false } = {}) {
    const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const ihdrData = new Uint8Array(13);
    const ihdrDv = new DataView(ihdrData.buffer);
    ihdrDv.setUint32(0, w, false);
    ihdrDv.setUint32(4, h, false);
    ihdrData[8] = 8;
    ihdrData[9] = colorType;
    const parts = [sig];
    if (corruptIhdrFirst) {
      parts.push(makeChunk('tEXt', new Uint8Array([65, 0, 66])));
    }
    parts.push(makeChunk('IHDR', ihdrData));
    if (includeTrns) parts.push(makeChunk('tRNS', new Uint8Array([0])));
    if (includeIend) parts.push(makeChunk('IEND', new Uint8Array([])));
    const total = parts.reduce((sum, p) => sum + p.length, 0);
    const out = new Uint8Array(total);
    let offset = 0;
    for (const p of parts) { out.set(p, offset); offset += p.length; }
    return out;
  }

  function makeMockFile(bytes, name, type, overrideSize = null) {
    return {
      name,
      type,
      size: overrideSize !== null ? overrideSize : bytes.byteLength,
      arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    };
  }

  const validJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
  const validWebp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 16, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20, 4, 0, 0, 0, 0, 0, 0, 0]);
  const validPng45 = makePng(1200, 1500, 6);
  const validPngPaletteTrns = makePng(1600, 2000, 3, { includeTrns: true });
  const opaquePng45 = makePng(1200, 1500, 2);
  const wrongRatioPng = makePng(1200, 1200, 6);
  const truncatedPng = makePng(1200, 1500, 6, { includeIend: false });
  const badOrderPng = makePng(1200, 1500, 6, { corruptIhdrFirst: true });
  const fakeText = new TextEncoder().encode('<script>alert(1)</script>');
  const shortWebp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0xff, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0, 0, 0, 0, 0, 0, 0, 0]);

  // A. Hero Image validation (frontend shared helper + backend header check)
  assert.equal((await DigitalkUpload.validateHeroFileMeta(makeMockFile(validJpeg, 'hero.jpg', 'image/jpeg'))).mime, 'image/jpeg');
  assert.equal((await DigitalkUpload.validateHeroFileMeta(makeMockFile(validPng45, 'hero.png', 'image/png'))).mime, 'image/png');
  assert.equal((await DigitalkUpload.validateHeroFileMeta(makeMockFile(validWebp, 'hero.webp', 'image/webp'))).mime, 'image/webp');
  await assert.rejects(() => DigitalkUpload.validateHeroFileMeta(makeMockFile(fakeText, 'fake.jpg', 'image/jpeg')), /bukan gambar/i);
  await assert.rejects(() => DigitalkUpload.validateHeroFileMeta(makeMockFile(fakeText, 'doc.pdf', 'application/pdf')), /JPG, PNG, atau WebP/i);
  await assert.rejects(() => DigitalkUpload.validateHeroFileMeta(makeMockFile(validJpeg, 'big.jpg', 'image/jpeg', 11 * 1024 * 1024)), /10 MB/i);
  await assert.rejects(() => DigitalkUpload.validateHeroFileMeta(makeMockFile(truncatedPng, 'broken.png', 'image/png')), /rusak/i);
  await assert.rejects(() => DigitalkUpload.validateHeroFileMeta(makeMockFile(shortWebp, 'broken.webp', 'image/webp')), /rusak/i);

  assert.equal(media.inspectImageHeader(validJpeg).valid, true);
  assert.equal(media.inspectImageHeader(validPng45).valid, true);
  assert.equal(media.inspectImageHeader(validWebp).valid, true);
  assert.equal(media.inspectImageHeader(truncatedPng).reason, 'corrupted_image');
  assert.equal(media.inspectImageHeader(shortWebp).reason, 'corrupted_image');
  assert.equal(media.inspectImageHeader(fakeText).reason, 'invalid_format');

  // B. Frame validation (strict PNG transparent 4:5 only)
  assert.equal((await DigitalkUpload.validateFrameFileMeta(makeMockFile(validPng45, 'frame.png', 'image/png'))).width, 1200);
  assert.equal((await DigitalkUpload.validateFrameFileMeta(makeMockFile(validPngPaletteTrns, 'palette.png', 'image/png'))).height, 2000);
  await assert.rejects(() => DigitalkUpload.validateFrameFileMeta(makeMockFile(opaquePng45, 'opaque.png', 'image/png')), /transparan/i);
  await assert.rejects(() => DigitalkUpload.validateFrameFileMeta(makeMockFile(validJpeg, 'frame.jpg', 'image/jpeg')), /JPG dan WebP tidak didukung/i);
  await assert.rejects(() => DigitalkUpload.validateFrameFileMeta(makeMockFile(validWebp, 'frame.webp', 'image/webp')), /JPG dan WebP tidak didukung/i);
  await assert.rejects(() => DigitalkUpload.validateFrameFileMeta(makeMockFile(validJpeg, 'disguised.png', 'image/png')), /bukan PNG asli/i);
  await assert.rejects(() => DigitalkUpload.validateFrameFileMeta(makeMockFile(validJpeg, 'disguised.png', '')), /bukan PNG asli/i);
  await assert.rejects(() => DigitalkUpload.validateFrameFileMeta(makeMockFile(wrongRatioPng, 'square.png', 'image/png')), /4:5/i);
  await assert.rejects(() => DigitalkUpload.validateFrameFileMeta(makeMockFile(truncatedPng, 'broken.png', 'image/png')), /rusak/i);
  await assert.rejects(() => DigitalkUpload.validateFrameFileMeta(makeMockFile(badOrderPng, 'badorder.png', 'image/png')), /rusak/i);
  await assert.rejects(() => DigitalkUpload.validateFrameFileMeta(makeMockFile(validPng45, 'big.png', 'image/png', 10 * 1024 * 1024 + 1)), /10 MB/i);

  // Backend PNG hardening matches frontend
  assert.equal(media.inspectPngFrame(validPng45).valid, true);
  assert.equal(media.inspectPngFrame(validPngPaletteTrns).valid, true);
  assert.equal(media.inspectPngFrame(opaquePng45).reason, 'missing_transparency');
  assert.equal(media.inspectPngFrame(wrongRatioPng).reason, 'invalid_aspect_ratio');
  assert.equal(media.inspectPngFrame(truncatedPng).reason, 'invalid_png');
  assert.equal(media.inspectPngFrame(badOrderPng).reason, 'invalid_png');

  // Pixel alpha helper check
  assert.equal(DigitalkUpload.hasTransparentAlphaPixel(new Uint8ClampedArray([255, 255, 255, 0, 0, 0, 0, 255])), true);
  assert.equal(DigitalkUpload.hasTransparentAlphaPixel(new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255])), false);

  // Offline / network disconnect error message
  assert.match(DigitalkUpload.describeUploadError(new TypeError('Failed to fetch'), 'fallback', true), /terputus/i);
  assert.match(DigitalkUpload.describeUploadError(new Error('anything'), 'fallback', false), /terputus/i);
  assert.match(DigitalkUpload.describeUploadError({ code: 'frame_not_transparent' }, 'fallback', true), /transparan/i);

  // Strict Frame path isolation
  assert.equal(media.isValidFramePathForEvent(eventA, `events/${eventA}/frames/${frameA}.png`), true);
  assert.equal(media.isValidFramePathForEvent(eventA, `events/${eventA}/frames/${frameA}.png`, frameA), true);
  assert.equal(media.isValidFramePathForEvent(eventA, `events/${eventA}/frames/${frameB}.png`, frameA), false);
  assert.equal(media.isValidFramePathForEvent(eventA, `events/${eventB}/frames/${frameA}.png`), false);
  assert.equal(media.isValidFramePathForEvent(eventA, `events/${eventA}/frames/../cover/${frameA}.png`), false);
  assert.equal(media.isValidFramePathForEvent(eventA, `events/${eventA}/frames/${frameA}.jpg`), false);
  assert.equal(media.isValidFramePathForEvent(eventA, `events/${eventA}/memories/${frameA}.png`), false);

  // Static contract: backend + frontend standardization & anti-slop em-dash check
  const adminCode = fs.readFileSync(path.join(rootDir, 'supabase', 'functions', 'admin-manage', 'index.ts'), 'utf8');
  assert.match(adminCode, /isValidFramePathForEvent/);
  assert.match(adminCode, /ALLOWED_FRAME_MIMES\.has\(mime\)/);
  assert.match(adminCode, /inspectImageHeader/);
  assert.match(adminCode, /replace_frame_id/);
  assert.match(adminCode, /action === 'delete_frame'[\s\S]*?ensureEventMutable/);
  assert.doesNotMatch(adminCode, /getPublicUrl/);

  const html = fs.readFileSync(path.join(rootDir, 'digitalk_by_momentalk', 'index.html'), 'utf8');
  assert.match(html, /src="\/js\/upload\.js"/);
  for (const id of ['frame-pick-btn', 'admin-frame-file-meta', 'admin-frame-status', 'admin-frame-error', 'frame-cancel-btn', 'frame-replace-banner', 'cover-file-meta', 'cover-status']) {
    assert.match(html, new RegExp(`id="${id}"`), `ID #${id} harus ada di index.html`);
  }

  // Pastikan tidak ada ID duplikat di seluruh index.html
  const allIds = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
  const dupIds = allIds.filter((id, idx) => allIds.indexOf(id) !== idx);
  assert.deepEqual(dupIds, [], `Ditemukan ID duplikat di index.html: ${dupIds.join(', ')}`);

  // Zero em dashes in edited UI files
  for (const rel of [
    'digitalk_by_momentalk/index.html',
    'digitalk_by_momentalk/styles.css',
    'digitalk_by_momentalk/js/upload.js',
    'digitalk_by_momentalk/js/frames.js',
    'digitalk_by_momentalk/js/demo-db.js',
    'digitalk_by_momentalk/js/hero-cover.js',
    'digitalk_by_momentalk/js/album.js',
    'digitalk_by_momentalk/js/capture.js',
    'digitalk_by_momentalk/js/admin.js',
    'digitalk_by_momentalk/js/app.js',
  ]) {
    const content = fs.readFileSync(path.join(rootDir, rel), 'utf8');
    assert.equal(content.includes('—'), false, `${rel} tidak boleh mengandung em dash`);
  }
});

test('CSS regression: tablet hero-copy padding tidak memakai var(--space-7) undefined', () => {
  const css = fs.readFileSync(path.join(rootDir, 'digitalk_by_momentalk', 'styles.css'), 'utf8');
  assert.equal(css.includes('var(--space-7)'), false, 'var(--space-7) yang tidak terdefinisi tidak boleh ada di styles.css');

  const html = fs.readFileSync(path.join(rootDir, 'digitalk_by_momentalk', 'index.html'), 'utf8');
  assert.equal(html.includes('hero-frame-section'), false, 'Panel Hero Frame Overlay harus sudah dihapus');
  assert.equal(html.includes('hero-frame-overlay'), false, 'Overlay Hero Frame harus sudah dihapus');
});

test('Event Frame Position & Zoom Editor: transform normalization, CSS output, migration, dan backend contract', () => {
  // Frontend helper
  assert.deepEqual(DigitalkFrames.DEFAULT_FRAME_TRANSFORM, {
    position_x: 50,
    position_y: 50,
    scale: 1,
  });
  assert.deepEqual(DigitalkFrames.normalizeFrameTransform(null), {
    position_x: 50,
    position_y: 50,
    scale: 1,
  });
  assert.deepEqual(
    DigitalkFrames.normalizeFrameTransform({ position_x: 26, position_y: 47, scale: 1.2 }),
    { position_x: 26, position_y: 47, scale: 1.2 },
  );
  assert.deepEqual(
    DigitalkFrames.normalizeFrameTransform({ position_x: -10, position_y: 120, scale: 0.2 }),
    { position_x: 0, position_y: 100, scale: 0.5 },
  );
  assert.deepEqual(
    DigitalkFrames.normalizeFrameTransform({ position_x: 'bad', position_y: 42.345, scale: 4.5 }),
    { position_x: 50, position_y: 42.35, scale: 3 },
  );

  const mockImg = { style: {} };
  DigitalkFrames.applyFrameTransformStyle(mockImg, { position_x: 26, position_y: 47, scale: 1.2 });
  assert.equal(mockImg.style.left, '26%');
  assert.equal(mockImg.style.top, '47%');
  assert.equal(mockImg.style.transform, 'translate(-50%, -50%) scale(1.2)');
  assert.equal(mockImg.style.transformOrigin, 'center center');

  // Backend helper
  assert.deepEqual(media.parseFrameTransformSettings(undefined), {
    ok: true,
    value: { position_x: 50, position_y: 50, scale: 1 },
  });
  assert.deepEqual(media.parseFrameTransformSettings({ position_x: 26, position_y: 47, scale: 1.2 }), {
    ok: true,
    value: { position_x: 26, position_y: 47, scale: 1.2 },
  });
  assert.equal(media.parseFrameTransformSettings({ position_x: -1 }).ok, false);
  assert.equal(media.parseFrameTransformSettings({ position_y: 101 }).ok, false);
  assert.equal(media.parseFrameTransformSettings({ scale: 0.4 }).ok, false);
  assert.equal(media.parseFrameTransformSettings({ scale: 3.1 }).ok, false);
  assert.equal(media.parseFrameTransformSettings('invalid').ok, false);
  assert.deepEqual(media.extractFrameTransform({ position_x: 33, position_y: 66, scale: 1.4 }), {
    position_x: 33,
    position_y: 66,
    scale: 1.4,
  });
  assert.deepEqual(media.extractFrameTransform(null), {
    position_x: 50,
    position_y: 50,
    scale: 1,
  });

  // Local migration contract
  const migSql = fs.readFileSync(
    path.join(rootDir, 'supabase', 'migrations', '20261223000300_event_frame_transform_settings.sql'),
    'utf8',
  );
  const migCode = migSql.replace(/--.*$/gm, '');
  assert.match(migCode, /ALTER TABLE public\.event_frames/);
  assert.match(migCode, /transform_settings jsonb NOT NULL/);
  assert.match(migCode, /event_frames_transform_settings_object/);
  assert.doesNotMatch(migCode, /public\s*=\s*true/i);
  assert.doesNotMatch(migCode, /ALTER TABLE public\.events/i);
  assert.doesNotMatch(migCode, /cover_settings/i);

  // Edge Function contracts
  const adminCode = fs.readFileSync(path.join(rootDir, 'supabase', 'functions', 'admin-manage', 'index.ts'), 'utf8');
  assert.match(adminCode, /action === 'update_frame_settings'/);
  assert.match(adminCode, /parseFrameTransformSettings/);
  assert.match(adminCode, /extractFrameTransform/);
  assert.match(adminCode, /requireAdminAal2\(req\)/);

  const galleryCode = fs.readFileSync(path.join(rootDir, 'supabase', 'functions', 'get-public-gallery', 'index.ts'), 'utf8');
  assert.match(galleryCode, /transform_settings/);
  assert.match(galleryCode, /extractFrameTransform/);
  assert.doesNotMatch(galleryCode, /getPublicUrl/);

  // HTML controls & unique IDs
  const html = fs.readFileSync(path.join(rootDir, 'digitalk_by_momentalk', 'index.html'), 'utf8');
  for (const id of [
    'admin-frame-editor',
    'admin-frame-stage',
    'admin-frame-dot',
    'frame-reset-btn',
    'frame-pos-x',
    'frame-pos-x-val',
    'frame-pos-y',
    'frame-pos-y-val',
    'frame-zoom',
    'frame-zoom-val',
  ]) {
    assert.match(html, new RegExp(`id="${id}"`), `ID #${id} wajib tersedia di index.html`);
  }

  // Zero duplicate composite/app CSS issues: frames.js applies frameTransform in Canvas
  const framesJs = fs.readFileSync(path.join(rootDir, 'digitalk_by_momentalk', 'js', 'frames.js'), 'utf8');
  assert.match(framesJs, /normalizeFrameTransform\(options\.frameTransform\)/);
  const allFrontendJs = readAllFrontendJs();
  assert.match(allFrontendJs, /frameTransform:\s*frame\.transform_settings/);
  assert.match(allFrontendJs, /action:\s*'update_frame_settings'/);
});

test('Hero Frame Overlay Removal: nol referensi aktif di frontend dan backend', () => {
  const forbidden = /hero_frame|hero-frame|heroFrame|digitalk-hero-frame|create_hero_frame_upload_url|confirm_hero_frame|update_hero_frame_settings|delete_hero_frame/i;
  for (const rel of [
    'digitalk_by_momentalk/index.html',
    'digitalk_by_momentalk/styles.css',
    'digitalk_by_momentalk/js/app.js',
    'digitalk_by_momentalk/js/frames.js',
    'digitalk_by_momentalk/js/upload.js',
    'digitalk_by_momentalk/js/demo-db.js',
    'digitalk_by_momentalk/js/hero-cover.js',
    'digitalk_by_momentalk/js/album.js',
    'digitalk_by_momentalk/js/capture.js',
    'digitalk_by_momentalk/js/admin.js',
    'supabase/functions/_shared/media.ts',
    'supabase/functions/admin-manage/index.ts',
    'supabase/functions/get-public-gallery/index.ts',
  ]) {
    const content = fs.readFileSync(path.join(rootDir, rel), 'utf8');
    assert.equal(forbidden.test(content), false, `${rel} masih memuat referensi Hero Frame Overlay`);
  }

  // Pastikan dua fitur yang dipertahankan tetap lengkap
  const galleryCode = fs.readFileSync(path.join(rootDir, 'supabase', 'functions', 'get-public-gallery', 'index.ts'), 'utf8');
  assert.match(galleryCode, /cover_settings:\s*extractCoverSettingsFromRow/);
  assert.match(galleryCode, /transform_settings:\s*extractFrameTransform/);
  assert.match(galleryCode, /createSignedUrls\(batch,\s*TTL_SECONDS\)/);
  assert.match(galleryCode, /const TTL_SECONDS = 180;/);
  assert.doesNotMatch(galleryCode, /getPublicUrl/);

  const adminCode = fs.readFileSync(path.join(rootDir, 'supabase', 'functions', 'admin-manage', 'index.ts'), 'utf8');
  assert.match(adminCode, /requireAdminAal2\(req\)/);
  assert.match(adminCode, /action === 'create_cover_upload_url'/);
  assert.match(adminCode, /action === 'update_cover_settings'/);
  assert.match(adminCode, /action === 'update_frame_settings'/);
  assert.match(adminCode, /inspectPngFrame/);
});

test('DigitalkDemoDb: loadDemoSettings memfilter frame PNG valid & saveDemoFrames menolak quota penuh', () => {
  const store = new Map();
  const mockStorage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, val) => store.set(key, val),
  };

  store.set(DigitalkDemoDb.SETTINGS_KEY, JSON.stringify({ couple: 'A & B', coverSettings: { desktop_x: 33 } }));
  store.set(DigitalkDemoDb.FRAMES_KEY, JSON.stringify([
    { id: 'f1', image_url: 'data:image/png;base64,abc', transform_settings: { position_x: 40 } },
    { id: 'f2', image_url: 'data:image/jpeg;base64,xyz' },
    null,
  ]));

  const loaded = DigitalkDemoDb.loadDemoSettings({
    defaults: { couple: 'Default', date: '' },
    defaultCoverSettings: { desktop_x: 50 },
    normalizeCoverSettings: (raw) => ({ desktop_x: raw?.desktop_x ?? 50 }),
    normalizeFrameTransform: (raw) => ({ position_x: raw?.position_x ?? 50, position_y: 50, scale: 1 }),
    storage: mockStorage,
  });

  assert.equal(loaded.demoSettings.couple, 'A & B');
  assert.equal(loaded.demoSettings.coverSettings.desktop_x, 33);
  assert.equal(loaded.demoFrames.length, 1);
  assert.equal(loaded.demoFrames[0].id, 'f1');
  assert.equal(loaded.demoFrames[0].transform_settings.position_x, 40);

  assert.throws(
    () => DigitalkDemoDb.saveDemoFrames([{ id: 'f1' }], {
      setItem: () => { throw new Error('QuotaExceededError'); },
    }),
    /Ruang penyimpanan browser penuh/,
  );
});

test('DigitalkAlbum: filterMemories, buildSinglePhotoFilename, & buildAlbumZipEntries ketat terhadap gagal fetch', async () => {
  const sample = [
    { id: '111111aa', guest_name: 'Raka & Dinda', wish: 'Selamat menempuh hidup baru', status: 'approved', photo_url: 'https://example.test/1.jpg' },
    { id: '222222bb', guest_name: 'Tamu Rahasia', wish: 'Ditolak', status: 'rejected', photo_url: 'https://example.test/2.jpg' },
    { id: '333333cc', guest_name: 'Budi', wish: 'Bahagia selalu', status: 'approved', photo_url: 'https://example.test/3.jpg' },
  ];

  assert.equal(DigitalkAlbum.filterMemories(sample, '').length, 2);
  assert.equal(DigitalkAlbum.filterMemories(sample, 'bahagia').length, 1);
  assert.equal(DigitalkAlbum.filterMemories(sample, 'rahasia').length, 0);
  assert.equal(DigitalkAlbum.buildSinglePhotoFilename(sample[0]), 'digitalk-raka-dinda-111111.jpg');

  const { entries, failedCount } = await DigitalkAlbum.buildAlbumZipEntries(
    [sample[0], sample[2]],
    {
      fetchImpl: async (url) => {
        if (url.endsWith('1.jpg')) {
          return { ok: true, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer };
        }
        return { ok: false };
      },
    },
  );
  assert.equal(entries.length, 1);
  assert.equal(failedCount, 1);
  assert.match(entries[0].name, /^001-Raka_Dinda-111111\.jpg$/);
});

test('DigitalkHeroCover: helper murni event ID, skala cover, dan batas drag pointer', () => {
  assert.equal(DigitalkHeroCover.getCurrentEventId({ mode: 'demo', adminSelectedEventId: 'ev-1' }), 'demo-event');
  assert.equal(DigitalkHeroCover.getCurrentEventId({ mode: 'online', adminSelectedEventId: 'ev-1' }), 'ev-1');
  assert.equal(DigitalkHeroCover.computeCoverScale(2400, 1200, 1200), 0.5);
  assert.equal(DigitalkHeroCover.computeCoverScale(800, 600, 1200), 1);
  assert.equal(DigitalkHeroCover.clampPointerPercent(150, 100, 200), 25);
  assert.equal(DigitalkHeroCover.clampPointerPercent(50, 100, 200), 0);
  assert.equal(DigitalkHeroCover.clampPointerPercent(400, 100, 200), 100);
  assert.equal(DigitalkHeroCover.clampPointerPercent(100, 100, 0), 50);
});

test('DigitalkCapture: wrapFrameIndex & computeSnapshotSize menjaga indeks dan proporsi', () => {
  assert.equal(DigitalkCapture.wrapFrameIndex(3, 3), 0);
  assert.equal(DigitalkCapture.wrapFrameIndex(-1, 3), 2);
  assert.equal(DigitalkCapture.wrapFrameIndex(1, 0), 0);
  assert.deepEqual(DigitalkCapture.computeSnapshotSize(3200, 1600, 1600), { width: 1600, height: 800 });
  assert.deepEqual(DigitalkCapture.computeSnapshotSize(800, 600, 1600), { width: 800, height: 600 });
});

test('DigitalkAdmin: validasi kode TOTP, tautan QR acara, dan nama file ekspor', () => {
  assert.equal(DigitalkAdmin.isValidTotpCode('123456'), true);
  assert.equal(DigitalkAdmin.isValidTotpCode('12345'), false);
  assert.equal(DigitalkAdmin.isValidTotpCode('12ab56'), false);
  assert.equal(DigitalkAdmin.buildEventShareUrl('https://example.test', 'raka dinda'), 'https://example.test/?event=raka%20dinda');
  assert.equal(DigitalkAdmin.formatExportFilename('raka-dinda', '2026-12-25'), 'digitalk-raka-dinda-2026-12-25.json');
  assert.equal(DigitalkAdmin.formatExportFilename('', '2026-12-25'), 'digitalk-backup-2026-12-25.json');
});

test('Phase 2: camera switching helpers & cross-browser audio MIME selection match backend/Storage', () => {
  // Priority order matches Android Chrome & iOS Safari
  assert.deepEqual(Array.from(DigitalkUpload.AUDIO_MIME_CANDIDATES), [
    'audio/webm;codecs=opus',
    'audio/mp4;codecs=mp4a.40.2',
    'audio/mp4',
    'audio/webm',
  ]);
  assert.equal(
    DigitalkUpload.chooseSupportedAudioMime((m) => m === 'audio/mp4;codecs=mp4a.40.2' || m === 'audio/mp4'),
    'audio/mp4;codecs=mp4a.40.2',
  );
  assert.equal(
    DigitalkUpload.chooseSupportedAudioMime((m) => m === 'audio/webm;codecs=opus' || m === 'audio/webm'),
    'audio/webm;codecs=opus',
  );
  assert.equal(DigitalkUpload.chooseSupportedAudioMime(() => false), '');
  assert.equal(DigitalkUpload.chooseSupportedAudioMime(() => { throw new Error('unsupported'); }), '');

  // Normalization & extension match backend `mimeToExtension`
  assert.equal(DigitalkUpload.normalizeRecordedAudioMime('audio/webm;codecs=opus'), 'audio/webm');
  assert.equal(DigitalkUpload.normalizeRecordedAudioMime('audio/mp4;codecs=mp4a.40.2'), 'audio/mp4');
  assert.equal(DigitalkUpload.normalizeRecordedAudioMime('audio/x-m4a'), 'audio/mp4');
  assert.equal(DigitalkUpload.normalizeRecordedAudioMime('', 'audio/mp4;codecs=mp4a.40.2'), 'audio/mp4');
  assert.equal(DigitalkUpload.normalizeRecordedAudioMime(''), 'audio/webm');

  for (const mime of ['audio/webm', 'audio/mp4', 'audio/mpeg', 'audio/ogg']) {
    assert.equal(media.ALLOWED_AUDIO_MIMES.has(mime), true, `Backend wajib menerima ${mime}`);
    assert.equal(DigitalkUpload.audioMimeToExtension(mime), media.mimeToExtension(mime));
  }

  // Friendly Indonesian camera error mapping
  assert.match(DigitalkUpload.describeCameraError({ name: 'NotAllowedError' }), /Izin kamera ditolak/i);
  assert.match(DigitalkUpload.describeCameraError({ name: 'NotFoundError' }), /tidak ditemukan/i);
  assert.match(DigitalkUpload.describeCameraError({ name: 'NotReadableError' }), /aplikasi lain/i);
  assert.match(DigitalkUpload.describeCameraError({ name: 'OverconstrainedError' }), /tidak didukung/i);

  // Static contract check in app.js & index.html
  const html = fs.readFileSync(path.join(rootDir, 'digitalk_by_momentalk', 'index.html'), 'utf8');
  assert.match(html, /id="switch-camera"/);
  assert.match(html, /id="camera-active-label"/);

  const allFrontendJs = readAllFrontendJs();
  assert.match(allFrontendJs, /facingMode:\s*\{\s*ideal:\s*resolvedFacing\s*\}/);
  assert.match(allFrontendJs, /state\.cameraFacingMode !== 'environment'/);
  assert.match(allFrontendJs, /chooseSupportedAudioMime/);
  assert.match(allFrontendJs, /stopAudioStream/);
  assert.match(allFrontendJs, /recorder\.onerror/);
  assert.match(allFrontendJs, /state\.audioChunks\.length === 0 \|\| blob\.size === 0/);
});
