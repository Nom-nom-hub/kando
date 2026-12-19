import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';

const BASE = process.env.KANDO_URL ?? 'http://127.0.0.1:4173';
const OUT = process.env.LANDING_IMG ?? '/tmp/kando-landing/img';
await mkdir(OUT, { recursive: true });
const browser = await chromium.launch();
const errors = [];

async function openPage(viewport, { mobile = false, dpr = 1 } = {}) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: dpr, isMobile: mobile, hasTouch: mobile });
  const page = await context.newPage();
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  return { context, page };
}
async function settle(page, ms = 450) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(ms);
}
async function openBoard(page, { closePanes = true } = {}) {
  await page.goto(`${BASE}/#/board/board-product-launch`, { waitUntil: 'networkidle' });
  await page.locator('[data-list-id]').first().waitFor();
  await settle(page);
  if (closePanes) {
    for (const pane of ['inbox', 'planner']) {
      const btn = page.getByTestId(`pane-toggle-${pane}`);
      if ((await btn.count()) && (await btn.getAttribute('aria-pressed')) === 'true') {
        await btn.click();
        await page.waitForTimeout(350);
      }
    }
    await settle(page, 550);
  }
}
async function openHome(page) {
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Open board: Product launch' }).waitFor();
  await settle(page);
}
async function shot(page, name, options = {}) {
  await page.screenshot({ path: `${OUT}/${name}`, ...options });
  console.log('saved', name);
}

// 1. Workspace home (full page).
{
  const { context, page } = await openPage({ width: 1440, height: 1000 });
  await openHome(page);
  await shot(page, 'home.png', { fullPage: true });
  await context.close();
}

// 2. Board hero (no sidebar; full-width Board pane; new top bar + board switcher).
{
  const { context, page } = await openPage({ width: 1440, height: 1000 });
  await openBoard(page);
  await shot(page, 'board-badges-1440.png');
  await context.close();
}

// 3. Card detail with real depth.
{
  const { context, page } = await openPage({ width: 1440, height: 1000 });
  await openBoard(page);
  await page.getByRole('button', { name: 'Open card: Refresh the pricing page' }).click();
  const dialog = page.getByRole('dialog', { name: 'Card: Refresh the pricing page' });
  await dialog.waitFor();
  await dialog.getByRole('button', { name: 'Vote for this card' }).click();
  await dialog.getByRole('button', { name: 'Watch this card' }).click();
  await dialog.getByRole('textbox', { name: 'New subtask title' }).fill('QA the tier comparison table');
  await dialog.getByRole('button', { name: 'Add subtask' }).click();
  await dialog.getByRole('combobox', { name: 'Link type' }).selectOption('related');
  await dialog.getByRole('textbox', { name: 'Search cards to link' }).fill('interview');
  await dialog.getByRole('button', { name: /Link as Related/ }).click();
  await dialog.getByRole('combobox', { name: 'Repeat' }).selectOption('weekly');
  const estimate = dialog.getByLabel('Time estimate in hours');
  await estimate.fill('2');
  await estimate.press('Enter');
  await dialog.getByLabel('Add minutes').fill('125');
  await dialog.getByRole('button', { name: 'Add time' }).click();
  await dialog.getByRole('button', { name: 'Start timer' }).click();
  await dialog.locator('.kando-scroll').evaluate((el) => el.scrollTo({ top: 330 }));
  await settle(page, 600);
  await shot(page, 'card-pro.png');
  await context.close();
}

// 4. Calendar month view.
{
  const { context, page } = await openPage({ width: 1440, height: 900 });
  await openBoard(page);
  await page.getByRole('tab', { name: 'Calendar view' }).click();
  await page.getByRole('button', { name: 'Next month' }).waitFor();
  await settle(page, 500);
  await shot(page, 'calendar.png');
  await context.close();
}

// 5. List view with bulk selection.
{
  const { context, page } = await openPage({ width: 1440, height: 900 });
  await openBoard(page);
  await page.getByRole('tab', { name: 'List view' }).click();
  await page.getByRole('table').waitFor();
  await page.getByRole('checkbox', { name: 'Select card Beta feedback round-up' }).check();
  await page.getByRole('checkbox', { name: 'Select card Press kit illustrations' }).check();
  await page.locator('.kando-scroll').evaluate((el) => el.scrollTo({ top: 0 }));
  await settle(page, 450);
  await shot(page, 'list-bulk.png');
  await context.close();
}

// 6. My cards.
{
  const { context, page } = await openPage({ width: 1440, height: 991 });
  await openHome(page);
  await page.getByTestId('home-view').getByRole('button', { name: 'My cards' }).click();
  await page.getByRole('heading', { name: 'My cards' }).waitFor();
  await settle(page, 500);
  await shot(page, 'my-cards.png');
  await context.close();
}

// 7. Phone views at 390x844 (2x): home, board, filter sheet.
{
  const { context, page } = await openPage({ width: 390, height: 844 }, { mobile: true, dpr: 2 });
  await openHome(page);
  await shot(page, 'mobile-home.png');
  await page.getByRole('button', { name: /Open board: Product launch/ }).first().click();
  await page.locator('[data-list-id]').first().waitFor();
  await settle(page, 550);
  await shot(page, 'mobile-board.png');
  await page.getByRole('button', { name: /Filter & search/ }).click();
  await page.getByRole('dialog').first().waitFor();
  await settle(page, 500);
  await shot(page, 'mobile-filter.png');
  await context.close();
}

await browser.close();
if (errors.length) console.log('WARNINGS/ERRORS:', errors.slice(0, 10));
console.log('done, errors:', errors.length);
