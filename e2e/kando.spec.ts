import { test, expect, type Page } from '@playwright/test';
import { goHome, openSettingsFromAvatar } from './helpers';

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console.error: ${message.text()}`);
  });
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  return errors;
}

function listByTitle(page: Page, title: string) {
  return page
    .locator('[data-list-id]')
    .filter({ has: page.getByRole('button', { name: `Edit list title: ${title}` }) });
}

function cardByTitle(page: Page, title: string) {
  return page
    .locator('[data-card-id]')
    .filter({ has: page.getByRole('button', { name: `Edit card title: ${title}` }) });
}

async function cardTitlesInList(page: Page, listTitle: string): Promise<string[]> {
  return listByTitle(page, listTitle).locator('[data-card-id] h4').allInnerTexts();
}

async function addCardToList(page: Page, listTitle: string, cardTitle: string) {
  const list = listByTitle(page, listTitle);
  const input = list.getByRole('textbox', { name: `New card title in ${listTitle}` });
  if (!(await input.isVisible())) {
    await list.getByRole('button', { name: `Add a card to ${listTitle}` }).click();
  }
  await input.fill(cardTitle);
  await input.press('Enter');
  await expect(cardByTitle(page, cardTitle)).toBeVisible();
}

async function dragCardOnto(
  page: Page,
  sourceTitle: string,
  targetTitle: string,
  place: 'before' | 'after' = 'before',
) {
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
    targetBox.y + targetBox.height * (place === 'before' ? 0.25 : 0.75),
    { steps: 14 },
  );
  await page.waitForTimeout(250);
  await page.mouse.up();
  await page.waitForTimeout(400);
}

async function listTitles(page: Page): Promise<string[]> {
  return page.locator('[data-list-id] h3').allInnerTexts();
}

async function dragListOnto(page: Page, sourceTitle: string, targetTitle: string) {
  const handle = page.getByRole('button', { name: `Drag list ${sourceTitle}` });
  await handle.scrollIntoViewIfNeeded();
  const handleBox = await handle.boundingBox();
  const targetBox = await listByTitle(page, targetTitle).boundingBox();
  if (!handleBox || !targetBox) throw new Error('Could not measure list drag source or target');
  const startX = handleBox.x + handleBox.width / 2;
  const startY = handleBox.y + handleBox.height / 2;
  const endX = targetBox.x + targetBox.width / 2;
  const endY = targetBox.y + Math.min(targetBox.height * 0.4, 90);
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + (endX > startX ? 14 : -14), startY + 10, { steps: 5 });
  await page.mouse.move(endX, endY, { steps: 16 });
  await page.waitForTimeout(250);
  await page.mouse.up();
  await page.waitForTimeout(450);
}

async function savedBoardLists(page: Page, boardTitle: string) {
  return page.evaluate(async (title) => {
    const state = await new Promise<{
      boards?: Array<{ title: string; lists: Array<{ title: string; cards: Array<{ title: string }> }> }>;
    } | null>((resolve, reject) => {
      const request = indexedDB.open('kando-local', 1);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction('workspace', 'readonly');
        const get = tx.objectStore('workspace').get('state');
        get.onsuccess = () => resolve(get.result ?? null);
        get.onerror = () => reject(get.error);
      };
    });
    const board = state?.boards?.find((item) => item.title === title);
    return board?.lists.map((list) => ({
      title: list.title,
      cards: list.cards.map((card) => card.title),
    }));
  }, boardTitle);
}

type TouchClient = {
  send(method: string, params?: Record<string, unknown>): Promise<unknown>;
};

async function touchDragCardOnto(
  page: Page,
  client: TouchClient,
  sourceTitle: string,
  targetTitle: string,
  place: 'before' | 'after',
) {
  const source = cardByTitle(page, sourceTitle);
  await source.scrollIntoViewIfNeeded();
  const handle = source.getByRole('button', { name: `Drag card ${sourceTitle}` });
  const handleBox = await handle.boundingBox();
  const targetBox = await cardByTitle(page, targetTitle).boundingBox();
  if (!handleBox || !targetBox) throw new Error('Could not measure touch drag source or target');
  const startX = handleBox.x + handleBox.width / 2;
  const startY = handleBox.y + handleBox.height / 2;
  const endX = targetBox.x + targetBox.width / 2;
  const endY = targetBox.y + targetBox.height * (place === 'before' ? 0.25 : 0.75);
  await client.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: startX, y: startY, id: 1 }],
  });
  for (let step = 1; step <= 12; step += 1) {
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [
        {
          x: startX + ((endX - startX) * step) / 12,
          y: startY + ((endY - startY) * step) / 12,
          id: 1,
        },
      ],
    });
    await page.waitForTimeout(15);
  }
  await page.waitForTimeout(150);
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(350);
}

test('list drag reorders lists with their cards, stays dropped and persists after reload', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'New board' }).first().click();
  const createDialog = page.getByRole('dialog');
  await createDialog.getByRole('textbox', { name: 'Board title' }).fill('List reorder check');
  await createDialog.getByRole('button', { name: 'Create board' }).click();
  await page.getByRole('textbox', { name: 'First list title' }).fill('Todo');
  await page.getByRole('button', { name: 'Add first list' }).click();
  await expect(listByTitle(page, 'Todo')).toBeVisible();
  for (const title of ['Doing', 'Done']) {
    await page.getByRole('button', { name: 'Add a list' }).click();
    await page.getByRole('textbox', { name: 'New list title' }).fill(title);
    await page.getByRole('button', { name: 'Add list', exact: true }).click();
    await expect(listByTitle(page, title)).toBeVisible();
  }

  await addCardToList(page, 'Todo', 'Todo card');
  await addCardToList(page, 'Doing', 'Doing card');
  await addCardToList(page, 'Done', 'Done card');
  for (const title of ['Todo', 'Doing', 'Done']) {
    await listByTitle(page, title).getByRole('button', { name: 'Cancel adding card' }).click();
  }

  // Move a card into another list, then reorder the lists around it.
  await dragCardOnto(page, 'Doing card', 'Todo card', 'after');
  expect(await cardTitlesInList(page, 'Todo')).toEqual(['Todo card', 'Doing card']);
  expect(await cardTitlesInList(page, 'Doing')).toEqual([]);

  await dragListOnto(page, 'Done', 'Todo');
  expect(await listTitles(page)).toEqual(['Done', 'Todo', 'Doing']);
  expect(await cardTitlesInList(page, 'Done')).toEqual(['Done card']);
  expect(await cardTitlesInList(page, 'Todo')).toEqual(['Todo card', 'Doing card']);
  expect(await cardTitlesInList(page, 'Doing')).toEqual([]);

  // The list stays dropped, including after the save settles and on reload.
  await page.waitForTimeout(500);
  expect(await listTitles(page)).toEqual(['Done', 'Todo', 'Doing']);
  const expectedLists = [
    { title: 'Done', cards: ['Done card'] },
    { title: 'Todo', cards: ['Todo card', 'Doing card'] },
    { title: 'Doing', cards: [] },
  ];
  await expect.poll(() => savedBoardLists(page, 'List reorder check')).toEqual(expectedLists);

  await page.reload();
  await expect(page.getByRole('button', { name: 'Edit board title' })).toHaveText('List reorder check');
  await expect.poll(() => listTitles(page)).toEqual(['Done', 'Todo', 'Doing']);
  expect(await cardTitlesInList(page, 'Done')).toEqual(['Done card']);
  expect(await cardTitlesInList(page, 'Todo')).toEqual(['Todo card', 'Doing card']);
  expect(await cardTitlesInList(page, 'Doing')).toEqual([]);
  expect(await savedBoardLists(page, 'List reorder check')).toEqual(expectedLists);
  expect(errors).toEqual([]);
});

test('touch drag reorders lists and keeps the new order after reload', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 700, height: 900 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
  });
  const page = await context.newPage();
  const errors = collectErrors(page);
  const client = await context.newCDPSession(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'New board' }).first().click();
  const createDialog = page.getByRole('dialog');
  await createDialog.getByRole('textbox', { name: 'Board title' }).fill('Touch list order check');
  await createDialog.getByRole('button', { name: 'Create board' }).click();
  await page.getByRole('textbox', { name: 'First list title' }).fill('Todo');
  await page.getByRole('button', { name: 'Add first list' }).click();
  await expect(listByTitle(page, 'Todo')).toBeVisible();
  await page.getByRole('button', { name: 'Add a list' }).click();
  await page.getByRole('textbox', { name: 'New list title' }).fill('Doing');
  await page.getByRole('button', { name: 'Add list', exact: true }).click();
  await expect(listByTitle(page, 'Doing')).toBeVisible();
  await addCardToList(page, 'Todo', 'Todo card');
  await addCardToList(page, 'Doing', 'Doing card');
  await listByTitle(page, 'Todo').getByRole('button', { name: 'Cancel adding card' }).click();
  await listByTitle(page, 'Doing').getByRole('button', { name: 'Cancel adding card' }).click();

  const handle = page.getByRole('button', { name: 'Drag list Doing' });
  await handle.scrollIntoViewIfNeeded();
  const handleBox = await handle.boundingBox();
  const targetBox = await listByTitle(page, 'Todo').boundingBox();
  if (!handleBox || !targetBox) throw new Error('Could not measure touch list drag source or target');
  const startX = handleBox.x + handleBox.width / 2;
  const startY = handleBox.y + handleBox.height / 2;
  const endX = targetBox.x + targetBox.width / 2;
  const endY = targetBox.y + Math.min(targetBox.height * 0.4, 90);
  await client.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: startX, y: startY, id: 1 }],
  });
  for (let step = 1; step <= 14; step += 1) {
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [
        {
          x: startX + ((endX - startX) * step) / 14,
          y: startY + ((endY - startY) * step) / 14,
          id: 1,
        },
      ],
    });
    await page.waitForTimeout(20);
  }
  await page.waitForTimeout(200);
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(500);

  expect(await listTitles(page)).toEqual(['Doing', 'Todo']);
  expect(await cardTitlesInList(page, 'Doing')).toEqual(['Doing card']);
  expect(await cardTitlesInList(page, 'Todo')).toEqual(['Todo card']);

  await page.reload();
  await expect(page.locator('header').getByRole('button', { name: 'Switch board: Touch list order check' })).toBeVisible();
  await expect.poll(() => listTitles(page)).toEqual(['Doing', 'Todo']);
  expect(await cardTitlesInList(page, 'Doing')).toEqual(['Doing card']);
  expect(await cardTitlesInList(page, 'Todo')).toEqual(['Todo card']);
  expect(errors).toEqual([]);
  await context.close();
});

test('header workspace switcher stays readable and clickable from desktop to phone widths', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await page.goto('/');
  const longName = 'Very Long Workspace Name For The California Design Studio';
  await page.getByRole('button', { name: 'Switch workspace: My workspace' }).click();
  await page.getByRole('menuitem', { name: 'Workspace settings' }).click();
  const settingsDialog = page.getByRole('dialog');
  await settingsDialog.getByRole('textbox', { name: 'Workspace name', exact: true }).fill(longName);
  await settingsDialog.getByRole('button', { name: 'Save workspace details' }).click();
  await settingsDialog.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('button', { name: `Switch workspace: ${longName}` })).toBeVisible();

  const measureHeader = async (width: number) => {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(150);
    return page.evaluate(
      ({ fullName, viewportWidth }) => {
        const header = document.querySelector('header');
        if (!header) throw new Error('Header is missing');
        const isVisible = (element: Element) => {
          const rect = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          return (
            rect.width > 0 &&
            rect.height > 0 &&
            style.display !== 'none' &&
            style.visibility !== 'hidden'
          );
        };
        const controls = Array.from(header.querySelectorAll('button, input')).filter(isVisible);
        const boxes = controls.map((element) => {
          const rect = element.getBoundingClientRect();
          return {
            label:
              element.getAttribute('aria-label') ||
              element.getAttribute('placeholder') ||
              element.textContent?.trim().slice(0, 30) ||
              'control',
            left: rect.left,
            right: rect.right,
            top: rect.top,
            bottom: rect.bottom,
          };
        });
        const outside = boxes
          .filter((box) => box.left < -1 || box.right > viewportWidth + 1)
          .map((box) => box.label);
        const overlaps: string[] = [];
        for (let first = 0; first < boxes.length; first += 1) {
          for (let second = first + 1; second < boxes.length; second += 1) {
            const a = boxes[first];
            const b = boxes[second];
            const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
            const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
            if (overlapX > 2 && overlapY > 2) overlaps.push(`${a.label} <> ${b.label}`);
          }
        }
        const switcher = controls.find((element) =>
          (element.getAttribute('aria-label') || '').startsWith('Switch workspace:'),
        ) as HTMLElement | undefined;
        let switcherInfo: Record<string, unknown> | null = null;
        if (switcher) {
          const rect = switcher.getBoundingClientRect();
          const label = Array.from(switcher.querySelectorAll('span')).find(
            (span) => span.textContent === fullName,
          );
          const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
          switcherInfo = {
            label: switcher.getAttribute('aria-label'),
            title: switcher.getAttribute('title'),
            left: rect.left,
            right: rect.right,
            width: rect.width,
            height: rect.height,
            overflowX: label ? getComputedStyle(label).overflowX : '',
            textOverflow: label ? getComputedStyle(label).textOverflow : '',
            whiteSpace: label ? getComputedStyle(label).whiteSpace : '',
            labelWidth: label ? label.getBoundingClientRect().width : 0,
            scrollWidth: label?.scrollWidth ?? 0,
            clientWidth: label?.clientWidth ?? 0,
            hit: !!hit && (hit === switcher || switcher.contains(hit)),
          };
        }
        const headerTitle = Array.from(
          header.querySelectorAll('h1, [aria-label="board title"]'),
        ).find(isVisible);
        const paneTitle = Array.from(
          document.querySelectorAll('[data-pane="board"] [aria-label^="Edit board title:"]'),
        ).find(isVisible);
        const boardTrigger = controls.find((element) =>
          (element.getAttribute('aria-label') || '').startsWith('Switch board:'),
        ) as HTMLElement | undefined;
        const workspaceMenuButton = controls.find(
          (element) => element.getAttribute('aria-label') === 'Workspace menu',
        ) as HTMLElement | undefined;
        const boardRect = boardTrigger?.getBoundingClientRect();
        const menuRect = workspaceMenuButton?.getBoundingClientRect();
        return {
          documentWidth: document.documentElement.scrollWidth,
          outside,
          overlaps,
          switcher: switcherInfo,
          headerTitleWidth: headerTitle ? headerTitle.getBoundingClientRect().width : null,
          paneTitleWidth: paneTitle ? paneTitle.getBoundingClientRect().width : null,
          boardTrigger: boardRect
            ? { label: boardTrigger?.getAttribute('aria-label'), width: boardRect.width, height: boardRect.height }
            : null,
          workspaceMenu: menuRect ? { width: menuRect.width, height: menuRect.height } : null,
        };
      },
      { fullName: longName, viewportWidth: width },
    );
  };

  const homeWidths = [1440, 1280, 1100, 1024, 900, 768, 600, 390, 320];
  for (const width of homeWidths) {
    const layout = await measureHeader(width);
    expect(layout.documentWidth, `home ${width}px page width`).toBeLessThanOrEqual(width + 1);
    expect(layout.outside, `home ${width}px offscreen header controls`).toEqual([]);
    expect(layout.overlaps, `home ${width}px header overlaps`).toEqual([]);
    const phoneWidth = width < 640;
    if (width >= 1280) {
      expect(layout.boardTrigger, `home ${width}px board switcher`).not.toBeNull();
      expect(layout.boardTrigger!.label).toBe('Switch board: Boards');
    } else {
      // Compact home shows the workspace name, not a second boards control.
      expect(layout.boardTrigger, `home ${width}px compact board switcher`).toBeNull();
      await expect(page.locator('header')).not.toContainText('Product launch');
      const compactName = page.getByTestId('mobile-workspace-name');
      await expect(compactName).toBeVisible();
      await expect(compactName).toHaveText(longName);
      await expect(compactName).toHaveAttribute('title', longName);
    }
    expect(layout.workspaceMenu, `home ${width}px workspace menu`).not.toBeNull();
    expect(layout.workspaceMenu!.width).toBeGreaterThanOrEqual(phoneWidth ? 44 : 32);
    expect(layout.workspaceMenu!.height).toBeGreaterThanOrEqual(phoneWidth ? 44 : 32);

    if (width >= 1280) {
      expect(layout.switcher, `home ${width}px workspace switcher`).not.toBeNull();
      const switcher = layout.switcher as Record<string, unknown>;
      expect(switcher.label).toBe(`Switch workspace: ${longName}`);
      expect(switcher.title).toBe(longName);
      expect(switcher.left as number).toBeGreaterThanOrEqual(0);
      expect(switcher.right as number).toBeLessThanOrEqual(width);
      expect(switcher.width as number).toBeGreaterThanOrEqual(96);
      expect(switcher.height as number).toBeGreaterThanOrEqual(36);
      expect(switcher.labelWidth as number).toBeGreaterThan(30);
      expect(switcher.overflowX).toBe('auto');
      expect(switcher.textOverflow).not.toBe('ellipsis');
      expect(switcher.whiteSpace).toBe('nowrap');
      expect(switcher.scrollWidth as number).toBeGreaterThan(switcher.clientWidth as number);
      expect(switcher.hit).toBe(true);

      await page.getByRole('button', { name: `Switch workspace: ${longName}` }).click();
      await expect(page.getByRole('menuitem', { name: longName })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('menuitem', { name: longName })).toHaveCount(0);
    } else {
      expect(layout.switcher, `home ${width}px compact header`).toBeNull();
      await page.locator('header').getByRole('button', { name: 'Workspace menu' }).click();
      await expect(page.getByRole('menuitem', { name: `Switch workspace: ${longName}` })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('menuitem', { name: `Switch workspace: ${longName}` })).toHaveCount(0);
    }
  }

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('button', { name: 'Open board: Product launch' }).click();
  await expect(page.getByRole('button', { name: 'Edit board title' })).toHaveText('Product launch');
  const boardWidths = [1440, 1366, 1280, 1200, 1024, 768, 390, 320];
  for (const width of boardWidths) {
    const layout = await measureHeader(width);
    expect(layout.documentWidth, `board ${width}px page width`).toBeLessThanOrEqual(width + 1);
    expect(layout.outside, `board ${width}px offscreen header controls`).toEqual([]);
    expect(layout.overlaps, `board ${width}px header overlaps`).toEqual([]);
    expect(layout.boardTrigger, `board ${width}px board switcher`).not.toBeNull();
    expect(layout.boardTrigger!.label).toBe('Switch board: Product launch');
    expect(layout.boardTrigger!.height, `board ${width}px board switcher height`).toBeGreaterThanOrEqual(width < 640 ? 44 : 32);
    expect(layout.workspaceMenu, `board ${width}px workspace menu`).not.toBeNull();
    expect(layout.headerTitleWidth, `board ${width}px duplicate title in header`).toBeNull();
    // The name lives once in the visible header switcher and once as the editable pane title.
    const visibleSwitcherLabels = page.locator('header [data-board-switcher-label]:visible');
    await expect(visibleSwitcherLabels).toHaveCount(1);
    await expect(visibleSwitcherLabels).toHaveText('Product launch');
    if (width >= 1280) {
      expect(layout.paneTitleWidth, `board ${width}px pane title width`).toBeGreaterThanOrEqual(60);
      expect(layout.switcher, `board ${width}px workspace switcher`).not.toBeNull();
      const switcher = layout.switcher as Record<string, unknown>;
      expect(switcher.title).toBe(longName);
      expect(switcher.right as number).toBeLessThanOrEqual(width);
      expect(switcher.width as number).toBeGreaterThanOrEqual(96);
      expect(switcher.overflowX).toBe('auto');
      expect(switcher.textOverflow).not.toBe('ellipsis');
      expect(switcher.whiteSpace).toBe('nowrap');
      expect(switcher.scrollWidth as number).toBeGreaterThan(switcher.clientWidth as number);
      expect(switcher.hit).toBe(true);
    } else {
      expect(layout.switcher, `board ${width}px compact header`).toBeNull();
    }
  }

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole('button', { name: `Switch workspace: ${longName}` }).click();
  await expect(page.getByRole('menuitem', { name: longName })).toBeVisible();
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
});

test('card drag stays in its new list and index after drop and reload', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'New board' }).first().click();
  const createDialog = page.getByRole('dialog');
  await createDialog.getByRole('textbox', { name: 'Board title' }).fill('Drag check');
  await createDialog.getByRole('button', { name: 'Create board' }).click();
  await page.getByRole('textbox', { name: 'First list title' }).fill('Todo');
  await page.getByRole('button', { name: 'Add first list' }).click();
  await expect(listByTitle(page, 'Todo')).toBeVisible();
  await page.getByRole('button', { name: 'Add a list' }).click();
  await page.getByRole('textbox', { name: 'New list title' }).fill('Doing');
  await page.getByRole('button', { name: 'Add list', exact: true }).click();
  await expect(listByTitle(page, 'Doing')).toBeVisible();

  for (const title of ['First card', 'Second card', 'Third card', 'Fourth card']) {
    await addCardToList(page, 'Todo', title);
  }
  await listByTitle(page, 'Todo').getByRole('button', { name: 'Cancel adding card' }).click();
  await addCardToList(page, 'Doing', 'Doing one');
  await addCardToList(page, 'Doing', 'Doing two');
  await listByTitle(page, 'Doing').getByRole('button', { name: 'Cancel adding card' }).click();

  // Move a card to another list at a chosen index.
  await dragCardOnto(page, 'First card', 'Doing two', 'before');
  expect(await cardTitlesInList(page, 'Doing')).toEqual([
    'Doing one',
    'First card',
    'Doing two',
  ]);
  expect(await cardTitlesInList(page, 'Todo')).toEqual([
    'Second card',
    'Third card',
    'Fourth card',
  ]);
  await page.waitForTimeout(350);
  expect(await cardTitlesInList(page, 'Doing')).toEqual([
    'Doing one',
    'First card',
    'Doing two',
  ]);

  // Move a card up to a new index inside one list.
  await dragCardOnto(page, 'Fourth card', 'Second card', 'before');
  expect(await cardTitlesInList(page, 'Todo')).toEqual([
    'Fourth card',
    'Second card',
    'Third card',
  ]);

  // The card stays dropped, the saved workspace matches, and a reload keeps it.
  await page.waitForTimeout(450);
  expect(await cardTitlesInList(page, 'Todo')).toEqual([
    'Fourth card',
    'Second card',
    'Third card',
  ]);
  expect(await cardTitlesInList(page, 'Doing')).toEqual([
    'Doing one',
    'First card',
    'Doing two',
  ]);
  const expectedLists = [
    { title: 'Todo', cards: ['Fourth card', 'Second card', 'Third card'] },
    { title: 'Doing', cards: ['Doing one', 'First card', 'Doing two'] },
  ];
  await expect.poll(() => savedBoardLists(page, 'Drag check')).toEqual(expectedLists);

  await page.reload();
  await expect(page.getByRole('button', { name: 'Edit board title' })).toHaveText('Drag check');
  expect(await cardTitlesInList(page, 'Todo')).toEqual([
    'Fourth card',
    'Second card',
    'Third card',
  ]);
  expect(await cardTitlesInList(page, 'Doing')).toEqual([
    'Doing one',
    'First card',
    'Doing two',
  ]);
  expect(await savedBoardLists(page, 'Drag check')).toEqual(expectedLists);

  // Other board views read the same moved position.
  await page.getByRole('tab', { name: 'List view' }).click();
  const table = page.locator('table');
  await expect(table.locator('tbody tr').filter({ hasText: 'First card' })).toContainText('Doing');
  await expect(table.locator('tbody tr').filter({ hasText: 'Fourth card' })).toContainText('Todo');
  expect(errors).toEqual([]);
});

test('touch drag moves a card to another list and index and keeps it after reload', async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 700, height: 900 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
  });
  const page = await context.newPage();
  const errors = collectErrors(page);
  const client = await context.newCDPSession(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'New board' }).first().click();
  const createDialog = page.getByRole('dialog');
  await createDialog.getByRole('textbox', { name: 'Board title' }).fill('Touch drag check');
  await createDialog.getByRole('button', { name: 'Create board' }).click();
  await page.getByRole('textbox', { name: 'First list title' }).fill('Todo');
  await page.getByRole('button', { name: 'Add first list' }).click();
  await expect(listByTitle(page, 'Todo')).toBeVisible();
  await page.getByRole('button', { name: 'Add a list' }).click();
  await page.getByRole('textbox', { name: 'New list title' }).fill('Doing');
  await page.getByRole('button', { name: 'Add list', exact: true }).click();
  await expect(listByTitle(page, 'Doing')).toBeVisible();

  for (const title of ['First card', 'Second card', 'Third card', 'Fourth card']) {
    await addCardToList(page, 'Todo', title);
  }
  await listByTitle(page, 'Todo').getByRole('button', { name: 'Cancel adding card' }).click();
  await addCardToList(page, 'Doing', 'Doing one');
  await addCardToList(page, 'Doing', 'Doing two');
  await listByTitle(page, 'Doing').getByRole('button', { name: 'Cancel adding card' }).click();

  // Touch drag to another list at a chosen index.
  await touchDragCardOnto(page, client, 'First card', 'Doing two', 'before');
  expect(await cardTitlesInList(page, 'Doing')).toEqual([
    'Doing one',
    'First card',
    'Doing two',
  ]);
  expect(await cardTitlesInList(page, 'Todo')).toEqual([
    'Second card',
    'Third card',
    'Fourth card',
  ]);

  // Touch drag to a new index inside a list.
  await touchDragCardOnto(page, client, 'Fourth card', 'Second card', 'before');
  expect(await cardTitlesInList(page, 'Todo')).toEqual([
    'Fourth card',
    'Second card',
    'Third card',
  ]);

  await page.waitForTimeout(450);
  expect(await cardTitlesInList(page, 'Doing')).toEqual([
    'Doing one',
    'First card',
    'Doing two',
  ]);

  await page.reload();
  await expect(page.locator('header').getByRole('button', { name: 'Switch board: Touch drag check' })).toBeVisible();
  expect(await cardTitlesInList(page, 'Todo')).toEqual([
    'Fourth card',
    'Second card',
    'Third card',
  ]);
  expect(await cardTitlesInList(page, 'Doing')).toEqual([
    'Doing one',
    'First card',
    'Doing two',
  ]);
  expect(errors).toEqual([]);
  await context.close();
});

test('core flow: create board, add lists and cards, drag, edit card, reload and verify', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Open board: Product launch' })).toBeVisible();

  // Create a new board with a chosen cover.
  await page.getByRole('button', { name: 'New board' }).first().click();
  const createDialog = page.getByRole('dialog');
  await createDialog.getByRole('textbox', { name: 'Board title' }).fill('Launch Plan');
  await createDialog.getByRole('button', { name: 'Quiet Grove cover' }).click();
  await createDialog.getByRole('button', { name: 'Create board' }).click();
  await expect(page).toHaveURL(/#\/board\//);
  await expect(page.getByRole('button', { name: 'Edit board title' })).toHaveText('Launch Plan');

  // Add the first list from the empty board state, then a second list.
  await page.getByRole('textbox', { name: 'First list title' }).fill('Backlog');
  await page.getByRole('button', { name: 'Add first list' }).click();
  await expect(listByTitle(page, 'Backlog')).toBeVisible();

  await page.getByRole('button', { name: 'Add a list' }).click();
  await page.getByRole('textbox', { name: 'New list title' }).fill('In progress');
  await page.getByRole('button', { name: 'Add list', exact: true }).click();
  await expect(listByTitle(page, 'In progress')).toBeVisible();

  // Add cards to both lists.
  await addCardToList(page, 'Backlog', 'Draft launch brief');
  await addCardToList(page, 'Backlog', 'Collect beta feedback');
  await listByTitle(page, 'Backlog').getByRole('button', { name: 'Cancel adding card' }).click();
  await addCardToList(page, 'In progress', 'Ship the beta');
  await listByTitle(page, 'In progress').getByRole('button', { name: 'Cancel adding card' }).click();

  // Drag a card across lists.
  await dragCardOnto(page, 'Draft launch brief', 'Ship the beta', 'before');
  expect(await cardTitlesInList(page, 'In progress')).toEqual(['Draft launch brief', 'Ship the beta']);
  expect(await cardTitlesInList(page, 'Backlog')).toEqual(['Collect beta feedback']);

  // Reorder inside a list with a real drag.
  await dragCardOnto(page, 'Ship the beta', 'Draft launch brief', 'before');
  expect(await cardTitlesInList(page, 'In progress')).toEqual(['Ship the beta', 'Draft launch brief']);

  // Move a card with the keyboard-accessible menu.
  await page.getByRole('button', { name: 'Card actions for Collect beta feedback' }).click();
  await page.getByRole('menuitem', { name: 'Move right' }).click();
  await expect
    .poll(() => cardTitlesInList(page, 'In progress'))
    .toEqual(['Ship the beta', 'Draft launch brief', 'Collect beta feedback']);
  expect(await cardTitlesInList(page, 'Backlog')).toEqual([]);

  // Open the card and edit its details.
  await page.getByRole('button', { name: 'Open card: Draft launch brief' }).click();
  const cardDialog = page.getByRole('dialog', { name: 'Card: Draft launch brief' });
  await expect(cardDialog).toBeVisible();

  const description = 'Outline the launch story, key dates, and the three proof points.\nKeep it to one page.';
  await cardDialog.getByRole('button', { name: 'Edit', exact: true }).click();
  await cardDialog.getByRole('textbox', { name: 'Card description' }).fill(description);
  await cardDialog.getByRole('button', { name: 'Save description' }).click();

  // Add a checklist and two steps.
  await cardDialog.getByRole('button', { name: 'Add checklist' }).click();
  const stepInput = cardDialog.getByRole('textbox', { name: 'New item in Checklist 1' });
  await stepInput.fill('Write the outline');
  await cardDialog.getByRole('button', { name: 'Add item' }).click();
  await stepInput.fill('Share with the team');
  await cardDialog.getByRole('button', { name: 'Add item' }).click();
  await cardDialog.getByRole('checkbox', { name: 'Toggle Write the outline' }).check();

  await cardDialog.getByRole('button', { name: 'Toggle label Coral' }).click();
  await cardDialog.getByLabel('Due date', { exact: true }).fill('2026-12-20');

  await cardDialog.getByRole('textbox', { name: 'New comment' }).fill('Kicking this off today.');
  await cardDialog.getByRole('button', { name: 'Post comment' }).click();
  const comments = cardDialog.getByRole('list', { name: 'Comments' });
  await expect(comments).toContainText('Kicking this off today.');
  await expect(comments).toContainText('You');
  await expect(cardDialog.getByRole('list', { name: 'Card activity' })).toContainText('commented');

  // Escape closes the modal even after the comment button disabled itself.
  await page.keyboard.press('Escape');
  await expect(cardDialog).toBeHidden();

  // Card front reflects labels, due date, checklist progress, comments and description.
  const cardFront = cardByTitle(page, 'Draft launch brief');
  await expect(cardFront).toContainText('Coral');
  await expect(cardFront).toContainText(/Dec 20|Today|Tomorrow/);
  await expect(cardFront).toContainText('1/2');
  await expect(cardFront).toContainText('Has description');
  await expect(cardFront.locator('[title="1 comment"]')).toBeVisible();

  // Reload and verify everything persisted from IndexedDB.
  await page.reload();
  await expect(page.getByRole('button', { name: 'Edit board title' })).toHaveText('Launch Plan');
  expect(await cardTitlesInList(page, 'In progress')).toEqual([
    'Ship the beta',
    'Draft launch brief',
    'Collect beta feedback',
  ]);
  expect(await cardTitlesInList(page, 'Backlog')).toEqual([]);

  const reloadedCard = cardByTitle(page, 'Draft launch brief');
  await expect(reloadedCard).toContainText('Coral');
  await expect(reloadedCard).toContainText(/Dec 20|Today|Tomorrow/);
  await expect(reloadedCard).toContainText('1/2');
  await expect(reloadedCard.locator('[title="1 comment"]')).toBeVisible();

  await page.getByRole('button', { name: 'Open card: Draft launch brief' }).click();
  const reopened = page.getByRole('dialog', { name: 'Card: Draft launch brief' });
  await expect(reopened.locator('.kando-markdown')).toContainText('Outline the launch story');
  await expect(reopened.locator('.kando-markdown')).toContainText('Keep it to one page.');
  await reopened.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(reopened.getByRole('textbox', { name: 'Card description' })).toHaveValue(description);
  await expect(reopened.getByRole('checkbox', { name: 'Toggle Write the outline' })).toBeChecked();
  await expect(reopened.getByRole('checkbox', { name: 'Toggle Share with the team' })).not.toBeChecked();
  await expect(reopened.getByRole('button', { name: 'Toggle label Coral' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(reopened.getByLabel('Due date', { exact: true })).toHaveValue('2026-12-20');
  await expect(reopened.getByRole('list', { name: 'Comments' })).toContainText(
    'Kicking this off today.',
  );
  await page.keyboard.press('Escape');
  await expect(reopened).toBeHidden();

  expect(errors).toEqual([]);
});

test('workspace home: star, rename, cover, delete confirm, search jump, undo, settings and reset', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.locator('article')).toHaveCount(3);

  // Star a board.
  await page.getByRole('button', { name: 'Star Studio ops' }).click();
  await expect(page.getByRole('button', { name: 'Unstar Studio ops' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // Rename a board inline with a double-click.
  await page.getByRole('button', { name: 'Edit board title: Studio ops' }).dblclick();
  const renameInput = page.getByRole('textbox', { name: 'board title: Studio ops' });
  await renameInput.fill('Studio operations');
  await renameInput.press('Enter');
  await expect(
    page.getByRole('button', { name: 'Edit board title: Studio operations' }),
  ).toBeVisible();

  // Change the cover.
  await page.getByRole('button', { name: 'Board actions for Studio operations' }).click();
  await page.getByRole('menuitem', { name: 'Change cover' }).click();
  const coverDialog = page.getByRole('dialog');
  await coverDialog.getByRole('button', { name: 'Midnight Ink cover' }).click();
  await coverDialog.getByRole('button', { name: 'Use this cover' }).click();
  await expect(page.locator('article').filter({ hasText: 'Studio operations' })).toContainText(
    'Midnight Ink',
  );

  // Delete needs confirmation; Cancel keeps the board.
  await page.getByRole('button', { name: 'Board actions for Studio operations' }).click();
  await page.getByRole('menuitem', { name: 'Delete board' }).click();
  await expect(page.getByRole('dialog').getByRole('heading')).toHaveText('Delete this board?');
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('article')).toHaveCount(3);

  await page.getByRole('button', { name: 'Board actions for Studio operations' }).click();
  await page.getByRole('menuitem', { name: 'Delete board' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete board' }).click();
  await expect(page.locator('article')).toHaveCount(2);
  await expect(page.getByRole('status', { name: 'Notification' })).toContainText('Delete board.');

  // Search across boards and jump to the matching card.
  await page.getByRole('combobox', { name: 'Search cards' }).fill('pricing');
  const result = page.getByRole('option').first();
  await expect(result).toContainText('Refresh the pricing page');
  await result.click();
  await expect(page).toHaveURL(/#\/board\/board-product-launch/);
  await expect(page.locator('.card-highlight')).toHaveCount(1);
  await expect(page.locator('.card-highlight')).toHaveCount(0, { timeout: 5_000 });

  // Deleting a card is undoable from the toast.
  await page.getByRole('button', { name: 'Card actions for Refresh the pricing page' }).click();
  await page.getByRole('menuitem', { name: 'Delete card' }).click();
  await expect(cardByTitle(page, 'Refresh the pricing page')).toHaveCount(0);
  await expect(page.getByRole('status', { name: 'Notification' })).toContainText('Delete card.');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(cardByTitle(page, 'Refresh the pricing page')).toBeVisible();

  // Deleting a list is undoable from the toast.
  await page.getByRole('button', { name: 'List actions for Backlog' }).click();
  await page.getByRole('menuitem', { name: 'Delete list' }).click();
  await expect(listByTitle(page, 'Backlog')).toHaveCount(0);
  await expect(page.getByRole('status', { name: 'Notification' })).toContainText('Delete list.');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(listByTitle(page, 'Backlog')).toBeVisible();
  await expect(cardByTitle(page, 'Refresh the pricing page')).toBeVisible();

  // Change the local display name; new comments use it.
  await openSettingsFromAvatar(page);
  const settings = page.getByRole('dialog');
  await settings.getByRole('textbox', { name: 'Your name' }).fill('Teck');
  await settings.getByRole('button', { name: 'Save changes' }).click();
  await expect(settings).toBeHidden();

  await page.getByRole('button', { name: 'Open card: Refresh the pricing page' }).click();
  const cardDialog = page.getByRole('dialog', { name: 'Card: Refresh the pricing page' });
  await cardDialog.getByRole('textbox', { name: 'New comment' }).fill('Looks good, Teck.');
  await cardDialog.getByRole('button', { name: 'Post comment' }).click();
  const comments = cardDialog.getByRole('list', { name: 'Comments' });
  await expect(comments).toContainText('Teck');
  await expect(comments).toContainText('Looks good, Teck.');
  await page.keyboard.press('Escape');
  await expect(cardDialog).toBeHidden();

  // Reset sample data lives in Settings (not the footer) and restores the original three boards.
  await goHome(page);
  await expect(page.locator('article')).toHaveCount(2);
  await expect(page.getByTestId('home-version')).toHaveText('Kando · v1.2.2');
  await expect(page.getByTestId('home-view').getByRole('button', { name: 'Reset sample data' })).toHaveCount(0);
  await expect(page.locator('footer').getByRole('button', { name: 'Reset sample data' })).toHaveCount(0);
  await openSettingsFromAvatar(page);
  const settingsDialog = page.getByRole('dialog');
  await settingsDialog.getByRole('button', { name: 'Reset sample data' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Reset sample data' }).click();
  await expect(page.locator('article')).toHaveCount(3);
  await expect(page.getByRole('button', { name: 'Open board: Studio ops' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open board: Product launch' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open board: Reading shelf' })).toBeVisible();

  expect(errors).toEqual([]);
});
