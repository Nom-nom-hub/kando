import { test, expect, type Page } from '@playwright/test';
import { openSettingsFromAvatar } from './helpers';

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console.error: ${message.text()}`);
  });
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  return errors;
}

function cardByTitle(page: Page, title: string) {
  return page
    .locator('[data-card-id]')
    .filter({ has: page.getByRole('button', { name: `Edit card title: ${title}` }) });
}

async function setDensity(page: Page, density: 'Compact' | 'Comfortable') {
  await openSettingsFromAvatar(page);
  const settings = page.getByRole('dialog', { name: 'Make Kando yours' });
  await settings.getByRole('button', { name: `Density: ${density}` }).click();
  await settings.getByRole('button', { name: 'Cancel' }).click();
  await expect(settings).toBeHidden();
}

async function paneWidth(page: Page, pane: 'inbox' | 'planner' | 'board'): Promise<number> {
  return page
    .locator(`[data-pane="${pane}"]`)
    .evaluate((element) => Math.round(element.getBoundingClientRect().width));
}

test('double-clicking a pane divider resets pane widths and saves the default layout', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#/board/board-product-launch');
  await page.locator('[data-list-id]').first().waitFor();
  await page.waitForTimeout(400);

  const defaultInbox = await paneWidth(page, 'inbox');
  const divider = page.getByTestId('pane-divider-1');
  const box = await divider.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.down();
  await page.mouse.move(box!.x + box!.width / 2 + 70, box!.y + box!.height / 2, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  const widened = await paneWidth(page, 'inbox');
  expect(widened).toBeGreaterThan(defaultInbox + 30);

  // Real pointer double-click (which preventDefault on pointerdown would otherwise eat).
  await divider.dblclick();
  await page.waitForTimeout(300);
  expect(Math.abs((await paneWidth(page, 'inbox')) - defaultInbox)).toBeLessThanOrEqual(2);

  await page.reload();
  await page.locator('[data-list-id]').first().waitFor();
  await page.waitForTimeout(400);
  expect(Math.abs((await paneWidth(page, 'inbox')) - defaultInbox)).toBeLessThanOrEqual(2);
  expect(errors).toEqual([]);
});

test('compact density visibly tightens cards and list rows and persists after reload', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#/board/board-product-launch');
  await page.locator('[data-card-id]').first().waitFor();

  const card = cardByTitle(page, 'Design the onboarding checklist');
  const comfortableCard = await card.boundingBox();
  expect(comfortableCard).not.toBeNull();
  await expect(card.locator('.card-meta-secondary')).toBeVisible();
  await expect(card.locator('.kando-card-members')).toBeVisible();

  await setDensity(page, 'Compact');
  await expect(page.locator('html')).toHaveAttribute('data-density', 'compact');
  const compactCard = await card.boundingBox();
  expect(compactCard).not.toBeNull();
  expect(compactCard!.height, 'compact card is visibly shorter').toBeLessThan(
    comfortableCard!.height * 0.82,
  );
  await expect(card.locator('.card-meta-secondary')).toBeHidden();
  await expect(card.locator('.kando-card-members')).toBeHidden();

  // Compact list view rows are shorter too.
  await page.getByRole('tab', { name: 'List view' }).click();
  await expect(page.getByRole('table')).toBeVisible();
  const compactRowHeight = await page
    .locator('table.kando-list-table tbody tr')
    .first()
    .evaluate((el) => el.getBoundingClientRect().height);
  await setDensity(page, 'Comfortable');
  const comfortableRowHeight = await page
    .locator('table.kando-list-table tbody tr')
    .first()
    .evaluate((el) => el.getBoundingClientRect().height);
  expect(compactRowHeight, 'compact list row is shorter').toBeLessThan(comfortableRowHeight - 6);

  await setDensity(page, 'Compact');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-density', 'compact');
  await expect(page.getByRole('tab', { name: 'List view' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  const persistedRowHeight = await page
    .locator('table.kando-list-table tbody tr')
    .first()
    .evaluate((el) => el.getBoundingClientRect().height);
  expect(Math.abs(persistedRowHeight - compactRowHeight)).toBeLessThanOrEqual(2);
  expect(errors).toEqual([]);
});

test('home cards show one collection name, one count line, star button only and one New board', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto('/');
    await page.getByTestId('home-view').waitFor();
    await page.getByRole('button', { name: 'Open board: Product launch' }).first().waitFor();

    // One primary New board action on Home.
    await expect(page.getByRole('button', { name: 'New board', exact: true })).toHaveCount(1);

    // Workspace only appears once in the hero (no duplicated "Local-first workspace").
    const homeText = await page.getByTestId('home-view').innerText();
    expect(homeText).not.toMatch(/local-first workspace/i);
    expect(homeText).not.toContain('MY WORKSPACE ·');
    expect(homeText).toMatch(/Product[\s\S]*Product launch[\s\S]*4 lists\s*·\s*12 cards/);

    const card = page
      .locator('[data-board-card]')
      .filter({ has: page.getByRole('button', { name: 'Open board: Product launch' }) })
      .first();
    await expect(card).toBeVisible();
    await expect(card.locator('[data-board-badge="counts"]')).toHaveCount(0);
    await expect(card.getByRole('button', { name: 'Unstar Product launch' })).toBeVisible();
    // No red "Starred" label on the card; the star button is the only starred marker.
    expect(await card.innerText()).not.toContain('Starred');
    // Counts appear once on the card.
    const countsMeta = card.locator('[data-board-meta="counts"]');
    await expect(countsMeta).toContainText(/4 lists\s*·\s*12 cards/);
    // The collection name appears in the section heading, not in the card meta.
    await expect(countsMeta).not.toContainText('Product');

    // The cover title pill stays fully readable inside the cover at both widths.
    const badge = card.locator('[data-board-badge="background"]');
    await expect(badge).toBeVisible();
    await expect(badge).toHaveText('Aurora Mesh');
    const fit = await badge.evaluate((element) => {
      const cover = element.closest('[data-board-cover]')?.getBoundingClientRect();
      const rect = element.getBoundingClientRect();
      const label = element.querySelector('span');
      return {
        insideCover: Boolean(
          cover &&
            rect.left >= cover.left - 1 &&
            rect.right <= cover.right + 1 &&
            rect.top >= cover.top - 1 &&
            rect.bottom <= cover.bottom + 1,
        ),
        labelFits: label ? label.scrollWidth <= label.clientWidth + 1 : false,
        labelHeight: label?.getBoundingClientRect().height ?? 0,
      };
    });
    expect(fit.insideCover, `${viewport.width} cover pill inside cover`).toBe(true);
    expect(fit.labelFits, `${viewport.width} cover pill label not clipped`).toBe(true);
    expect(fit.labelHeight).toBeGreaterThan(10);

    // "Saved locally" is a quiet status span, not a button.
    if (viewport.width >= 640) {
      const saved = page.getByTestId('saved-locally');
      await expect(saved).toBeVisible();
      await expect(saved).toHaveJSProperty('tagName', 'SPAN');
      await expect(saved).not.toHaveAttribute('role', 'button');
      const bg = await saved.evaluate((element) => getComputedStyle(element).backgroundColor);
      expect(bg).toBe('rgba(0, 0, 0, 0)');
    }
  }
  expect(errors).toEqual([]);
});

test('board name appears once in the header and the pane title edits full text without clipping', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#/board/board-product-launch');
  await page.locator('[data-card-id]').first().waitFor();

  const header = page.locator('header');
  await expect(header.locator('[data-board-switcher-label]:visible')).toHaveCount(1);
  await expect(header.locator('[data-board-switcher-label]:visible')).toHaveText('Product launch');
  await expect(header.locator('[aria-label^="Edit board title"]')).toHaveCount(0);
  await expect(header.locator('h1')).toHaveCount(0);
  const switcher = header.getByRole('button', { name: 'Switch board: Product launch' });
  await expect(switcher).toBeVisible();
  await expect(switcher.locator('[data-board-switcher-label]')).toHaveText('Product launch');

  // Pane editable title is separate from the header.
  const paneTitle = page.locator('[data-pane="board"]').getByRole('button', {
    name: 'Edit board title: Product launch',
  });
  await expect(paneTitle).toBeVisible();

  const longTitle =
    'Product launch with a much longer board name that wraps fully in the pane';
  await paneTitle.dblclick();
  const input = page.getByRole('textbox', { name: 'board title: Product launch' });
  await expect(input).toBeVisible();
  await input.fill(longTitle);
  const inputMetrics = await input.evaluate((element) => ({
    scrollWidth: element.scrollWidth,
    clientWidth: element.clientWidth,
    scrollHeight: element.scrollHeight,
    clientHeight: element.clientHeight,
  }));
  expect(inputMetrics.scrollWidth).toBeLessThanOrEqual(inputMetrics.clientWidth + 1);
  expect(inputMetrics.clientHeight).toBeGreaterThanOrEqual(inputMetrics.scrollHeight - 2);
  await input.press('Enter');

  const renamed = page.locator('[data-pane="board"]').getByRole('button', {
    name: `Edit board title: ${longTitle}`,
  });
  await expect(renamed).toBeVisible();
  await expect(renamed).toHaveText(longTitle);
  const displayMetrics = await renamed.evaluate((element) => ({
    scrollWidth: element.scrollWidth,
    clientWidth: element.clientWidth,
    scrollHeight: element.scrollHeight,
    clientHeight: element.clientHeight,
  }));
  expect(displayMetrics.scrollWidth).toBeLessThanOrEqual(displayMetrics.clientWidth + 1);
  expect(displayMetrics.scrollHeight).toBeLessThanOrEqual(displayMetrics.clientHeight + 2);

  // Header keeps a single visible switcher node with the full name and a tooltip.
  const headerLabel = header.locator('[data-board-switcher-label]:visible');
  await expect(headerLabel).toHaveCount(1);
  await expect(headerLabel).toHaveText(longTitle);
  await expect(headerLabel).toHaveAttribute('title', longTitle);
  expect(errors).toEqual([]);
});

test('pane toggles and board view tabs have one clear hierarchy', async ({ page }) => {
  test.setTimeout(90_000);
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#/board/board-product-launch');
  await page.locator('[data-card-id]').first().waitFor();

  const viewTabs = page.getByRole('tablist', { name: 'Board views' });
  await expect(viewTabs).toBeVisible();
  await expect(viewTabs).toHaveCount(1);
  await expect(page.locator('header').getByRole('tablist')).toHaveCount(0);
  const tabsInBoardPane = await viewTabs.evaluate((element) =>
    Boolean(element.closest('[data-pane="board"]')),
  );
  expect(tabsInBoardPane).toBe(true);
  await expect(viewTabs.getByRole('tab', { name: 'Board view' })).toHaveAttribute(
    'aria-selected',
    'true',
  );

  const paneToggle = page.getByTestId('pane-toggle-board');
  await expect(paneToggle).toHaveAttribute('aria-current', 'page');
  const colors = await page.evaluate(() => {
    const pane = document.querySelector('[data-testid="pane-toggle-board"]') as HTMLElement;
    const tab = document.querySelector(
      '[role="tablist"][aria-label="Board views"] [role="tab"][aria-selected="true"]',
    ) as HTMLElement;
    return {
      pane: getComputedStyle(pane).backgroundColor,
      tab: getComputedStyle(tab).backgroundColor,
    };
  });
  expect(colors.pane).not.toBe('rgba(0, 0, 0, 0)');
  expect(colors.tab).not.toBe('rgba(0, 0, 0, 0)');
  expect(colors.pane, 'pane toggle and view tab use different selected styles').not.toBe(
    colors.tab,
  );

  // Filter controls sit together; the filter panel is collapsed by default and opens on demand.
  const filters = page.getByRole('region', { name: 'Card filters' });
  await expect(filters.getByRole('button', { name: 'Filter cards' })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await expect(page.locator('#board-filter-text')).toHaveCount(0);
  await expect(filters.getByRole('combobox', { name: 'Sort cards' })).toBeVisible();
  await filters.getByRole('button', { name: 'Filter cards' }).click();
  await expect(filters.getByRole('button', { name: 'Filter cards' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await expect(page.getByLabel('Filter cards by text')).toBeVisible();
  await expect(filters.getByRole('button', { name: 'Save this filter' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('phone bottom tabs highlight the current page and Home has no duplicate boards switcher', async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  const errors = collectErrors(page);
  await page.goto('/');
  await page.getByTestId('home-view').waitFor();
  const nav = page.getByTestId('mobile-bottom-nav');
  await expect(nav).toBeVisible();
  await expect(nav.getByRole('button', { name: 'Home', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(nav.getByRole('button', { name: 'Board', exact: true })).not.toHaveAttribute(
    'aria-current',
    'page',
  );
  // Only one boards control: no header switcher on phone Home.
  await expect(page.locator('header').getByRole('button', { name: /^Switch board:/ })).toHaveCount(0);
  await expect(page.getByTestId('mobile-workspace-name')).toHaveText('My workspace');

  await page.getByRole('button', { name: 'Open board: Product launch' }).click();
  await page.locator('[data-card-id]').first().waitFor();
  await expect(nav.getByRole('button', { name: 'Board', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(nav.getByRole('button', { name: 'Home', exact: true })).not.toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(
    page.locator('header').getByRole('button', { name: 'Switch board: Product launch' }),
  ).toBeVisible();

  await nav.getByRole('button', { name: 'Inbox', exact: true }).click();
  await expect(page.getByTestId('inbox-view')).toBeVisible();
  await expect(nav.getByRole('button', { name: 'Inbox', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(nav.getByRole('button', { name: 'Board', exact: true })).not.toHaveAttribute(
    'aria-current',
    'page',
  );

  await nav.getByRole('button', { name: 'Home', exact: true }).click();
  await expect(page.getByTestId('home-view')).toBeVisible();
  await expect(nav.getByRole('button', { name: 'Home', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(page.locator('header').getByRole('button', { name: /^Switch board:/ })).toHaveCount(0);
  expect(errors).toEqual([]);
  await context.close();
});
