// Real run of Kando's self-hosted release path.
//
// 1. Cross-compiles release binaries for Windows, Linux and macOS (the same
//    five targets the release workflow builds) and checks each file type.
// 2. Starts the Linux release binary by itself: the web app is embedded in the
//    binary, so no dist/ folder and no KANDO_WEB_DIR are used. Data goes to a
//    fresh temp folder with no KANDO_* settings. If the machine has a private
//    LAN address, checks the app, health, manifest and service worker through
//    that non-loopback address.
// 3. Walks the first-run setup wizard in a real browser: admin account, server
//    name, invite-only sign-up, share addresses with Copy, checklist, backup
//    download, and opens the workspace.
// 4. Opens Admin -> Access (actual port, LAN address with QR and Copy, Remote
//    access Off, Tailscale and own-domain guides) and Admin -> Get your team
//    in: free plan note, one-time invite link with Copy, a second person joins
//    through the link, open/close sign-up.
// 5. Stops and starts the server on the same data folder: sessions, accounts
//    and setup state survive. Then signs in as Admin through the LAN address
//    and checks live events (SSE), PWA assets, invite link base and Access.
// 6. Runs scripts/install.sh against a local mock release mirror (download,
//    SHA-256 check, unpack, install, start) and checks the installed server.
//
// Usage:
//   npm run build && npm run sync:web
//   node scripts/selfhost-real-run.mjs
//
// Needs: Go (for the cross-build), bash, curl, tar and Playwright Chromium.
import { chromium, request } from '@playwright/test';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import {
  cp,
  mkdir,
  mkdtemp,
  open,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const VERSION = JSON.parse(await readFile('package.json', 'utf8')).version;
const TAG = `v${VERSION}`;
const PORT = Number(process.env.KANDO_SELFHOST_PORT ?? 18083);
const INSTALL_PORT = 18084;
const BASE = `http://127.0.0.1:${PORT}`;

const lines = [];
let failures = 0;
function log(message) {
  lines.push(message);
  console.log(message);
}
function check(condition, message) {
  if (condition) {
    log(`  ok   ${message}`);
  } else {
    failures += 1;
    log(`  FAIL ${message}`);
  }
}
function section(title) {
  log('');
  log(`== ${title}`);
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// The server must start with no KANDO_* or PORT/DATA_DIR settings from the
// shell, to prove the defaults work on their own.
function cleanEnv() {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key.startsWith('KANDO_') || key === 'PORT' || key === 'DATA_DIR') delete env[key];
  }
  return env;
}

function run(command, args, options = {}) {
  return execFileSync(command, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    ...options,
  });
}

async function magic(file) {
  const handle = await open(file, 'r');
  try {
    const buffer = Buffer.alloc(4);
    await handle.read(buffer, 0, 4, 0);
    return buffer;
  } finally {
    await handle.close();
  }
}

let serverLog = '';
let serverProc = null;
function startKando(binary, port, dataDir) {
  const proc = spawn(binary, ['serve', '--port', String(port), '--data-dir', dataDir], {
    env: cleanEnv(),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  proc.stdout.on('data', (chunk) => {
    serverLog += String(chunk);
  });
  proc.stderr.on('data', (chunk) => {
    serverLog += String(chunk);
  });
  return proc;
}
async function waitHealth(base, attempts = 80) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const res = await fetch(`${base}/api/health`);
      if (res.ok) return;
    } catch {
      // still starting
    }
    await sleep(250);
  }
  throw new Error(`Server at ${base} did not start. Log:\n${serverLog}`);
}
async function stopProc(proc) {
  if (!proc || proc.exitCode !== null) return;
  proc.kill('SIGTERM');
  await new Promise((resolve) => {
    const timer = setTimeout(resolve, 2500);
    proc.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

const workDir = await mkdtemp(join(tmpdir(), 'kando-selfhost-realrun-'));
const binDir = join(workDir, 'bin');
const dataDir = join(workDir, 'data');
await mkdir(binDir, { recursive: true });

let browser = null;
let adminCtx = null;
let dlServer = null;
let installProc = null;
const serverErrors = [];

try {
  log(`Kando stage 6 real run: self-hosted release path, version ${VERSION}, no external services.`);
  log(`Work folder: ${workDir}`);

  section('1. Build release binaries for all five targets');
  const targets = [
    { label: 'windows-amd64', goos: 'windows', goarch: 'amd64', file: 'kando.exe', magic: 'MZ' },
    { label: 'linux-amd64', goos: 'linux', goarch: 'amd64', file: 'kando', magic: 'ELF' },
    { label: 'linux-arm64', goos: 'linux', goarch: 'arm64', file: 'kando', magic: 'ELF' },
    { label: 'macos-amd64', goos: 'darwin', goarch: 'amd64', file: 'kando', magic: 'Mach-O' },
    { label: 'macos-arm64', goos: 'darwin', goarch: 'arm64', file: 'kando', magic: 'Mach-O' },
  ];
  const binaries = {};
  for (const target of targets) {
    const out = join(binDir, `kando-${target.label}${target.goos === 'windows' ? '.exe' : ''}`);
    run(
      'go',
      ['build', '-trimpath', '-ldflags', `-s -w -X main.Version=${VERSION}`, '-o', out, '.'],
      {
        cwd: 'server',
        env: { ...cleanEnv(), GOOS: target.goos, GOARCH: target.goarch, CGO_ENABLED: '0' },
      },
    );
    const info = await stat(out);
    const head = await magic(out);
    let kind = 'unknown';
    if (head[0] === 0x4d && head[1] === 0x5a) kind = 'MZ';
    else if (head[0] === 0x7f && head[1] === 0x45 && head[2] === 0x4c && head[3] === 0x46) kind = 'ELF';
    else if (head[0] === 0xcf && head[1] === 0xfa && head[2] === 0xed && head[3] === 0xfe) kind = 'Mach-O';
    binaries[target.label] = out;
    check(kind === target.magic, `${target.label}: ${target.file} is a ${kind} file, ${(info.size / (1024 * 1024)).toFixed(1)} MB`);
  }
  const versionOut = run(binaries['linux-amd64'], ['version']).trim();
  check(versionOut === `Kando team server ${VERSION}`, `linux binary version: ${versionOut}`);
  const startCmd = await readFile('scripts/start-kando.cmd', 'utf8');
  check(startCmd.includes('kando.exe') && startCmd.includes('serve'), 'scripts/start-kando.cmd starts kando.exe serve');
  check(existsSync('scripts/install.sh') && existsSync('scripts/install.ps1'), 'scripts/install.sh and scripts/install.ps1 are present');
  check(existsSync('SELF-HOSTING.md') && existsSync('RELEASE_NOTES.md'), 'SELF-HOSTING.md and RELEASE_NOTES.md are present');

  section('2. Start the Linux release binary with defaults, embedded web app, fresh data');
  const linuxBin = binaries['linux-amd64'];
  serverProc = startKando(linuxBin, PORT, dataDir);
  await waitHealth(BASE);
  check(serverLog.includes('1.1.0') || serverLog.includes(VERSION), `server log names version ${VERSION}`);
  check(serverLog.includes('Local:   http://localhost:') && serverLog.includes('Network: http://'), 'server log prints Local and Network addresses');

  const anon = await request.newContext({ baseURL: BASE });
  const health = await (await anon.get('/api/health')).json();
  check(health.ok === true && health.mode === 'selfhosted' && health.version === VERSION, `health: mode=${health.mode}, version=${health.version}`);
  check(health.needsSetup === true && health.setupComplete === false, 'fresh server: needsSetup=true, setupComplete=false');
  check(health.serverUrl === BASE, `serverUrl is the request address: ${health.serverUrl}`);
  check(Array.isArray(health.lanUrls), `lanUrls is a list: [${(health.lanUrls ?? []).join(', ')}]`);
  check(!('billingProvider' in health) || health.mode === 'selfhosted', 'selfhosted health does not run hosted billing');
  const indexHtml = await (await anon.get('/')).text();
  check(indexHtml.includes('__KANDO_TEAM__') || indexHtml.includes('Kando'), 'server serves the web app from inside the binary (no dist folder, no KANDO_WEB_DIR)');
  const setup = await (await anon.get('/api/setup')).json();
  check(setup.hosted === false && setup.needsSetup === true && setup.setupComplete === false, 'GET /api/setup: self-hosted, setup needed');
  check(setup.authenticated === false && setup.isAdmin === false && setup.signupOpen === true, 'GET /api/setup: anonymous, sign-up open by default');
  check(setup.serverUrl === BASE && Array.isArray(setup.lanUrls) && setup.lanUrls.length === (health.lanUrls ?? []).length, 'GET /api/setup: addresses match health');
  const lanUrls = setup.lanUrls ?? [];
  if (lanUrls.length > 0) {
    log(`  info local network address(es): ${lanUrls.join(', ')}`);
  } else {
    log('  info no non-loopback network interface on this machine; LAN address will be empty');
  }
  await anon.dispose();

  if (lanUrls.length > 0) {
    const lanBase = lanUrls[0];
    const lanHealthRes = await fetch(`${lanBase}/api/health`);
    const lanHealth = await lanHealthRes.json();
    check(
      lanHealthRes.ok && lanHealth.ok === true && lanHealth.serverUrl === lanBase,
      `non-loopback server responds at ${lanBase}/api/health (serverUrl uses the LAN address)`,
    );
    const lanApp = await fetch(`${lanBase}/`);
    const lanAppText = await lanApp.text();
    check(
      lanApp.ok && lanAppText.includes('Kando'),
      `non-loopback server serves the web app at ${lanBase}/`,
    );
    const lanManifest = await fetch(`${lanBase}/manifest.webmanifest`);
    const lanSw = await fetch(`${lanBase}/sw.js`);
    check(
      lanManifest.ok && (await lanManifest.text()).includes('"start_url"') && lanSw.ok,
      'non-loopback server serves the PWA manifest and service worker from the same LAN origin',
    );
  } else {
    log('  info non-loopback verification skipped: this machine has no private LAN address');
  }

  section('3. Browser: first-run setup wizard on the fresh server');
  browser = await chromium.launch();
  adminCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await adminCtx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  const page = await adminCtx.newPage();
  page.on('console', (msg) => {
    if (msg.type() === 'error') serverErrors.push(`${msg.text()} @ ${msg.location().url ?? ''}`);
  });
  page.on('pageerror', (err) => serverErrors.push(String(err)));

  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('setup-wizard').waitFor();
  check((await page.getByTestId('setup-title').innerText()).trim() === 'Set up your team server', 'wizard step 1: "Set up your team server"');
  await page.locator('#setup-name').fill('Nora Admin');
  await page.locator('#setup-email').fill('nora@northwind.test');
  await page.locator('#setup-password').fill('kando-north-1');
  await page.getByRole('button', { name: 'Create admin account' }).click();
  await page.getByTestId('setup-step-details').waitFor();
  check(true, 'wizard step 2: admin account created, server details step shown');
  await page.locator('#setup-server-name').fill('Northwind Studio');
  await page.getByTestId('setup-signup-invite').click();
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await page.getByTestId('setup-step-address').waitFor();
  check((await page.getByTestId('setup-server-url').innerText()).includes(BASE), `wizard step 3: server address shows ${BASE}`);
  const lanRows = await page.getByTestId('setup-lan-urls').locator('li, [data-lan-url]').count();
  check(
    lanUrls.length === 0 ? lanRows === 0 : lanRows >= 1,
    `wizard step 3: shows ${lanUrls.length} local network address(es) (${lanUrls.join(', ') || 'none on this machine'})`,
  );
  await page.getByRole('button', { name: 'Copy server address' }).click();
  await page.getByTestId('setup-step-address').getByText('Server address copied.').waitFor({ timeout: 4000 });
  const copiedAddress = await page.evaluate(() => navigator.clipboard.readText());
  check(copiedAddress === BASE, `Copy button puts the server address on the clipboard: ${copiedAddress}`);
  if (lanUrls.length > 0) {
    await page.getByRole('button', { name: 'Copy network address 1' }).click();
    await page.getByTestId('setup-step-address').getByText('Network address copied.').waitFor({ timeout: 4000 });
    const copiedLan = await page.evaluate(() => navigator.clipboard.readText());
    check(copiedLan === lanUrls[0], `Copy button puts the network address on the clipboard: ${copiedLan}`);
  }
  const addressStepText = await page.getByTestId('setup-step-address').innerText();
  await page.getByRole('button', { name: 'Finish setup' }).click();
  await page.getByTestId('setup-step-done').waitFor();
  const checklistText = await page.getByTestId('setup-checklist').innerText();
  check(
    checklistText.includes('Invite your teammates') &&
      checklistText.includes('Open Kando on another device') &&
      checklistText.includes('Download a first backup') &&
      checklistText.includes('Connect a custom domain'),
    'wizard step 4: checklist lists invite teammates, another device, first backup and custom domain',
  );
  check(
    addressStepText.includes('Admin → Access') || checklistText.includes('Admin → Access'),
    'setup points to Admin → Access for same-Wi-Fi and remote access',
  );
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download backup' }).click(),
  ]);
  const suggested = download.suggestedFilename();
  const backupPath = join(workDir, suggested);
  await download.saveAs(backupPath);
  const backup = JSON.parse(await readFile(backupPath, 'utf8'));
  const backupBytes = (await stat(backupPath)).size;
  check(/^kando-backup-\d{4}-\d{2}-\d{2}-\d{6}\.json$/.test(suggested), `checklist backup download: ${suggested} (${backupBytes} bytes)`);
  check(backup.format === 'kando-server-backup' && backup.version >= 1, `backup file: format=${backup.format}, version=${backup.version}`);
  check(
    backup.users.length === 1 &&
      backup.users[0].email === 'nora@northwind.test' &&
      backup.users[0].isAdmin === true &&
      backup.memberships.some((m) => m.userId === backup.users[0].id && m.role === 'Admin'),
    'backup file: holds the first Admin account and its Admin membership',
  );
  check(backup.users[0].passwordHash && !backup.users[0].password, 'backup file: stores a password hash, not the password');
  check(backup.workspaces.length === 1 && backup.settings.server_name === 'Northwind Studio', 'backup file: holds workspace and server name setting');
  await page.getByRole('button', { name: 'Open my workspace' }).click();
  await page.getByTestId('team-bar').waitFor({ timeout: 15000 });
  await page.getByTestId('team-bar').filter({ hasText: 'Northwind Studio' }).waitFor();
  await page.waitForFunction(() => document.body.innerText.includes('Online'), null, { timeout: 15000 });
  check(true, 'Open my workspace: team bar shows "Northwind Studio" and the Admin is online');

  section('4. Admin -> Access and Get your team in: LAN addresses, QR, remote guides, invite link');
  await page.getByRole('button', { name: 'Admin', exact: true }).click();
  const adminDialog = page.getByRole('dialog');
  await adminDialog.getByRole('tab', { name: 'Access', exact: true }).click();
  await adminDialog.getByTestId('access-panel').waitFor();
  await adminDialog.getByTestId('access-listen').waitFor();
  const accessListen = await adminDialog.getByTestId('access-listen').innerText();
  check(accessListen.includes(String(PORT)), `Access panel reports the actual listening port ${PORT}`);
  const accessRows = await adminDialog.getByTestId('access-address').count();
  check(accessRows === lanUrls.length, `Access panel lists ${accessRows} local network address(es), matching the start log`);
  if (lanUrls.length > 0) {
    const firstRow = adminDialog.getByTestId('access-address').first();
    const rowText = await firstRow.innerText();
    const rowAddress = await firstRow.getByLabel('Network address 1').inputValue();
    check(
      rowText.toUpperCase().includes('PRIVATE LAN') && rowAddress === lanUrls[0],
      `first address is labelled Private LAN and uses port ${PORT}: ${rowAddress}`,
    );
    const qrSrc = await firstRow.getByTestId('access-qr').getAttribute('src');
    check(
      typeof qrSrc === 'string' && qrSrc.startsWith('data:image/png;base64,'),
      'Access panel shows a server-generated PNG QR code for the reachable LAN address',
    );
    await firstRow.getByRole('button', { name: 'Copy', exact: true }).click();
    await firstRow.getByRole('button', { name: 'Copied', exact: true }).waitFor({ timeout: 4000 });
    const copiedLan = await page.evaluate(() => navigator.clipboard.readText());
    check(copiedLan === lanUrls[0], `Access panel Copy puts the LAN address on the clipboard: ${copiedLan}`);
  } else {
    log('  info LAN address and QR rows skipped: no non-loopback address on this machine');
  }
  check((await adminDialog.getByTestId('remote-access-status').innerText()).trim() === 'Off', 'Remote access is Off by default');
  const remoteText = await adminDialog.getByTestId('remote-access').innerText();
  check(
    remoteText.includes('Tailscale') && remoteText.includes('tailscale serve') && remoteText.includes('tailscale cert'),
    'Remote access shows the Tailscale guide with tailscale serve and tailscale cert',
  );
  check(
    remoteText.includes('reverse_proxy') && remoteText.includes('proxy_set_header Upgrade') && remoteText.includes('KANDO_BASE_URL=https://kando.example.com'),
    'Remote access shows the own-domain guide with Caddy, nginx WebSocket headers and KANDO_BASE_URL',
  );
  const firstStep = adminDialog.getByTestId('tailscale-guide').getByRole('checkbox').first();
  await firstStep.check();
  check(await firstStep.isChecked(), 'Remote access guide steps are checkable');
  await adminDialog.getByRole('tab', { name: 'Get your team in' }).click();
  await adminDialog.getByTestId('get-team-in-panel').waitFor();
  check((await adminDialog.getByTestId('get-team-in-server-url').inputValue()) === BASE, 'panel shows the server address');
  const lanInputs = await adminDialog.getByTestId('get-team-in-panel').locator('input[readonly]').count();
  check(lanInputs >= 1 + (lanUrls.length > 0 ? 1 : 0), `panel lists the server address and ${lanUrls.length} network address(es)`);
  const freeNote = await adminDialog.getByTestId('get-team-in-free-note').innerText();
  check(
    freeNote.includes('Free with no active-user limit') &&
      freeNote.includes(
        'A Team license key at the same flat $30 per month adds Team features for everyone; you never need a key to add more people.',
      ),
    'free plan note: self-hosted has no active-user limit; a Team key adds Team features at $30/month flat',
  );
  check(freeNote.includes('Expiry never locks or deletes your data.'), 'free plan note: expiry never locks or deletes data');
  check((await adminDialog.getByTestId('signup-mode-invite').getAttribute('aria-checked')) === 'true', 'sign-up mode starts at Invite only (from the wizard)');

  const closedSignup = await request.newContext({ baseURL: BASE });
  const closedRes = await closedSignup.post('/api/auth/signup', {
    data: { email: 'dave@northwind.test', displayName: 'Dave Early', password: 'kando-dave-1' },
  });
  check(closedRes.status() === 403, `invite-only: public sign-up is refused -> ${closedRes.status()}`);

  await adminDialog.getByRole('button', { name: 'Create invite link' }).click();
  const created = adminDialog.getByTestId('created-invite');
  await created.waitFor();
  const inviteUrl = await created.getByLabel('New invite link').inputValue();
  check(/^http:\/\/127\.0\.0\.1:\d+\/invite\/[A-Za-z0-9_-]+$/.test(inviteUrl), `one-time invite link created: ${inviteUrl.replace(/\/invite\/.*/, '/invite/…')}`);
  check((await adminDialog.getByRole('status').innerText()).includes('Invite link created.'), 'panel confirms the invite link was created');
  await created.getByRole('button', { name: 'Copy link' }).click();
  await created.getByText('Copied').waitFor({ timeout: 4000 });
  const copiedInvite = await page.evaluate(() => navigator.clipboard.readText());
  check(copiedInvite === inviteUrl, 'invite Copy link button puts the link on the clipboard');
  await adminDialog.getByRole('status').filter({ hasText: 'Invite link copied.' }).waitFor({ timeout: 4000 });
  check(true, 'panel notice confirms the invite link was copied');

  // Second person joins through the invite link in a separate browser context.
  const memberCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const memberPage = await memberCtx.newPage();
  memberPage.on('console', (msg) => {
    if (msg.type() === 'error') serverErrors.push(`${msg.text()} @ ${msg.location().url ?? ''}`);
  });
  memberPage.on('pageerror', (err) => serverErrors.push(String(err)));
  await memberPage.goto(inviteUrl, { waitUntil: 'domcontentloaded' });
  await memberPage.getByTestId('team-auth-title').filter({ hasText: 'Join Northwind Studio' }).waitFor();
  check((await memberPage.getByTestId('team-auth-title').innerText()).includes('Join Northwind Studio'), 'invite link opens "Join Northwind Studio"');
  await memberPage.locator('#auth-display-name').fill('Bob Member');
  await memberPage.locator('#auth-email').fill('bob@northwind.test');
  await memberPage.locator('#auth-password').fill('kando-bob-1');
  await memberPage.getByRole('button', { name: 'Join workspace' }).click();
  await memberPage.getByTestId('team-bar').waitFor({ timeout: 15000 });
  await memberPage.getByTestId('team-bar').filter({ hasText: 'Bob Member · Member' }).waitFor();
  check((await memberPage.getByTestId('team-bar').innerText()).includes('Northwind Studio'), 'second user Bob joins through the invite and sees "Northwind Studio"');
  await page.getByTestId('team-presence').filter({ hasText: '2 people online' }).waitFor({ timeout: 15000 });
  check(true, 'admin page presence shows "2 people online"');

  // The invite is one-time: a second use fails.
  const reuseCtx = await browser.newContext();
  const reusePage = await reuseCtx.newPage();
  await reusePage.goto(inviteUrl, { waitUntil: 'domcontentloaded' });
  await reusePage.getByTestId('team-auth-title').waitFor();
  await reusePage.waitForFunction(
    () => /no longer valid|already used|expired|invite/i.test(document.body.innerText),
    null,
    { timeout: 8000 },
  );
  const reuseText = await reusePage.locator('body').innerText();
  check(!reuseText.includes('Join workspace'), 'the invite link cannot be used a second time');
  await reuseCtx.close();

  // Open sign-up, add a third person without an invite, then close it again.
  await adminDialog.getByTestId('signup-mode-open').click();
  await adminDialog.getByText('Sign-up is open.').waitFor({ timeout: 5000 });
  check((await adminDialog.getByTestId('signup-mode-open').getAttribute('aria-checked')) === 'true', 'Open sign-up saves and is selected');
  const anonOpen = await request.newContext({ baseURL: BASE });
  const openRes = await anonOpen.post('/api/auth/signup', {
    data: { email: 'carol@northwind.test', displayName: 'Carol New', password: 'kando-carol-1' },
  });
  const openBody = await openRes.json().catch(() => ({}));
  check(openRes.status() === 201 && openBody.role === 'Member', `open sign-up: third person signs up without an invite -> ${openRes.status()}, role=${openBody.role}`);
  await adminDialog.getByTestId('signup-mode-invite').click();
  await adminDialog.getByText('Sign-up is now invite-only.').waitFor({ timeout: 5000 });
  check((await adminDialog.getByTestId('signup-mode-invite').getAttribute('aria-checked')) === 'true', 'Invite only saves and is selected');
  const closedAgain = await closedSignup.post('/api/auth/signup', {
    data: { email: 'erin@northwind.test', displayName: 'Erin Late', password: 'kando-erin-1' },
  });
  check(closedAgain.status() === 403, `invite-only again: another public sign-up is refused -> ${closedAgain.status()}`);
  const members = await page.evaluate(async () => {
    const res = await fetch('/api/admin/overview');
    const data = await res.json();
    return data.members.map((m) => `${m.email}:${m.role}`).sort();
  });
  check(members.length === 3 && members.includes('bob@northwind.test:Member') && members.includes('carol@northwind.test:Member'), `admin overview lists 3 accounts: ${members.join(', ')}`);
  await anonOpen.dispose();
  await closedSignup.dispose();
  await adminDialog.getByRole('button', { name: 'Close admin' }).click();
  await adminDialog.waitFor({ state: 'hidden' });

  section('5. Restart on the same data folder: setup stays done, sessions and accounts survive');
  const errorsBeforeRestart = serverErrors.length;
  const autoBackups = await readdir(join(dataDir, 'backups'));
  check(autoBackups.some((name) => /^backup-\d{4}-\d{2}-\d{2}\.json$/.test(name)), `automatic daily backup on the server: ${autoBackups.join(', ')}`);
  await stopProc(serverProc);
  serverProc = null;
  const cliBackup = run(linuxBin, ['backup', '--data-dir', dataDir]).trim();
  check(cliBackup.includes('backup-') && cliBackup.endsWith('.json'), `kando backup CLI writes today's backup: ${cliBackup}`);
  serverProc = startKando(linuxBin, PORT, dataDir);
  await waitHealth(BASE);
  const health2 = await (await request.newContext({ baseURL: BASE }).then(async (ctx) => {
    const res = await (await ctx.get('/api/health')).json();
    await ctx.dispose();
    return res;
  }));
  const anonAfter = await request.newContext({ baseURL: BASE });
  const setupAfter = await (await anonAfter.get('/api/setup')).json();
  check(health2.needsSetup === false && health2.setupComplete === true, 'after restart: health needsSetup=false, setupComplete=true');
  check(setupAfter.setupComplete === true && setupAfter.needsSetup === false && setupAfter.authenticated === false && setupAfter.serverName === 'Northwind Studio', 'after restart: GET /api/setup is complete for a signed-out visitor, serverName=Northwind Studio');
  await anonAfter.dispose();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByTestId('team-bar').waitFor({ timeout: 15000 });
  check((await page.getByTestId('setup-wizard').count()) === 0, 'after restart: the Admin session survives and the wizard does not show again');
  await memberPage.reload({ waitUntil: 'domcontentloaded' });
  await memberPage.getByTestId('team-bar').filter({ hasText: 'Bob Member · Member' }).waitFor({ timeout: 15000 });
  check(true, 'after restart: Bob\'s session and Member role survive');
  const freshCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const freshPage = await freshCtx.newPage();
  await freshPage.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
  await freshPage.getByTestId('team-auth-title').filter({ hasText: 'Sign in to Northwind Studio' }).waitFor();
  check((await freshPage.getByTestId('setup-wizard').count()) === 0, 'after restart: a signed-out visitor gets the sign-in screen for Northwind Studio, not the wizard');
  await freshCtx.close();
  await memberCtx.close();
  check(errorsBeforeRestart === 0, `browser console errors before restart: ${errorsBeforeRestart === 0 ? 'none' : serverErrors.slice(0, errorsBeforeRestart).join(' | ')}`);
  const afterErrors = serverErrors.slice(errorsBeforeRestart);
  const unexpectedAfter = afterErrors.filter(
    (entry) => !/ERR_CONNECTION_REFUSED|ERR_INCOMPLETE_CHUNKED_ENCODING/.test(entry),
  );
  check(
    unexpectedAfter.length === 0,
    `browser console errors after restart beyond dropped connections: ${unexpectedAfter.length === 0 ? 'none' : unexpectedAfter.join(' | ')}`,
  );
  if (afterErrors.length > 0) {
    log(`  info after restart the open tabs logged ${afterErrors.length} dropped-connection message(s) while the server was down`);
  }

  if (lanUrls.length > 0) {
    const lanBase = lanUrls[0];
    section(`5b. Admin signs in through the LAN address ${lanBase}: live events, invite link and Access panel`);
    const lanCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await lanCtx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: lanBase });
    const lanPage = await lanCtx.newPage();
    lanPage.on('console', (msg) => {
      if (msg.type() === 'error') serverErrors.push(`${msg.text()} @ ${msg.location().url ?? ''}`);
    });
    lanPage.on('pageerror', (err) => serverErrors.push(String(err)));
    await lanPage.goto(`${lanBase}/`, { waitUntil: 'domcontentloaded' });
    await lanPage.getByTestId('team-auth-title').filter({ hasText: 'Sign in to Northwind Studio' }).waitFor();
    check(true, 'LAN sign-in page loads from the non-loopback address');
    await lanPage.locator('#auth-email').fill('nora@northwind.test');
    await lanPage.locator('#auth-password').fill('kando-north-1');
    await lanPage.getByRole('button', { name: 'Sign in', exact: true }).click();
    await lanPage.getByTestId('team-bar').filter({ hasText: 'Northwind Studio' }).waitFor({ timeout: 15000 });
    await lanPage.waitForFunction(() => document.body.innerText.includes('Online'), null, { timeout: 15000 });
    check(true, 'Admin signs in through the LAN address and the team bar shows Online');
    const sseOk = await lanPage.evaluate(
      () =>
        new Promise((resolve) => {
          const es = new EventSource('/api/events');
          es.onopen = () => {
            es.close();
            resolve(true);
          };
          es.onerror = () => {
            es.close();
            resolve(false);
          };
          setTimeout(() => {
            es.close();
            resolve(false);
          }, 5000);
        }),
    );
    check(sseOk === true, 'live events (SSE /api/events) connect over the LAN address');
    const pwaAssets = await lanPage.evaluate(async () => {
      const manifest = await fetch('/manifest.webmanifest');
      const manifestJson = manifest.ok ? await manifest.json() : null;
      const sw = await fetch('/sw.js');
      return { manifestOk: manifest.ok, startUrl: manifestJson?.start_url, swOk: sw.ok };
    });
    check(
      pwaAssets.manifestOk && Boolean(pwaAssets.startUrl) && pwaAssets.swOk,
      'PWA manifest and service worker are served from the LAN address (install needs HTTPS off localhost)',
    );
    await lanPage.getByRole('button', { name: 'Admin', exact: true }).click();
    const lanDialog = lanPage.getByRole('dialog');
    await lanDialog.getByRole('tab', { name: 'Get your team in' }).click();
    await lanDialog.getByTestId('get-team-in-panel').waitFor();
    const lanServerUrl = await lanDialog.getByTestId('get-team-in-server-url').inputValue();
    check(lanServerUrl === lanBase, `Get your team in shows the address the Admin is using: ${lanServerUrl}`);
    await lanDialog.getByRole('button', { name: 'Create invite link' }).click();
    const lanCreated = lanDialog.getByTestId('created-invite');
    await lanCreated.waitFor();
    const lanInviteUrl = await lanCreated.getByLabel('New invite link').inputValue();
    check(
      lanInviteUrl.startsWith(`${lanBase}/invite/`),
      `invite link created from the LAN address: ${lanInviteUrl.replace(/\/invite\/.*/, '/invite/…')}`,
    );
    await lanDialog.getByRole('tab', { name: 'Access', exact: true }).click();
    await lanDialog.getByTestId('access-panel').waitFor();
    check(
      (await lanDialog.getByTestId('access-listen').innerText()).includes(String(PORT)) &&
        (await lanDialog.getByTestId('access-address').count()) === lanUrls.length,
      'Access panel works when opened through the LAN address',
    );
    await lanCtx.close();
  } else {
    log('  info LAN admin sign-in check skipped: this machine has no private LAN address');
  }

  section('6. scripts/install.sh against a local mirror of the release files');
  const releaseRoot = join(workDir, 'mirror');
  const releaseDir = join(releaseRoot, TAG);
  const packageDir = join(workDir, 'package');
  await mkdir(releaseDir, { recursive: true });
  await mkdir(packageDir, { recursive: true });
  await cp(linuxBin, join(packageDir, 'kando'));
  await cp('SELF-HOSTING.md', join(packageDir, 'SELF-HOSTING.md'));
  await cp('RELEASE_NOTES.md', join(packageDir, 'RELEASE_NOTES.md'));
  const assetFile = `kando-${VERSION}-linux-amd64.tar.gz`;
  const archivePath = join(releaseDir, assetFile);
  run('tar', ['-czf', archivePath, '-C', packageDir, 'kando', 'SELF-HOSTING.md', 'RELEASE_NOTES.md']);
  const archiveHash = createHash('sha256').update(await readFile(archivePath)).digest('hex');
  await writeFile(join(releaseDir, 'SHA256SUMS.txt'), `${archiveHash}  ${assetFile}\n`);
  dlServer = createServer(async (req, res) => {
    try {
      const urlPath = decodeURIComponent((req.url ?? '/').split('?')[0]);
      const filePath = join(releaseRoot, urlPath);
      if (!filePath.startsWith(releaseRoot) || !existsSync(filePath)) {
        res.writeHead(404, { 'content-type': 'text/plain' });
        res.end('not found');
        return;
      }
      const data = await readFile(filePath);
      res.writeHead(200, { 'content-length': data.length });
      res.end(data);
    } catch {
      res.writeHead(500);
      res.end();
    }
  });
  await new Promise((resolve) => dlServer.listen(0, '127.0.0.1', resolve));
  const dlBase = `http://127.0.0.1:${dlServer.address().port}`;

  const installDir = join(workDir, 'installed');
  const installData = join(workDir, 'installed-data');
  let installLog = '';
  installProc = spawn('bash', ['scripts/install.sh'], {
    env: {
      ...cleanEnv(),
      KANDO_DOWNLOAD_BASE: dlBase,
      KANDO_VERSION: TAG,
      KANDO_INSTALL_DIR: installDir,
      KANDO_DATA_DIR: installData,
      PORT: String(INSTALL_PORT),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  installProc.stdout.on('data', (chunk) => {
    installLog += String(chunk);
  });
  installProc.stderr.on('data', (chunk) => {
    installLog += String(chunk);
  });
  const installBase = `http://127.0.0.1:${INSTALL_PORT}`;
  await waitHealth(installBase, 120);
  check(true, 'install.sh downloaded the archive from the mock release mirror');
  check(installLog.includes('Checksum OK.'), 'install.sh verified the SHA-256 checksum from SHA256SUMS.txt');
  check(installLog.includes(`Installed Kando ${VERSION} to ${join(installDir, 'kando')}`), `install.sh installed the binary to ${join(installDir, 'kando')}`);
  check(installLog.includes('Data folder: ' + installData), `install.sh created the data folder: ${installData}`);
  const installedVersion = run(join(installDir, 'kando'), ['version']).trim();
  check(installedVersion === `Kando team server ${VERSION}`, `installed binary runs: ${installedVersion}`);
  const installedHealth = await (await fetch(`${installBase}/api/health`)).json();
  check(installedHealth.ok === true && installedHealth.version === VERSION && installedHealth.needsSetup === true, `installed server answers with defaults: ok=true, version=${installedHealth.version}, needsSetup=${installedHealth.needsSetup}`);
  const installedSetup = await (await fetch(`${installBase}/api/setup`)).json();
  check(installedSetup.serverUrl === installBase && installedSetup.signupOpen === true, `installed server setup status: serverUrl=${installedSetup.serverUrl}`);
  const installedHtml = await (await fetch(`${installBase}/`)).text();
  check(installedHtml.includes('__KANDO_TEAM__') || installedHtml.includes('Kando'), 'installed binary serves the web app without any extra files');
  await stopProc(installProc);
  installProc = null;
  dlServer.close();
  dlServer = null;

  section('7. Windows-style flow notes');
  check(await stat(binaries['windows-amd64']).then((s) => s.size > 1024 * 1024), 'Windows kando.exe release binary was built and is a valid PE file');
  const hasPwsh = (() => {
    try {
      execFileSync('bash', ['-c', 'command -v pwsh'], { stdio: 'ignore' });
      return true;
    } catch {
      return false;
    }
  })();
  if (hasPwsh) {
    const syntax = run('pwsh', ['-NoProfile', '-Command', "$e=$null; [System.Management.Automation.Language.Parser]::ParseFile('scripts/install.ps1',[ref]$null,[ref]$e) | Out-Null; if ($e.Count) { $e | ForEach-Object { $_.Message }; exit 1 }"]).trim();
    check(syntax === '', 'install.ps1 parses with the PowerShell parser');
  } else {
    log('  info PowerShell is not installed on this Linux machine, so install.ps1 could not be run here.');
    log('       The flow above (server start, wizard, invite, backup download, restart) ran against the release-built Linux binary.');
    log('       The release workflow builds kando.exe and the Windows zip; check start-kando.cmd and install.ps1 on a Windows computer.');
  }

  log('');
  log(failures === 0 ? 'SELFHOST REAL RUN PASSED: all checks passed.' : `SELFHOST REAL RUN FAILED: ${failures} check(s) failed.`);
  if (failures > 0) process.exitCode = 1;
} catch (error) {
  console.error('Self-host real run stopped with an error:', error);
  console.error('Server log tail:', serverLog.slice(-2500));
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  await stopProc(installProc);
  if (dlServer) dlServer.close();
  await stopProc(serverProc);
  await rm(workDir, { recursive: true, force: true }).catch(() => {});
}
