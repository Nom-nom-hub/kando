import { test, expect, type Page } from '@playwright/test';

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console.error: ${message.text()}`);
  });
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  return errors;
}

type Box = { x: number; y: number; width: number; height: number };

function overlaps(a: Box, b: Box): boolean {
  return (
    a.x < b.x + b.width - 0.5 &&
    a.x + a.width > b.x + 0.5 &&
    a.y < b.y + b.height - 0.5 &&
    a.y + a.height > b.y + 0.5
  );
}

async function addCardToList(page: Page, listTitle: string, cardTitle: string) {
  const list = page
    .locator('[data-list-id]')
    .filter({ has: page.getByRole('button', { name: `Edit list title: ${listTitle}` }) });
  const input = list.getByRole('textbox', { name: `New card title in ${listTitle}` });
  if (!(await input.isVisible())) {
    await list.getByRole('button', { name: `Add a card to ${listTitle}` }).click();
  }
  await input.fill(cardTitle);
  await input.press('Enter');
  await expect(
    page.locator('[data-card-id]').filter({ has: page.getByRole('button', { name: `Edit card title: ${cardTitle}` }) }),
  ).toBeVisible();
}

async function layoutSnapshot(page: Page) {
  return page.evaluate(() => {
    const rect = (selector: string) => {
      const el = document.querySelector(selector);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    };
    return {
      header: rect('header'),
      aside: rect('aside[aria-label="Primary navigation"]'),
      panes: rect('[data-testid="workspace-panes"]'),
      bar: rect('[data-testid="workspace-bar"]'),
      boardPane: rect('[data-pane="board"]'),
      inboxPane: rect('[data-pane="inbox"]'),
      boardCanvas: rect('[data-board-canvas]'),
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    };
  });
}

function expectSameLayout(
  before: Awaited<ReturnType<typeof layoutSnapshot>>,
  during: Awaited<ReturnType<typeof layoutSnapshot>>,
  after: Awaited<ReturnType<typeof layoutSnapshot>>,
  label: string,
) {
  for (const key of ['header', 'aside', 'panes', 'bar', 'boardPane', 'inboxPane', 'boardCanvas'] as const) {
    const b = before[key];
    const d = during[key];
    const a = after[key];
    if (!b) continue;
    expect(d, `${label} ${key} during`).not.toBeNull();
    expect(a, `${label} ${key} after`).not.toBeNull();
    for (const [name, other] of [
      ['during', d!],
      ['after', a!],
    ] as const) {
      expect(Math.abs(other.x - b.x), `${label} ${key}.x ${name}`).toBeLessThanOrEqual(1);
      expect(Math.abs(other.y - b.y), `${label} ${key}.y ${name}`).toBeLessThanOrEqual(1);
      expect(Math.abs(other.width - b.width), `${label} ${key}.width ${name}`).toBeLessThanOrEqual(1);
      expect(Math.abs(other.height - b.height), `${label} ${key}.height ${name}`).toBeLessThanOrEqual(1);
    }
  }
  expect(during.scrollWidth, `${label} during scrollWidth`).toBeLessThanOrEqual(during.innerWidth + 1);
  expect(after.scrollWidth, `${label} after scrollWidth`).toBeLessThanOrEqual(after.innerWidth + 1);
}

test('collection board cards keep star, open and menu buttons in side-by-side slots at every width', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 1280, height: 800 },
    { width: 1024, height: 768 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto('/');
    const open = page.getByRole('button', { name: 'Open board: Product launch' }).first();
    await open.waitFor();
    if (viewport.width >= 640) {
      const group = page.getByRole('group', { name: 'Group boards' });
      if ((await group.getByRole('button', { name: 'By collection' }).getAttribute('aria-pressed')) !== 'true') {
        await group.getByRole('button', { name: 'By collection' }).click();
      }
    } else if (!(await open.isVisible())) {
      await page.getByTestId('mobile-filter-button').click();
      const sheet = page.getByRole('dialog');
      await sheet
        .getByRole('group', { name: 'Group boards mobile' })
        .getByRole('button', { name: 'By collection' })
        .click();
      await sheet.getByRole('button', { name: 'Apply' }).click();
    }
    const card = page
      .locator('[data-board-card]')
      .filter({ has: page.getByRole('button', { name: 'Open board: Product launch' }) })
      .first();
    await card.scrollIntoViewIfNeeded();
    await card.hover();
    const geometry = await card.evaluate((el) => {
      const box = (node: Element | null) => {
        if (!node) return null;
        const r = node.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      };
      const actions = Array.from(el.querySelectorAll('[data-board-actions] > button')).map(box);
      const star = el.querySelector('[data-board-actions] button[aria-pressed]');
      const openButton = el.querySelector('[data-board-actions] button[aria-label^="Open board:"]');
      const title = el.querySelector('[data-board-title]');
      const badges = Array.from(el.querySelectorAll('[data-board-badge]')).map(box);
      const card = box(el);
      return {
        card,
        star: box(star),
        open: box(openButton),
        actions,
        title: box(title),
        badges,
        cardScrollWidth: el.scrollWidth,
        cardClientWidth: el.clientWidth,
        pageScrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      };
    });
    expect(geometry.card, `card ${viewport.width}`).not.toBeNull();
    expect(geometry.star, `star ${viewport.width}`).not.toBeNull();
    expect(geometry.open, `open ${viewport.width}`).not.toBeNull();
    expect(geometry.title, `title ${viewport.width}`).not.toBeNull();
    expect(geometry.actions.length, `actions ${viewport.width}`).toBeGreaterThanOrEqual(2);
    const star = geometry.star!;
    const openBox = geometry.open!;
    const cardBox = geometry.card!;
    const titleBox = geometry.title!;
    expect(star.width, `star width ${viewport.width}`).toBeGreaterThanOrEqual(32);
    expect(openBox.width, `open width ${viewport.width}`).toBeGreaterThanOrEqual(32);
    expect(overlaps(star, openBox), `star/open overlap ${viewport.width}`).toBe(false);
    const gap = openBox.x - (star.x + star.width);
    expect(gap, `star/open gap ${viewport.width}`).toBeGreaterThanOrEqual(6);
    for (const [name, box] of [
      ['star', star],
      ['open', openBox],
    ] as const) {
      expect(box.x, `${name} left ${viewport.width}`).toBeGreaterThanOrEqual(cardBox.x - 1);
      expect(box.x + box.width, `${name} right ${viewport.width}`).toBeLessThanOrEqual(cardBox.x + cardBox.width + 1);
      expect(box.y, `${name} top ${viewport.width}`).toBeGreaterThanOrEqual(cardBox.y - 1);
      expect(box.y + box.height, `${name} bottom ${viewport.width}`).toBeLessThanOrEqual(cardBox.y + cardBox.height + 1);
      expect(overlaps(box, titleBox), `${name}/title overlap ${viewport.width}`).toBe(false);
      for (const badge of geometry.badges) {
        if (badge) expect(overlaps(box, badge), `${name}/badge overlap ${viewport.width}`).toBe(false);
      }
    }
    for (let i = 0; i < geometry.actions.length; i += 1) {
      for (let j = i + 1; j < geometry.actions.length; j += 1) {
        const a = geometry.actions[i];
        const b = geometry.actions[j];
        if (!a || !b) continue;
        expect(overlaps(a, b), `action ${i}/${j} overlap ${viewport.width}`).toBe(false);
      }
    }
    expect(geometry.cardScrollWidth, `card overflow ${viewport.width}`).toBeLessThanOrEqual(
      geometry.cardClientWidth + 1,
    );
    expect(geometry.pageScrollWidth, `page overflow ${viewport.width}`).toBeLessThanOrEqual(
      geometry.innerWidth + 1,
    );

    if (viewport.width === 1440) {
      // Hovered star toggles, and the open button opens the board.
      const starButton = card.locator('[data-board-actions] button[aria-pressed]');
      const before = await starButton.getAttribute('aria-pressed');
      await starButton.click();
      await expect(starButton).toHaveAttribute('aria-pressed', before === 'true' ? 'false' : 'true');
      await card.getByRole('button', { name: 'Open board: Product launch' }).click();
      await expect(page.locator('[data-board-canvas]')).toBeVisible();
    }
  }
  expect(errors).toEqual([]);
});

test('status chip overlays a fixed header slot with zero layout shift and stays inside the viewport', async ({
  page,
}) => {
  test.setTimeout(150_000);
  const errors = collectErrors(page);
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 1280, height: 800 },
    { width: 1024, height: 768 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto('/');
    await page.getByRole('button', { name: 'Open board: Product launch' }).first().click();
    await page.locator('[data-list-id]').first().waitFor();
    await page.waitForTimeout(350);

    const header = page.getByRole('banner');
    const status = header.getByRole('status', { name: 'Notification' });
    const before = await layoutSnapshot(page);
    await addCardToList(page, 'Backlog', `Status shift ${viewport.width}`);
    await expect(status).toBeVisible();
    await expect(status).toContainText('Add card');
    const undo = status.getByRole('button', { name: 'Undo' });
    await expect(undo).toBeVisible();
    const during = await layoutSnapshot(page);
    const chip = await status.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const message = el.querySelector('span');
      const undoButton = Array.from(el.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Undo'),
      );
      const ur = undoButton?.getBoundingClientRect();
      const mr = message?.getBoundingClientRect();
      return {
        position: getComputedStyle(el).position,
        box: { x: r.x, y: r.y, width: r.width, height: r.height },
        undo: ur ? { x: ur.x, y: ur.y, width: ur.width, height: ur.height } : null,
        messageBox: mr ? { x: mr.x, y: mr.y, width: mr.width, height: mr.height } : null,
        messageOverflow: message ? getComputedStyle(message).overflow : null,
        messageTextOverflow: message ? getComputedStyle(message).textOverflow : null,
        messageWhiteSpace: message ? getComputedStyle(message).whiteSpace : null,
        messageClipped: message
          ? message.scrollWidth > message.clientWidth + 1 ||
            message.scrollHeight > message.clientHeight + 1
          : null,
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
      };
    });
    expect(chip.position, `chip position ${viewport.width}`).toBe('absolute');
    expect(chip.box.x, `chip left ${viewport.width}`).toBeGreaterThanOrEqual(-0.5);
    expect(chip.box.x + chip.box.width, `chip right ${viewport.width}`).toBeLessThanOrEqual(
      chip.innerWidth + 0.5,
    );
    expect(chip.box.y, `chip top ${viewport.width}`).toBeGreaterThanOrEqual(-0.5);
    expect(chip.box.y + chip.box.height, `chip bottom ${viewport.width}`).toBeLessThanOrEqual(
      chip.innerHeight + 0.5,
    );
    expect(during.header, `header ${viewport.width}`).not.toBeNull();
    expect(chip.box.y, `chip in header top ${viewport.width}`).toBeGreaterThanOrEqual(during.header!.y - 1);
    expect(chip.box.y + chip.box.height, `chip in header bottom ${viewport.width}`).toBeLessThanOrEqual(
      during.header!.y + during.header!.height + 1,
    );
    expect(chip.undo, `undo ${viewport.width}`).not.toBeNull();
    expect(chip.undo!.x, `undo left ${viewport.width}`).toBeGreaterThanOrEqual(chip.box.x - 0.5);
    expect(chip.undo!.x + chip.undo!.width, `undo right ${viewport.width}`).toBeLessThanOrEqual(
      chip.box.x + chip.box.width + 0.5,
    );
    expect(chip.undo!.x + chip.undo!.width, `undo viewport ${viewport.width}`).toBeLessThanOrEqual(
      chip.innerWidth + 0.5,
    );
    expect(chip.messageOverflow, `message overflow ${viewport.width}`).toBe('visible');
    expect(chip.messageTextOverflow, `message text overflow ${viewport.width}`).not.toBe('ellipsis');
    expect(chip.messageWhiteSpace, `message wrap ${viewport.width}`).toBe('normal');
    expect(chip.messageClipped, `message clipped ${viewport.width}`).toBe(false);
    expect(chip.messageBox, `message box ${viewport.width}`).not.toBeNull();
    expect(chip.messageBox!.x, `message left ${viewport.width}`).toBeGreaterThanOrEqual(chip.box.x - 0.5);
    expect(chip.messageBox!.x + chip.messageBox!.width, `message right ${viewport.width}`).toBeLessThanOrEqual(
      chip.box.x + chip.box.width + 0.5,
    );
    expectSameLayout(before, during, during, `${viewport.width} during`);

    await expect(status).toHaveCount(0, { timeout: 7000 });
    const after = await layoutSnapshot(page);
    expectSameLayout(before, during, after, `${viewport.width} after`);
  }
  expect(errors).toEqual([]);
});
