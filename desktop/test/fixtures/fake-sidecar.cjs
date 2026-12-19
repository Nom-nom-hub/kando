// Tiny fake Kando sidecar for the desktop logic tests: answers /api/health and
// exits on the authenticated shutdown call or on SIGTERM.
'use strict';

const http = require('node:http');
const fs = require('node:fs');

const args = process.argv.slice(2);
const port = Number(args[args.indexOf('--port') + 1]);
const dataDir = args[args.indexOf('--data-dir') + 1];
const token = process.env.KANDO_DESKTOP_TOKEN;
const mode = process.env.FAKE_SIDECAR_MODE || 'ok';

if (mode === 'crash') {
  console.error('fake sidecar crashed on purpose');
  process.exit(7);
}

fs.mkdirSync(dataDir, { recursive: true });
fs.writeFileSync(`${dataDir}/fake-marker.txt`, `${process.env.KANDO_DESKTOP}:${token}`);

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/api/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, version: 'test', desktop: process.env.KANDO_DESKTOP }));
    return;
  }
  if (req.method === 'POST' && req.url === '/__kando_desktop/shutdown') {
    if (req.headers['x-kando-desktop-token'] !== token) {
      res.writeHead(403, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'bad token' }));
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
    if (mode !== 'ignore-shutdown') {
      setTimeout(() => process.exit(0), 20);
    }
    return;
  }
  res.writeHead(404);
  res.end('not found');
});

server.listen(port, '127.0.0.1');
process.on('SIGTERM', () => process.exit(0));
