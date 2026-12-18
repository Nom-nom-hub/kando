import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const BASE = process.env.KANDO_URL ?? 'http://127.0.0.1:5173';
mkdirSync('screenshots', { recursive: true });
const browser = await chromium.launch();
const errors = [];
const failures = [];
const report = [];

function assert(condition, message) {
  if (!condition) failures.push(message);
}

async function settle(page, ms = 220) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(ms);
}

async function shot(page, name) {
  await settle(page);
  await page.screenshot({ path: `screenshots/${name}` });
  console.log(`saved ${name}`);
}

async function measure(page, label, width) {
  const result = await page.evaluate(() => {
    const vw = window.innerWidth;
    const docOverflow = document.documentElement.scrollWidth - vw;
    const header = document.querySelector('header');
    const headerRect = header?.getBoundingClientRect();
    const headerButtons = header
      ? Array.from(header.querySelectorAll('button, a[href], input')).filter((el) => {
          const r = el.getBoundingClientRect();
          const s = getComputedStyle(el);
          return r.width > 0 && r.height > 0 && s.visibility !== 'hidden';
        })
      : [];
    const headerOutside = headerButtons
      .map((el) => ({ label: el.getAttribute('aria-label') || el.textContent?.trim().slice(0, 24) || 'control', r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.left < -1 || r.right > vw + 1)
      .map((item) => item.label);
    const smallTargets = headerButtons
      .map((el) => ({ label: el.getAttribute('aria-label') || el.textContent?.trim().slice(0, 24) || 'control', r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.height < 43.5 || r.width < 43.5)
      .map(({ label, r }) => `${label} ${Math.round(r.width)}x${Math.round(r.height)}`);
    const tinyText = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const text = node.textContent?.trim();
      if (!text) continue;
      const parent = node.parentElement;
      if (!parent) continue;
      if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'OPTION'].includes(parent.tagName)) continue;
      const rect = parent.getBoundingClientRect();
      const style = getComputedStyle(parent);
      if (rect.width <= 0 || rect.height <= 0 || style.visibility === 'hidden' || style.display === 'none') continue;
      if (parent.closest('.sr-only')) continue;
      const size = parseFloat(style.fontSize);
      if (size < 12.9) tinyText.push(`${text.slice(0, 28)} (${size}px)`);
      if (tinyText.length >= 8) break;
    }
    const nav = document.querySelector('[data-testid="mobile-bottom-nav"]');
    const navRect = nav?.getBoundingClientRect();
    const scrollables = Array.from(document.querySelectorAll('main, [data-testid$="-view"], .kando-scroll')).filter((el) => {
      const s = getComputedStyle(el);
      return (s.overflowY === 'auto' || s.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 4;
    });
    const bottomPads = scrollables.map((el) => ({
      id: el.getAttribute('data-testid') || el.tagName,
      pad: parseFloat(getComputedStyle(el).paddingBottom),
      h: Math.round(el.getBoundingClientRect().height),
    }));
    const newBoardButton = Array.from(document.querySelectorAll('button')).find(
      (el) => el.textContent?.trim() === 'New board' && el.getBoundingClientRect().width > 0,
    );
    const actionRow = newBoardButton?.parentElement;
    const homeActions = actionRow
      ? {
          overflow: actionRow.scrollWidth - actionRow.clientWidth,
          outside: Array.from(actionRow.children)
            .filter((el) => getComputedStyle(el).display !== 'none')
            .map((el) => ({ label: el.getAttribute('aria-label') || el.textContent?.trim() || '', r: el.getBoundingClientRect() }))
            .filter(({ r }) => r.left < -0.5 || r.right > innerWidth + 0.5)
            .map(({ label, r }) => `${label} right=${Math.round(r.right)}`),
        }
      : null;
    const interactive = Array.from(document.querySelectorAll('button, a[href], select, input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), [role="button"], [role="tab"]')).filter((el) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && !el.closest('.sr-only') && !el.matches('[data-testid="timeline-bar"]');
    });
    const smallInteractive = interactive
      .map((el) => ({ label: (el.getAttribute('aria-label') || el.textContent?.trim() || el.tagName).slice(0, 32), r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.height < 43.5 || r.width < 43.5)
      .map(({ label, r }) => `${label} ${Math.round(r.width)}x${Math.round(r.height)}`);
    return {
      vw,
      docOverflow,
      smallInteractive,
      headerHeight: headerRect ? Math.round(headerRect.height) : 0,
      headerOutside,
      smallTargets,
      tinyText,
      bottomPads,
      navHeight: navRect ? Math.round(navRect.height) : 0,
      homeActions,
    };
  });
  assert(result.docOverflow <= 1, `${label}: horizontal overflow ${result.docOverflow}px`);
  if (result.homeActions) {
    assert(result.homeActions.overflow <= 1, `${label}: home action row overflows by ${result.homeActions.overflow}px`);
    assert(result.homeActions.outside.length === 0, `${label}: home action button clipped: ${result.homeActions.outside.join(', ')}`);
  }
  assert(result.headerHeight > 0 && result.headerHeight <= 80, `${label}: header height ${result.headerHeight}px`);
  assert(result.headerOutside.length === 0, `${label}: header controls outside viewport: ${result.headerOutside.join(', ')}`);
  assert(result.smallTargets.length === 0, `${label}: header targets under 44px: ${result.smallTargets.join(', ')}`);
  assert(result.tinyText.length === 0, `${label}: text under 13px: ${result.tinyText.join('; ')}`);
  const homeInfo = label.includes('home-collections') ? await page.evaluate(() => Array.from(document.querySelectorAll('[data-board-card], article')).map((el) => el.getBoundingClientRect()).filter((r) => r.height > 100).map((r) => ({ top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height) }))) : null;
  report.push(`${label}: w=${width} header=${result.headerHeight}px nav=${result.navHeight}px overflow=${result.docOverflow} bottomPads=${JSON.stringify(result.bottomPads)}${homeInfo ? ` cards=${JSON.stringify(homeInfo)}` : ''} smallTargets=${JSON.stringify(result.smallInteractive.slice(0, 16))}`);
}


async function checkSheet(page, width, label, shotName) {
  await page.getByTestId('mobile-filter-button').first().click();
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();
  await settle(page, 200);
  const box = await dialog.boundingBox();
  assert(box && box.width <= width + 1 && box.height <= (await page.viewportSize()).height + 1, `${width} ${label}: sheet exceeds viewport ${JSON.stringify(box)}`);
  assert(await dialog.getByRole('button', { name: 'Reset' }).isVisible(), `${width} ${label}: sheet has no Reset`);
  assert(await dialog.getByRole('button', { name: 'Apply' }).isVisible(), `${width} ${label}: sheet has no Apply`);
  if (shotName) await shot(page, shotName);
  await dialog.getByRole('button', { name: 'Close sheet' }).click();
  await dialog.waitFor({ state: 'detached' });
}

async function openMenu(page, itemName) {
  await page.locator('header').getByRole('button', { name: 'Workspace menu' }).click();
  await page.getByRole('menuitem', { name: itemName, exact: true }).click();
  await settle(page, 300);
}

for (const { width, height } of [
  { width: 390, height: 844 },
  { width: 360, height: 740 },
]) {
  const context = await browser.newContext({
    viewport: { width, height },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`${width} console: ${message.text()}`);
  });
  page.on('pageerror', (error) => errors.push(`${width} pageerror: ${error.message}`));

  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.getByTestId('home-view').waitFor();
  await settle(page, 350);
  await shot(page, `mobile-${width}-home-collections.png`);
  await measure(page, `${width} home-collections`, width);

  // All boards grid from the Filter sheet.
  await page.getByTestId('mobile-filter-button').click();
  const homeFilter = page.getByRole('dialog');
  await homeFilter.waitFor();
  if (width === 390) await shot(page, `mobile-${width}-home-filter-sheet.png`);
  await homeFilter.getByRole('group', { name: 'Group boards mobile' }).getByRole('button', { name: 'All boards' }).click();
  await homeFilter.getByRole('button', { name: 'Apply' }).click();
  await homeFilter.waitFor({ state: 'detached' });
  await shot(page, `mobile-${width}-home-grid.png`);
  await measure(page, `${width} home-grid`, width);

  // Board view.
  await page.getByRole('button', { name: 'Open board: Product launch' }).click();
  await page.locator('[data-board-canvas]').waitFor();
  await settle(page, 350);
  await shot(page, `mobile-${width}-board.png`);
  await measure(page, `${width} board`, width);

  // Board filter sheet.
  await page.getByTestId('mobile-filter-button').click();
  await page.getByRole('dialog').waitFor();
  await shot(page, `mobile-${width}-filter-sheet.png`);
  await page.getByRole('dialog').getByRole('button', { name: 'Close sheet' }).click();
  await page.getByRole('dialog').waitFor({ state: 'detached' });

  // Board switcher.
  await page.locator('header').getByRole('button', { name: /^Switch board:/ }).click();
  await page.getByTestId('board-switcher-panel').waitFor();
  await shot(page, `mobile-${width}-board-switcher.png`);
  await page.keyboard.press('Escape');
  await page.getByTestId('board-switcher-panel').waitFor({ state: 'detached' });

  // Card detail.
  const firstCard = page.locator('[data-card-id]').filter({ visible: true }).first();
  const openCardBtn = firstCard.locator('button[aria-label^="Open card:"]').first();
  if ((await openCardBtn.count()) === 0) {
    const anyCard = page.locator('[data-card-id]:visible').first();
    await anyCard.click();
  } else {
    await openCardBtn.click();
  }
  const cardDialog = page.getByRole('dialog').filter({ has: page.locator('#card-title-input') });
  await cardDialog.waitFor({ timeout: 8000 });
  await settle(page, 350);
  await shot(page, `mobile-${width}-card-detail.png`);
  await measure(page, `${width} card-detail`, width);
  await cardDialog.getByRole('button', { name: 'Done', exact: true }).click();
  await cardDialog.waitFor({ state: 'detached' });

  // Inbox.
  await page.getByTestId('mobile-bottom-nav').getByRole('button', { name: 'Inbox' }).click();
  await page.getByTestId('inbox-view').waitFor();
  await settle(page, 300);
  await shot(page, `mobile-${width}-inbox.png`);
  await measure(page, `${width} inbox`, width);
  await checkSheet(page, width, 'inbox', width === 390 ? `mobile-${width}-inbox-filter-sheet.png` : null);

  // My cards.
  await openMenu(page, 'My cards');
  await page.getByRole('heading', { name: 'My cards', level: 1 }).waitFor();
  await settle(page, 300);
  await shot(page, `mobile-${width}-my-cards.png`);
  await measure(page, `${width} my-cards`, width);
  await checkSheet(page, width, 'my-cards', width === 390 ? `mobile-${width}-my-cards-filter-sheet.png` : null);

  // Planner.
  await page.getByTestId('mobile-bottom-nav').getByRole('button', { name: 'Planner' }).click();
  await page.getByTestId('planner-view').waitFor();
  await settle(page, 300);
  await shot(page, `mobile-${width}-planner.png`);
  await measure(page, `${width} planner`, width);
  await checkSheet(page, width, 'planner', width === 390 ? `mobile-${width}-planner-options-sheet.png` : null);

  // Calendar and dashboard via board view sheet.
  await page.getByTestId('mobile-bottom-nav').getByRole('button', { name: 'Board', exact: true }).click();
  await page.locator('[data-board-canvas]').waitFor();
  await page.getByTestId('mobile-view-button').click();
  await page.getByRole('dialog').waitFor();
  if (width === 390) await shot(page, `mobile-${width}-view-sheet.png`);
  await page.getByRole('dialog').getByRole('button', { name: 'Calendar', exact: true }).click();
  await page.getByRole('button', { name: 'Next month' }).waitFor();
  await settle(page, 350);
  await shot(page, `mobile-${width}-calendar.png`);
  await measure(page, `${width} calendar`, width);

  await page.getByTestId('mobile-view-button').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Dashboard', exact: true }).click();
  await page.getByRole('heading', { name: 'Cards per list', exact: true }).waitFor();
  await settle(page, 350);
  await shot(page, `mobile-${width}-dashboard.png`);
  await measure(page, `${width} dashboard`, width);

  // Timeline and List views.
  await page.getByTestId('mobile-view-button').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Timeline', exact: true }).click();
  await page.getByTestId('timeline-view').waitFor();
  await settle(page, 350);
  await shot(page, `mobile-${width}-timeline.png`);
  await measure(page, `${width} timeline`, width);

  await page.getByTestId('mobile-view-button').click();
  await page.getByRole('dialog').getByRole('button', { name: 'List', exact: true }).click();
  await page.locator('ul[aria-label^="All cards on"]:visible').waitFor();
  await settle(page, 350);
  await shot(page, `mobile-${width}-list.png`);
  await measure(page, `${width} list`, width);

  // Reports.
  await openMenu(page, 'Reports');
  await page.getByRole('heading', { name: 'Reports', level: 1 }).waitFor();
  await settle(page, 350);
  await shot(page, `mobile-${width}-reports.png`);
  await measure(page, `${width} reports`, width);
  await checkSheet(page, width, 'reports', width === 390 ? `mobile-${width}-reports-options-sheet.png` : null);

  // Activity.
  await openMenu(page, 'Activity');
  await page.getByRole('heading', { name: 'Activity', level: 1 }).waitFor();
  await settle(page, 350);
  await shot(page, `mobile-${width}-activity.png`);
  await measure(page, `${width} activity`, width);
  await checkSheet(page, width, 'activity', width === 390 ? `mobile-${width}-activity-filter-sheet.png` : null);

  // Settings.
  await openMenu(page, 'Settings');
  const settingsDialog = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Make Kando yours' }) });
  await settingsDialog.waitFor();
  await settle(page, 300);
  await shot(page, `mobile-${width}-settings.png`);
  await measure(page, `${width} settings`, width);
  await settingsDialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await settingsDialog.waitFor({ state: 'detached' });

  // Archive dialog.
  await openMenu(page, 'Archive');
  await page.getByRole('dialog').waitFor();
  await settle(page, 300);
  await shot(page, `mobile-${width}-archive.png`);
  await page.keyboard.press('Escape');

  await context.close();
}

await browser.close();
console.log('\n--- REPORT ---');
for (const line of report) console.log(line);
if (errors.length) {
  console.log('\nERRORS:\n' + errors.join('\n'));
  process.exitCode = 1;
}
if (failures.length) {
  console.log('\nFAILURES:\n' + failures.join('\n'));
  process.exitCode = 1;
} else {
  console.log('\nAll layout assertions passed.');
}
