import { chromium } from '@playwright/test';

const BASE = process.env.KANDO_URL ?? 'http://127.0.0.1:5174';
const OUT = 'screenshots';
const browser = await chromium.launch();
const errors = [];
const results = [];

function assert(condition, message) {
  if (!condition) throw new Error(`CHECK FAILED: ${message}`);
}

function overlaps(a, b) {
  return (
    Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 2 &&
    Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 2
  );
}

async function openPage(viewport) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`${viewport.width} console: ${message.text()}`);
  });
  page.on('pageerror', (error) => errors.push(`${viewport.width} pageerror: ${error.message}`));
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

async function paneWidth(page, pane) {
  return page.locator(`[data-pane="${pane}"]`).evaluate((el) => Math.round(el.getBoundingClientRect().width));
}

async function dragDivider(page, testId, dx) {
  const box = await page.getByTestId(testId).boundingBox();
  assert(box, `missing divider ${testId}`);
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(150);
}

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 1280, height: 800 },
  { width: 1024, height: 768 },
]) {
  const { context, page } = await openPage(viewport);
  await page.goto(`${BASE}/#/board/board-product-launch`, { waitUntil: 'networkidle' });
  await page.locator('[data-list-id]').first().waitFor();
  await settle(page);

  const geo = await page.evaluate(() => {
    const box = (selector) => {
      const el = document.querySelector(selector);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    };
    const visible = (el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden';
    };
    const appHeader = document.querySelector('header');
    const controls = Array.from(appHeader?.querySelectorAll('button, input') ?? [])
      .filter(visible)
      .map((el) => {
        const r = el.getBoundingClientRect();
        return {
          label:
            el.getAttribute('aria-label') ||
            el.getAttribute('placeholder') ||
            el.textContent?.trim().slice(0, 30) ||
            'control',
          x: r.x,
          y: r.y,
          width: r.width,
          height: r.height,
        };
      });
    return {
      asideCount: document.querySelectorAll('aside[aria-label="Primary navigation"]').length,
      header: box('header'),
      bar: box('[data-testid="workspace-bar"]'),
      panes: box('[data-testid="workspace-panes"]'),
      inbox: box('[data-pane="inbox"]'),
      planner: box('[data-pane="planner"]'),
      board: box('[data-pane="board"]'),
      canvas: box('[data-pane="board"] [data-board-canvas]'),
      controls,
      scrollWidth: document.documentElement.scrollWidth,
      scrollHeight: document.documentElement.scrollHeight,
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
    };
  });

  assert(geo.asideCount === 0, `${viewport.width}: sidebar is still present`);
  assert(geo.panes && geo.panes.x <= 1, `${viewport.width}: panes do not start at the left edge (${geo.panes?.x})`);
  assert(Math.abs(geo.panes.width - viewport.width) <= 1, `${viewport.width}: panes are ${geo.panes.width}px not ${viewport.width}px`);
  assert(geo.bar && geo.bar.x <= 1 && Math.abs(geo.bar.width - viewport.width) <= 1, `${viewport.width}: workspace bar is not full width`);
  assert(geo.inbox && geo.inbox.x <= 1, `${viewport.width}: Inbox pane is not at the left edge`);
  assert(geo.planner && geo.board && geo.canvas, `${viewport.width}: a pane is missing`);
  assert(geo.inbox.width >= 220 && geo.planner.width >= 230, `${viewport.width}: side panes are too narrow`);
  assert(geo.scrollWidth <= viewport.width + 1, `${viewport.width}: page scrolls sideways (${geo.scrollWidth})`);
  assert(geo.bar.y >= geo.header.y + geo.header.height - 1, `${viewport.width}: workspace bar overlaps header`);

  // Header controls: all inside the viewport, none overlapping each other.
  for (const control of geo.controls) {
    assert(
      control.x >= -1 && control.x + control.width <= viewport.width + 1,
      `${viewport.width}: header control "${control.label}" is clipped at x=${control.x}..${control.x + control.width}`,
    );
  }
  for (let i = 0; i < geo.controls.length; i += 1) {
    for (let j = i + 1; j < geo.controls.length; j += 1) {
      assert(
        !overlaps(geo.controls[i], geo.controls[j]),
        `${viewport.width}: header controls overlap: ${geo.controls[i].label} and ${geo.controls[j].label}`,
      );
    }
  }

  // Tooltips and accessible names on the top bar.
  const titles = await page.evaluate(() => {
    const attr = (selector, name) => document.querySelector(selector)?.getAttribute(name) ?? null;
    return {
      menu: attr('header button[aria-label="Workspace menu"]', 'title'),
      planner: attr('header button[aria-label="Open planner"]', 'title'),
      reports: attr('header button[aria-label="Open reports"]', 'title'),
      activity: attr('header button[aria-label="Open workspace activity"]', 'title'),
      myCards: attr('header button[aria-label="My cards"]', 'title'),
      allBoards: attr('header button[title="All boards"]', 'title'),
    };
  });
  assert(titles.menu === 'Workspace menu', `${viewport.width}: workspace menu tooltip missing`);
  assert(titles.planner === 'Open planner', `${viewport.width}: planner tooltip missing`);
  assert(titles.reports === 'Open reports', `${viewport.width}: reports tooltip missing`);
  assert(titles.activity === 'Open workspace activity', `${viewport.width}: activity tooltip missing`);
  assert(titles.myCards === 'My cards', `${viewport.width}: My cards tooltip missing`);

  if (viewport.width >= 1280) {
    for (const label of ['Open planner', 'Open reports', 'Open workspace activity', 'My cards']) {
      assert(await page.locator('header').getByRole('button', { name: label }).isVisible(), `${viewport.width}: ${label} icon is not visible`);
    }
  }
  assert(await page.locator('header').getByRole('button', { name: 'Workspace menu' }).isVisible(), `${viewport.width}: workspace menu button is not visible`);

  results.push({
    width: viewport.width,
    inboxPane: Math.round(geo.inbox.width),
    plannerPane: Math.round(geo.planner.width),
    boardPane: Math.round(geo.board.width),
    panesLeft: Math.round(geo.panes.x),
    panesWidth: Math.round(geo.panes.width),
    headerControls: geo.controls.length,
  });
  await shot(page, `sidebar-board-${viewport.width}.png`);

  const menuButton = page.locator('header').getByRole('button', { name: 'Workspace menu' });
  const openMenu = async () => {
    await menuButton.click();
    const menu = page.getByRole('menu', { name: 'Workspace menu' });
    await menu.waitFor();
    return menu;
  };
  const pick = async (name) => {
    const menu = await openMenu();
    const item = menu.getByRole('menuitem', { name, exact: true });
    assert(await item.isVisible(), `${viewport.width}: menu item "${name}" missing`);
    const itemBox = await item.boundingBox();
    assert(
      itemBox && itemBox.x >= -1 && itemBox.x + itemBox.width <= viewport.width + 1,
      `${viewport.width}: menu item "${name}" is clipped`,
    );
    await item.click();
    await page.getByRole('menu', { name: 'Workspace menu' }).waitFor({ state: 'detached' });
  };

  // Open the menu and confirm every former sidebar destination is present and inside the viewport.
  const menu = await openMenu();
  for (const name of [
    'Boards',
    'Inbox',
    'Planner',
    'My cards',
    'Reports',
    'Activity',
    'Archive',
    'Workspace settings',
  ]) {
    assert(await menu.getByRole('menuitem', { name, exact: true }).isVisible(), `${viewport.width}: menu missing ${name}`);
  }
  assert(
    (await menu.getByRole('menuitem', { name: /^Open board:/ }).count()) === 0,
    `${viewport.width}: board list should not be in the workspace menu`,
  );
  const menuBox = await menu.boundingBox();
  assert(
    menuBox && menuBox.x >= -1 && menuBox.x + menuBox.width <= viewport.width + 1 && menuBox.y >= -1 && menuBox.y + menuBox.height <= viewport.height + 1,
    `${viewport.width}: workspace menu is clipped`,
  );
  if (viewport.width === 1024) await shot(page, 'sidebar-menu-1024.png');
  await page.keyboard.press('Escape');
  await page.getByRole('menu', { name: 'Workspace menu' }).waitFor({ state: 'detached' });

  // Click through every destination from the top bar menu.
  await pick('Inbox');
  await page.waitForURL(/#\/inbox/);
  await page.getByTestId('inbox-view').waitFor();
  assert((await page.locator('aside[aria-label="Primary navigation"]').count()) === 0, 'sidebar returned on Inbox');

  await pick('Planner');
  await page.waitForURL(/#\/planner/);
  await page.getByTestId('planner-view').waitFor();

  await pick('My cards');
  await page.getByRole('heading', { name: 'My cards', exact: true }).waitFor();

  await pick('Reports');
  await page.getByRole('heading', { name: 'Reports', exact: true }).waitFor();

  await pick('Activity');
  await page.getByRole('heading', { name: 'Activity', exact: true }).waitFor();

  await pick('Archive');
  const archive = page.getByRole('dialog', { name: 'Archived boards & items' });
  await archive.waitFor();
  await page.keyboard.press('Escape');
  await archive.waitFor({ state: 'hidden' });

  await pick('Workspace settings');
  const settings = page.getByRole('dialog', { name: 'Workspace settings' });
  await settings.waitFor();
  await page.keyboard.press('Escape');
  await settings.waitFor({ state: 'hidden' });

  await pick('Boards');
  await page.getByTestId('home-view').waitFor();
  await settle(page, 200);
  const homeGeo = await page.evaluate(() => {
    const home = document.querySelector('[data-testid="home-view"]').getBoundingClientRect();
    const content = document.querySelector('[data-testid="home-view"] section > div').getBoundingClientRect();
    return {
      x: home.x,
      width: home.width,
      contentX: content.x,
      scrollWidth: document.documentElement.scrollWidth,
    };
  });
  assert(homeGeo.x <= 1 && Math.abs(homeGeo.width - viewport.width) <= 1, `${viewport.width}: home view is not full width`);
  assert(homeGeo.contentX < 80, `${viewport.width}: home content leaves a gap on the left (${homeGeo.contentX})`);
  assert(homeGeo.scrollWidth <= viewport.width + 1, `${viewport.width}: home scrolls sideways`);
  if (viewport.width === 1440) await shot(page, 'sidebar-home-1440.png');

  // Board list in the menu opens a board, then resize and reload.
  await page.getByRole('button', { name: 'Open board: Product launch' }).first().click();
  await page.locator('[data-list-id]').first().waitFor();
  await settle(page);
  assert((await page.locator('aside[aria-label="Primary navigation"]').count()) === 0, `${viewport.width}: sidebar returned on board`);

  const i0 = await paneWidth(page, 'inbox');
  const p0 = await paneWidth(page, 'planner');
  const b0 = await paneWidth(page, 'board');
  await dragDivider(page, 'pane-divider-1', 40);
  const i1 = await paneWidth(page, 'inbox');
  const p1 = await paneWidth(page, 'planner');
  const b1 = await paneWidth(page, 'board');
  assert(i1 > i0 + 30, `${viewport.width}: dragging divider 1 did not widen Inbox (${i0} -> ${i1})`);
  assert(Math.abs(p1 - p0) <= 2, `${viewport.width}: dragging divider 1 changed Planner (${p0} -> ${p1})`);
  assert(b1 < b0 - 30, `${viewport.width}: dragging divider 1 did not shrink Board (${b0} -> ${b1})`);

  await dragDivider(page, 'pane-divider-2', -30);
  const p2 = await paneWidth(page, 'planner');
  const b2 = await paneWidth(page, 'board');
  assert(p2 < p1 - 20, `${viewport.width}: dragging divider 2 did not shrink Planner (${p1} -> ${p2})`);
  assert(b2 > b1 + 20, `${viewport.width}: dragging divider 2 did not widen Board (${b1} -> ${b2})`);

  await page.reload();
  await page.locator('[data-list-id]').first().waitFor();
  await settle(page, 450);
  assert(Math.abs((await paneWidth(page, 'inbox')) - i1) <= 2, `${viewport.width}: Inbox width did not persist`);
  assert(Math.abs((await paneWidth(page, 'planner')) - p2) <= 2, `${viewport.width}: Planner width did not persist`);
  assert(Math.abs((await paneWidth(page, 'board')) - b2) <= 2, `${viewport.width}: Board width did not persist`);

  await page.getByTestId('pane-divider-2').focus();
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(150);
  assert((await paneWidth(page, 'planner')) === p2 + 16, `${viewport.width}: keyboard resize did not add 16px`);
  await page.getByTestId('pane-divider-2').dblclick();
  await page.waitForTimeout(300);
  assert(Math.abs((await paneWidth(page, 'inbox')) - i0) <= 2, `${viewport.width}: double-click did not reset Inbox`);
  assert(Math.abs((await paneWidth(page, 'planner')) - p0) <= 2, `${viewport.width}: double-click did not reset Planner`);
  assert(Math.abs((await paneWidth(page, 'board')) - b0) <= 2, `${viewport.width}: double-click did not reset Board`);

  const endGeo = await page.evaluate(() => ({
    asideCount: document.querySelectorAll('aside[aria-label="Primary navigation"]').length,
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    panes: document.querySelector('[data-testid="workspace-panes"]')?.getBoundingClientRect().width ?? 0,
  }));
  assert(endGeo.asideCount === 0, `${viewport.width}: sidebar present after resizing`);
  assert(endGeo.scrollWidth <= endGeo.innerWidth + 1, `${viewport.width}: sideways scroll after resizing`);
  assert(Math.abs(endGeo.panes - viewport.width) <= 1, `${viewport.width}: panes lost full width after resizing`);
  await shot(page, `sidebar-board-reset-${viewport.width}.png`);

  console.log(
    `${viewport.width}px OK — panes ${results.at(-1).inboxPane}/${results.at(-1).plannerPane}/${results.at(-1).boardPane}px, all destinations and resizing work`,
  );
  await context.close();
}

// Phone: bottom nav and layout stay unchanged.
{
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`390 console: ${message.text()}`);
  });
  page.on('pageerror', (error) => errors.push(`390 pageerror: ${error.message}`));
  await page.goto(`${BASE}/#/board/board-product-launch`, { waitUntil: 'networkidle' });
  await page.locator('[data-list-id]').first().waitFor();
  await settle(page, 300);
  const nav = page.getByTestId('mobile-bottom-nav');
  assert(await nav.isVisible(), '390: bottom nav is hidden');
  assert((await page.locator('aside[aria-label="Primary navigation"]').count()) === 0, '390: sidebar present');
  assert((await page.locator('header').getByRole('button', { name: 'Workspace menu' }).count()) === 0, '390: desktop workspace menu visible on phone');
  assert((await page.getByTestId('workspace-panes').count()) === 0, '390: desktop panes visible on phone');
  for (const [name, view] of [
    ['Inbox', 'inbox-view'],
    ['Planner', 'planner-view'],
  ]) {
    await nav.getByRole('button', { name, exact: true }).click();
    await page.getByTestId(view).waitFor();
  }
  await nav.getByRole('button', { name: 'Board', exact: true }).click();
  await page.locator('[data-board-canvas]').waitFor();
  const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  assert(mobileOverflow, '390: phone page scrolls sideways');
  console.log('390px phone bottom nav OK');
  await context.close();
}

await browser.close();
if (errors.length > 0) throw new Error(`Console errors:\n${errors.join('\n')}`);
console.log(JSON.stringify({ results }, null, 2));
console.log('VERIFY_OK');
