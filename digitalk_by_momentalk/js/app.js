(() => {
  'use strict';

  const DB_NAME = 'digitalk-demo-db';
  const STORE_NAME = 'memories';
  const MAX_AUDIO_SECONDS = 60;
  const MAX_AUDIO_BYTES = 5 * 1024 * 1024;
  const {
    MAX_PHOTO_BYTES,
    MAX_COVER_DIMENSION,
    ALLOWED_HERO_MIMES: ALLOWED_COVER_MIMES,
    validateHeroFileMeta,
    formatFileSize,
    formatAspectRatioLabel,
    describeUploadError,
    chooseSupportedAudioMime,
    normalizeRecordedAudioMime,
    audioMimeToExtension,
    describeCameraError,
  } = window.DigitalkUpload;

  const DEFAULT_COVER_SETTINGS = {
    desktop_x: 50,
    desktop_y: 20,
    desktop_zoom: 1,
    mobile_x: 50,
    mobile_y: 20,
    mobile_zoom: 1,
  };

  const DEFAULTS = {
    couple: 'Nama Mempelai',
    date: '',
    message: 'Every moment has a story, every guest has a word.',
    slug: 'acara-demo',
    status: 'active',
    coverImage: '',
    coverSettings: { ...DEFAULT_COVER_SETTINGS },
  };

  function normalizeCoverSettings(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const clamp = (val, min, max, fallback) => {
      const n = Number(val);
      if (!Number.isFinite(n)) return fallback;
      return Math.round(Math.min(max, Math.max(min, n)) * 100) / 100;
    };
    return {
      desktop_x: clamp(src.desktop_x, 0, 100, DEFAULT_COVER_SETTINGS.desktop_x),
      desktop_y: clamp(src.desktop_y, 0, 100, DEFAULT_COVER_SETTINGS.desktop_y),
      desktop_zoom: clamp(src.desktop_zoom, 1, 3, DEFAULT_COVER_SETTINGS.desktop_zoom),
      mobile_x: clamp(src.mobile_x, 0, 100, DEFAULT_COVER_SETTINGS.mobile_x),
      mobile_y: clamp(src.mobile_y, 0, 100, DEFAULT_COVER_SETTINGS.mobile_y),
      mobile_zoom: clamp(src.mobile_zoom, 1, 3, DEFAULT_COVER_SETTINGS.mobile_zoom),
    };
  }

  const $ = (id) => document.getElementById(id);
  const { buildZipBytes } = window.DigitalkZip;
  const {
    buildDemoFrames,
    compositeFramedPhoto,
    validatePngFrameFile,
    DEFAULT_FRAME_TRANSFORM,
    normalizeFrameTransform,
    applyFrameTransformStyle,
  } = window.DigitalkFrames;

  function formatFrameTransformLabel(raw) {
    const t = normalizeFrameTransform(raw);
    return `${Math.round(t.position_x)}% / ${Math.round(t.position_y)}% · ${t.scale.toFixed(2)}x`;
  }

  const rawCfg = window.DIGITALK_CONFIG || {};
  function evaluateClientConfig(raw) {
    const url = typeof raw?.supabaseUrl === 'string' ? raw.supabaseUrl.trim().replace(/\/+$/, '') : '';
    const key = typeof raw?.supabasePublishableKey === 'string' ? raw.supabasePublishableKey.trim() : '';
    if (!url && !key) {
      return { mode: 'demo', url: '', key: '', error: null };
    }
    if (!url || !key) {
      return { mode: 'config_error', url: '', key: '', error: 'Konfigurasi backend belum lengkap.' };
    }
    let validUrl = false;
    try {
      const parsed = new URL(url);
      validUrl =
        parsed.protocol === 'https:' ||
        (parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'));
    } catch {
      validUrl = false;
    }
    if (!validUrl) {
      return { mode: 'config_error', url: '', key: '', error: 'URL backend tidak valid.' };
    }
    const isAllowedClientKey = (() => {
      if (key.startsWith('sb_publishable_')) return true;
      const parts = key.split('.');
      if (parts.length !== 3) return false;
      try {
        const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
        const payload = JSON.parse(atob(b64));
        return payload?.role === 'anon';
      } catch {
        return false;
      }
    })();
    if (!isAllowedClientKey) {
      return { mode: 'config_error', url: '', key: '', error: 'Kunci API frontend harus berupa Publishable Key atau anon key.' };
    }
    if (!window.supabase || typeof window.supabase.createClient !== 'function') {
      return { mode: 'config_error', url: '', key: '', error: 'Library koneksi backend gagal dimuat.' };
    }
    return { mode: 'online', url, key, error: null };
  }

  const clientCfg = evaluateClientConfig(rawCfg);
  const cfg = {
    ...rawCfg,
    supabaseUrl: clientCfg.url,
    supabasePublishableKey: clientCfg.key,
  };

  const supabaseClient = clientCfg.mode === 'online'
    ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabasePublishableKey)
    : null;

  const state = {
    mode: clientCfg.mode,
    configError: clientCfg.error,
    slug: resolveEventSlug(),
    isEventUrl: isEventScopedUrl(),
    demoDb: null,
    demoSettings: { ...DEFAULTS },
    event: null,
    frames: [],
    selectedFrameId: null,
    memories: [],
    urlsExpireAt: null,
    refreshTimer: null,
    captureStep: 'photo',
    cameraStream: null,
    cameraFacingMode: 'user',
    hasMultipleCameras: null,
    cameraBusy: false,
    rawPhotoSource: null, // { dataUrl, mirrored }
    recorder: null,
    audioStream: null,
    audioChunks: [],
    audioBlob: null,
    audioMime: null,
    audioExt: null,
    audioUrl: '',
    recordTimerId: null,
    recordStartedAt: 0,
    adminEvents: [],
    adminSelectedEventId: null,
    adminFrames: [],
    adminMemories: [],
    demoFrames: [],
    coverEditorViewport: 'desktop',
    coverDraft: null, // { eventId, file, dataUrl, mime, previewUrl, settings, meta, dirty }
    coverSavedUrl: '',
    coverSavedSettings: { ...DEFAULT_COVER_SETTINGS },
    coverBusy: false,
    frameDraft: null, // { eventId, file, previewUrl, meta, editFrameId, replaceFrameId, replaceLabel, transform, dirty }
    frameBusy: false,
    pendingMfaFactorId: null,
    confirmResolver: null,
  };

  function isEventScopedUrl() {
    const params = new URLSearchParams(window.location.search);
    if (params.get('event')?.trim()) return true;
    return /^\/e\/[a-z0-9-]+\/?$/i.test(window.location.pathname);
  }

  function applyEventUrlChrome() {
    const isEvent = Boolean(state.isEventUrl);
    document.documentElement.classList.toggle('event-url', isEvent);
    const adminBtn = document.querySelector('nav.nav button[data-go="admin"]');
    if (adminBtn) {
      adminBtn.classList.toggle('hidden', isEvent);
      adminBtn.disabled = isEvent;
      if (isEvent) adminBtn.setAttribute('aria-hidden', 'true');
      else adminBtn.removeAttribute('aria-hidden');
    }
    const modeBadge = $('mode-badge');
    if (modeBadge) {
      modeBadge.classList.toggle('hidden', isEvent);
      if (isEvent) modeBadge.setAttribute('aria-hidden', 'true');
      else modeBadge.removeAttribute('aria-hidden');
    }
  }

  function resolveEventSlug() {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get('event')?.trim().toLowerCase();
    if (fromQuery) return fromQuery;

    const match = window.location.pathname.match(/^\/e\/([a-z0-9-]+)\/?$/i);
    if (match) return match[1].toLowerCase();

    return (cfg.defaultEventSlug || '').trim().toLowerCase();
  }

  function hideToast() {
    const el = $('toast');
    clearTimeout(window.__digitalkToastTimer);
    el.classList.remove('show', 'error');
    $('toast-close')?.classList.add('hidden');
  }

  function toast(msg, { type = 'info', persistent = false } = {}) {
    const el = $('toast');
    const msgEl = $('toast-message');
    const closeBtn = $('toast-close');
    const isError = type === 'error' || persistent;

    if (msgEl) msgEl.textContent = msg;
    else el.textContent = msg;

    el.setAttribute('role', isError ? 'alert' : 'status');
    el.setAttribute('aria-live', isError ? 'assertive' : 'polite');
    el.classList.toggle('error', isError);
    el.classList.add('show');
    if (closeBtn) closeBtn.classList.toggle('hidden', !isError);

    clearTimeout(window.__digitalkToastTimer);
    if (!isError) {
      window.__digitalkToastTimer = setTimeout(hideToast, 3600);
    }
  }

  $('toast-close')?.addEventListener('click', hideToast);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && $('toast')?.classList.contains('show')) {
      hideToast();
    }
  });

  function escapeHtml(value = '') {
    return String(value).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[c]));
  }

  function formatDateDisplay(value) {
    if (!value) return '';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return String(value);
    return d.toLocaleDateString('id-ID', { dateStyle: 'long' });
  }

  function formatDateTimeDisplay(value) {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
  }

  function formatTimer(seconds) {
    const s = Math.max(0, Math.min(MAX_AUDIO_SECONDS, Math.floor(seconds)));
    const mm = String(Math.floor(s / 60)).padStart(2, '0');
    const ss = String(s % 60).padStart(2, '0');
    return `${mm}:${ss} / 01:00`;
  }

  function showConfirmDialog({ title, body, okLabel = 'Lanjutkan' }) {
    const dialog = $('confirm-dialog');
    $('confirm-title').textContent = title;
    $('confirm-body').textContent = body;
    $('confirm-ok-btn').textContent = okLabel;
    dialog.showModal();
    return new Promise((resolve) => {
      state.confirmResolver = resolve;
    });
  }

  $('confirm-cancel-btn').addEventListener('click', () => {
    $('confirm-dialog').close();
    if (state.confirmResolver) {
      state.confirmResolver(false);
      state.confirmResolver = null;
    }
  });

  $('confirm-ok-btn').addEventListener('click', () => {
    $('confirm-dialog').close();
    if (state.confirmResolver) {
      state.confirmResolver(true);
      state.confirmResolver = null;
    }
  });

  $('confirm-dialog').addEventListener('cancel', () => {
    if (state.confirmResolver) {
      state.confirmResolver(false);
      state.confirmResolver = null;
    }
  });

  /* ======================== LOCAL DEMO DB ======================== */
  const demoDbApi = window.DigitalkDemoDb;

  async function openDemoDb() {
    state.demoDb = await demoDbApi.openDemoDb(DB_NAME, STORE_NAME);
    return state.demoDb;
  }

  function demoGetAll() {
    return demoDbApi.demoGetAll(state.demoDb, STORE_NAME);
  }

  function demoSaveMemory(item) {
    return demoDbApi.demoSaveMemory(state.demoDb, STORE_NAME, item);
  }

  function demoDeleteMemory(id) {
    return demoDbApi.demoDeleteMemory(state.demoDb, STORE_NAME, id);
  }

  function loadDemoSettings() {
    const loaded = demoDbApi.loadDemoSettings({
      defaults: DEFAULTS,
      defaultCoverSettings: DEFAULT_COVER_SETTINGS,
      normalizeCoverSettings,
      normalizeFrameTransform,
    });
    state.demoSettings = loaded.demoSettings;
    state.demoFrames = loaded.demoFrames;
  }

  function saveDemoFrames(frames) {
    state.demoFrames = demoDbApi.saveDemoFrames(frames);
  }

  function setUploadFeedback(prefix, { error = '', status = '', fileMeta = '' } = {}) {
    const domPrefix = prefix === 'frame' ? 'admin-frame' : prefix;
    const errEl = $(`${domPrefix}-error`);
    const statusEl = $(`${domPrefix}-status`);
    const metaEl = $(`${domPrefix}-file-meta`);
    if (errEl) {
      errEl.textContent = error;
      errEl.classList.toggle('hidden', !error);
    }
    if (statusEl) {
      statusEl.textContent = status;
      statusEl.classList.toggle('hidden', !status);
    }
    if (metaEl) {
      metaEl.textContent = fileMeta;
      metaEl.classList.toggle('hidden', !fileMeta);
    }
  }

  function revokeFrameDraftPreview(draft) {
    if (draft?.previewUrl && String(draft.previewUrl).startsWith('blob:')) {
      URL.revokeObjectURL(draft.previewUrl);
    }
  }

  function clearFrameDraft() {
    revokeFrameDraftPreview(state.frameDraft);
    state.frameDraft = null;
    const fileInput = $('frame-file-input');
    if (fileInput) fileInput.value = '';
  }

  /* ======================== EDGE FUNCTION HELPERS ======================== */
  async function callEdgeFunction(name, payload = {}, accessToken = null) {
    if (state.mode !== 'online' || !cfg.supabaseUrl || !cfg.supabasePublishableKey) {
      throw new Error(state.configError || 'Konfigurasi backend tidak valid atau belum lengkap.');
    }
    const headers = {
      'Content-Type': 'application/json',
      apikey: cfg.supabasePublishableKey,
    };
    if (accessToken) {
      headers.Authorization = `Bearer ${accessToken}`;
    }

    const res = await fetch(`${cfg.supabaseUrl}/functions/v1/${name}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });

    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(json?.error?.message || `Permintaan gagal (${res.status}).`);
      err.code = json?.error?.code || 'request_failed';
      err.status = res.status;
      throw err;
    }
    return json;
  }

  /* ======================== LOAD PUBLIC DATA ======================== */
  async function refreshPublicData({ search = '' } = {}) {
    if (state.mode === 'config_error') {
      $('mode-badge').textContent = 'Konfigurasi Tidak Valid';
      const errBanner = $('public-load-error');
      const errText = $('public-load-error-text');
      const errMsg = state.configError || 'Konfigurasi backend tidak valid.';
      if (errBanner && errText) {
        errText.textContent = errMsg;
        errBanner.classList.remove('hidden');
      }
      return;
    }

    if (state.mode === 'demo') {
      state.event = {
        id: 'demo-event',
        slug: state.demoSettings.slug || 'acara-demo',
        couple_names: state.demoSettings.couple || DEFAULTS.couple,
        event_date: state.demoSettings.date || '',
        welcome_message: state.demoSettings.message || DEFAULTS.message,
        cover_image_url: state.demoSettings.coverImage || '',
        cover_settings: normalizeCoverSettings(state.demoSettings.coverSettings),
        purge_at: null,
      };
      state.frames = state.demoFrames.length
        ? state.demoFrames.map((f, idx) => ({ ...f, sort_order: idx, transform_settings: normalizeFrameTransform(f.transform_settings) }))
        : buildDemoFrames(state.event.couple_names, state.event.event_date).map((f) => ({
            ...f,
            transform_settings: normalizeFrameTransform(f.transform_settings),
          }));
      if (!state.selectedFrameId || !state.frames.some((f) => f.id === state.selectedFrameId)) {
        state.selectedFrameId = state.frames[0]?.id || null;
      }

      const raw = await demoGetAll();
      state.memories = raw.map((x) => ({
        id: x.id,
        guest_name: x.name,
        wish: x.wish,
        photo_url: x.photo,
        audio_url: x.audio ? URL.createObjectURL(x.audio) : null,
        submitted_at: x.createdAt,
        status: x.status || 'approved',
      }));
      applyEventHeader();
      renderFramePicker();
      return;
    }

    try {
      const pageLimit = 200;
      const allItems = [];
      let firstPage = null;
      let urlsExpireAt = null;

      for (let page = 0, offset = 0; page < 25; page++, offset += pageLimit) {
        const data = await callEdgeFunction('get-public-gallery', {
          slug: state.slug || undefined,
          q: search || undefined,
          limit: pageLimit,
          offset,
        });
        if (!firstPage) firstPage = data;
        urlsExpireAt = data.urls_expire_at || urlsExpireAt;
        const batch = Array.isArray(data.items) ? data.items : [];
        allItems.push(...batch);
        if (!data.has_more || batch.length === 0) break;
      }

      state.event = firstPage.event;
      state.frames = (Array.isArray(firstPage.frames) ? firstPage.frames : []).map((f) => ({
        ...f,
        transform_settings: normalizeFrameTransform(f.transform_settings),
      }));
      state.memories = allItems;
      state.urlsExpireAt = urlsExpireAt;

      if (!state.selectedFrameId || !state.frames.some((f) => f.id === state.selectedFrameId)) {
        state.selectedFrameId = state.frames[0]?.id || null;
      }

      $('public-load-error')?.classList.add('hidden');
      $('mode-badge').textContent = `Online · ${state.event.slug}`;
      applyEventHeader();
      renderFramePicker();
      scheduleUrlRefresh();
    } catch (err) {
      $('mode-badge').textContent = 'Offline / Acara Belum Aktif';
      const errBanner = $('public-load-error');
      const errText = $('public-load-error-text');
      const errMsg = err.message || 'Gagal memuat data acara. Periksa koneksi internet atau tautan acara.';
      if (errBanner && errText) {
        errText.textContent = errMsg;
        errBanner.classList.remove('hidden');
      }
      toast(errMsg, { type: 'error' });
    }
  }

  $('retry-load-event')?.addEventListener('click', () => {
    refreshPublicData({ search: $('album-search')?.value.trim() || '' });
  });

  function scheduleUrlRefresh() {
    clearTimeout(state.refreshTimer);
    if (state.mode !== 'online' || !state.urlsExpireAt) return;
    const msLeft = new Date(state.urlsExpireAt).getTime() - Date.now() - 30_000;
    const delay = Math.max(15_000, msLeft);
    state.refreshTimer = setTimeout(() => {
      if (!document.hidden) {
        refreshPublicData({ search: $('album-search').value.trim() }).then(() => {
          if ($('view-album').classList.contains('active')) renderAlbum();
        });
      }
    }, delay);
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && state.mode === 'online' && state.urlsExpireAt) {
      if (Date.now() > new Date(state.urlsExpireAt).getTime() - 20_000) {
        refreshPublicData({ search: $('album-search').value.trim() }).then(() => {
          if ($('view-album').classList.contains('active')) renderAlbum();
        });
      }
    }
  });

  const heroCoverApi = window.DigitalkHeroCover;
  const heroCoverDeps = {
    $,
    state,
    DEFAULTS,
    DEFAULT_COVER_SETTINGS,
    MAX_COVER_DIMENSION,
    normalizeCoverSettings,
    formatFileSize,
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
  };

  function applyHeroCover(url, coupleName, rawSettings) {
    heroCoverApi.applyHeroCover(heroCoverDeps, url, coupleName, rawSettings);
  }

  function renderCoverEditorUI() {
    heroCoverApi.renderCoverEditorUI(heroCoverDeps);
  }

  function renderAdminCoverPreview(url, coupleName, rawSettings) {
    heroCoverApi.renderAdminCoverPreview(heroCoverDeps, url, coupleName, rawSettings);
  }

  function applyEventHeader() {
    const ev = state.event || {
      couple_names: DEFAULTS.couple,
      event_date: '',
      welcome_message: DEFAULTS.message,
      cover_image_url: '',
      purge_at: null,
    };

    $('hero-couple').textContent = ev.couple_names || DEFAULTS.couple;
    $('hero-message').textContent = ev.welcome_message || DEFAULTS.message;
    applyHeroCover(ev.cover_image_url || '', ev.couple_names || DEFAULTS.couple, ev.cover_settings);

    const formattedDate = formatDateDisplay(ev.event_date);
    $('hero-date').textContent = formattedDate;
    $('hero-date').style.display = formattedDate ? 'block' : 'none';

    const banner = $('album-retention-banner');
    if (ev.purge_at) {
      banner.textContent = `Kenangan di album ini tersimpan hingga ${formatDateDisplay(ev.purge_at)} (1 bulan setelah acara selesai). Silakan unduh foto kenangan sebelum tanggal tersebut.`;
      banner.classList.remove('hidden');
    } else {
      banner.textContent = 'Masa simpan online album ini adalah 1 bulan setelah acara selesai. Gunakan tombol Unduh Album untuk menyimpan salinannya.';
      banner.classList.remove('hidden');
    }
  }

  /* ======================== NAVIGATION ======================== */
  function showView(name) {
    if (name === 'admin' && state.isEventUrl) {
      name = 'home';
    }

    stopCamera();
    if (name !== 'capture') {
      stopRecorderIfActive();
    }
    document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
    const target = $('view-' + name);
    if (target) target.classList.add('active');

    document.querySelectorAll('.nav [data-go]').forEach((btn) => {
      const navTarget = (name === 'frame' || name === 'capture') ? 'how' : name;
      const active = btn.dataset.go === navTarget;
      btn.classList.toggle('active', active);
      if (active) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });

    if (name === 'album') {
      renderAlbum();
    } else if (name === 'frame') {
      renderFramePicker();
      scrollSelectedFrameIntoView('instant');
    } else if (name === 'capture') {
      setCaptureStep('photo', { scrollTop: false });
      updateFrameOverlay();
    } else if (name === 'admin') {
      openAdminView();
    }

    const heading = target?.querySelector('h1');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (heading) heading.focus({ preventScroll: true });
  }

  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-go]');
    if (btn) {
      e.preventDefault();
      showView(btn.dataset.go);
    }
  });

  /* ======================== VALIDATION HELPERS ======================== */
  function setFieldError(errorId, message, inputEl = null) {
    const el = $(errorId);
    if (!el) return;
    el.textContent = message;
    el.classList.remove('hidden');
    if (inputEl) inputEl.setAttribute('aria-invalid', 'true');
  }

  function clearFieldError(errorId, inputEl = null) {
    const el = $(errorId);
    if (!el) return;
    el.textContent = '';
    el.classList.add('hidden');
    if (inputEl) inputEl.removeAttribute('aria-invalid');
  }

  async function uploadToSignedStorage(path, token, fileOrBlob, contentType) {
    if (!supabaseClient) {
      throw new Error('Koneksi Supabase belum aktif.');
    }
    const { error } = await supabaseClient.storage
      .from('digitalk-media')
      .uploadToSignedUrl(path, token, fileOrBlob, {
        contentType,
        upsert: false,
        cacheControl: '60',
      });
    if (error) {
      throw new Error(error.message || 'Gagal mengunggah file. Periksa koneksi internet lalu coba lagi.');
    }
  }

  /* ======================== FRAMES & CAPTURE ======================== */
  const captureApi = window.DigitalkCapture.createCaptureController({
    $,
    state,
    MAX_AUDIO_SECONDS,
    MAX_AUDIO_BYTES,
    MAX_PHOTO_BYTES,
    applyFrameTransformStyle,
    compositeFramedPhoto,
    chooseSupportedAudioMime,
    normalizeRecordedAudioMime,
    audioMimeToExtension,
    describeCameraError,
    escapeHtml,
    formatTimer,
    setFieldError,
    clearFieldError,
    toast,
    showView,
    demoSaveMemory,
    callEdgeFunction,
    uploadToSignedStorage,
    refreshPublicData,
  });

  function updateFrameOverlay() {
    captureApi.updateFrameOverlay();
  }

  function scrollSelectedFrameIntoView(behavior = 'smooth') {
    captureApi.scrollSelectedFrameIntoView(behavior);
  }

  function setCaptureStep(step, opts) {
    captureApi.setCaptureStep(step, opts);
  }

  function renderFramePicker() {
    captureApi.renderFramePicker();
  }

  function stopCamera() {
    captureApi.stopCamera();
  }

  function stopRecorderIfActive() {
    captureApi.stopRecorderIfActive();
  }

  captureApi.bindCaptureEvents();

  /* ======================== ALBUM & DOWNLOADS ======================== */
  const albumApi = window.DigitalkAlbum;

  function renderAlbum() {
    albumApi.renderAlbumUI({ $, state, escapeHtml, formatDateTimeDisplay });
  }

  albumApi.bindAlbumEvents({
    $,
    state,
    buildZipBytes,
    escapeHtml,
    formatDateTimeDisplay,
    refreshPublicData,
    toast,
  });

  /* ======================== ADMIN WORKSPACE & MFA ======================== */
  const adminApi = window.DigitalkAdmin.createAdminController({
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
  });

  function getAccessToken() {
    return adminApi.getAccessToken();
  }

  function openAdminView() {
    return adminApi.openAdminView();
  }

  function renderDemoAdmin() {
    return adminApi.renderDemoAdmin();
  }

  adminApi.bindAdminEvents();
  heroCoverApi.bindHeroCoverEvents(heroCoverDeps);

  /* ======================== INIT ======================== */
  (async () => {
    applyEventUrlChrome();
    $('year').textContent = new Date().getFullYear();
    try {
      if (state.mode === 'demo') {
        await openDemoDb();
        loadDemoSettings();
      }
      await refreshPublicData();
    } catch (err) {
      toast('Gagal menyiapkan aplikasi: ' + err.message, { type: 'error' });
    }
  })();
})();
