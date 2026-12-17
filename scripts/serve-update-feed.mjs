// Serves a local update feed JSON file for Playwright tests and screenshots.
// Usage: node scripts/serve-update-feed.mjs <feed-file> <port>
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const file = resolve(process.argv[2] ?? 'docs/updates.json');
const port = Number(process.argv[3] ?? '18888');

const server = createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/updates.json') {
    try {
      const data = await readFile(file);
      res.writeHead(200, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      });
      res.end(data);
    } catch {
      res.writeHead(500, { 'content-type': 'text/plain' });
      res.end('Feed file not found.');
    }
    return;
  }
  res.writeHead(404, { 'content-type': 'text/plain' });
  res.end('Not found.');
});

server.listen(port, '127.0.0.1', () => {
  console.log(`Update feed test server: http://127.0.0.1:${port}/updates.json (${file})`);
});
