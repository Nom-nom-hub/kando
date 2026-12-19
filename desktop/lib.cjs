// Pure helpers shared by the Kando desktop shell and its tests. Nothing in this
// file touches Electron, so the logic runs on Linux and Windows alike.
'use strict';

const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const APP_NAME = 'Kando';
const CLOUD_URL = 'https://app.kando.here';
const CLOUD_PARTITION = 'persist:kando-cloud';
const DESKTOP_MODES = ['local', 'cloud'];
const MODE_FILE = 'desktop-mode.json';
const MODE_LABELS = {
  local: 'Use this PC (local)',
  cloud: 'Sign in to Kando cloud',
};
const WINDOW_DEFAULTS = {
  width: 1280,
  height: 820,
  minWidth: 960,
  minHeight: 640,
  backgroundColor: '#F8F4EC',
};
const DEFAULT_PORT = 8080;

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Data lives in %APPDATA%\Kando on Windows. The other platforms are only used
// for development and tests.
function resolveDataDir(options = {}) {
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  const home = options.home ?? os.homedir();
  const join = platform === 'win32' ? path.win32.join : path.posix.join;
  if (platform === 'win32') {
    const appData = env.APPDATA || join(home, 'AppData', 'Roaming');
    return join(appData, APP_NAME);
  }
  if (platform === 'darwin') {
    return join(home, 'Library', 'Application Support', APP_NAME);
  }
  const configHome = env.XDG_CONFIG_HOME || join(home, '.config');
  return join(configHome, APP_NAME);
}

// The desktop shell remembers whether the user chose local or cloud. The file
// lives in Electron's userData folder so it survives app restarts, start on
// sign-in and installer updates.
function resolveModeFile(options = {}) {
  const userData = options.userData;
  if (!userData) throw new Error('The desktop user data folder is missing.');
  const platform = options.platform ?? process.platform;
  const join = platform === 'win32' ? path.win32.join : path.posix.join;
  return join(userData, MODE_FILE);
}

function readDesktopMode(file) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return DESKTOP_MODES.includes(data?.mode) ? data.mode : null;
  } catch {
    return null;
  }
}

function writeDesktopMode(file, mode) {
  if (!DESKTOP_MODES.includes(mode)) throw new Error(`Unknown desktop mode: ${mode}`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify({ mode }, null, 2)}\n`);
  return mode;
}

function isCloudUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.origin === new URL(CLOUD_URL).origin;
  } catch {
    return false;
  }
}

function portIsFree(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const probe = net.createServer();
    probe.once('error', () => resolve(false));
    probe.once('listening', () => {
      probe.close(() => resolve(true));
    });
    probe.listen(port, host);
  });
}

// Ask the OS for a free loopback port and never return 8080, so the desktop
// app can sit next to a self-hosted server on the usual port.
function pickFreePort(options = {}) {
  const host = options.host ?? '127.0.0.1';
  const exclude = new Set(options.exclude ?? [DEFAULT_PORT]);
  const attempts = options.attempts ?? 8;
  return new Promise((resolve, reject) => {
    let tries = 0;
    const attempt = () => {
      tries += 1;
      const server = net.createServer();
      server.unref();
      server.once('error', (error) => {
        if (tries >= attempts) reject(error);
        else attempt();
      });
      server.listen(0, host, () => {
        const address = server.address();
        const port = typeof address === 'object' && address ? address.port : 0;
        server.close(() => {
          if (!port || exclude.has(port)) {
            if (tries >= attempts) reject(new Error('Could not find a free port for Kando.'));
            else attempt();
            return;
          }
          resolve(port);
        });
      });
    };
    attempt();
  });
}

function sidecarBinaryName(platform = process.platform) {
  return platform === 'win32' ? 'kando.exe' : 'kando';
}

// Packaged builds ship the server as an extra resource; source checkouts use
// the freshly built server binary.
function resolveSidecarPath(options = {}) {
  const env = options.env ?? process.env;
  const app = options.app;
  const platform = options.platform ?? process.platform;
  const name = sidecarBinaryName(platform);
  const join = platform === 'win32' ? path.win32.join : path.posix.join;
  if (env.KANDO_SERVER_BIN) return env.KANDO_SERVER_BIN;
  if (app && app.isPackaged) {
    const resources = options.resourcesPath ?? process.resourcesPath;
    return join(resources, 'server', name);
  }
  const root = options.rootDir ?? path.resolve(__dirname, '..');
  return join(root, 'server', name);
}

function buildSidecarArgs({ port, dataDir }) {
  return ['serve', '--port', String(port), '--bind', '127.0.0.1', '--data-dir', dataDir];
}

function buildDesktopAuthUrl({ port, token }) {
  return `http://127.0.0.1:${port}/__kando_desktop/auth?token=${encodeURIComponent(token)}`;
}

function buildHealthUrl({ port }) {
  return `http://127.0.0.1:${port}/api/health`;
}

function buildSidecarEnv({ baseEnv = process.env, token }) {
  return {
    ...baseEnv,
    KANDO_DESKTOP: '1',
    KANDO_DESKTOP_TOKEN: token,
    KANDO_BIND: '127.0.0.1',
  };
}

// A window close either quits the app or hides it to the tray while the tray
// is available. Quit from the tray always sets isQuitting first.
function windowCloseAction({ trayAvailable, isQuitting }) {
  if (isQuitting) return 'quit';
  if (trayAvailable) return 'hide';
  return 'quit';
}

function loginItemOptions({ enabled, platform = process.platform, execPath, appPath, isPackaged = true }) {
  if (platform === 'win32') {
    if (isPackaged) return { openAtLogin: Boolean(enabled), path: execPath };
    return { openAtLogin: Boolean(enabled), path: execPath, args: [appPath] };
  }
  if (platform === 'darwin') {
    return { openAtLogin: Boolean(enabled) };
  }
  return {
    openAtLogin: Boolean(enabled),
    path: execPath,
    args: isPackaged ? [] : [appPath],
  };
}

async function waitForHealth(options = {}) {
  const url = options.url;
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 30_000;
  const intervalMs = options.intervalMs ?? 150;
  const isExited = options.isExited ?? (() => false);
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    if (isExited()) {
      throw new Error('The Kando server stopped before it was ready.');
    }
    try {
      const response = await fetchImpl(url, { signal: AbortSignal.timeout(1500) });
      if (response.ok) {
        const info = await response.json();
        if (info && info.ok) return info;
      }
    } catch (error) {
      lastError = error;
    }
    await delay(intervalMs);
  }
  throw new Error(
    `The Kando server did not answer on ${url}${lastError ? ` (${lastError.message})` : ''}.`,
  );
}

class Sidecar {
  constructor(options = {}) {
    this.binaryPath = options.binaryPath;
    this.dataDir = options.dataDir;
    this.port = options.port;
    this.token = options.token;
    this.env = options.env ?? process.env;
    this.spawnImpl = options.spawnImpl ?? spawn;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.log = options.log ?? ((line) => console.log(`[kando] ${line}`));
    this.child = null;
    this.exited = false;
    this.exitCode = null;
    this.exitPromise = null;
  }

  async start() {
    if (this.child) throw new Error('The Kando server is already running.');
    if (!this.binaryPath) throw new Error('The Kando server binary is missing.');
    if (!this.dataDir) throw new Error('The Kando data folder is missing.');
    if (!this.port) throw new Error('The Kando server port is missing.');

    const args = buildSidecarArgs({ port: this.port, dataDir: this.dataDir });
    this.exited = false;
    this.exitCode = null;
    const child = this.spawnImpl(this.binaryPath, args, {
      env: buildSidecarEnv({ baseEnv: this.env, token: this.token }),
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    this.child = child;
    this.exitPromise = new Promise((resolve) => {
      child.once('exit', (code, signal) => {
        this.exited = true;
        this.exitCode = code;
        resolve({ code, signal });
      });
    });
    child.once('error', (error) => {
      this.exited = true;
      this.exitError = error;
    });
    const pipe = (stream, label) => {
      if (!stream) return;
      stream.setEncoding('utf8');
      let buffer = '';
      stream.on('data', (chunk) => {
        buffer += chunk;
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? '';
        for (const line of lines) if (line.trim()) this.log(`${label}: ${line}`);
      });
    };
    pipe(child.stdout, 'server');
    pipe(child.stderr, 'server');

    try {
      const health = await waitForHealth({
        url: buildHealthUrl({ port: this.port }),
        fetchImpl: this.fetchImpl,
        isExited: () => this.exited,
      });
      if (this.exitError) throw this.exitError;
      return health;
    } catch (error) {
      await this.stop();
      throw error;
    }
  }

  async stop(options = {}) {
    const child = this.child;
    if (!child) return;
    if (this.exited) {
      this.child = null;
      return;
    }
    const timeoutMs = options.timeoutMs ?? 4000;
    // Ask the server to close its database and exit cleanly.
    try {
      await this.fetchImpl(`http://127.0.0.1:${this.port}/__kando_desktop/shutdown`, {
        method: 'POST',
        headers: { 'X-Kando-Desktop-Token': this.token },
        signal: AbortSignal.timeout(1500),
      });
    } catch {
      // The server may already be stopping; fall through to the wait/kill.
    }
    await Promise.race([this.exitPromise, delay(timeoutMs)]);
    if (!this.exited) {
      try {
        child.kill('SIGTERM');
      } catch {
        // Process already gone.
      }
      await Promise.race([this.exitPromise, delay(1500)]);
    }
    if (!this.exited) {
      try {
        child.kill('SIGKILL');
      } catch {
        // Process already gone.
      }
      await Promise.race([this.exitPromise, delay(1000)]);
    }
    this.child = null;
  }
}

module.exports = {
  APP_NAME,
  CLOUD_PARTITION,
  CLOUD_URL,
  DEFAULT_PORT,
  DESKTOP_MODES,
  MODE_FILE,
  MODE_LABELS,
  WINDOW_DEFAULTS,
  Sidecar,
  buildDesktopAuthUrl,
  buildHealthUrl,
  buildSidecarArgs,
  buildSidecarEnv,
  delay,
  isCloudUrl,
  loginItemOptions,
  pickFreePort,
  portIsFree,
  readDesktopMode,
  resolveDataDir,
  resolveModeFile,
  resolveSidecarPath,
  sidecarBinaryName,
  waitForHealth,
  windowCloseAction,
  writeDesktopMode,
};
