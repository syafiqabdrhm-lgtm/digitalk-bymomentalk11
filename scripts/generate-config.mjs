import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rawUrl = (process.env.DIGITALK_SUPABASE_URL || '').trim();
const rawKey = (process.env.DIGITALK_SUPABASE_PUBLISHABLE_KEY || '').trim();
const defaultSlug = (process.env.DIGITALK_DEFAULT_EVENT_SLUG || '').trim();

const outPath = path.join(__dirname, '..', 'digitalk_by_momentalk', 'config.js');

function isValidSupabaseUrl(value) {
  try {
    const parsed = new URL(value);
    if (parsed.protocol === 'https:') return true;
    if (parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function isServerSecretKey(value) {
  if (value.startsWith('sb_secret_')) return true;
  const parts = value.split('.');
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
      if (payload && payload.role === 'service_role') return true;
    } catch {
      return false;
    }
  }
  return false;
}

function isAllowedClientKey(value) {
  if (value.startsWith('sb_publishable_') && value.length >= 20) return true;
  const parts = value.split('.');
  if (parts.length === 3 && value.length >= 20) {
    try {
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
      if (payload && payload.role === 'anon') return true;
    } catch {
      return false;
    }
  }
  return false;
}

if (rawUrl || rawKey) {
  if (!rawUrl || !rawKey) {
    console.error('Fail-closed: DIGITALK_SUPABASE_URL dan DIGITALK_SUPABASE_PUBLISHABLE_KEY harus diisi keduanya.');
    process.exit(1);
  }
  if (!isValidSupabaseUrl(rawUrl)) {
    console.error('Fail-closed: DIGITALK_SUPABASE_URL harus berupa URL https:// yang valid.');
    process.exit(1);
  }
  if (isServerSecretKey(rawKey)) {
    console.error('Fail-closed: Kunci server rahasia (sb_secret / service_role) dilarang dipakai di frontend.');
    process.exit(1);
  }
  if (!isAllowedClientKey(rawKey)) {
    console.error('Fail-closed: DIGITALK_SUPABASE_PUBLISHABLE_KEY tidak valid atau terpotong (harus sb_publishable_... atau anon JWT).');
    process.exit(1);
  }

  const normalizedUrl = rawUrl.replace(/\/+$/, '');
  const content =
    `window.DIGITALK_CONFIG = {\n` +
    `  supabaseUrl: ${JSON.stringify(normalizedUrl)},\n` +
    `  supabasePublishableKey: ${JSON.stringify(rawKey)},\n` +
    `  defaultEventSlug: ${JSON.stringify(defaultSlug)},\n` +
    `};\n`;
  fs.writeFileSync(outPath, content, 'utf8');
  console.log(`Generated digitalk_by_momentalk/config.js for ${normalizedUrl}.`);
} else if (process.env.VERCEL === '1') {
  console.error('Fail-closed: Environment variables DIGITALK_SUPABASE_URL dan DIGITALK_SUPABASE_PUBLISHABLE_KEY wajib diisi pada build Vercel.');
  process.exit(1);
} else {
  console.log('No environment variables detected; keeping existing digitalk_by_momentalk/config.js without fallback URL.');
}
