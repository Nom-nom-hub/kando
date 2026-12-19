import { test, expect, type Locator, type Page } from '@playwright/test';

const VIEWS = [
  {
    name: 'home',
    hash: '/#/',
    ready: '[data-testid="home-view"]',
    scroller: '[data-testid="home-view"]',
  },
  {
    name: 'board',
    hash: '/#/board/board-product-launch',
    ready: '[data-list-id]',
    scroller: '.board-scroll',
  },
  {
    name: 'planner',
    hash: '/#/planner',
    ready: '[data-testid="planner-view"]',
    scroller: '[data-testid="planner-view"]',
  },
  {
    name: 'inbox',
    hash: '/#/inbox',
    ready: '[data-testid="inbox-view"]',
    scroller: '[data-testid="inbox-view"]',
  },
] as const;

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'phone', width: 390, height: 844 },
] as const;

async function expectPageAtViewportTop(page: Page, label: string) {
  const metrics = await page.evaluate(() => {
    const shell = document.querySelector('[data-shell="kando"]') as HTMLElement | null;
    const shellRect = shell?.getBoundingClientRect() ?? null;
    return {
      scrollY: window.scrollY,
      scrollHeight: document.documentElement.scrollHeight,
      innerHeight: window.innerHeight,
      shellTop: shellRect ? Math.round(shellRect.top) : null,
      shellBottom: shellRect ? Math.round(shellRect.bottom) : null,
    };
  });
  expect(metrics.scrollY, `${label}: window stays at the top`).toBe(0);
  expect(metrics.scrollHeight, `${label}: document height equals viewport`).toBe(metrics.innerHeight);
  expect(metrics.shellTop, `${label}: shell starts at the viewport top`).toBe(0);
  expect(metrics.shellBottom, `${label}: shell ends at the viewport bottom`).toBeLessThanOrEqual(
    metrics.innerHeight + 1,
  );
}

async function expectInnerScroller(
  page: Page,
  scroller: Locator,
  axis: 'x' | 'y',
  label: string,
) {
  const initial = await scroller.evaluate((element, axis) => {
    const style = getComputedStyle(element);
    const max =
      axis === 'x'
        ? element.scrollWidth - element.clientWidth
        : element.scrollHeight - element.clientHeight;
    return {
      overflow: axis === 'x' ? style.overflowX : style.overflowY,
      overscrollX: style.overscrollBehaviorX,
      overscrollY: style.overscrollBehaviorY,
      max,
    };
  }, axis);
  expect(initial.overflow, `${label}: overflow-${axis}`).toBe('auto');
  expect(initial.overscrollX, `${label}: x overscroll contains`).toBe('contain');
  expect(initial.overscrollY, `${label}: y overscroll contains`).toBe('contain');
  expect(initial.max, `${label}: has inner overflow`).toBeGreaterThan(0);

  const moved = await scroller.evaluate((element, axis) => {
    if (axis === 'x') element.scrollTo(180, 0);
    else element.scrollTo(0, 180);
    return axis === 'x' ? element.scrollLeft : element.scrollTop;
  }, axis);
  expect(moved, `${label}: inner scroller moves`).toBeGreaterThan(0);

  // Start at the inner top/left, then wheel further that way. The inner
  // scroller must stay put and the page must stay fixed.
  await scroller.evaluate((element) => element.scrollTo(0, 0));
  await scroller.scrollIntoViewIfNeeded();
  const box = await scroller.boundingBox();
  expect(box, `${label}: has a box`).not.toBeNull();
  await page.mouse.move(
    box!.x + Math.min(box!.width / 2, 240),
    box!.y + Math.min(box!.height / 2, 240),
  );
  if (axis === 'x') await page.mouse.wheel(-320, 0);
  else await page.mouse.wheel(0, -520);
  await page.waitForTimeout(120);

  const after = await scroller.evaluate((element, axis) => {
    const style = getComputedStyle(element);
    return {
      position: axis === 'x' ? element.scrollLeft : element.scrollTop,
      overscrollX: style.overscrollBehaviorX,
      overscrollY: style.overscrollBehaviorY,
    };
  }, axis);
  expect(after.position, `${label}: inner scroller stops at its edge`).toBe(0);
  expect(after.overscrollX).toBe('contain');
  expect(after.overscrollY).toBe('contain');
  await expectPageAtViewportTop(page, `${label} at inner edge`);
}

test('overscroll is locked on the page and contained in every inner region at desktop and phone sizes', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console.error: ${message.text()}`);
  });
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));

  for (const viewport of VIEWPORTS) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    for (const view of VIEWS) {
      const label = `${viewport.name} ${view.name}`;
      await page.goto(view.hash);
      await page.locator(view.ready).first().waitFor();
      await page.waitForTimeout(450);

      const styles = await page.evaluate(() => {
        const root = document.documentElement;
        const body = document.body;
        const rootStyle = getComputedStyle(root);
        const bodyStyle = getComputedStyle(body);
        const scrollers = Array.from(
          document.querySelectorAll<HTMLElement>('.kando-scroll, .board-scroll'),
        )
          .filter((element) => element.getClientRects().length > 0)
          .map((element) => {
            const style = getComputedStyle(element);
            return {
              className: element.className,
              overscrollX: style.overscrollBehaviorX,
              overscrollY: style.overscrollBehaviorY,
            };
          });
        return {
          htmlOverscrollY: rootStyle.overscrollBehaviorY,
          bodyOverscrollY: bodyStyle.overscrollBehaviorY,
          scrollers,
        };
      });

      expect(styles.htmlOverscrollY, `${label}: html overscroll-y`).toBe('none');
      expect(styles.bodyOverscrollY, `${label}: body overscroll-y`).toBe('none');
      expect(styles.scrollers.length, `${label}: has a visible scroll region`).toBeGreaterThan(0);
      for (const scroller of styles.scrollers) {
        expect(scroller.overscrollX, `${label}: x overscroll for ${scroller.className}`).toBe(
          'contain',
        );
        expect(scroller.overscrollY, `${label}: y overscroll for ${scroller.className}`).toBe(
          'contain',
        );
      }

      await expectPageAtViewportTop(page, label);

      // Extra upward wheel at the very top must not pull the page past its edge.
      const box = await page.locator(view.scroller).first().boundingBox();
      expect(box, `${label}: scroller has a box`).not.toBeNull();
      await page.mouse.move(
        box!.x + Math.min(box!.width / 2, 320),
        box!.y + Math.min(box!.height / 2, 320),
      );
      await page.mouse.wheel(0, -700);
      await page.waitForTimeout(120);
      await expectPageAtViewportTop(page, `${label} after top overscroll`);
    }
  }

  // Dialog scroll regions use the same contained overscroll.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#/board/board-product-launch');
  await page.locator('[data-list-id]').first().waitFor();
  await page.waitForTimeout(450);
  await page.keyboard.press('?');
  const dialog = page.getByRole('dialog', { name: 'Shortcut sheet' });
  await expect(dialog).toBeVisible();
  const dialogScroll = dialog.locator('.kando-scroll');
  await expect(dialogScroll).toHaveCount(1);
  const dialogStyles = await dialogScroll.evaluate((element) => {
    const style = getComputedStyle(element);
    return { x: style.overscrollBehaviorX, y: style.overscrollBehaviorY };
  });
  expect(dialogStyles.x).toBe('contain');
  expect(dialogStyles.y).toBe('contain');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  expect(errors).toEqual([]);
});

test('inner panels still scroll at desktop and phone sizes while the page stays fixed', async ({
  page,
}) => {
  test.setTimeout(180_000);

  // Desktop workspace: Inbox, Planner, Board and card lists all scroll inside their panes.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#/board/board-product-launch');
  await page.locator('[data-list-id]').first().waitFor();
  await page.waitForTimeout(500);

  await expectInnerScroller(page, page.getByTestId('inbox-content'), 'y', 'desktop inbox');
  await expectInnerScroller(page, page.getByTestId('planner-pane'), 'y', 'desktop planner');
  await expectInnerScroller(page, page.locator('.board-scroll').first(), 'x', 'desktop board');

  const cardListIndex = await page
    .locator('.kando-card-list')
    .evaluateAll((elements) =>
      elements.findIndex((element) => element.scrollHeight > element.clientHeight + 20),
    );
  expect(cardListIndex, 'desktop board has a scrollable card list').toBeGreaterThanOrEqual(0);
  await expectInnerScroller(
    page,
    page.locator('.kando-card-list').nth(cardListIndex),
    'y',
    'desktop card list',
  );

  // Phone: each single view scrolls inside the app shell while the page stays put.
  for (const view of VIEWS) {
    const label = `phone ${view.name}`;
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(view.hash);
    await page.locator(view.ready).first().waitFor();
    await page.waitForTimeout(450);
    await expectInnerScroller(page, page.locator(view.scroller).first(), 'y', label);
  }
});
