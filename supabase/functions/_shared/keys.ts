export function resolveApiKeyFromJsonDict(
  rawJson: string | undefined,
  envLookup: (name: string) => string | undefined,
  fallbackEnvNames: string[],
): string | null {
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson) as Record<string, unknown>;
      const defaultEntry = parsed?.default;
      if (typeof defaultEntry === 'string' && defaultEntry.trim()) {
        const trimmed = defaultEntry.trim();
        // Nilai JSON `SUPABASE_PUBLISHABLE_KEYS`/`SUPABASE_SECRET_KEYS` berisi nilai kunci langsung (`sb_...`).
        // Tetap cek envLookup bila di masa depan berbentuk nama variabel env.
        const indirect = envLookup(trimmed);
        return indirect && indirect.trim() ? indirect.trim() : trimmed;
      }
    } catch {
      // Lanjut ke fallback env var tunggal
    }
  }

  for (const name of fallbackEnvNames) {
    const val = envLookup(name);
    if (val && val.trim()) return val.trim();
  }

  return null;
}

export function collectSecretKeysFromEnv(envLookup: (name: string) => string | undefined): string[] {
  const keys = new Set<string>();
  const rawDict = envLookup('SUPABASE_SECRET_KEYS');
  if (rawDict) {
    try {
      const parsed = JSON.parse(rawDict) as Record<string, unknown>;
      for (const v of Object.values(parsed ?? {})) {
        if (typeof v === 'string' && v.trim()) {
          const indirect = envLookup(v.trim());
          keys.add(indirect?.trim() || v.trim());
        }
      }
    } catch {
      // Abaikan jika JSON invalid
    }
  }

  for (const name of ['SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY']) {
    const val = envLookup(name)?.trim();
    if (val) keys.add(val);
  }

  return Array.from(keys);
}
