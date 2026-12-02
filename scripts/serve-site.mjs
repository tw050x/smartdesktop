// Builds the family's website and serves it at http://127.0.0.1:8770 for looking at it locally,
// building it again whenever something in site/src changes (reload the page to see it).
import { createReadStream, statSync, watch } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUILD, buildSite } from './build-site.mjs';

const PORT = Number(process.env.PORT) || 8770;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.pdf': 'application/pdf', '.woff2': 'font/woff2', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json', '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
};

buildSite();
let timer = null;
watch(path.join(path.dirname(fileURLToPath(import.meta.url)), '../site/src'), { recursive: true }, () => {
  clearTimeout(timer);
  timer = setTimeout(() => buildSite(), 100);
});

createServer((req, res) => {
  const url = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  let file = path.join(BUILD, url);
  if (!file.startsWith(BUILD)) return res.writeHead(403).end();
  try {
    if (statSync(file).isDirectory()) file = path.join(file, 'index.html');
    statSync(file);
  } catch {
    return res.writeHead(404).end('Not found');
  }
  // Never cached, so a reload always shows the latest build.
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
  createReadStream(file).pipe(res);
}).listen(PORT, '127.0.0.1', () => console.log(`The site is at http://127.0.0.1:${PORT}`));
