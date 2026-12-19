// Captures the fresh README gallery from the current build.
// Usage: npm run build && node scripts/capture-readme-gallery.mjs
// Starts the built preview server and a fresh team server; writes PNGs to
// screenshots/readme/.
import { chromium, request } from '@playwright/test';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const OUT = 'screenshots/readme';
await mkdir(OUT, { recursive: true });

const PREVIEW_PORT = 4173;
const BASE = `http://127.0.0.1:${PREVIEW_PORT}`;
const TEAM_PORT = 18089;
const TEAM_BASE = `http://127.0.0.1:${TEAM_PORT}`;

const preview = spawn(
  'npm',
  ['run', 'preview', '--', '--host', '127.0.0.1', '--port', String(PREVIEW_PORT)],
  { stdio: 'ignore', detached: false },
);

const waitFor = async (url, attempts = 100) => {
  for (let index = 0; index < attempts; index += 1) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out waiting for ${url}`);
};

const browser = await chromium.launch();
const errors = [];
const settle = async (page, ms = 450) => {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(ms);
};
const shot = async (page, name) => {
  await page.screenshot({ path: `${OUT}/${name}.png` });
  console.log(`saved ${name}.png`);
};
const openPage = async (viewport, options = {}) => {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 1,
    colorScheme: 'light',
    reducedMotion: 'reduce',
    ...(options.mobile ? { isMobile: true, hasTouch: true } : {}),
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  return { context, page };
};
const openBoard = async (page, base = BASE) => {
  await page.goto(`${base}/#/board/board-product-launch`, { waitUntil: 'domcontentloaded' });
  await page.locator('[data-shell="kando"]').waitFor({ timeout: 25_000 });
  await page.locator('[data-list-id]').first().waitFor();
  await settle(page);
};

let teamServer;
let teamData;
let feedServer;
try {
  await waitFor(`${BASE}/`);

  // Home
  {
    const { context, page } = await openPage({ width: 1440, height: 900 });
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('home-view').waitFor();
    await settle(page, 600);
    await shot(page, 'home');
    await context.close();
  }

  // Board
  {
    const { context, page } = await openPage({ width: 1440, height: 900 });
    await openBoard(page);
    await settle(page, 500);
    await shot(page, 'board');
    await context.close();
  }

  // Inbox and Planner pages
  {
    const { context, page } = await openPage({ width: 1440, height: 900 });
    await openBoard(page);
    const workspaceMenu = page.locator('header').getByRole('button', { name: 'Workspace menu' });
    await workspaceMenu.click();
    await page.getByRole('menuitem', { name: 'Inbox', exact: true }).click();
    await page.getByRole('heading', { name: 'Inbox', exact: true }).waitFor();
    await settle(page, 500);
    await shot(page, 'inbox');

    await workspaceMenu.click();
    await page.getByRole('menuitem', { name: 'Planner', exact: true }).click();
    await page.getByRole('heading', { name: 'Planner', exact: true }).waitFor();
    await settle(page, 500);
    await shot(page, 'planner');
    await context.close();
  }

  // Automation builder
  {
    const { context, page } = await openPage({ width: 1440, height: 900 });
    await openBoard(page);
    await page.getByRole('button', { name: 'Board menu' }).click();
    await page.getByRole('menuitem', { name: 'Automation' }).click();
    const panel = page
      .getByRole('dialog')
      .filter({ has: page.getByRole('button', { name: 'Close automation' }) });
    await panel.waitFor();
    await panel.getByRole('button', { name: 'New rule' }).click();
    await panel.getByRole('textbox', { name: 'Rule name' }).fill('Ready to ship: notify Mira');
    await panel.getByRole('combobox', { name: 'Trigger', exact: true }).selectOption('card_moved_to_list');
    await panel.getByRole('combobox', { name: 'Trigger list' }).selectOption({ label: 'Ready to ship' });
    await panel.getByRole('button', { name: 'Add condition' }).click();
    await panel.getByRole('combobox', { name: 'Condition 1 type' }).selectOption('has_label');
    await panel.getByRole('combobox', { name: 'Condition 1 label' }).selectOption({ label: 'Rose' });
    await panel.locator('select[aria-label="Action 1 type"]').selectOption('add_comment');
    await panel
      .getByRole('textbox', { name: 'Action 1 comment' })
      .fill('Ready for hand-off. Check the launch checklist before you start.');
    await panel.getByRole('button', { name: 'Add action' }).click();
    await panel.getByRole('combobox', { name: 'Action 2 type' }).selectOption('assign_member');
    await panel.getByRole('combobox', { name: 'Action 2 member' }).selectOption({ label: 'Mira' });
    await settle(page, 500);
    await shot(page, 'automation-builder');
    await context.close();
  }

  // Dashboard and Timeline
  {
    const { context, page } = await openPage({ width: 1440, height: 900 });
    await openBoard(page);
    await page.getByRole('tab', { name: 'Dashboard', exact: true }).click();
    await page.getByTestId('board-dashboard').waitFor();
    await settle(page, 550);
    await shot(page, 'dashboard');

    await page.getByRole('tab', { name: 'Timeline view' }).click();
    await page.getByTestId('timeline-view').waitFor();
    await page.getByRole('region', { name: 'Timeline chart, scroll horizontally' }).waitFor();
    await settle(page, 550);
    await shot(page, 'timeline');
    await context.close();
  }

  // Reports
  {
    const { context, page } = await openPage({ width: 1440, height: 900 });
    await page.goto(`${BASE}/#/reports`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'Reports', level: 1 }).waitFor();
    await settle(page, 600);
    await shot(page, 'reports');
    await context.close();
  }

  // Card detail
  {
    const { context, page } = await openPage({ width: 1440, height: 900 });
    await openBoard(page);
    await page.getByRole('button', { name: 'Open card: Design the onboarding checklist' }).click();
    const dialog = page.getByRole('dialog', { name: 'Card: Design the onboarding checklist' });
    await dialog.waitFor();
    await settle(page, 550);
    await shot(page, 'card-detail');
    await context.close();
  }

  // Trello import
  {
    const { context, page } = await openPage({ width: 1440, height: 900 });
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Import from Trello', exact: true }).click();
    const dialog = page
      .getByRole('dialog')
      .filter({ has: page.getByRole('heading', { name: 'Import from Trello' }) });
    await dialog.waitFor();
    await dialog.getByLabel('Trello export JSON file').setInputFiles('e2e/fixtures/trello-sample.json');
    await dialog.getByTestId('trello-import-preview').waitFor();
    await settle(page, 500);
    await shot(page, 'trello-import');
    await context.close();
  }

  // Learn Kando guide
  {
    const { context, page } = await openPage({ width: 1440, height: 900 });
    await page.goto(`${BASE}/#/learn`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('learn-view').waitFor();
    await settle(page, 600);
    await shot(page, 'learn-guide');
    await context.close();
  }

  // Phone: home, board and card detail
  {
    const { context, page } = await openPage({ width: 390, height: 844 }, { mobile: true });
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('home-view').waitFor();
    await settle(page, 550);
    await shot(page, 'phone-home');

    await openBoard(page);
    await settle(page, 500);
    await shot(page, 'phone-board');

    await page.getByRole('button', { name: 'Show list In progress' }).click();
    await settle(page, 450);
    await page.getByRole('button', { name: 'Open card: Design the onboarding checklist' }).click();
    const dialog = page.getByRole('dialog', { name: 'Card: Design the onboarding checklist' });
    await dialog.waitFor();
    await settle(page, 550);
    await shot(page, 'phone-card-detail');
    await context.close();
  }

  // Team admin and Admin updates from a fresh team server with the sample update feed.
  const updateFeedBody = await readFile('e2e/fixtures/updates.json');
  feedServer = createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/updates.json') {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(updateFeedBody);
      return;
    }
    res.writeHead(404);
    res.end('Not found.');
  });
  await new Promise((resolve) => feedServer.listen(0, '127.0.0.1', resolve));
  const feedPort = feedServer.address().port;
  teamData = await mkdtemp(join(tmpdir(), 'kando-readme-team-'));
  teamServer = spawn(
    'server/kando',
    ['serve', '--port', String(TEAM_PORT), '--data-dir', teamData],
    {
      env: {
        ...process.env,
        KANDO_WEB_DIR: 'dist',
        KANDO_UPDATE_FEED: `http://127.0.0.1:${feedPort}/updates.json`,
      },
      stdio: 'ignore',
    },
  );
  await waitFor(`${TEAM_BASE}/api/health`);

  {
    const { context, page } = await openPage({ width: 1440, height: 900 });
    await page.goto(`${TEAM_BASE}/`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('setup-wizard').waitFor();
    await page.locator('#setup-name').fill('Ada Lovelace');
    await page.locator('#setup-email').fill('ada@example.com');
    await page.locator('#setup-password').fill('kando-team-1');
    await page.getByRole('button', { name: 'Create admin account' }).click();
    await page.getByTestId('setup-step-details').waitFor();
    await page.locator('#setup-server-name').fill('Studio Nine');
    await page.getByRole('radio', { name: /Invite only/ }).click();
    await page.getByRole('button', { name: 'Save and continue' }).click();
    await page.getByTestId('setup-step-address').waitFor();
    await page.getByRole('button', { name: 'Finish setup' }).click();
    await page.getByTestId('setup-step-done').waitFor();
    await page.getByRole('button', { name: 'Open my workspace' }).click();
    await page.getByTestId('team-bar').waitFor();
    await context.close();
  }

  const seed = await request.newContext({ baseURL: TEAM_BASE });
  const seedLogin = await seed.post('/api/auth/login', {
    data: { email: 'ada@example.com', password: 'kando-team-1' },
  });
  if (!seedLogin.ok()) throw new Error(`Team seed login failed: ${seedLogin.status()}`);
  for (const member of [
    { email: 'bob@example.com', displayName: 'Bob Chen', password: 'kando-team-2', role: 'Member' },
    { email: 'priya@example.com', displayName: 'Priya Nair', password: 'kando-team-3', role: 'Member' },
    { email: 'dan@example.com', displayName: 'Dan Okafor', password: 'kando-team-4', role: 'Observer' },
    { email: 'erin@example.com', displayName: 'Erin Moss', password: 'kando-team-5', role: 'Guest' },
  ]) {
    const res = await seed.post('/api/admin/members', { data: member });
    if (!res.ok()) throw new Error(`Team seed member failed: ${res.status()}`);
  }
  await seed.dispose();

  {
    const { context, page } = await openPage({ width: 1440, height: 900 });
    await page.goto(`${TEAM_BASE}/`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('team-auth-title').filter({ hasText: 'Sign in to' }).waitFor();
    await page.locator('#auth-email').fill('ada@example.com');
    await page.locator('#auth-password').fill('kando-team-1');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByTestId('team-bar').waitFor();
    await page.waitForFunction(
      () => document.querySelector('[data-testid="team-status"]')?.textContent?.includes('Online'),
      null,
      { timeout: 15000 },
    );
    await page.getByTestId('update-banner').waitFor({ state: 'visible', timeout: 15000 });
    await page.getByRole('button', { name: 'Admin', exact: true }).click();
    const adminDialog = page.getByRole('dialog');
    await adminDialog.getByTestId('entitlements-card').waitFor();
    await adminDialog.getByTestId('admin-member-row').first().waitFor();
    await settle(page, 500);
    await shot(page, 'team-admin');

    await adminDialog.getByRole('tab', { name: 'Updates', exact: true }).click();
    await adminDialog.getByTestId('updates-panel').waitFor();
    await adminDialog.getByTestId('updates-current-version').waitFor();
    await settle(page, 600);
    await shot(page, 'admin-updates');
    await context.close();
  }
} finally {
  await browser.close().catch(() => {});
  preview.kill('SIGTERM');
  if (teamServer) {
    teamServer.kill('SIGTERM');
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 2000);
      teamServer.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
  if (feedServer) await new Promise((resolve) => feedServer.close(resolve));
  if (teamData) await rm(teamData, { recursive: true, force: true }).catch(() => {});
}

if (errors.length > 0) {
  console.log(`Console messages (${errors.length}):`);
  for (const line of errors.slice(0, 12)) console.log(`  ${line}`);
}
console.log('README gallery capture done.');
