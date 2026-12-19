import { test, expect, type Page } from '@playwright/test';
import { goHome, openSettingsFromAvatar, pickWorkspaceMenu } from './helpers';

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

async function createBoardWithLists(page: Page, title: string, lists: string[]) {
  await page.goto('/');
  await page.getByRole('button', { name: 'New board' }).first().click();
  const createDialog = page.getByRole('dialog');
  await createDialog.getByRole('textbox', { name: 'Board title' }).fill(title);
  await createDialog.getByRole('button', { name: 'Create board' }).click();
  await page.getByRole('textbox', { name: 'First list title' }).fill(lists[0]);
  await page.getByRole('button', { name: 'Add first list' }).click();
  await expect(listByTitle(page, lists[0])).toBeVisible();
  for (const listTitle of lists.slice(1)) {
    await page.getByRole('button', { name: 'Add a list' }).click();
    await page.getByRole('textbox', { name: 'New list title' }).fill(listTitle);
    await page.getByRole('button', { name: 'Add list', exact: true }).click();
    await expect(listByTitle(page, listTitle)).toBeVisible();
  }
}

async function cancelComposer(page: Page, listTitle: string) {
  const cancel = listByTitle(page, listTitle).getByRole('button', { name: 'Cancel adding card' });
  if (await cancel.isVisible()) await cancel.click();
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

/** Dragging by the card body (not the grip) must work with the mouse. */
async function mouseDragCardBodyOnto(
  page: Page,
  sourceTitle: string,
  targetTitle: string,
  place: 'before' | 'after' = 'before',
) {
  const source = cardByTitle(page, sourceTitle);
  await source.scrollIntoViewIfNeeded();
  const sourceBox = await source.boundingBox();
  const targetBox = await cardByTitle(page, targetTitle).boundingBox();
  if (!sourceBox || !targetBox) throw new Error('Could not measure card body drag boxes');
  const startX = sourceBox.x + sourceBox.width * 0.35;
  const startY = sourceBox.y + sourceBox.height * 0.58;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 12, startY + 8, { steps: 5 });
  await page.mouse.move(
    targetBox.x + targetBox.width * 0.35,
    targetBox.y + targetBox.height * (place === 'before' ? 0.25 : 0.75),
    { steps: 14 },
  );
  await page.waitForTimeout(250);
  await page.mouse.up();
  await page.waitForTimeout(400);
}

async function mouseDragCardBodyToList(page: Page, sourceTitle: string, targetListTitle: string) {
  const source = cardByTitle(page, sourceTitle);
  await source.scrollIntoViewIfNeeded();
  const sourceBox = await source.boundingBox();
  const listBox = await listByTitle(page, targetListTitle).boundingBox();
  if (!sourceBox || !listBox) throw new Error('Could not measure card-to-list drag boxes');
  const startX = sourceBox.x + sourceBox.width * 0.35;
  const startY = sourceBox.y + sourceBox.height * 0.58;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 12, startY + 8, { steps: 5 });
  await page.mouse.move(listBox.x + listBox.width / 2, listBox.y + listBox.height / 2, {
    steps: 14,
  });
  await page.waitForTimeout(250);
  await page.mouse.up();
  await page.waitForTimeout(400);
}

type TouchClient = {
  send(method: string, params?: Record<string, unknown>): Promise<unknown>;
};

async function touchDragGripOnto(
  page: Page,
  client: TouchClient,
  sourceTitle: string,
  targetTitle: string,
) {
  const source = cardByTitle(page, sourceTitle);
  await source.scrollIntoViewIfNeeded();
  const handle = source.getByRole('button', { name: `Drag card ${sourceTitle}` });
  const handleBox = await handle.boundingBox();
  const targetBox = await cardByTitle(page, targetTitle).boundingBox();
  if (!handleBox || !targetBox) throw new Error('Could not measure touch drag boxes');
  const startX = handleBox.x + handleBox.width / 2;
  const startY = handleBox.y + handleBox.height / 2;
  const endX = targetBox.x + targetBox.width / 2;
  const endY = targetBox.y + targetBox.height * 0.25;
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

type Rect = { x: number; y: number; width: number; height: number };

function rectsOverlap(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

async function rectOf(locator: ReturnType<Page['locator']>): Promise<Rect> {
  const box = await locator.boundingBox();
  if (!box) throw new Error('Element has no bounding box');
  return box;
}

async function setTheme(page: Page, mode: 'dark' | 'light') {
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await expect(palette).toBeVisible();
  await palette.getByRole('textbox', { name: 'Search commands' }).fill('theme');
  await palette.getByRole('option', { name: new RegExp(`Switch to ${mode} theme`) }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', mode);
}

async function contrastAndSmallTextAudit(page: Page): Promise<{
  lowContrast: Array<{ ratio: number; text: string; cls: string }>;
  smallText: Array<{ size: number; text: string }>;
}> {
  return page.evaluate(() => {
    function parse(color: string) {
      const m = color.match(/rgba?\(([\d.]+),?\s*([\d.]+),?\s*([\d.]+)(?:,?\s*\/?\s*([\d.]+))?\)/);
      if (!m) return null;
      return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] };
    }
    function lum({ r, g, b }: { r: number; g: number; b: number }) {
      const f = (v: number) => {
        v /= 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    }
    function ratio(a: { r: number; g: number; b: number }, b: { r: number; g: number; b: number }) {
      const l1 = lum(a);
      const l2 = lum(b);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    }
    function bgOf(el: Element) {
      let node: Element | null = el;
      while (node) {
        const cs = getComputedStyle(node);
        if (cs.backgroundImage && cs.backgroundImage !== 'none' && node !== document.body) return null;
        const c = parse(cs.backgroundColor);
        if (c && c.a > 0.6) return c;
        node = node.parentElement;
      }
      return { r: 255, g: 255, b: 255, a: 1 };
    }
    const lowContrast: Array<{ ratio: number; text: string; cls: string }> = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const seen = new Set<Element>();
    let node: Node | null;
    while ((node = walker.nextNode())) {
      const text = node.textContent?.trim();
      if (!text) continue;
      const el = node.parentElement;
      if (!el || seen.has(el)) continue;
      seen.add(el);
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity < 0.15) continue;
      if (el.closest('.sr-only')) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2 || rect.bottom < 0 || rect.top > innerHeight) continue;
      const fg = parse(cs.color);
      const bg = bgOf(el);
      if (!fg || !bg) continue;
      const effective = {
        r: fg.r * fg.a + bg.r * (1 - fg.a),
        g: fg.g * fg.a + bg.g * (1 - fg.a),
        b: fg.b * fg.a + bg.b * (1 - fg.a),
      };
      const size = parseFloat(cs.fontSize);
      const bold = +cs.fontWeight >= 700;
      const large = size >= 24 || (size >= 18.66 && bold);
      const r = ratio(effective, bg);
      if (r < (large ? 3 : 4.5)) {
        lowContrast.push({
          ratio: +r.toFixed(2),
          text: text.slice(0, 70),
          cls: typeof el.className === 'string' ? el.className.slice(0, 140) : '',
        });
      }
    }
    const smallText: Array<{ size: number; text: string }> = [];
    for (const el of document.querySelectorAll('body *')) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || el.closest('.sr-only')) continue;
      const size = parseFloat(cs.fontSize);
      if (size >= 13) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) continue;
      const text = Array.from(el.childNodes)
        .filter((n) => n.nodeType === 3)
        .map((n) => n.textContent?.trim())
        .join(' ')
        .trim();
      if (text) smallText.push({ size, text: text.slice(0, 50) });
    }
    return { lowContrast, smallText };
  });
}

async function expectReadable(page: Page, label: string) {
  const audit = await contrastAndSmallTextAudit(page);
  expect(audit.lowContrast, `${label} low contrast`).toEqual([]);
  expect(audit.smallText, `${label} text under 13px`).toEqual([]);
}

async function shellMetrics(page: Page) {
  return page.evaluate(() => {
    const header = document.querySelector('header');
    const active = header?.querySelector('[aria-current="page"], [aria-pressed="true"]');
    const hs = header ? getComputedStyle(header) : null;
    const ac = active ? getComputedStyle(active) : null;
    return {
      headerHeight: header ? Math.round(header.getBoundingClientRect().height) : null,
      headerBg: hs?.backgroundColor ?? null,
      asideCount: document.querySelectorAll('aside[aria-label="Primary navigation"]').length,
      activeBg: ac?.backgroundColor ?? null,
      activeColor: ac?.color ?? null,
      activeText: active?.getAttribute('aria-label') ?? active?.textContent?.trim() ?? null,
      bodyBg: getComputedStyle(document.body).backgroundColor,
    };
  });
}

test('sprint mouse drag by card body moves between lists, undo stays inline and persists', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await createBoardWithLists(page, 'Body drag board', ['Todo', 'Doing']);
  for (const title of ['Alpha card', 'Beta card', 'Gamma card']) {
    await addCardToList(page, 'Todo', title);
  }
  await cancelComposer(page, 'Todo');

  const header = page.getByRole('banner');
  const status = header.getByRole('status', { name: 'Notification' });

  // Drag by the card body into an empty list: one card lands, order is kept.
  await mouseDragCardBodyToList(page, 'Beta card', 'Doing');
  expect(await cardTitlesInList(page, 'Doing')).toEqual(['Beta card']);
  expect(await cardTitlesInList(page, 'Todo')).toEqual(['Alpha card', 'Gamma card']);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(status).toBeVisible();
  await expect(status).toContainText('Moved to Doing');
  await expect(status.getByRole('button', { name: 'Undo' })).toBeVisible();
  const statusBox = await rectOf(status);
  const headerBox = await rectOf(header);
  expect(statusBox.y).toBeGreaterThanOrEqual(headerBox.y);
  expect(statusBox.y + statusBox.height).toBeLessThanOrEqual(headerBox.y + headerBox.height + 1);
  const obstacles = await page
    .locator('[data-card-id], button[aria-label^="Add a card to"], textarea[aria-label^="New card title"]')
    .evaluateAll((nodes) =>
      nodes
        .map((node) => {
          const r = node.getBoundingClientRect();
          return { x: r.x, y: r.y, width: r.width, height: r.height };
        })
        .filter((r) => r.width > 0 && r.height > 0),
    );
  for (const obstacle of obstacles) expect(rectsOverlap(statusBox, obstacle)).toBe(false);

  // Wait once for the quiet chip to fade after about 4 seconds.
  await expect(status).toHaveCount(0, { timeout: 7000 });

  // Drop between cards across lists, then undo from the card menu.
  await mouseDragCardBodyOnto(page, 'Alpha card', 'Beta card', 'before');
  expect(await cardTitlesInList(page, 'Doing')).toEqual(['Alpha card', 'Beta card']);
  await cardByTitle(page, 'Gamma card')
    .getByRole('button', { name: 'Card actions for Gamma card' })
    .click();
  const undoItem = page.getByRole('menuitem', { name: 'Undo last action' });
  await expect(undoItem).toBeEnabled();
  await undoItem.click();
  expect(await cardTitlesInList(page, 'Doing')).toEqual(['Beta card']);
  expect(await cardTitlesInList(page, 'Todo')).toEqual(['Alpha card', 'Gamma card']);

  // Move again, then undo from the inline status chip.
  await mouseDragCardBodyOnto(page, 'Alpha card', 'Beta card', 'before');
  await expect(status).toContainText('Moved to Doing');
  await status.getByRole('button', { name: 'Undo' }).click();
  expect(await cardTitlesInList(page, 'Doing')).toEqual(['Beta card']);
  expect(await cardTitlesInList(page, 'Todo')).toEqual(['Alpha card', 'Gamma card']);

  // List menu also offers Undo last action.
  await listByTitle(page, 'Todo').getByRole('button', { name: 'List actions for Todo' }).click();
  await expect(page.getByRole('menuitem', { name: 'Undo last action' })).toBeVisible();
  await page.keyboard.press('Escape');

  // Final drop order across both lists, waiting a second to show it stays dropped once.
  await mouseDragCardBodyOnto(page, 'Alpha card', 'Beta card', 'before');
  await mouseDragCardBodyOnto(page, 'Gamma card', 'Beta card', 'after');
  const finalLists = [
    { title: 'Todo', cards: [] },
    { title: 'Doing', cards: ['Alpha card', 'Beta card', 'Gamma card'] },
  ];
  await expect.poll(() => savedBoardLists(page, 'Body drag board')).toEqual(finalLists);
  await page.waitForTimeout(500);
  expect(await cardTitlesInList(page, 'Doing')).toEqual(['Alpha card', 'Beta card', 'Gamma card']);
  expect(await cardTitlesInList(page, 'Todo')).toEqual([]);
  await expect(cardByTitle(page, 'Alpha card')).toHaveCount(1);
  await expect(cardByTitle(page, 'Beta card')).toHaveCount(1);

  await page.reload();
  await expect(page.getByRole('button', { name: 'Edit board title' })).toHaveText('Body drag board');
  expect(await cardTitlesInList(page, 'Doing')).toEqual(['Alpha card', 'Beta card', 'Gamma card']);
  expect(await cardTitlesInList(page, 'Todo')).toEqual([]);
  expect(await savedBoardLists(page, 'Body drag board')).toEqual(finalLists);
  expect(errors).toEqual([]);
});

test('sprint touch drag via the grip moves a card between lists and keeps it after reload', async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const context = await browser.newContext({
    viewport: { width: 700, height: 900 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
  });
  const page = await context.newPage();
  const errors = collectErrors(page);
  const client = await context.newCDPSession(page);
  await createBoardWithLists(page, 'Touch move board', ['Todo', 'Doing']);
  for (const title of ['Touch card', 'Keep card']) await addCardToList(page, 'Todo', title);
  await cancelComposer(page, 'Todo');
  await addCardToList(page, 'Doing', 'Target card');
  await cancelComposer(page, 'Doing');

  await touchDragGripOnto(page, client, 'Touch card', 'Target card');
  expect(await cardTitlesInList(page, 'Doing')).toEqual(['Touch card', 'Target card']);
  expect(await cardTitlesInList(page, 'Todo')).toEqual(['Keep card']);
  await expect(page.getByRole('banner').getByRole('status', { name: 'Notification' })).toContainText(
    'Moved to Doing',
  );

  await page.reload();
  await expect(page.locator('header').getByRole('button', { name: 'Switch board: Touch move board' })).toBeVisible();
  expect(await cardTitlesInList(page, 'Doing')).toEqual(['Touch card', 'Target card']);
  expect(await cardTitlesInList(page, 'Todo')).toEqual(['Keep card']);
  expect(errors).toEqual([]);
  await context.close();
});

test('sprint home has a compact header, boards above the fold and side-by-side collections', async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Open board: Product launch' }).waitFor();

  // Compact hero header and slim pulse strip.
  const hero = page.locator('h1');
  await expect(hero).toContainText('Make room for work that matters');
  expect(Number.parseFloat(await hero.evaluate((el) => getComputedStyle(el).fontSize))).toBeLessThanOrEqual(40);
  const heroSection = await hero.evaluate((el) => {
    const r = el.closest('section')!.getBoundingClientRect();
    return r.height;
  });
  expect(heroSection).toBeLessThanOrEqual(200);
  const pulse = await rectOf(page.locator('[aria-label="Workspace pulse"]'));
  expect(pulse.height).toBeLessThanOrEqual(60);

  // Collections sit side by side, each with a header and count.
  const product = page.getByRole('region', { name: 'Collection: Product' });
  const studio = page.getByRole('region', { name: 'Collection: Studio' });
  const personal = page.getByRole('region', { name: 'Collection: Personal' });
  await expect(product).toBeVisible();
  await expect(studio).toBeVisible();
  await expect(personal).toBeVisible();
  const [productBox, studioBox, personalBox] = await Promise.all([
    rectOf(product),
    rectOf(studio),
    rectOf(personal),
  ]);
  expect(Math.abs(productBox.y - studioBox.y)).toBeLessThanOrEqual(2);
  expect(Math.abs(studioBox.y - personalBox.y)).toBeLessThanOrEqual(2);
  expect(productBox.x).toBeLessThan(studioBox.x);
  expect(studioBox.x).toBeLessThan(personalBox.x);
  await expect(product.getByRole('button', { name: /Product/ }).first()).toContainText('1');

  // Viewing a board adds it to Recently viewed; boards remain above the fold.
  await page.getByRole('button', { name: 'Open board: Product launch' }).first().click();
  await goHome(page);
  await page.getByTestId('home-view').waitFor();
  await expect(page.getByRole('heading', { name: 'Recently viewed boards' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open recent board: Product launch' })).toBeVisible();
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 1280, height: 800 },
  ]) {
    await page.setViewportSize(viewport);
    await page.waitForTimeout(120);
    const fold = await page.evaluate(() => {
      const recent = Array.from(document.querySelectorAll('h2')).find((h) =>
        h.textContent?.includes('Recently viewed'),
      );
      const your = Array.from(document.querySelectorAll('h2')).find((h) =>
        h.textContent?.includes('Your boards'),
      );
      const board = document.querySelector('[aria-label^="Open board:"]');
      return {
        recentTop: Math.round(recent?.getBoundingClientRect().top ?? -1),
        yourTop: Math.round(your?.getBoundingClientRect().top ?? -1),
        boardTop: Math.round(board?.getBoundingClientRect().top ?? -1),
        boardBottom: Math.round(board?.getBoundingClientRect().bottom ?? -1),
        innerHeight,
      };
    });
    expect(fold.recentTop, `recent ${viewport.width}`).toBeGreaterThanOrEqual(0);
    expect(fold.recentTop, `recent top ${viewport.width}`).toBeLessThan(viewport.height);
    expect(fold.yourTop, `boards heading ${viewport.width}`).toBeLessThan(viewport.height);
    expect(fold.boardTop, `first board top ${viewport.width}`).toBeGreaterThanOrEqual(0);
    expect(fold.boardBottom, `first board bottom ${viewport.width}`).toBeLessThanOrEqual(viewport.height);
  }

  // Keep the group toggle, and show a clear hint for an empty collection.
  await page.setViewportSize({ width: 1440, height: 900 });
  const groupToggle = page.getByRole('group', { name: 'Group boards' });
  await groupToggle.getByRole('button', { name: 'All boards' }).click();
  await expect(page.getByRole('region', { name: 'Collection: Product' })).toHaveCount(0);
  await groupToggle.getByRole('button', { name: 'By collection' }).click();
  await expect(product).toBeVisible();
  await pickWorkspaceMenu(page, 'Workspace settings');
  const settings = page.getByRole('dialog', { name: 'Workspace settings' });
  await settings.getByRole('textbox', { name: 'New collection name' }).fill('Empty ideas');
  await settings.getByRole('button', { name: 'Add collection' }).click();
  await settings.getByRole('button', { name: 'Done' }).click();
  const emptySection = page.getByRole('region', { name: 'Collection: Empty ideas' });
  await expect(emptySection).toBeVisible();
  await expect(emptySection).toContainText('No boards in this collection yet');
  await expect(emptySection.getByRole('button', { name: /Empty ideas/ }).first()).toContainText('0');

  // Mobile: collections stack in one column and the page never scrolls sideways.
  const mobileContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const mobile = await mobileContext.newPage();
  const mobileErrors = collectErrors(mobile);
  await mobile.goto('/');
  await mobile.getByRole('button', { name: 'Open board: Product launch' }).waitFor();
  const mobileLayout = await mobile.evaluate(() => {
    const sections = Array.from(document.querySelectorAll('section[aria-label^="Collection:"]'));
    const boxes = sections.map((s) => {
      const r = s.getBoundingClientRect();
      return { left: Math.round(r.left), top: Math.round(r.top) };
    });
    return {
      boxes,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    };
  });
  expect(mobileLayout.boxes.length).toBeGreaterThanOrEqual(3);
  expect(mobileLayout.boxes[1].top).toBeGreaterThan(mobileLayout.boxes[0].top);
  expect(Math.abs(mobileLayout.boxes[1].left - mobileLayout.boxes[0].left)).toBeLessThanOrEqual(2);
  expect(mobileLayout.scrollWidth).toBeLessThanOrEqual(mobileLayout.innerWidth + 1);
  expect(mobileErrors).toEqual([]);
  await mobileContext.close();
  expect(errors).toEqual([]);
});

test('sprint inbox fits about eight rows, has tabs, collapse, show more and wrapping meta', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Workspace menu' }).click();
  await page.getByRole('menuitem', { name: 'Inbox', exact: true }).click();
  await page.getByTestId('inbox-view').waitFor();
  await expect(page.getByRole('heading', { name: 'Inbox', exact: true })).toBeVisible();

  const captureBox = await rectOf(page.getByRole('complementary', { name: 'Inbox quick capture' }));
  const tabs = page.getByRole('tablist', { name: 'Inbox filters' });
  const tabsBox = await rectOf(tabs);
  expect(captureBox.y + captureBox.height).toBeLessThan(tabsBox.y);

  for (const [label, count] of [
    ['All', 27],
    ['Assigned', 7],
    ['Due', 7],
    ['Mentions', 1],
  ] as const) {
    const tab = tabs.getByRole('tab', { name: new RegExp(`^${label}`) });
    await expect(tab).toContainText(String(count));
  }

  // About eight cards are visible in the first viewport without scrolling.
  const visibleRows = await page.evaluate(() => {
    const rows = Array.from(
      document.querySelectorAll('[data-testid="inbox-view"] button[aria-label^="Open card:"]'),
    );
    return rows.filter((row) => {
      const r = row.getBoundingClientRect();
      return r.top >= 0 && r.bottom <= window.innerHeight;
    }).length;
  });
  expect(visibleRows).toBeGreaterThanOrEqual(8);

  // Two-column layout on wide screens and wrapping card meta that never clips.
  const assignedPanel = page.getByRole('region', { name: 'Assigned to you' });
  const overduePanel = page.getByRole('region', { name: 'Overdue' });
  const assignedBox = await rectOf(assignedPanel);
  const overdueBox = await rectOf(overduePanel);
  expect(Math.abs(assignedBox.y - overdueBox.y)).toBeLessThanOrEqual(2);
  expect(assignedBox.x).toBeLessThan(overdueBox.x);
  const meta = assignedPanel.locator('[data-inbox-meta]').first();
  await expect(meta).toBeVisible();
  const metaMetrics = await meta.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return {
      height: r.height,
      whiteSpace: cs.whiteSpace,
      flexWrap: cs.flexWrap,
      overflowX: cs.overflowX,
      clientWidth: el.clientWidth,
      scrollWidth: el.scrollWidth,
    };
  });
  expect(metaMetrics.whiteSpace).toBe('normal');
  expect(metaMetrics.flexWrap).toBe('wrap');
  expect(metaMetrics.overflowX).not.toBe('hidden');
  expect(metaMetrics.scrollWidth).toBeLessThanOrEqual(metaMetrics.clientWidth + 1);
  expect(metaMetrics.height).toBeLessThanOrEqual(44);

  // A section caps at five rows and Show more reveals the rest; it can collapse.
  await expect(assignedPanel.locator('button[aria-label^="Open card:"]')).toHaveCount(5);
  const showMore = assignedPanel.getByRole('button', { name: /Show 2 more/ });
  await expect(showMore).toBeVisible();
  await showMore.click();
  await expect(assignedPanel.locator('button[aria-label^="Open card:"]')).toHaveCount(7);
  await expect(assignedPanel.getByRole('button', { name: 'Show less' })).toBeVisible();
  const collapse = assignedPanel.getByRole('button', { name: /Assigned to you/ });
  await collapse.click();
  await expect(collapse).toHaveAttribute('aria-expanded', 'false');
  await expect(assignedPanel.locator('button[aria-label^="Open card:"]')).toHaveCount(0);
  await collapse.click();
  await expect(assignedPanel.locator('button[aria-label^="Open card:"]')).toHaveCount(5);

  // Filter chips switch the visible sections.
  await tabs.getByRole('tab', { name: /^Due/ }).click();
  await expect(page.getByRole('heading', { name: 'Overdue' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Due in the next 3 days' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Assigned to you' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Watching & mentions' })).toHaveCount(0);
  await tabs.getByRole('tab', { name: /^Mentions/ }).click();
  await expect(page.getByRole('heading', { name: 'Watching & mentions' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Assigned to you' })).toHaveCount(0);
  await tabs.getByRole('tab', { name: /^All/ }).click();
  await expect(page.getByRole('heading', { name: 'Assigned to you' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Watching & mentions' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Recent activity on your cards' })).toBeVisible();

  // On a narrow screen the two columns stack and nothing overflows sideways.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(150);
  const stacked = await page.evaluate(() => {
    const assigned = document
      .querySelector('[data-testid="inbox-view"] section[aria-labelledby="inbox-assigned"]')
      ?.getBoundingClientRect();
    const overdue = document
      .querySelector('[data-testid="inbox-view"] section[aria-labelledby="inbox-overdue"]')
      ?.getBoundingClientRect();
    return {
      assigned: assigned ? { left: assigned.left, top: assigned.top } : null,
      overdue: overdue ? { left: overdue.left, top: overdue.top } : null,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    };
  });
  expect(stacked.assigned).not.toBeNull();
  expect(stacked.overdue).not.toBeNull();
  expect(stacked.overdue!.top).toBeGreaterThan(stacked.assigned!.top);
  expect(Math.abs(stacked.overdue!.left - stacked.assigned!.left)).toBeLessThanOrEqual(2);
  expect(stacked.scrollWidth).toBeLessThanOrEqual(stacked.innerWidth + 1);
  expect(errors).toEqual([]);
});

test('sprint shell, type scale, dashboard layout and contrast hold in light and dark', async ({
  page,
}) => {
  test.setTimeout(150_000);
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Open board: Product launch' }).waitFor();

  const bodySize = await page.evaluate(() => getComputedStyle(document.body).fontSize);
  expect(Number.parseFloat(bodySize)).toBeGreaterThanOrEqual(15);
  const homeShell = await shellMetrics(page);
  expect(homeShell.asideCount).toBe(0);
  expect(homeShell.headerHeight).toBeGreaterThanOrEqual(56);
  expect(homeShell.headerHeight).toBeLessThanOrEqual(58);
  const homeBox = await rectOf(page.getByTestId('home-view'));
  expect(homeBox.x).toBeLessThanOrEqual(1);
  expect(homeBox.width).toBeGreaterThanOrEqual(1439);
  await expectReadable(page, 'home light');

  // Board title and board tools live in the same shell; the toolbar is neutral, above the cover.
  await page.getByRole('button', { name: 'Open board: Product launch' }).first().click();
  await page.locator('[data-list-id]').first().waitFor();
  await expect(page.getByRole('banner')).toContainText('Product launch');
  await page.waitForTimeout(300);
  const boardShell = await shellMetrics(page);
  expect(boardShell.headerHeight).toBe(homeShell.headerHeight);
  expect(boardShell.headerBg).toBe(homeShell.headerBg);
  expect(boardShell.asideCount).toBe(0);
  const panesBox = await rectOf(page.getByTestId('workspace-panes'));
  expect(panesBox.x).toBeLessThanOrEqual(1);
  expect(panesBox.width).toBeGreaterThanOrEqual(1439);
  expect((await rectOf(page.locator('[data-pane="board"]'))).width).toBeGreaterThanOrEqual(900);
  const boardToolbar = page.locator('[aria-label="Board views"]');
  await expect(boardToolbar).toBeVisible();
  const toolbarInHeader = await boardToolbar.evaluate((el) => Boolean(el.closest('header')));
  expect(toolbarInHeader).toBe(false);
  const titleSize = await cardByTitle(page, 'Refresh the pricing page')
    .locator('h4')
    .first()
    .evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize));
  expect(titleSize).toBeGreaterThanOrEqual(15);
  const listHeaderSize = await page
    .locator('[data-list-id] h3')
    .first()
    .evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize));
  expect(listHeaderSize).toBeGreaterThanOrEqual(18);
  await page.getByRole('button', { name: 'Workspace menu' }).click();
  const menuSize = await page
    .getByRole('menuitem', { name: 'Boards', exact: true })
    .evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize));
  expect(menuSize).toBeGreaterThanOrEqual(13);
  await page.keyboard.press('Escape');
  await expectReadable(page, 'board light');

  // Card detail modal type and contrast.
  await cardByTitle(page, 'Refresh the pricing page')
    .getByRole('button', { name: 'Open card: Refresh the pricing page' })
    .click();
  const cardDialog = page.getByRole('dialog', { name: 'Card: Refresh the pricing page' });
  await expect(cardDialog).toBeVisible();
  await expectReadable(page, 'card modal light');
  await page.keyboard.press('Escape');

  let lightInboxActiveBg: string | null = null;
  for (const label of ['Inbox', 'Planner', 'My cards', 'Reports'] as const) {
    await page.getByRole('button', { name: 'Workspace menu' }).click();
    await page.getByRole('menuitem', { name: label, exact: true }).click();
    await page.getByRole('heading', { name: label, exact: true }).waitFor();
    await page.waitForTimeout(300);
    const metrics = await shellMetrics(page);
    expect(metrics.headerHeight, `${label} header`).toBe(homeShell.headerHeight);
    expect(metrics.headerBg, `${label} header bg`).toBe(homeShell.headerBg);
    expect(metrics.asideCount, `${label} sidebar`).toBe(0);
    await expect(page.locator('header').getByRole('button', { name: 'Workspace menu' })).toBeVisible();
    await expect(page.locator('header').getByRole('button', { name: /Open profile menu/ })).toBeVisible();
    if (label === 'Inbox') {
      const inboxButton = page.locator('header').getByRole('button', { name: /Open inbox and digest/ });
      lightInboxActiveBg = await inboxButton.evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(lightInboxActiveBg).not.toBe('rgba(0, 0, 0, 0)');
    }
    await expectReadable(page, `${label.toLowerCase()} light`);
  }

  // Dashboard "Cards per list" stays in normal flow and never overlaps other panels.
  await page.locator('header').getByRole('button', { name: /^Switch board:/ }).click();
  await page.getByTestId('board-switcher-panel').getByRole('option', { name: 'Product launch', exact: true }).click();
  await page.locator('[data-list-id]').first().waitFor();
  await page.waitForTimeout(250);
  await page.getByRole('tab', { name: 'Dashboard' }).click();
  await page.getByRole('heading', { name: 'Cards per list' }).waitFor();
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 1280, height: 800 },
    { width: 768, height: 900 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    await page.waitForTimeout(120);
    const dashboardCheck = await page.evaluate(() => {
      const heading = Array.from(document.querySelectorAll('h3')).find(
        (h) => h.textContent?.trim() === 'Cards per list',
      );
      if (!heading) return null;
      const panel = heading.closest('section');
      if (!panel) return null;
      const hr = heading.getBoundingClientRect();
      const pr = panel.getBoundingClientRect();
      const others = Array.from(document.querySelectorAll('main h2, main h3'))
        .filter((el) => el !== heading)
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0);
      const overlaps = others.filter(
        (r) =>
          hr.left < r.right && hr.right > r.left && hr.top < r.bottom && hr.bottom > r.top,
      ).length;
      return {
        headingPosition: getComputedStyle(heading).position,
        panelPosition: getComputedStyle(panel).position,
        inside:
          hr.top >= pr.top - 1 &&
          hr.bottom <= pr.bottom + 1 &&
          hr.left >= pr.left - 1 &&
          hr.right <= pr.right + 1,
        overlaps,
        panelHeight: pr.height,
      };
    });
    expect(dashboardCheck, `dashboard ${viewport.width}`).not.toBeNull();
    expect(['static', 'relative']).toContain(dashboardCheck!.headingPosition);
    expect(['static', 'relative']).toContain(dashboardCheck!.panelPosition);
    expect(dashboardCheck!.inside, `heading inside panel ${viewport.width}`).toBe(true);
    expect(dashboardCheck!.overlaps, `no overlaps ${viewport.width}`).toBe(0);
    expect(dashboardCheck!.panelHeight).toBeGreaterThan(40);
  }

  // Dark mode: one dark shell across pages, readable text, same active styles.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('button', { name: /^Kando — go to workspace home/ }).click();
  await page.getByTestId('home-view').waitFor();
  await setTheme(page, 'dark');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  const darkHome = await shellMetrics(page);
  expect(darkHome.asideCount).toBe(0);
  expect(darkHome.headerBg).not.toBe(homeShell.headerBg);
  expect(darkHome.bodyBg).toBe('rgb(17, 22, 19)');
  await expectReadable(page, 'home dark');

  await page.getByRole('button', { name: 'Open board: Product launch' }).first().click();
  await expect(page.getByRole('button', { name: 'Edit board title' })).toHaveText('Product launch');
  await page.getByRole('tab', { name: 'Board view' }).click();
  await page.locator('[data-list-id]').first().waitFor();
  await page.waitForTimeout(300);
  const darkBoard = await shellMetrics(page);
  expect(darkBoard.headerHeight).toBe(darkHome.headerHeight);
  expect(darkBoard.headerBg).toBe(darkHome.headerBg);
  expect(darkBoard.asideCount).toBe(0);
  await expectReadable(page, 'board dark');

  await page.getByRole('button', { name: 'Workspace menu' }).click();
  await page.getByRole('menuitem', { name: 'Inbox', exact: true }).click();
  await page.getByTestId('inbox-view').waitFor();
  await page.waitForTimeout(300);
  const darkInbox = await shellMetrics(page);
  expect(darkInbox.headerHeight).toBe(darkHome.headerHeight);
  expect(darkInbox.headerBg).toBe(darkHome.headerBg);
  expect(darkInbox.asideCount).toBe(0);
  expect(darkInbox.activeBg).not.toBe('rgba(0, 0, 0, 0)');
  expect(darkInbox.activeBg).not.toBe(lightInboxActiveBg);
  await expectReadable(page, 'inbox dark');

  await page.getByRole('button', { name: 'Workspace menu' }).click();
  await page.getByRole('menuitem', { name: 'Planner', exact: true }).click();
  await page.getByTestId('planner-view').waitFor();
  await page.waitForTimeout(300);
  const darkPlanner = await shellMetrics(page);
  expect(darkPlanner.headerHeight).toBe(darkHome.headerHeight);
  expect(darkPlanner.asideCount).toBe(0);
  await expectReadable(page, 'planner dark');

  await openSettingsFromAvatar(page);
  const settings = page.getByRole('dialog');
  await expect(settings).toBeVisible();
  await expectReadable(page, 'settings dark');
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
});

test('sprint inline status chip never overlaps, fades, and errors show as an inline banner', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Open board: Product launch' }).click();
  await page.locator('[data-list-id]').first().waitFor();

  const header = page.getByRole('banner');
  const status = header.getByRole('status', { name: 'Notification' });
  await addCardToList(page, 'Backlog', 'Inline status card');
  await expect(status).toBeVisible();
  await expect(status).toContainText('Add card');
  await expect(status.getByRole('button', { name: 'Undo' })).toBeVisible();
  const chipPosition = await status.evaluate((el) => getComputedStyle(el).position);
  expect(chipPosition).toBe('absolute');
  const statusBox = await rectOf(status);
  const headerBox = await rectOf(header);
  expect(statusBox.y).toBeGreaterThanOrEqual(headerBox.y);
  expect(statusBox.y + statusBox.height).toBeLessThanOrEqual(headerBox.y + headerBox.height + 1);
  const obstacles = await page
    .locator('[data-card-id], button[aria-label^="Add a card to"], textarea[aria-label^="New card title"]')
    .evaluateAll((nodes) =>
      nodes
        .map((node) => {
          const r = node.getBoundingClientRect();
          return { x: r.x, y: r.y, width: r.width, height: r.height };
        })
        .filter((r) => r.width > 0 && r.height > 0),
    );
  for (const obstacle of obstacles) expect(rectsOverlap(statusBox, obstacle)).toBe(false);

  // Auto-fades after about four seconds, with no floating bottom toast left over.
  await expect(status).toHaveCount(0, { timeout: 7000 });
  const floating = await page.evaluate(() => {
    const live = document.querySelector('[role="status"][aria-label="Notification"]');
    if (!live) return 0;
    const pos = getComputedStyle(live).position;
    return pos === 'fixed' || pos === 'absolute' ? 1 : 0;
  });
  expect(floating).toBe(0);

  // Delete from card menu, then Undo from the inline chip brings it back.
  await cardByTitle(page, 'Inline status card')
    .getByRole('button', { name: 'Card actions for Inline status card' })
    .click();
  await page.getByRole('menuitem', { name: 'Delete card' }).click();
  await expect(cardByTitle(page, 'Inline status card')).toHaveCount(0);
  await expect(status).toContainText('Delete card');
  await status.getByRole('button', { name: 'Undo' }).click();
  await expect(cardByTitle(page, 'Inline status card')).toBeVisible();

  // An error that needs a decision shows in an inline banner at the top of the pane.
  await page.getByRole('button', { name: 'Switch workspace: My workspace' }).click();
  await page.getByRole('menuitem', { name: 'New workspace' }).click();
  const wsDialog = page.getByRole('dialog', { name: 'Workspace settings' });
  await expect(wsDialog).toBeVisible();
  await wsDialog.getByRole('textbox', { name: 'New workspace name' }).fill('Empty sprint workspace');
  await wsDialog.getByRole('button', { name: 'Create workspace' }).click();
  await wsDialog.getByRole('button', { name: 'Done' }).click();
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await palette.getByRole('textbox', { name: 'Search commands' }).fill('dashboard');
  await palette.getByRole('option', { name: /Open Dashboard view/ }).click();
  const banner = page.getByTestId('inline-banner');
  await expect(banner).toBeVisible();
  await expect(banner).toHaveAttribute('role', 'alert');
  await expect(banner).toContainText('Create a board first to open this view.');
  const bannerBox = await rectOf(banner);
  const homeBox = await rectOf(page.getByTestId('home-view'));
  expect(bannerBox.x).toBeGreaterThanOrEqual(homeBox.x - 1);
  expect(bannerBox.x + bannerBox.width).toBeLessThanOrEqual(homeBox.x + homeBox.width + 1);
  expect(await page.locator('aside[aria-label="Primary navigation"]').count()).toBe(0);
  await expect(page.getByRole('status', { name: 'Notification' })).toHaveCount(0);
  await banner.getByRole('button', { name: 'Dismiss message' }).click();
  await expect(banner).toHaveCount(0);
  expect(errors).toEqual([]);
});
