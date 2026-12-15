// Tiny static file server for the game client (no dependencies).
//
// It also builds /content/manifest.json on every request by scanning the
// content folders, so a contributor only has to add a folder to get their
// building, character, scene or vehicle into the game.

import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const CONTENT_KINDS = ['characters', 'buildings', 'scenes', 'vehicles', 'npcs'];

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
};

async function buildManifest() {
  const manifest = {};
  for (const kind of CONTENT_KINDS) {
    manifest[kind] = [];
    const dir = path.join(ROOT, 'content', kind);
    let entries = [];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name.startsWith('_')) continue;
      try {
        await fs.access(path.join(dir, entry.name, 'index.js'));
        manifest[kind].push(`content/${kind}/${entry.name}/index.js`);
      } catch {
        // folder without index.js: ignore
      }
    }
    manifest[kind].sort();
  }
  return manifest;
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    let rel = decodeURIComponent(url.pathname);

    if (rel === '/content/manifest.json') {
      res.writeHead(200, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(await buildManifest(), null, 2));
      return;
    }

    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.normalize(path.join(ROOT, rel));
    const inside = file.startsWith(ROOT + path.sep);
    const hidden = path.relative(ROOT, file).split(path.sep).some((p) => p.startsWith('.') || p === 'node_modules');
    if (!inside || hidden) {
      res.writeHead(404).end('Not found');
      return;
    }

    const data = await fs.readFile(file);
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  } catch {
    res.writeHead(404).end('Not found');
  }
});

server.listen(PORT, () => {
  console.log(`Vibe World client running at http://localhost:${PORT}`);
});
