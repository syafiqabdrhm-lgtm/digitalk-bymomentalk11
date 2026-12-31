import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..', '..', 'digitalk_by_momentalk');
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function resolveFilePath(urlPathname) {
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(urlPathname);
  } catch {
    return null;
  }

  // Sesuai rewrite vercel.json: /e/:slug dan /e/:slug/ -> /index.html
  if (decodedPath === '/' || /^\/e\/[^/]+\/?$/.test(decodedPath)) {
    return path.join(ROOT_DIR, 'index.html');
  }

  const relativePath = decodedPath.replace(/^\/+/, '');
  const fullPath = path.resolve(ROOT_DIR, relativePath);
  const rootPrefix = path.resolve(ROOT_DIR) + path.sep;
  if (fullPath !== path.resolve(ROOT_DIR) && !fullPath.startsWith(rootPrefix)) {
    return null;
  }
  return fullPath;
}

function handleRequest(req, res) {
  const method = req.method || 'GET';
  if (method !== 'GET' && method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
    return;
  }

  const reqUrl = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
  const filePath = resolveFilePath(reqUrl.pathname);
  if (!filePath) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Content-Length': stats.size,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-cache',
    });

    if (method === 'HEAD') {
      res.end();
      return;
    }

    fs.createReadStream(filePath)
      .on('error', () => {
        if (!res.headersSent) {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        }
        res.end('Internal Server Error');
      })
      .pipe(res);
  });
}

const ipv4Server = http.createServer(handleRequest);
ipv4Server.listen(PORT, HOST, () => {
  console.log(`Playwright static server listening on http://${HOST}:${PORT}`);
});

if (HOST === '127.0.0.1') {
  const ipv6Server = http.createServer(handleRequest);
  ipv6Server.on('error', () => {
    // Abaikan jika IPv6 loopback tidak tersedia
  });
  ipv6Server.listen(PORT, '::1');
}
