import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

const appVersion = (
  JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }
).version;

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console.error: ${message.text()}`);
  });
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  return errors;
}

async function seedManyBoards(page: Page) {
  await page.evaluate(async () => {
    type RawState = {
      boards: Array<Record<string, unknown>>;
      workspaces: Array<{ id: string }>;
      recentBoardIds: string[];
      updatedAt: string;
      [key: string]: unknown;
    };
    const state = await new Promise<RawState>((resolve, reject) => {
      const open = indexedDB.open('kando-local', 1);
      open.onerror = () => reject(open.error);
      open.onupgradeneeded = () => {
        if (!open.result.objectStoreNames.contains('workspace')) {
          open.result.createObjectStore('workspace');
        }
      };
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction('workspace', 'readonly');
        const get = tx.objectStore('workspace').get('state');
        get.onsuccess = () => resolve(get.result as RawState);
        get.onerror = () => reject(get.error);
      };
    });
    const base = structuredClone(state.boards.find((board) => board.id === 'board-product-launch') ?? state.boards[0]);
    const workspaceId = state.workspaces[0]?.id ?? 'workspace';
    const now = new Date().toISOString();
    for (let index = 1; index <= 105; index += 1) {
      const id = `seed-board-${index}`;
      if (state.boards.some((board) => board.id === id)) continue;
      const title =
        index === 42
          ? 'Atlas planning board'
          : index === 77
            ? 'Quarterly review'
            : `Programme board ${String(index).padStart(3, '0')}`;
      const description =
        index === 42
          ? 'A quiet home for omega-needle planning across teams'
          : `Seeded workspace board ${index} for the many-board switcher check`;
      state.boards.push({
        ...base,
        id,
        title,
        description,
        workspaceId,
        collectionId: null,
        starred: index === 77 || index === 5,
        archived: false,
        lists: [],
        createdAt: now,
        updatedAt: now,
      });
    }
    state.recentBoardIds = [];
    state.updatedAt = now;
    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open('kando-local', 1);
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction('workspace', 'readwrite');
        tx.objectStore('workspace').put(state, 'state');
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      };
    });
  });
}

async function openSwitcher(page: Page) {
  const trigger = page.locator('header').getByRole('button', { name: /^Switch board:/ });
  await trigger.click();
  const panel = page.getByTestId('board-switcher-panel');
  await expect(panel).toBeVisible();
  return { trigger, panel, search: panel.getByRole('searchbox', { name: 'Search boards' }) };
}

test('board switcher searches 100+ boards, tracks recent and starred, supports keyboard and one-click switching', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Open board: Product launch' }).first().waitFor();
  await seedManyBoards(page);
  await page.reload();
  await page.getByRole('button', { name: 'Open board: Product launch' }).first().waitFor();

  // Home trigger says "Boards"; the panel opens with a focused search field.
  await expect(
    page.locator('header').getByRole('button', { name: 'Switch board: Boards' }),
  ).toBeVisible();
  const { panel, search, trigger } = await openSwitcher(page);
  await expect(search).toBeFocused();
  await expect(panel.getByTestId('board-section-starred')).toContainText('Quarterly review');
  await expect(panel.getByTestId('board-section-recent')).toHaveCount(0);
  const allBoardCount = await panel.getByTestId('board-section-all').getByRole('option').count();
  expect(allBoardCount).toBeGreaterThanOrEqual(100);
  const panelBox = await panel.boundingBox();
  expect(panelBox).not.toBeNull();
  expect(panelBox!.width).toBeLessThanOrEqual(380);
  const listScroll = await panel.getByRole('listbox', { name: 'Boards' }).evaluate((element) => ({
    scrollHeight: element.scrollHeight,
    clientHeight: element.clientHeight,
    overflowY: getComputedStyle(element).overflowY,
  }));
  expect(listScroll.overflowY).toBe('auto');
  expect(listScroll.scrollHeight).toBeGreaterThan(listScroll.clientHeight);

  // Description search finds a board outside recent/starred; Enter opens it in one step.
  await search.fill('omega-needle');
  await expect(panel.getByRole('option')).toHaveCount(1);
  await expect(panel.getByRole('option', { name: 'Atlas planning board' })).toBeVisible();
  await search.press('Enter');
  await expect(panel).toHaveCount(0);
  await expect(page).toHaveURL(/#\/board\/seed-board-42/);
  await expect(page.locator('header').getByRole('button', { name: 'Switch board: Atlas planning board' })).toBeVisible();

  // Current board is highlighted, recent first, and Escape closes back to the trigger.
  const second = await openSwitcher(page);
  await expect(second.search).toBeFocused();
  const currentOption = second.panel.getByRole('option', { name: 'Atlas planning board' });
  await expect(currentOption).toHaveAttribute('data-current', 'true');
  await expect(currentOption).toHaveAttribute('aria-current', 'true');
  await expect(second.panel.getByTestId('board-section-recent').getByRole('option')).toHaveCount(1);
  await second.search.press('Escape');
  await expect(second.panel).toHaveCount(0);
  await expect(second.trigger).toBeFocused();

  // Open a starred board via keyboard Down + Enter; recent order becomes newest first.
  const third = await openSwitcher(page);
  await expect(third.search).toBeFocused();
  await third.search.fill('Quarterly');
  await third.search.press('ArrowDown');
  await third.search.press('ArrowUp');
  await third.search.press('Enter');
  await expect(third.panel).toHaveCount(0);
  await expect(page).toHaveURL(/#\/board\/seed-board-77/);
  await expect(page.locator('header').getByRole('button', { name: 'Switch board: Quarterly review' })).toBeVisible();

  const recentCheck = await openSwitcher(page);
  const recentLabels = await recentCheck.panel
    .getByTestId('board-section-recent')
    .getByRole('option')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label')));
  expect(recentLabels).toEqual(['Quarterly review', 'Atlas planning board']);

  // Keyboard moves through filtered results and ArrowUp wraps; click outside closes.
  await recentCheck.search.fill('Programme board 10');
  await expect(recentCheck.panel.getByRole('option')).toHaveCount(6);
  await expect(recentCheck.panel.locator('[data-active="true"]')).toHaveAttribute(
    'aria-label',
    'Programme board 100',
  );
  await recentCheck.search.press('ArrowDown');
  await expect(recentCheck.panel.locator('[data-active="true"]')).toHaveAttribute(
    'aria-label',
    'Programme board 101',
  );
  await recentCheck.search.press('ArrowUp');
  await recentCheck.search.press('ArrowUp');
  await expect(recentCheck.panel.locator('[data-active="true"]')).toHaveAttribute(
    'aria-label',
    'Programme board 105',
  );
  await recentCheck.search.press('ArrowDown');
  await expect(recentCheck.panel.locator('[data-active="true"]')).toHaveAttribute(
    'aria-label',
    'Programme board 100',
  );
  await recentCheck.search.press('Enter');
  await expect(page).toHaveURL(/#\/board\/seed-board-100/);

  const outside = await openSwitcher(page);
  await page.mouse.click(6, 400);
  await expect(outside.panel).toHaveCount(0);
  await trigger.click();
  await expect(page.getByTestId('board-switcher-panel')).toBeVisible();
  await page.keyboard.press('Escape');

  // "All boards" link goes to the Boards home; Workspace menu keeps every destination but no board list.
  const all = await openSwitcher(page);
  await all.panel.getByTestId('board-switcher-all').click();
  await expect(page.getByTestId('home-view')).toBeVisible();
  await expect(page.locator('header').getByRole('button', { name: 'Switch board: Boards' })).toBeVisible();
  await page.locator('header').getByRole('button', { name: 'Workspace menu' }).click();
  const menu = page.getByRole('menu', { name: 'Workspace menu' });
  for (const name of ['Boards', 'Inbox', 'Planner', 'My cards', 'Reports', 'Activity', 'Archive', 'Workspace settings']) {
    await expect(menu.getByRole('menuitem', { name, exact: true })).toBeVisible();
  }
  await expect(menu.getByRole('menuitem', { name: /^Open board:/ })).toHaveCount(0);
  await page.keyboard.press('Escape');

  expect(errors).toEqual([]);
});

test('board switcher works on a phone at 390px and the footer shows the real app version without a reset link', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Open board: Product launch' }).first().waitFor();

  // Footer: real version, never v3.0, and reset is not offered in the normal app.
  const footer = page.locator('footer');
  await expect(footer.getByTestId('home-version')).toHaveText(`Kando · v${appVersion}`);
  await expect(page.getByTestId('home-view')).not.toContainText('v3.0');
  await expect(footer.getByRole('button', { name: 'Reset sample data' })).toHaveCount(0);
  await expect(footer.getByRole('button', { name: /Reset sample data/i })).toHaveCount(0);

  // Phone home trigger.
  await expect(page.locator('header').getByRole('button', { name: 'Switch board: Boards' })).toBeVisible();
  const homeSwitcher = await openSwitcher(page);
  const homeBox = await homeSwitcher.panel.boundingBox();
  expect(homeBox).not.toBeNull();
  expect(homeBox!.x).toBeGreaterThanOrEqual(0);
  expect(homeBox!.x + homeBox!.width).toBeLessThanOrEqual(390);
  await homeSwitcher.panel.getByRole('option', { name: 'Product launch', exact: true }).click();
  await expect(page).toHaveURL(/#\/board\/board-product-launch/);
  await expect(page.locator('[data-list-id]').first()).toBeVisible();

  // Phone board header trigger opens the panel inside the viewport; search + Enter switches board.
  const boardSwitcher = await openSwitcher(page);
  await expect(boardSwitcher.trigger).toHaveText('Product launch');
  const boardBox = await boardSwitcher.panel.boundingBox();
  expect(boardBox).not.toBeNull();
  expect(boardBox!.x).toBeGreaterThanOrEqual(0);
  expect(boardBox!.x + boardBox!.width).toBeLessThanOrEqual(390);
  expect(boardBox!.y + boardBox!.height).toBeLessThanOrEqual(844);
  await expect(boardSwitcher.search).toBeFocused();
  await boardSwitcher.search.fill('Studio');
  await boardSwitcher.search.press('Enter');
  await expect(boardSwitcher.panel).toHaveCount(0);
  await expect(page).toHaveURL(/#\/board\/board-studio-ops/);
  await expect(page.locator('header').getByRole('button', { name: 'Switch board: Studio ops' })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  expect(overflow).toBe(true);
  expect(errors).toEqual([]);
});
