(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.DigitalkHeroCover = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function getCurrentEventId(state) {
    return state.mode === 'demo' ? 'demo-event' : state.adminSelectedEventId;
  }

  function computeCoverScale(srcW, srcH, maxDim) {
    return Math.min(1, maxDim / Math.max(srcW, srcH));
  }

  function clampPointerPercent(clientCoord, startCoord, size) {
    if (!size) return 50;
    return Math.round(Math.min(100, Math.max(0, ((clientCoord - startCoord) / size) * 100)));
  }

  function applyHeroCover({ $, DEFAULTS, normalizeCoverSettings }, url, coupleName, rawSettings) {
    const heroArt = $('hero-art');
    const heroSection = heroArt?.closest('.hero');
    const frame = $('hero-photo-frame');
    const coverImg = $('hero-cover-img');
    const fallbackImg = $('hero-fallback-img');
    if (!heroArt || !frame || !coverImg || !fallbackImg) return;

    const cs = normalizeCoverSettings(rawSettings);
    coverImg.style.setProperty('--cover-dx', `${cs.desktop_x}%`);
    coverImg.style.setProperty('--cover-dy', `${cs.desktop_y}%`);
    coverImg.style.setProperty('--cover-dz', String(cs.desktop_zoom));
    coverImg.style.setProperty('--cover-mx', `${cs.mobile_x}%`);
    coverImg.style.setProperty('--cover-my', `${cs.mobile_y}%`);
    coverImg.style.setProperty('--cover-mz', String(cs.mobile_zoom));

    const cleanUrl = typeof url === 'string' ? url.trim() : '';
    const resetToFallback = () => {
      coverImg.removeAttribute('src');
      coverImg.onerror = null;
      frame.classList.add('hidden');
      fallbackImg.classList.remove('hidden');
      heroArt.classList.remove('has-photo');
      if (heroSection) heroSection.classList.remove('has-photo');
    };

    if (!cleanUrl) {
      resetToFallback();
      return;
    }

    coverImg.alt = `Foto pasangan ${coupleName || DEFAULTS.couple}`;
    coverImg.onerror = resetToFallback;
    coverImg.src = cleanUrl;
    frame.classList.remove('hidden');
    fallbackImg.classList.add('hidden');
    heroArt.classList.add('has-photo');
    if (heroSection) heroSection.classList.add('has-photo');
  }

  function getActiveCoverEditorSettings(state) {
    if (state.coverDraft?.settings) return state.coverDraft.settings;
    return state.coverSavedSettings;
  }

  function renderCoverEditorUI({ $, state, DEFAULTS, normalizeCoverSettings, formatFileSize }) {
    const editor = $('cover-editor');
    const saveBtn = $('cover-save-btn');
    const cancelBtn = $('cover-cancel-btn');
    const uploadBtn = $('cover-upload-btn');
    const removeBtn = $('cover-remove-btn');
    const previewImg = $('admin-cover-preview-img');
    const emptyLabel = $('admin-cover-empty-label');
    if (!editor || !saveBtn || !cancelBtn || !uploadBtn || !removeBtn || !previewImg || !emptyLabel) return;

    const currentEventId = getCurrentEventId(state);
    const draft = state.coverDraft && state.coverDraft.eventId === currentEventId ? state.coverDraft : null;
    if (state.coverDraft && !draft) {
      state.coverDraft = null;
    }

    const activeUrl = draft?.previewUrl || state.coverSavedUrl || '';
    const cs = normalizeCoverSettings(draft?.settings || state.coverSavedSettings);
    const coupleName = $('set-couple')?.value.trim() || DEFAULTS.couple;

    const canEdit = state.mode === 'demo' || Boolean(state.adminSelectedEventId);
    const controlsDisabled = !canEdit || state.coverBusy;
    uploadBtn.disabled = controlsDisabled;
    removeBtn.disabled = controlsDisabled;
    if ($('cover-file-input')) $('cover-file-input').disabled = controlsDisabled;
    if ($('cover-cancel-btn')) $('cover-cancel-btn').disabled = state.coverBusy;

    if (activeUrl) {
      previewImg.alt = `Pratinjau foto pasangan ${coupleName}`;
      previewImg.src = activeUrl;
      previewImg.style.objectPosition = `${cs.desktop_x}% ${cs.desktop_y}%`;
      previewImg.classList.remove('hidden');
      emptyLabel.classList.add('hidden');
      uploadBtn.textContent = 'Ganti foto';
      removeBtn.classList.toggle('hidden', !state.coverSavedUrl);
      editor.classList.remove('hidden');
    } else {
      previewImg.removeAttribute('src');
      previewImg.classList.add('hidden');
      emptyLabel.classList.remove('hidden');
      uploadBtn.textContent = 'Unggah foto';
      removeBtn.classList.add('hidden');
      editor.classList.add('hidden');
    }

    const metaEl = $('cover-file-meta');
    if (metaEl) {
      if (draft?.meta) {
        metaEl.textContent = `${draft.meta.name} · ${formatFileSize(draft.meta.size)} · ${draft.meta.width}×${draft.meta.height} px`;
        metaEl.classList.remove('hidden');
      } else {
        metaEl.textContent = '';
        metaEl.classList.add('hidden');
      }
    }

    const hasNewFile = Boolean(draft?.file || draft?.dataUrl);
    const hasDirtySettings = Boolean(draft?.dirty);
    if (hasNewFile) {
      if (!state.coverBusy) saveBtn.textContent = 'Simpan foto sampul';
      saveBtn.classList.remove('hidden');
      saveBtn.disabled = controlsDisabled;
      cancelBtn.classList.remove('hidden');
    } else if (hasDirtySettings && state.coverSavedUrl) {
      if (!state.coverBusy) saveBtn.textContent = 'Simpan posisi';
      saveBtn.classList.remove('hidden');
      saveBtn.disabled = controlsDisabled;
      cancelBtn.classList.remove('hidden');
    } else {
      saveBtn.classList.add('hidden');
      cancelBtn.classList.add('hidden');
    }

    if (!activeUrl) return;

    const dImg = $('cover-stage-desktop-img');
    const mImg = $('cover-stage-mobile-img');
    const dDot = $('cover-dot-desktop');
    const mDot = $('cover-dot-mobile');
    if (dImg) {
      dImg.src = activeUrl;
      dImg.style.objectPosition = `${cs.desktop_x}% ${cs.desktop_y}%`;
      dImg.style.transformOrigin = `${cs.desktop_x}% ${cs.desktop_y}%`;
      dImg.style.transform = `scale(${cs.desktop_zoom})`;
    }
    if (mImg) {
      mImg.src = activeUrl;
      mImg.style.objectPosition = `${cs.mobile_x}% ${cs.mobile_y}%`;
      mImg.style.transformOrigin = `${cs.mobile_x}% ${cs.mobile_y}%`;
      mImg.style.transform = `scale(${cs.mobile_zoom})`;
    }
    if (dDot) {
      dDot.style.left = `${cs.desktop_x}%`;
      dDot.style.top = `${cs.desktop_y}%`;
    }
    if (mDot) {
      mDot.style.left = `${cs.mobile_x}%`;
      mDot.style.top = `${cs.mobile_y}%`;
    }
    if ($('cover-sample-desktop')) $('cover-sample-desktop').textContent = coupleName;
    if ($('cover-sample-mobile')) $('cover-sample-mobile').textContent = coupleName;

    const vp = state.coverEditorViewport === 'mobile' ? 'mobile' : 'desktop';
    document.querySelectorAll('[data-cover-viewport]').forEach((btn) => {
      const isActive = btn.dataset.coverViewport === vp;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', String(isActive));
    });
    $('cover-preview-desktop')?.classList.toggle('is-active-stage', vp === 'desktop');
    $('cover-preview-mobile')?.classList.toggle('is-active-stage', vp === 'mobile');

    const px = vp === 'mobile' ? cs.mobile_x : cs.desktop_x;
    const py = vp === 'mobile' ? cs.mobile_y : cs.desktop_y;
    const pz = vp === 'mobile' ? cs.mobile_zoom : cs.desktop_zoom;
    if ($('cover-pos-x')) $('cover-pos-x').value = String(px);
    if ($('cover-pos-y')) $('cover-pos-y').value = String(py);
    if ($('cover-zoom')) $('cover-zoom').value = String(pz);
    if ($('cover-pos-x-val')) $('cover-pos-x-val').textContent = `${Math.round(px)}%`;
    if ($('cover-pos-y-val')) $('cover-pos-y-val').textContent = `${Math.round(py)}%`;
    if ($('cover-zoom-val')) $('cover-zoom-val').textContent = `${pz.toFixed(2)}×`;
  }

  function renderAdminCoverPreview(deps, url, coupleName, rawSettings) {
    const { $, state, normalizeCoverSettings } = deps;
    const modeHint = $('cover-mode-hint');
    const errEl = $('cover-error');
    const cleanUrl = typeof url === 'string' ? url.trim() : '';
    const currentEventId = getCurrentEventId(state);

    state.coverSavedUrl = cleanUrl;
    state.coverSavedSettings = normalizeCoverSettings(rawSettings);
    // Hanya reset draft jika berpindah event; jangan hilangkan pratinjau yang belum disimpan saat render ulang event yang sama.
    if (state.coverDraft && state.coverDraft.eventId !== currentEventId) {
      state.coverDraft = null;
    }

    if (errEl) {
      errEl.textContent = '';
      errEl.classList.add('hidden');
    }
    if (modeHint) {
      if (state.mode === 'online' && !state.adminSelectedEventId) {
        modeHint.textContent = 'Simpan acara terlebih dahulu sebelum mengunggah foto sampul.';
        modeHint.classList.remove('hidden');
      } else {
        modeHint.textContent = '';
        modeHint.classList.add('hidden');
      }
    }

    renderCoverEditorUI(deps);
  }

  async function processCoverPhotoFile({ validateHeroFileMeta, MAX_COVER_DIMENSION }, file) {
    const fileMeta = await validateHeroFileMeta(file);

    const rawDataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Gagal membaca file foto.'));
      reader.readAsDataURL(file);
    });

    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('File bukan gambar yang valid atau rusak.'));
      el.src = rawDataUrl;
    });

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    if (!srcW || !srcH) {
      throw new Error('Dimensi gambar tidak valid.');
    }

    const scale = computeCoverScale(srcW, srcH, MAX_COVER_DIMENSION);
    const targetW = Math.max(1, Math.round(srcW * scale));
    const targetH = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Browser tidak mendukung pemrosesan gambar.');
    ctx.drawImage(img, 0, 0, targetW, targetH);

    let dataUrl = canvas.toDataURL('image/webp', 0.86);
    if (!dataUrl.startsWith('data:image/webp')) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.86);
    }
    return {
      dataUrl,
      mime: fileMeta.mime,
      meta: {
        name: fileMeta.name,
        size: fileMeta.size,
        width: srcW,
        height: srcH,
      },
    };
  }

  function ensureCoverDraft(state) {
    const currentEventId = getCurrentEventId(state);
    if (!currentEventId) return null;
    if (!state.coverDraft || state.coverDraft.eventId !== currentEventId) {
      state.coverDraft = {
        eventId: currentEventId,
        file: null,
        dataUrl: '',
        mime: '',
        previewUrl: state.coverSavedUrl,
        settings: { ...state.coverSavedSettings },
        dirty: false,
      };
    }
    return state.coverDraft;
  }

  function updateCoverDraftField(deps, patch) {
    const { state, normalizeCoverSettings } = deps;
    const draft = ensureCoverDraft(state);
    if (!draft) return;
    draft.settings = normalizeCoverSettings({ ...draft.settings, ...patch });
    draft.dirty = true;
    renderCoverEditorUI(deps);
  }

  function bindHeroCoverEvents(deps) {
    const {
      $,
      state,
      DEFAULTS,
      DEFAULT_COVER_SETTINGS,
      MAX_COVER_DIMENSION,
      normalizeCoverSettings,
      validateHeroFileMeta,
      describeUploadError,
      setUploadFeedback,
      toast,
      getAccessToken,
      callEdgeFunction,
      uploadToSignedStorage,
      refreshPublicData,
      renderDemoAdmin,
      showConfirmDialog,
    } = deps;

    const renderEditor = () => renderCoverEditorUI(deps);
    const renderPreview = (url, coupleName, rawSettings) => renderAdminCoverPreview(deps, url, coupleName, rawSettings);
    const updateField = (patch) => updateCoverDraftField(deps, patch);

    $('cover-upload-btn')?.addEventListener('click', () => {
      if (state.coverBusy) return;
      if (state.mode === 'online' && !state.adminSelectedEventId) {
        toast('Simpan acara terlebih dahulu sebelum mengunggah foto sampul.', { type: 'error' });
        return;
      }
      $('cover-file-input')?.click();
    });

    $('cover-file-input')?.addEventListener('change', async (e) => {
      const input = e.target;
      const file = input.files?.[0];
      input.value = '';
      if (!file || state.coverBusy) return;
      const currentEventId = getCurrentEventId(state);
      if (!currentEventId) {
        toast('Simpan acara terlebih dahulu sebelum mengunggah foto sampul.', { type: 'error' });
        return;
      }

      const uploadBtn = $('cover-upload-btn');
      const prevLabel = uploadBtn.textContent;
      state.coverBusy = true;
      setUploadFeedback('cover', { error: '', status: 'Memvalidasi format, ukuran, dan keaslian foto...' });
      uploadBtn.textContent = 'Memproses...';
      renderEditor();

      try {
        const processed = await processCoverPhotoFile({ validateHeroFileMeta, MAX_COVER_DIMENSION }, file);
        const activeEventId = getCurrentEventId(state);
        if (activeEventId !== currentEventId) {
          return;
        }
        state.coverDraft = {
          eventId: currentEventId,
          file,
          dataUrl: processed.dataUrl,
          mime: processed.mime,
          previewUrl: processed.dataUrl,
          meta: processed.meta,
          settings: normalizeCoverSettings(state.coverDraft?.eventId === currentEventId ? state.coverDraft.settings : state.coverSavedSettings),
          dirty: true,
        };
        setUploadFeedback('cover', { error: '', status: '' });
        toast('Pratinjau foto siap. Atur posisi bila perlu lalu tekan Simpan foto sampul.');
      } catch (err) {
        const msg = describeUploadError(err, 'Gagal memproses foto sampul.');
        setUploadFeedback('cover', { error: msg, status: '' });
        toast(msg, { type: 'error' });
      } finally {
        state.coverBusy = false;
        renderEditor();
        if (uploadBtn.textContent === 'Memproses...') {
          uploadBtn.textContent = prevLabel;
        }
      }
    });

    document.querySelectorAll('[data-cover-viewport]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.coverEditorViewport = btn.dataset.coverViewport === 'mobile' ? 'mobile' : 'desktop';
        renderEditor();
      });
    });

    $('cover-sync-desktop-btn')?.addEventListener('click', () => {
      const cs = getActiveCoverEditorSettings(state);
      state.coverEditorViewport = 'mobile';
      updateField({
        mobile_x: cs.desktop_x,
        mobile_y: cs.desktop_y,
        mobile_zoom: cs.desktop_zoom,
      });
    });

    $('cover-reset-focal-btn')?.addEventListener('click', () => {
      const vp = state.coverEditorViewport === 'mobile' ? 'mobile' : 'desktop';
      updateField(
        vp === 'mobile'
          ? { mobile_x: 50, mobile_y: 20, mobile_zoom: 1 }
          : { desktop_x: 50, desktop_y: 20, desktop_zoom: 1 },
      );
    });

    $('cover-pos-x')?.addEventListener('input', (e) => {
      const val = Number(e.target.value);
      updateField(state.coverEditorViewport === 'mobile' ? { mobile_x: val } : { desktop_x: val });
    });
    $('cover-pos-y')?.addEventListener('input', (e) => {
      const val = Number(e.target.value);
      updateField(state.coverEditorViewport === 'mobile' ? { mobile_y: val } : { desktop_y: val });
    });
    $('cover-zoom')?.addEventListener('input', (e) => {
      const val = Number(e.target.value);
      updateField(state.coverEditorViewport === 'mobile' ? { mobile_zoom: val } : { desktop_zoom: val });
    });

    function bindCoverStageDrag(stageId, viewport) {
      const stage = $(stageId);
      if (!stage) return;
      let dragging = false;
      const applyPointer = (ev) => {
        const rect = stage.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const x = clampPointerPercent(ev.clientX, rect.left, rect.width);
        const y = clampPointerPercent(ev.clientY, rect.top, rect.height);
        state.coverEditorViewport = viewport;
        updateField(viewport === 'mobile' ? { mobile_x: x, mobile_y: y } : { desktop_x: x, desktop_y: y });
      };
      stage.addEventListener('pointerdown', (ev) => {
        dragging = true;
        stage.setPointerCapture?.(ev.pointerId);
        applyPointer(ev);
      });
      stage.addEventListener('pointermove', (ev) => {
        if (!dragging) return;
        applyPointer(ev);
      });
      const endDrag = () => { dragging = false; };
      stage.addEventListener('pointerup', endDrag);
      stage.addEventListener('pointercancel', endDrag);
    }
    bindCoverStageDrag('cover-preview-desktop', 'desktop');
    bindCoverStageDrag('cover-preview-mobile', 'mobile');

    $('cover-cancel-btn')?.addEventListener('click', () => {
      if (state.coverBusy) return;
      state.coverDraft = null;
      setUploadFeedback('cover');
      renderEditor();
    });

    $('cover-save-btn')?.addEventListener('click', async () => {
      if (state.coverBusy) return;
      const draft = state.coverDraft;
      if (!draft) return;

      const saveBtn = $('cover-save-btn');
      const prevLabel = saveBtn.textContent;
      state.coverBusy = true;
      saveBtn.textContent = 'Menyimpan...';
      setUploadFeedback('cover', { error: '', status: draft.file ? 'Menyiapkan unggahan foto sampul...' : 'Menyimpan posisi foto sampul...' });
      renderEditor();

      try {
        const coverSettings = normalizeCoverSettings(draft.settings);

        if (state.mode === 'demo') {
          const nextSettings = {
            ...state.demoSettings,
            coverImage: draft.dataUrl || state.demoSettings.coverImage || '',
            coverSettings,
          };
          try {
            localStorage.setItem('digitalk-settings', JSON.stringify(nextSettings));
          } catch {
            throw new Error('Ruang penyimpanan browser penuh. Gunakan foto yang lebih kecil.');
          }
          state.demoSettings = nextSettings;
          state.coverDraft = null;
          setUploadFeedback('cover');
          await refreshPublicData();
          renderDemoAdmin();
          toast(draft.dataUrl ? 'Foto sampul pasangan berhasil disimpan.' : 'Posisi foto sampul berhasil disimpan.');
          return;
        }

        const eventId = state.adminSelectedEventId;
        if (!eventId || draft.eventId !== eventId) {
          throw new Error('Acara berubah sebelum foto disimpan. Silakan ulangi pada acara yang aktif.');
        }
        const token = await getAccessToken();
        if (!token) throw new Error('Sesi admin tidak ditemukan. Silakan masuk ulang.');

        let updatedEvent = null;
        if (draft.file) {
          const ticket = await callEdgeFunction('admin-manage', {
            action: 'create_cover_upload_url',
            event_id: eventId,
            mime: draft.mime,
            size: draft.file.size,
          }, token);
          setUploadFeedback('cover', { status: 'Mengunggah foto sampul ke penyimpanan privat...' });
          await uploadToSignedStorage(ticket.image_path, ticket.upload_token, draft.file, draft.mime);
          setUploadFeedback('cover', { status: 'Memverifikasi keaslian gambar di server...' });
          const confirmed = await callEdgeFunction('admin-manage', {
            action: 'confirm_cover',
            event_id: eventId,
            image_path: ticket.image_path,
            cover_settings: coverSettings,
          }, token);
          updatedEvent = confirmed.event;
        } else {
          const updated = await callEdgeFunction('admin-manage', {
            action: 'update_cover_settings',
            event_id: eventId,
            cover_settings: coverSettings,
          }, token);
          updatedEvent = updated.event;
        }

        setUploadFeedback('cover');
        if (updatedEvent) {
          state.adminEvents = state.adminEvents.map((ev) => (ev.id === updatedEvent.id ? updatedEvent : ev));
          if (state.adminSelectedEventId === updatedEvent.id) {
            state.coverDraft = null;
            renderPreview(updatedEvent.cover_image_url || '', updatedEvent.couple_names || DEFAULTS.couple, updatedEvent.cover_settings);
          }
        }
        if (state.event?.id === eventId) {
          await refreshPublicData();
        }
        toast(draft.file ? 'Foto sampul pasangan berhasil diunggah.' : 'Posisi foto sampul berhasil disimpan.');
      } catch (err) {
        const msg = describeUploadError(err, 'Gagal menyimpan foto sampul.');
        setUploadFeedback('cover', { error: msg, status: '' });
        toast(msg, { type: 'error' });
      } finally {
        state.coverBusy = false;
        renderEditor();
        if (saveBtn.textContent === 'Menyimpan...') {
          saveBtn.textContent = prevLabel;
        }
      }
    });

    $('cover-remove-btn')?.addEventListener('click', async () => {
      if (state.coverBusy) return;
      if (state.mode === 'demo') {
        if (!state.demoSettings.coverImage) return;
        const ok = await showConfirmDialog({
          title: 'Hapus foto sampul pasangan?',
          body: 'Halaman depan akan kembali menampilkan ilustrasi pasangan default.',
          okLabel: 'Hapus foto',
        });
        if (!ok) return;

        state.demoSettings = {
          ...state.demoSettings,
          coverImage: '',
          coverSettings: { ...DEFAULT_COVER_SETTINGS },
        };
        localStorage.setItem('digitalk-settings', JSON.stringify(state.demoSettings));
        state.coverDraft = null;
        setUploadFeedback('cover');
        await refreshPublicData();
        renderDemoAdmin();
        toast('Foto sampul dihapus. Kembali ke ilustrasi default.');
        return;
      }

      const eventId = state.adminSelectedEventId;
      if (!eventId || !state.coverSavedUrl) return;
      const ok = await showConfirmDialog({
        title: 'Hapus foto sampul pasangan?',
        body: 'File foto akan dihapus dari server dan halaman publik acara akan kembali menampilkan ilustrasi default.',
        okLabel: 'Hapus foto',
      });
      if (!ok) return;

      state.coverBusy = true;
      setUploadFeedback('cover', { error: '', status: 'Menghapus foto sampul...' });
      renderEditor();

      try {
        const token = await getAccessToken();
        if (!token) throw new Error('Sesi admin tidak ditemukan. Silakan masuk ulang.');
        const res = await callEdgeFunction('admin-manage', {
          action: 'delete_cover',
          event_id: eventId,
        }, token);
        setUploadFeedback('cover');
        if (res.event) {
          state.adminEvents = state.adminEvents.map((ev) => (ev.id === res.event.id ? res.event : ev));
          if (state.adminSelectedEventId === res.event.id) {
            state.coverDraft = null;
            renderPreview('', res.event.couple_names || DEFAULTS.couple, res.event.cover_settings);
          }
        }
        if (state.event?.id === eventId) {
          await refreshPublicData();
        }
        toast('Foto sampul dihapus. Kembali ke ilustrasi default.');
      } catch (err) {
        const msg = describeUploadError(err, 'Gagal menghapus foto sampul.');
        setUploadFeedback('cover', { error: msg, status: '' });
        toast(msg, { type: 'error' });
      } finally {
        state.coverBusy = false;
        renderEditor();
      }
    });
  }

  return {
    getCurrentEventId,
    computeCoverScale,
    clampPointerPercent,
    applyHeroCover,
    getActiveCoverEditorSettings,
    renderCoverEditorUI,
    renderAdminCoverPreview,
    processCoverPhotoFile,
    ensureCoverDraft,
    updateCoverDraftField,
    bindHeroCoverEvents,
  };
});
