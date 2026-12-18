import { chromium } from '@playwright/test';
const BASE = process.env.KANDO_URL ?? 'http://127.0.0.1:5173';
const browser = await chromium.launch();
const failures = [];
const assert = (ok, msg) => { if (!ok) failures.push(msg); };

async function inspectDialog(page, width, label) {
  const dialog = page.getByRole('dialog').last();
  await dialog.waitFor();
  await page.waitForTimeout(200);
  const info = await dialog.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const small = Array.from(el.querySelectorAll('button')).filter((b) => {
      const br = b.getBoundingClientRect();
      const s = getComputedStyle(b);
      return br.width > 0 && br.height > 0 && s.visibility !== 'hidden' && !b.closest('.sr-only') && (br.height < 43.5 || br.width < 43.5);
    }).map((b) => `${(b.getAttribute('aria-label') || b.textContent?.trim() || 'button').slice(0, 24)} ${Math.round(b.getBoundingClientRect().width)}x${Math.round(b.getBoundingClientRect().height)}`);
    const tiny = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const text = node.textContent?.trim();
      if (!text) continue;
      const parent = node.parentElement;
      if (!parent || parent.closest('.sr-only')) continue;
      const pr = parent.getBoundingClientRect();
      if (pr.width <= 0 || pr.height <= 0) continue;
      const size = parseFloat(getComputedStyle(parent).fontSize);
      if (size < 12.9) tiny.push(`${text.slice(0, 24)} ${size}px`);
      if (tiny.length > 6) break;
    }
    return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), vw: innerWidth, vh: innerHeight, scrollOverflow: el.scrollWidth - el.clientWidth, small, tiny };
  });
  console.log(`${width} ${label}:`, JSON.stringify(info));
  assert(info.x >= 0 && info.y >= 0 && info.x + info.w <= info.vw + 1 && info.y + info.h <= info.vh + 1, `${width} ${label}: outside viewport`);
  assert(info.scrollOverflow <= 1, `${width} ${label}: horizontal overflow ${info.scrollOverflow}`);
  assert(info.small.length === 0, `${width} ${label}: small targets ${info.small.join(', ')}`);
  assert(info.tiny.length === 0, `${width} ${label}: tiny text ${info.tiny.join(', ')}`);
  return dialog;
}

for (const { width, height } of [{ width: 390, height: 844 }, { width: 360, height: 740 }]) {
  const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.getByTestId('home-view').waitFor();

  // New board dialog
  await page.getByRole('button', { name: 'New board' }).first().click();
  let dialog = await inspectDialog(page, width, 'new-board');
  await page.screenshot({ path: `screenshots/mobile-${width}-new-board-dialog.png` });
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });

  // Workspace settings
  await page.locator('header').getByRole('button', { name: 'Workspace menu' }).click();
  await page.getByRole('menuitem', { name: 'Workspace settings' }).click();
  dialog = await inspectDialog(page, width, 'workspace-settings');
  await page.screenshot({ path: `screenshots/mobile-${width}-workspace-settings.png` });
  await dialog.getByRole('button', { name: 'Done', exact: true }).click();
  await dialog.waitFor({ state: 'detached' });

  // Search sheet
  await page.locator('header').getByRole('button', { name: 'Search cards' }).click();
  dialog = await inspectDialog(page, width, 'search-sheet');
  await page.screenshot({ path: `screenshots/mobile-${width}-search-sheet.png` });
  const focused = await page.evaluate(() => document.activeElement?.getAttribute('placeholder'));
  assert(focused?.toLowerCase().includes('search'), `${width} search sheet focus missing: ${focused}`);
  await dialog.getByRole('button', { name: 'Close sheet' }).click();
  await dialog.waitFor({ state: 'detached' });

  // Confirm dialog from board delete
  await page.getByRole('button', { name: 'Board actions for Product launch' }).click();
  await page.getByRole('menuitem', { name: /Delete board/ }).click();
  dialog = await inspectDialog(page, width, 'confirm-delete');
  await page.screenshot({ path: `screenshots/mobile-${width}-confirm-dialog.png` });
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await dialog.waitFor({ state: 'detached' });

  // Board settings from board menu
  await page.getByRole('button', { name: 'Open board: Product launch' }).click();
  await page.locator('[data-board-canvas]').waitFor();
  await page.getByRole('button', { name: 'Board menu' }).click();
  await page.getByRole('menuitem', { name: 'Board settings' }).click();
  dialog = await inspectDialog(page, width, 'board-settings');
  await page.screenshot({ path: `screenshots/mobile-${width}-board-settings.png` });
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });

  // Quick capture from workspace menu
  await page.locator('header').getByRole('button', { name: 'Workspace menu' }).click();
  await page.getByRole('menuitem', { name: 'Quick capture' }).click();
  dialog = await inspectDialog(page, width, 'quick-capture');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });

  await context.close();
}
await browser.close();
if (failures.length) {
  console.log('FAILURES:\n' + failures.join('\n'));
  process.exitCode = 1;
} else {
  console.log('All dialog checks passed.');
}
