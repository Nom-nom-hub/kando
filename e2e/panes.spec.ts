import { test, expect, type Page } from '@playwright/test';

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

function listByTitle(page: Page, title: string) {
  return page
    .locator('[data-list-id]')
    .filter({ has: page.getByRole('button', { name: `Edit list title: ${title}` }) });
}

async function cardTitlesInList(page: Page, listTitle: string): Promise<string[]> {
  return listByTitle(page, listTitle).locator('[data-card-id] h4').allInnerTexts();
}

async function openBoard(page: Page) {
  await page.goto('/#/board/board-product-launch');
  await page.locator('[data-list-id]').first().waitFor();
  await page.waitForTimeout(450);
}

async function switchBoard(page: Page, title: string) {
  await page.locator('header').getByRole('button', { name: /^Switch board:/ }).click();
  const panel = page.getByTestId('board-switcher-panel');
  await expect(panel).toBeVisible();
  await panel.getByRole('option', { name: title, exact: true }).click();
  await expect(panel).toHaveCount(0);
}

async function touchDragDivider(page: Page, testId: string, dx: number, touchPoints?: { checkHint?: boolean }) {
  const context = page.context();
  const client = await context.newCDPSession(page);
  const box = await page.getByTestId(testId).boundingBox();
  if (!box) throw new Error(`Missing divider ${testId}`);
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await client.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x, y, id: 1 }],
  });
  for (let step = 1; step <= 14; step += 1) {
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: x + (dx * step) / 14, y, id: 1 }],
    });
    await page.waitForTimeout(20);
  }
  if (touchPoints?.checkHint) {
    await expect(page.getByTestId('pane-close-hint')).toHaveCount(1);
    await expect(page.getByTestId('pane-close-hint')).toBeVisible();
    await expect(page.getByText(/Release to close/)).toHaveCount(1);
  }
  await page.waitForTimeout(100);
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(450);
}

async function paneWidth(page: Page, pane: 'inbox' | 'planner' | 'board'): Promise<number> {
  return page
    .locator(`[data-pane="${pane}"]`)
    .evaluate((element) => Math.round(element.getBoundingClientRect().width));
}

async function expectNoOverflow(page: Page) {
  const sizes = await page.evaluate(() => ({
    doc: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
    win: window.innerWidth,
  }));
  expect(sizes.doc).toBeLessThanOrEqual(sizes.win + 1);
  expect(sizes.body).toBeLessThanOrEqual(sizes.win + 1);
}

async function dragDivider(page: Page, testId: string, dx: number) {
  const box = await page.getByTestId(testId).boundingBox();
  if (!box) throw new Error(`Missing divider ${testId}`);
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(120);
}

async function dragCardOnto(page: Page, sourceTitle: string, targetTitle: string) {
  const source = cardByTitle(page, sourceTitle);
  await source.scrollIntoViewIfNeeded();
  await source.hover();
  const handle = source.getByRole('button', { name: `Drag card ${sourceTitle}` });
  const handleBox = await handle.boundingBox();
  const targetBox = await cardByTitle(page, targetTitle).boundingBox();
  if (!handleBox || !targetBox) throw new Error('Could not measure drag source or target');
  const startX = handleBox.x + handleBox.width / 2;
  const startY = handleBox.y + handleBox.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 14, startY + 10, { steps: 5 });
  await page.mouse.move(
    targetBox.x + targetBox.width / 2,
    targetBox.y + targetBox.height * 0.25,
    { steps: 14 },
  );
  await page.waitForTimeout(250);
  await page.mouse.up();
  await page.waitForTimeout(400);
}

test('desktop workspace shows resizable Inbox, Planner and Board panes with bar, active state and no overflow', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openBoard(page);

  const workspace = page.getByTestId('workspace-panes');
  await expect(workspace).toBeVisible();
  await expect(page.getByTestId('inbox-pane')).toBeVisible();
  await expect(page.getByTestId('planner-pane')).toBeVisible();
  await expect(page.locator('[data-pane="board"] [data-board-canvas]')).toBeVisible();

  const boxes = await page.evaluate(() => {
    const rect = (selector: string) => {
      const element = document.querySelector(selector);
      if (!element) return null;
      const box = element.getBoundingClientRect();
      return {
        x: Math.round(box.x),
        y: Math.round(box.y),
        width: Math.round(box.width),
        height: Math.round(box.height),
      };
    };
    return {
      header: rect('header'),
      aside: rect('aside[aria-label="Primary navigation"]'),
      bar: rect('[data-testid="workspace-bar"]'),
      inbox: rect('[data-pane="inbox"]'),
      planner: rect('[data-pane="planner"]'),
      board: rect('[data-pane="board"]'),
    };
  });
  expect(boxes.header).not.toBeNull();
  expect(boxes.aside).toBeNull();
  expect(boxes.bar).not.toBeNull();
  expect(boxes.inbox).not.toBeNull();
  expect(boxes.planner).not.toBeNull();
  expect(boxes.board).not.toBeNull();
  expect(boxes.inbox!.x).toBeLessThan(boxes.planner!.x);
  expect(boxes.planner!.x).toBeLessThan(boxes.board!.x);
  expect(boxes.inbox!.width).toBeGreaterThanOrEqual(220);
  expect(boxes.planner!.width).toBeGreaterThanOrEqual(230);
  expect(boxes.board!.width).toBeGreaterThanOrEqual(320);
  expect(Math.abs(boxes.inbox!.y - boxes.board!.y)).toBeLessThanOrEqual(2);
  // No sidebar: panes and bar span the full viewport width.
  expect(boxes.inbox!.x).toBeLessThanOrEqual(1);
  expect(Math.abs(boxes.board!.x + boxes.board!.width - 1440)).toBeLessThanOrEqual(1);
  expect(boxes.board!.width).toBeGreaterThanOrEqual(900);
  expect(boxes.bar!.y).toBeGreaterThanOrEqual(boxes.header!.y + boxes.header!.height - 1);
  expect(boxes.bar!.x).toBe(0);
  expect(boxes.bar!.width).toBe(1440);
  const barInHeader = await page
    .getByTestId('workspace-bar')
    .evaluate((element) => Boolean(element.closest('header')));
  expect(barInHeader).toBe(false);

  for (const pane of ['inbox', 'planner', 'board'] as const) {
    await expect(page.getByTestId(`pane-toggle-${pane}`)).toHaveAttribute('aria-pressed', 'true');
  }

  // Each pane has its own scroll area. The compact Inbox pane stays fixed and
  // its content column scrolls inside it.
  const inboxPaneOverflow = await page
    .getByTestId('inbox-pane')
    .evaluate((element) => getComputedStyle(element).overflowY);
  expect(inboxPaneOverflow).toBe('hidden');
  const inboxScroll = await page.getByTestId('inbox-content').evaluate((element) => {
    const style = getComputedStyle(element);
    element.scrollTo(0, 240);
    return {
      overflowY: style.overflowY,
      scrollHeight: element.scrollHeight,
      clientHeight: element.clientHeight,
      scrollTop: element.scrollTop,
    };
  });
  expect(inboxScroll.overflowY).toBe('auto');
  expect(inboxScroll.scrollHeight).toBeGreaterThan(inboxScroll.clientHeight);
  expect(inboxScroll.scrollTop).toBeGreaterThan(0);

  const plannerScroll = await page.getByTestId('planner-pane').evaluate((element) => {
    const style = getComputedStyle(element);
    element.scrollTo(0, 240);
    return {
      overflowY: style.overflowY,
      scrollHeight: element.scrollHeight,
      clientHeight: element.clientHeight,
      scrollTop: element.scrollTop,
    };
  });
  expect(plannerScroll.overflowY).toBe('auto');
  expect(plannerScroll.scrollHeight).toBeGreaterThan(plannerScroll.clientHeight);
  expect(plannerScroll.scrollTop).toBeGreaterThan(0);

  const boardScroll = await page.locator('[data-pane="board"] .board-scroll').evaluate((element) => {
    const style = getComputedStyle(element);
    element.scrollTo(240, 0);
    return {
      overflowX: style.overflowX,
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
      scrollLeft: element.scrollLeft,
    };
  });
  expect(boardScroll.overflowX).toBe('auto');
  expect(boardScroll.scrollWidth).toBeGreaterThan(boardScroll.clientWidth);
  expect(boardScroll.scrollLeft).toBeGreaterThan(0);

  // Clicking a pane makes it active with a smooth transition.
  await expect(workspace).toHaveAttribute('data-active-pane', 'board');
  await page.getByTestId('inbox-pane').getByRole('heading', { name: 'Inbox', exact: true }).click();
  await expect(workspace).toHaveAttribute('data-active-pane', 'inbox');
  await expect(page.locator('[data-pane="inbox"]')).toHaveAttribute('data-active', 'true');
  await page.getByTestId('planner-pane').getByRole('heading', { name: 'Planner', exact: true }).click();
  await expect(workspace).toHaveAttribute('data-active-pane', 'planner');
  await page.locator('[data-pane="board"] [aria-label="Board views"]').click();
  await expect(workspace).toHaveAttribute('data-active-pane', 'board');

  const motion = await page.evaluate(() => {
    const grid = document.querySelector('[data-testid="workspace-panes"]') as HTMLElement;
    const content = document.querySelector('.pane-content') as HTMLElement;
    const toggle = document.querySelector('[data-testid="pane-toggle-inbox"]') as HTMLElement;
    const gridStyle = getComputedStyle(grid);
    const contentStyle = getComputedStyle(content);
    const toggleStyle = getComputedStyle(toggle);
    return {
      gridDuration: gridStyle.transitionDuration,
      gridEasing: gridStyle.transitionTimingFunction,
      contentDuration: contentStyle.transitionDuration,
      contentEasing: contentStyle.transitionTimingFunction,
      toggleEasing: toggleStyle.transitionTimingFunction,
    };
  });
  expect(motion.gridDuration).toContain('0.24s');
  expect(motion.gridEasing).toContain('cubic-bezier(0.16, 1, 0.3, 1)');
  expect(motion.contentDuration).toContain('0.22s');
  expect(motion.contentEasing).toContain('cubic-bezier(0.16, 1, 0.3, 1)');
  expect(motion.toggleEasing).toContain('cubic-bezier(0.34, 1.56, 0.64, 1)');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  const reduced = await page.evaluate(() => {
    const grid = document.querySelector('[data-testid="workspace-panes"]') as HTMLElement;
    return parseFloat(getComputedStyle(grid).transitionDuration);
  });
  expect(reduced).toBeLessThanOrEqual(0.001);
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  await expectNoOverflow(page);
  expect(errors).toEqual([]);
});

test('pane toggle buttons show and hide each pane with smooth width transition and empty state', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openBoard(page);

  const initialInbox = await paneWidth(page, 'inbox');
  const initialPlanner = await paneWidth(page, 'planner');
  const initialBoard = await paneWidth(page, 'board');

  // Hide Inbox: width animates, Board grows, then the pane unmounts.
  // Slow the animation timeline so the mid-transition frame is sampled even on a busy machine.
  const client = await page.context().newCDPSession(page);
  await client.send('Animation.enable');
  await client.send('Animation.setPlaybackRate', { playbackRate: 0.1 });
  const samples = await page.evaluate(async () => {
    const button = document.querySelector('[data-testid="pane-toggle-inbox"]') as HTMLButtonElement | null;
    const pane = document.querySelector('[data-pane="inbox"]') as HTMLElement | null;
    if (!button || !pane) return [];
    const widths: number[] = [];
    button.click();
    const start = performance.now();
    await new Promise<void>((resolve) => {
      const tick = () => {
        widths.push(Math.round(pane.getBoundingClientRect().width));
        if (performance.now() - start < 220) window.requestAnimationFrame(tick);
        else resolve();
      };
      window.requestAnimationFrame(tick);
    });
    return widths;
  });
  await client.send('Animation.setPlaybackRate', { playbackRate: 1 });
  await page.evaluate(() => {
    for (const animation of document.getAnimations()) {
      try {
        animation.finish();
      } catch {
        // Ignore animations that cannot finish.
      }
    }
  });
  await client.send('Animation.disable');
  expect(samples.some((width) => width > 0 && width < initialInbox)).toBe(true);
  await page.waitForTimeout(150);
  expect(await paneWidth(page, 'inbox')).toBe(0);
  await expect(page.getByTestId('pane-toggle-inbox')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('inbox-pane')).toHaveCount(0);
  const boardAfterInbox = await paneWidth(page, 'board');
  expect(boardAfterInbox).toBeGreaterThan(initialBoard + 200);
  expect(await paneWidth(page, 'planner')).toBe(initialPlanner);

  await page.getByTestId('pane-toggle-inbox').click();
  await page.waitForTimeout(350);
  await expect(page.getByTestId('pane-toggle-inbox')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('inbox-pane')).toBeVisible();
  expect(Math.abs((await paneWidth(page, 'inbox')) - initialInbox)).toBeLessThanOrEqual(2);
  expect(Math.abs((await paneWidth(page, 'board')) - initialBoard)).toBeLessThanOrEqual(2);

  // Hide Planner.
  await page.getByTestId('pane-toggle-planner').click();
  await page.waitForTimeout(350);
  await expect(page.getByTestId('pane-toggle-planner')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('planner-pane')).toHaveCount(0);
  expect(await paneWidth(page, 'board')).toBeGreaterThan(initialBoard + 200);
  await page.getByTestId('pane-toggle-planner').click();
  await page.waitForTimeout(350);
  await expect(page.getByTestId('planner-pane')).toBeVisible();
  expect(Math.abs((await paneWidth(page, 'planner')) - initialPlanner)).toBeLessThanOrEqual(2);

  // Hide Board: Inbox and Planner stay, Planner fills the remaining width.
  await page.getByTestId('pane-toggle-board').click();
  await page.waitForTimeout(350);
  await expect(page.getByTestId('pane-toggle-board')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('[data-pane="board"] [data-board-canvas]')).toHaveCount(0);
  await expect(page.getByTestId('inbox-pane')).toBeVisible();
  await expect(page.getByTestId('planner-pane')).toBeVisible();
  expect(await paneWidth(page, 'inbox')).toBe(initialInbox);
  expect(await paneWidth(page, 'planner')).toBeGreaterThan(initialPlanner + 300);
  await page.getByTestId('pane-toggle-board').click();
  await page.waitForTimeout(350);
  await expect(page.locator('[data-pane="board"] [data-board-canvas]')).toBeVisible();
  expect(Math.abs((await paneWidth(page, 'board')) - initialBoard)).toBeLessThanOrEqual(2);

  // Hide all panes: a calm empty state offers to show each pane again.
  await page.getByTestId('pane-toggle-inbox').click();
  await page.getByTestId('pane-toggle-planner').click();
  await page.getByTestId('pane-toggle-board').click();
  await page.waitForTimeout(400);
  const empty = page.getByTestId('workspace-empty');
  await expect(empty).toBeVisible();
  await expect(page.getByTestId('inbox-pane')).toHaveCount(0);
  await expect(page.getByTestId('planner-pane')).toHaveCount(0);
  await expect(page.locator('[data-pane="board"] [data-board-canvas]')).toHaveCount(0);
  await empty.getByRole('button', { name: 'Show Inbox' }).click();
  await page.waitForTimeout(350);
  await expect(page.getByTestId('inbox-pane')).toBeVisible();
  await expect(empty).toHaveCount(0);
  await page.getByTestId('pane-toggle-planner').click();
  await page.getByTestId('pane-toggle-board').click();
  await page.waitForTimeout(350);
  await expect(page.getByTestId('planner-pane')).toBeVisible();
  await expect(page.locator('[data-pane="board"] [data-board-canvas]')).toBeVisible();

  await expectNoOverflow(page);
  expect(errors).toEqual([]);
});

test('dividers drag, clamp to min and max, double-click resets, and layout survives reload', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openBoard(page);

  const initialInbox = await paneWidth(page, 'inbox');
  const initialPlanner = await paneWidth(page, 'planner');
  const initialBoard = await paneWidth(page, 'board');

  // Drag the Inbox/Planner divider 60px right.
  const divider1 = await page.getByTestId('pane-divider-1').boundingBox();
  if (!divider1) throw new Error('Missing Inbox/Planner divider');
  const startX = divider1.x + divider1.width / 2;
  const startY = divider1.y + divider1.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 60, startY, { steps: 10 });
  const during = await page.evaluate(() => ({
    cursor: getComputedStyle(document.body).cursor,
    userSelect: getComputedStyle(document.body).userSelect,
    resizing: document.querySelector('[data-testid="workspace-panes"]')?.getAttribute('data-resizing'),
  }));
  expect(during.cursor).toBe('col-resize');
  expect(during.userSelect).toBe('none');
  expect(during.resizing).toBe('true');
  await page.mouse.up();
  await page.waitForTimeout(120);

  const draggedInbox = await paneWidth(page, 'inbox');
  const draggedPlanner = await paneWidth(page, 'planner');
  const draggedBoard = await paneWidth(page, 'board');
  expect(draggedInbox).toBeGreaterThan(initialInbox + 50);
  expect(draggedInbox).toBeLessThan(initialInbox + 70);
  expect(Math.abs(draggedPlanner - initialPlanner)).toBeLessThanOrEqual(2);
  expect(draggedBoard).toBeLessThan(initialBoard - 50);

  // Drag the Planner/Board divider 40px right.
  await dragDivider(page, 'pane-divider-2', 40);
  const plannerAfter = await paneWidth(page, 'planner');
  const boardAfter = await paneWidth(page, 'board');
  expect(plannerAfter).toBeGreaterThan(draggedPlanner + 30);
  expect(boardAfter).toBeLessThan(draggedBoard - 30);

  // Short drags clamp at minimum and maximum widths; panes never collapse to zero.
  await dragDivider(page, 'pane-divider-1', -120);
  const minInbox = await paneWidth(page, 'inbox');
  const minBoard = await paneWidth(page, 'board');
  expect(minInbox).toBeGreaterThanOrEqual(220);
  expect(minInbox).toBeLessThanOrEqual(222);
  expect(minBoard).toBeGreaterThanOrEqual(320);
  expect(await paneWidth(page, 'planner')).toBeGreaterThanOrEqual(230);

  await dragDivider(page, 'pane-divider-1', 200);
  const maxInbox = await paneWidth(page, 'inbox');
  expect(maxInbox).toBeLessThanOrEqual(420);
  expect(maxInbox).toBeGreaterThanOrEqual(418);
  expect(await paneWidth(page, 'board')).toBeGreaterThanOrEqual(320);

  // Double-click resets widths to defaults.
  await page.getByTestId('pane-divider-1').dblclick();
  await page.waitForTimeout(300);
  expect(Math.abs((await paneWidth(page, 'inbox')) - initialInbox)).toBeLessThanOrEqual(2);
  expect(Math.abs((await paneWidth(page, 'planner')) - initialPlanner)).toBeLessThanOrEqual(2);
  expect(Math.abs((await paneWidth(page, 'board')) - initialBoard)).toBeLessThanOrEqual(2);

  // Keyboard nudge on a divider also resizes and persists.
  await page.getByTestId('pane-divider-1').focus();
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(100);
  expect(await paneWidth(page, 'inbox')).toBe(initialInbox + 16);
  await page.getByTestId('pane-divider-1').dblclick();
  await page.waitForTimeout(250);

  // Drag, hide Planner, reload: open state and widths come back.
  await dragDivider(page, 'pane-divider-1', 50);
  const savedInbox = await paneWidth(page, 'inbox');
  expect(savedInbox).toBeGreaterThan(initialInbox + 40);
  await page.getByTestId('pane-toggle-planner').click();
  await page.waitForTimeout(350);
  await expect(page.getByTestId('planner-pane')).toHaveCount(0);

  await page.reload();
  await page.locator('[data-list-id]').first().waitFor();
  await page.waitForTimeout(450);
  await expect(page.getByTestId('pane-toggle-planner')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('planner-pane')).toHaveCount(0);
  await expect(page.getByTestId('inbox-pane')).toBeVisible();
  expect(Math.abs((await paneWidth(page, 'inbox')) - savedInbox)).toBeLessThanOrEqual(2);
  expect(await paneWidth(page, 'board')).toBeGreaterThan(initialBoard);

  await page.getByTestId('pane-toggle-planner').click();
  await page.waitForTimeout(350);
  await expect(page.getByTestId('planner-pane')).toBeVisible();
  expect(Math.abs((await paneWidth(page, 'inbox')) - savedInbox)).toBeLessThanOrEqual(2);
  expect(Math.abs((await paneWidth(page, 'planner')) - initialPlanner)).toBeLessThanOrEqual(2);

  await page.reload();
  await page.locator('[data-list-id]').first().waitFor();
  await page.waitForTimeout(450);
  await expect(page.getByTestId('pane-toggle-inbox')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('pane-toggle-planner')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('pane-toggle-board')).toHaveAttribute('aria-pressed', 'true');
  expect(Math.abs((await paneWidth(page, 'inbox')) - savedInbox)).toBeLessThanOrEqual(2);

  await expectNoOverflow(page);
  expect(errors).toEqual([]);
});

test('at 1024px the three panes stay visible; below that panes become full views via tabs and phones keep the bottom bar', async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 1024, height: 800 });
  await openBoard(page);

  // 1024px is a wide workspace: no sidebar, Inbox, Planner and Board edge to edge.
  await expect(page.getByTestId('workspace-panes')).toBeVisible();
  await expect(page.getByTestId('inbox-pane')).toBeVisible();
  await expect(page.getByTestId('planner-pane')).toBeVisible();
  await expect(page.locator('[data-pane="board"] [data-board-canvas]')).toBeVisible();
  await expect(page.locator('aside[aria-label="Primary navigation"]')).toHaveCount(0);
  await expect(page.getByTestId('pane-toggle-board')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('pane-toggle-inbox')).toHaveAttribute('aria-pressed', 'true');
  const wideBox = await page.evaluate(() => {
    const box = (selector: string) => {
      const element = document.querySelector(selector);
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return { x: Math.round(rect.x), width: Math.round(rect.width) };
    };
    return { panes: box('[data-testid="workspace-panes"]'), board: box('[data-pane="board"]') };
  });
  expect(wideBox.panes).toEqual({ x: 0, width: 1024 });
  expect(wideBox.board!.width).toBeGreaterThanOrEqual(480);
  expect(await paneWidth(page, 'inbox')).toBeGreaterThanOrEqual(220);
  expect(await paneWidth(page, 'planner')).toBeGreaterThanOrEqual(230);
  await expectNoOverflow(page);

  // Below 1024px the panes become full views via the secondary bar tabs.
  await page.setViewportSize({ width: 1000, height: 800 });
  await page.waitForTimeout(350);
  await expect(page.getByTestId('workspace-panes')).toHaveCount(0);
  await expect(page.getByTestId('inbox-pane')).toHaveCount(0);
  await expect(page.getByTestId('planner-pane')).toHaveCount(0);
  await expect(page.locator('[data-board-canvas]')).toBeVisible();
  const bar = page.getByTestId('workspace-bar');
  await expect(bar).toBeVisible();
  await expect(page.getByTestId('pane-toggle-board')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('pane-toggle-inbox')).toHaveAttribute('aria-pressed', 'false');
  const boardWidth = await page.locator('[data-board-canvas]').evaluate((element) => Math.round(element.getBoundingClientRect().width));
  expect(boardWidth).toBeGreaterThanOrEqual(880);
  await expectNoOverflow(page);

  await page.getByTestId('pane-toggle-inbox').click();
  await expect(page).toHaveURL(/#\/inbox/);
  await expect(page.getByTestId('inbox-view')).toBeVisible();
  await expect(page.getByTestId('pane-toggle-inbox')).toHaveAttribute('aria-pressed', 'true');
  const inboxWidth = await page.getByTestId('inbox-view').evaluate((element) => Math.round(element.getBoundingClientRect().width));
  expect(inboxWidth).toBeGreaterThanOrEqual(900);
  await expectNoOverflow(page);

  await page.getByTestId('pane-toggle-planner').click();
  await expect(page).toHaveURL(/#\/planner/);
  await expect(page.getByTestId('planner-view')).toBeVisible();
  await expect(page.getByTestId('pane-toggle-planner')).toHaveAttribute('aria-pressed', 'true');
  await expectNoOverflow(page);

  await page.getByTestId('pane-toggle-board').click();
  await expect(page).toHaveURL(/#\/board\//);
  await expect(page.locator('[data-board-canvas]')).toBeVisible();
  await expect(page.getByTestId('pane-toggle-board')).toHaveAttribute('aria-pressed', 'true');
  await expectNoOverflow(page);

  // The wide-pane breakpoint sits at 1024px.
  await page.setViewportSize({ width: 1023, height: 800 });
  await page.waitForTimeout(250);
  await expect(page.getByTestId('workspace-panes')).toHaveCount(0);
  await page.setViewportSize({ width: 1024, height: 800 });
  await page.waitForTimeout(350);
  await expect(page.getByTestId('workspace-panes')).toBeVisible();
  await expect(page.getByTestId('inbox-pane')).toBeVisible();
  await expect(page.getByTestId('planner-pane')).toBeVisible();
  await expect(page.locator('[data-pane="board"] [data-board-canvas]')).toBeVisible();
  expect(await paneWidth(page, 'inbox')).toBeGreaterThanOrEqual(220);
  expect(await paneWidth(page, 'planner')).toBeGreaterThanOrEqual(230);
  expect(await paneWidth(page, 'board')).toBeGreaterThanOrEqual(480);
  await expectNoOverflow(page);

  // Phone: the existing bottom bar stays the switcher.
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const mobile = await context.newPage();
  const mobileErrors = collectErrors(mobile);
  await mobile.goto('/#/board/board-product-launch');
  await mobile.locator('[data-list-id]').first().waitFor();
  await mobile.waitForTimeout(350);
  const nav = mobile.getByTestId('mobile-bottom-nav');
  await expect(nav).toBeVisible();
  await expect(mobile.getByTestId('workspace-bar')).toHaveCount(0);
  await expect(mobile.getByTestId('workspace-panes')).toHaveCount(0);
  await expectNoOverflow(mobile);
  await nav.getByRole('button', { name: 'Inbox', exact: true }).click();
  await expect(mobile.getByTestId('inbox-view')).toBeVisible();
  await expectNoOverflow(mobile);
  await nav.getByRole('button', { name: 'Planner', exact: true }).click();
  await expect(mobile.getByTestId('planner-view')).toBeVisible();
  await expectNoOverflow(mobile);
  await nav.getByRole('button', { name: 'Board', exact: true }).click();
  await expect(mobile.locator('[data-board-canvas]')).toBeVisible();
  await expectNoOverflow(mobile);
  expect(mobileErrors).toEqual([]);
  await context.close();

  expect(errors).toEqual([]);
});

test('no desktop sidebar: panes use the full width and top bar reaches every destination at 1440, 1280 and 1024', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  const menuButton = () => page.locator('header').getByRole('button', { name: 'Workspace menu' });
  const pickMenu = async (name: string) => {
    await menuButton().click();
    const menu = page.getByRole('menu', { name: 'Workspace menu' });
    await expect(menu).toBeVisible();
    await menu.getByRole('menuitem', { name, exact: true }).click();
    await expect(menu).toHaveCount(0);
  };
  const openBoardAgain = async () => {
    await switchBoard(page, 'Product launch');
    await page.locator('[data-list-id]').first().waitFor();
    await page.waitForTimeout(350);
  };
  const minBoardWidth: Record<number, number> = { 1440: 900, 1280: 740, 1024: 480 };

  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 1280, height: 800 },
    { width: 1024, height: 768 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto('/#/board/board-product-launch');
    await page.locator('[data-list-id]').first().waitFor();
    await page.waitForTimeout(450);

    await expect(page.locator('aside[aria-label="Primary navigation"]')).toHaveCount(0);
    const geometry = await page.evaluate(() => {
      const box = (selector: string) => {
        const element = document.querySelector(selector);
        if (!element) return null;
        const rect = element.getBoundingClientRect();
        return { x: Math.round(rect.x), width: Math.round(rect.width) };
      };
      return {
        panes: box('[data-testid="workspace-panes"]'),
        bar: box('[data-testid="workspace-bar"]'),
        inbox: box('[data-pane="inbox"]'),
        planner: box('[data-pane="planner"]'),
        board: box('[data-pane="board"]'),
        scrollWidth: document.documentElement.scrollWidth,
      };
    });
    expect(geometry.panes, `${viewport.width} panes`).not.toBeNull();
    expect(geometry.panes!.x, `${viewport.width} panes left`).toBeLessThanOrEqual(1);
    expect(Math.abs(geometry.panes!.width - viewport.width), `${viewport.width} panes width`).toBeLessThanOrEqual(1);
    expect(geometry.bar!.x, `${viewport.width} bar left`).toBeLessThanOrEqual(1);
    expect(Math.abs(geometry.bar!.width - viewport.width), `${viewport.width} bar width`).toBeLessThanOrEqual(1);
    expect(geometry.inbox!.x, `${viewport.width} inbox left`).toBeLessThanOrEqual(1);
    expect(geometry.inbox!.width, `${viewport.width} inbox width`).toBeGreaterThanOrEqual(220);
    expect(geometry.planner!.width, `${viewport.width} planner width`).toBeGreaterThanOrEqual(230);
    expect(geometry.board!.width, `${viewport.width} board width`).toBeGreaterThanOrEqual(minBoardWidth[viewport.width]);
    expect(geometry.scrollWidth, `${viewport.width} overflow`).toBeLessThanOrEqual(viewport.width + 1);

    // The top bar keeps only core actions; low-frequency destinations live in the workspace menu.
    await expect(page.locator('header').getByRole('button', { name: 'Workspace menu' })).toBeVisible();
    await expect(page.locator('header').getByRole('button', { name: /Open profile menu/ })).toBeVisible();
    if (viewport.width >= 1280) {
      await expect(page.locator('header').getByRole('combobox', { name: 'Search cards' })).toBeVisible();
    } else {
      await expect(page.locator('header').getByRole('button', { name: 'Search cards' })).toBeVisible();
    }
    for (const name of ['Open planner', 'Open reports', 'Open workspace activity', 'My cards']) {
      await expect(page.locator('header').getByRole('button', { name }), `${viewport.width} ${name}`).toHaveCount(0);
    }

    // The workspace menu holds every former sidebar destination, tooltips included.
    await menuButton().click();
    const menu = page.getByRole('menu', { name: 'Workspace menu' });
    await expect(menu).toBeVisible();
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
      await expect(menu.getByRole('menuitem', { name, exact: true }), `${viewport.width} menu ${name}`).toBeVisible();
    }
    await expect(menu.getByRole('menuitem', { name: /^Open board:/ })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    // The dedicated board switcher stays visible in the top bar and names the current board.
    await expect(
      page.locator('header').getByRole('button', { name: 'Switch board: Product launch' }),
      `${viewport.width} board switcher`,
    ).toBeVisible();

    // Click through every destination from the top bar.
    await pickMenu('Inbox');
    await expect(page).toHaveURL(/#\/inbox/);
    await expect(page.getByTestId('inbox-view')).toBeVisible();
    await openBoardAgain();
    await pickMenu('Planner');
    await expect(page).toHaveURL(/#\/planner/);
    await expect(page.getByTestId('planner-view')).toBeVisible();
    await openBoardAgain();
    await pickMenu('My cards');
    await expect(page.getByRole('heading', { name: 'My cards', exact: true })).toBeVisible();
    await openBoardAgain();
    await pickMenu('Reports');
    await expect(page.getByRole('heading', { name: 'Reports', exact: true })).toBeVisible();
    await pickMenu('Boards');
    await expect(page.getByTestId('home-view')).toBeVisible();
    const homeGeometry = await page.getByTestId('home-view').evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return { x: Math.round(rect.x), width: Math.round(rect.width) };
    });
    expect(homeGeometry.x, `${viewport.width} home left`).toBeLessThanOrEqual(1);
    expect(Math.abs(homeGeometry.width - viewport.width), `${viewport.width} home width`).toBeLessThanOrEqual(1);
    await page.getByRole('button', { name: 'Open board: Product launch' }).first().click();
    await page.locator('[data-list-id]').first().waitFor();
    await page.waitForTimeout(350);
    await pickMenu('Activity');
    await expect(page.getByRole('heading', { name: 'Activity', exact: true })).toBeVisible();
    await openBoardAgain();
    await pickMenu('Archive');
    const archiveDialog = page.getByRole('dialog', { name: 'Archived boards & items' });
    await expect(archiveDialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(archiveDialog).toBeHidden();
    await pickMenu('Workspace settings');
    const settingsDialog = page.getByRole('dialog', { name: 'Workspace settings' });
    await expect(settingsDialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(settingsDialog).toBeHidden();

    // Dividers still resize by keyboard and drag, and widths survive a reload.
    const inboxBefore = await paneWidth(page, 'inbox');
    await page.getByTestId('pane-divider-1').focus();
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(120);
    expect(await paneWidth(page, 'inbox'), `${viewport.width} keyboard resize`).toBe(inboxBefore + 16);
    await page.getByTestId('pane-divider-1').dblclick();
    await page.waitForTimeout(300);
    expect(Math.abs((await paneWidth(page, 'inbox')) - inboxBefore), `${viewport.width} reset`).toBeLessThanOrEqual(2);

    const plannerBefore = await paneWidth(page, 'planner');
    const boardBefore = await paneWidth(page, 'board');
    await dragDivider(page, 'pane-divider-2', -30);
    const plannerAfter = await paneWidth(page, 'planner');
    const boardAfter = await paneWidth(page, 'board');
    expect(plannerAfter, `${viewport.width} planner drag`).toBeLessThan(plannerBefore - 20);
    expect(boardAfter, `${viewport.width} board drag`).toBeGreaterThan(boardBefore + 20);
    await page.reload();
    await page.locator('[data-list-id]').first().waitFor();
    await page.waitForTimeout(450);
    expect(Math.abs((await paneWidth(page, 'planner')) - plannerAfter), `${viewport.width} saved width`).toBeLessThanOrEqual(2);
    await page.getByTestId('pane-divider-2').dblclick();
    await page.waitForTimeout(300);
    expect(Math.abs((await paneWidth(page, 'planner')) - plannerBefore), `${viewport.width} reset drag`).toBeLessThanOrEqual(2);

    await expectNoOverflow(page);
  }
  expect(errors).toEqual([]);
});

test('dragging a pane divider deep into a neighbour closes it like a drawer with mouse and touch, and reopens from pane buttons', async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openBoard(page);

  // Near the limit there is no close hint, then dragging past the snap threshold arms it.
  const divider1 = await page.getByTestId('pane-divider-1').boundingBox();
  if (!divider1) throw new Error('Missing Inbox/Planner divider');
  const x1 = divider1.x + divider1.width / 2;
  const y1 = divider1.y + divider1.height / 2;
  await page.mouse.move(x1, y1);
  await page.mouse.down();
  await page.mouse.move(x1 + 160, y1, { steps: 10 });
  await expect(page.getByTestId('pane-close-hint')).toHaveCount(0);
  await page.mouse.move(x1 + 320, y1, { steps: 10 });
  await expect(page.getByTestId('pane-close-hint')).toHaveCount(1);
  await expect(page.getByTestId('pane-close-hint')).toBeVisible();
  await expect(page.getByTestId('pane-close-hint')).toContainText('Release to close Planner');
  await expect(page.getByText(/Release to close/)).toHaveCount(1);
  await expect(page.locator('[data-pane="planner"]')).toHaveAttribute('data-close-armed', 'true');
  await page.mouse.up();
  await page.waitForTimeout(450);

  // Planner is closed with a clear state; widths stay sane and the toggle reopens it.
  await expect(page.getByTestId('pane-toggle-planner')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('planner-pane')).toHaveCount(0);
  await expect(page.getByTestId('pane-closed-notice')).toContainText('Planner pane closed');
  expect(Math.abs((await paneWidth(page, 'inbox')) - 250)).toBeLessThanOrEqual(2);
  expect(await paneWidth(page, 'board')).toBeGreaterThanOrEqual(700);
  await page.reload();
  await page.locator('[data-list-id]').first().waitFor();
  await page.waitForTimeout(450);
  await expect(page.getByTestId('pane-toggle-planner')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('planner-pane')).toHaveCount(0);
  await page.getByTestId('pane-toggle-planner').click();
  await page.waitForTimeout(350);
  await expect(page.getByTestId('planner-pane')).toBeVisible();
  expect(Math.abs((await paneWidth(page, 'planner')) - 260)).toBeLessThanOrEqual(2);

  // Dragging the Planner/Board divider deep right closes the Board pane.
  const divider2 = await page.getByTestId('pane-divider-2').boundingBox();
  if (!divider2) throw new Error('Missing Planner/Board divider');
  const x2 = divider2.x + divider2.width / 2;
  const y2 = divider2.y + divider2.height / 2;
  await page.mouse.move(x2, y2);
  await page.mouse.down();
  await page.mouse.move(x2 + 380, y2, { steps: 14 });
  await expect(page.getByTestId('pane-close-hint')).toHaveCount(1);
  await expect(page.getByTestId('pane-close-hint')).toContainText('Release to close Board');
  await expect(page.getByText(/Release to close/)).toHaveCount(1);
  await page.mouse.up();
  await page.waitForTimeout(450);
  await expect(page.getByTestId('pane-toggle-board')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('[data-pane="board"] [data-board-canvas]')).toHaveCount(0);
  await expect(page.getByTestId('pane-closed-notice')).toContainText('Board pane closed');
  expect(await paneWidth(page, 'inbox')).toBeGreaterThanOrEqual(220);
  expect(await paneWidth(page, 'planner')).toBeGreaterThanOrEqual(230);
  await page.getByTestId('pane-toggle-board').click();
  await page.waitForTimeout(350);
  await expect(page.locator('[data-pane="board"] [data-board-canvas]')).toBeVisible();
  expect(Math.abs((await paneWidth(page, 'planner')) - 260)).toBeLessThanOrEqual(2);
  await expectNoOverflow(page);

  // Touch: the same deep drag closes a pane and the pane button reopens it.
  const touchContext = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    hasTouch: true,
    isMobile: true,
  });
  const touchPage = await touchContext.newPage();
  const touchErrors = collectErrors(touchPage);
  await touchPage.goto('/#/board/board-product-launch');
  await touchPage.locator('[data-list-id]').first().waitFor();
  await touchPage.waitForTimeout(450);
  await touchDragDivider(touchPage, 'pane-divider-1', 330, { checkHint: true });
  await expect(touchPage.getByTestId('pane-toggle-planner')).toHaveAttribute('aria-pressed', 'false');
  await expect(touchPage.getByTestId('planner-pane')).toHaveCount(0);
  await touchPage.getByTestId('pane-toggle-planner').click();
  await touchPage.waitForTimeout(350);
  await expect(touchPage.getByTestId('planner-pane')).toBeVisible();
  await touchDragDivider(touchPage, 'pane-divider-2', 360, { checkHint: true });
  await expect(touchPage.getByTestId('pane-toggle-board')).toHaveAttribute('aria-pressed', 'false');
  await expect(touchPage.locator('[data-pane="board"] [data-board-canvas]')).toHaveCount(0);
  await touchPage.getByTestId('pane-toggle-board').click();
  await touchPage.waitForTimeout(350);
  await expect(touchPage.locator('[data-pane="board"] [data-board-canvas]')).toBeVisible();
  expect(await touchPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  expect(touchErrors).toEqual([]);
  await touchContext.close();

  expect(errors).toEqual([]);
});

test('keyboard shortcuts toggle panes and appear in the shortcut sheet', async ({ page }) => {
  test.setTimeout(90_000);
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openBoard(page);

  await page.keyboard.press('Alt+1');
  await page.waitForTimeout(350);
  await expect(page.getByTestId('pane-toggle-inbox')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('inbox-pane')).toHaveCount(0);
  await page.keyboard.press('Alt+1');
  await page.waitForTimeout(350);
  await expect(page.getByTestId('pane-toggle-inbox')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('inbox-pane')).toBeVisible();

  await page.keyboard.press('Alt+2');
  await page.waitForTimeout(350);
  await expect(page.getByTestId('pane-toggle-planner')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('planner-pane')).toHaveCount(0);
  await page.keyboard.press('Alt+2');
  await page.waitForTimeout(350);
  await expect(page.getByTestId('planner-pane')).toBeVisible();

  await page.keyboard.press('Alt+3');
  await page.waitForTimeout(350);
  await expect(page.getByTestId('pane-toggle-board')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('[data-pane="board"] [data-board-canvas]')).toHaveCount(0);
  await page.keyboard.press('Alt+3');
  await page.waitForTimeout(350);
  await expect(page.locator('[data-pane="board"] [data-board-canvas]')).toBeVisible();

  await page.keyboard.press('?');
  const shortcuts = page.getByRole('dialog', { name: 'Shortcut sheet' });
  await expect(shortcuts).toBeVisible();
  await expect(shortcuts).toContainText('Show or hide the Inbox pane');
  await expect(shortcuts).toContainText('Show or hide the Planner pane');
  await expect(shortcuts).toContainText('Show or hide the Board pane');
  await page.keyboard.press('Escape');
  await expect(shortcuts).toBeHidden();

  await expectNoOverflow(page);
  expect(errors).toEqual([]);
});

test('compact panes keep quick add, card jump and card drag working', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openBoard(page);

  const inboxPane = page.getByTestId('inbox-pane');
  const capture = inboxPane.getByRole('complementary', { name: 'Inbox quick capture' });
  await capture.getByRole('textbox', { name: 'Card title' }).fill('Pane captured card');
  await capture.getByRole('combobox', { name: 'Inbox board' }).selectOption({ label: 'Product launch' });
  await capture.getByRole('combobox', { name: 'Inbox list' }).selectOption({ label: 'Backlog' });
  await capture.getByRole('button', { name: 'Add to board' }).click();
  await expect(capture.getByRole('status')).toContainText('Pane captured card');
  await expect(cardByTitle(page, 'Pane captured card')).toBeVisible();

  // Clicking an Inbox row opens the card in the Board pane.
  await inboxPane
    .getByRole('button', { name: 'Open inbox card: Design the onboarding checklist' })
    .first()
    .click();
  const cardDialog = page.getByRole('dialog', { name: 'Card: Design the onboarding checklist' });
  await expect(cardDialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(cardDialog).toBeHidden();

  // Clicking a Planner card opens the card in the Board pane. Cards due early in the week can
  // move to the next planner week on weekends, so step forward when needed.
  const plannerPane = page.getByTestId('planner-pane');
  const plannerCard = plannerPane.getByRole('button', {
    name: 'Open planner card: Design the onboarding checklist',
  });
  if (!(await plannerCard.isVisible().catch(() => false))) {
    await plannerPane.getByRole('button', { name: 'Next week' }).click();
  }
  await expect(plannerCard).toBeVisible();
  await plannerCard.click();
  await expect(cardDialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(cardDialog).toBeHidden();

  // Card drag across lists still works inside the Board pane.
  await dragCardOnto(page, 'Refresh the pricing page', 'Design the onboarding checklist');
  await expect
    .poll(() => cardTitlesInList(page, 'In progress'))
    .toEqual([
      'Refresh the pricing page',
      'Design the onboarding checklist',
      'Finalise launch-day email',
      'Write release notes for v2.4',
      'Sketch the empty states',
      'Write the in-product tips',
    ]);
  expect(await cardTitlesInList(page, 'Backlog')).not.toContain('Refresh the pricing page');

  await expectNoOverflow(page);
  expect(errors).toEqual([]);
});
