(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.DigitalkDemoDb = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const SETTINGS_KEY = 'digitalk-settings';
  const FRAMES_KEY = 'digitalk-demo-frames';

  function getDefaultStorage() {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  }

  function openDemoDb(dbName, storeName) {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(dbName, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(storeName)) {
          db.createObjectStore(storeName, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function demoStore(db, storeName, mode = 'readonly') {
    return db.transaction(storeName, mode).objectStore(storeName);
  }

  function demoGetAll(db, storeName) {
    return new Promise((resolve, reject) => {
      const req = demoStore(db, storeName).getAll();
      req.onsuccess = () => resolve(req.result.sort((a, b) => b.createdAt - a.createdAt));
      req.onerror = () => reject(req.error);
    });
  }

  function demoSaveMemory(db, storeName, item) {
    return new Promise((resolve, reject) => {
      const req = demoStore(db, storeName, 'readwrite').put(item);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  function demoDeleteMemory(db, storeName, id) {
    return new Promise((resolve, reject) => {
      const req = demoStore(db, storeName, 'readwrite').delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  function loadDemoSettings({
    defaults,
    defaultCoverSettings,
    normalizeCoverSettings,
    normalizeFrameTransform,
    storage = getDefaultStorage(),
  }) {
    let demoSettings;
    try {
      const parsed = JSON.parse((storage && storage.getItem(SETTINGS_KEY)) || '{}');
      demoSettings = {
        ...defaults,
        ...parsed,
        coverSettings: normalizeCoverSettings(parsed && parsed.coverSettings),
      };
    } catch {
      demoSettings = { ...defaults, coverSettings: { ...defaultCoverSettings } };
    }

    let demoFrames;
    try {
      const storedFrames = JSON.parse((storage && storage.getItem(FRAMES_KEY)) || '[]');
      demoFrames = Array.isArray(storedFrames)
        ? storedFrames
            .filter((f) => f && typeof f.id === 'string' && typeof f.image_url === 'string' && f.image_url.startsWith('data:image/png'))
            .map((f) => ({ ...f, transform_settings: normalizeFrameTransform(f.transform_settings) }))
        : [];
    } catch {
      demoFrames = [];
    }

    return { demoSettings, demoFrames };
  }

  function saveDemoFrames(frames, storage = getDefaultStorage()) {
    try {
      if (!storage) {
        throw new Error('localStorage unavailable');
      }
      storage.setItem(FRAMES_KEY, JSON.stringify(frames));
    } catch {
      throw new Error('Ruang penyimpanan browser penuh. Gunakan file PNG bingkai yang lebih kecil.');
    }
    return frames;
  }

  return {
    SETTINGS_KEY,
    FRAMES_KEY,
    openDemoDb,
    demoGetAll,
    demoSaveMemory,
    demoDeleteMemory,
    loadDemoSettings,
    saveDemoFrames,
  };
});
