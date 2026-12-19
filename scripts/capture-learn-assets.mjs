#!/usr/bin/env node
/**
 * Captures the real app media used by Learn Kando.
 *
 * Usage:
 *   npm run dev -- --host 127.0.0.1            # in another terminal
 *   LEARN_FFMPEG=/path/to/ffmpeg node scripts/capture-learn-assets.mjs local
 *   node scripts/capture-learn-assets.mjs screens
 *   LEARN_TEAM_BASE=http://127.0.0.1:8099 node scripts/capture-learn-assets.mjs team
 *
 * `local` captures lesson images and looping clips from local mode.
 * `screens` captures the fresh 1440 and 390 gallery screenshots.
 * `team` captures the AI access and Admin lesson images from a fresh team server.
 * Clips are recorded with Playwright and transcoded to small muted H.264 MP4 files.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = path.join(ROOT, 'public', 'learn');
const SCREEN_DIR = path.join(ROOT, 'screenshots');
const RAW_DIR = path.join(os.tmpdir(), 'kando-learn-raw');
const BASE = process.env.LEARN_BASE_URL ?? 'http://127.0.0.1:5173';
const TEAM_BASE = process.env.LEARN_TEAM_BASE ?? '';
const MODE = process.argv[2] ?? 'all';

const ASSET_VIEWPORT = { width: 1440, height: 900 };
const ASSET_SCALE = 2 / 3; // 1440x900 CSS pixels become a crisp 960x600 image.

function ensureDirs() {
  fs.mkdirSync(PUBLIC_DIR, { recursive: true });
  fs.mkdirSync(SCREEN_DIR, { recursive: true });
  fs.mkdirSync(RAW_DIR, { recursive: true });
}

function findFfmpeg() {
  if (process.env.LEARN_FFMPEG) return process.env.LEARN_FFMPEG;
  const found = spawnSync('which', ['ffmpeg'], { encoding: 'utf8' });
  if (found.status === 0 && found.stdout.trim()) return found.stdout.trim();
  return null;
}

function runFfmpeg(ffmpeg, args) {
  const result = spawnSync(ffmpeg, args, { encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(`ffmpeg failed (${result.status}): ${result.stderr.slice(-800)}`);
  }
}

async function settle(page, ms = 320) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(ms);
}

async function shot(page, filename, dir = PUBLIC_DIR) {
  await settle(page);
  await page.screenshot({ path: path.join(dir, filename) });
  console.log(`  saved ${path.relative(ROOT, path.join(dir, filename))}`);
}

async function openPage(browser, hash = '#/', options = {}) {
  const context = await browser.newContext({
    viewport: ASSET_VIEWPORT,
    deviceScaleFactor: ASSET_SCALE,
    colorScheme: 'light',
    reducedMotion: 'no-preference',
    ...options,
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.goto(`${options.baseUrl ?? BASE}/${hash}`, { waitUntil: 'domcontentloaded' });
  await page.locator('[data-shell="kando"]').waitFor({ timeout: 25_000 });
  await settle(page, 350);
  return { context, page, errors };
}

async function waitForBoard(page) {
  await page.locator('[data-list-id]').first().waitFor({ timeout: 20_000 });
  await settle(page, 450);
}

async function closeSidePanes(page) {
  for (const pane of ['inbox', 'planner']) {
    const button = page.getByTestId(`pane-toggle-${pane}`);
    if ((await button.count()) > 0 && (await button.getAttribute('aria-pressed')) === 'true') {
      await button.click();
      await page.waitForTimeout(420);
    }
  }
}

async function captureClip(browser, ffmpeg, name, hash, spec) {
  if (!ffmpeg) throw new Error('Set LEARN_FFMPEG or put ffmpeg on PATH to capture clips.');
  const rawDir = path.join(RAW_DIR, `${name}-${Date.now()}`);
  fs.mkdirSync(rawDir, { recursive: true });
  const context = await browser.newContext({
    viewport: ASSET_VIEWPORT,
    deviceScaleFactor: ASSET_SCALE,
    colorScheme: 'light',
    reducedMotion: 'no-preference',
    recordVideo: { dir: rawDir, size: { width: 960, height: 600 } },
  });
  const page = await context.newPage();
  const video = page.video();
  const t0 = Date.now();
  await page.goto(`${BASE}/${hash}`, { waitUntil: 'domcontentloaded' });
  await page.locator('[data-shell="kando"]').waitFor({ timeout: 25_000 });
  await settle(page, 400);
  if (spec.ready) await spec.ready(page);
  await page.waitForTimeout(450);
  const actionStart = Date.now();
  await spec.run(page);
  await page.waitForTimeout(550);
  const actionEnd = Date.now();
  const poster = spec.poster ?? `${name}-poster.png`;
  await page.screenshot({ path: path.join(PUBLIC_DIR, poster) });
  await context.close();
  const rawPath = await video.path();
  const target = path.join(PUBLIC_DIR, `${name}.mp4`);
  const startSeconds = Math.max(0, (actionStart - t0) / 1000 - 0.18);
  const durationSeconds = Math.max(1.2, (actionEnd - actionStart) / 1000 + 0.35);
  runFfmpeg(ffmpeg, [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-ss',
    startSeconds.toFixed(2),
    '-i',
    rawPath,
    '-t',
    durationSeconds.toFixed(2),
    '-an',
    '-vf',
    'fps=20',
    '-c:v',
    'libx264',
    '-preset',
    'slow',
    '-crf',
    '31',
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    '+faststart',
    target,
  ]);
  const size = fs.statSync(target).size;
  console.log(
    `  clip ${path.relative(ROOT, target)} (${(size / 1024).toFixed(0)} KB, ${durationSeconds.toFixed(1)}s)`,
  );
}

async function captureLocalMedia(browser) {
  console.log('Capturing local lesson screens...');
  const ffmpeg = findFfmpeg();

  // Home
  {
    const { context, page } = await openPage(browser, '#/');
    await page.getByTestId('home-view').waitFor();
    await shot(page, 'home.png');
    await context.close();
  }

  // Card detail
  {
    const { context, page } = await openPage(
      browser,
      '#/board/board-product-launch?card=card-onboarding-checklist',
    );
    await page.getByRole('dialog').first().waitFor();
    await settle(page, 500);
    await shot(page, 'card-detail.png');
    await context.close();
  }

  // Quick capture
  {
    const { context, page } = await openPage(browser, '#/');
    await page.getByTestId('home-view').waitFor();
    await page.getByRole('button', { name: /Quick capture a card/i }).click();
    await page.locator('#quick-capture-title').waitFor();
    await shot(page, 'quick-capture.png');
    await context.close();
  }

  // Lists and columns (Studio ops, full board)
  {
    const { context, page } = await openPage(browser, '#/board/board-studio-ops');
    await waitForBoard(page);
    await closeSidePanes(page);
    await shot(page, 'board-lists.png');
    await context.close();
  }

  // Card with labels, due date and priority
  {
    const { context, page } = await openPage(
      browser,
      '#/board/board-product-launch?card=card-pricing-page',
    );
    await page.getByRole('dialog').first().waitFor();
    await settle(page, 500);
    await shot(page, 'card-labels.png');
    await context.close();
  }

  // Card with checklists and subtasks
  {
    const { context, page } = await openPage(
      browser,
      '#/board/board-product-launch?card=card-onboarding-checklist',
    );
    await page.getByRole('dialog').first().waitFor();
    await settle(page, 500);
    const dialog = page.getByRole('dialog').first();
    const checklistTitle = dialog.locator('input[aria-label^="Checklist name:"]').first();
    if ((await checklistTitle.count()) > 0) {
      await checklistTitle.evaluate((el) => {
        const scroller = el.closest('.kando-scroll');
        if (!scroller) return;
        scroller.scrollTop += el.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 58;
      });
      await page.waitForTimeout(450);
    }
    await shot(page, 'card-checklist.png');
    await context.close();
  }

  // Cover picker
  {
    const { context, page } = await openPage(browser, '#/');
    await page.getByTestId('home-view').waitFor();
    await page.getByRole('button', { name: 'Board actions for Product launch' }).click();
    await page.getByRole('menuitem', { name: 'Change cover' }).click();
    await page.locator('#cover-dialog-title').waitFor();
    await shot(page, 'cover-picker.png');
    await context.close();
  }

  // Saved filters
  {
    const { context, page } = await openPage(browser, '#/board/board-product-launch');
    await waitForBoard(page);
    await closeSidePanes(page);
    await page.getByRole('button', { name: 'Filter cards' }).click();
    const panel = page.getByTestId('filter-panel');
    await panel.waitFor();
    await panel.getByRole('button', { name: /^Labels/ }).click();
    const labelGroup = panel.getByRole('group', { name: 'Filter by label' });
    await labelGroup.getByRole('button').first().click();
    await panel.getByRole('button', { name: 'Save this filter' }).click();
    await page.locator('#saved-filter-name').fill('Launch focus');
    await panel.getByRole('button', { name: 'Save filter' }).click();
    await panel.getByRole('list', { name: 'Saved filters' }).waitFor();
    await shot(page, 'saved-filters.png');
    await context.close();
  }

  // Board view (Product launch, full board)
  {
    const { context, page } = await openPage(browser, '#/board/board-product-launch');
    await waitForBoard(page);
    await closeSidePanes(page);
    await shot(page, 'board-view.png');
    await context.close();
  }

  // Timeline
  {
    const { context, page } = await openPage(browser, '#/board/board-product-launch');
    await waitForBoard(page);
    await closeSidePanes(page);
    await page.getByRole('tab', { name: /Timeline/i }).click();
    await page.waitForTimeout(700);
    await shot(page, 'timeline.png');
    await context.close();
  }

  // Calendar
  {
    const { context, page } = await openPage(browser, '#/board/board-product-launch');
    await waitForBoard(page);
    await closeSidePanes(page);
    await page.getByRole('tab', { name: /Calendar/i }).click();
    await page.waitForTimeout(700);
    await shot(page, 'calendar.png');
    await context.close();
  }

  // Dashboard
  {
    const { context, page } = await openPage(browser, '#/board/board-product-launch');
    await waitForBoard(page);
    await closeSidePanes(page);
    await page.getByRole('tab', { name: /Dashboard/i }).click();
    await page.waitForTimeout(800);
    await shot(page, 'dashboard.png');
    await context.close();
  }

  // Inbox, activity, my cards, reports
  {
    const { context, page } = await openPage(browser, '#/inbox');
    await page.getByTestId('inbox-view').waitFor();
    await shot(page, 'inbox.png');
    await context.close();
  }
  {
    const { context, page } = await openPage(browser, '#/activity');
    await page.getByRole('heading', { name: /Activity/i }).first().waitFor();
    await shot(page, 'activity.png');
    await context.close();
  }
  {
    const { context, page } = await openPage(browser, '#/my-cards');
    await page.getByRole('heading', { name: /My cards/i }).first().waitFor();
    await shot(page, 'my-cards.png');
    await context.close();
  }
  {
    const { context, page } = await openPage(browser, '#/reports');
    await page.getByRole('heading', { name: /Reports/i }).first().waitFor();
    await shot(page, 'reports.png');
    await context.close();
  }

  // Automation panel
  {
    const { context, page } = await openPage(browser, '#/board/board-product-launch');
    await waitForBoard(page);
    await page.getByRole('button', { name: 'Board menu' }).click();
    await page.getByRole('menuitem', { name: 'Automation' }).click();
    await page.getByTestId('automation-panel').waitFor();
    await settle(page, 500);
    await shot(page, 'automation.png');
    await context.close();
  }

  // Templates, Trello import, shortcuts
  {
    const { context, page } = await openPage(browser, '#/');
    await page.getByTestId('home-view').waitFor();
    await page.getByRole('button', { name: /New from template/i }).click();
    await page.locator('#templates-title').waitFor();
    await shot(page, 'templates.png');
    await context.close();
  }
  {
    const { context, page } = await openPage(browser, '#/');
    await page.getByTestId('home-view').waitFor();
    await page.getByRole('button', { name: /Import from Trello/i }).first().click();
    await page.locator('#trello-import-title').waitFor();
    await shot(page, 'trello-import.png');
    await context.close();
  }
  {
    const { context, page } = await openPage(browser, '#/');
    await page.getByTestId('home-view').waitFor();
    await page.keyboard.press('?');
    await page.locator('#shortcuts-title').waitFor();
    await shot(page, 'shortcuts.png');
    await context.close();
  }

  // Phone lesson image
  {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 1.5,
      isMobile: true,
      hasTouch: true,
      colorScheme: 'light',
    });
    const page = await context.newPage();
    await page.goto(`${BASE}/#/board/board-product-launch`, { waitUntil: 'domcontentloaded' });
    await page.locator('[data-shell="kando"]').waitFor({ timeout: 25_000 });
    await waitForBoard(page);
    await page.screenshot({ path: path.join(PUBLIC_DIR, 'phone.png') });
    console.log('  saved public/learn/phone.png');
    await context.close();
  }

  console.log('Capturing looping clips...');

  // Drag a card
  await captureClip(browser, ffmpeg, 'drag-card', '#/board/board-product-launch', {
    ready: async (page) => {
      await waitForBoard(page);
      await closeSidePanes(page);
    },
    run: async (page) => {
      const source = page.locator('[data-card-id="card-pricing-page"]');
      await source.hover();
      await page.waitForTimeout(350);
      const handle = source.getByRole('button', { name: 'Drag card Refresh the pricing page' });
      const handleBox = await handle.boundingBox();
      const target = page.locator('[data-card-id="card-onboarding-checklist"]');
      const targetBox = await target.boundingBox();
      if (!handleBox || !targetBox) throw new Error('Could not measure drag source or target');
      const startX = handleBox.x + handleBox.width / 2;
      const startY = handleBox.y + handleBox.height / 2;
      const endX = targetBox.x + targetBox.width / 2;
      const endY = targetBox.y + Math.min(targetBox.height * 0.3, 90);
      await page.mouse.move(startX, startY);
      await page.mouse.down();
      await page.mouse.move(startX + 10, startY + 8, { steps: 4 });
      for (let step = 1; step <= 28; step += 1) {
        const t = step / 28;
        const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        await page.mouse.move(startX + (endX - startX) * ease, startY + (endY - startY) * ease);
        await page.waitForTimeout(18);
      }
      await page.waitForTimeout(350);
      await page.mouse.up();
      await page.waitForTimeout(650);
    },
  });

  // Open Filters
  await captureClip(browser, ffmpeg, 'filters', '#/board/board-product-launch', {
    ready: async (page) => {
      await waitForBoard(page);
      await closeSidePanes(page);
    },
    run: async (page) => {
      await page.getByRole('button', { name: 'Filter cards' }).click();
      await page.getByTestId('filter-panel').waitFor();
      await page.waitForTimeout(900);
    },
  });

  // Compact density
  await captureClip(browser, ffmpeg, 'compact', '#/board/board-product-launch', {
    ready: async (page) => {
      await waitForBoard(page);
      await closeSidePanes(page);
    },
    run: async (page) => {
      await page.getByRole('button', { name: /Open profile menu/i }).click();
      await page.getByRole('menuitem', { name: 'Settings', exact: true }).click();
      await page.getByRole('dialog').waitFor();
      await page.waitForTimeout(450);
      await page.getByRole('button', { name: 'Density: Compact' }).click();
      await page.waitForTimeout(450);
      await page.getByRole('button', { name: 'Close settings' }).click();
      await page.waitForTimeout(750);
    },
  });

  // Pane divider drag and double-click reset
  await captureClip(browser, ffmpeg, 'panes', '#/board/board-product-launch', {
    ready: async (page) => {
      await waitForBoard(page);
      await page.waitForTimeout(700);
    },
    run: async (page) => {
      let divider = page.getByTestId('pane-divider-1');
      const box = await divider.boundingBox();
      if (!box) throw new Error('Could not measure the pane divider');
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      for (let step = 1; step <= 22; step += 1) {
        await page.mouse.move(x + (85 * step) / 22, y);
        await page.waitForTimeout(18);
      }
      await page.mouse.up();
      await page.waitForTimeout(750);
      divider = page.getByTestId('pane-divider-1');
      const moved = await divider.boundingBox();
      if (!moved) throw new Error('Pane divider disappeared after drag');
      const widths = await page.getByTestId('workspace-panes').evaluate((el) => getComputedStyle(el).gridTemplateColumns);
      if (!/^3[0-9][0-9]px 8px 260px/.test(widths)) throw new Error(`Pane drag did not resize as expected: ${widths}`);
      await page.mouse.dblclick(moved.x + moved.width / 2, moved.y + moved.height / 2);
      await page.waitForTimeout(900);
      const reset = await page.getByTestId('workspace-panes').evaluate((el) => getComputedStyle(el).gridTemplateColumns);
      if (!/^250px 8px 260px/.test(reset)) throw new Error(`Pane reset did not work: ${reset}`);
    },
  });

  // Planner from the workspace menu
  await captureClip(browser, ffmpeg, 'planner', '#/', {
    ready: async (page) => {
      await page.getByTestId('home-view').waitFor();
    },
    run: async (page) => {
      await page.getByRole('button', { name: 'Workspace menu' }).click();
      await page.waitForTimeout(300);
      await page.getByRole('menuitem', { name: 'Planner' }).click();
      await page.getByTestId('planner-view').waitFor();
      await page.waitForTimeout(850);
    },
  });

  console.log('Local lesson media done.');
}

async function captureTeamMedia(browser) {
  if (!TEAM_BASE) {
    console.log('Skipping team media: set LEARN_TEAM_BASE to a fresh Kando team server.');
    return;
  }
  console.log(`Capturing team lesson screens from ${TEAM_BASE}...`);
  const context = await browser.newContext({
    viewport: ASSET_VIEWPORT,
    deviceScaleFactor: ASSET_SCALE,
    colorScheme: 'light',
  });
  const page = await context.newPage();
  await page.goto(`${TEAM_BASE}/`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(900);

  if ((await page.getByTestId('setup-wizard').count()) > 0) {
    await page.getByTestId('setup-wizard').waitFor();
    await page.locator('#setup-name').fill('Ada Admin');
    await page.locator('#setup-email').fill('ada@example.com');
    await page.locator('#setup-password').fill('password-ada-1');
    await page.getByRole('button', { name: 'Create admin account' }).click();
    await page.getByTestId('setup-step-details').waitFor();
    await page.locator('#setup-server-name').fill('Ada Studio');
    await page.getByRole('radio', { name: /Invite only/ }).click();
    await page.getByRole('button', { name: 'Save and continue' }).click();
    await page.getByTestId('setup-step-address').waitFor();
    await page.getByRole('button', { name: 'Finish setup' }).click();
    await page.getByTestId('setup-step-done').waitFor();
    await page.getByRole('button', { name: 'Open my workspace' }).click();
  } else if ((await page.getByTestId('team-auth-title').count()) > 0) {
    await page.locator('#auth-email').fill(process.env.LEARN_ADMIN_EMAIL ?? 'ada@example.com');
    await page.locator('#auth-password').fill(process.env.LEARN_ADMIN_PASSWORD ?? 'password-ada-1');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  }
  await page.getByTestId('team-bar').waitFor({ timeout: 20_000 });
  await settle(page, 600);

  // Admin: members, invites, backups and updates
  await page.getByRole('button', { name: 'Admin', exact: true }).click();
  const adminDialog = page.getByRole('dialog');
  await adminDialog.getByTestId('entitlements-card').waitFor();
  if ((await adminDialog.getByTestId('admin-member-row').count()) === 1) {
    const nameInput = adminDialog.getByLabel('New member display name');
    if ((await nameInput.count()) > 0) {
      await nameInput.fill('Bob Member');
      await adminDialog.getByLabel('New member email').fill('bob@example.com');
      await adminDialog.getByLabel('New member password').fill('password-bob-1');
      await adminDialog.getByLabel('New member role').selectOption('Member');
      await adminDialog.getByRole('button', { name: 'Create account', exact: true }).click();
      await adminDialog.getByRole('status').waitFor();
      await page.waitForTimeout(500);
    }
  }
  await shot(page, 'admin.png');
  await adminDialog.getByRole('button', { name: 'Close admin' }).click();
  await page.waitForTimeout(350);

  // AI access tokens in Settings
  await page.getByRole('button', { name: /Open profile menu/i }).click();
  await page.getByRole('menuitem', { name: 'Settings', exact: true }).click();
  await page.getByRole('dialog').waitFor();
  const tokenInput = page.locator('#api-token-name');
  if ((await tokenInput.count()) > 0) {
    await tokenInput.fill('Claude Code');
    await page.getByRole('button', { name: 'Create token' }).click();
    await page.getByText(/New token: Claude Code/).waitFor();
    await page.getByRole('button', { name: 'Close settings' }).click();
    await page.waitForTimeout(400);
    await page.getByRole('button', { name: /Open profile menu/i }).click();
    await page.getByRole('menuitem', { name: 'Settings', exact: true }).click();
    await page.getByRole('dialog').waitFor();
  }
  await page.locator('#settings-tokens-heading').waitFor();
  await page.evaluate(() => {
    const target = document.getElementById('settings-tokens-heading');
    const scroller = target?.closest('.kando-scroll');
    if (!target || !scroller) return;
    scroller.scrollTop +=
      target.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 8;
  });
  await page.waitForTimeout(450);
  await shot(page, 'ai-access.png');
  await context.close();
  console.log('Team lesson media done.');
}

async function captureGallery(browser) {
  console.log('Capturing fresh 1440 and 390 gallery screenshots...');
  const targets = [
    { name: 'guide', hash: '#/learn', wait: '[data-testid="learn-view"]' },
    { name: 'home', hash: '#/', wait: '[data-testid="home-view"]' },
    { name: 'board', hash: '#/board/board-product-launch', wait: '[data-list-id]' },
    { name: 'inbox', hash: '#/inbox', wait: '[data-testid="inbox-view"]' },
    { name: 'planner', hash: '#/planner', wait: '[data-testid="planner-view"]' },
  ];

  for (const width of [1440, 390]) {
    for (const target of targets) {
      const mobile = width === 390;
      const context = await browser.newContext({
        viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
        deviceScaleFactor: 1,
        colorScheme: 'light',
        isMobile: mobile,
        hasTouch: mobile,
      });
      const page = await context.newPage();
      await page.goto(`${BASE}/${target.hash}`, { waitUntil: 'domcontentloaded' });
      await page.locator('[data-shell="kando"]').waitFor({ timeout: 25_000 });
      await page.locator(target.wait).first().waitFor({ timeout: 20_000 });
      await settle(page, 550);
      if (target.name === 'guide') {
        const firstImage = page.locator('img[data-media-src="/learn/home.png"]');
        if ((await firstImage.count()) > 0) {
          await firstImage
            .evaluate(
              (image) =>
                new Promise((resolve) => {
                  if (image.complete) resolve(true);
                  else {
                    image.addEventListener('load', () => resolve(true), { once: true });
                    image.addEventListener('error', () => resolve(true), { once: true });
                    window.setTimeout(() => resolve(true), 2500);
                  }
                }),
            )
            .catch(() => undefined);
        }
        await settle(page, 350);
      }
      const file = `learn-${target.name}-${width}.png`;
      await page.screenshot({ path: path.join(SCREEN_DIR, file) });
      console.log(`  saved screenshots/${file}`);
      await context.close();
    }
  }
}

ensureDirs();
const browser = await chromium.launch();
try {
  if (MODE === 'local' || MODE === 'all') await captureLocalMedia(browser);
  if (MODE === 'team' || MODE === 'all') await captureTeamMedia(browser);
  if (MODE === 'screens' || MODE === 'all') await captureGallery(browser);
} finally {
  await browser.close();
}
console.log('Capture complete.');
