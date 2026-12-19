'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const {
  DEFAULT_UPDATE_FEED_URL,
  GITHUB_LATEST_RELEASE_URL,
  buildInstallerArgs,
  buildWindowsUpdateScript,
  checkForDesktopUpdate,
  compareVersions,
  downloadFile,
  isNewerVersion,
  normalizeSha256,
  normalizeVersion,
  parseDesktopModeArg,
  parseFeedUpdate,
  parseGitHubLatestRelease,
  parseSha256Sums,
  parseUpdateErrorArg,
  parseVersion,
  readDismissedVersion,
  resolveUpdateTheme,
  resolveDismissedFile,
  shouldShowUpdate,
  updateThemeBackground,
  verifyFileSha256,
  writeDismissedVersion,
} = require('../lib.cjs');

const HASH_125 = 'a'.repeat(64);
const HASH_126 = 'b'.repeat(64);

function feedWith(downloads, extra = {}) {
  return {
    schemaVersion: 1,
    releases: [
      {
        version: '1.2.5',
        date: '2026-12-19',
        title: 'Kando 1.2.5',
        summary: 'The desktop app can update itself.',
        changes: [
          { heading: 'Desktop update', items: ['Kando checks for a newer desktop version.', 'Later remembers the skipped version.'] },
          'The installer is checked with SHA256.',
        ],
        downloads,
        ...extra,
      },
    ],
  };
}

test('desktop versions parse and compare as semantic versions', () => {
  assert.equal(normalizeVersion('v1.2.5'), '1.2.5');
  assert.equal(normalizeVersion(' 1.2.5+meta '), '1.2.5');
  assert.equal(normalizeVersion('1.2.5-rc.1'), '1.2.5-rc.1');
  assert.equal(normalizeVersion('not-a-version'), null);
  assert.equal(parseVersion('1.2.3.4'), null);
  assert.equal(parseVersion('01.2.3'), null);
  assert.equal(compareVersions('1.2.5', '1.2.4'), 1);
  assert.equal(compareVersions('1.2.5', '1.2.5'), 0);
  assert.equal(compareVersions('1.2.4', '1.2.5'), -1);
  assert.equal(compareVersions('1.2.10', '1.2.9'), 1);
  assert.equal(compareVersions('v2.0.0', '1.9.9'), 1);
  assert.equal(compareVersions('1.2.5-rc.1', '1.2.5'), -1);
  assert.equal(compareVersions('1.2.5-rc.10', '1.2.5-rc.2'), 1);
  assert.equal(isNewerVersion('1.2.5', '1.2.4'), true);
  assert.equal(isNewerVersion('1.2.5', '1.2.5'), false);
  assert.equal(isNewerVersion('1.2.4', '1.2.5'), false);
  assert.equal(isNewerVersion('garbage', '1.2.5'), false);
});

test('feed parser reads the windows-desktop installer entry and its notes', () => {
  const feed = feedWith({
    'windows-amd64': { url: 'https://kando.here/updates/kando-1.2.5-windows-amd64.zip', sha256: HASH_126, size: 10 },
    'windows-desktop': {
      url: 'https://kando.here/updates/v1.2.5/Kando-Setup-1.2.5.exe',
      sha256: 'A'.repeat(64),
      size: 128_890_081,
    },
  });
  const update = parseFeedUpdate(feed);
  assert.equal(update.source, 'feed');
  assert.equal(update.version, '1.2.5');
  assert.equal(update.installerUrl, 'https://kando.here/updates/v1.2.5/Kando-Setup-1.2.5.exe');
  assert.equal(update.sha256, HASH_125);
  assert.equal(update.size, 128_890_081);
  assert.deepEqual(update.notes, [
    'Kando checks for a newer desktop version.',
    'Later remembers the skipped version.',
    'The installer is checked with SHA256.',
  ]);
});

test('feed parser supports a top-level desktop entry, notes text and unsorted releases', () => {
  const feed = {
    schemaVersion: 1,
    desktop: {
      version: 'v1.2.6',
      notes: '- New update notes.\n- Another line.',
      url: 'https://kando.here/updates/v1.2.6/Kando-Setup-1.2.6.exe',
      sha256: HASH_126,
    },
    releases: [
      {
        version: '1.2.4',
        date: '2026-12-19',
        title: 'Older desktop',
        changes: ['Old change.'],
        downloads: {
          'windows-desktop': { url: 'https://kando.here/Kando-Setup-1.2.4.exe', sha256: HASH_125, size: 1 },
        },
      },
    ],
  };
  const update = parseFeedUpdate(feed);
  assert.equal(update.version, '1.2.6');
  assert.equal(update.installerUrl, 'https://kando.here/updates/v1.2.6/Kando-Setup-1.2.6.exe');
  assert.equal(update.sha256, HASH_126);
  assert.deepEqual(update.notes, ['New update notes.', 'Another line.']);
});

test('feed parser ignores server Windows archives and broken desktop entries', () => {
  const serverOnly = feedWith({
    'windows-amd64': { url: 'https://kando.here/kando-1.2.5-windows-amd64.zip', sha256: HASH_126, size: 10 },
  });
  assert.equal(parseFeedUpdate(serverOnly), null);
  assert.equal(parseFeedUpdate('not json'), null);
  assert.equal(parseFeedUpdate(null), null);

  const badHash = feedWith({
    'windows-desktop': { url: 'https://kando.here/Kando-Setup-1.2.5.exe', sha256: 'not-a-hash', size: 10 },
  });
  assert.equal(parseFeedUpdate(badHash), null);
});

test('GitHub fallback parser reads installer asset, SHA256SUMS and release notes', () => {
  const release = {
    tag_name: 'v1.2.5',
    name: 'Kando 1.2.5',
    body: '# Kando 1.2.5\n\n- Kando updates itself.\n- **Cloud** mode shows the notice too.\n',
    assets: [
      { name: 'Kando-Setup-1.2.5.exe', size: 98765, browser_download_url: 'https://github.com/Nom-nom-hub/kando/releases/download/v1.2.5/Kando-Setup-1.2.5.exe' },
      { name: 'SHA256SUMS.txt', size: 88, browser_download_url: 'https://github.com/Nom-nom-hub/kando/releases/download/v1.2.5/SHA256SUMS.txt' },
    ],
  };
  const sums = `${HASH_126}  Kando-Setup-1.2.5.exe\n${HASH_125}  kando-1.2.5-windows-amd64.zip\n`;
  const update = parseGitHubLatestRelease(release, sums);
  assert.equal(update.source, 'github');
  assert.equal(update.version, '1.2.5');
  assert.equal(update.installerUrl, release.assets[0].browser_download_url);
  assert.equal(update.sha256, HASH_126);
  assert.equal(update.size, 98765);
  assert.deepEqual(update.notes, ['Kando updates itself.', 'Cloud mode shows the notice too.']);
  assert.equal(parseGitHubLatestRelease(release, ''), null);
  assert.equal(parseGitHubLatestRelease(release, `${HASH_126}  some-other-file.exe\n`), null);
  assert.equal(parseGitHubLatestRelease({ ...release, assets: [release.assets[1]] }, sums), null);
  assert.equal(parseGitHubLatestRelease({ ...release, tag_name: 'not-a-tag' }, sums), null);
});

test('SHA256SUMS parser accepts GNU, binary-star and BSD formats', () => {
  assert.equal(parseSha256Sums(`${HASH_125}  Kando-Setup-1.2.5.exe\n`, 'Kando-Setup-1.2.5.exe'), HASH_125);
  assert.equal(parseSha256Sums(`${HASH_126} *Kando-Setup-1.2.5.exe\n`, 'Kando-Setup-1.2.5.exe'), HASH_126);
  assert.equal(parseSha256Sums(`SHA256 (Kando-Setup-1.2.5.exe) = ${HASH_125}\n`, 'Kando-Setup-1.2.5.exe'), HASH_125);
  assert.equal(parseSha256Sums(`${HASH_126}  other.exe\n`, 'Kando-Setup-1.2.5.exe'), '');
  assert.equal(normalizeSha256(HASH_125.toUpperCase()), HASH_125);
  assert.equal(normalizeSha256('nope'), '');
});

function fakeFetch(routes, calls = []) {
  return async (url, options = {}) => {
    calls.push({ url: String(url), headers: options.headers || {} });
    const handler = routes[String(url)];
    if (!handler) throw new Error(`unexpected URL ${url}`);
    return handler();
  };
}

function jsonResponse(value, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(value),
    headers: { get: () => null },
  };
}

test('update check falls back to GitHub when the feed has no desktop entry', async () => {
  const calls = [];
  const feed = feedWith({
    'windows-amd64': { url: 'https://kando.here/kando-1.2.5-windows-amd64.zip', sha256: HASH_126, size: 10 },
  });
  const release = {
    tag_name: 'v1.2.5',
    name: 'Kando 1.2.5',
    body: '- Desktop self-update.',
    assets: [
      { name: 'Kando-Setup-1.2.5.exe', size: 55, browser_download_url: 'https://github.com/Nom-nom-hub/kando/releases/download/v1.2.5/Kando-Setup-1.2.5.exe' },
      { name: 'SHA256SUMS.txt', size: 30, browser_download_url: 'https://github.com/Nom-nom-hub/kando/releases/download/v1.2.5/SHA256SUMS.txt' },
    ],
  };
  const routes = {
    'https://feed.test/updates.json': () => jsonResponse(feed),
    [GITHUB_LATEST_RELEASE_URL]: () => jsonResponse(release),
    'https://github.com/Nom-nom-hub/kando/releases/download/v1.2.5/SHA256SUMS.txt': () => ({
      ok: true,
      status: 200,
      text: async () => `${HASH_126}  Kando-Setup-1.2.5.exe\n`,
      headers: { get: () => null },
    }),
  };
  const update = await checkForDesktopUpdate({
    currentVersion: '1.2.4',
    feedUrl: 'https://feed.test/updates.json',
    fetchImpl: fakeFetch(routes, calls),
  });
  assert.equal(update.source, 'github');
  assert.equal(update.version, '1.2.5');
  assert.equal(calls.length, 3);
  for (const call of calls) {
    assert.match(call.headers['User-Agent'], /^KandoDesktop\//);
    assert.equal(call.headers.Authorization, undefined);
  }
  assert.equal(DEFAULT_UPDATE_FEED_URL, 'https://kando.here/updates.json');
});

test('update check uses the feed desktop entry without calling GitHub', async () => {
  const calls = [];
  const feed = feedWith({
    'windows-desktop': { url: 'https://kando.here/Kando-Setup-1.2.5.exe', sha256: HASH_125, size: 123 },
  });
  const update = await checkForDesktopUpdate({
    currentVersion: '1.2.4',
    feedUrl: 'https://feed.test/updates.json',
    fetchImpl: fakeFetch({ 'https://feed.test/updates.json': () => jsonResponse(feed) }, calls),
  });
  assert.equal(update.source, 'feed');
  assert.equal(update.version, '1.2.5');
  assert.equal(calls.length, 1);
});

test('update check returns nothing for off, current, older or failed lookups', async () => {
  const calls = [];
  assert.equal(
    await checkForDesktopUpdate({ currentVersion: '1.2.5', feedUrl: 'off', fetchImpl: fakeFetch({}, calls) }),
    null,
  );
  assert.equal(calls.length, 0);

  const olderFeed = feedWith({
    'windows-desktop': { url: 'https://kando.here/Kando-Setup-1.2.5.exe', sha256: HASH_125, size: 123 },
  });
  assert.equal(
    await checkForDesktopUpdate({
      currentVersion: '1.2.6',
      feedUrl: 'https://feed.test/updates.json',
      fetchImpl: fakeFetch({ 'https://feed.test/updates.json': () => jsonResponse(olderFeed) }, calls),
    }),
    null,
  );
  assert.equal(calls.length, 1, 'an older feed desktop entry is authoritative and does not call GitHub');

  const failingFetch = async () => {
    throw new Error('offline');
  };
  assert.equal(
    await checkForDesktopUpdate({ currentVersion: '1.2.4', feedUrl: 'https://feed.test/updates.json', fetchImpl: failingFetch }),
    null,
  );
});

test('hash verification accepts the matching SHA256 and rejects other files', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kando-hash-test-'));
  try {
    const file = path.join(dir, 'Kando-Setup-1.2.5.exe');
    const content = Buffer.from('fake installer bytes');
    fs.writeFileSync(file, content);
    const expected = crypto.createHash('sha256').update(content).digest('hex');
    assert.equal(await verifyFileSha256(file, expected), true);
    assert.equal(await verifyFileSha256(file, expected.toUpperCase()), true);
    assert.equal(await verifyFileSha256(file, HASH_125), false);
    assert.equal(await verifyFileSha256(file, 'bad-hash'), false);
    assert.equal(await verifyFileSha256(path.join(dir, 'missing.exe'), expected), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('download writes the installer, reports progress and returns its SHA256', async () => {
  const content = Buffer.alloc(128 * 1024, 7);
  const expected = crypto.createHash('sha256').update(content).digest('hex');
  const server = http.createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/Kando-Setup-1.2.5.exe') {
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': content.length });
      res.end(content);
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kando-download-test-'));
  try {
    const dest = path.join(dir, 'Kando-Setup-1.2.5.exe');
    const progress = [];
    const result = await downloadFile({
      url: `http://127.0.0.1:${server.address().port}/Kando-Setup-1.2.5.exe`,
      destPath: dest,
      onProgress: (event) => progress.push(event),
      userAgent: 'KandoDesktop/test',
    });
    assert.equal(result.bytes, content.length);
    assert.equal(result.sha256, expected);
    assert.equal(fs.statSync(dest).size, content.length);
    assert.equal(await verifyFileSha256(dest, expected), true);
    assert.ok(progress.length >= 2);
    assert.equal(progress[progress.length - 1].percent, 100);

    const failedDest = path.join(dir, 'failed.exe');
    await assert.rejects(
      () => downloadFile({ url: `http://127.0.0.1:${server.address().port}/missing.exe`, destPath: failedDest }),
      /HTTP 404/,
    );
    assert.equal(fs.existsSync(failedDest), false);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('dismissed version memory skips the same version but shows a newer one', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kando-dismiss-test-'));
  try {
    const file = resolveDismissedFile({ userData: dir });
    assert.equal(file, path.join(dir, 'desktop-update-dismissed.json'));
    assert.equal(resolveDismissedFile({ userData: 'C:\\Users\\Ada\\AppData\\Roaming\\Kando', platform: 'win32' }), 'C:\\Users\\Ada\\AppData\\Roaming\\Kando\\desktop-update-dismissed.json');
    assert.equal(readDismissedVersion(file), null);
    writeDismissedVersion(file, 'v1.2.5');
    assert.equal(readDismissedVersion(file), '1.2.5');
    fs.writeFileSync(file, '{broken');
    assert.equal(readDismissedVersion(file), null);
    assert.throws(() => writeDismissedVersion(file, 'nope'), /Unknown desktop version/);

    assert.equal(shouldShowUpdate({ version: '1.2.5' }, { currentVersion: '1.2.4', dismissedVersion: null }), true);
    assert.equal(shouldShowUpdate({ version: '1.2.5' }, { currentVersion: '1.2.4', dismissedVersion: '1.2.5' }), false);
    assert.equal(shouldShowUpdate({ version: '1.2.6' }, { currentVersion: '1.2.4', dismissedVersion: '1.2.5' }), true);
    assert.equal(shouldShowUpdate({ version: '1.2.5' }, { currentVersion: '1.2.5', dismissedVersion: null }), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('desktop NSIS config is a one-click per-user installer with the same shortcuts', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  assert.equal(pkg.build.appId, 'com.kando.desktop');
  assert.equal(pkg.build.nsis.oneClick, true);
  assert.equal(pkg.build.nsis.perMachine, false);
  assert.equal(pkg.build.nsis.allowElevation, false);
  assert.equal(pkg.build.nsis.createStartMenuShortcut, true);
  assert.equal(pkg.build.nsis.createDesktopShortcut, true);
  assert.equal(pkg.build.nsis.shortcutName, 'Kando');
  assert.equal(pkg.build.nsis.runAfterFinish, false);
  assert.equal(pkg.build.nsis.allowToChangeInstallationDirectory, undefined);
  assert.equal(pkg.build.nsis.artifactName, 'Kando-Setup-${version}.${ext}');
});

test('Windows update helper runs the silent installer, checks the version and reopens the same mode', () => {
  assert.deepEqual(buildInstallerArgs(), ['/S']);
  const script = buildWindowsUpdateScript({
    installerPath: "C:\\Users\\Ada\\AppData\\Local\\Temp\\Kando-Update\\Kando-Setup-1.2.7.exe",
    appPath: "C:\\Users\\Ada\\AppData\\Local\\Programs\\Kando\\Kando.exe",
    appArgs: ['--mode', 'cloud'],
    pid: 4321,
    expectedVersion: '1.2.7',
  });
  assert.match(script, /\$ErrorActionPreference = "Stop"/);
  assert.match(script, /Wait-Process -Id 4321 -Timeout 30/);
  assert.match(
    script,
    /\$installer = Start-Process -FilePath 'C:\\Users\\Ada\\AppData\\Local\\Temp\\Kando-Update\\Kando-Setup-1\.2\.7\.exe' -ArgumentList '\/S' -Wait -PassThru/,
  );
  assert.match(script, /\$installer\.ExitCode -ne 0/);
  assert.match(script, /\$expectedVersion = '1\.2\.7'/);
  assert.match(script, /VersionInfo/);
  assert.match(script, /ProductVersion/);
  assert.match(script, /Start-Process -FilePath \$appPath -ArgumentList \$appArgs/);
  assert.match(script, /\$appArgs = @\('--mode', 'cloud'\)/);
  assert.match(script, /Start-KandoWithError "install"/);
  assert.match(script, /Start-KandoWithError "relaunch"/);
  assert.match(script, /exit 1/);
  assert.match(script, /https:\/\/kando\.here/);
  assert.match(script, /--update-error=\$code/);

  const quoted = buildWindowsUpdateScript({
    installerPath: "C:\\It's\\Setup.exe",
    appPath: 'C:\\Kando.exe',
    pid: 1,
    expectedVersion: '1.2.7',
    appArgs: ['--mode=local'],
  });
  assert.match(quoted, /C:\\It''s\\Setup\.exe/);
  assert.match(quoted, /\$appArgs = @\('--mode=local'\)/);
});

test('Windows update failure path reopens the app with an error flag and a download link', () => {
  const script = buildWindowsUpdateScript({
    installerPath: 'C:\\Update\\Kando-Setup-1.2.7.exe',
    appPath: 'C:\\Kando\\Kando.exe',
    appArgs: ['--mode', 'local'],
    pid: 12,
    expectedVersion: '1.2.7',
    downloadUrl: 'https://kando.here',
  });
  assert.match(script, /catch \{/);
  assert.match(script, /\$errorArgs = @\(\$appArgs\) \+ @\("--update-error=\$code"\)/);
  assert.match(script, /Start-Process -FilePath \$appPath -ArgumentList \$errorArgs/);
  assert.match(script, /Start-Process \$downloadUrl/);
  assert.match(script, /Kando \$expectedVersion was not installed/);
});

test('desktop mode and update error flags parse from relaunch arguments', () => {
  assert.equal(parseDesktopModeArg(['electron', '--mode', 'cloud']), 'cloud');
  assert.equal(parseDesktopModeArg(['electron', '--mode=local']), 'local');
  assert.equal(parseDesktopModeArg(['electron']), null);
  assert.equal(parseDesktopModeArg(['electron', '--mode=other']), null);
  assert.equal(parseUpdateErrorArg(['electron', '--update-error=install']), 'install');
  assert.equal(parseUpdateErrorArg(['electron', '--update-error', 'relaunch']), 'relaunch');
  assert.equal(parseUpdateErrorArg(['electron']), null);
});

test('desktop update theme resolves and picks matching window colors', () => {
  assert.equal(resolveUpdateTheme('dark', 'light'), 'dark');
  assert.equal(resolveUpdateTheme('light', 'dark'), 'light');
  assert.equal(resolveUpdateTheme('', 'dark'), 'dark');
  assert.equal(resolveUpdateTheme('unknown', 'light'), 'light');
  assert.equal(updateThemeBackground('light'), '#F8F4EC');
  assert.equal(updateThemeBackground('dark'), '#111613');
});

test('update notice page has version, notes, themes, errors, Update now, Later and progress states', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'update.html'), 'utf8');
  assert.match(html, /data-screen="update"/);
  assert.match(html, /id="update-title"/);
  assert.match(html, /id="update-notes"/);
  assert.match(html, /id="update-now"[^>]*>Update now</);
  assert.match(html, /id="later-update"[^>]*>Later</);
  assert.match(html, /id="update-bar"/);
  assert.match(html, /html\[data-theme="dark"\]/);
  assert.match(html, /new URLSearchParams\(location\.search\)\.get\('theme'\)/);
  assert.match(html, /onThemeChange/);
  assert.match(html, /id="open-download"[^>]*href="https:\/\/kando\.here"/);
  assert.match(html, /id="update-error-actions"/);
  assert.match(html, /data\.phase === 'downloading'/);
  assert.match(html, /data\.phase === 'error'/);
  assert.match(html, /getUpdateInfo/);
  assert.match(html, /laterUpdate/);

  const main = fs.readFileSync(path.join(__dirname, '..', 'main.cjs'), 'utf8');
  assert.match(main, /nativeTheme/);
  assert.match(main, /kando:theme-change/);
  assert.match(main, /query: \{ theme \}/);
  assert.match(main, /expectedVersion: info\.version/);
  assert.match(main, /\['--mode', currentMode\]/);
  assert.match(main, /helper\.once\('spawn'/);
  assert.match(main, /showUpdateFailedDialog/);
});
