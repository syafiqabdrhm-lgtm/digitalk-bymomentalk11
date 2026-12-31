export interface CleanupRpcClient {
  rpc: (
    fn: string,
    args?: Record<string, unknown>,
  ) => Promise<{ data: any; error: { message?: string } | null }>;
  storage: {
    from: (bucket: string) => {
      remove: (paths: string[]) => Promise<{ data: unknown[] | null; error: { message?: string } | null }>;
    };
  };
}

export interface CleanupRunResult {
  ok: boolean;
  status?: number;
  code?: string;
  message?: string;
  removed_storage_files?: number;
  purged_events?: number;
  deleted_memories?: number;
  deleted_frames?: number;
  deleted_intents?: number;
  deleted_rate_limits?: number;
}

export async function runCleanup(
  adminClient: CleanupRpcClient,
  options: {
    bucketName?: string;
    eventLimit?: number;
    orphanLimit?: number;
    rateLimitMaxAgeHours?: number;
  } = {},
): Promise<CleanupRunResult> {
  const bucketName = options.bucketName ?? 'digitalk-media';
  const eventLimit = options.eventLimit ?? 10;
  const orphanLimit = options.orphanLimit ?? 100;
  const rateLimitMaxAgeHours = options.rateLimitMaxAgeHours ?? 24;

  const { data: targets, error: targetsErr } = await adminClient.rpc('rpc_get_due_cleanup_targets', {
    p_event_limit: eventLimit,
    p_orphan_limit: orphanLimit,
  });

  if (targetsErr) {
    console.error('rpc_get_due_cleanup_targets error:', targetsErr.message);
    return {
      ok: false,
      status: 500,
      code: 'db_error',
      message: 'Gagal mengambil daftar target pembersihan.',
    };
  }

  const expiredEvents = Array.isArray(targets?.expired_events) ? targets.expired_events : [];
  const orphanIntents = Array.isArray(targets?.orphan_intents) ? targets.orphan_intents : [];

  const pathSet = new Set<string>();
  const purgedEventIds: string[] = [];
  const purgedIntentIds: string[] = [];

  for (const ev of expiredEvents) {
    if (typeof ev?.event_id === 'string') {
      purgedEventIds.push(ev.event_id);
    }
    if (Array.isArray(ev?.media_paths)) {
      for (const p of ev.media_paths) {
        if (typeof p === 'string' && p.trim().length > 0) {
          pathSet.add(p);
        }
      }
    }
  }

  for (const intent of orphanIntents) {
    if (typeof intent?.intent_id === 'string') {
      purgedIntentIds.push(intent.intent_id);
    }
    if (typeof intent?.photo_path === 'string' && intent.photo_path.trim().length > 0) {
      pathSet.add(intent.photo_path);
    }
    if (typeof intent?.audio_path === 'string' && intent.audio_path.trim().length > 0) {
      pathSet.add(intent.audio_path);
    }
  }

  // Hapus file fisik di Storage terlebih dahulu; jika gagal pada batch mana pun,
  // hentikan sebelum finalisasi DB agar referensi file tetap tersimpan untuk retry berikutnya.
  const pathsToDelete = Array.from(pathSet);
  let removedStorageCount = 0;

  for (let i = 0; i < pathsToDelete.length; i += 100) {
    const batch = pathsToDelete.slice(i, i + 100);
    const { data: removed, error: remErr } = await adminClient.storage
      .from(bucketName)
      .remove(batch);

    if (remErr) {
      console.error('Storage remove error during cleanup:', remErr.message);
      return {
        ok: false,
        status: 500,
        code: 'storage_cleanup_error',
        message: 'Gagal menghapus file kadaluarsa di Storage.',
      };
    }
    removedStorageCount += Array.isArray(removed) ? removed.length : batch.length;
  }

  const { data: finalized, error: finErr } = await adminClient.rpc('rpc_finalize_cleanup', {
    p_purged_event_ids: purgedEventIds,
    p_purged_intent_ids: purgedIntentIds,
    p_rate_limit_max_age_hours: rateLimitMaxAgeHours,
  });

  if (finErr) {
    console.error('rpc_finalize_cleanup error:', finErr.message);
    return {
      ok: false,
      status: 500,
      code: 'finalize_cleanup_error',
      message: 'File terhapus, namun gagal membersihkan baris database.',
    };
  }

  return {
    ok: true,
    removed_storage_files: removedStorageCount,
    ...(finalized && typeof finalized === 'object' ? finalized : {}),
  };
}
