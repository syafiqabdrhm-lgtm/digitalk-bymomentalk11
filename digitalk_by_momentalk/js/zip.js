(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.DigitalkZip = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  /**
   * Pembuat arsip ZIP murni di browser (metode STORE tanpa kompresi tambahan)
   * agar tamu & pasangan bisa mengunduh 1 album foto sekaligus tanpa dependensi luar.
   */
  const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) {
        c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      }
      table[i] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function writeU16LE(view, offset, val) {
    view.setUint16(offset, val & 0xffff, true);
  }

  function writeU32LE(view, offset, val) {
    view.setUint32(offset, val >>> 0, true);
  }

  function sanitizeZipFilename(name, fallback = 'foto.jpg') {
    const cleaned = String(name || '')
      .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
      .replace(/\s+/g, ' ')
      .trim();
    return cleaned || fallback;
  }

  function buildZipBytes(entries) {
    const encoder = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (const entry of entries) {
      const nameBytes = encoder.encode(sanitizeZipFilename(entry.name));
      const data = entry.data instanceof Uint8Array ? entry.data : new Uint8Array(entry.data);
      const crc = crc32(data);
      const size = data.length;

      const localHeader = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(localHeader.buffer);
      writeU32LE(lv, 0, 0x04034b50);
      writeU16LE(lv, 4, 20);
      writeU16LE(lv, 6, 0x0800);
      writeU16LE(lv, 8, 0);
      writeU16LE(lv, 10, 0);
      writeU16LE(lv, 12, 0);
      writeU32LE(lv, 14, crc);
      writeU32LE(lv, 18, size);
      writeU32LE(lv, 22, size);
      writeU16LE(lv, 26, nameBytes.length);
      writeU16LE(lv, 28, 0);
      localHeader.set(nameBytes, 30);

      localParts.push(localHeader, data);

      const centralHeader = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(centralHeader.buffer);
      writeU32LE(cv, 0, 0x02014b50);
      writeU16LE(cv, 4, 20);
      writeU16LE(cv, 6, 20);
      writeU16LE(cv, 8, 0x0800);
      writeU16LE(cv, 10, 0);
      writeU16LE(cv, 12, 0);
      writeU16LE(cv, 14, 0);
      writeU32LE(cv, 16, crc);
      writeU32LE(cv, 20, size);
      writeU32LE(cv, 24, size);
      writeU16LE(cv, 28, nameBytes.length);
      writeU16LE(cv, 30, 0);
      writeU16LE(cv, 32, 0);
      writeU16LE(cv, 34, 0);
      writeU16LE(cv, 36, 0);
      writeU32LE(cv, 38, 0);
      writeU32LE(cv, 42, offset);
      centralHeader.set(nameBytes, 46);

      centralParts.push(centralHeader);
      offset += localHeader.length + size;
    }

    let centralSize = 0;
    for (const part of centralParts) centralSize += part.length;

    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    writeU32LE(ev, 0, 0x06054b50);
    writeU16LE(ev, 4, 0);
    writeU16LE(ev, 6, 0);
    writeU16LE(ev, 8, entries.length);
    writeU16LE(ev, 10, entries.length);
    writeU32LE(ev, 12, centralSize);
    writeU32LE(ev, 16, offset);
    writeU16LE(ev, 20, 0);

    const totalSize = offset + centralSize + eocd.length;
    const output = new Uint8Array(totalSize);
    let cursor = 0;
    for (const part of localParts) {
      output.set(part, cursor);
      cursor += part.length;
    }
    for (const part of centralParts) {
      output.set(part, cursor);
      cursor += part.length;
    }
    output.set(eocd, cursor);
    return output;
  }

  return { crc32, sanitizeZipFilename, buildZipBytes };
});
