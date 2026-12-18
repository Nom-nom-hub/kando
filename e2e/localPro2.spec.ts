import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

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

async function openBoard(page: Page, title: string) {
  await page.getByRole('button', { name: `Open board: ${title}` }).click();
  await expect(page.locator('[data-board-canvas]')).toBeVisible();
}

async function openCard(page: Page, title: string) {
  await cardByTitle(page, title).first().getByRole('button', { name: `Open card: ${title}` }).click();
  const dialog = page
    .getByRole('dialog')
    .filter({ has: page.getByRole('textbox', { name: 'Card title' }) });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function openAutomation(page: Page) {
  await page.getByRole('button', { name: 'Board menu' }).click();
  await page.getByRole('menuitem', { name: 'Automation' }).click();
  const dialog = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: 'Close automation' }) });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function expectNoPageOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

test('automation: create a rule, fire it on a move, read the run log', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await openBoard(page, 'Product launch');

  // Typing in search must not trigger view shortcuts; 5 works outside a text field.
  const search = page.locator('header input[aria-label="Search cards"]:visible');
  await search.click();
  await page.keyboard.type('5');
  await expect(page.getByRole('tab', { name: 'Board view' })).toHaveAttribute('aria-selected', 'true');
  await search.fill('');
  await search.blur();
  await page.keyboard.press('5');
  await expect(page.getByRole('tab', { name: 'Dashboard', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await page.keyboard.press('1');
  await expect(page.getByRole('tab', { name: 'Board view' })).toHaveAttribute('aria-selected', 'true');

  const panel = await openAutomation(page);
  await expect(panel.getByText('No rules run while the app is closed.')).toBeVisible();
  await expect(panel.getByRole('tab', { name: /^Rules \(/ })).toBeVisible();
  await panel.getByRole('button', { name: 'New rule' }).click();

  await panel.getByRole('textbox', { name: 'Rule name' }).fill('QA move rule');
  await panel.getByRole('combobox', { name: 'Trigger', exact: true }).selectOption('card_moved_to_list');
  await panel.getByRole('combobox', { name: 'Trigger list' }).selectOption({ label: 'In progress' });
  await panel.getByRole('button', { name: 'Add condition' }).click();
  await panel.getByRole('combobox', { name: 'Condition 1 type' }).selectOption('in_list');
  await panel.getByRole('combobox', { name: 'Condition 1 list' }).selectOption({ label: 'In progress' });
  await panel.getByRole('combobox', { name: 'Action 1 type' }).selectOption('add_comment');
  await panel
    .getByRole('textbox', { name: 'Action 1 comment' })
    .fill('Moved by QA automation.');
  await panel.getByRole('button', { name: 'Add action' }).click();
  await panel.getByRole('combobox', { name: 'Action 2 type' }).selectOption('set_priority');
  await panel.getByRole('combobox', { name: 'Action 2 priority' }).selectOption('urgent');
  await panel.getByRole('button', { name: 'Save rule' }).click();

  await expect(panel.getByRole('button', { name: 'Edit rule QA move rule' })).toBeVisible();
  await expect(panel.getByRole('switch', { name: 'Enable rule QA move rule' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await panel.getByRole('button', { name: 'Close automation' }).click();
  await expect(panel).toBeHidden();

  // Move "Refresh the pricing page" from Backlog to In progress.
  await page
    .getByRole('button', { name: 'Card actions for Refresh the pricing page' })
    .click();
  await page.getByRole('menuitem', { name: 'Move right' }).click();

  const cardDialog = await openCard(page, 'Refresh the pricing page');
  await expect(cardDialog.getByText('Moved by QA automation.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(cardDialog).toBeHidden();

  const logPanel = await openAutomation(page);
  await expect(logPanel.getByText(/runs? in the last 24 hours/).first()).toBeVisible();
  await logPanel.getByRole('tab', { name: /^Run log/ }).click();
  const logList = logPanel.getByRole('list', { name: 'Automation run log' });
  const firstRun = logList.getByRole('listitem').first();
  await expect(firstRun).toContainText('QA move rule');
  await expect(firstRun).toContainText('Refresh the pricing page');
  await expect(firstRun).toContainText('a card moves to “In progress”');
  await expect(firstRun).toContainText('Added a comment');
  await expect(firstRun).toContainText('Set priority to Urgent');
  await expect(firstRun).toContainText('OK');
  await expect(logPanel.getByRole('button', { name: 'Clear automation log' })).toBeVisible();

  await logPanel.getByRole('tab', { name: /^Rules \(/ }).click();
  await expect(
    logPanel
      .getByRole('button', { name: 'Edit rule QA move rule' })
      .locator('xpath=ancestor::li[1]'),
  ).toContainText(/1 runs? in the last 24 hours/);

  expect(errors).toEqual([]);
});

test('automation: add a template rule, undo and redo it, then fire it on assignment', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await openBoard(page, 'Product launch');

  const panel = await openAutomation(page);
  await expect(panel.getByRole('button', { name: /^Add template / })).toHaveCount(6);
  const templateButton = panel.getByRole('button', {
    name: 'Add template Assigned to someone: add comment',
  });
  await templateButton.click();
  await expect(
    panel.getByRole('button', { name: 'Edit rule Assigned to someone: add comment' }),
  ).toBeVisible();
  await expect(templateButton).toBeDisabled();

  // Undo and redo cover the template rule addition.
  await page.keyboard.press('Control+z');
  await expect(
    panel.getByRole('button', { name: 'Edit rule Assigned to someone: add comment' }),
  ).toHaveCount(0);
  await page.keyboard.press('Control+Shift+z');
  await expect(
    panel.getByRole('button', { name: 'Edit rule Assigned to someone: add comment' }),
  ).toBeVisible();
  await panel.getByRole('button', { name: 'Close automation' }).click();
  await expect(panel).toBeHidden();

  // Assigning Mira triggers the template rule and adds its comment.
  const dialog = await openCard(page, 'Write release notes for v2.4');
  await dialog.getByRole('button', { name: 'Toggle member Mira' }).click();
  await expect(dialog.getByText(/Assigned — please review/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  const logPanel = await openAutomation(page);
  await logPanel.getByRole('tab', { name: /^Run log/ }).click();
  const firstRun = logPanel
    .getByRole('list', { name: 'Automation run log' })
    .getByRole('listitem')
    .first();
  await expect(firstRun).toContainText('Assigned to someone: add comment');
  await expect(firstRun).toContainText('Write release notes for v2.4');
  await expect(firstRun).toContainText('a member is assigned');
  await expect(firstRun).toContainText('Added a comment');
  await expect(firstRun).toContainText('OK');

  expect(errors).toEqual([]);
});

test('dashboard view shows stats, charts with text alternatives and recent activity', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await openBoard(page, 'Product launch');
  await page.getByRole('tab', { name: 'Dashboard', exact: true }).click();

  const dashboard = page.getByTestId('board-dashboard');
  await expect(dashboard).toBeVisible();
  await expect(page.getByTestId('dashboard-stat-total')).toContainText('12');
  await expect(page.getByTestId('dashboard-stat-completed')).toContainText('3');
  await expect(page.getByTestId('dashboard-stat-overdue')).toContainText('1');
  await expect(page.getByTestId('dashboard-stat-completion')).toContainText('25%');
  await expect(page.getByTestId('dashboard-summary')).toContainText(/12 cards/i);

  await expect(page.getByTestId('dashboard-chart-lists')).toHaveAttribute(
    'aria-label',
    /Bar chart of cards per list/,
  );
  await expect(page.getByTestId('dashboard-chart-members')).toHaveAttribute(
    'aria-label',
    /Stacked bar chart of workload per member/,
  );
  await expect(page.getByTestId('dashboard-chart-priority')).toBeVisible();
  await expect(page.getByTestId('dashboard-chart-labels')).toHaveAttribute(
    'aria-label',
    /Bar chart of cards per label/,
  );
  await expect(page.getByTestId('dashboard-custom-fields')).toBeVisible();
  const activity = page.getByTestId('dashboard-activity');
  await expect(activity).toBeVisible();
  await expect(activity.getByRole('list', { name: 'Recent board activity' })).toBeVisible();

  await page.getByRole('tab', { name: 'Board view' }).click();
  await expect(page.getByTestId('board-dashboard')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('timeline view shows bars, due-only markers, dependency arrows, undated cards and zoom', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await openBoard(page, 'Product launch');
  await page.keyboard.press('6');

  await expect(page.getByRole('tab', { name: 'Timeline view' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByTestId('timeline-view')).toBeVisible();
  const chart = page.getByRole('region', { name: 'Timeline chart, scroll horizontally' });
  await expect(chart).toBeVisible();
  await expect(page.locator('[data-testid="timeline-bar"]').first()).toBeVisible();
  expect(await page.locator('[data-testid="timeline-bar"][data-marker="true"]').count()).toBeGreaterThan(0);
  expect(await page.locator('[data-testid="timeline-link"]').count()).toBeGreaterThan(0);
  await expect(page.getByText('Today', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('region', { name: 'Cards with no dates' })).toContainText(
    'Press kit illustrations',
  );

  const quarter = page.getByRole('button', { name: 'Quarter zoom' });
  await quarter.click();
  await expect(quarter).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Month zoom' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await expect(page.getByTestId('timeline-view')).toContainText('Quarter');

  await chart.getByRole('button', { name: 'Open card Write release notes for v2.4' }).last().click();
  const dialog = page
    .getByRole('dialog')
    .filter({ has: page.getByRole('textbox', { name: 'Card title' }) });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
});

test('reports page changes range, filters by board, jumps to overdue card, exports CSV and prints', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await openBoard(page, 'Product launch');
  await page.getByRole('button', { name: 'Open reports' }).click();

  await expect(page).toHaveURL(/#\/reports/);
  await expect(page.getByRole('heading', { name: 'Reports', level: 1 })).toBeVisible();
  const range = page.getByRole('combobox', { name: 'Date range' });
  const board = page.getByRole('combobox', { name: 'Board' });
  await expect(range).toHaveValue('30');
  await expect(page.getByRole('img', { name: /^Weekly trend:/ })).toBeVisible();
  await expect(page.getByRole('img', { name: /^Burndown for the last 14 days/ })).toBeVisible();
  await expect(page.getByText(/computed/i).first()).toBeVisible();

  const trendRows = page
    .locator('table')
    .filter({ has: page.locator('caption', { hasText: 'Weekly trend table' }) })
    .locator('tbody tr');
  await range.selectOption('7');
  await expect(range).toHaveValue('7');
  const rows7 = await trendRows.count();
  expect(rows7).toBeGreaterThan(0);
  await range.selectOption('90');
  await expect(range).toHaveValue('90');
  expect(await trendRows.count()).toBeGreaterThan(rows7);

  await board.selectOption({ label: 'Product launch' });
  await expect(board).toHaveValue('board-product-launch');
  await expect(page.getByRole('heading', { name: 'Current overdue cards' })).toBeVisible();

  // Jump from the overdue list to the card.
  await page.getByRole('button', { name: 'Finalise launch-day email' }).click();
  const cardDialog = page
    .getByRole('dialog')
    .filter({ has: page.getByRole('textbox', { name: 'Card title' }) });
  await expect(cardDialog).toBeVisible();
  await expect(cardDialog.getByRole('textbox', { name: 'Card title' })).toHaveValue(
    'Finalise launch-day email',
  );
  await page.keyboard.press('Escape');
  await expect(cardDialog).toBeHidden();
  await page.getByRole('button', { name: 'Open reports' }).click();
  await expect(page.getByRole('heading', { name: 'Reports', level: 1 })).toBeVisible();
  await board.selectOption({ label: 'Product launch' });
  await range.selectOption('0');
  await expect(range).toHaveValue('0');

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export CSV' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.csv$/);
  const csvPath = await download.path();
  const csv = readFileSync(csvPath!, 'utf8');
  expect(csv).toContain('Weekly trend');
  expect(csv).toContain('Completion by board');
  expect(csv).toContain('Product launch');
  expect(csv).toContain('Burndown');

  await page.evaluate(() => {
    (window as unknown as { __kandoPrinted?: boolean }).__kandoPrinted = false;
    window.print = () => {
      (window as unknown as { __kandoPrinted?: boolean }).__kandoPrinted = true;
    };
  });
  await page.getByRole('button', { name: 'Print / Save as PDF' }).click();
  expect(
    await page.evaluate(
      () => (window as unknown as { __kandoPrinted?: boolean }).__kandoPrinted ?? false,
    ),
  ).toBe(true);

  // Board filter narrows the report to one board.
  await board.selectOption({ label: 'Studio ops' });
  await expect(board).toHaveValue('board-studio-ops');
  await expect(page.getByRole('img', { name: /^Weekly trend:/ })).toBeVisible();
  expect(errors).toEqual([]);
});

test('card history lists versions, views one in full, restores it and undo works', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await openBoard(page, 'Product launch');
  const dialog = await openCard(page, 'Design the onboarding checklist');

  const history = dialog.getByRole('region', { name: 'History' });
  await expect(history).toBeVisible();
  const versions = history.getByRole('list', { name: 'Earlier versions of this card' });
  const items = versions.getByRole('listitem');
  await expect(items).toHaveCount(2);
  await expect(history.getByText(/Up to 20 versions are kept/)).toBeVisible();

  await history.getByRole('button', { name: /^View version from / }).first().click();
  await expect(history.getByText('Saved title', { exact: true })).toBeVisible();
  await expect(history.getByText('Saved description', { exact: true })).toBeVisible();
  await expect(history.getByText('A first-week path for new workspace owners').first()).toBeVisible();

  // Editing the title saves the old text as a new version.
  const titleInput = dialog.getByRole('textbox', { name: 'Card title' });
  await titleInput.fill('Design onboarding checklist v2');
  await titleInput.press('Enter');
  await expect(items).toHaveCount(3);

  await history.getByRole('button', { name: /^Restore version from / }).first().click();
  await expect(titleInput).toHaveValue('Design the onboarding checklist');
  await expect(items).toHaveCount(4);

  await page.keyboard.press('Control+z');
  await expect(titleInput).toHaveValue('Design onboarding checklist v2');
  await page.keyboard.press('Control+Shift+z');
  await expect(titleInput).toHaveValue('Design the onboarding checklist');
  expect(errors).toEqual([]);
});

test('workspace activity lists events across boards, filters and jumps to a card', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Open workspace activity' }).click();

  await expect(page).toHaveURL(/#\/activity/);
  await expect(page.getByRole('heading', { name: 'Activity', level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open card Beta feedback round-up' }).first()).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Open card Update the project handover template' }).first(),
  ).toBeVisible();

  const boardFilter = page.getByRole('combobox', { name: 'Filter by board' });
  const memberFilter = page.getByRole('combobox', { name: 'Filter by member' });
  await boardFilter.selectOption({ label: 'Product launch' });
  await expect(boardFilter).toHaveValue('board-product-launch');
  await expect(
    page.getByRole('button', { name: 'Open card Update the project handover template' }),
  ).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Open card Run launch retro' }).first()).toBeVisible();

  await memberFilter.selectOption({ label: 'Mira' });
  await expect(memberFilter).toHaveValue('Mira');
  await expect(page.getByRole('button', { name: 'Open card Run launch retro' }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open card Beta feedback round-up' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Clear filters' })).toBeVisible();

  await page.getByRole('button', { name: 'Open card Run launch retro' }).first().click();
  const dialog = page
    .getByRole('dialog')
    .filter({ has: page.getByRole('textbox', { name: 'Card title' }) });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('textbox', { name: 'Card title' })).toHaveValue('Run launch retro');
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Open workspace activity' }).click();
  await expect(page.getByRole('heading', { name: 'Activity', level: 1 })).toBeVisible();
  await expect(boardFilter).toHaveValue('all');
  await expect(memberFilter).toHaveValue('all');
  expect(errors).toEqual([]);
});

test('command palette opens automation, dashboard, timeline, reports and workspace activity', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await openBoard(page, 'Product launch');

  const openPalette = async (query: string, option: RegExp) => {
    await page.keyboard.press('Control+k');
    const input = page.getByRole('textbox', { name: 'Search commands' });
    await expect(input).toBeVisible();
    await input.fill(query);
    await page.getByRole('option', { name: option }).first().click();
  };

  await openPalette('automation', /Open automation/);
  const panel = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: 'Close automation' }) });
  await expect(panel).toBeVisible();
  await panel.getByRole('button', { name: 'Close automation' }).click();
  await expect(panel).toBeHidden();

  await openPalette('dashboard', /Switch to Dashboard view/);
  await expect(page.getByRole('tab', { name: 'Dashboard', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );

  await openPalette('timeline', /Switch to Timeline view/);
  await expect(page.getByRole('tab', { name: 'Timeline view' })).toHaveAttribute(
    'aria-selected',
    'true',
  );

  await openPalette('reports', /Open reports/);
  await expect(page.getByRole('heading', { name: 'Reports', level: 1 })).toBeVisible();

  await openPalette('workspace activity', /Open workspace activity/);
  await expect(page.getByRole('heading', { name: 'Activity', level: 1 })).toBeVisible();
  expect(errors).toEqual([]);
});

test.describe('new views on phone and tablet', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('dashboard, timeline, automation, reports and activity fit 390 and 768', async ({ page }) => {
    test.setTimeout(120_000);
    const errors = collectErrors(page);
    await page.goto('/');
    await expectNoPageOverflow(page);
    await openBoard(page, 'Product launch');
    await expectNoPageOverflow(page);

    const chooseView = async (name: string) => {
      await page.getByTestId('mobile-view-button').click();
      await page.getByRole('dialog').getByRole('button', { name, exact: true }).click();
    };

    await chooseView('Dashboard');
    await expect(page.getByTestId('board-dashboard')).toBeVisible();
    await expectNoPageOverflow(page);
    await expect(page.getByTestId('dashboard-stat-completion')).toBeVisible();

    await chooseView('Timeline');
    const chart = page.getByRole('region', { name: 'Timeline chart, scroll horizontally' });
    await expect(chart).toBeVisible();
    await expectNoPageOverflow(page);
    const chartOverflow = await chart.evaluate((element) => element.scrollWidth - element.clientWidth);
    expect(chartOverflow).toBeGreaterThan(0);

    const panel = await openAutomation(page);
    const box = await panel.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeLessThanOrEqual(390);
    expect(box!.height).toBeLessThanOrEqual(844);
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();

    await page.locator('header').getByRole('button', { name: 'Workspace menu' }).click();
    await page.getByRole('menuitem', { name: 'Reports', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Reports', level: 1 })).toBeVisible();
    await expectNoPageOverflow(page);

    await page.locator('header').getByRole('button', { name: 'Workspace menu' }).click();
    await page.getByRole('menuitem', { name: 'Activity', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Activity', level: 1 })).toBeVisible();
    await expectNoPageOverflow(page);

    await page.setViewportSize({ width: 768, height: 1024 });
    await expectNoPageOverflow(page);
    await page.locator('header').getByRole('button', { name: 'Workspace menu' }).click();
    await page.getByRole('menuitem', { name: 'Reports', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Reports', level: 1 })).toBeVisible();
    await expectNoPageOverflow(page);

    expect(errors).toEqual([]);
  });
});
