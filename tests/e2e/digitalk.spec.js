// @ts-check
const { test, expect } = require('@playwright/test');
const zlib = require('node:zlib');

const STAGING_REF = 'lyyypgwqchflhrhsbyoj';
const PRODUCTION_REF = 'ushvtpbquxvzgfbdjrmn';
const MUTATING_FUNCTIONS = [
  'create-guest-upload',
  'submit-memory',
  'admin-manage',
  'cleanup-expired-events',
];

// PNG 1x1 transparan minimal untuk uji unggah lokal tanpa menyentuh server
const TINY_PNG_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[i] = c >>> 0;
  }
  return table;
})();

function pngCrc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(pngCrc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function buildRealTestPng(width, height, { alpha = true, borderColor = [154, 112, 49] } = {}) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = alpha ? 6 : 2; // RGBA or RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const bpp = alpha ? 4 : 3;
  const raw = Buffer.alloc((width * bpp + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * bpp + 1);
    raw[rowStart] = 0; // filter none
    for (let x = 0; x < width; x++) {
      const px = rowStart + 1 + x * bpp;
      const isBorder = x < 4 || y < 4 || x >= width - 4 || y >= height - 4;
      if (alpha && !isBorder) {
        raw[px] = 0;
        raw[px + 1] = 0;
        raw[px + 2] = 0;
        raw[px + 3] = 0; // transparent center
      } else {
        raw[px] = borderColor[0];
        raw[px + 1] = borderColor[1];
        raw[px + 2] = borderColor[2];
        if (alpha) raw[px + 3] = 255;
      }
    }
  }
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
}

const VALID_FRAME_PNG_A = buildRealTestPng(40, 50, { alpha: true, borderColor: [154, 112, 49] });
const VALID_FRAME_PNG_B = buildRealTestPng(40, 50, { alpha: true, borderColor: [56, 41, 37] });
const OPAQUE_FRAME_PNG = buildRealTestPng(40, 50, { alpha: false, borderColor: [200, 180, 150] });
const SQUARE_FRAME_PNG = buildRealTestPng(40, 40, { alpha: true, borderColor: [154, 112, 49] });
const FAKE_JPG_BUFFER = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
const FAKE_WEBP_BUFFER = Buffer.from([0x52, 0x49, 0x46, 0x46, 16, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20, 4, 0, 0, 0, 0, 0, 0, 0]);
const CORRUPT_PNG_BUFFER = VALID_FRAME_PNG_A.subarray(0, 28);

/**
 * Pasang pagar pengaman read-only agar pengujian tidak pernah menyentuh
 * Supabase Production maupun memanggil Edge Function yang mengubah data.
 * @param {import('@playwright/test').Page} page
 */
async function attachSafetyGuards(page) {
  const blockedUrls = [];
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url.includes(PRODUCTION_REF)) {
      blockedUrls.push(`PRODUCTION_BLOCKED:${new URL(url).pathname}`);
      return route.abort();
    }
    if (MUTATING_FUNCTIONS.some((fn) => url.includes(`/functions/v1/${fn}`))) {
      blockedUrls.push(`MUTATION_BLOCKED:${new URL(url).pathname}`);
      return route.abort();
    }
    return route.continue();
  });
  return blockedUrls;
}


const MOCK_ONLINE_CONFIG_JS = [
  'window.DIGITALK_CONFIG = {',
  '  supabaseUrl: "https://mock-digitalk.supabase.invalid",',
  '  supabasePublishableKey: "sb_publishable_MOCK_OFFLINE_TEST_ONLY",',
  '  defaultEventSlug: "",',
  '};',
].join('\n');

const MOCK_SUPABASE_SDK_STUB = [
  'window.supabase = {',
  '  createClient: () => ({',
  '    auth: {',
  '      getSession: async () => ({ data: { session: null }, error: null }),',
  '      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),',
  '    },',
  '  }),',
  '};',
].join('\n');

/**
 * Pasang mock konfigurasi sintetis non-rahasia, stub SDK Supabase offline,
 * serta blokir keras seluruh request yang tidak ter-mock menuju domain
 * *.supabase.co maupun hostname mock mock-digitalk.supabase.invalid
 * agar pengujian mocked multi-event berjalan 100% offline.
 * @param {import('@playwright/test').Page} page
 */
async function attachMockOnlineConfig(page) {
  const supabaseRequests = [];
  const blockSupabaseRequest = (route) => {
    supabaseRequests.push(route.request().url());
    return route.abort();
  };
  await page.route('**/*supabase.co/**', blockSupabaseRequest);
  await page.route('**/mock-digitalk.supabase.invalid/**', blockSupabaseRequest);
  await page.route('**/*supabase.invalid/**', blockSupabaseRequest);
  await page.route('**/config.js', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/javascript',
      body: MOCK_ONLINE_CONFIG_JS,
    }),
  );
  await page.route('**/@supabase/supabase-js**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/javascript',
      body: MOCK_SUPABASE_SDK_STUB,
    }),
  );
  return supabaseRequests;
}

test.describe('Staging Integration E2E (@staging)', () => {
  test('1-2. Homepage terbuka dan aset CSS, JS, serta gambar termuat (HTTP 200)', async ({ page }) => {
    const blockedUrls = await attachSafetyGuards(page);
    const localAssetStatuses = new Map();
    const failedAssets = [];

    page.on('response', (res) => {
      const url = res.url();
      if (
        url.startsWith('http://localhost:3000/styles.css') ||
        url.startsWith('http://localhost:3000/config.js') ||
        url.startsWith('http://localhost:3000/js/') ||
        url.startsWith('http://localhost:3000/assets/')
      ) {
        localAssetStatuses.set(new URL(url).pathname, res.status());
      }
      if (url.startsWith('http://localhost:3000/') && res.status() >= 400) {
        failedAssets.push(`${res.status()} ${new URL(url).pathname}`);
      }
    });

    const response = await page.goto('/', { waitUntil: 'domcontentloaded' });
    expect(response?.status()).toBe(200);
    await expect(page).toHaveTitle(/digitalk by momentalk/i);
    await page.waitForLoadState('networkidle').catch(() => {});

    expect(blockedUrls).toEqual([]);
    expect(failedAssets).toEqual([]);

    for (const assetPath of [
      '/styles.css',
      '/config.js',
      '/js/zip.js',
      '/js/frames.js',
      '/js/app.js',
      '/assets/logo-momentalk.png',
      '/assets/wedding-couple-illustration.png',
    ]) {
      expect(localAssetStatuses.get(assetPath), `Status aset ${assetPath}`).toBe(200);
    }

    const imageInfo = await page.evaluate(() =>
      Array.from(document.querySelectorAll('img'))
        .filter((img) => img.getAttribute('src'))
        .map((img) => ({
          src: img.getAttribute('src'),
          complete: img.complete,
          naturalWidth: img.naturalWidth,
        })),
    );
    expect(imageInfo.length).toBeGreaterThanOrEqual(2);
    for (const img of imageInfo) {
      expect(img.complete, `Image complete: ${img.src}`).toBe(true);
      expect(img.naturalWidth, `Image naturalWidth > 0: ${img.src}`).toBeGreaterThan(0);
    }
  });

  test('3. Route /e/:slug mengembalikan halaman website & aset root-relative tetap valid', async ({ page }) => {
    const blockedUrls = await attachSafetyGuards(page);
    const localAssetStatuses = new Map();

    page.on('response', (res) => {
      const url = res.url();
      if (url.startsWith('http://localhost:3000/')) {
        localAssetStatuses.set(new URL(url).pathname, res.status());
      }
    });

    const response = await page.goto('/e/acara-uji-playwright', { waitUntil: 'domcontentloaded' });
    expect(response?.status()).toBe(200);
    await expect(page.locator('#view-home')).toBeVisible();
    await expect(page.locator('#home-title')).toBeVisible();
    await expect(page.locator('nav.nav button[data-go="admin"]')).toBeHidden();
    await expect(page.locator('#mode-badge')).toBeHidden();
    await expect(page.locator('nav.nav button[data-go="home"]')).toBeVisible();
    await expect(page.locator('nav.nav button[data-go="album"]')).toBeVisible();
    await expect(page.locator('nav.nav button[data-go="how"]')).toBeVisible();
    await page.waitForLoadState('networkidle').catch(() => {});

    expect(blockedUrls).toEqual([]);
    for (const assetPath of [
      '/styles.css',
      '/config.js',
      '/js/zip.js',
      '/js/frames.js',
      '/js/app.js',
      '/assets/logo-momentalk.png',
      '/assets/wedding-couple-illustration.png',
    ]) {
      expect(localAssetStatuses.get(assetPath), `Aset pada /e/:slug: ${assetPath}`).toBe(200);
    }
  });

  test('5. Navigasi dan elemen UI utama tersedia serta dapat digunakan (read-only)', async ({ page }) => {
    await attachSafetyGuards(page);
    await page.goto('/', { waitUntil: 'domcontentloaded' });

    await expect(page.locator('header.topbar .brand')).toBeVisible();
    await expect(page.locator('nav.nav button[data-go="home"]')).toBeVisible();
    await expect(page.locator('nav.nav button[data-go="album"]')).toBeVisible();
    await expect(page.locator('nav.nav button[data-go="how"]')).toBeVisible();
    await expect(page.locator('nav.nav button[data-go="admin"]')).toBeVisible();
    await expect(page.locator('#hero-couple')).toBeVisible();
    await expect(page.locator('#mode-badge')).toBeVisible();
    await expect(page.locator('#confirm-dialog')).toBeAttached();
    await expect(page.locator('#toast')).toBeAttached();

    // Pindah ke Cara Kerja -> Mulai -> Pilih Bingkai -> Lanjut foto -> view Capture
    await page.getByRole('button', { name: 'Kirim kenangan' }).first().click();
    await expect(page.locator('#view-how')).toBeVisible();
    await page.getByRole('button', { name: 'Mulai' }).click();
    await expect(page.locator('#view-frame')).toBeVisible();
    await expect(page.locator('#frame-picker')).toBeVisible();
    await page.getByRole('button', { name: 'Lanjut foto' }).click();
    await expect(page.locator('#view-capture')).toBeVisible();
    await expect(page.locator('#start-camera')).toBeVisible();
    await expect(page.locator('#upload-trigger')).toBeVisible();
    if ((page.viewportSize()?.width ?? 1280) <= 900) {
      await expect(page.locator('#capture-next-wish-btn')).toBeVisible();
      await expect(page.locator('#guest-name')).toBeHidden();
      await page.locator('#photo-file').setInputFiles({
        name: 'sample.png',
        mimeType: 'image/png',
        buffer: TINY_PNG_BUFFER,
      });
      await page.locator('#capture-next-wish-btn').click();
    }
    await expect(page.locator('#guest-name')).toBeVisible();
    await expect(page.locator('#guest-wish')).toBeVisible();
    await expect(page.locator('#record-button')).toBeVisible();

    // Pindah ke view Album
    await page.locator('nav.nav button[data-go="album"]').click();
    await expect(page.locator('#view-album')).toBeVisible();
    await expect(page.locator('#album-search')).toBeVisible();
    await expect(page.locator('#download-album-btn')).toBeAttached();

    // Pindah ke view Admin (hanya cek panel login tampil; tidak login / tidak submit)
    await page.locator('nav.nav button[data-go="admin"]').click();
    await expect(page.locator('#view-admin')).toBeVisible();
    await expect(page.locator('#admin-auth-panel')).toBeVisible();
    await expect(page.locator('#admin-workspace')).toBeAttached();
  });

  test('8. Konfigurasi mengarah ke Supabase Staging (bukan Production) tanpa mencetak secret/key', async ({ page }) => {
    const blockedUrls = await attachSafetyGuards(page);
    const requestHosts = new Set();

    page.on('request', (req) => {
      try {
        requestHosts.add(new URL(req.url()).hostname);
      } catch {
        // Abaikan URL non-HTTP
      }
    });

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle').catch(() => {});

    const cfgCheck = await page.evaluate(
      ({ stagingRef, productionRef }) => {
        const cfg = window.DIGITALK_CONFIG || {};
        const url = String(cfg.supabaseUrl || '');
        const key = String(cfg.supabasePublishableKey || '');
        return {
          hasUrl: Boolean(url),
          hasKey: Boolean(key),
          isHttps: url.startsWith('https://'),
          isStaging: url.includes(stagingRef),
          isProduction: url.includes(productionRef),
          keyLooksSecret: /^sb_secret_/i.test(key),
        };
      },
      { stagingRef: STAGING_REF, productionRef: PRODUCTION_REF },
    );

    expect(cfgCheck.hasUrl).toBe(true);
    expect(cfgCheck.hasKey).toBe(true);
    expect(cfgCheck.isHttps).toBe(true);
    expect(cfgCheck.isStaging).toBe(true);
    expect(cfgCheck.isProduction).toBe(false);
    expect(cfgCheck.keyLooksSecret).toBe(false);
    expect(blockedUrls).toEqual([]);
    expect(Array.from(requestHosts).some((h) => h.includes(PRODUCTION_REF))).toBe(false);
  });
});

test.describe('Local/Demo E2E — Offline (@local)', () => {
  test('4. Tidak ada JavaScript runtime error yang tidak tertangani (pageerror)', async ({ page }) => {
    await attachSafetyGuards(page);
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.getByRole('button', { name: 'Kirim kenangan' }).first().click();
    await expect(page.locator('#view-how')).toHaveClass(/active/);
    await page.getByRole('button', { name: 'Mulai' }).click();
    await expect(page.locator('#view-frame')).toHaveClass(/active/);
    await page.getByRole('button', { name: 'Lanjut foto' }).click();
    await expect(page.locator('#view-capture')).toHaveClass(/active/);
    await page.getByRole('button', { name: 'Digital Album' }).click();
    await expect(page.locator('#view-album')).toHaveClass(/active/);
    await page.getByRole('button', { name: 'Kelola Album' }).click();
    await expect(page.locator('#view-admin')).toHaveClass(/active/);
    await page.getByRole('button', { name: 'Beranda' }).click();
    await expect(page.locator('#view-home')).toHaveClass(/active/);

    expect(pageErrors).toEqual([]);
  });

  test('6-7. Tampilan responsif 320, 375, 390, 430, dan desktop tanpa horizontal overflow', async ({ page }) => {
    await attachSafetyGuards(page);
    const viewports = [
      { width: 320, height: 640 },
      { width: 375, height: 667 },
      { width: 390, height: 844 },
      { width: 430, height: 932 },
      { width: 1280, height: 720 },
    ];

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle').catch(() => {});

    for (const vp of viewports) {
      await page.setViewportSize(vp);

      // Cek Beranda
      await page.locator('nav.nav button[data-go="home"]').click();
      await expect(page.locator('#view-home')).toBeVisible();
      const homeOverflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(
        homeOverflow.scrollWidth,
        `Horizontal overflow Beranda di ${vp.width}px (scrollWidth=${homeOverflow.scrollWidth}, innerWidth=${homeOverflow.innerWidth})`,
      ).toBeLessThanOrEqual(homeOverflow.innerWidth + 1);

      // Cek Capture
      await page.getByRole('button', { name: 'Kirim kenangan' }).first().click();
      await expect(page.locator('#view-how')).toBeVisible();
      await page.getByRole('button', { name: 'Mulai' }).click();
      await expect(page.locator('#view-frame')).toBeVisible();
      await page.getByRole('button', { name: 'Lanjut foto' }).click();
      await expect(page.locator('#view-capture')).toBeVisible();
      const captureOverflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(
        captureOverflow.scrollWidth,
        `Horizontal overflow Capture di ${vp.width}px (scrollWidth=${captureOverflow.scrollWidth}, innerWidth=${captureOverflow.innerWidth})`,
      ).toBeLessThanOrEqual(captureOverflow.innerWidth + 1);

      // Cek Digital Album
      await page.locator('nav.nav button[data-go="album"]').click();
      await expect(page.locator('#view-album')).toBeVisible();
      const albumOverflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(
        albumOverflow.scrollWidth,
        `Horizontal overflow Album di ${vp.width}px (scrollWidth=${albumOverflow.scrollWidth}, innerWidth=${albumOverflow.innerWidth})`,
      ).toBeLessThanOrEqual(albumOverflow.innerWidth + 1);
    }
  });

  test('Tahap D (Reproduksi Bug): showCapturedRaw & resetCaptureStage menghentikan rekaman aktif karena global window.name', async ({ page }) => {
    await attachSafetyGuards(page);

    // Mock getUserMedia dan MediaRecorder sebelum halaman dimuat (tanpa menyentuh hardware/backend)
    await page.addInitScript(() => {
      window.__recorderStopCount = 0;
      const fakeStream = { getTracks: () => [{ stop: () => {} }] };
      if (!navigator.mediaDevices) {
        Object.defineProperty(navigator, 'mediaDevices', { value: {}, configurable: true });
      }
      navigator.mediaDevices.getUserMedia = async () => fakeStream;

      class FakeMediaRecorder {
        constructor() {
          this.state = 'inactive';
          this.mimeType = 'audio/webm';
          this.ondataavailable = null;
          this.onstop = null;
        }
        start() {
          this.state = 'recording';
        }
        stop() {
          if (this.state !== 'recording') return;
          this.state = 'inactive';
          window.__recorderStopCount += 1;
          if (typeof this.onstop === 'function') this.onstop();
        }
      }
      window.MediaRecorder = FakeMediaRecorder;
    });

    // Kasus 1 & 2 menguji panel foto dan rekaman suara berdampingan (layout desktop > 900px)
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Kirim kenangan' }).first().click();
    await page.getByRole('button', { name: 'Mulai' }).click();
    await page.getByRole('button', { name: 'Lanjut foto' }).click();
    await expect(page.locator('#view-capture')).toBeVisible();

    // Kasus 1: Default tab memiliki window.name === "" ("" !== "capture" -> true)
    const defaultWindowName = await page.evaluate(() => window.name);
    expect(defaultWindowName).toBe('');

    await page.locator('#record-button').click();
    await expect(page.locator('#record-status')).toContainText('Sedang merekam');

    // Unggah foto memicu showCapturedRaw() -> bug menyebabkan recorder.stop() terpanggil
    await page.locator('#photo-file').setInputFiles({
      name: 'sample.png',
      mimeType: 'image/png',
      buffer: TINY_PNG_BUFFER,
    });
    await expect(page.locator('#raw-photo-preview')).toBeVisible();

    const stopsAfterUploadWithEmptyName = await page.evaluate(() => window.__recorderStopCount);
    // Mendokumentasikan perilaku bug saat ini: stop() terpanggil diam-diam (1x)
    expect(stopsAfterUploadWithEmptyName).toBe(1);

    // Kasus 2: Mulai rekam lagi lalu tekan "Ulangi foto" (resetCaptureStage)
    await page.locator('#record-button').click();
    await expect(page.locator('#record-status')).toContainText('Sedang merekam');
    await page.locator('#retake-shot').click();
    const stopsAfterRetakeWithEmptyName = await page.evaluate(() => window.__recorderStopCount);
    // stop() terpanggil lagi (total 2x) tanpa pengguna menghentikan rekaman
    expect(stopsAfterRetakeWithEmptyName).toBe(2);

    // Kasus 3: Bukti akar masalah = variabel global window.name
    await page.evaluate(() => {
      window.name = 'capture';
    });
    await page.locator('#record-button').click();
    await expect(page.locator('#record-status')).toContainText('Sedang merekam');
    await page.locator('#photo-file').setInputFiles({
      name: 'sample2.png',
      mimeType: 'image/png',
      buffer: TINY_PNG_BUFFER,
    });
    await expect(page.locator('#raw-photo-preview')).toBeVisible();
    const stopsWithWindowNameCapture = await page.evaluate(() => window.__recorderStopCount);
    // Ketika window.name === 'capture', stop() TIDAK dipanggil (tetap 2x)!
    expect(stopsWithWindowNameCapture).toBe(2);
  });

  test('Hero cover photo (demo lokal): upload, persist, arch styling, responsif, dan hapus kembali ke fallback', async ({ page }) => {
    await attachSafetyGuards(page);
    await page.route('**/config.js', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/javascript',
        body: 'window.DIGITALK_CONFIG = {};',
      }),
    );

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#mode-badge')).toContainText(/Mode Demo Lokal/i);
    await expect(page.locator('#hero-fallback-img')).toBeVisible();
    await expect(page.locator('#hero-photo-frame')).toBeHidden();

    // Masuk ke Kelola Album (mode demo langsung membuka workspace)
    await page.locator('nav.nav button[data-go="admin"]').click();
    await expect(page.locator('#admin-workspace')).toBeVisible();
    await expect(page.locator('#cover-upload-btn')).toBeEnabled();
    await expect(page.locator('#cover-upload-btn')).toContainText('Unggah foto');
    await expect(page.locator('#cover-remove-btn')).toBeHidden();

    // Validasi: file non-gambar ditolak dengan pesan error yang jelas
    await page.locator('#cover-file-input').setInputFiles({
      name: 'bukan-gambar.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('halo dunia'),
    });
    await expect(page.locator('#cover-error')).toBeVisible();
    await expect(page.locator('#cover-error')).toContainText(/JPG, PNG, atau WebP/i);

    // Upload foto PNG valid -> pratinjau tampil SEBELUM disimpan
    await page.locator('#cover-file-input').setInputFiles({
      name: 'couple-photo.png',
      mimeType: 'image/png',
      buffer: TINY_PNG_BUFFER,
    });
    await expect(page.locator('#admin-cover-preview-img')).toBeVisible();
    await expect(page.locator('#cover-editor')).toBeVisible();
    await expect(page.locator('#cover-save-btn')).toBeVisible();
    await expect(page.locator('#cover-upload-btn')).toContainText('Ganti foto');

    // Sebelum menekan Simpan, halaman Beranda tetap menampilkan ilustrasi fallback
    await page.locator('nav.nav button[data-go="home"]').click();
    await expect(page.locator('#hero-fallback-img')).toBeVisible();
    await expect(page.locator('#hero-photo-frame')).toBeHidden();

    // Kembali ke Kelola Album, simpan foto sampul -> sekarang tampil di Beranda
    await page.locator('nav.nav button[data-go="admin"]').click();
    await page.locator('#cover-save-btn').click();
    await expect(page.locator('#cover-remove-btn')).toBeVisible();
    await expect(page.locator('#cover-save-btn')).toBeHidden();

    // Cek Beranda menampilkan foto full-bleed rounded 24px di belakang teks
    await page.locator('nav.nav button[data-go="home"]').click();
    await expect(page.locator('#hero-art')).toHaveClass(/has-photo/);
    await expect(page.locator('#hero-photo-frame')).toBeVisible();
    await expect(page.locator('#hero-fallback-img')).toBeHidden();

    const coverCheck = await page.evaluate(() => {
      const img = document.getElementById('hero-cover-img');
      const style = window.getComputedStyle(img);
      const frameStyle = window.getComputedStyle(document.getElementById('hero-photo-frame'));
      return {
        complete: img.complete,
        naturalWidth: img.naturalWidth,
        objectFit: style.objectFit,
        objectPosition: style.objectPosition,
        mixBlendMode: style.mixBlendMode,
        borderTopLeftRadius: frameStyle.borderTopLeftRadius,
      };
    });
    expect(coverCheck.complete).toBe(true);
    expect(coverCheck.naturalWidth).toBeGreaterThan(0);
    expect(coverCheck.objectFit).toBe('cover');
    expect(coverCheck.objectPosition).toBe('50% 20%');
    expect(coverCheck.mixBlendMode).toBe('normal');
    expect(parseFloat(coverCheck.borderTopLeftRadius)).toBe(24);

    // Reload tetap mempertahankan foto dari localStorage
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('#hero-photo-frame')).toBeVisible();
    await expect(page.locator('#hero-fallback-img')).toBeHidden();

    // Tidak ada horizontal overflow saat menampilkan foto cover di mobile 390px
    await page.setViewportSize({ width: 390, height: 844 });
    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);

    // Hapus foto -> konfirmasi dialog -> kembali ke ilustrasi default
    await page.locator('nav.nav button[data-go="admin"]').click();
    await page.locator('#cover-remove-btn').click();
    await expect(page.locator('#confirm-dialog')).toBeVisible();
    await page.locator('#confirm-ok-btn').click();
    await expect(page.locator('#cover-remove-btn')).toBeHidden();
    await expect(page.locator('#cover-upload-btn')).toContainText('Unggah foto');

    await page.locator('nav.nav button[data-go="home"]').click();
    await expect(page.locator('#hero-fallback-img')).toBeVisible();
    await expect(page.locator('#hero-photo-frame')).toBeHidden();
    await expect(page.locator('#hero-art')).not.toHaveClass(/has-photo/);
  });

  test('Multi-event cover isolation: /e/acara-a dan /e/acara-b menampilkan cover & focal point masing-masing (mocked read-only)', async ({ page }) => {
    await attachSafetyGuards(page);
    const supabaseRequests = await attachMockOnlineConfig(page);

    // Data gambar SVG ringan (berbeda warna) untuk memastikan isolasi Acara A vs Acara B
    const coverA = 'data:image/png;base64,' + TINY_PNG_BUFFER.toString('base64');
    const coverB = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="%23875f24"/></svg>');

    const eventsBySlug = {
      'acara-a': {
        id: '11111111-1111-4111-8111-111111111111',
        slug: 'acara-a',
        couple_names: 'Raka & Dinda',
        event_date: '2026-12-20',
        welcome_message: 'Cerita Acara A',
        cover_image_url: coverA,
        cover_settings: {
          desktop_x: 32,
          desktop_y: 18,
          desktop_zoom: 1.25,
          mobile_x: 45,
          mobile_y: 12,
          mobile_zoom: 1.1,
        },
        purge_at: null,
      },
      'acara-b': {
        id: '22222222-2222-4222-8222-222222222222',
        slug: 'acara-b',
        couple_names: 'Bima & Sari',
        event_date: '2027-01-10',
        welcome_message: 'Cerita Acara B',
        cover_image_url: coverB,
        cover_settings: {
          desktop_x: 70,
          desktop_y: 28,
          desktop_zoom: 1.4,
          mobile_x: 58,
          mobile_y: 22,
          mobile_zoom: 1.2,
        },
        purge_at: null,
      },
      'acara-c-kosong': {
        id: '33333333-3333-4333-8333-333333333333',
        slug: 'acara-c-kosong',
        couple_names: 'Adi & Lina',
        event_date: '2027-02-14',
        welcome_message: 'Belum ada foto',
        cover_image_url: null,
        cover_settings: {
          desktop_x: 50,
          desktop_y: 20,
          desktop_zoom: 1,
          mobile_x: 50,
          mobile_y: 20,
          mobile_zoom: 1,
        },
        purge_at: null,
      },
    };

    await page.route('**/functions/v1/get-public-gallery', async (route) => {
      const body = route.request().postDataJSON() || {};
      const slug = body.slug || 'acara-a';
      const ev = eventsBySlug[slug];
      if (!ev) {
        return route.fulfill({
          status: 404,
          contentType: 'application/json',
          body: JSON.stringify({ error: { code: 'event_not_found', message: 'Not found' } }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          event: ev,
          frames: [],
          items: [],
          total_count: 0,
          has_more: false,
          urls_expire_at: new Date(Date.now() + 180_000).toISOString(),
        }),
      });
    });

    // Acara A: cover A & CSS vars A
    await page.goto('/e/acara-a', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#hero-couple')).toHaveText('Raka & Dinda');
    await expect(page.locator('#hero-photo-frame')).toBeVisible();
    const varsA = await page.evaluate(() => {
      const img = document.getElementById('hero-cover-img');
      return {
        srcPrefix: img.getAttribute('src')?.slice(0, 22),
        dx: img.style.getPropertyValue('--cover-dx'),
        dy: img.style.getPropertyValue('--cover-dy'),
        dz: img.style.getPropertyValue('--cover-dz'),
        mx: img.style.getPropertyValue('--cover-mx'),
        my: img.style.getPropertyValue('--cover-my'),
        mz: img.style.getPropertyValue('--cover-mz'),
      };
    });
    expect(varsA).toEqual({ srcPrefix: 'data:image/png;base64,', dx: '32%', dy: '18%', dz: '1.25', mx: '45%', my: '12%', mz: '1.1' });

    // Acara B: cover B & CSS vars B (tidak tertukar dengan Acara A)
    await page.goto('/e/acara-b', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#hero-couple')).toHaveText('Bima & Sari');
    await expect(page.locator('#hero-photo-frame')).toBeVisible();
    const varsB = await page.evaluate(() => {
      const img = document.getElementById('hero-cover-img');
      return {
        srcPrefix: img.getAttribute('src')?.slice(0, 24),
        dx: img.style.getPropertyValue('--cover-dx'),
        dy: img.style.getPropertyValue('--cover-dy'),
        dz: img.style.getPropertyValue('--cover-dz'),
        mx: img.style.getPropertyValue('--cover-mx'),
        my: img.style.getPropertyValue('--cover-my'),
        mz: img.style.getPropertyValue('--cover-mz'),
      };
    });
    expect(varsB).toEqual({ srcPrefix: 'data:image/svg+xml;utf8,', dx: '70%', dy: '28%', dz: '1.4', mx: '58%', my: '22%', mz: '1.2' });

    // Acara C tanpa cover: fallback ilustrasi tampil bersih
    await page.goto('/e/acara-c-kosong', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#hero-couple')).toHaveText('Adi & Lina');
    await expect(page.locator('#hero-fallback-img')).toBeVisible();
    await expect(page.locator('#hero-photo-frame')).toBeHidden();
    expect(supabaseRequests, 'Tidak boleh ada koneksi ke Supabase asli').toEqual([]);
  });

  test('Frame upload standardization (demo lokal): validasi ketat PNG 4:5 transparan, preview, ganti, hapus, dan Hero error cases', async ({ page }) => {
    await attachSafetyGuards(page);
    await page.route('**/config.js', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/javascript',
        body: 'window.DIGITALK_CONFIG = {};',
      }),
    );

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#mode-badge')).toContainText(/Mode Demo Lokal/i);
    await page.locator('nav.nav button[data-go="admin"]').click();
    await expect(page.locator('#admin-workspace')).toBeVisible();

    // --- Hero Image edge cases (fake magic bytes, corrupt, oversize, replace) ---
    await page.locator('#cover-file-input').setInputFiles({
      name: 'palsu.jpg',
      mimeType: 'image/jpeg',
      buffer: Buffer.from('<script>alert(1)</script>'),
    });
    await expect(page.locator('#cover-error')).toContainText(/bukan gambar/i);

    await page.locator('#cover-file-input').setInputFiles({
      name: 'rusak.png',
      mimeType: 'image/png',
      buffer: CORRUPT_PNG_BUFFER,
    });
    await expect(page.locator('#cover-error')).toContainText(/rusak/i);

    await page.locator('#cover-file-input').setInputFiles({
      name: 'terlalu-besar.png',
      mimeType: 'image/png',
      buffer: Buffer.alloc(10 * 1024 * 1024 + 16),
    });
    await expect(page.locator('#cover-error')).toContainText(/10 MB/i);

    await page.locator('#cover-file-input').setInputFiles({
      name: 'hero-awal.png',
      mimeType: 'image/png',
      buffer: VALID_FRAME_PNG_A,
    });
    await expect(page.locator('#cover-file-meta')).toBeVisible();
    await expect(page.locator('#cover-file-meta')).toContainText('hero-awal.png');
    await expect(page.locator('#cover-save-btn')).toBeVisible();
    await page.locator('#cover-file-input').setInputFiles({
      name: 'hero-ganti.png',
      mimeType: 'image/png',
      buffer: VALID_FRAME_PNG_B,
    });
    await expect(page.locator('#cover-file-meta')).toContainText('hero-ganti.png');
    await page.locator('#cover-cancel-btn').click();
    await expect(page.locator('#cover-save-btn')).toBeHidden();

    // --- Frame/Bingkai standardized upload & strict PNG rules ---
    await expect(page.locator('#admin-frame-upload-form')).toBeVisible();
    await expect(page.locator('#frame-pick-btn')).toBeVisible();

    // 1. JPG ditolak
    await page.locator('#frame-file-input').setInputFiles({
      name: 'bingkai.jpg',
      mimeType: 'image/jpeg',
      buffer: FAKE_JPG_BUFFER,
    });
    await expect(page.locator('#admin-frame-error')).toBeVisible();
    await expect(page.locator('#admin-frame-error')).toContainText(/JPG dan WebP tidak didukung/i);

    // 2. WebP ditolak
    await page.locator('#frame-file-input').setInputFiles({
      name: 'bingkai.webp',
      mimeType: 'image/webp',
      buffer: FAKE_WEBP_BUFFER,
    });
    await expect(page.locator('#admin-frame-error')).toContainText(/JPG dan WebP tidak didukung/i);

    // 3. JPG disamarkan jadi .png ditolak (magic bytes)
    await page.locator('#frame-file-input').setInputFiles({
      name: 'disamarkan.png',
      mimeType: 'image/png',
      buffer: FAKE_JPG_BUFFER,
    });
    await expect(page.locator('#admin-frame-error')).toContainText(/bukan PNG asli/i);

    // 4. PNG tanpa transparansi ditolak
    await page.locator('#frame-file-input').setInputFiles({
      name: 'solid.png',
      mimeType: 'image/png',
      buffer: OPAQUE_FRAME_PNG,
    });
    await expect(page.locator('#admin-frame-error')).toContainText(/transparan/i);

    // 5. Rasio selain 4:5 ditolak
    await page.locator('#frame-file-input').setInputFiles({
      name: 'kotak.png',
      mimeType: 'image/png',
      buffer: SQUARE_FRAME_PNG,
    });
    await expect(page.locator('#admin-frame-error')).toContainText(/4:5/i);

    // 6. File rusak ditolak
    await page.locator('#frame-file-input').setInputFiles({
      name: 'rusak.png',
      mimeType: 'image/png',
      buffer: CORRUPT_PNG_BUFFER,
    });
    await expect(page.locator('#admin-frame-error')).toContainText(/rusak/i);

    // 7. Ukuran melebihi 10 MB ditolak
    await page.locator('#frame-file-input').setInputFiles({
      name: 'raksasa.png',
      mimeType: 'image/png',
      buffer: Buffer.alloc(10 * 1024 * 1024 + 16),
    });
    await expect(page.locator('#admin-frame-error')).toContainText(/10 MB/i);

    // 8. PNG transparan 4:5 valid -> preview sebelum simpan + info file + checkerboard
    await page.locator('#frame-label-input').fill('Emas Transparan');
    await page.locator('#frame-file-input').setInputFiles({
      name: 'emas-4x5.png',
      mimeType: 'image/png',
      buffer: VALID_FRAME_PNG_A,
    });
    await expect(page.locator('#admin-frame-preview-img')).toBeVisible();
    await expect(page.locator('#admin-frame-file-meta')).toContainText('emas-4x5.png');
    await expect(page.locator('#admin-frame-file-meta')).toContainText('40×50 px (4:5)');
    await expect(page.locator('#admin-frame-file-meta')).toContainText('Transparan valid');
    await expect(page.locator('#upload-frame-btn')).toBeVisible();
    await expect(page.locator('#frame-pick-btn')).toContainText('Ganti file');

    // Belum muncul di daftar sebelum tekan Simpan bingkai
    await expect(page.locator('#admin-frames-list')).not.toContainText('Emas Transparan');

    // Cek responsivitas mobile 390px dengan preview aktif
    await page.setViewportSize({ width: 390, height: 844 });
    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);

    // Simpan bingkai -> muncul di daftar Admin dan Capture picker
    await page.locator('#upload-frame-btn').click();
    await expect(page.locator('#admin-frames-list')).toContainText('Emas Transparan');
    await expect(page.locator('#upload-frame-btn')).toBeHidden();

    // 9. Ganti bingkai
    const customRow = page.locator('#admin-frames-list .admin-row', { hasText: 'Emas Transparan' });
    await customRow.locator('[data-replace-frame]').click();
    await expect(page.locator('#frame-replace-banner')).toBeVisible();
    await page.locator('#frame-label-input').fill('Emas Revisi');
    await page.locator('#frame-file-input').setInputFiles({
      name: 'revisi-4x5.png',
      mimeType: 'image/png',
      buffer: VALID_FRAME_PNG_B,
    });
    await expect(page.locator('#upload-frame-btn')).toContainText('Simpan pengganti');
    await page.locator('#upload-frame-btn').click();
    await expect(page.locator('#admin-frames-list')).toContainText('Emas Revisi');
    await expect(page.locator('#admin-frames-list')).not.toContainText('Emas Transparan');

    // Verifikasi tampil di carousel Pilih Bingkai
    await page.locator('nav.nav button[data-go="home"]').click();
    await page.getByRole('button', { name: 'Kirim kenangan' }).first().click();
    await page.getByRole('button', { name: 'Mulai' }).click();
    await expect(page.locator('#frame-picker [data-frame-id][aria-label="Emas Revisi"]')).toHaveCount(1);

    // 10. Hapus bingkai -> dialog konfirmasi
    await page.locator('nav.nav button[data-go="admin"]').click();
    const revisedRow = page.locator('#admin-frames-list .admin-row', { hasText: 'Emas Revisi' });
    await revisedRow.locator('[data-delete-frame]').click();
    await expect(page.locator('#confirm-dialog')).toBeVisible();
    await page.locator('#confirm-ok-btn').click();
    await expect(page.locator('#admin-frames-list')).not.toContainText('Emas Revisi');
  });

  test('Multi-event frame isolation: /e/acara-a dan /e/acara-b menampilkan bingkai masing-masing (mocked read-only)', async ({ page }) => {
    await attachSafetyGuards(page);
    const supabaseRequests = await attachMockOnlineConfig(page);
    const frameUrlA = 'data:image/png;base64,' + VALID_FRAME_PNG_A.toString('base64');
    const frameUrlB = 'data:image/png;base64,' + VALID_FRAME_PNG_B.toString('base64');

    const dataBySlug = {
      'acara-a': {
        event: {
          id: '11111111-1111-4111-8111-111111111111',
          slug: 'acara-a',
          couple_names: 'Raka & Dinda',
          event_date: '2026-12-20',
          welcome_message: 'Acara A',
          cover_image_url: null,
          cover_settings: { desktop_x: 50, desktop_y: 20, desktop_zoom: 1, mobile_x: 50, mobile_y: 20, mobile_zoom: 1 },
          purge_at: null,
        },
        frames: [{ id: 'frame-a-1', label: 'Bingkai Khusus Raka', sort_order: 0, image_url: frameUrlA }],
      },
      'acara-b': {
        event: {
          id: '22222222-2222-4222-8222-222222222222',
          slug: 'acara-b',
          couple_names: 'Bima & Sari',
          event_date: '2027-01-10',
          welcome_message: 'Acara B',
          cover_image_url: null,
          cover_settings: { desktop_x: 50, desktop_y: 20, desktop_zoom: 1, mobile_x: 50, mobile_y: 20, mobile_zoom: 1 },
          purge_at: null,
        },
        frames: [{ id: 'frame-b-1', label: 'Bingkai Khusus Bima', sort_order: 0, image_url: frameUrlB }],
      },
    };

    await page.route('**/functions/v1/get-public-gallery', async (route) => {
      const body = route.request().postDataJSON() || {};
      const entry = dataBySlug[body.slug || 'acara-a'];
      if (!entry) return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ...entry, items: [], total_count: 0, has_more: false, urls_expire_at: new Date(Date.now() + 180_000).toISOString() }),
      });
    });

    await page.goto('/e/acara-a', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Kirim kenangan' }).first().click();
    await page.getByRole('button', { name: 'Mulai' }).click();
    await expect(page.locator('#selected-frame-label')).toHaveText('Bingkai Khusus Raka');
    await expect(page.locator('#frame-picker [data-frame-id][aria-label="Bingkai Khusus Bima"]')).toHaveCount(0);

    await page.goto('/e/acara-b', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Kirim kenangan' }).first().click();
    await page.getByRole('button', { name: 'Mulai' }).click();
    await expect(page.locator('#selected-frame-label')).toHaveText('Bingkai Khusus Bima');
    await expect(page.locator('#frame-picker [data-frame-id][aria-label="Bingkai Khusus Raka"]')).toHaveCount(0);
    expect(supabaseRequests, 'Tidak boleh ada koneksi ke Supabase asli').toEqual([]);
  });

  test('Tablet hero padding regression check (768x1024) & Hero Frame section removed', async ({ page }) => {
    await attachSafetyGuards(page);
    await page.route('**/config.js', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/javascript',
        body: 'window.DIGITALK_CONFIG = {};',
      }),
    );

    await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.locator('nav.nav button[data-go="admin"]').click();
    await expect(page.locator('#admin-workspace')).toBeVisible();
    await expect(page.locator('#hero-frame-section')).toHaveCount(0);

    await page.locator('#cover-file-input').setInputFiles({
      name: 'couple-hero.png',
      mimeType: 'image/png',
      buffer: VALID_FRAME_PNG_B,
    });
    await page.locator('#cover-save-btn').click();
    await expect(page.locator('#cover-remove-btn')).toBeVisible();

    await page.locator('nav.nav button[data-go="home"]').click();
    await expect(page.locator('#hero-frame-overlay')).toHaveCount(0);
    const tabletPaddingLeft = await page.evaluate(() =>
      parseFloat(getComputedStyle(document.querySelector('#view-home .hero.has-photo .hero-copy')).paddingLeft),
    );
    expect(tabletPaddingLeft).toBeGreaterThanOrEqual(20);
  });

  test('Event Frame Position & Zoom Editor: sliders, drag, reset, persistence, edit-only, Capture overlay, dan isolasi', async ({ page }) => {
    await attachSafetyGuards(page);
    await page.route('**/config.js', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/javascript',
        body: 'window.DIGITALK_CONFIG = {};',
      }),
    );

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.locator('nav.nav button[data-go="admin"]').click();
    await expect(page.locator('#admin-workspace')).toBeVisible();

    // 1. Upload frame A
    await page.locator('#frame-label-input').fill('Bingkai A Posisi');
    await page.locator('#frame-file-input').setInputFiles({
      name: 'bingkai-a.png',
      mimeType: 'image/png',
      buffer: VALID_FRAME_PNG_A,
    });
    await expect(page.locator('#admin-frame-preview-img')).toBeVisible();
    await expect(page.locator('#frame-pos-x')).toBeEnabled();
    await expect(page.locator('#frame-pos-y')).toBeEnabled();
    await expect(page.locator('#frame-zoom')).toBeEnabled();

    // 2. Slider horizontal, vertikal, zoom
    await page.locator('#frame-pos-x').fill('26');
    await page.locator('#frame-pos-x').dispatchEvent('input');
    await page.locator('#frame-pos-y').fill('47');
    await page.locator('#frame-pos-y').dispatchEvent('input');
    await page.locator('#frame-zoom').fill('1.2');
    await page.locator('#frame-zoom').dispatchEvent('input');

    await expect(page.locator('#frame-pos-x-val')).toHaveText('26%');
    await expect(page.locator('#frame-pos-y-val')).toHaveText('47%');
    await expect(page.locator('#frame-zoom-val')).toHaveText('1.20x');

    const previewStyle = await page.locator('#admin-frame-preview-img').evaluate((el) => ({
      left: el.style.left,
      top: el.style.top,
      transform: el.style.transform,
    }));
    expect(previewStyle.left).toBe('26%');
    expect(previewStyle.top).toBe('47%');
    expect(previewStyle.transform).toContain('scale(1.2)');

    // 3. Direct pointer drag pada #admin-frame-stage (instant scroll agar smooth scroll tidak menggeser rect saat mouse drag)
    const stageLocator = page.locator('#admin-frame-stage');
    await page.evaluate(() => {
      const el = document.getElementById('admin-frame-stage');
      if (el) el.scrollIntoView({ behavior: 'instant', block: 'center' });
    });
    const stageBox = await stageLocator.boundingBox();
    expect(stageBox).not.toBeNull();
    await page.mouse.move(stageBox.x + stageBox.width * 0.5, stageBox.y + stageBox.height * 0.5);
    await page.mouse.down();
    await page.mouse.move(stageBox.x + stageBox.width * 0.72, stageBox.y + stageBox.height * 0.34, { steps: 3 });
    await page.mouse.up();
    const draggedX = Number(await page.locator('#frame-pos-x').inputValue());
    const draggedY = Number(await page.locator('#frame-pos-y').inputValue());
    expect(draggedX).toBeGreaterThanOrEqual(68);
    expect(draggedX).toBeLessThanOrEqual(76);
    expect(draggedY).toBeGreaterThanOrEqual(30);
    expect(draggedY).toBeLessThanOrEqual(38);

    // 4. Reset posisi
    await page.locator('#frame-reset-btn').click();
    await expect(page.locator('#frame-pos-x-val')).toHaveText('50%');
    await expect(page.locator('#frame-pos-y-val')).toHaveText('50%');
    await expect(page.locator('#frame-zoom-val')).toHaveText('1.00x');

    // 5. Atur kembali ke 26%, 47%, 1.20x lalu simpan
    await page.locator('#frame-pos-x').fill('26');
    await page.locator('#frame-pos-x').dispatchEvent('input');
    await page.locator('#frame-pos-y').fill('47');
    await page.locator('#frame-pos-y').dispatchEvent('input');
    await page.locator('#frame-zoom').fill('1.2');
    await page.locator('#frame-zoom').dispatchEvent('input');
    await page.locator('#upload-frame-btn').click();
    await expect(page.locator('#admin-frames-list')).toContainText('Bingkai A Posisi');
    await expect(page.locator('#admin-frames-list .admin-row', { hasText: 'Bingkai A Posisi' })).toContainText('26% / 47% · 1.20x');

    // 6. Reload dan pastikan posisi tetap tersimpan
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('nav.nav button[data-go="admin"]').click();
    await expect(page.locator('#admin-frames-list .admin-row', { hasText: 'Bingkai A Posisi' })).toContainText('26% / 47% · 1.20x');

    // 7. Tambah frame kedua dengan transform berbeda (tidak mengganggu frame A)
    await page.locator('#frame-label-input').fill('Bingkai B Bebas');
    await page.locator('#frame-file-input').setInputFiles({
      name: 'bingkai-b.png',
      mimeType: 'image/png',
      buffer: VALID_FRAME_PNG_B,
    });
    await page.locator('#frame-pos-x').fill('70');
    await page.locator('#frame-pos-x').dispatchEvent('input');
    await page.locator('#frame-pos-y').fill('35');
    await page.locator('#frame-pos-y').dispatchEvent('input');
    await page.locator('#frame-zoom').fill('0.85');
    await page.locator('#frame-zoom').dispatchEvent('input');
    await page.locator('#upload-frame-btn').click();
    await expect(page.locator('#admin-frames-list .admin-row', { hasText: 'Bingkai B Bebas' })).toContainText('70% / 35% · 0.85x');
    await expect(page.locator('#admin-frames-list .admin-row', { hasText: 'Bingkai A Posisi' })).toContainText('26% / 47% · 1.20x');

    // 8. Edit posisi saja tanpa upload ulang PNG
    await page.locator('#admin-frames-list .admin-row', { hasText: 'Bingkai A Posisi' }).locator('[data-edit-frame]').click();
    await expect(page.locator('#upload-frame-btn')).toHaveText('Simpan posisi');
    await page.locator('#frame-pos-x').fill('30');
    await page.locator('#frame-pos-x').dispatchEvent('input');
    await page.locator('#frame-pos-y').fill('45');
    await page.locator('#frame-pos-y').dispatchEvent('input');
    await page.locator('#frame-zoom').fill('1.15');
    await page.locator('#frame-zoom').dispatchEvent('input');
    await page.locator('#upload-frame-btn').click();
    await expect(page.locator('#admin-frames-list .admin-row', { hasText: 'Bingkai A Posisi' })).toContainText('30% / 45% · 1.15x');
    await expect(page.locator('#admin-frames-list .admin-row', { hasText: 'Bingkai B Bebas' })).toContainText('70% / 35% · 0.85x');

    // 9. Verifikasi responsif mobile 390px tanpa horizontal overflow
    await page.setViewportSize({ width: 390, height: 844 });
    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);

    // 10. Verifikasi hasil di halaman Capture tamu: pilih bingkai di carousel -> Lanjut foto -> overlay cocok & foto tamu tidak bergeser
    await page.locator('nav.nav button[data-go="home"]').click();
    await page.getByRole('button', { name: 'Kirim kenangan' }).first().click();
    await page.getByRole('button', { name: 'Mulai' }).click();
    await expect(page.locator('#view-frame')).toBeVisible();
    await page.locator('#frame-picker [data-frame-id][aria-label="Bingkai A Posisi"]').click({ force: true });
    await expect(page.locator('#selected-frame-label')).toHaveText('Bingkai A Posisi');
    await page.getByRole('button', { name: 'Lanjut foto' }).click();
    await expect(page.locator('#view-capture')).toBeVisible();
    await page.locator('#photo-file').setInputFiles({
      name: 'tamu.png',
      mimeType: 'image/png',
      buffer: VALID_FRAME_PNG_B,
    });
    await expect(page.locator('#raw-photo-preview')).toBeVisible();
    const captureCheck = await page.evaluate(() => {
      const overlay = document.getElementById('frame-overlay-preview');
      const photo = document.getElementById('raw-photo-preview');
      return {
        overlayLeft: overlay.style.left,
        overlayTop: overlay.style.top,
        overlayTransform: overlay.style.transform,
        photoTransform: photo.style.transform,
      };
    });
    expect(captureCheck.overlayLeft).toBe('30%');
    expect(captureCheck.overlayTop).toBe('45%');
    expect(captureCheck.overlayTransform).toContain('scale(1.15)');
    expect(captureCheck.photoTransform).toBe('');
  });

  test('Multi-event frame transform isolation: /e/acara-a dan /e/acara-b terpisah (mocked read-only)', async ({ page }) => {
    await attachSafetyGuards(page);
    const supabaseRequests = await attachMockOnlineConfig(page);
    const frameUrlA = 'data:image/png;base64,' + VALID_FRAME_PNG_A.toString('base64');
    const frameUrlB = 'data:image/png;base64,' + VALID_FRAME_PNG_B.toString('base64');
    const dataBySlug = {
      'acara-a': {
        event: {
          id: '11111111-1111-4111-8111-111111111111',
          slug: 'acara-a',
          couple_names: 'Raka & Dinda',
          event_date: '2026-12-20',
          welcome_message: 'Acara A',
          cover_image_url: null,
          cover_settings: { desktop_x: 50, desktop_y: 20, desktop_zoom: 1, mobile_x: 50, mobile_y: 20, mobile_zoom: 1 },
          purge_at: null,
        },
        frames: [{ id: 'fa', label: 'Frame A', sort_order: 0, image_url: frameUrlA, transform_settings: { position_x: 26, position_y: 47, scale: 1.2 } }],
      },
      'acara-b': {
        event: {
          id: '22222222-2222-4222-8222-222222222222',
          slug: 'acara-b',
          couple_names: 'Bima & Sari',
          event_date: '2027-01-10',
          welcome_message: 'Acara B',
          cover_image_url: null,
          cover_settings: { desktop_x: 50, desktop_y: 20, desktop_zoom: 1, mobile_x: 50, mobile_y: 20, mobile_zoom: 1 },
          purge_at: null,
        },
        frames: [{ id: 'fb', label: 'Frame B', sort_order: 0, image_url: frameUrlB, transform_settings: { position_x: 72, position_y: 60, scale: 0.9 } }],
      },
    };
    await page.route('**/functions/v1/get-public-gallery', async (route) => {
      const body = route.request().postDataJSON() || {};
      const entry = dataBySlug[body.slug || 'acara-a'];
      if (!entry) return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ...entry, items: [], total_count: 0, has_more: false, urls_expire_at: new Date(Date.now() + 180_000).toISOString() }),
      });
    });

    await page.goto('/e/acara-a', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Kirim kenangan' }).first().click();
    await page.getByRole('button', { name: 'Mulai' }).click();
    await page.getByRole('button', { name: 'Lanjut foto' }).click();
    await page.locator('#photo-file').setInputFiles({ name: 't.png', mimeType: 'image/png', buffer: VALID_FRAME_PNG_B });
    await expect(page.locator('#frame-overlay-preview')).toBeVisible();
    const styleA = await page.locator('#frame-overlay-preview').evaluate((el) => [el.style.left, el.style.top, el.style.transform]);
    expect(styleA[0]).toBe('26%');
    expect(styleA[1]).toBe('47%');
    expect(styleA[2]).toContain('scale(1.2)');

    await page.goto('/e/acara-b', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('nav.nav button[data-go="admin"]')).toBeHidden();
    await expect(page.locator('#mode-badge')).toBeHidden();
    await page.getByRole('button', { name: 'Kirim kenangan' }).first().click();
    await page.getByRole('button', { name: 'Mulai' }).click();
    await page.getByRole('button', { name: 'Lanjut foto' }).click();
    await page.locator('#photo-file').setInputFiles({ name: 't.png', mimeType: 'image/png', buffer: VALID_FRAME_PNG_A });
    await expect(page.locator('#frame-overlay-preview')).toBeVisible();
    const styleB = await page.locator('#frame-overlay-preview').evaluate((el) => [el.style.left, el.style.top, el.style.transform]);
    expect(styleB[0]).toBe('72%');
    expect(styleB[1]).toBe('60%');
    expect(styleB[2]).toContain('scale(0.9)');
    expect(supabaseRequests, 'Tidak boleh ada koneksi ke Supabase asli').toEqual([]);
  });

  test('URL acara (?event=...) menyembunyikan Kelola Album & #mode-badge dan memblokir akses Admin', async ({ page }) => {
    await attachSafetyGuards(page);
    await page.route('**/config.js', (route) =>
      route.fulfill({ status: 200, contentType: 'application/javascript', body: 'window.DIGITALK_CONFIG = {};' }),
    );

    await page.goto('/?event=acara-tamu', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('nav.nav button[data-go="admin"]')).toBeHidden();
    await expect(page.locator('#mode-badge')).toBeHidden();
    await expect(page.locator('nav.nav button[data-go="home"]')).toBeVisible();
    await expect(page.locator('nav.nav button[data-go="album"]')).toBeVisible();
    await expect(page.locator('nav.nav button[data-go="how"]')).toBeVisible();

    // Mencoba memicu navigasi admin melalui event click paksa tetap kembali ke Beranda
    await page.evaluate(() => {
      const btn = document.querySelector('nav.nav button[data-go="admin"]');
      if (btn) {
        btn.disabled = false;
        btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      }
    });
    await expect(page.locator('#view-home')).toHaveClass(/active/);
    await expect(page.locator('#view-admin')).not.toHaveClass(/active/);

    // Pastikan di root URL (/) keduanya tetap tampil normal
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('nav.nav button[data-go="admin"]')).toBeVisible();
    await expect(page.locator('#mode-badge')).toBeVisible();
  });

  test('Mobile Capture memisahkan Foto kenangan & Ucapan menjadi 2 langkah terpisah (wajib foto dulu)', async ({ page }) => {
    await attachSafetyGuards(page);
    await page.route('**/config.js', (route) =>
      route.fulfill({ status: 200, contentType: 'application/javascript', body: 'window.DIGITALK_CONFIG = {};' }),
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/e/acara-mobile', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Kirim kenangan' }).first().click();
    await page.getByRole('button', { name: 'Mulai' }).click();
    await page.getByRole('button', { name: 'Lanjut foto' }).click();

    await expect(page.locator('#capture-step-label')).toHaveText('Langkah 2 dari 3');
    await expect(page.locator('.capture-panel-photo')).toBeVisible();
    await expect(page.locator('.capture-panel-wish')).toBeHidden();

    // Tanpa foto -> wajib ditolak dan tetap di step foto
    await page.locator('#capture-next-wish-btn').click();
    await expect(page.locator('#photo-error')).toBeVisible();
    await expect(page.locator('.capture-panel-photo')).toBeVisible();
    await expect(page.locator('.capture-panel-wish')).toBeHidden();

    // Unggah foto -> Lanjut ucapan -> pindah ke step 3
    await page.locator('#photo-file').setInputFiles({
      name: 'tamu-mobile.png',
      mimeType: 'image/png',
      buffer: VALID_FRAME_PNG_B,
    });
    await expect(page.locator('#raw-photo-preview')).toBeVisible();
    await page.locator('#capture-next-wish-btn').click();

    await expect(page.locator('#capture-step-label')).toHaveText('Langkah 3 dari 3');
    await expect(page.locator('.capture-panel-wish')).toBeVisible();
    await expect(page.locator('.capture-panel-photo')).toBeHidden();

    // Tombol Kembali mengembalikan ke step foto tanpa menghapus foto
    await page.locator('#capture-back-btn').click();
    await expect(page.locator('#capture-step-label')).toHaveText('Langkah 2 dari 3');
    await expect(page.locator('#raw-photo-preview')).toBeVisible();
  });

  test('Phase 2: camera switching (user <-> environment), track cleanup, single-camera hide, dan error handling', async ({ page }) => {
    await attachSafetyGuards(page);
    await page.route('**/config.js', (route) =>
      route.fulfill({ status: 200, contentType: 'application/javascript', body: 'window.DIGITALK_CONFIG = {};' }),
    );
    await page.addInitScript(() => {
      window.__videoStops = 0;
      window.__videoRequests = [];
      window.__cameraError = null;
      window.__cameraCount = 2;

      const makeStream = (facing) => {
        const track = {
          kind: 'video',
          stop: () => { window.__videoStops += 1; },
          getSettings: () => ({ facingMode: facing }),
        };
        const stream = typeof MediaStream === 'function' ? new MediaStream() : {};
        Object.defineProperty(stream, 'getTracks', { value: () => [track] });
        Object.defineProperty(stream, 'getVideoTracks', { value: () => [track] });
        Object.defineProperty(stream, 'getAudioTracks', { value: () => [] });
        return stream;
      };

      const mediaDevices = {
        enumerateDevices: async () =>
          Array.from({ length: window.__cameraCount }, (_, i) => ({
            kind: 'videoinput',
            deviceId: `cam-${i}`,
          })),
        getUserMedia: async (constraints) => {
          if (window.__cameraError) throw window.__cameraError;
          const ideal = constraints?.video?.facingMode?.ideal || 'user';
          window.__videoRequests.push(ideal);
          return makeStream(ideal);
        },
      };
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: mediaDevices,
      });
    });

    await page.goto('/e/acara-cam', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Kirim kenangan' }).first().click();
    await page.getByRole('button', { name: 'Mulai' }).click();
    await page.getByRole('button', { name: 'Lanjut foto' }).click();

    // Open front camera (default)
    await page.locator('#start-camera').click();
    await expect(page.locator('#camera-active-label')).toHaveText('Kamera depan aktif');
    await expect(page.locator('#switch-camera')).toBeVisible();
    await expect(page.locator('#switch-camera')).toHaveText('Kamera belakang');
    await expect(page.locator('#camera-video')).toHaveClass(/mirrored/);

    // Switch to rear camera -> stops old track & removes mirror
    await page.locator('#switch-camera').click();
    await expect(page.locator('#camera-active-label')).toHaveText('Kamera belakang aktif');
    await expect(page.locator('#switch-camera')).toHaveText('Kamera depan');
    await expect(page.locator('#camera-video')).not.toHaveClass(/mirrored/);
    const statsAfterSwitch = await page.evaluate(() => ({
      stops: window.__videoStops,
      requests: window.__videoRequests,
    }));
    expect(statsAfterSwitch.stops).toBeGreaterThanOrEqual(1);
    expect(statsAfterSwitch.requests).toEqual(['user', 'environment']);

    // Leaving Capture stops active camera tracks
    await page.locator('nav.nav button[data-go="home"]').click();
    const stopsAfterLeave = await page.evaluate(() => window.__videoStops);
    expect(stopsAfterLeave).toBeGreaterThanOrEqual(2);

    // Single camera hides switch button
    await page.evaluate(() => { window.__cameraCount = 1; });
    await page.getByRole('button', { name: 'Kirim kenangan' }).first().click();
    await page.getByRole('button', { name: 'Mulai' }).click();
    await page.getByRole('button', { name: 'Lanjut foto' }).click();
    await page.locator('#start-camera').click();
    await expect(page.locator('#camera-active-label')).toBeVisible();
    await expect(page.locator('#switch-camera')).toBeHidden();

    // Permission denied displays friendly Indonesian error
    await page.evaluate(() => {
      window.__cameraError = Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' });
    });
    await page.locator('#start-camera').click();
    await expect(page.locator('#photo-error')).toContainText(/Izin kamera ditolak/i);
  });
});
