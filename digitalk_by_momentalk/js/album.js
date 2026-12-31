(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.DigitalkAlbum = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function filterMemories(memories, rawQuery) {
    const query = String(rawQuery || '').trim().toLowerCase();
    return (Array.isArray(memories) ? memories : []).filter((x) => {
      if (x.status === 'rejected') return false;
      if (!query) return true;
      return (
        String(x.guest_name || '').toLowerCase().includes(query) ||
        String(x.wish || '').toLowerCase().includes(query)
      );
    });
  }

  function buildSinglePhotoFilename(memory) {
    const slugName = String(memory?.guest_name || 'tamu').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    return `digitalk-${slugName}-${String(memory?.id || '').slice(0, 6)}.jpg`;
  }

  function buildMemoryCardHtml(x, { escapeHtml, formatDateTimeDisplay }) {
    return `
      <article class="memory-card">
        <img loading="lazy" src="${escapeHtml(x.photo_url)}" alt="Foto berbingkai dari ${escapeHtml(x.guest_name)}">
        <h3>${escapeHtml(x.guest_name)}</h3>
        <p>${escapeHtml(x.wish)}</p>
        <div class="memory-meta">${escapeHtml(formatDateTimeDisplay(x.submitted_at))}${x.audio_url ? ' · ♫ Pesan suara' : ''}</div>
        ${x.audio_url ? `<audio controls style="width:100%;height:34px" src="${escapeHtml(x.audio_url)}"></audio>` : ''}
        <div class="memory-card-footer">
          <button type="button" class="btn outline small" data-download-id="${escapeHtml(x.id)}">Unduh foto</button>
        </div>
      </article>
    `;
  }

  function renderAlbumUI({ $, state, escapeHtml, formatDateTimeDisplay }) {
    const query = $('album-search').value.trim().toLowerCase();
    const filtered = filterMemories(state.memories, query);

    $('album-count').textContent = `${filtered.length} kenangan`;
    $('download-album-btn').disabled = filtered.length === 0;

    const grid = $('album-grid');
    if (!filtered.length) {
      grid.innerHTML = query
        ? `<div class="empty">
            <h3>Tidak ada hasil untuk "${escapeHtml(query)}"</h3>
            <p class="hint">Coba kata kunci lain atau tampilkan semua kenangan.</p>
            <button type="button" class="btn small outline" id="clear-album-search">Hapus pencarian</button>
          </div>`
        : `<div class="empty">
            <h3>Belum ada kenangan</h3>
            <p class="hint">Jadilah tamu pertama yang mengirimkan foto berbingkai dan doa di album ini.</p>
            <button type="button" class="btn small" data-go="how">Kirim kenangan</button>
          </div>`;
      return;
    }

    grid.innerHTML = filtered.map((x) => buildMemoryCardHtml(x, { escapeHtml, formatDateTimeDisplay })).join('');
  }

  async function downloadSinglePhoto(memory, fetchImpl = fetch) {
    if (!memory?.photo_url) return;
    const res = await fetchImpl(memory.photo_url);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = buildSinglePhotoFilename(memory);
    a.click();
    URL.revokeObjectURL(url);
  }

  async function buildAlbumZipEntries(items, { fetchImpl = fetch, batchSize = 6 } = {}) {
    const entries = [];
    let failedCount = 0;

    for (let start = 0; start < items.length; start += batchSize) {
      const chunk = items.slice(start, start + batchSize);
      const results = await Promise.all(
        chunk.map(async (m, idx) => {
          const globalIdx = start + idx;
          try {
            const res = await fetchImpl(m.photo_url);
            if (!res.ok) return null;
            const buf = new Uint8Array(await res.arrayBuffer());
            const safeGuest = String(m.guest_name || 'tamu').replace(/[^a-zA-Z0-9_-]+/g, '_');
            return {
              name: `${String(globalIdx + 1).padStart(3, '0')}-${safeGuest}-${String(m.id).slice(0, 6)}.jpg`,
              data: buf,
            };
          } catch {
            return null;
          }
        }),
      );
      for (const entry of results) {
        if (entry) entries.push(entry);
        else failedCount += 1;
      }
    }

    return { entries, failedCount };
  }

  function bindAlbumEvents({
    $,
    state,
    buildZipBytes,
    escapeHtml,
    formatDateTimeDisplay,
    refreshPublicData,
    toast,
  }) {
    const render = () => renderAlbumUI({ $, state, escapeHtml, formatDateTimeDisplay });

    $('album-search').addEventListener('input', render);

    document.addEventListener('click', (e) => {
      if (e.target.id === 'clear-album-search') {
        $('album-search').value = '';
        render();
      }
    });

    $('album-grid').addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-download-id]');
      if (!btn) return;
      const item = state.memories.find((m) => m.id === btn.dataset.downloadId);
      if (!item) return;
      try {
        await downloadSinglePhoto(item);
        toast('Foto kenangan diunduh.');
      } catch {
        toast('Gagal mengunduh foto. Coba lagi sebentar.', { type: 'error' });
      }
    });

    $('download-album-btn').addEventListener('click', async () => {
      const initialItems = state.memories.filter((x) => x.status !== 'rejected' && x.photo_url);
      if (!initialItems.length) return;

      const btn = $('download-album-btn');
      const prevText = btn.textContent;
      btn.disabled = true;

      try {
        if (
          state.mode === 'online' &&
          state.urlsExpireAt &&
          Date.now() > new Date(state.urlsExpireAt).getTime() - 60_000
        ) {
          btn.textContent = 'Menyegarkan tautan...';
          await refreshPublicData();
        }

        const items = state.memories.filter((x) => x.status !== 'rejected' && x.photo_url);
        if (!items.length) throw new Error('Tidak ada foto yang dapat diunduh.');
        btn.textContent = `Menyiapkan (${items.length})...`;

        const { entries, failedCount } = await buildAlbumZipEntries(items);

        if (!entries.length) throw new Error('Tidak ada foto yang dapat diunduh.');
        if (failedCount > 0) {
          throw new Error(`${failedCount} dari ${items.length} foto gagal diunduh. Muat ulang halaman lalu coba Unduh Album lagi.`);
        }

        const zipBytes = buildZipBytes(entries);
        const zipBlob = new Blob([zipBytes], { type: 'application/zip' });
        const url = URL.createObjectURL(zipBlob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `digitalk-album-${state.event?.slug || 'kenangan'}.zip`;
        a.click();
        URL.revokeObjectURL(url);
        toast(`Album berisi ${entries.length} foto berhasil diunduh.`);
      } catch (err) {
        toast(err.message || 'Gagal mengemas album. Coba unduh per foto.', { type: 'error' });
      } finally {
        btn.disabled = false;
        btn.textContent = prevText;
      }
    });
  }

  return {
    filterMemories,
    buildSinglePhotoFilename,
    buildMemoryCardHtml,
    renderAlbumUI,
    downloadSinglePhoto,
    buildAlbumZipEntries,
    bindAlbumEvents,
  };
});
