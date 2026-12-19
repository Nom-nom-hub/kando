// Pure helpers shared by the Kando desktop shell and its tests. Nothing in this
// file touches Electron, so the logic runs on Linux and Windows alike.
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');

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
const DEFAULT_UPDATE_FEED_URL = 'https://kando.here/updates.json';
const GITHUB_LATEST_RELEASE_URL = 'https://api.github.com/repos/Nom-nom-hub/kando/releases/latest';
const DESKTOP_UPDATE_INTERVAL_MS = 6 * 60 * 60 * 1000;
const DESKTOP_UPDATE_FIRST_DELAY_MS = 2500;
const UPDATE_DISMISSED_FILE = 'desktop-update-dismissed.json';
const UPDATE_USER_AGENT_PREFIX = 'KandoDesktop';
const UPDATE_DOWNLOAD_URL = 'https://kando.here';
const UPDATE_THEME_COLORS = { light: '#F8F4EC', dark: '#111613' };
const DESKTOP_DOWNLOAD_KEYS = [
  'windows-desktop',
  'desktop-windows',
  'windows-installer',
  'desktop-windows-x64',
  'windows-desktop-x64',
  'desktop',
];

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

// ---------- desktop self-update ----------

function normalizeSha256(value) {
  const text = String(value ?? '').trim().toLowerCase();
  return /^[a-f0-9]{64}$/.test(text) ? text : '';
}

// Parse a semantic version with an optional leading v and optional
// prerelease/build metadata. Returns null for strings that are not versions.
function parseVersion(raw) {
  if (typeof raw !== 'string') return null;
  let value = raw.trim();
  if (value.startsWith('v') || value.startsWith('V')) value = value.slice(1);
  if (!value) return null;
  let build = '';
  const plus = value.indexOf('+');
  if (plus >= 0) {
    build = value.slice(plus + 1);
    value = value.slice(0, plus);
    if (!build) return null;
  }
  let prerelease = '';
  const dash = value.indexOf('-');
  if (dash >= 0) {
    prerelease = value.slice(dash + 1);
    value = value.slice(0, dash);
    if (!prerelease) return null;
  }
  const parts = value.split('.');
  if (parts.length !== 3) return null;
  const nums = [];
  for (const part of parts) {
    if (!/^(0|[1-9][0-9]*)$/.test(part)) return null;
    const n = Number(part);
    if (!Number.isSafeInteger(n)) return null;
    nums.push(n);
  }
  const pre = [];
  if (prerelease) {
    for (const id of prerelease.split('.')) {
      if (!id || !/^[0-9A-Za-z-]+$/.test(id)) return null;
      if (/^[0-9]+$/.test(id) && id.length > 1 && id.startsWith('0')) return null;
      pre.push(id);
    }
  }
  return { major: nums[0], minor: nums[1], patch: nums[2], prerelease: pre };
}

function normalizeVersion(raw) {
  const v = parseVersion(raw);
  if (!v) return null;
  const base = `${v.major}.${v.minor}.${v.patch}`;
  return v.prerelease.length ? `${base}-${v.prerelease.join('.')}` : base;
}

// Compare two versions. Returns 1 when a is newer, -1 when b is newer and 0
// when they are equal or either value is not a version.
function compareVersions(a, b) {
  const va = parseVersion(a);
  const vb = parseVersion(b);
  if (!va || !vb) return 0;
  for (const [x, y] of [[va.major, vb.major], [va.minor, vb.minor], [va.patch, vb.patch]]) {
    if (x < y) return -1;
    if (x > y) return 1;
  }
  if (!va.prerelease.length && !vb.prerelease.length) return 0;
  if (!va.prerelease.length) return 1;
  if (!vb.prerelease.length) return -1;
  const len = Math.max(va.prerelease.length, vb.prerelease.length);
  for (let i = 0; i < len; i += 1) {
    const idA = va.prerelease[i];
    const idB = vb.prerelease[i];
    if (idA === undefined) return -1;
    if (idB === undefined) return 1;
    if (idA === idB) continue;
    const numA = /^[0-9]+$/.test(idA);
    const numB = /^[0-9]+$/.test(idB);
    if (numA && numB) return Number(idA) < Number(idB) ? -1 : 1;
    if (numA) return -1;
    if (numB) return 1;
    return idA < idB ? -1 : 1;
  }
  return 0;
}

function isNewerVersion(candidate, current) {
  if (!parseVersion(candidate) || !parseVersion(current)) return false;
  return compareVersions(candidate, current) > 0;
}

function cleanNoteLine(line) {
  let text = String(line ?? '').trim();
  text = text.replace(/^[-*•]\s+/, '').replace(/^\d+[.)]\s+/, '');
  text = text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length > 180) text = `${text.slice(0, 177).trimEnd()}...`;
  return text;
}

function notesFromText(text) {
  if (typeof text !== 'string') return [];
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const bullets = lines
    .filter((line) => /^([-*•]|\d+[.)])\s+/.test(line))
    .map(cleanNoteLine)
    .filter(Boolean);
  if (bullets.length) return bullets;
  return lines
    .filter((line) => !/^#{1,6}\s/.test(line))
    .map(cleanNoteLine)
    .filter(Boolean);
}

function notesFromChanges(changes) {
  if (typeof changes === 'string') return notesFromText(changes);
  if (!Array.isArray(changes)) return [];
  const out = [];
  for (const item of changes) {
    if (typeof item === 'string') {
      const text = cleanNoteLine(item);
      if (text) out.push(text);
      continue;
    }
    if (!item || typeof item !== 'object') continue;
    const items = Array.isArray(item.items) ? item.items : Array.isArray(item.changes) ? item.changes : [];
    for (const line of items) {
      const text = cleanNoteLine(line);
      if (text) out.push(text);
    }
  }
  return out;
}

function collectUpdateNotes(release, entry) {
  const candidates = [
    entry?.notes,
    entry?.changelog,
    entry?.releaseNotes,
    entry?.changes,
    release?.notes,
    release?.changelog,
    release?.releaseNotes,
    release?.changes,
    entry?.summary,
    release?.summary,
    entry?.title,
    release?.title,
  ];
  for (const candidate of candidates) {
    const notes = Array.isArray(candidate) ? notesFromChanges(candidate) : notesFromText(candidate);
    if (notes.length) return notes.slice(0, 12);
  }
  return ['Bug fixes and improvements.'];
}

function validHttpUrl(value) {
  try {
    const url = new URL(String(value ?? '').trim());
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : '';
  } catch {
    return '';
  }
}

function firstString(...values) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

function desktopEntryFromRelease(release) {
  if (!release || typeof release !== 'object') return null;
  const downloads = release.downloads;
  if (downloads && typeof downloads === 'object' && !Array.isArray(downloads)) {
    const keys = Object.keys(downloads);
    const ordered = [];
    for (const preferred of DESKTOP_DOWNLOAD_KEYS) {
      const match = keys.find((key) => key.toLowerCase() === preferred);
      if (match) ordered.push(match);
    }
    for (const key of keys) {
      if (!ordered.includes(key) && /(desktop.*win|win.*desktop)/i.test(key)) ordered.push(key);
    }
    for (const key of ordered) {
      const entry = downloads[key];
      if (entry && typeof entry === 'object' && !Array.isArray(entry)) return entry;
    }
  }
  for (const key of ['desktop', 'desktopWindows', 'desktop_windows', 'windowsDesktop', 'windows_desktop', 'windowsInstaller', 'windows_installer', 'installer']) {
    const entry = release[key];
    if (entry && typeof entry === 'object' && !Array.isArray(entry)) return entry;
  }
  return null;
}

// Parse one desktop installer entry from the update feed. Returns null when the
// release has no desktop installer entry, so the shell can fall back to GitHub.
function parseFeedUpdate(data) {
  let feed = data;
  if (typeof feed === 'string') {
    try {
      feed = JSON.parse(feed);
    } catch {
      return null;
    }
  }
  if (!feed || typeof feed !== 'object') return null;
  const releases = Array.isArray(feed.releases) ? feed.releases.slice() : [];
  for (const key of ['desktop', 'windowsDesktop', 'desktopWindows', 'windows_desktop', 'desktop_windows']) {
    const top = feed[key];
    if (top && typeof top === 'object' && !Array.isArray(top) && normalizeVersion(top.version)) {
      releases.push({ ...top, desktop: top });
    }
  }
  const found = [];
  for (const release of releases) {
    if (!release || typeof release !== 'object') continue;
    const entry = desktopEntryFromRelease(release);
    if (!entry) continue;
    const version = normalizeVersion(firstString(entry.version, release.version));
    if (!version) continue;
    const installerUrl = validHttpUrl(firstString(entry.url, entry.assetUrl, entry.assetURL, entry.downloadUrl, entry.downloadURL, entry.installerUrl, entry.installerURL, entry.href));
    const sha256 = normalizeSha256(firstString(entry.sha256, entry.sha256sum, entry.sha, entry.checksum));
    if (!installerUrl || !sha256) continue;
    const size = Number(entry.size) > 0 ? Number(entry.size) : 0;
    found.push({
      source: 'feed',
      version,
      notes: collectUpdateNotes(release, entry),
      installerUrl,
      sha256,
      size,
    });
  }
  if (!found.length) return null;
  found.sort((a, b) => compareVersions(b.version, a.version));
  return found[0];
}

function parseSha256Sums(text, fileName = '') {
  if (typeof text !== 'string') return '';
  const wanted = fileName ? path.basename(String(fileName)).toLowerCase() : '';
  let first = '';
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const bsd = line.match(/^SHA256\s*\((.+)\)\s*=\s*([a-fA-F0-9]{64})$/i);
    if (bsd) {
      const hash = normalizeSha256(bsd[2]);
      const name = path.basename(bsd[1].trim()).toLowerCase();
      if (wanted && name !== wanted) continue;
      if (!first) first = hash;
      if (!wanted || name === wanted) return hash;
      continue;
    }
    const match = line.match(/^([a-fA-F0-9]{64})\s+\*?(.+)$/);
    if (!match) continue;
    const hash = normalizeSha256(match[1]);
    const name = path.basename(match[2].trim().replace(/^\*/, '')).toLowerCase();
    if (!first) first = hash;
    if (!wanted || name === wanted) return hash;
  }
  return wanted ? '' : first;
}

function githubSumsAsset(release) {
  if (!release || typeof release !== 'object' || !Array.isArray(release.assets)) return null;
  const asset = release.assets.find((item) => item && String(item.name || '').toLowerCase() === 'sha256sums.txt');
  if (!asset) return null;
  const url = validHttpUrl(firstString(asset.browser_download_url, asset.url));
  return url ? { url, name: asset.name || 'SHA256SUMS.txt' } : null;
}

function parseGitHubLatestRelease(releaseData, sumsText) {
  let release = releaseData;
  if (typeof release === 'string') {
    try {
      release = JSON.parse(release);
    } catch {
      return null;
    }
  }
  if (!release || typeof release !== 'object' || Array.isArray(release)) return null;
  const version = normalizeVersion(firstString(release.tag_name, release.name, release.version));
  if (!version) return null;
  const assets = Array.isArray(release.assets) ? release.assets : [];
  const expectedName = `Kando-Setup-${version}.exe`.toLowerCase();
  const installer = assets.find((asset) => asset && String(asset.name || '').toLowerCase() === expectedName);
  if (!installer) return null;
  const installerUrl = validHttpUrl(firstString(installer.browser_download_url, installer.url));
  if (!installerUrl) return null;
  const sha256 = parseSha256Sums(sumsText, installer.name || `Kando-Setup-${version}.exe`);
  if (!sha256) return null;
  const notes = collectUpdateNotes({ title: release.name, summary: release.body, body: release.body }, null);
  return {
    source: 'github',
    version,
    notes,
    installerUrl,
    sha256,
    size: Number(installer.size) > 0 ? Number(installer.size) : 0,
  };
}

async function fetchText(url, options = {}) {
  const target = validHttpUrl(url);
  if (!target) throw new Error('The update URL is not valid.');
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 15_000;
  const controller = new AbortController();
  let timer = null;
  const abort = () => controller.abort();
  if (options.signal) {
    if (options.signal.aborted) controller.abort();
    else options.signal.addEventListener('abort', abort, { once: true });
  }
  if (timeoutMs > 0) timer = setTimeout(abort, timeoutMs);
  try {
    const response = await fetchImpl(target, {
      headers: {
        'User-Agent': options.userAgent ?? `${UPDATE_USER_AGENT_PREFIX}/0`,
        Accept: options.accept ?? 'application/json, text/plain, */*',
        ...(options.headers ?? {}),
      },
      redirect: 'follow',
      signal: controller.signal,
    });
    if (!response || !response.ok) {
      throw new Error(`The update request returned HTTP ${response?.status ?? 0}.`);
    }
    return await response.text();
  } finally {
    if (timer) clearTimeout(timer);
    if (options.signal) options.signal.removeEventListener('abort', abort);
  }
}

// Check the update feed first. If the feed has no desktop installer entry (or
// cannot be read), fall back to the public GitHub latest release.
async function checkForDesktopUpdate(options = {}) {
  const currentVersion = normalizeVersion(options.currentVersion ?? '');
  if (!currentVersion) return null;
  const feedUrl = String(options.feedUrl ?? DEFAULT_UPDATE_FEED_URL).trim();
  if (!feedUrl || feedUrl.toLowerCase() === 'off') return null;
  const fetchImpl = options.fetchImpl ?? fetch;
  const userAgent = options.userAgent ?? `${UPDATE_USER_AGENT_PREFIX}/${currentVersion}`;
  const timeoutMs = options.timeoutMs ?? 15_000;
  const signal = options.signal;
  let fromFeed = null;
  try {
    const data = await fetchText(feedUrl, { fetchImpl, userAgent, signal, timeoutMs });
    fromFeed = parseFeedUpdate(data);
  } catch (error) {
    if (signal?.aborted) throw error;
  }
  if (fromFeed) return isNewerVersion(fromFeed.version, currentVersion) ? fromFeed : null;

  try {
    const releaseUrl = validHttpUrl(options.githubReleaseUrl ?? GITHUB_LATEST_RELEASE_URL) || GITHUB_LATEST_RELEASE_URL;
    const releaseText = await fetchText(releaseUrl, { fetchImpl, userAgent, signal, timeoutMs, accept: 'application/vnd.github+json' });
    const release = JSON.parse(releaseText);
    const sums = githubSumsAsset(release);
    if (!sums) return null;
    const sumsText = await fetchText(sums.url, { fetchImpl, userAgent, signal, timeoutMs, accept: 'text/plain, */*' });
    const fromGitHub = parseGitHubLatestRelease(release, sumsText);
    return fromGitHub && isNewerVersion(fromGitHub.version, currentVersion) ? fromGitHub : null;
  } catch (error) {
    if (signal?.aborted) throw error;
    return null;
  }
}

function resolveDismissedFile(options = {}) {
  const userData = options.userData;
  if (!userData) throw new Error('The desktop user data folder is missing.');
  const platform = options.platform ?? process.platform;
  const join = platform === 'win32' ? path.win32.join : path.posix.join;
  return join(userData, UPDATE_DISMISSED_FILE);
}

function readDismissedVersion(file) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return normalizeVersion(data?.dismissedVersion ?? data?.version ?? '');
  } catch {
    return null;
  }
}

function writeDismissedVersion(file, version) {
  const normalized = normalizeVersion(version);
  if (!normalized) throw new Error(`Unknown desktop version: ${version}`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify({ dismissedVersion: normalized }, null, 2)}\n`);
  return normalized;
}

function shouldShowUpdate(update, options = {}) {
  if (!update || !normalizeVersion(update.version)) return false;
  const current = normalizeVersion(options.currentVersion ?? '');
  if (!current || !isNewerVersion(update.version, current)) return false;
  const dismissed = normalizeVersion(options.dismissedVersion ?? '');
  return !dismissed || dismissed !== normalizeVersion(update.version);
}

async function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

async function verifyFileSha256(filePath, expected) {
  const wanted = normalizeSha256(expected);
  if (!wanted || !filePath) return false;
  try {
    return (await sha256File(filePath)) === wanted;
  } catch {
    return false;
  }
}

async function downloadFile(options = {}) {
  const target = validHttpUrl(options.url);
  if (!target) throw new Error('The update download URL is not valid.');
  const destPath = options.destPath;
  if (!destPath) throw new Error('The update download folder is missing.');
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 15 * 60_000;
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (options.signal) {
    if (options.signal.aborted) controller.abort();
    else options.signal.addEventListener('abort', abort, { once: true });
  }
  let timer = null;
  if (timeoutMs > 0) timer = setTimeout(abort, timeoutMs);
  const report = (received, total) => {
    const percent = total > 0 ? Math.min(100, Math.floor((received / total) * 100)) : 0;
    if (typeof options.onProgress === 'function') options.onProgress({ received, total, percent });
  };
  try {
    const response = await fetchImpl(target, {
      headers: { 'User-Agent': options.userAgent ?? `${UPDATE_USER_AGENT_PREFIX}/0` },
      redirect: 'follow',
      signal: controller.signal,
    });
    if (!response || !response.ok) {
      throw new Error(`The update download returned HTTP ${response?.status ?? 0}.`);
    }
    const headerTotal = Number(response.headers?.get?.('content-length')) || 0;
    const total = headerTotal || Number(options.size) || 0;
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    const hash = crypto.createHash('sha256');
    let received = 0;
    let lastPercent = -1;
    report(0, total);
    const body = response.body;
    const source = body && typeof body.getReader === 'function' ? Readable.fromWeb(body) : Readable.from(body ?? []);
    const meter = new Transform({
      transform(chunk, _encoding, callback) {
        hash.update(chunk);
        received += chunk.length;
        const percent = total > 0 ? Math.min(100, Math.floor((received / total) * 100)) : 0;
        if (percent !== lastPercent) {
          lastPercent = percent;
          report(received, total);
        }
        callback(null, chunk);
      },
    });
    await pipeline(source, meter, fs.createWriteStream(destPath));
    report(received, total);
    return { path: destPath, bytes: received, sha256: hash.digest('hex') };
  } catch (error) {
    try {
      fs.rmSync(destPath, { force: true });
    } catch {
      // The partial file was already removed.
    }
    throw error;
  } finally {
    if (timer) clearTimeout(timer);
    if (options.signal) options.signal.removeEventListener('abort', abort);
  }
}

function buildInstallerArgs() {
  return ['/S'];
}

function resolveUpdateTheme(value, fallback = 'light') {
  if (value === 'dark' || value === 'light') return value;
  return fallback === 'dark' ? 'dark' : 'light';
}

function updateThemeBackground(theme) {
  return theme === 'dark' ? UPDATE_THEME_COLORS.dark : UPDATE_THEME_COLORS.light;
}

function parseDesktopModeArg(argv = []) {
  const args = Array.isArray(argv) ? argv.map(String) : [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    let value = '';
    if (arg === '--mode') value = args[index + 1] || '';
    else if (arg.startsWith('--mode=')) value = arg.slice('--mode='.length);
    if (value) return DESKTOP_MODES.includes(value) ? value : null;
  }
  return null;
}

function parseUpdateErrorArg(argv = []) {
  const args = Array.isArray(argv) ? argv.map(String) : [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    let value = '';
    if (arg === '--update-error') value = args[index + 1] || '';
    else if (arg.startsWith('--update-error=')) value = arg.slice('--update-error='.length);
    if (value) return value;
  }
  return null;
}

// Build the PowerShell helper that waits for the old app to exit, runs the
// one-click NSIS installer silently, verifies the installed version, then
// opens the app again with the same mode arguments. On failure it reopens the
// app with an error flag so the shell can show a clear error and download link.
function buildWindowsUpdateScript({
  installerPath,
  appPath,
  appArgs = [],
  pid,
  expectedVersion = '',
  downloadUrl = UPDATE_DOWNLOAD_URL,
}) {
  const quote = (value) => `'${String(value).replace(/'/g, "''")}'`;
  const waitPid = Number.isInteger(Number(pid)) && Number(pid) > 0 ? Number(pid) : 0;
  const expected = normalizeVersion(expectedVersion);
  const argsLiteral = appArgs.length ? `@(${appArgs.map(quote).join(', ')})` : '@()';
  const lines = [
    '$ErrorActionPreference = "Stop"',
    `$downloadUrl = ${quote(downloadUrl)}`,
    `$appPath = ${quote(appPath)}`,
    `$appArgs = ${argsLiteral}`,
    'function Start-KandoWithError([string]$code) {',
    '  $errorArgs = @($appArgs) + @("--update-error=$code")',
    '  try { Start-Process -FilePath $appPath -ArgumentList $errorArgs | Out-Null } catch { try { Start-Process $downloadUrl | Out-Null } catch {} }',
    '}',
    'try {',
  ];
  if (waitPid) lines.push(`  Wait-Process -Id ${waitPid} -Timeout 30 -ErrorAction SilentlyContinue`);
  lines.push(
    `  $installer = Start-Process -FilePath ${quote(installerPath)} -ArgumentList ${quote(buildInstallerArgs().join(' '))} -Wait -PassThru`,
    '  if ($null -eq $installer -or $installer.ExitCode -ne 0) { throw "The installer did not finish successfully." }',
  );
  if (expected) {
    lines.push(
      `  $expectedVersion = ${quote(expected)}`,
      '  $installedVersion = ""',
      '  for ($attempt = 0; $attempt -lt 20; $attempt++) {',
      '    if (Test-Path -LiteralPath $appPath) {',
      '      $versionInfo = (Get-Item -LiteralPath $appPath -ErrorAction SilentlyContinue).VersionInfo',
      '      $installedVersion = ([string]$versionInfo.ProductVersion).Trim()',
      '      if (-not $installedVersion) { $installedVersion = ([string]$versionInfo.FileVersion).Trim() }',
      '      if ($installedVersion -match ("^" + [regex]::Escape($expectedVersion) + "(?:\\.0+)?(?:\\s|$)")) { break }',
      '    }',
      '    Start-Sleep -Milliseconds 500',
      '  }',
      '  if ($installedVersion -notmatch ("^" + [regex]::Escape($expectedVersion) + "(?:\\.0+)?(?:\\s|$)")) { throw "Kando $expectedVersion was not installed." }',
    );
  }
  lines.push(
    '  try {',
    `    Start-Process -FilePath $appPath${appArgs.length ? ' -ArgumentList $appArgs' : ''} | Out-Null`,
    '  } catch {',
    '    Start-KandoWithError "relaunch"',
    '    exit 1',
    '  }',
    '} catch {',
    '  Start-KandoWithError "install"',
    '  exit 1',
    '}',
  );
  return lines.join('\n');
}

module.exports = {
  APP_NAME,
  CLOUD_PARTITION,
  CLOUD_URL,
  DEFAULT_PORT,
  DEFAULT_UPDATE_FEED_URL,
  DESKTOP_MODES,
  DESKTOP_DOWNLOAD_KEYS,
  DESKTOP_UPDATE_FIRST_DELAY_MS,
  DESKTOP_UPDATE_INTERVAL_MS,
  GITHUB_LATEST_RELEASE_URL,
  UPDATE_DISMISSED_FILE,
  UPDATE_DOWNLOAD_URL,
  UPDATE_THEME_COLORS,
  UPDATE_USER_AGENT_PREFIX,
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
  readDismissedVersion,
  resolveDataDir,
  resolveDismissedFile,
  resolveModeFile,
  resolveSidecarPath,
  sidecarBinaryName,
  sha256File,
  shouldShowUpdate,
  verifyFileSha256,
  waitForHealth,
  windowCloseAction,
  writeDesktopMode,
  writeDismissedVersion,
  checkForDesktopUpdate,
  compareVersions,
  downloadFile,
  fetchText,
  buildInstallerArgs,
  buildWindowsUpdateScript,
  cleanNoteLine,
  parseDesktopModeArg,
  parseUpdateErrorArg,
  resolveUpdateTheme,
  updateThemeBackground,
  collectUpdateNotes,
  githubSumsAsset,
  isNewerVersion,
  normalizeSha256,
  normalizeVersion,
  notesFromChanges,
  notesFromText,
  parseFeedUpdate,
  parseGitHubLatestRelease,
  parseSha256Sums,
  parseVersion,
};
