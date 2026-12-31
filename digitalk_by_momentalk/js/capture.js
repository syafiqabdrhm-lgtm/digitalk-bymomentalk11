(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.DigitalkCapture = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function wrapFrameIndex(nextIdx, total) {
    if (!total || total <= 0) return 0;
    return ((nextIdx % total) + total) % total;
  }

  function computeSnapshotSize(videoWidth, videoHeight, maxDim = 1600) {
    const scale = Math.min(1, maxDim / Math.max(videoWidth, videoHeight));
    return {
      width: Math.round(videoWidth * scale),
      height: Math.round(videoHeight * scale),
    };
  }

  function createCaptureController(deps) {
    const {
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
    } = deps;

    function getSelectedFrame() {
      return state.frames.find((f) => f.id === state.selectedFrameId) || null;
    }

    function updateFrameOverlay() {
      const frame = getSelectedFrame();
      const overlay = $('frame-overlay-preview');
      const labelEl = $('selected-frame-label');

      if (frame && frame.image_url) {
        labelEl.textContent = frame.label;
        if (state.cameraStream || state.rawPhotoSource) {
          overlay.src = frame.image_url;
          applyFrameTransformStyle(overlay, frame.transform_settings);
          overlay.classList.remove('hidden');
        } else {
          overlay.classList.add('hidden');
        }
      } else {
        labelEl.textContent = state.frames.length ? '' : 'Belum ada bingkai';
        overlay.classList.add('hidden');
      }
    }

    function updateFrameCarouselControls() {
      const idx = state.frames.findIndex((f) => f.id === state.selectedFrameId);
      const total = state.frames.length;
      const prevBtn = $('frame-prev-btn');
      const nextBtn = $('frame-next-btn');
      const counterEl = $('frame-carousel-counter');
      const dotsEl = $('frame-carousel-dots');
      const continueBtn = $('frame-continue-btn');

      if (prevBtn) prevBtn.disabled = total <= 1;
      if (nextBtn) nextBtn.disabled = total <= 1;
      if (continueBtn) continueBtn.disabled = total === 0;
      if (counterEl) {
        counterEl.textContent = total > 0 ? `${Math.max(0, idx) + 1} / ${total}` : '';
      }
      if (dotsEl) {
        dotsEl.innerHTML = total > 1
          ? state.frames.map((f, i) => `<button type="button" class="frame-dot ${f.id === state.selectedFrameId ? 'active' : ''}" data-frame-dot-idx="${i}" tabindex="-1" aria-label="Pilih bingkai ${i + 1}"></button>`).join('')
          : '';
      }
    }

    let frameScrollTimer = null;
    let frameResizeTimer = null;
    let frameProgrammaticScrollUntil = 0;

    function scrollSelectedFrameIntoView(behavior = 'smooth') {
      const container = $('frame-picker');
      if (!container || !state.frames.length) return;
      const idx = Math.max(0, state.frames.findIndex((f) => f.id === state.selectedFrameId));
      const width = container.clientWidth;
      if (width > 0) {
        if (behavior === 'smooth') frameProgrammaticScrollUntil = Date.now() + 500;
        container.scrollTo({ left: idx * width, behavior });
      }
    }

    const mobileCaptureQuery = window.matchMedia('(max-width: 900px)');

    function syncCaptureHeaderText() {
      const labelEl = $('capture-step-label');
      const subEl = $('capture-subtitle');
      if (!labelEl || !subEl) return;
      if (mobileCaptureQuery.matches) {
        if (state.captureStep === 'wish') {
          labelEl.textContent = 'Langkah 3 dari 3';
          subEl.textContent = 'Tinggalkan nama, doa, dan pesan suara untuk kedua mempelai.';
        } else {
          labelEl.textContent = 'Langkah 2 dari 3';
          subEl.textContent = 'Ambil atau unggah foto kenangan Anda.';
        }
      } else {
        labelEl.textContent = 'Langkah 2 dari 2';
        subEl.textContent = 'Ambil atau unggah foto, lalu tinggalkan ucapan untuk kedua mempelai.';
      }
    }

    function setCaptureStep(step, { scrollTop = true } = {}) {
      const next = step === 'wish' ? 'wish' : 'photo';
      state.captureStep = next;
      const view = $('view-capture');
      if (view) {
        view.classList.toggle('capture-step-photo', next === 'photo');
        view.classList.toggle('capture-step-wish', next === 'wish');
      }
      syncCaptureHeaderText();
      if (scrollTop && mobileCaptureQuery.matches) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }

    function selectFrameByIndex(nextIdx, { focus = false, behavior = 'smooth' } = {}) {
      if (!state.frames.length) return;
      const wrapped = wrapFrameIndex(nextIdx, state.frames.length);
      const targetFrame = state.frames[wrapped];
      if (!targetFrame) return;
      state.selectedFrameId = targetFrame.id;
      clearFieldError('frame-error');

      const container = $('frame-picker');
      if (container) {
        container.querySelectorAll('[data-frame-id]').forEach((el) => {
          const isSelected = el.dataset.frameId === state.selectedFrameId;
          el.classList.toggle('selected', isSelected);
          el.setAttribute('aria-checked', isSelected ? 'true' : 'false');
          el.setAttribute('tabindex', isSelected ? '0' : '-1');
        });
      }
      updateFrameOverlay();
      updateFrameCarouselControls();
      scrollSelectedFrameIntoView(behavior);
      if (focus) {
        container?.querySelector(`[data-frame-id="${CSS.escape ? CSS.escape(state.selectedFrameId) : state.selectedFrameId}"]`)?.focus({ preventScroll: true });
      }
    }

    function renderFramePicker() {
      const container = $('frame-picker');
      if (!container) return;
      if (!state.frames.length) {
        container.innerHTML = '<div class="frame-carousel-empty"><p class="hint">Admin belum mengunggah bingkai khusus untuk acara ini.</p></div>';
        updateFrameOverlay();
        updateFrameCarouselControls();
        return;
      }

      container.innerHTML = state.frames.map((frame) => {
        const isSelected = frame.id === state.selectedFrameId;
        return `
          <button
            type="button"
            class="frame-slide ${isSelected ? 'selected' : ''}"
            role="radio"
            aria-checked="${isSelected ? 'true' : 'false'}"
            tabindex="${isSelected ? '0' : '-1'}"
            data-frame-id="${escapeHtml(frame.id)}"
            aria-label="${escapeHtml(frame.label)}"
          >
            <span class="frame-slide-stage frame-thumb-checker">
              <img data-picker-frame-id="${escapeHtml(frame.id)}" src="${escapeHtml(frame.image_url)}" alt="Bingkai ${escapeHtml(frame.label)}">
            </span>
          </button>
        `;
      }).join('');
      state.frames.forEach((frame) => {
        const img = container.querySelector(`[data-picker-frame-id="${CSS.escape ? CSS.escape(frame.id) : frame.id}"]`);
        if (img) applyFrameTransformStyle(img, frame.transform_settings);
      });
      updateFrameOverlay();
      updateFrameCarouselControls();
    }

    function updateCameraStatusUI() {
      const labelEl = $('camera-active-label');
      const switchBtn = $('switch-camera');
      const video = $('camera-video');
      const isActive = Boolean(state.cameraStream);
      const isFront = state.cameraFacingMode !== 'environment';

      if (video) {
        video.classList.toggle('mirrored', isFront);
      }
      if (labelEl) {
        if (isActive) {
          labelEl.textContent = isFront ? 'Kamera depan aktif' : 'Kamera belakang aktif';
          labelEl.classList.remove('hidden');
        } else {
          labelEl.textContent = '';
          labelEl.classList.add('hidden');
        }
      }
      if (switchBtn) {
        const canSwitch = isActive && state.hasMultipleCameras !== false;
        switchBtn.classList.toggle('hidden', !canSwitch);
        switchBtn.disabled = state.cameraBusy;
        switchBtn.textContent = isFront ? 'Kamera belakang' : 'Kamera depan';
      }
    }

    async function detectMultipleCameras() {
      if (!navigator.mediaDevices?.enumerateDevices) return null;
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const videoInputs = devices.filter((d) => d.kind === 'videoinput');
        if (videoInputs.length > 0) {
          state.hasMultipleCameras = videoInputs.length > 1;
          return state.hasMultipleCameras;
        }
      } catch {
        // Keep unknown if browser hides device list.
      }
      return null;
    }

    function stopCamera() {
      if (state.cameraStream) {
        state.cameraStream.getVideoTracks().forEach((t) => t.stop());
        state.cameraStream = null;
      }
      const video = $('camera-video');
      video.srcObject = null;
      video.classList.add('hidden');
      $('take-shot').classList.add('hidden');
      updateCameraStatusUI();
    }

    async function openCameraStream(preferredFacing = 'user') {
      if (state.cameraBusy) return;
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Kamera tidak tersedia di browser ini. Coba gunakan Unggah foto atau buka melalui HTTPS.');
      }

      state.cameraBusy = true;
      const prevFacing = state.cameraFacingMode;
      updateCameraStatusUI();

      try {
        // Stop only old video tracks before requesting the next camera; never touch audioStream.
        stopCamera();

        let stream = null;
        let resolvedFacing = preferredFacing === 'environment' ? 'environment' : 'user';
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: resolvedFacing } },
            audio: false,
          });
        } catch (firstErr) {
          if (
            resolvedFacing === 'environment' &&
            (firstErr?.name === 'OverconstrainedError' || firstErr?.name === 'NotFoundError' || firstErr?.name === 'DevicesNotFoundError')
          ) {
            stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
            resolvedFacing = 'user';
          } else {
            throw firstErr;
          }
        }

        const activeTrack = stream.getVideoTracks?.()[0];
        const trackFacing = activeTrack?.getSettings?.()?.facingMode;
        if (trackFacing === 'user' || trackFacing === 'environment') {
          resolvedFacing = trackFacing;
        }

        const video = $('camera-video');
        video.srcObject = stream;
        state.cameraStream = stream;
        state.cameraFacingMode = resolvedFacing;
        await detectMultipleCameras();

        video.classList.remove('hidden');
        $('raw-photo-preview').classList.add('hidden');
        $('capture-empty').classList.add('hidden');
        $('take-shot').classList.remove('hidden');
        $('retake-shot').classList.add('hidden');
        clearFieldError('photo-error');
        updateFrameOverlay();
        updateCameraStatusUI();
      } catch (err) {
        if (state.cameraStream) {
          state.cameraStream.getVideoTracks().forEach((t) => t.stop());
          state.cameraStream = null;
        }
        state.cameraFacingMode = prevFacing;
        updateCameraStatusUI();
        throw err;
      } finally {
        state.cameraBusy = false;
        updateCameraStatusUI();
      }
    }

    function stopAudioStream() {
      if (state.audioStream) {
        state.audioStream.getTracks().forEach((t) => t.stop());
        state.audioStream = null;
      }
    }

    function stopRecorderIfActive() {
      if (state.recorder && state.recorder.state === 'recording') {
        state.recorder.stop();
      } else {
        stopAudioStream();
      }
    }

    function clearAudio() {
      clearInterval(state.recordTimerId);
      stopAudioStream();
      state.audioBlob = null;
      state.audioMime = null;
      state.audioExt = null;
      if (state.audioUrl) URL.revokeObjectURL(state.audioUrl);
      state.audioUrl = '';
      $('audio-preview').classList.add('hidden');
      $('audio-preview').removeAttribute('src');
      $('record-status').textContent = 'Belum ada rekaman';
      $('record-timer').textContent = formatTimer(0);
      $('wave').classList.add('hidden');
      $('record-button').textContent = '● Rekam';
      $('clear-audio-btn').classList.add('hidden');
    }

    function resetCaptureStage() {
      stopCamera();
      if (name !== 'capture') {
        stopRecorderIfActive();
      }
      state.rawPhotoSource = null;
      const preview = $('raw-photo-preview');
      preview.src = '';
      preview.classList.add('hidden');
      $('capture-empty').classList.remove('hidden');
      $('retake-shot').classList.add('hidden');
      $('frame-overlay-preview').classList.add('hidden');
      clearFieldError('photo-error');
    }

    function showCapturedRaw(dataUrl, mirrored = false) {
      stopCamera();
      if (name !== 'capture') {
        stopRecorderIfActive();
      }
      state.rawPhotoSource = { dataUrl, mirrored };
      const preview = $('raw-photo-preview');
      preview.src = dataUrl;
      preview.style.transform = mirrored ? 'scaleX(-1)' : '';
      preview.classList.remove('hidden');
      $('capture-empty').classList.add('hidden');
      $('retake-shot').classList.remove('hidden');
      clearFieldError('photo-error');
      updateFrameOverlay();
    }

    function bindCaptureEvents() {
      $('capture-next-wish-btn')?.addEventListener('click', () => {
        if (!state.rawPhotoSource) {
          const msg = 'Ambil foto dengan kamera atau unggah foto dari galeri terlebih dahulu.';
          setFieldError('photo-error', msg);
          toast(msg, { type: 'error' });
          return;
        }
        clearFieldError('photo-error');
        stopCamera();
        setCaptureStep('wish');
        $('guest-name')?.focus({ preventScroll: true });
      });

      $('capture-back-btn')?.addEventListener('click', () => {
        if (mobileCaptureQuery.matches && state.captureStep === 'wish') {
          stopRecorderIfActive();
          setCaptureStep('photo');
          return;
        }
        showView('frame');
      });

      window.addEventListener('resize', () => {
        clearTimeout(frameResizeTimer);
        frameResizeTimer = setTimeout(() => {
          if ($('view-frame')?.classList.contains('active')) {
            scrollSelectedFrameIntoView('instant');
          }
          syncCaptureHeaderText();
        }, 80);
      });

      $('frame-picker').addEventListener('click', (e) => {
        const btn = e.target.closest('[data-frame-id]');
        if (!btn) return;
        const idx = state.frames.findIndex((f) => f.id === btn.dataset.frameId);
        if (idx >= 0) selectFrameByIndex(idx);
      });

      $('frame-picker').addEventListener('keydown', (e) => {
        if (!['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(e.key)) return;
        if (!state.frames.length) return;
        e.preventDefault();
        const currentIdx = Math.max(0, state.frames.findIndex((f) => f.id === state.selectedFrameId));
        const delta = (e.key === 'ArrowRight' || e.key === 'ArrowDown') ? 1 : -1;
        selectFrameByIndex(currentIdx + delta, { focus: true });
      });

      $('frame-picker').addEventListener('scroll', () => {
        clearTimeout(frameScrollTimer);
        frameScrollTimer = setTimeout(() => {
          if (Date.now() < frameProgrammaticScrollUntil) return;
          const container = $('frame-picker');
          if (!container || !state.frames.length || !container.clientWidth) return;
          const idx = Math.round(container.scrollLeft / container.clientWidth);
          const clamped = Math.max(0, Math.min(state.frames.length - 1, idx));
          const frame = state.frames[clamped];
          if (frame && frame.id !== state.selectedFrameId) {
            state.selectedFrameId = frame.id;
            clearFieldError('frame-error');
            container.querySelectorAll('[data-frame-id]').forEach((el) => {
              const isSelected = el.dataset.frameId === state.selectedFrameId;
              el.classList.toggle('selected', isSelected);
              el.setAttribute('aria-checked', isSelected ? 'true' : 'false');
              el.setAttribute('tabindex', isSelected ? '0' : '-1');
            });
            updateFrameOverlay();
            updateFrameCarouselControls();
          }
        }, 90);
      }, { passive: true });

      $('frame-prev-btn')?.addEventListener('click', () => {
        const currentIdx = Math.max(0, state.frames.findIndex((f) => f.id === state.selectedFrameId));
        selectFrameByIndex(currentIdx - 1);
      });

      $('frame-next-btn')?.addEventListener('click', () => {
        const currentIdx = Math.max(0, state.frames.findIndex((f) => f.id === state.selectedFrameId));
        selectFrameByIndex(currentIdx + 1);
      });

      $('frame-carousel-dots')?.addEventListener('click', (e) => {
        const dot = e.target.closest('[data-frame-dot-idx]');
        if (!dot) return;
        selectFrameByIndex(Number(dot.dataset.frameDotIdx));
      });

      $('start-camera').addEventListener('click', async () => {
        try {
          await openCameraStream(state.cameraFacingMode || 'user');
        } catch (err) {
          const msg = describeCameraError(err);
          setFieldError('photo-error', msg);
          toast(msg, { type: 'error' });
        }
      });

      $('switch-camera')?.addEventListener('click', async () => {
        if (state.cameraBusy || !state.cameraStream) return;
        const nextFacing = state.cameraFacingMode === 'environment' ? 'user' : 'environment';
        try {
          await openCameraStream(nextFacing);
        } catch (err) {
          const msg = describeCameraError(err);
          toast(msg, { type: 'error' });
        }
      });

      $('take-shot').addEventListener('click', () => {
        const video = $('camera-video');
        if (!video.videoWidth || !video.videoHeight) return;
        const canvas = document.createElement('canvas');
        const size = computeSnapshotSize(video.videoWidth, video.videoHeight, 1600);
        canvas.width = size.width;
        canvas.height = size.height;
        canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
        showCapturedRaw(canvas.toDataURL('image/jpeg', 0.92), state.cameraFacingMode !== 'environment');
      });

      $('retake-shot').addEventListener('click', resetCaptureStage);
      $('upload-trigger').addEventListener('click', () => $('photo-file').click());

      $('photo-file').addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (!file.type.startsWith('image/')) {
          setFieldError('photo-error', 'Pilih file gambar berformat JPG, PNG, atau WebP.');
          e.target.value = '';
          return;
        }
        const reader = new FileReader();
        reader.onload = () => showCapturedRaw(reader.result, false);
        reader.onerror = () => toast('File gambar tidak dapat dibaca. Coba pilih foto lain.', { type: 'error' });
        reader.readAsDataURL(file);
        e.target.value = '';
      });

      $('clear-audio-btn').addEventListener('click', clearAudio);

      $('record-button').addEventListener('click', async () => {
        if (state.recorder && state.recorder.state === 'recording') {
          state.recorder.stop();
          clearInterval(state.recordTimerId);
          $('record-button').textContent = '● Rekam';
          $('record-status').textContent = 'Memproses rekaman...';
          $('wave').classList.add('hidden');
          return;
        }

        let stream = null;
        try {
          if (!navigator.mediaDevices?.getUserMedia || typeof window.MediaRecorder !== 'function') {
            throw new Error('Perekaman suara tidak didukung di browser ini.');
          }
          stopAudioStream();
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          state.audioStream = stream;
          state.audioChunks = [];

          const preferredMime = chooseSupportedAudioMime(
            typeof MediaRecorder.isTypeSupported === 'function'
              ? (m) => MediaRecorder.isTypeSupported(m)
              : null,
          );

          let recorder;
          try {
            recorder = preferredMime
              ? new MediaRecorder(stream, { mimeType: preferredMime })
              : new MediaRecorder(stream);
          } catch {
            // Fallback cleanly if constructor rejects the preferred options object.
            recorder = new MediaRecorder(stream);
          }
          state.recorder = recorder;

          recorder.ondataavailable = (e) => {
            if (e.data && e.data.size > 0) state.audioChunks.push(e.data);
          };

          recorder.onerror = () => {
            clearInterval(state.recordTimerId);
            stopAudioStream();
            clearAudio();
            toast('Terjadi gangguan saat merekam suara. Coba rekam ulang.', { type: 'error' });
          };

          recorder.onstop = () => {
            clearInterval(state.recordTimerId);
            stopAudioStream();
            const actualMime = normalizeRecordedAudioMime(recorder.mimeType, preferredMime);
            const actualExt = audioMimeToExtension(actualMime);
            const blob = new Blob(state.audioChunks, { type: actualMime });

            if (state.audioChunks.length === 0 || blob.size === 0) {
              clearAudio();
              toast('Rekaman suara kosong. Tekan Rekam lalu bicaralah lebih lama.', { type: 'error' });
              return;
            }
            if (blob.size > MAX_AUDIO_BYTES) {
              clearAudio();
              toast('Ukuran rekaman suara melebihi 5 MB. Coba rekam lebih singkat.', { type: 'error' });
              return;
            }
            state.audioBlob = blob;
            state.audioMime = actualMime;
            state.audioExt = actualExt;
            if (state.audioUrl) URL.revokeObjectURL(state.audioUrl);
            state.audioUrl = URL.createObjectURL(blob);
            $('audio-preview').src = state.audioUrl;
            $('audio-preview').classList.remove('hidden');
            $('record-status').textContent = `Rekaman siap diputar (${actualExt.toUpperCase()})`;
            $('record-button').textContent = '● Rekam ulang';
            $('clear-audio-btn').classList.remove('hidden');
            $('wave').classList.add('hidden');
          };

          recorder.start();
          state.recordStartedAt = Date.now();
          $('record-button').textContent = '■ Selesai';
          $('record-status').textContent = 'Sedang merekam...';
          $('record-timer').textContent = formatTimer(0);
          $('wave').classList.remove('hidden');

          state.recordTimerId = setInterval(() => {
            const elapsed = (Date.now() - state.recordStartedAt) / 1000;
            $('record-timer').textContent = formatTimer(elapsed);
            if (elapsed >= MAX_AUDIO_SECONDS && state.recorder?.state === 'recording') {
              state.recorder.stop();
              toast('Rekaman suara berhenti otomatis pada batas 60 detik.');
            }
          }, 250);
        } catch (err) {
          if (stream) stream.getTracks().forEach((t) => t.stop());
          stopAudioStream();
          state.recorder = null;
          toast(err.message || 'Mikrofon tidak dapat diakses. Periksa izin browser Anda.', { type: 'error' });
        }
      });

      $('guest-name').addEventListener('input', () => clearFieldError('guest-name-error', $('guest-name')));
      $('guest-wish').addEventListener('input', (e) => {
        $('char-count').textContent = e.target.value.length;
        clearFieldError('guest-wish-error', $('guest-wish'));
      });

      $('reset-form').addEventListener('click', () => {
        $('guest-name').value = '';
        $('guest-wish').value = '';
        $('char-count').textContent = '0';
        clearFieldError('guest-name-error', $('guest-name'));
        clearFieldError('guest-wish-error', $('guest-wish'));
        $('capture-alert').classList.add('hidden');
        resetCaptureStage();
        clearAudio();
        setCaptureStep('photo', { scrollTop: false });
      });

      $('submit-memory').addEventListener('click', async () => {
        const alertBox = $('capture-alert');
        alertBox.classList.add('hidden');

        const nameInput = $('guest-name');
        const wishInput = $('guest-wish');
        const guestName = nameInput.value.trim();
        const wish = wishInput.value.trim();
        const frame = getSelectedFrame();

        let firstInvalid = null;

        if (!frame || !frame.image_url) {
          setFieldError('frame-error', 'Pilih salah satu bingkai acara terlebih dahulu.');
          firstInvalid = firstInvalid || $('frame-picker');
        } else {
          clearFieldError('frame-error');
        }

        if (!state.rawPhotoSource) {
          if (mobileCaptureQuery.matches) setCaptureStep('photo');
          setFieldError('photo-error', 'Ambil foto dengan kamera atau unggah foto dari galeri terlebih dahulu.');
          firstInvalid = firstInvalid || $('start-camera');
        } else {
          clearFieldError('photo-error');
        }

        if (!guestName || guestName.length > 70) {
          setFieldError('guest-name-error', 'Masukkan nama kamu (1–70 karakter).', nameInput);
          firstInvalid = firstInvalid || nameInput;
        }

        if (!wish || wish.length > 600) {
          setFieldError('guest-wish-error', 'Tuliskan doa atau ucapan (1–600 karakter).', wishInput);
          firstInvalid = firstInvalid || wishInput;
        }

        if (state.recorder && state.recorder.state === 'recording') {
          toast('Tekan tombol Selesai untuk menghentikan rekaman suara terlebih dahulu.');
          return;
        }

        if (firstInvalid) {
          firstInvalid.focus?.();
          return;
        }

        const submitBtn = $('submit-memory');
        const originalText = submitBtn.textContent;
        submitBtn.disabled = true;
        submitBtn.textContent = 'Mengirim kenangan...';

        try {
          const rawImgEl = $('raw-photo-preview');
          const framed = await compositeFramedPhoto(rawImgEl, frame.image_url, {
            mirrorHorizontal: state.rawPhotoSource.mirrored,
            frameTransform: frame.transform_settings,
          });

          if (framed.blob.size > MAX_PHOTO_BYTES) {
            throw new Error('Ukuran foto berbingkai melebihi 10 MB.');
          }

          if (state.mode === 'demo') {
            const item = {
              id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
              name: guestName,
              wish,
              photo: framed.dataUrl,
              audio: state.audioBlob || null,
              frameId: frame.id,
              createdAt: Date.now(),
              status: 'approved',
            };
            await demoSaveMemory(item);
            await refreshPublicData();
          } else {
            const audioMime = state.audioBlob
              ? normalizeRecordedAudioMime(state.audioMime || state.audioBlob.type)
              : null;
            const intent = await callEdgeFunction('create-guest-upload', {
              event_id: state.event.id,
              frame_id: frame.id,
              photo_mime: 'image/jpeg',
              photo_size: framed.blob.size,
              has_audio: Boolean(state.audioBlob),
              audio_mime: audioMime,
              audio_size: state.audioBlob ? state.audioBlob.size : 0,
            });

            await uploadToSignedStorage(intent.photo_path, intent.photo_upload_token, framed.blob, 'image/jpeg');
            if (state.audioBlob && intent.audio_path && intent.audio_upload_token) {
              await uploadToSignedStorage(intent.audio_path, intent.audio_upload_token, state.audioBlob, audioMime);
            }

            await callEdgeFunction('submit-memory', {
              upload_intent_id: intent.upload_intent_id,
              event_id: intent.event_id,
              frame_id: frame.id,
              guest_name: guestName,
              wish,
              photo_path: intent.photo_path,
              audio_path: intent.audio_path,
            });

            await refreshPublicData();
          }

          $('success-polaroid').innerHTML = `
            <img alt="Foto kenangan berbingkai dari ${escapeHtml(guestName)}" src="${framed.dataUrl}">
            <div class="polaroid-caption">${escapeHtml(guestName)}</div>
          `;

          $('guest-name').value = '';
          $('guest-wish').value = '';
          $('char-count').textContent = '0';
          resetCaptureStage();
          clearAudio();
          showView('success');
          toast('Kenangan berhasil dikirim dan tampil di album.');
        } catch (err) {
          alertBox.textContent = err.message || 'Gagal mengirim kenangan. Periksa koneksi Anda lalu coba lagi.';
          alertBox.classList.remove('hidden');
        } finally {
          submitBtn.disabled = false;
          submitBtn.textContent = originalText;
        }
      });
    }

    return {
      getSelectedFrame,
      updateFrameOverlay,
      updateFrameCarouselControls,
      scrollSelectedFrameIntoView,
      syncCaptureHeaderText,
      setCaptureStep,
      selectFrameByIndex,
      renderFramePicker,
      stopCamera,
      resetCaptureStage,
      showCapturedRaw,
      stopAudioStream,
      stopRecorderIfActive,
      clearAudio,
      bindCaptureEvents,
    };
  }

  return {
    wrapFrameIndex,
    computeSnapshotSize,
    createCaptureController,
  };
});
