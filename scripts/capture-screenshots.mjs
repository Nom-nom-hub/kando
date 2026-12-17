import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';

const BASE = process.env.KANDO_URL ?? 'http://127.0.0.1:5173';
const OUT = 'screenshots';
await mkdir(OUT, { recursive: true });

const browser = await chromium.launch();
const errors = [];

async function openPage(viewport, { mobile = false, dpr = 1 } = {}) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: dpr,
    isMobile: mobile,
    hasTouch: mobile,
  });
  const page = await context.newPage();
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') {
      errors.push(`${message.type()}: ${message.text()}`);
    }
  });
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  return { context, page };
}

async function settle(page, ms = 350) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(ms);
}

async function shot(page, name, options = {}) {
  await page.screenshot({ path: `${OUT}/${name}`, ...options });
  console.log(`saved ${name}`);
}

function listByTitle(page, title) {
  return page
    .locator('[data-list-id]')
    .filter({ has: page.getByRole('button', { name: `Edit list title: ${title}` }) });
}

function cardByTitle(page, title) {
  return page
    .locator('[data-card-id]')
    .filter({ has: page.getByRole('button', { name: `Edit card title: ${title}` }) });
}

async function openBoard(page, boardId = 'board-product-launch') {
  await page.goto(`${BASE}/#/board/${boardId}`, { waitUntil: 'networkidle' });
  await page.locator('[data-list-id]').first().waitFor();
  await settle(page);
}

// 1. Workspace home at 1440.
{
  const { context, page } = await openPage({ width: 1440, height: 900 });
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Open board: Product launch' }).waitFor();
  await settle(page);
  await shot(page, 'home-1440.png', { fullPage: true });
  await context.close();
}

// 2. Board at 1440, card detail top and activity.
{
  const { context, page } = await openPage({ width: 1440, height: 900 });
  await openBoard(page);
  await shot(page, 'board-1440.png');

  await page.getByRole('button', { name: 'Open card: Design the onboarding checklist' }).click();
  const dialog = page.getByRole('dialog', { name: 'Card: Design the onboarding checklist' });
  await dialog.waitFor();
  await page.waitForTimeout(450);
  await shot(page, 'card-detail-1440.png');

  await dialog.locator('.kando-scroll').evaluate((element) => {
    element.scrollTo({ top: element.scrollHeight });
  });
  await page.waitForTimeout(350);
  await shot(page, 'card-detail-activity-1440.png');
  await context.close();
}

// 3. Card drag state at 1440.
{
  const { context, page } = await openPage({ width: 1440, height: 900 });
  await openBoard(page);
  const source = cardByTitle(page, 'Design the onboarding checklist');
  await source.hover();
  const handle = source.getByRole('button', { name: 'Drag card Design the onboarding checklist' });
  const handleBox = await handle.boundingBox();
  const targetBox = await cardByTitle(page, 'Refresh the pricing page').boundingBox();
  if (!handleBox || !targetBox) throw new Error('Missing drag boxes for card drag screenshot');
  const startX = handleBox.x + handleBox.width / 2;
  const startY = handleBox.y + handleBox.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX - 10, startY + 8, { steps: 5 });
  // Keep the pointer near the right side of the target list so the overlay
  // (which keeps the grab offset from the card handle) stays fully in frame.
  await page.mouse.move(targetBox.x + targetBox.width - 24, targetBox.y + targetBox.height * 0.72, {
    steps: 16,
  });
  await page.waitForTimeout(350);
  if ((await page.locator('.drag-overlay-card').count()) === 0) {
    throw new Error('Card drag overlay did not appear');
  }
  await shot(page, 'drag-card-1440.png');
  await page.mouse.up();
  await page.waitForTimeout(300);
  await context.close();
}

// 4. List drag state at 1440.
{
  const { context, page } = await openPage({ width: 1440, height: 900 });
  await openBoard(page);
  const sourceList = listByTitle(page, 'Ready to ship');
  const handle = sourceList.getByRole('button', { name: 'Drag list Ready to ship' });
  const handleBox = await handle.boundingBox();
  const targetBox = await listByTitle(page, 'Backlog').boundingBox();
  if (!handleBox || !targetBox) throw new Error('Missing drag boxes for list drag screenshot');
  const startX = handleBox.x + handleBox.width / 2;
  const startY = handleBox.y + handleBox.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX - 14, startY + 6, { steps: 5 });
  await page.mouse.move(targetBox.x + targetBox.width * 0.4, targetBox.y + 120, { steps: 18 });
  await page.waitForTimeout(400);
  if ((await page.locator('.drag-overlay-list').count()) === 0) {
    throw new Error('List drag overlay did not appear');
  }
  await shot(page, 'drag-list-1440.png');
  await page.mouse.up();
  await page.waitForTimeout(300);
  await context.close();
}

// 5. Board at 768.
{
  const { context, page } = await openPage({ width: 768, height: 1024 });
  await openBoard(page);
  await shot(page, 'board-768.png');
  await context.close();
}

// 6. Phone layout at 390: board, full-screen card modal, home.
{
  const { context, page } = await openPage({ width: 390, height: 844 }, { mobile: true, dpr: 2 });
  await openBoard(page);
  await shot(page, 'board-390.png');

  await page.getByRole('button', { name: 'Open card: Design the onboarding checklist' }).click();
  const dialog = page.getByRole('dialog', { name: 'Card: Design the onboarding checklist' });
  await dialog.waitFor();
  await page.waitForTimeout(450);
  await shot(page, 'card-detail-390.png');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });

  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Open board: Product launch' }).waitFor();
  await settle(page);
  await shot(page, 'home-390.png', { fullPage: true });
  await context.close();
}

// 7. Empty workspace, empty board and empty search.
{
  const { context, page } = await openPage({ width: 1440, height: 900 });
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Open board: Product launch' }).waitFor();
  await settle(page);

  for (const name of ['Product launch', 'Studio ops', 'Reading shelf']) {
    await page.getByRole('button', { name: `Board actions for ${name}` }).click();
    await page.getByRole('menuitem', { name: 'Delete board' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete board' }).click();
    await page.waitForTimeout(250);
  }
  await page.getByRole('status', { name: 'Notification' }).waitFor({ state: 'hidden', timeout: 9000 });
  await settle(page);
  await shot(page, 'empty-home-1440.png', { fullPage: true });

  await page.getByRole('button', { name: 'Create your first board' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Board title' }).fill('Fresh start');
  await dialog.getByRole('button', { name: 'Quiet Grove cover' }).click();
  await dialog.getByRole('button', { name: 'Create board' }).click();
  await page.locator('[data-list-id]').first().waitFor({ state: 'detached' }).catch(() => {});
  await page.getByRole('textbox', { name: 'First list title' }).waitFor();
  await page.getByRole('status', { name: 'Notification' }).waitFor({ state: 'hidden', timeout: 9000 });
  await settle(page);
  await shot(page, 'empty-board-1440.png');
  await context.close();
}

{
  const { context, page } = await openPage({ width: 1440, height: 900 });
  await openBoard(page);
  await page.getByRole('combobox', { name: 'Search cards' }).fill('zzzz');
  await page.getByText('No cards match “zzzz”').waitFor();
  await page.waitForTimeout(300);
  await shot(page, 'search-empty-1440.png');
  await context.close();
}

await browser.close();

if (errors.length > 0) {
  console.error('Browser errors during capture:');
  for (const error of errors) console.error(`- ${error}`);
  process.exitCode = 1;
} else {
  console.log('All screenshots captured with no browser errors.');
}
