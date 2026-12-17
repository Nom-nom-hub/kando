import { chromium } from '@playwright/test';

const BASE = process.env.KANDO_URL ?? 'http://127.0.0.1:8090';
const OUT = 'screenshots';
const browser = await chromium.launch();
const errors = [];

async function openPage(viewport) {
  const context = await browser.newContext({ viewport });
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

async function shot(page, name) {
  await page.screenshot({ path: `${OUT}/${name}` });
  console.log(`saved ${name}`);
}

async function openBoard(page) {
  await page.goto(`${BASE}/#/board/board-product-launch`, { waitUntil: 'networkidle' });
  await page.locator('[data-list-id]').first().waitFor();
  await settle(page);
}

async function addCard(page, listTitle, title) {
  const list = page
    .locator('[data-list-id]')
    .filter({ has: page.getByRole('button', { name: `Edit list title: ${listTitle}` }) });
  const input = list.getByRole('textbox', { name: `New card title in ${listTitle}` });
  if (!(await input.isVisible())) {
    await list.getByRole('button', { name: `Add a card to ${listTitle}` }).click();
  }
  await input.fill(title);
  await input.press('Enter');
  await page.getByRole('status', { name: 'Notification' }).waitFor();
}

// Collections view with a board hovered at desktop, narrow and mobile widths.
for (const viewport of [
  { width: 1440, height: 900 },
  { width: 1280, height: 800 },
  { width: 1024, height: 768 },
  { width: 390, height: 844 },
]) {
  const { context, page } = await openPage(viewport);
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Open board: Product launch' }).first().waitFor();
  const group = page.getByRole('group', { name: 'Group boards' });
  if ((await group.getByRole('button', { name: 'By collection' }).getAttribute('aria-pressed')) !== 'true') {
    await group.getByRole('button', { name: 'By collection' }).click();
  }
  const card = page
    .locator('[data-board-card]')
    .filter({ has: page.getByRole('button', { name: 'Open board: Product launch' }) })
    .first();
  await card.scrollIntoViewIfNeeded();
  await card.hover();
  await settle(page);
  await shot(page, `next-collections-hover-${viewport.width}.png`);
  await context.close();
}

// Status chip appearing and fading at 1440 and 1280, plus narrow widths.
for (const viewport of [
  { width: 1440, height: 900 },
  { width: 1280, height: 800 },
  { width: 1024, height: 768 },
  { width: 390, height: 844 },
]) {
  const { context, page } = await openPage(viewport);
  await openBoard(page);
  await addCard(page, 'Backlog', `Status check ${viewport.width}`);
  await settle(page, 120);
  await shot(page, `next-status-appearing-${viewport.width}.png`);
  if (viewport.width === 1440 || viewport.width === 1280) {
    await page.waitForTimeout(3500);
    await shot(page, `next-status-fading-${viewport.width}.png`);
  }
  await page.getByRole('status', { name: 'Notification' }).waitFor({ state: 'hidden', timeout: 7000 });
  await context.close();
}

// Resizable panes at 1440 with the new header and status slot.
{
  const { context, page } = await openPage({ width: 1440, height: 900 });
  await openBoard(page);
  await page.getByTestId('workspace-panes').waitFor();
  await settle(page);
  await shot(page, 'next-panes-1440.png');
  await context.close();
}

await browser.close();
if (errors.length) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
}
