import { test, expect, type Page } from '@playwright/test';

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console.error: ${message.text()}`);
  });
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  return errors;
}

async function openBoard(page: Page) {
  await page.goto('/#/board/board-product-launch');
  await page.locator('[data-list-id]').first().waitFor();
  await page.waitForTimeout(450);
}

async function expectPaneButtons(
  page: Page,
  expected: Record<'inbox' | 'planner' | 'board', boolean>,
) {
  for (const pane of ['inbox', 'planner', 'board'] as const) {
    const button = page.getByTestId(`pane-toggle-${pane}`);
    const open = expected[pane];
    await expect(button, `${pane} pressed`).toHaveAttribute('aria-pressed', open ? 'true' : 'false');
    const className = (await button.getAttribute('class')) ?? '';
    if (open) {
      expect(className, `${pane} uses the colored pill style`).toContain('bg-ink');
      expect(className, `${pane} uses the colored pill style`).toContain('text-paper');
      // The pill color transitions for 200ms after a view change.
      await expect
        .poll(
          () =>
            button.evaluate((element) => {
              const style = getComputedStyle(element);
              return { background: style.backgroundColor, color: style.color };
            }),
          { message: `${pane} final colors` },
        )
        .toEqual({ background: 'rgb(28, 35, 31)', color: 'rgb(250, 248, 243)' });
    } else {
      expect(className, `${pane} is not colored`).not.toContain('bg-ink');
      expect(className, `${pane} is not colored`).not.toContain('text-paper');
    }
  }
}

async function expectMobileNavActive(
  page: Page,
  active: 'inbox' | 'planner' | 'board' | 'home',
) {
  const nav = page.getByTestId('mobile-bottom-nav');
  await expect(nav).toBeVisible();
  for (const [label, pane] of [
    ['Inbox', 'inbox'],
    ['Planner', 'planner'],
    ['Board', 'board'],
    ['Home', 'home'],
  ] as const) {
    const button = nav.getByRole('button', { name: label, exact: true });
    const className = (await button.getAttribute('class')) ?? '';
    if (pane === active) {
      await expect(button, `${label} current`).toHaveAttribute('aria-current', 'page');
      expect(className, `${label} active style`).toContain('bg-ember-soft');
      expect(className, `${label} active style`).toContain('text-ember-strong');
    } else {
      await expect(button, `${label} not current`).not.toHaveAttribute('aria-current', 'page');
      expect(className, `${label} inactive style`).not.toContain('bg-ember-soft');
    }
  }
}

test('pane pills stay colored for every visible pane at wide, tablet and phone widths', async ({
  page,
}) => {
  test.setTimeout(150_000);
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openBoard(page);
  const workspace = page.getByTestId('workspace-panes');
  const bar = page.getByTestId('workspace-bar');

  // Wide side-by-side layout: every open pane keeps its colored pill.
  await expectPaneButtons(page, { inbox: true, planner: true, board: true });
  await page.getByTestId('inbox-pane').getByRole('heading', { name: 'Inbox', exact: true }).click();
  await expect(workspace).toHaveAttribute('data-active-pane', 'inbox');
  await expectPaneButtons(page, { inbox: true, planner: true, board: true });

  // Hiding Planner removes its color while Inbox and Board stay colored.
  await page.getByTestId('pane-toggle-planner').click();
  await page.waitForTimeout(350);
  await expect(page.getByTestId('planner-pane')).toHaveCount(0);
  await expectPaneButtons(page, { inbox: true, planner: false, board: true });
  await page.getByTestId('pane-toggle-planner').click();
  await page.waitForTimeout(350);
  await expect(page.getByTestId('planner-pane')).toBeVisible();
  await expectPaneButtons(page, { inbox: true, planner: true, board: true });

  // 1024px still shows all three panes side by side, so all three stay colored.
  await page.setViewportSize({ width: 1024, height: 800 });
  await page.waitForTimeout(350);
  await expect(workspace).toBeVisible();
  await expectPaneButtons(page, { inbox: true, planner: true, board: true });

  // 1000px replaces the panes with one full view: only the visible view is colored.
  await page.setViewportSize({ width: 1000, height: 800 });
  await page.waitForTimeout(350);
  await expect(workspace).toHaveCount(0);
  await expect(bar).toBeVisible();
  await expectPaneButtons(page, { inbox: false, planner: false, board: true });

  await page.getByTestId('pane-toggle-inbox').click();
  await expect(page).toHaveURL(/#\/inbox/);
  await expect(page.getByTestId('inbox-view')).toBeVisible();
  await expectPaneButtons(page, { inbox: true, planner: false, board: false });

  await page.getByTestId('pane-toggle-planner').click();
  await expect(page).toHaveURL(/#\/planner/);
  await expect(page.getByTestId('planner-view')).toBeVisible();
  await expectPaneButtons(page, { inbox: false, planner: true, board: false });

  await page.getByTestId('pane-toggle-board').click();
  await expect(page).toHaveURL(/#\/board\//);
  await expect(page.locator('[data-board-canvas]')).toBeVisible();
  await expectPaneButtons(page, { inbox: false, planner: false, board: true });

  // 768px uses the same single-view tabs and hides the phone bottom bar.
  await page.setViewportSize({ width: 768, height: 800 });
  await page.waitForTimeout(350);
  await expect(workspace).toHaveCount(0);
  await expect(bar).toBeVisible();
  await expect(page.getByTestId('mobile-bottom-nav')).toBeHidden();
  await expectPaneButtons(page, { inbox: false, planner: false, board: true });
  await page.getByTestId('pane-toggle-inbox').click();
  await expect(page).toHaveURL(/#\/inbox/);
  await expect(page.getByTestId('inbox-view')).toBeVisible();
  await expectPaneButtons(page, { inbox: true, planner: false, board: false });
  await page.getByTestId('pane-toggle-board').click();
  await expect(page.locator('[data-board-canvas]')).toBeVisible();
  await expectPaneButtons(page, { inbox: false, planner: false, board: true });

  // Phone bottom nav follows the same visible-view state.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(350);
  await expect(bar).toHaveCount(0);
  await expectMobileNavActive(page, 'board');

  const mobileNav = page.getByTestId('mobile-bottom-nav');
  await mobileNav.getByRole('button', { name: 'Inbox', exact: true }).click();
  await expect(page).toHaveURL(/#\/inbox/);
  await expect(page.getByTestId('inbox-view')).toBeVisible();
  await expectMobileNavActive(page, 'inbox');

  await mobileNav.getByRole('button', { name: 'Planner', exact: true }).click();
  await expect(page).toHaveURL(/#\/planner/);
  await expect(page.getByTestId('planner-view')).toBeVisible();
  await expectMobileNavActive(page, 'planner');

  await mobileNav.getByRole('button', { name: 'Board', exact: true }).click();
  await expect(page).toHaveURL(/#\/board\//);
  await expect(page.locator('[data-board-canvas]')).toBeVisible();
  await expectMobileNavActive(page, 'board');

  expect(errors).toEqual([]);
});
