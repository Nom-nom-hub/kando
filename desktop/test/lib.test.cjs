'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  CLOUD_PARTITION,
  CLOUD_URL,
  MODE_LABELS,
  WINDOW_DEFAULTS,
  buildDesktopAuthUrl,
  buildSidecarArgs,
  buildSidecarEnv,
  isCloudUrl,
  loginItemOptions,
  pickFreePort,
  portIsFree,
  readDesktopMode,
  resolveDataDir,
  resolveModeFile,
  resolveSidecarPath,
  windowCloseAction,
  writeDesktopMode,
} = require('../lib.cjs');

test('data folder is %APPDATA%\\Kando on Windows', () => {
  assert.equal(
    resolveDataDir({
      platform: 'win32',
      env: { APPDATA: 'C:\\Users\\Ada\\AppData\\Roaming' },
      home: 'C:\\Users\\Ada',
    }),
    'C:\\Users\\Ada\\AppData\\Roaming\\Kando',
  );
  assert.equal(
    resolveDataDir({
      platform: 'win32',
      env: {},
      home: 'C:\\Users\\Ada',
    }),
    'C:\\Users\\Ada\\AppData\\Roaming\\Kando',
  );
});

test('data folder on Linux follows XDG and stays outside the repo', () => {
  assert.equal(
    resolveDataDir({ platform: 'linux', env: { XDG_CONFIG_HOME: '/tmp/config' }, home: '/home/ada' }),
    '/tmp/config/Kando',
  );
  assert.equal(
    resolveDataDir({ platform: 'linux', env: {}, home: '/home/ada' }),
    '/home/ada/.config/Kando',
  );
});

test('sidecar picks a free loopback port and never 8080', async () => {
  const port = await pickFreePort({ exclude: [8080] });
  assert.ok(port > 0 && port <= 65535);
  assert.notEqual(port, 8080);
  assert.equal(await portIsFree(port), true);
});

test('sidecar args bind loopback with the chosen port and data folder', () => {
  assert.deepEqual(buildSidecarArgs({ port: 45123, dataDir: 'C:\\Users\\Ada\\AppData\\Roaming\\Kando' }), [
    'serve',
    '--port',
    '45123',
    '--bind',
    '127.0.0.1',
    '--data-dir',
    'C:\\Users\\Ada\\AppData\\Roaming\\Kando',
  ]);
  const env = buildSidecarEnv({ baseEnv: { PATH: '/bin' }, token: 'secret' });
  assert.equal(env.KANDO_DESKTOP, '1');
  assert.equal(env.KANDO_DESKTOP_TOKEN, 'secret');
  assert.equal(env.KANDO_BIND, '127.0.0.1');
  assert.equal(env.PATH, '/bin');
  assert.equal(
    buildDesktopAuthUrl({ port: 45123, token: 'a b' }),
    'http://127.0.0.1:45123/__kando_desktop/auth?token=a%20b',
  );
});

test('packaged sidecar path sits in resources, source path in server/', () => {
  assert.equal(
    resolveSidecarPath({
      app: { isPackaged: true },
      platform: 'win32',
      resourcesPath: 'C:\\Program Files\\Kando\\resources',
      env: {},
    }),
    'C:\\Program Files\\Kando\\resources\\server\\kando.exe',
  );
  assert.equal(
    resolveSidecarPath({ app: { isPackaged: false }, platform: 'win32', rootDir: 'C:\\src\\kando', env: {} }),
    'C:\\src\\kando\\server\\kando.exe',
  );
  assert.equal(
    resolveSidecarPath({ app: { isPackaged: true }, platform: 'win32', env: { KANDO_SERVER_BIN: 'D:\\kando.exe' } }),
    'D:\\kando.exe',
  );
});

test('window close hides to the tray, and Quit exits cleanly', () => {
  assert.equal(windowCloseAction({ trayAvailable: true, isQuitting: false }), 'hide');
  assert.equal(windowCloseAction({ trayAvailable: true, isQuitting: true }), 'quit');
  assert.equal(windowCloseAction({ trayAvailable: false, isQuitting: false }), 'quit');
  assert.equal(WINDOW_DEFAULTS.title, undefined);
  assert.ok(WINDOW_DEFAULTS.minWidth < WINDOW_DEFAULTS.width);
  assert.ok(WINDOW_DEFAULTS.minHeight < WINDOW_DEFAULTS.height);
});

test('cloud mode uses the hosted URL and a persistent session partition', () => {
  assert.equal(CLOUD_URL, 'https://app.kando.here');
  assert.equal(CLOUD_PARTITION, 'persist:kando-cloud');
  assert.ok(CLOUD_PARTITION.startsWith('persist:'));
  assert.equal(isCloudUrl('https://app.kando.here'), true);
  assert.equal(isCloudUrl('https://app.kando.here/boards/1'), true);
  assert.equal(isCloudUrl('https://app.kando.here.example.test/'), false);
  assert.equal(isCloudUrl('http://app.kando.here/'), false);
  assert.equal(isCloudUrl('not a url'), false);
});

test('tray mode labels match local and cloud choices', () => {
  assert.equal(MODE_LABELS.local, 'Use this PC (local)');
  assert.equal(MODE_LABELS.cloud, 'Sign in to Kando cloud');
});

test('desktop mode is remembered across launches', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kando-mode-test-'));
  try {
    const file = resolveModeFile({ userData: dir });
    assert.equal(file, path.join(dir, 'desktop-mode.json'));
    assert.equal(readDesktopMode(file), null);
    writeDesktopMode(file, 'local');
    assert.equal(readDesktopMode(file), 'local');
    writeDesktopMode(file, 'cloud');
    assert.equal(readDesktopMode(file), 'cloud');
    fs.writeFileSync(file, '{broken');
    assert.equal(readDesktopMode(file), null);
    fs.writeFileSync(file, JSON.stringify({ mode: 'other' }));
    assert.equal(readDesktopMode(file), null);
    assert.throws(() => writeDesktopMode(file, 'other'), /Unknown desktop mode/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('start screen offers local and cloud, and offline screen has retry', () => {
  const start = fs.readFileSync(path.join(__dirname, '..', 'start.html'), 'utf8');
  assert.match(start, /data-screen="start"/);
  assert.match(start, /Use Kando on this PC/);
  assert.match(start, /Keep your boards on this PC, with no account\./);
  assert.match(start, /Sign in to Kando cloud/);
  assert.match(start, /Open your kando\.here account and hosted workspaces\./);
  assert.match(start, /id="choose-local"/);
  assert.match(start, /id="choose-cloud"/);

  const offline = fs.readFileSync(path.join(__dirname, '..', 'offline.html'), 'utf8');
  assert.match(offline, /data-screen="offline"/);
  assert.match(offline, /You're offline/);
  assert.match(offline, /Kando cloud needs an internet connection/);
  assert.match(offline, /id="retry-cloud"/);
  assert.match(offline, />Retry</);
});

test('start on sign-in uses the packaged executable', () => {
  assert.deepEqual(
    loginItemOptions({
      enabled: true,
      platform: 'win32',
      execPath: 'C:\\Users\\Ada\\AppData\\Local\\Programs\\Kando\\Kando.exe',
      appPath: 'C:\\Users\\Ada\\AppData\\Local\\Programs\\Kando\\resources\\app.asar',
      isPackaged: true,
    }),
    { openAtLogin: true, path: 'C:\\Users\\Ada\\AppData\\Local\\Programs\\Kando\\Kando.exe' },
  );
  assert.deepEqual(
    loginItemOptions({
      enabled: false,
      platform: 'win32',
      execPath: 'C:\\electron\\electron.exe',
      appPath: 'C:\\src\\kando\\desktop',
      isPackaged: false,
    }),
    { openAtLogin: false, path: 'C:\\electron\\electron.exe', args: ['C:\\src\\kando\\desktop'] },
  );
});
