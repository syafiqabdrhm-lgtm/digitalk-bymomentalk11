(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.DigitalkAdmin = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function isValidTotpCode(code) {
    return /^\d{6}$/.test(String(code || '').trim());
  }

  function buildEventShareUrl(origin, slug) {
    return `${origin}/?event=${encodeURIComponent(slug)}`;
  }

  function formatExportFilename(slug, dateIso) {
    const safeSlug = slug || 'backup';
    return `digitalk-${safeSlug}-${dateIso}.json`;
  }

  function createAdminController(deps) {
    const {
      $,
      state,
      supabaseClient,
      DEFAULTS,
      DEFAULT_FRAME_TRANSFORM,
      normalizeFrameTransform,
      applyFrameTransformStyle,
      formatFrameTransformLabel,
      formatAspectRatioLabel,
      formatFileSize,
      formatDateDisplay,
      formatDateTimeDisplay,
      validatePngFrameFile,
      describeUploadError,
      setUploadFeedback,
      revokeFrameDraftPreview,
      clearFrameDraft,
      saveDemoFrames,
      demoGetAll,
      demoDeleteMemory,
      escapeHtml,
      toast,
      showConfirmDialog,
      showView,
      callEdgeFunction,
      uploadToSignedStorage,
      refreshPublicData,
      renderAdminCoverPreview,
    } = deps;

    async function getAccessToken() {
      if (!supabaseClient) return null;
      const { data } = await supabaseClient.auth.getSession();
      return data.session?.access_token || null;
    }

    function showAdminAuthStep(step) {
      $('admin-workspace').classList.add('hidden');
      $('admin-auth-panel').classList.remove('hidden');
      $('admin-login-box').classList.toggle('hidden', step !== 'login');
      $('admin-mfa-enroll-box').classList.toggle('hidden', step !== 'enroll');
      $('admin-mfa-verify-box').classList.toggle('hidden', step !== 'verify');
      if (step === 'login') $('admin-logout-btn').classList.add('hidden');
      else $('admin-logout-btn').classList.remove('hidden');
    }

    async function startTotpEnrollment() {
      showAdminAuthStep('enroll');
      const { data, error } = await supabaseClient.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: 'Momentalk Admin Authenticator',
      });
      if (error) {
        $('admin-alert').textContent = error.message;
        $('admin-alert').classList.remove('hidden');
        return;
      }
      state.pendingMfaFactorId = data.id;
      $('mfa-qr-img').src = data.totp.qr_code;
      $('mfa-qr-img').classList.remove('hidden');
      $('mfa-secret-text').textContent = data.totp.secret;
    }

    function clearAdminAuthErrors(inputIds = []) {
      $('admin-alert').classList.add('hidden');
      for (const id of inputIds) {
        const el = $(id);
        if (!el) continue;
        el.removeAttribute('aria-invalid');
        el.removeAttribute('aria-describedby');
      }
    }

    function showAdminAuthError(message, inputIds = []) {
      $('admin-alert').textContent = message;
      $('admin-alert').classList.remove('hidden');
      for (const id of inputIds) {
        const el = $(id);
        if (!el) continue;
        el.setAttribute('aria-invalid', 'true');
        el.setAttribute('aria-describedby', 'admin-alert');
      }
      if (inputIds[0]) $(inputIds[0])?.focus();
    }

    async function openAdminView() {
      if (state.isEventUrl) {
        showView('home');
        return;
      }
      $('admin-alert').classList.add('hidden');
      if (state.mode === 'demo') {
        $('admin-auth-panel').classList.add('hidden');
        $('admin-workspace').classList.remove('hidden');
        $('admin-demo-notice').classList.remove('hidden');
        $('admin-event-switcher').classList.add('hidden');
        $('admin-logout-btn').classList.add('hidden');
        $('set-slug-wrap').classList.add('hidden');
        $('set-status-wrap').classList.add('hidden');
        $('admin-frame-upload-form').classList.remove('hidden');
        renderDemoAdmin();
        return;
      }

      $('admin-demo-notice').classList.add('hidden');
      $('set-slug-wrap').classList.remove('hidden');
      $('set-status-wrap').classList.remove('hidden');
      $('admin-frame-upload-form').classList.remove('hidden');

      const { data: sessionData } = await supabaseClient.auth.getSession();
      if (!sessionData.session) {
        showAdminAuthStep('login');
        return;
      }

      $('admin-logout-btn').classList.remove('hidden');

      const { data: aalData, error: aalErr } = await supabaseClient.auth.mfa.getAuthenticatorAssuranceLevel();
      if (aalErr) {
        showAdminAuthStep('login');
        return;
      }

      if (aalData.currentLevel === 'aal2') {
        $('admin-auth-panel').classList.add('hidden');
        $('admin-workspace').classList.remove('hidden');
        $('admin-event-switcher').classList.remove('hidden');
        await loadOnlineAdminWorkspace();
        return;
      }

      const { data: factorsData } = await supabaseClient.auth.mfa.listFactors();
      const verifiedTotp = (factorsData?.totp || []).find((f) => f.status === 'verified');
      if (verifiedTotp) {
        state.pendingMfaFactorId = verifiedTotp.id;
        showAdminAuthStep('verify');
      } else {
        await startTotpEnrollment();
      }
    }

    async function submitTotpCode(codeInputId) {
      clearAdminAuthErrors([codeInputId]);
      const code = $(codeInputId).value.trim();
      if (!isValidTotpCode(code)) {
        showAdminAuthError('Masukkan kode 6 digit angka dari aplikasi Authenticator.', [codeInputId]);
        return;
      }
      const { error } = await supabaseClient.auth.mfa.challengeAndVerify({
        factorId: state.pendingMfaFactorId,
        code,
      });
      if (error) {
        showAdminAuthError('Kode 6 digit salah atau sudah kedaluwarsa. Coba kode terbaru.', [codeInputId]);
        return;
      }
      $(codeInputId).value = '';
      await openAdminView();
      toast('Kunci ganda terverifikasi.');
    }

    function fillAdminEventForm(ev) {
      $('set-couple').value = ev?.couple_names || '';
      $('set-date').value = ev?.event_date || '';
      $('set-slug').value = ev?.slug || '';
      $('set-status').value = ev?.status || 'draft';
      $('set-message').value = ev?.welcome_message || DEFAULTS.message;
      renderAdminCoverPreview(ev?.cover_image_url || '', ev?.couple_names || DEFAULTS.couple, ev?.cover_settings);

      const linkBtn = $('copy-event-link-btn');
      const linkHint = $('admin-event-link-hint');
      if (ev?.slug) {
        const shareUrl = buildEventShareUrl(window.location.origin, ev.slug);
        linkBtn.classList.remove('hidden');
        linkBtn.dataset.url = shareUrl;
        linkHint.textContent = `Tautan QR tamu: ${shareUrl}${ev.purge_at ? ` · Jadwal hapus otomatis: ${formatDateDisplay(ev.purge_at)}` : ''}`;
        linkHint.classList.remove('hidden');
      } else {
        linkBtn.classList.add('hidden');
        linkHint.classList.add('hidden');
      }
    }

    async function loadOnlineAdminWorkspace() {
      try {
        const token = await getAccessToken();
        const { events } = await callEdgeFunction('admin-manage', { action: 'list_events' }, token);
        state.adminEvents = events || [];

        if (!state.adminSelectedEventId || !state.adminEvents.some((e) => e.id === state.adminSelectedEventId)) {
          state.adminSelectedEventId = state.adminEvents[0]?.id || null;
        }

        const select = $('admin-event-select');
        select.innerHTML = state.adminEvents.length
          ? state.adminEvents.map((ev) => `<option value="${escapeHtml(ev.id)}">${escapeHtml(ev.couple_names)} (${escapeHtml(ev.status)})</option>`).join('')
          : '<option value="">Belum ada acara, isi form di bawah lalu Simpan</option>';

        if (state.adminSelectedEventId) {
          select.value = state.adminSelectedEventId;
          await loadAdminEventDetails(state.adminSelectedEventId);
        } else {
          fillAdminEventForm(null);
        }
      } catch (err) {
        $('admin-alert').textContent = err.message || 'Gagal membuka Ruang Admin.';
        $('admin-alert').classList.remove('hidden');
        if (err.code === 'mfa_required' || err.status === 401) {
          await openAdminView();
        }
      }
    }

    async function loadAdminEventDetails(eventId) {
      const ev = state.adminEvents.find((x) => x.id === eventId) || null;
      fillAdminEventForm(ev);

      const token = await getAccessToken();
      const framesRes = await callEdgeFunction('admin-manage', { action: 'list_frames', event_id: eventId }, token);

      const allAdminMemories = [];
      const adminLimit = 500;
      for (let page = 0, offset = 0; page < 20; page++, offset += adminLimit) {
        const memRes = await callEdgeFunction('admin-manage', {
          action: 'list_memories',
          event_id: eventId,
          limit: adminLimit,
          offset,
        }, token);
        const batch = memRes.memories || [];
        allAdminMemories.push(...batch);
        if (!memRes.has_more || batch.length === 0) break;
      }

      state.adminFrames = (framesRes.frames || []).map((f) => ({
        ...f,
        transform_settings: normalizeFrameTransform(f.transform_settings),
      }));
      state.adminMemories = allAdminMemories;
      renderOnlineAdminLists();
    }

    function renderFrameEditorUI() {
      const previewImg = $('admin-frame-preview-img');
      const previewDot = $('admin-frame-dot');
      const previewStage = $('admin-frame-stage');
      const emptyLabel = $('admin-frame-empty-label');
      const pickBtn = $('frame-pick-btn');
      const saveBtn = $('upload-frame-btn');
      const cancelBtn = $('frame-cancel-btn');
      const resetBtn = $('frame-reset-btn');
      const posXInput = $('frame-pos-x');
      const posYInput = $('frame-pos-y');
      const zoomInput = $('frame-zoom');
      const posXVal = $('frame-pos-x-val');
      const posYVal = $('frame-pos-y-val');
      const zoomVal = $('frame-zoom-val');
      const replaceBanner = $('frame-replace-banner');
      const replaceText = $('frame-replace-text');
      const modeHint = $('frame-mode-hint');
      const labelInput = $('frame-label-input');
      const fileInput = $('frame-file-input');
      const metaEl = $('admin-frame-file-meta');
      if (!previewImg || !emptyLabel || !pickBtn || !saveBtn || !cancelBtn) return;

      const currentEventId = state.mode === 'demo' ? 'demo-event' : state.adminSelectedEventId;
      const draft = state.frameDraft && state.frameDraft.eventId === currentEventId ? state.frameDraft : null;
      if (state.frameDraft && !draft) {
        clearFrameDraft();
      }

      const canEdit = state.mode === 'demo' || Boolean(state.adminSelectedEventId);
      const controlsDisabled = !canEdit || state.frameBusy;

      pickBtn.disabled = controlsDisabled;
      if (fileInput) fileInput.disabled = controlsDisabled;
      if (labelInput) labelInput.disabled = controlsDisabled;
      cancelBtn.disabled = state.frameBusy;
      if ($('frame-cancel-replace-btn')) $('frame-cancel-replace-btn').disabled = state.frameBusy;

      if (modeHint) {
        if (state.mode === 'online' && !state.adminSelectedEventId) {
          modeHint.textContent = 'Simpan acara terlebih dahulu sebelum mengunggah bingkai.';
          modeHint.classList.remove('hidden');
        } else if (state.mode === 'demo') {
          modeHint.textContent = 'Mode demo lokal: bingkai PNG dan posisi yang disimpan akan tersimpan di browser ini saja.';
          modeHint.classList.remove('hidden');
        } else {
          modeHint.textContent = '';
          modeHint.classList.add('hidden');
        }
      }

      const replacingId = draft?.replaceFrameId || null;
      const editingId = draft?.editFrameId || null;
      const activeTargetId = replacingId || editingId;
      if (replaceBanner && replaceText) {
        if (replacingId) {
          replaceText.textContent = `Mengganti bingkai "${draft.replaceLabel || 'Bingkai'}". Pilih file PNG 4:5 baru lalu tekan Simpan pengganti.`;
          replaceBanner.classList.remove('hidden');
        } else if (editingId) {
          replaceText.textContent = `Mengatur posisi dan zoom bingkai "${draft.replaceLabel || 'Bingkai'}". Geser pratinjau atau atur slider lalu tekan Simpan posisi.`;
          replaceBanner.classList.remove('hidden');
        } else {
          replaceBanner.classList.add('hidden');
        }
      }

      const activeList = state.mode === 'demo' ? state.frames : state.adminFrames;
      const existingTarget = activeTargetId ? activeList.find((f) => f.id === activeTargetId) : null;
      const previewSrc = draft?.previewUrl || existingTarget?.image_url || '';
      const transform = normalizeFrameTransform(draft?.transform || existingTarget?.transform_settings);

      if (posXInput) posXInput.value = String(Math.round(transform.position_x));
      if (posYInput) posYInput.value = String(Math.round(transform.position_y));
      if (zoomInput) zoomInput.value = String(transform.scale);
      if (posXVal) posXVal.textContent = `${Math.round(transform.position_x)}%`;
      if (posYVal) posYVal.textContent = `${Math.round(transform.position_y)}%`;
      if (zoomVal) zoomVal.textContent = `${transform.scale.toFixed(2)}x`;

      const transformDisabled = controlsDisabled || !previewSrc;
      if (posXInput) posXInput.disabled = transformDisabled;
      if (posYInput) posYInput.disabled = transformDisabled;
      if (zoomInput) zoomInput.disabled = transformDisabled;
      if (resetBtn) resetBtn.disabled = transformDisabled;
      if (previewStage) previewStage.setAttribute('aria-disabled', transformDisabled ? 'true' : 'false');

      if (previewSrc) {
        previewImg.src = previewSrc;
        previewImg.alt = `Pratinjau bingkai ${draft?.meta?.name || existingTarget?.label || ''}`;
        applyFrameTransformStyle(previewImg, transform);
        previewImg.classList.remove('hidden');
        if (previewDot) {
          previewDot.style.left = `${transform.position_x}%`;
          previewDot.style.top = `${transform.position_y}%`;
          previewDot.classList.remove('hidden');
        }
        emptyLabel.classList.add('hidden');
        pickBtn.textContent = draft?.file ? 'Ganti file' : (editingId ? 'Ganti file PNG' : 'Pilih file PNG');
      } else {
        previewImg.removeAttribute('src');
        previewImg.classList.add('hidden');
        if (previewDot) previewDot.classList.add('hidden');
        emptyLabel.classList.remove('hidden');
        pickBtn.textContent = 'Pilih file PNG';
      }

      if (metaEl) {
        if (draft?.meta) {
          const ratioText = formatAspectRatioLabel(draft.meta.width, draft.meta.height);
          metaEl.textContent = `${draft.meta.name} · ${formatFileSize(draft.meta.size)} · ${draft.meta.width}×${draft.meta.height} px (${ratioText}) · Transparan valid`;
          metaEl.classList.remove('hidden');
        } else {
          metaEl.textContent = '';
          metaEl.classList.add('hidden');
        }
      }

      const hasFile = Boolean(draft?.file);
      if (hasFile) {
        if (!state.frameBusy) saveBtn.textContent = replacingId ? 'Simpan pengganti' : 'Simpan bingkai';
        saveBtn.classList.remove('hidden');
        saveBtn.disabled = controlsDisabled;
        cancelBtn.classList.remove('hidden');
      } else if (editingId && existingTarget) {
        if (!state.frameBusy) saveBtn.textContent = 'Simpan posisi';
        saveBtn.classList.remove('hidden');
        saveBtn.disabled = controlsDisabled;
        cancelBtn.classList.remove('hidden');
      } else if (replacingId) {
        saveBtn.classList.add('hidden');
        cancelBtn.classList.remove('hidden');
      } else {
        saveBtn.classList.add('hidden');
        cancelBtn.classList.add('hidden');
      }

      document.querySelectorAll('[data-edit-frame], [data-replace-frame], [data-delete-frame]').forEach((el) => {
        el.disabled = state.frameBusy;
      });
    }

    function renderOnlineAdminLists() {
      $('stat-total').textContent = state.adminMemories.length;
      $('stat-audio').textContent = state.adminMemories.filter((x) => x.audio_url).length;
      $('stat-hidden').textContent = state.adminMemories.filter((x) => x.status === 'rejected').length;

      const listEl = $('admin-list');
      if (!state.adminMemories.length) {
        listEl.innerHTML = '<div class="empty"><h3>Belum ada kiriman tamu</h3><p class="hint">Kiriman tamu untuk acara ini akan muncul di sini.</p></div>';
      } else {
        listEl.innerHTML = state.adminMemories.map((m) => {
          const isHidden = m.status === 'rejected';
          return `
            <div class="admin-row">
              <img src="${escapeHtml(m.photo_url || '')}" alt="">
              <div class="grow">
                <strong>${escapeHtml(m.guest_name)} <span class="status-badge ${isHidden ? 'rejected' : 'approved'}">${isHidden ? 'Disembunyikan' : 'Tampil'}</span></strong>
                <small>${escapeHtml(formatDateTimeDisplay(m.submitted_at))} · ${m.audio_url ? 'Ada suara' : 'Tanpa suara'}</small>
                <small>${escapeHtml(String(m.wish || '').slice(0, 80))}${String(m.wish || '').length > 80 ? '…' : ''}</small>
              </div>
              <div class="admin-row-actions">
                <button type="button" class="btn outline small" data-admin-toggle="${escapeHtml(m.id)}" data-next="${isHidden ? 'unhide' : 'hide'}">${isHidden ? 'Tampilkan' : 'Sembunyikan'}</button>
                <button type="button" class="btn danger small" data-admin-delete="${escapeHtml(m.id)}" data-guest="${escapeHtml(m.guest_name)}">Hapus</button>
              </div>
            </div>
          `;
        }).join('');
      }

      const currentEventId = state.mode === 'demo' ? 'demo-event' : state.adminSelectedEventId;
      if (state.frameDraft && state.frameDraft.eventId !== currentEventId) {
        clearFrameDraft();
      }

      const framesEl = $('admin-frames-list');
      if (!state.adminFrames.length) {
        framesEl.innerHTML = '<p class="hint">Belum ada bingkai khusus acara. Unggah minimal 1 file PNG transparan berasio 4:5 di atas.</p>';
      } else {
        framesEl.innerHTML = state.adminFrames.map((f) => `
          <div class="admin-row">
            <span class="frame-row-thumb-wrap frame-thumb-checker">
              <img class="frame-row-thumb" data-admin-frame-thumb="${escapeHtml(f.id)}" src="${escapeHtml(f.image_url || '')}" alt="Pratinjau bingkai ${escapeHtml(f.label)}">
            </span>
            <div class="grow">
              <strong>${escapeHtml(f.label)}</strong>
              <small>Urutan: ${f.sort_order} · PNG 4:5 · ${escapeHtml(formatFrameTransformLabel(f.transform_settings))}</small>
            </div>
            <div class="admin-row-actions">
              <button type="button" class="btn outline small" data-edit-frame="${escapeHtml(f.id)}" data-label="${escapeHtml(f.label)}" ${state.frameBusy ? 'disabled' : ''}>Atur posisi</button>
              <button type="button" class="btn outline small" data-replace-frame="${escapeHtml(f.id)}" data-label="${escapeHtml(f.label)}" ${state.frameBusy ? 'disabled' : ''}>Ganti</button>
              <button type="button" class="btn danger small" data-delete-frame="${escapeHtml(f.id)}" data-label="${escapeHtml(f.label)}" ${state.frameBusy ? 'disabled' : ''}>Hapus bingkai</button>
            </div>
          </div>
        `).join('');
        state.adminFrames.forEach((f) => {
          const img = framesEl.querySelector(`[data-admin-frame-thumb="${CSS.escape ? CSS.escape(f.id) : f.id}"]`);
          if (img) applyFrameTransformStyle(img, f.transform_settings);
        });
      }
      renderFrameEditorUI();
    }

    function updateFrameDraftTransform(patch) {
      const currentEventId = state.mode === 'demo' ? 'demo-event' : state.adminSelectedEventId;
      if (!currentEventId || state.frameBusy) return;
      const draft = state.frameDraft && state.frameDraft.eventId === currentEventId ? state.frameDraft : null;
      if (!draft) return;
      const activeTargetId = draft.replaceFrameId || draft.editFrameId;
      const activeList = state.mode === 'demo' ? state.frames : state.adminFrames;
      const existingTarget = activeTargetId ? activeList.find((f) => f.id === activeTargetId) : null;
      if (!draft.previewUrl && !existingTarget?.image_url) return;

      const current = normalizeFrameTransform(draft.transform || existingTarget?.transform_settings);
      draft.transform = normalizeFrameTransform({ ...current, ...patch });
      draft.dirty = true;
      renderFrameEditorUI();
    }

    function cancelFrameSelection() {
      if (state.frameBusy) return;
      clearFrameDraft();
      setUploadFeedback('frame');
      renderFrameEditorUI();
    }

    function renderDemoAdmin() {
      $('set-couple').value = state.demoSettings.couple || DEFAULTS.couple;
      $('set-date').value = state.demoSettings.date || '';
      $('set-message').value = state.demoSettings.message || DEFAULTS.message;
      renderAdminCoverPreview(
        state.demoSettings.coverImage || '',
        state.demoSettings.couple || DEFAULTS.couple,
        state.demoSettings.coverSettings,
      );

      $('stat-total').textContent = state.memories.length;
      $('stat-audio').textContent = state.memories.filter((x) => x.audio_url).length;
      $('stat-hidden').textContent = '0';

      const listEl = $('admin-list');
      if (!state.memories.length) {
        listEl.innerHTML = '<div class="empty"><h3>Belum ada kiriman</h3><p class="hint">Kiriman tamu yang tersimpan di browser ini akan muncul di sini.</p></div>';
      } else {
        listEl.innerHTML = state.memories.map((x) => `
          <div class="admin-row">
            <img src="${escapeHtml(x.photo_url)}" alt="">
            <div class="grow">
              <strong>${escapeHtml(x.guest_name)}</strong>
              <small>${escapeHtml(formatDateTimeDisplay(x.submitted_at))} · ${x.audio_url ? 'Ada suara' : 'Tanpa suara'}</small>
              <small>${escapeHtml(String(x.wish || '').slice(0, 80))}${String(x.wish || '').length > 80 ? '…' : ''}</small>
            </div>
            <button type="button" class="btn danger small" data-demo-delete="${escapeHtml(x.id)}" data-guest="${escapeHtml(x.guest_name)}">Hapus</button>
          </div>
        `).join('');
      }

      $('admin-frames-list').innerHTML = state.frames.map((f, idx) => `
        <div class="admin-row">
          <span class="frame-row-thumb-wrap frame-thumb-checker">
            <img class="frame-row-thumb" data-admin-frame-thumb="${escapeHtml(f.id)}" src="${escapeHtml(f.image_url)}" alt="Pratinjau bingkai ${escapeHtml(f.label)}">
          </span>
          <div class="grow">
            <strong>${escapeHtml(f.label)}</strong>
            <small>${f.is_demo ? 'Bingkai demo otomatis' : `Urutan: ${idx} · PNG 4:5 (browser lokal)`} · ${escapeHtml(formatFrameTransformLabel(f.transform_settings))}</small>
          </div>
          <div class="admin-row-actions">
            <button type="button" class="btn outline small" data-edit-frame="${escapeHtml(f.id)}" data-label="${escapeHtml(f.label)}" ${state.frameBusy ? 'disabled' : ''}>Atur posisi</button>
            <button type="button" class="btn outline small" data-replace-frame="${escapeHtml(f.id)}" data-label="${escapeHtml(f.label)}" ${state.frameBusy ? 'disabled' : ''}>Ganti</button>
            ${f.is_demo ? '' : `<button type="button" class="btn danger small" data-delete-frame="${escapeHtml(f.id)}" data-label="${escapeHtml(f.label)}" ${state.frameBusy ? 'disabled' : ''}>Hapus bingkai</button>`}
          </div>
        </div>
      `).join('');
      state.frames.forEach((f) => {
        const img = $('admin-frames-list').querySelector(`[data-admin-frame-thumb="${CSS.escape ? CSS.escape(f.id) : f.id}"]`);
        if (img) applyFrameTransformStyle(img, f.transform_settings);
      });
      renderFrameEditorUI();
    }

    function bindAdminEvents() {
      ['admin-login-email', 'admin-login-password'].forEach((id) => {
        $(id)?.addEventListener('input', () => clearAdminAuthErrors(['admin-login-email', 'admin-login-password']));
      });
      ['mfa-enroll-code', 'mfa-verify-code'].forEach((id) => {
        $(id)?.addEventListener('input', () => clearAdminAuthErrors([id]));
      });

      $('admin-login-btn').addEventListener('click', async () => {
        clearAdminAuthErrors(['admin-login-email', 'admin-login-password']);
        const email = $('admin-login-email').value.trim();
        const password = $('admin-login-password').value;
        if (!email || !password) {
          const invalidIds = [];
          if (!email) invalidIds.push('admin-login-email');
          if (!password) invalidIds.push('admin-login-password');
          showAdminAuthError('Masukkan email dan kata sandi admin.', invalidIds);
          return;
        }
        const { error } = await supabaseClient.auth.signInWithPassword({ email, password });
        if (error) {
          showAdminAuthError(
            'Email atau kata sandi salah. Periksa kembali lalu coba lagi.',
            ['admin-login-email', 'admin-login-password'],
          );
          return;
        }
        await openAdminView();
      });

      $('mfa-enroll-confirm-btn').addEventListener('click', () => submitTotpCode('mfa-enroll-code'));
      $('mfa-verify-confirm-btn').addEventListener('click', () => submitTotpCode('mfa-verify-code'));

      $('admin-logout-btn').addEventListener('click', async () => {
        if (!supabaseClient) return;
        await supabaseClient.auth.signOut();
        toast('Berhasil keluar dari Ruang Admin.');
        await openAdminView();
      });

      $('admin-event-select').addEventListener('change', async (e) => {
        const nextId = e.target.value || null;
        if (nextId !== state.adminSelectedEventId) {
          clearFrameDraft();
          setUploadFeedback('frame');
          state.coverDraft = null;
          setUploadFeedback('cover');
        }
        state.adminSelectedEventId = nextId;
        if (state.adminSelectedEventId) {
          await loadAdminEventDetails(state.adminSelectedEventId);
        } else {
          fillAdminEventForm(null);
          state.adminFrames = [];
          state.adminMemories = [];
          renderOnlineAdminLists();
        }
      });

      $('new-event-btn').addEventListener('click', () => {
        state.adminSelectedEventId = null;
        clearFrameDraft();
        setUploadFeedback('frame');
        state.coverDraft = null;
        setUploadFeedback('cover');
        fillAdminEventForm(null);
        state.adminFrames = [];
        state.adminMemories = [];
        renderOnlineAdminLists();
      });

      $('copy-event-link-btn').addEventListener('click', async () => {
        const url = $('copy-event-link-btn').dataset.url;
        if (!url) return;
        await navigator.clipboard.writeText(url);
        toast('Tautan acara disalin ke clipboard.');
      });

      $('frame-pos-x')?.addEventListener('input', (e) => {
        updateFrameDraftTransform({ position_x: Number(e.target.value) });
      });
      $('frame-pos-y')?.addEventListener('input', (e) => {
        updateFrameDraftTransform({ position_y: Number(e.target.value) });
      });
      $('frame-zoom')?.addEventListener('input', (e) => {
        updateFrameDraftTransform({ scale: Number(e.target.value) });
      });
      $('frame-reset-btn')?.addEventListener('click', () => {
        updateFrameDraftTransform({ ...DEFAULT_FRAME_TRANSFORM });
      });

      (function bindFrameStageDrag() {
        const stage = $('admin-frame-stage');
        if (!stage) return;
        let dragging = false;
        const hasPreview = () => {
          const currentEventId = state.mode === 'demo' ? 'demo-event' : state.adminSelectedEventId;
          const draft = state.frameDraft && state.frameDraft.eventId === currentEventId ? state.frameDraft : null;
          if (!draft) return false;
          if (draft.previewUrl) return true;
          const activeTargetId = draft.replaceFrameId || draft.editFrameId;
          if (!activeTargetId) return false;
          const activeList = state.mode === 'demo' ? state.frames : state.adminFrames;
          return Boolean(activeList.find((f) => f.id === activeTargetId)?.image_url);
        };
        const applyPointer = (ev) => {
          const rect = stage.getBoundingClientRect();
          if (!rect.width || !rect.height) return;
          const x = Math.round(Math.min(100, Math.max(0, ((ev.clientX - rect.left) / rect.width) * 100)));
          const y = Math.round(Math.min(100, Math.max(0, ((ev.clientY - rect.top) / rect.height) * 100)));
          updateFrameDraftTransform({ position_x: x, position_y: y });
        };
        stage.addEventListener('pointerdown', (ev) => {
          if (state.frameBusy || !hasPreview()) return;
          ev.preventDefault();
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
      })();

      $('frame-pick-btn')?.addEventListener('click', () => {
        if (state.frameBusy) return;
        if (state.mode === 'online' && !state.adminSelectedEventId) {
          toast('Simpan acara terlebih dahulu sebelum mengunggah bingkai.', { type: 'error' });
          return;
        }
        $('frame-file-input')?.click();
      });

      $('frame-file-input')?.addEventListener('change', async (e) => {
        const input = e.target;
        const file = input.files?.[0];
        input.value = '';
        if (!file || state.frameBusy) return;

        const currentEventId = state.mode === 'demo' ? 'demo-event' : state.adminSelectedEventId;
        if (!currentEventId) {
          toast('Simpan acara terlebih dahulu sebelum mengunggah bingkai.', { type: 'error' });
          return;
        }

        state.frameBusy = true;
        setUploadFeedback('frame', { error: '', status: 'Memvalidasi format PNG, transparansi, dan rasio 4:5...' });
        renderFrameEditorUI();

        try {
          const meta = await validatePngFrameFile(file);
          const activeEventId = state.mode === 'demo' ? 'demo-event' : state.adminSelectedEventId;
          if (activeEventId !== currentEventId) {
            return;
          }

          const sameEventDraft = state.frameDraft?.eventId === currentEventId ? state.frameDraft : null;
          const prevReplaceId = sameEventDraft?.replaceFrameId || sameEventDraft?.editFrameId || null;
          const prevReplaceLabel = sameEventDraft?.replaceLabel || '';
          const prevTransform = sameEventDraft?.transform
            ? normalizeFrameTransform(sameEventDraft.transform)
            : { ...DEFAULT_FRAME_TRANSFORM };
          revokeFrameDraftPreview(state.frameDraft);

          const previewUrl = URL.createObjectURL(file);
          state.frameDraft = {
            eventId: currentEventId,
            file,
            previewUrl,
            meta,
            editFrameId: null,
            replaceFrameId: prevReplaceId,
            replaceLabel: prevReplaceLabel,
            transform: prevTransform,
            dirty: true,
          };
          if (!$('frame-label-input').value.trim()) {
            const baseName = String(file.name || '').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
            if (baseName) $('frame-label-input').value = baseName.slice(0, 60);
          }
          setUploadFeedback('frame', { error: '', status: '' });
          toast('Pratinjau bingkai siap. Atur posisi/zoom bila perlu lalu tekan Simpan bingkai.');
        } catch (valErr) {
          const msg = describeUploadError(valErr, 'File bingkai tidak memenuhi syarat PNG transparan 4:5.');
          setUploadFeedback('frame', { error: msg, status: '' });
          toast(msg, { type: 'error' });
        } finally {
          state.frameBusy = false;
          renderFrameEditorUI();
        }
      });

      $('frame-cancel-btn')?.addEventListener('click', cancelFrameSelection);
      $('frame-cancel-replace-btn')?.addEventListener('click', cancelFrameSelection);

      $('upload-frame-btn').addEventListener('click', async () => {
        if (state.frameBusy) return;
        const currentEventId = state.mode === 'demo' ? 'demo-event' : state.adminSelectedEventId;
        if (!currentEventId) {
          toast('Simpan acara terlebih dahulu sebelum mengunggah bingkai.', { type: 'error' });
          return;
        }

        const draft = state.frameDraft && state.frameDraft.eventId === currentEventId ? state.frameDraft : null;
        const isTransformOnlyEdit = Boolean(draft && !draft.file && draft.editFrameId);
        if (!draft?.file && !isTransformOnlyEdit) {
          const msg = 'Pilih file bingkai PNG transparan (.png) terlebih dahulu.';
          setUploadFeedback('frame', { error: msg });
          toast(msg, { type: 'error' });
          return;
        }

        const label = $('frame-label-input').value.trim();
        if (!label || label.length > 60) {
          const msg = 'Masukkan nama bingkai (1-60 karakter) terlebih dahulu.';
          setUploadFeedback('frame', { error: msg });
          $('frame-label-input')?.focus();
          toast(msg, { type: 'error' });
          return;
        }

        const transformSettings = normalizeFrameTransform(draft.transform);
        state.frameBusy = true;
        const btn = $('upload-frame-btn');
        btn.textContent = 'Menyimpan...';
        setUploadFeedback('frame', {
          error: '',
          status: isTransformOnlyEdit ? 'Menyimpan posisi dan zoom bingkai...' : 'Memvalidasi ulang file bingkai...',
        });
        renderFrameEditorUI();

        try {
          if (isTransformOnlyEdit) {
            if (state.mode === 'demo') {
              const baseList = state.demoFrames.length
                ? state.demoFrames.map((f, idx) => ({ ...f, sort_order: idx, transform_settings: normalizeFrameTransform(f.transform_settings) }))
                : state.frames.map((f, idx) => ({
                    id: f.id,
                    label: f.label,
                    image_url: f.image_url,
                    sort_order: idx,
                    is_demo: true,
                    transform_settings: normalizeFrameTransform(f.transform_settings),
                  }));
              const nextFrames = baseList.map((f) =>
                f.id === draft.editFrameId
                  ? { ...f, label, transform_settings: transformSettings, is_demo: false }
                  : f,
              );
              saveDemoFrames(nextFrames);
              $('frame-label-input').value = '';
              clearFrameDraft();
              setUploadFeedback('frame');
              await refreshPublicData();
              renderDemoAdmin();
              toast('Posisi dan zoom bingkai berhasil disimpan.');
              return;
            }

            const token = await getAccessToken();
            if (!token) throw new Error('Sesi admin tidak ditemukan. Silakan masuk ulang.');

            await callEdgeFunction('admin-manage', {
              action: 'update_frame_settings',
              event_id: currentEventId,
              frame_id: draft.editFrameId,
              label,
              transform_settings: transformSettings,
            }, token);

            const stillSameEvent = state.adminSelectedEventId === currentEventId;
            $('frame-label-input').value = '';
            clearFrameDraft();
            setUploadFeedback('frame');
            if (stillSameEvent) {
              await loadAdminEventDetails(currentEventId);
            }
            if (state.event?.id === currentEventId) {
              await refreshPublicData();
            }
            toast('Posisi dan zoom bingkai berhasil disimpan.');
            return;
          }

          await validatePngFrameFile(draft.file);

          if (state.mode === 'demo') {
            setUploadFeedback('frame', { status: 'Menyimpan bingkai PNG lokal...' });
            const rawPngDataUrl = await new Promise((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result || ''));
              reader.onerror = () => reject(new Error('Gagal membaca file PNG bingkai.'));
              reader.readAsDataURL(draft.file);
            });
            if (!rawPngDataUrl.startsWith('data:image/png')) {
              throw new Error('Gagal menjaga format PNG transparan pada pratinjau lokal.');
            }

            const baseList = state.demoFrames.length
              ? state.demoFrames.map((f, idx) => ({ ...f, sort_order: idx, transform_settings: normalizeFrameTransform(f.transform_settings) }))
              : state.frames.map((f, idx) => ({
                  id: f.id,
                  label: f.label,
                  image_url: f.image_url,
                  sort_order: idx,
                  is_demo: true,
                  transform_settings: normalizeFrameTransform(f.transform_settings),
                }));

            let nextFrames;
            if (draft.replaceFrameId) {
              nextFrames = baseList.map((f) =>
                f.id === draft.replaceFrameId
                  ? { ...f, label, image_url: rawPngDataUrl, transform_settings: transformSettings, is_demo: false }
                  : f,
              );
            } else {
              const newId = crypto.randomUUID ? crypto.randomUUID() : `custom-frame-${Date.now()}`;
              nextFrames = [
                ...baseList,
                { id: newId, label, image_url: rawPngDataUrl, sort_order: baseList.length, transform_settings: transformSettings, is_demo: false },
              ];
            }
            saveDemoFrames(nextFrames);

            const replaced = Boolean(draft.replaceFrameId);
            $('frame-label-input').value = '';
            clearFrameDraft();
            setUploadFeedback('frame');
            await refreshPublicData();
            renderDemoAdmin();
            toast(replaced ? 'Bingkai demo berhasil diganti.' : 'Bingkai demo berhasil disimpan.');
            return;
          }

          const token = await getAccessToken();
          if (!token) throw new Error('Sesi admin tidak ditemukan. Silakan masuk ulang.');

          setUploadFeedback('frame', { status: 'Menyiapkan tautan unggah aman...' });
          const ticket = await callEdgeFunction('admin-manage', {
            action: 'create_frame_upload_url',
            event_id: currentEventId,
            replace_frame_id: draft.replaceFrameId || undefined,
            label,
            mime: 'image/png',
            size: draft.file.size,
          }, token);

          setUploadFeedback('frame', { status: 'Mengunggah file PNG ke penyimpanan privat...' });
          await uploadToSignedStorage(ticket.image_path, ticket.upload_token, draft.file, 'image/png');

          setUploadFeedback('frame', { status: 'Memverifikasi PNG transparan dan rasio 4:5 di server...' });
          await callEdgeFunction('admin-manage', {
            action: 'confirm_frame',
            event_id: currentEventId,
            frame_id: ticket.frame_id,
            replace_frame_id: draft.replaceFrameId || undefined,
            label,
            image_path: ticket.image_path,
            sort_order: state.adminFrames.length,
            transform_settings: transformSettings,
          }, token);

          const replaced = Boolean(draft.replaceFrameId);
          const stillSameEvent = state.adminSelectedEventId === currentEventId;
          $('frame-label-input').value = '';
          clearFrameDraft();
          setUploadFeedback('frame');
          if (stillSameEvent) {
            await loadAdminEventDetails(currentEventId);
          }
          if (state.event?.id === currentEventId) {
            await refreshPublicData();
          }
          toast(replaced ? 'Bingkai acara berhasil diganti.' : 'Bingkai acara berhasil diunggah.');
        } catch (err) {
          const msg = describeUploadError(err, 'Gagal mengunggah bingkai.');
          setUploadFeedback('frame', { error: msg, status: '' });
          toast(msg, { type: 'error' });
        } finally {
          state.frameBusy = false;
          renderFrameEditorUI();
        }
      });

      document.addEventListener('click', async (e) => {
        const demoDel = e.target.closest('[data-demo-delete]');
        if (demoDel) {
          const ok = await showConfirmDialog({
            title: `Hapus kiriman ${demoDel.dataset.guest}?`,
            body: 'Foto dan ucapan ini akan dihapus permanen dari browser demo.',
            okLabel: 'Hapus kiriman',
          });
          if (!ok) return;
          await demoDeleteMemory(demoDel.dataset.demoDelete);
          await refreshPublicData();
          renderDemoAdmin();
          toast('Kiriman dihapus.');
          return;
        }

        const toggleBtn = e.target.closest('[data-admin-toggle]');
        if (toggleBtn && state.mode === 'online') {
          try {
            const token = await getAccessToken();
            await callEdgeFunction('admin-manage', {
              action: 'moderate_memory',
              memory_id: toggleBtn.dataset.adminToggle,
              decision: toggleBtn.dataset.next,
            }, token);
            await loadAdminEventDetails(state.adminSelectedEventId);
            await refreshPublicData();
            toast(toggleBtn.dataset.next === 'hide' ? 'Kiriman disembunyikan dari album.' : 'Kiriman ditampilkan kembali.');
          } catch (err) {
            toast(err.message || 'Gagal memperbarui status kiriman.', { type: 'error' });
          }
          return;
        }

        const adminDel = e.target.closest('[data-admin-delete]');
        if (adminDel && state.mode === 'online') {
          const ok = await showConfirmDialog({
            title: `Hapus permanen kiriman ${adminDel.dataset.guest}?`,
            body: 'Foto, ucapan, dan pesan suaranya akan dihapus permanen dari server dan tidak dapat dikembalikan.',
            okLabel: 'Hapus permanen',
          });
          if (!ok) return;
          try {
            const token = await getAccessToken();
            await callEdgeFunction('admin-manage', {
              action: 'moderate_memory',
              memory_id: adminDel.dataset.adminDelete,
              decision: 'delete',
            }, token);
            await loadAdminEventDetails(state.adminSelectedEventId);
            await refreshPublicData();
            toast('Kiriman dihapus permanen.');
          } catch (err) {
            toast(err.message || 'Gagal menghapus kiriman.', { type: 'error' });
          }
          return;
        }

        const frameEdit = e.target.closest('[data-edit-frame]');
        if (frameEdit) {
          if (state.frameBusy) return;
          const currentEventId = state.mode === 'demo' ? 'demo-event' : state.adminSelectedEventId;
          if (!currentEventId) return;
          const activeList = state.mode === 'demo' ? state.frames : state.adminFrames;
          const target = activeList.find((f) => f.id === frameEdit.dataset.editFrame);
          if (!target) return;
          clearFrameDraft();
          state.frameDraft = {
            eventId: currentEventId,
            file: null,
            previewUrl: '',
            meta: null,
            editFrameId: target.id,
            replaceFrameId: null,
            replaceLabel: target.label || 'Bingkai',
            transform: normalizeFrameTransform(target.transform_settings),
            dirty: false,
          };
          if ($('frame-label-input')) $('frame-label-input').value = target.label || '';
          setUploadFeedback('frame', { error: '', status: '' });
          renderFrameEditorUI();
          $('admin-frame-editor')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          $('frame-pos-x')?.focus();
          return;
        }

        const frameReplace = e.target.closest('[data-replace-frame]');
        if (frameReplace) {
          if (state.frameBusy) return;
          const currentEventId = state.mode === 'demo' ? 'demo-event' : state.adminSelectedEventId;
          if (!currentEventId) return;
          const activeList = state.mode === 'demo' ? state.frames : state.adminFrames;
          const target = activeList.find((f) => f.id === frameReplace.dataset.replaceFrame);
          clearFrameDraft();
          state.frameDraft = {
            eventId: currentEventId,
            file: null,
            previewUrl: '',
            meta: null,
            editFrameId: null,
            replaceFrameId: frameReplace.dataset.replaceFrame,
            replaceLabel: frameReplace.dataset.label || 'Bingkai',
            transform: normalizeFrameTransform(target?.transform_settings),
            dirty: false,
          };
          if ($('frame-label-input')) $('frame-label-input').value = frameReplace.dataset.label || '';
          setUploadFeedback('frame', { error: '', status: '' });
          renderFrameEditorUI();
          $('admin-frames-panel')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          $('frame-pick-btn')?.focus();
          return;
        }

        const frameDel = e.target.closest('[data-delete-frame]');
        if (frameDel && state.mode === 'demo') {
          if (state.frameBusy) return;
          const ok = await showConfirmDialog({
            title: `Hapus bingkai "${frameDel.dataset.label}"?`,
            body: 'Bingkai ini akan dihapus dari daftar bingkai demo browser lokal.',
            okLabel: 'Hapus bingkai',
          });
          if (!ok) return;
          state.frameBusy = true;
          setUploadFeedback('frame', { status: 'Menghapus bingkai...' });
          renderFrameEditorUI();
          try {
            const nextFrames = state.demoFrames.filter((f) => f.id !== frameDel.dataset.deleteFrame);
            saveDemoFrames(nextFrames);
            if (state.frameDraft?.replaceFrameId === frameDel.dataset.deleteFrame || state.frameDraft?.editFrameId === frameDel.dataset.deleteFrame) {
              clearFrameDraft();
            }
            setUploadFeedback('frame');
            await refreshPublicData();
            renderDemoAdmin();
            toast('Bingkai dihapus.');
          } catch (err) {
            const msg = describeUploadError(err, 'Gagal menghapus bingkai.');
            setUploadFeedback('frame', { error: msg, status: '' });
            toast(msg, { type: 'error' });
          } finally {
            state.frameBusy = false;
            renderFrameEditorUI();
          }
          return;
        }

        if (frameDel && state.mode === 'online') {
          if (state.frameBusy) return;
          const targetEventId = state.adminSelectedEventId;
          const ok = await showConfirmDialog({
            title: `Hapus bingkai "${frameDel.dataset.label}"?`,
            body: 'Bingkai ini tidak lagi tersedia untuk tamu berikutnya. Foto lama yang sudah dikirim tetap aman.',
            okLabel: 'Hapus bingkai',
          });
          if (!ok) return;
          state.frameBusy = true;
          setUploadFeedback('frame', { error: '', status: 'Menghapus bingkai dari server...' });
          renderFrameEditorUI();
          try {
            const token = await getAccessToken();
            if (!token) throw new Error('Sesi admin tidak ditemukan. Silakan masuk ulang.');
            await callEdgeFunction('admin-manage', {
              action: 'delete_frame',
              event_id: targetEventId || undefined,
              frame_id: frameDel.dataset.deleteFrame,
            }, token);
            if (state.frameDraft?.replaceFrameId === frameDel.dataset.deleteFrame || state.frameDraft?.editFrameId === frameDel.dataset.deleteFrame) {
              clearFrameDraft();
            }
            setUploadFeedback('frame');
            if (state.adminSelectedEventId === targetEventId && targetEventId) {
              await loadAdminEventDetails(targetEventId);
            }
            if (state.event?.id === targetEventId) {
              await refreshPublicData();
            }
            toast('Bingkai dihapus.');
          } catch (err) {
            const msg = describeUploadError(err, 'Gagal menghapus bingkai.');
            setUploadFeedback('frame', { error: msg, status: '' });
            toast(msg, { type: 'error' });
          } finally {
            state.frameBusy = false;
            renderFrameEditorUI();
          }
        }
      });

      $('save-settings').addEventListener('click', async () => {
        const couple = $('set-couple').value.trim() || DEFAULTS.couple;
        const date = $('set-date').value.trim();
        const message = $('set-message').value.trim() || DEFAULTS.message;

        if (state.mode === 'demo') {
          state.demoSettings = { ...state.demoSettings, couple, date, message };
          localStorage.setItem('digitalk-settings', JSON.stringify(state.demoSettings));
          await refreshPublicData();
          renderDemoAdmin();
          toast('Pengaturan acara disimpan.');
          return;
        }

        const slug = $('set-slug').value.trim().toLowerCase();
        const status = $('set-status').value;
        try {
          const token = await getAccessToken();
          const { event } = await callEdgeFunction('admin-manage', {
            action: 'save_event',
            id: state.adminSelectedEventId,
            slug,
            couple_names: couple,
            event_date: date || null,
            welcome_message: message,
            status,
          }, token);
          state.adminSelectedEventId = event.id;
          await loadOnlineAdminWorkspace();
          await refreshPublicData();
          toast('Data acara disimpan.');
        } catch (err) {
          toast(err.message || 'Gagal menyimpan data acara.', { type: 'error' });
        }
      });

      $('export-data').addEventListener('click', async () => {
        if (state.mode === 'demo') {
          const items = await demoGetAll();
          const converted = [];
          for (const x of items) {
            let audio = null;
            if (x.audio) {
              audio = await new Promise((res) => {
                const r = new FileReader();
                r.onload = () => res(r.result);
                r.readAsDataURL(x.audio);
              });
            }
            converted.push({ ...x, audio });
          }
          const blob = new Blob(
            [JSON.stringify({ brand: 'digitalk by momentalk', exportedAt: new Date().toISOString(), settings: state.demoSettings, memories: converted }, null, 2)],
            { type: 'application/json' },
          );
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = formatExportFilename('backup', new Date().toISOString().slice(0, 10));
          a.click();
          URL.revokeObjectURL(a.href);
          toast('Backup digitalk JSON diunduh.');
          return;
        }

        if (!state.adminSelectedEventId) return;
        try {
          const token = await getAccessToken();
          const exported = await callEdgeFunction('admin-manage', {
            action: 'export_event',
            event_id: state.adminSelectedEventId,
          }, token);
          const blob = new Blob([JSON.stringify(exported, null, 2)], { type: 'application/json' });
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = formatExportFilename(exported.event?.slug, new Date().toISOString().slice(0, 10));
          a.click();
          URL.revokeObjectURL(a.href);
          toast('Cadangan JSON acara berhasil diunduh.');
        } catch (err) {
          toast(err.message || 'Gagal mengekspor data acara.', { type: 'error' });
        }
      });
    }

    return {
      getAccessToken,
      openAdminView,
      showAdminAuthStep,
      loadOnlineAdminWorkspace,
      fillAdminEventForm,
      loadAdminEventDetails,
      renderOnlineAdminLists,
      renderFrameEditorUI,
      renderDemoAdmin,
      bindAdminEvents,
    };
  }

  return {
    isValidTotpCode,
    buildEventShareUrl,
    formatExportFilename,
    createAdminController,
  };
});
