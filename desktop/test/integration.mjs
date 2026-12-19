// Real sidecar smoke test used on Linux here and on windows-latest in CI.
// Starts the built Go server with the desktop flag, signs in through the
// desktop auth route, checks the update notice data, and stops it cleanly.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { Sidecar, buildDesktopAuthUrl, pickFreePort } = require('../lib.cjs');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const binary = path.resolve(process.argv[2] ?? path.join(ROOT, 'server', 'kando'));
const dataDir = mkdtempSync(path.join(tmpdir(), 'kando-desktop-integration-'));

const feedServer = createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/updates.json') {
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
    res.end(readFileSync(path.join(ROOT, 'e2e', 'fixtures', 'updates.json')));
    return;
  }
  res.writeHead(404);
  res.end('not found');
});
await new Promise((resolve) => feedServer.listen(0, '127.0.0.1', resolve));
const feedPort = feedServer.address().port;

const port = await pickFreePort({ exclude: [8080] });
const token = 'integration-desktop-token';
const sidecar = new Sidecar({
  binaryPath: binary,
  dataDir,
  port,
  token,
  env: {
    ...process.env,
    KANDO_UPDATE_FEED: `http://127.0.0.1:${feedPort}/updates.json`,
  },
  log: () => {},
});

let exitCode = 0;
try {
  const health = await sidecar.start();
  assert.equal(health.ok, true, 'health should be ok');
  assert.notEqual(port, 8080);
  console.log(`sidecar healthy on 127.0.0.1:${port} (version ${health.version})`);

  // Desktop auth route sets the session cookie and redirects to the app.
  const authResponse = await fetch(buildDesktopAuthUrl({ port, token }), { redirect: 'manual' });
  assert.equal(authResponse.status, 302);
  const rawCookies =
    typeof authResponse.headers.getSetCookie === 'function'
      ? authResponse.headers.getSetCookie()
      : [authResponse.headers.get('set-cookie')].filter(Boolean);
  const cookie = rawCookies.map((value) => value.split(';')[0]).join('; ');
  assert.match(cookie, /kando_session=/);

  const api = async (route, options = {}) => {
    const response = await fetch(`http://127.0.0.1:${port}${route}`, {
      ...options,
      headers: { cookie, ...(options.headers ?? {}) },
    });
    const text = await response.text();
    return { status: response.status, text, json: text ? JSON.parse(text) : null };
  };

  const setup = await api('/api/setup');
  assert.equal(setup.status, 200);
  assert.equal(setup.json.setupComplete, true);
  assert.equal(setup.json.authenticated, true);
  assert.equal(setup.json.isAdmin, true);
  assert.equal(setup.json.serverName, 'Kando');

  const me = await api('/api/auth/me');
  assert.equal(me.json.authenticated, true);
  assert.equal(me.json.role, 'Admin');

  const html = await fetch(`http://127.0.0.1:${port}/`, { headers: { cookie } }).then((r) => r.text());
  assert.match(html, /__KANDO_TEAM__=true/);
  assert.match(html, /__KANDO_DESKTOP__=true/);

  // Existing update feed check powers the in-app update notice for the desktop Admin.
  const checked = await api('/api/admin/updates/check', { method: 'POST' });
  assert.equal(checked.status, 200);
  assert.equal(checked.json.available, true, 'fixture update should be announced');
  assert.equal(checked.json.latest.version, '9.9.9');
  console.log('update notice data available:', checked.json.latest.version);

  // Clean shutdown through the desktop route closes the sidecar with exit 0.
  const stopped = await api('/__kando_desktop/shutdown', {
    method: 'POST',
    headers: { 'X-Kando-Desktop-Token': token },
  });
  assert.equal(stopped.status, 200);
  await Promise.race([
    sidecar.exitPromise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('sidecar did not exit cleanly')), 8000)),
  ]);
  assert.equal(sidecar.exitCode, 0, 'sidecar should exit with code 0');

  // Data landed in the requested data folder.
  const files = readdirSync(dataDir);
  assert.ok(
    files.some((name) => name.endsWith('.db') || name.endsWith('.sqlite') || name.endsWith('.sqlite3')),
    `expected a database in ${dataDir}, got ${files.join(', ')}`,
  );
  console.log('desktop sidecar integration OK');
} catch (error) {
  exitCode = 1;
  console.error(error);
  await sidecar.stop().catch(() => {});
} finally {
  await new Promise((resolve) => feedServer.close(resolve));
  rmSync(dataDir, { recursive: true, force: true });
}
process.exit(exitCode);
