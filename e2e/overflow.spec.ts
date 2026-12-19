import { test, expect, type Page } from '@playwright/test';

const LONG_WORD =
  'Supercalifragilisticexpialidocious-Unbroken-Identifier-ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789abcdefghijklmnopqrstuvwxyz';
const LONG_URL =
  'https://example.com/a/very/long/path/that/keeps/going/and/going/forever?query=longlonglonglonglonglonglonglong&token=abcdefghijklmnopqrstuvwxyz0123456789';
const LONG_EMAIL =
  'a.very.long.email.address+overflow-testing@subdomain.example-company-with-a-very-long-name.co.uk';
const LONG_TITLE = `${LONG_WORD} ${LONG_WORD}`;
const WIDTHS = [1440, 1280, 390, 360] as const;

async function seedLongWorkspace(page: Page) {
  await page.goto('/');
  await page.locator('[data-board-card]').first().waitFor();
  await page.evaluate(
    async ({ LONG_WORD, LONG_URL, LONG_EMAIL, LONG_TITLE }) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('kando-local', 1);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const tx = db.transaction('workspace', 'readwrite');
      const store = tx.objectStore('workspace');
      const state = await new Promise<any>((resolve, reject) => {
        const request = store.get('state');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const now = new Date().toISOString();
      const today = new Date();
      const isoDay = (offset: number) => {
        const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
        return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
      };
      const workspace = state.workspaces[0];
      workspace.name = `${LONG_TITLE} ${LONG_URL}`;
      workspace.description = `${LONG_TITLE} ${LONG_URL} contact ${LONG_EMAIL}`;
      state.settings.displayName = `${LONG_TITLE} (${LONG_EMAIL})`;
      if (workspace.members[0]) {
        workspace.members[0].name = LONG_TITLE;
        workspace.members[0].email = LONG_EMAIL;
      }
      for (const board of state.boards) {
        board.title = LONG_TITLE;
        board.description = `${LONG_TITLE} ${LONG_URL}`;
        if (board.labels?.[0]) board.labels[0].name = LONG_TITLE;
        if (board.customFields?.[0]) {
          board.customFields[0].name = LONG_TITLE;
          if (board.customFields[0].options?.length) {
            board.customFields[0].options[0] = LONG_TITLE;
          }
        }
        if (board.savedFilters?.[0]) board.savedFilters[0].name = LONG_TITLE;
        if (board.cardTemplates?.[0]) board.cardTemplates[0].name = LONG_TITLE;
        if (board.automation?.rules?.[0]) board.automation.rules[0].name = LONG_TITLE;
        board.lists.forEach((list: any, listIndex: number) => {
          list.title = `${LONG_WORD} ${listIndex}`;
          list.description = `${LONG_TITLE} ${LONG_URL}`;
          list.cards.forEach((card: any, cardIndex: number) => {
            card.title = LONG_TITLE;
            card.description = `## Heading ${LONG_WORD}\n\n${LONG_TITLE}\n\n${LONG_URL}\n\nEmail: ${LONG_EMAIL}`;
            card.members = [workspace.members[0].id];
            card.labels = board.labels?.[0] ? [board.labels[0].id] : [];
            card.startDate = isoDay(cardIndex - 3);
            card.dueDate = isoDay(cardIndex - 1);
            card.dueDone = false;
            card.customFields = card.customFields ?? {};
            for (const field of board.customFields ?? []) {
              if (field.type === 'dropdown') {
                card.customFields[field.id] = field.options?.[0] ?? LONG_TITLE;
              } else if (field.type === 'number') {
                card.customFields[field.id] = 123456789;
              } else if (field.type === 'date') {
                card.customFields[field.id] = card.dueDate;
              } else if (field.type === 'checkbox') {
                card.customFields[field.id] = true;
              } else {
                card.customFields[field.id] = `${LONG_TITLE} ${LONG_URL}`;
              }
            }
            card.comments = [
              {
                id: `long-comment-${listIndex}-${cardIndex}`,
                author: LONG_TITLE,
                text: `A very long comment ${LONG_TITLE} ${LONG_URL} and email ${LONG_EMAIL}`,
                createdAt: now,
                editedAt: null,
                reactions: {},
              },
            ];
            card.activity = [
              {
                id: `long-activity-${listIndex}-${cardIndex}`,
                type: 'comment',
                message: `commented ${LONG_TITLE} ${LONG_URL}`,
                author: LONG_TITLE,
                createdAt: now,
              },
              ...card.activity.slice(0, 1),
            ];
            if (card.checklists?.[0]) {
              card.checklists[0].title = LONG_TITLE;
              if (card.checklists[0].items?.[0]) {
                card.checklists[0].items[0].text = `${LONG_TITLE} ${LONG_URL}`;
              }
            }
            if (card.attachments?.[0]) {
              card.attachments[0].name = `${LONG_WORD}.pdf`;
            }
          });
        });
      }
      if (state.boards[1]) state.boards[1].archived = true;
      if (state.boards[0].lists[0]?.cards[0]) state.boards[0].lists[0].cards[0].archived = true;
      await new Promise<void>((resolve, reject) => {
        const request = store.put(state, 'state');
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
      });
      await new Promise<void>((resolve) => {
        tx.oncomplete = () => resolve();
      });
    },
    { LONG_WORD, LONG_URL, LONG_EMAIL, LONG_TITLE },
  );
  await page.reload();
  await page.locator('[data-board-card]').first().waitFor();
}

async function scanLayout(page: Page, label: string) {
  return page.evaluate((label) => {
    const vw = window.innerWidth;
    const issues: Array<Record<string, unknown>> = [];
    const seen = new Set<string>();
    const snippet = (text: string | null) => (text || '').replace(/\s+/g, ' ').trim().slice(0, 110);
    const pathOf = (el: Element) => {
      const parts: string[] = [];
      let node: Element | null = el;
      while (node && node !== document.body && parts.length < 4) {
        let part = node.tagName.toLowerCase();
        if (node.id) part += `#${node.id}`;
        if (node.getAttribute('data-testid')) part += `[${node.getAttribute('data-testid')}]`;
        if (node.getAttribute('aria-label')) {
          part += `[${node.getAttribute('aria-label')!.slice(0, 30)}]`;
        }
        const classes = (node.getAttribute('class') || '').split(/\s+/).filter(Boolean).slice(0, 3);
        if (classes.length) part += `.${classes.join('.')}`;
        parts.unshift(part);
        node = node.parentElement;
      }
      return parts.join(' > ');
    };
    const styleCache = new WeakMap<Element, CSSStyleDeclaration>();
    const rectCache = new WeakMap<Element, DOMRect>();
    const styleOf = (el: Element) => {
      let style = styleCache.get(el);
      if (!style) {
        style = getComputedStyle(el);
        styleCache.set(el, style);
      }
      return style;
    };
    const rectOf = (el: Element) => {
      let rect = rectCache.get(el);
      if (!rect) {
        rect = el.getBoundingClientRect();
        rectCache.set(el, rect);
      }
      return rect;
    };
    const visible = (el: Element) => {
      if (el.getClientRects().length === 0) return false;
      const rect = rectOf(el);
      return rect.width > 1 && rect.height > 1;
    };
    const scrollableXAncestor = (el: Element) => {
      let node = el.parentElement;
      while (node && node !== document.documentElement) {
        const style = getComputedStyle(node);
        if (
          (style.overflowX === 'auto' || style.overflowX === 'scroll') &&
          node.scrollWidth > node.clientWidth + 1
        ) {
          return node;
        }
        node = node.parentElement;
      }
      return null;
    };
    const add = (type: string, el: Element, extra: Record<string, unknown> = {}) => {
      const key = `${type}|${pathOf(el)}|${snippet(el.textContent)}`;
      if (seen.has(key)) return;
      seen.add(key);
      const rect = el.getBoundingClientRect();
      issues.push({
        type,
        path: pathOf(el),
        text: snippet(el.textContent),
        rect: [Math.round(rect.left), Math.round(rect.top), Math.round(rect.right), Math.round(rect.bottom)],
        ...extra,
      });
    };
    const all = [...document.querySelectorAll('body *')];
    for (const el of all) {
      if (!visible(el)) continue;
      if (el.closest('[aria-hidden="true"]')) continue;
      if (el.closest('.sr-only')) continue;
      const tag = el.tagName.toLowerCase();
      if (['svg', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'defs', 'g'].includes(tag)) {
        continue;
      }
      const rect = rectOf(el);
      const hasOwnText = [...el.childNodes].some(
        (node) => node.nodeType === Node.TEXT_NODE && (node.textContent || '').trim().length > 0,
      );
      if ((hasOwnText || el.children.length === 0) && (rect.right > vw + 1.5 || rect.left < -1.5)) {
        if (!scrollableXAncestor(el)) {
          add(rect.left < -1.5 ? 'offscreen-left' : 'offscreen-right', el, {
            left: Math.round(rect.left),
            right: Math.round(rect.right),
            vw,
          });
        }
      }
      if (
        el.scrollWidth > el.clientWidth + 2 &&
        !['input', 'textarea', 'select'].includes(tag) &&
        !el.closest('[data-allow-ellipsis]')
      ) {
        const style = styleOf(el);
        if (style.overflowX !== 'hidden' && style.overflowX !== 'clip') continue;
        const boxLeft = rect.left + (el as HTMLElement).clientLeft;
        const boxRight = boxLeft + (el as HTMLElement).clientWidth;
        let clippedText = false;
        if ((el.textContent || '').trim().length > 0) {
          const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
          let textNode = walker.nextNode();
          while (textNode) {
            if ((textNode.textContent || '').trim().length > 0) {
              const parent = textNode.parentElement;
              if (
                parent &&
                !parent.closest('[aria-hidden="true"]') &&
                !parent.closest('.sr-only') &&
                visible(parent)
              ) {
                const range = document.createRange();
                range.selectNodeContents(textNode);
                const textRect = range.getBoundingClientRect();
                if (textRect.width > 0 && (textRect.right > boxRight + 1.5 || textRect.left < boxLeft - 1.5)) {
                  clippedText = true;
                  break;
                }
              }
            }
            textNode = walker.nextNode();
          }
        }
        if (clippedText) {
          const ellipsis = style.textOverflow === 'ellipsis';
          add(ellipsis ? 'ellipsis-clip' : 'clipped-x', el, {
            scrollW: el.scrollWidth,
            clientW: el.clientWidth,
          });
        }
      }
    }
    return {
      label,
      vw,
      docW: document.documentElement.scrollWidth,
      bodyW: document.body.scrollWidth,
      docOverflow: document.documentElement.scrollWidth > vw + 1 || document.body.scrollWidth > vw + 1,
      issues,
    };
  }, label);
}

async function expectNoLayoutOverflow(page: Page, label: string) {
  await page.waitForTimeout(250);
  const result = await scanLayout(page, label);
  expect(
    result.docOverflow,
    `${label}: document scrollWidth ${result.docW} / body ${result.bodyW} exceeds viewport ${result.vw}`,
  ).toBe(false);
  expect(result.issues, `${label}: layout overflow issues\n${JSON.stringify(result.issues, null, 2)}`).toEqual([]);
}

async function setBoardView(page: Page, view: string) {
  await page.goto('/#/');
  await page.locator('[data-board-card]').first().waitFor();
  await page.evaluate(async (nextView) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('kando-local', 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction('workspace', 'readwrite');
    const store = tx.objectStore('workspace');
    const state = await new Promise<any>((resolve, reject) => {
      const request = store.get('state');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    state.boards[0].view = nextView;
    await new Promise<void>((resolve, reject) => {
      const request = store.put(state, 'state');
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve) => {
      tx.oncomplete = () => resolve();
    });
  }, view);
  await page.goto('/#/board/board-product-launch');
  await page.reload();
  if (view === 'board') {
    await page.locator('[data-card-id]').first().waitFor();
  } else if (view === 'list') {
    await page.locator('table:visible, ul[aria-label^="All cards"]:visible').first().waitFor({ timeout: 10000 });
  } else if (view === 'calendar') {
    await page.getByRole('button', { name: 'Next month' }).waitFor();
  } else if (view === 'dashboard') {
    await page.getByTestId('board-dashboard').waitFor();
  } else if (view === 'timeline') {
    await page.getByTestId('timeline-view').waitFor();
  } else if (view === 'archive') {
    await page.getByRole('heading', { name: 'Archive', exact: true }).waitFor();
  }
  await page.waitForTimeout(450);
}

async function closeDialog(page: Page) {
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
}

test('long content stays inside every main view at 1440, 1280, 390 and 360', async ({ page }) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedLongWorkspace(page);

  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: width >= 1024 ? 900 : 844 });
    for (const route of ['/', '/#/inbox', '/#/planner', '/#/my-cards', '/#/reports', '/#/activity']) {
      await page.goto(route);
      await page.waitForTimeout(450);
      await expectNoLayoutOverflow(page, `${route === '/' ? 'home' : route.slice(3)}-${width}`);
    }
  }

  for (const view of ['board', 'list', 'calendar', 'dashboard', 'timeline', 'archive']) {
    await setBoardView(page, view);
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: width >= 1024 ? 900 : 844 });
      await expectNoLayoutOverflow(page, `board-${view}-${width}`);
    }
  }
});

test('long content stays inside dialogs, menus and search panels at 1440, 1280, 390 and 360', async ({
  page,
}) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedLongWorkspace(page);

  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: width >= 1024 ? 900 : 844 });
    await page.goto('/');
    await page.locator('[data-board-card]').first().waitFor();
    await page.waitForTimeout(300);

    await page.getByRole('button', { name: 'Workspace menu' }).first().click();
    await page.getByRole('menuitem', { name: 'Settings', exact: true }).click();
    await page.getByRole('dialog').first().waitFor();
    await expectNoLayoutOverflow(page, `settings-dialog-${width}`);
    await closeDialog(page);

    await page.getByRole('button', { name: 'Workspace menu' }).first().click();
    await page.getByRole('menuitem', { name: 'Workspace settings' }).click();
    await page.getByRole('dialog').first().waitFor();
    await expectNoLayoutOverflow(page, `workspace-settings-dialog-${width}`);
    await closeDialog(page);

    await page.getByRole('button', { name: 'Workspace menu' }).first().click();
    await page.getByRole('menuitem', { name: 'Archive', exact: true }).click();
    await page.getByRole('dialog').first().waitFor();
    await expectNoLayoutOverflow(page, `archive-dialog-${width}`);
    await closeDialog(page);

    await page.getByRole('button', { name: /template/i }).first().click();
    await page.getByRole('dialog').first().waitFor();
    await expectNoLayoutOverflow(page, `templates-dialog-${width}`);
    await closeDialog(page);

    await page.keyboard.press('q');
    await page.getByRole('dialog', { name: /Quick capture/ }).waitFor();
    await expectNoLayoutOverflow(page, `quick-capture-${width}`);
    await closeDialog(page);

    await page.keyboard.press('Control+k');
    await page.getByRole('dialog', { name: 'Command palette' }).waitFor();
    await expectNoLayoutOverflow(page, `command-palette-${width}`);
    await closeDialog(page);

    await page.keyboard.press('?');
    await page.getByRole('dialog').first().waitFor();
    await expectNoLayoutOverflow(page, `shortcuts-${width}`);
    await closeDialog(page);

    const inboxButton = page.getByRole('button', { name: /Open inbox and digest/ }).first();
    if (await inboxButton.count()) {
      await inboxButton.click();
    } else {
      await page.evaluate(() => {
        const button = [...document.querySelectorAll('button')].find((item) =>
          item.getAttribute('aria-label')?.startsWith('Open inbox and digest'),
        );
        button?.click();
      });
    }
    await page.getByRole('dialog', { name: /Inbox/ }).waitFor();
    await expectNoLayoutOverflow(page, `inbox-dialog-${width}`);
    await closeDialog(page);

    await page.goto('/#/board/board-product-launch');
    await page.locator('[data-card-id]').first().waitFor();
    await page.waitForTimeout(350);

    if (width >= 768) {
      const search = page.getByRole('combobox', { name: 'Search cards' });
      await search.fill('Supercalifragilistic');
      await page.getByRole('listbox', { name: 'Card search results' }).waitFor();
      await expectNoLayoutOverflow(page, `search-results-${width}`);
      await search.fill('');
      await page.keyboard.press('Escape');

      await page.getByRole('button', { name: 'Filter cards' }).click();
      await page.waitForTimeout(200);
      for (const name of [/^Labels/, /^Saved filters/]) {
        const button = page.getByRole('button', { name }).last();
        if (await button.count()) {
          await button.click();
          await page.waitForTimeout(200);
          await expectNoLayoutOverflow(page, `filter-panel-${width}`);
          await button.click();
        }
      }
      await expectNoLayoutOverflow(page, `filter-panel-open-${width}`);
      await page.locator('#board-filter-text').fill(LONG_WORD.slice(0, 24));
      await expectNoLayoutOverflow(page, `active-filter-chips-${width}`);
      await page.locator('#board-filter-text').fill('');
      await page.getByRole('button', { name: 'Filter cards' }).click();
    } else {
      await page.getByTestId('mobile-search-button').click();
      const search = page.getByRole('combobox', { name: 'Search cards' });
      await search.waitFor();
      await search.fill('Supercalifragilistic');
      await page.getByRole('listbox', { name: 'Card search results' }).waitFor();
      await expectNoLayoutOverflow(page, `mobile-search-results-${width}`);
      await page.getByRole('button', { name: 'Close sheet' }).evaluate((element) => (element as HTMLElement).click());
      await page.waitForTimeout(350);

      await page.getByTestId('mobile-filter-button').click();
      await page.waitForTimeout(350);
      await expectNoLayoutOverflow(page, `mobile-filter-sheet-${width}`);
      await closeDialog(page);
    }

    await page.getByRole('button', { name: 'Board menu' }).click();
    await page.getByRole('menuitem', { name: 'Board settings' }).click();
    await page.getByRole('dialog').first().waitFor();
    await expectNoLayoutOverflow(page, `board-settings-dialog-${width}`);
    await closeDialog(page);

    await page.getByRole('button', { name: 'Board menu' }).click();
    await page.getByRole('menuitem', { name: 'Automation' }).click();
    await page.getByTestId('automation-panel').waitFor();
    await expectNoLayoutOverflow(page, `automation-panel-${width}`);
    await closeDialog(page);

    await page.locator('[data-card-id] h4').first().evaluate((element) => (element as HTMLElement).click());
    await page.getByRole('dialog').first().waitFor();
    await expectNoLayoutOverflow(page, `card-detail-${width}`);
    await closeDialog(page);
  }
});

test('Inbox recent activity stays inside its pane and scrolls on its own at 1440, 1280, 390 and 360', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedLongWorkspace(page);

  for (const width of [1440, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/#/board/board-product-launch');
    await page.getByTestId('inbox-pane').waitFor();
    await page.waitForTimeout(500);

    const content = page.getByTestId('inbox-content');
    const activityScroll = page.getByTestId('inbox-activity-scroll');
    await expect(activityScroll).toHaveCount(1);
    await content.evaluate((element) => element.scrollTo(0, element.scrollHeight));
    await page.waitForTimeout(250);

    const metrics = await page.evaluate(() => {
      const pane = document.querySelector('[data-testid="inbox-pane"]') as HTMLElement;
      const inboxContent = document.querySelector('[data-testid="inbox-content"]') as HTMLElement;
      const activity = document.querySelector('[data-testid="inbox-activity-scroll"]') as HTMLElement;
      const paneRect = pane.getBoundingClientRect();
      const activityRect = activity.getBoundingClientRect();
      return {
        paneOverflowY: getComputedStyle(pane).overflowY,
        contentOverflowY: getComputedStyle(inboxContent).overflowY,
        activityOverflowY: getComputedStyle(activity).overflowY,
        contentScrollable: inboxContent.scrollHeight > inboxContent.clientHeight,
        activityScrollable: activity.scrollHeight > activity.clientHeight,
        paneRect: { left: paneRect.left, top: paneRect.top, right: paneRect.right, bottom: paneRect.bottom },
        activityRect: {
          left: activityRect.left,
          top: activityRect.top,
          right: activityRect.right,
          bottom: activityRect.bottom,
        },
      };
    });

    expect(metrics.paneOverflowY, `${width}: Inbox pane itself must not scroll`).toBe('hidden');
    expect(metrics.contentOverflowY, `${width}: Inbox content must scroll`).toBe('auto');
    expect(metrics.contentScrollable, `${width}: Inbox content must have scroll range`).toBe(true);
    expect(metrics.activityOverflowY, `${width}: recent activity must scroll in its own area`).toBe('auto');
    expect(metrics.activityScrollable, `${width}: recent activity must have its own scroll range`).toBe(true);
    expect(metrics.activityRect.left, `${width}: activity left inside pane`).toBeGreaterThanOrEqual(
      metrics.paneRect.left - 1,
    );
    expect(metrics.activityRect.right, `${width}: activity right inside pane`).toBeLessThanOrEqual(
      metrics.paneRect.right + 1,
    );
    expect(metrics.activityRect.top, `${width}: activity top inside pane`).toBeGreaterThanOrEqual(
      metrics.paneRect.top - 1,
    );
    expect(metrics.activityRect.bottom, `${width}: activity bottom inside pane`).toBeLessThanOrEqual(
      metrics.paneRect.bottom + 1,
    );

    const contentTopBefore = await content.evaluate((element) => element.scrollTop);
    await activityScroll.evaluate((element) => element.scrollTo(0, 160));
    await page.waitForTimeout(150);
    const after = await page.evaluate(() => ({
      activityTop: (document.querySelector('[data-testid="inbox-activity-scroll"]') as HTMLElement).scrollTop,
      contentTop: (document.querySelector('[data-testid="inbox-content"]') as HTMLElement).scrollTop,
    }));
    expect(after.activityTop, `${width}: activity scrolls independently`).toBeGreaterThan(0);
    expect(Math.abs(after.contentTop - contentTopBefore), `${width}: content scroll stays put`).toBeLessThanOrEqual(1);
    await expectNoLayoutOverflow(page, `inbox-compact-${width}`);
  }

  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/#/inbox');
    await page.getByTestId('inbox-view').waitFor();
    await page.waitForTimeout(400);
    const activityScroll = page.getByTestId('inbox-activity-scroll');
    await expect(activityScroll).toHaveCount(1);
    await activityScroll.scrollIntoViewIfNeeded();
    await page.waitForTimeout(200);
    const metrics = await page.evaluate(() => {
      const view = document.querySelector('[data-testid="inbox-view"]') as HTMLElement;
      const activity = document.querySelector('[data-testid="inbox-activity-scroll"]') as HTMLElement;
      const viewRect = view.getBoundingClientRect();
      const activityRect = activity.getBoundingClientRect();
      return {
        viewOverflowY: getComputedStyle(view).overflowY,
        viewRect: { left: viewRect.left, right: viewRect.right },
        activityRect: { left: activityRect.left, right: activityRect.right },
      };
    });
    expect(metrics.viewOverflowY, `${width}: full Inbox page scrolls`).toBe('auto');
    expect(metrics.activityRect.left, `${width}: activity left inside view`).toBeGreaterThanOrEqual(
      metrics.viewRect.left - 1,
    );
    expect(metrics.activityRect.right, `${width}: activity right inside view`).toBeLessThanOrEqual(
      metrics.viewRect.right + 1,
    );
    await expectNoLayoutOverflow(page, `inbox-page-${width}`);
  }
});

test('dragging a pane divider closed shows one clean close hint and reopens from the pane button', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#/board/board-product-launch');
  await page.locator('[data-list-id]').first().waitFor();
  await page.waitForTimeout(450);

  for (const width of [1440, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(300);
    const divider = await page.getByTestId('pane-divider-1').boundingBox();
    if (!divider) throw new Error(`Missing Inbox/Planner divider at ${width}`);
    const x = divider.x + divider.width / 2;
    const y = divider.y + divider.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 320, y, { steps: 12 });
    await expect(page.getByTestId('pane-close-hint')).toHaveCount(1);
    await expect(page.getByTestId('pane-close-hint')).toContainText('Release to close Planner');
    await expect(page.getByText(/Release to close/)).toHaveCount(1);
    await page.mouse.up();
    await page.waitForTimeout(450);
    await expect(page.getByTestId('pane-toggle-planner')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('planner-pane')).toHaveCount(0);
    await page.getByTestId('pane-toggle-planner').click();
    await page.waitForTimeout(400);
    await expect(page.getByTestId('planner-pane')).toBeVisible();
    await expect(page.getByTestId('pane-toggle-planner')).toHaveAttribute('aria-pressed', 'true');
    await expectNoLayoutOverflow(page, `pane-reopened-${width}`);
  }
});
