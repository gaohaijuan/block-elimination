import http from 'node:http';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { buildAll } from './build.mjs';

const dir = fileURLToPath(new URL('../dist/web/', import.meta.url));
const types = { '.js': 'text/javascript', '.html': 'text/html', '.png': 'image/png', '.json': 'application/json' };
await buildAll(true);
const port = Number(process.env.PORT || 4173);
http.createServer(async (req, res) => {
  const name = new URL(req.url, 'http://x').pathname.slice(1) || 'index.html';
  const full = path.resolve(dir, name);
  if (!full.startsWith(dir)) return res.writeHead(403).end();
  let body;
  try { body = await readFile(full); } catch { return res.writeHead(404).end(); }
  res.writeHead(200, { 'Content-Type': types[path.extname(full)] || 'application/octet-stream', 'Cache-Control': 'no-store' }).end(body);
}).listen(port, '127.0.0.1');
console.log(`试玩: http://127.0.0.1:${port}`);
