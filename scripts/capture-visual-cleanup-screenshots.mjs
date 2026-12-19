// Captures Home, Board and Inbox before/after the visual cleanup pass.
// Run the Vite dev server first, then:
//   node scripts/capture-visual-cleanup-screenshots.mjs visual-before
//   node scripts/capture-visual-cleanup-screenshots.mjs visual-after
import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';

const BASE = process.env.KANDO_URL ?? 'http://127.0.0.1:5173';
const PREFIX = process.argv[2] ?? 'visual-after';
const OUT = 'screenshots';
const VIEWPORTS = [
  { name: '1440', width: 1440, height: 900 },
  { name: '390', width: 390, height: 844 },
];
const ROUTES = [
  { name: 'home', path: '/', ready: '[data-testid="home-view"]' },
  { name: 'board', path: '/#/board/board-product-launch', ready: '[data-card-id]' },
  { name: 'inbox', path: '/#/inbox', ready: '[data-testid="inbox-view"]' },
];

await mkdir(OUT, { recursive: true });
const browser = await chromium.launch();

for (const viewport of VIEWPORTS) {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => console.log('PAGEERROR', error.message));

  for (const route of ROUTES) {
    await page.goto(`${BASE}${route.path}`);
    await page.locator(route.ready).first().waitFor({ state: 'visible', timeout: 15000 });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(500);
    const file = `${OUT}/${PREFIX}-${route.name}-${viewport.name}.png`;
    await page.screenshot({ path: file });
    console.log(`saved ${file}`);
  }
  await context.close();
}

await browser.close();
