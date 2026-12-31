(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.DigitalkFrames = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const MAX_OUTPUT_LONGEST_EDGE = 1600;
  const MAX_OUTPUT_BYTES = 10 * 1024 * 1024;
  const DEFAULT_FRAME_TRANSFORM = { position_x: 50, position_y: 50, scale: 1 };
  const uploadApi = typeof globalThis !== 'undefined' && globalThis.DigitalkUpload
    ? globalThis.DigitalkUpload
    : null;

  function clampVal(val, min, max, fallback) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.round(Math.min(max, Math.max(min, n)) * 100) / 100;
  }

  function normalizeFrameTransform(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    return {
      position_x: clampVal(src.position_x, 0, 100, DEFAULT_FRAME_TRANSFORM.position_x),
      position_y: clampVal(src.position_y, 0, 100, DEFAULT_FRAME_TRANSFORM.position_y),
      scale: clampVal(src.scale, 0.5, 3, DEFAULT_FRAME_TRANSFORM.scale),
    };
  }

  function applyFrameTransformStyle(imgEl, rawTransform) {
    if (!imgEl || !imgEl.style) return;
    const t = normalizeFrameTransform(rawTransform);
    imgEl.style.left = `${t.position_x}%`;
    imgEl.style.top = `${t.position_y}%`;
    imgEl.style.transform = `translate(-50%, -50%) scale(${t.scale})`;
    imgEl.style.transformOrigin = 'center center';
  }

  function computeCoverCrop(srcW, srcH, targetW, targetH) {
    const targetRatio = targetW / targetH;
    const srcRatio = srcW / srcH;
    let sx = 0;
    let sy = 0;
    let sw = srcW;
    let sh = srcH;

    if (srcRatio > targetRatio) {
      sw = srcH * targetRatio;
      sx = (srcW - sw) / 2;
    } else if (srcRatio < targetRatio) {
      sh = srcW / targetRatio;
      sy = (srcH - sh) / 2;
    }
    return { sx, sy, sw, sh };
  }

  function buildDemoFrames(coupleNames = 'Nama Mempelai', eventDate = '') {
    const specs = [
      { id: 'demo-frame-classic', label: 'Klasik Emas', border: '#9a7031', accent: '#c7a56a', badgeBg: 'rgba(255, 250, 243, 0.94)', ink: '#382925' },
      { id: 'demo-frame-ivory', label: 'Ivory Minimal', border: '#d9c5aa', accent: '#875f24', badgeBg: 'rgba(247, 241, 232, 0.94)', ink: '#382925' },
      { id: 'demo-frame-floral', label: 'Botani Hangat', border: '#6c7c66', accent: '#9a7031', badgeBg: 'rgba(253, 250, 244, 0.94)', ink: '#2f392c' },
      { id: 'demo-frame-evening', label: 'Malam Elegan', border: '#382925', accent: '#d8b779', badgeBg: 'rgba(56, 41, 37, 0.9)', ink: '#fffaf3' },
    ];

    const dateText = eventDate || 'Hari Istimewa';
    return specs.map((spec) => {
      const canvas = document.createElement('canvas');
      canvas.width = 800;
      canvas.height = 1000;
      const ctx = canvas.getContext('2d');

      ctx.clearRect(0, 0, 800, 1000);
      ctx.strokeStyle = spec.border;
      ctx.lineWidth = 26;
      ctx.strokeRect(13, 13, 774, 974);

      ctx.strokeStyle = spec.accent;
      ctx.lineWidth = 3;
      ctx.strokeRect(34, 34, 732, 932);

      ctx.fillStyle = spec.badgeBg;
      ctx.fillRect(36, 825, 728, 139);

      ctx.fillStyle = spec.accent;
      ctx.fillRect(280, 845, 240, 2);

      ctx.fillStyle = spec.ink;
      ctx.textAlign = 'center';
      ctx.font = '600 34px Georgia, serif';
      ctx.fillText(coupleNames.slice(0, 38), 400, 895);

      ctx.font = '500 20px sans-serif';
      ctx.fillText(dateText.slice(0, 40), 400, 934);

      return {
        id: spec.id,
        label: spec.label,
        image_url: canvas.toDataURL('image/png'),
        is_demo: true,
      };
    });
  }

  async function loadImage(src) {
    let objectUrlToRevoke = null;
    let imgSrc = src;

    if (/^https?:/i.test(src)) {
      const res = await fetch(src);
      if (!res.ok) {
        throw new Error('Gagal mengunduh file bingkai acara.');
      }
      const blob = await res.blob();
      objectUrlToRevoke = URL.createObjectURL(blob);
      imgSrc = objectUrlToRevoke;
    }

    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        if (objectUrlToRevoke) URL.revokeObjectURL(objectUrlToRevoke);
        resolve(img);
      };
      img.onerror = () => {
        if (objectUrlToRevoke) URL.revokeObjectURL(objectUrlToRevoke);
        reject(new Error('Gambar gagal dimuat untuk bingkai.'));
      };
      img.src = imgSrc;
    });
  }

  function isFourByFiveRatio(width, height) {
    if (uploadApi && typeof uploadApi.isFourByFiveRatio === 'function') {
      return uploadApi.isFourByFiveRatio(width, height);
    }
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
      return false;
    }
    return Math.abs(width / height - 0.8) <= 0.005;
  }

  async function validatePngFrameFile(file) {
    if (!file) {
      throw new Error('Pilih file bingkai PNG transparan (.png) terlebih dahulu.');
    }

    let meta = null;
    if (uploadApi && typeof uploadApi.validateFrameFileMeta === 'function') {
      meta = await uploadApi.validateFrameFileMeta(file);
    } else {
      const declaredMime = String(file.type || '').trim().toLowerCase();
      const fileName = String(file.name || '');
      if (declaredMime && declaredMime !== 'image/png') {
        throw new Error('Bingkai wajib berformat PNG transparan (.png). JPG dan WebP tidak didukung.');
      }
      if (!declaredMime && !/\.png$/i.test(fileName)) {
        throw new Error('Bingkai wajib berformat PNG transparan (.png). JPG dan WebP tidak didukung.');
      }
      if (file.size <= 0 || file.size > MAX_OUTPUT_BYTES) {
        throw new Error('Ukuran file bingkai maksimal 10 MB.');
      }
    }

    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('File PNG bingkai rusak atau tidak dapat dibaca.'));
        el.src = objectUrl;
      });

      const w = img.naturalWidth;
      const h = img.naturalHeight;
      if (!isFourByFiveRatio(w, h)) {
        throw new Error('Bingkai wajib berasio 4:5 (contoh: 1200×1500 px atau 1600×2000 px).');
      }

      const sampleW = Math.max(40, Math.min(200, w));
      const sampleH = Math.max(50, Math.min(250, h));
      const canvas = document.createElement('canvas');
      canvas.width = sampleW;
      canvas.height = sampleH;
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, sampleW, sampleH);
      ctx.drawImage(img, 0, 0, sampleW, sampleH);
      const data = ctx.getImageData(0, 0, sampleW, sampleH).data;

      let hasAlpha = false;
      if (uploadApi && typeof uploadApi.hasTransparentAlphaPixel === 'function') {
        hasAlpha = uploadApi.hasTransparentAlphaPixel(data);
      } else {
        for (let i = 3; i < data.length; i += 4) {
          if (data[i] < 250) {
            hasAlpha = true;
            break;
          }
        }
      }
      if (!hasAlpha) {
        throw new Error('File PNG bingkai wajib memiliki area transparan agar foto tamu terlihat.');
      }

      return {
        width: w,
        height: h,
        size: file.size,
        name: file.name || 'bingkai.png',
        mime: 'image/png',
        hasTransparency: true,
        colorType: meta?.colorType ?? null,
      };
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  async function compositeFramedPhoto(sourceEl, frameImageUrl, options = {}) {
    const frameImg = await loadImage(frameImageUrl);
    const frameW = frameImg.naturalWidth || 800;
    const frameH = frameImg.naturalHeight || 1000;
    if (!isFourByFiveRatio(frameW, frameH)) {
      throw new Error('Rasio bingkai acara harus 4:5.');
    }

    const scale = Math.min(1, MAX_OUTPUT_LONGEST_EDGE / Math.max(frameW, frameH));
    const targetW = Math.max(320, Math.round(frameW * scale));
    const targetH = Math.max(400, Math.round(frameH * scale));

    const srcW = sourceEl.videoWidth || sourceEl.naturalWidth || sourceEl.width;
    const srcH = sourceEl.videoHeight || sourceEl.naturalHeight || sourceEl.height;
    if (!srcW || !srcH) {
      throw new Error('Dimensi foto tidak terbaca.');
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#f7f1e8';
    ctx.fillRect(0, 0, targetW, targetH);

    const { sx, sy, sw, sh } = computeCoverCrop(srcW, srcH, targetW, targetH);

    if (options.mirrorHorizontal) {
      ctx.save();
      ctx.translate(targetW, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(sourceEl, sx, sy, sw, sh, 0, 0, targetW, targetH);
      ctx.restore();
    } else {
      ctx.drawImage(sourceEl, sx, sy, sw, sh, 0, 0, targetW, targetH);
    }

    const frameTransform = normalizeFrameTransform(options.frameTransform);
    const fx = (frameTransform.position_x / 100) * targetW;
    const fy = (frameTransform.position_y / 100) * targetH;
    ctx.save();
    ctx.translate(fx, fy);
    ctx.scale(frameTransform.scale, frameTransform.scale);
    ctx.drawImage(frameImg, -targetW / 2, -targetH / 2, targetW, targetH);
    ctx.restore();

    let quality = 0.88;
    let blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    while (blob && blob.size > MAX_OUTPUT_BYTES && quality > 0.45) {
      quality -= 0.1;
      blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    }

    if (!blob) {
      throw new Error('Gagal memproses foto berbingkai.');
    }

    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('Gagal membaca pratinjau foto.'));
      reader.readAsDataURL(blob);
    });

    return { blob, dataUrl, width: targetW, height: targetH };
  }

  return {
    MAX_OUTPUT_LONGEST_EDGE,
    MAX_OUTPUT_BYTES,
    DEFAULT_FRAME_TRANSFORM,
    normalizeFrameTransform,
    applyFrameTransformStyle,
    isFourByFiveRatio,
    validatePngFrameFile,
    computeCoverCrop,
    buildDemoFrames,
    compositeFramedPhoto,
  };
});
