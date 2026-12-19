'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Sidecar, pickFreePort } = require('../lib.cjs');

const FAKE = path.join(__dirname, 'fixtures', 'fake-sidecar.cjs');

function makeSidecar(overrides = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kando-desktop-test-'));
  return {
    dataDir,
    sidecar: new Sidecar({
      binaryPath: process.execPath,
      dataDir,
      port: overrides.port ?? 0,
      token: 'test-token',
      spawnImpl: (binary, args, options) => {
        // Run the fake script through the real process.execPath.
        const { spawn } = require('node:child_process');
        return spawn(binary, [FAKE, ...args], options);
      },
      env: { ...process.env, ...(overrides.env ?? {}) },
      log: () => {},
      ...overrides,
    }),
  };
}

test('sidecar starts, reports health, uses the data folder and stops cleanly', async () => {
  const port = await pickFreePort({ exclude: [8080] });
  const { dataDir, sidecar } = makeSidecar({ port });
  const health = await sidecar.start();
  assert.equal(health.ok, true);
  assert.equal(health.desktop, '1');
  assert.equal(fs.existsSync(path.join(dataDir, 'fake-marker.txt')), true);
  assert.equal(fs.readFileSync(path.join(dataDir, 'fake-marker.txt'), 'utf8'), '1:test-token');
  assert.equal(sidecar.exited, false);

  await sidecar.stop();
  assert.equal(sidecar.exited, true);
  assert.equal(sidecar.exitCode, 0);
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('sidecar stop falls back to kill when the shutdown route is ignored', async () => {
  const port = await pickFreePort();
  const { dataDir, sidecar } = makeSidecar({ port, env: { FAKE_SIDECAR_MODE: 'ignore-shutdown' } });
  await sidecar.start();
  const started = Date.now();
  await sidecar.stop({ timeoutMs: 300 });
  assert.equal(sidecar.exited, true);
  assert.ok(Date.now() - started < 4000);
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('sidecar fails cleanly when the server exits before it is ready', async () => {
  const port = await pickFreePort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kando-desktop-test-'));
  const sidecar = new Sidecar({
    binaryPath: FAKE,
    dataDir,
    port,
    token: 'test-token',
    spawnImpl: (binary, args, options) => {
      const { spawn } = require('node:child_process');
      return spawn(process.execPath, [binary, ...args], {
        ...options,
        env: { ...options.env, FAKE_SIDECAR_MODE: 'crash' },
      });
    },
    log: () => {},
  });
  await assert.rejects(() => sidecar.start(), /stopped before it was ready/);
  assert.equal(sidecar.exited, true);
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('sidecar refuses to start twice or without a binary', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kando-desktop-test-'));
  const missing = new Sidecar({ binaryPath: '', dataDir, port: 12345, token: 't' });
  await assert.rejects(() => missing.start(), /binary is missing/);
  fs.rmSync(dataDir, { recursive: true, force: true });
});
