import { test, expect, type Page } from '@playwright/test';
import { goHome, openSettingsFromAvatar, pickWorkspaceMenu } from './helpers';
import { readFileSync } from 'node:fs';

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=',
  'base64',
);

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

async function expectNoPageOverflow(page: Page) {
  const sizes = await page.evaluate(() => ({
    doc: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
    win: window.innerWidth,
  }));
  expect(sizes.doc).toBeLessThanOrEqual(sizes.win + 1);
  expect(sizes.body).toBeLessThanOrEqual(sizes.win + 1);
}

test('templates, views, filters, cover, attachments, members, archive and undo/redo', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await page.goto('/');

  // Templates gallery: 26 ready boards, grouped and searchable by category.
  await page.getByRole('button', { name: 'New from template' }).click();
  const templates = page.getByRole('dialog', { name: 'Start from a ready board' });
  await expect(templates).toBeVisible();
  await expect(templates.getByRole('button', { name: /^Use template:/ })).toHaveCount(26);
  await templates.getByTestId('templates-search').fill('wedding');
  await expect(templates.getByRole('button', { name: /^Use template:/ })).toHaveCount(1);
  await expect(templates.getByTestId('template-card-wedding-planning')).toBeVisible();
  await templates.getByTestId('templates-search').fill('');
  await templates.getByTestId('template-category-personal').click();
  await expect(templates.getByRole('button', { name: /^Use template:/ })).toHaveCount(7);
  await templates.getByTestId('template-category-all').click();
  await templates.getByRole('button', { name: 'Use template: Sprint' }).click();
  await expect(page).toHaveURL(/#\/board\//);
  await expect(page.getByRole('button', { name: 'Edit board title' })).toHaveText('Sprint');
  await expect(listByTitle(page, 'Sprint backlog')).toBeVisible();

  // Board views: List, Calendar, then back to Board.
  await page.getByRole('tab', { name: 'List view' }).click();
  await expect(page.getByRole('table')).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Due date' })).toBeVisible();
  await expect(page.getByRole('table')).toContainText('Build the new onboarding flow');
  await page.getByRole('tab', { name: 'Calendar view' }).click();
  await expect(page.getByRole('button', { name: 'Next month' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Build the new onboarding flow/ }).first()).toBeVisible();
  await page.getByRole('tab', { name: 'Board view' }).click();
  await expect(cardByTitle(page, 'Build the new onboarding flow')).toBeVisible();

  // Filters: text filter, active chip, clear all.
  await page.getByRole('button', { name: 'Filter cards' }).click();
  await page.getByLabel('Filter cards by text').fill('onboarding');
  await expect(cardByTitle(page, 'Build the new onboarding flow')).toBeVisible();
  await expect(cardByTitle(page, 'Review the settings page copy')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Remove filter:.*onboarding/ })).toBeVisible();
  await page.getByRole('button', { name: /Clear all/ }).click();
  await expect(cardByTitle(page, 'Review the settings page copy')).toBeVisible();

  // Card detail: cover, attachments, members.
  await page.getByRole('button', { name: 'Open card: Build the new onboarding flow' }).click();
  const dialog = page.getByRole('dialog', { name: 'Card: Build the new onboarding flow' });
  await expect(dialog).toBeVisible();

  await dialog.getByRole('button', { name: 'Cover: Sunrise' }).click();
  await expect(dialog.getByRole('button', { name: 'Cover: Sunrise' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await dialog
    .locator('input[aria-label="Upload cover image"]')
    .setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: PNG_1X1 });
  await expect(dialog.getByRole('img', { name: 'Current card cover' })).toBeVisible();

  await dialog.locator('input[aria-label="Add attachment file"]').setInputFiles([
    { name: 'brief.txt', mimeType: 'text/plain', buffer: Buffer.from('hello kando') },
    { name: 'pixel.png', mimeType: 'image/png', buffer: PNG_1X1 },
  ]);
  const attachments = dialog.getByRole('list', { name: 'Attachments' });
  await expect(attachments).toContainText('brief.txt');
  await expect(attachments).toContainText('pixel.png');
  await expect(dialog.getByRole('link', { name: 'Download brief.txt' })).toBeVisible();
  await expect(dialog.getByRole('img', { name: 'Preview of pixel.png' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Delete attachment brief.txt' }).click();
  await expect(attachments).not.toContainText('brief.txt');

  await expect(dialog.getByRole('button', { name: 'Toggle member You' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await dialog.getByRole('textbox', { name: 'Add member name' }).fill('Teck');
  await dialog.getByRole('button', { name: 'Add & assign' }).click();
  await expect(dialog.getByRole('button', { name: 'Toggle member Teck' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  const front = cardByTitle(page, 'Build the new onboarding flow');
  await expect(front.locator('img').first()).toBeVisible();
  await expect(front.getByRole('img', { name: 'Teck' })).toBeVisible();
  await expect(front.getByRole('img', { name: 'You' })).toBeVisible();
  await expect(front.locator('[title="1 attachment"]')).toBeVisible();

  // Archive and restore a card.
  await page.getByRole('button', { name: 'Card actions for Build the new onboarding flow' }).click();
  await page.getByRole('menuitem', { name: 'Archive card' }).click();
  await expect(cardByTitle(page, 'Build the new onboarding flow')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Archive view' }).click();
  await expect(page.getByRole('heading', { name: 'Archive', exact: true })).toBeVisible();
  await expect(page.getByText('Build the new onboarding flow').first()).toBeVisible();
  await page.getByRole('button', { name: 'Restore' }).click();
  await expect(page.getByText('Nothing archived on this board')).toBeVisible();
  await page.getByRole('tab', { name: 'Board view' }).click();
  await expect(cardByTitle(page, 'Build the new onboarding flow')).toBeVisible();

  // Archive and restore a list.
  await page.getByRole('button', { name: 'List actions for Review' }).click();
  await page.getByRole('menuitem', { name: 'Archive list' }).click();
  await expect(listByTitle(page, 'Review')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Archive view' }).click();
  await expect(page.getByText('Archived lists (1)')).toBeVisible();
  await page.getByRole('button', { name: 'Restore' }).click();
  await expect(page.getByText('Nothing archived on this board')).toBeVisible();
  await page.getByRole('tab', { name: 'Board view' }).click();
  await expect(listByTitle(page, 'Review')).toBeVisible();

  // Undo and redo from the workspace menu and keyboard shortcuts.
  await addCardToList(page, 'In progress', 'Undo me');
  await pickWorkspaceMenu(page, /^Undo:/);
  await expect(cardByTitle(page, 'Undo me')).toHaveCount(0);
  await pickWorkspaceMenu(page, /^Redo:/);
  await expect(cardByTitle(page, 'Undo me')).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(cardByTitle(page, 'Undo me')).toHaveCount(0);
  await page.keyboard.press('Control+Shift+z');
  await expect(cardByTitle(page, 'Undo me')).toBeVisible();

  // Command palette: theme toggle and Escape.
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await expect(palette).toBeVisible();
  await palette.getByRole('textbox', { name: 'Search commands' }).fill('theme');
  await palette.getByRole('option', { name: /Switch to dark theme/ }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.keyboard.press('Control+k');
  await expect(palette).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(palette).toBeHidden();

  // Quick capture with Q.
  await page.keyboard.press('q');
  const capture = page.getByRole('dialog', { name: 'Quick capture' });
  await expect(capture).toBeVisible();
  await capture.getByRole('textbox', { name: 'Card title' }).fill('Captured from shortcut');
  await capture.getByRole('combobox', { name: 'Board', exact: true }).selectOption({ label: 'Sprint' });
  await capture.getByRole('combobox', { name: 'List', exact: true }).selectOption({ label: 'In progress' });
  await capture.getByRole('button', { name: 'Capture card' }).click();
  await expect(capture).toBeHidden();
  await expect(cardByTitle(page, 'Captured from shortcut')).toBeVisible();

  // Inbox and digest: jump to a card.
  await page.getByRole('button', { name: /Open inbox and digest/ }).click();
  const inbox = page.getByRole('dialog', { name: 'Inbox & digest' });
  await expect(inbox).toBeVisible();
  await expect(inbox.getByRole('heading', { name: 'Assigned to you' })).toBeVisible();
  await expect(inbox.getByRole('heading', { name: 'Overdue' })).toBeVisible();
  await expect(inbox.getByRole('heading', { name: 'Due in the next 3 days' })).toBeVisible();
  await inbox.getByRole('button', { name: /Build the new onboarding flow/ }).first().click();
  await expect(inbox).toBeHidden();
  const jumped = page.getByRole('dialog', { name: 'Card: Build the new onboarding flow' });
  await expect(jumped).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(jumped).toBeHidden();

  expect(errors).toEqual([]);
});

test('appearance, board settings, backup export/import, CSV and board archive', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Open board: Product launch' }).click();
  await expect(page.getByRole('button', { name: 'Edit board title' })).toHaveText('Product launch');

  // Board settings: labels and members.
  await page.getByRole('button', { name: 'Board settings' }).click();
  const boardSettings = page.getByRole('dialog', { name: 'Board settings' });
  await expect(boardSettings).toBeVisible();
  await expect(boardSettings.getByRole('textbox', { name: /^Label name:/ })).toHaveCount(8);
  await boardSettings.getByRole('textbox', { name: 'New label name' }).fill('Urgent');
  await boardSettings.getByRole('button', { name: 'Add label' }).click();
  const urgent = boardSettings.getByRole('textbox', { name: 'Label name: Urgent' });
  await expect(urgent).toBeVisible();
  await urgent.fill('Hot');
  await urgent.press('Enter');
  await expect(boardSettings.getByRole('textbox', { name: 'Label name: Hot' })).toBeVisible();
  await boardSettings.getByLabel('Label colour: Hot').fill('#123456');
  await boardSettings.getByRole('button', { name: 'Delete label: Hot' }).click();
  await expect(boardSettings.getByRole('textbox', { name: 'Label name: Hot' })).toHaveCount(0);

  await boardSettings.getByRole('textbox', { name: 'New member name' }).fill('Teck');
  await boardSettings.getByRole('button', { name: 'Add member' }).click();
  await expect(boardSettings.getByRole('textbox', { name: 'Member name: Teck' })).toBeVisible();

  // Deleting a label removes it from cards.
  await boardSettings.getByRole('button', { name: 'Delete label: Coral' }).click();
  await boardSettings.getByRole('button', { name: 'Done' }).click();
  await expect(boardSettings).toBeHidden();
  await page.getByRole('button', { name: 'Open card: Design the onboarding checklist' }).click();
  const cardDialog = page.getByRole('dialog', { name: 'Card: Design the onboarding checklist' });
  await expect(cardDialog.getByRole('button', { name: 'Toggle label Coral' })).toHaveCount(0);
  await expect(cardDialog.getByRole('button', { name: 'Toggle member Teck' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(cardDialog).toBeHidden();

  // Appearance: theme and density persist after reload.
  await openSettingsFromAvatar(page);
  const settings = page.getByRole('dialog', { name: 'Make Kando yours' });
  await settings.getByRole('button', { name: 'Theme: Dark' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await settings.getByRole('button', { name: 'Density: Compact' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-density', 'compact');
  await settings.getByRole('button', { name: 'Cancel' }).click();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('html')).toHaveAttribute('data-density', 'compact');

  // CSV export from the board menu.
  await goHome(page);
  await page.getByRole('button', { name: 'Board actions for Product launch' }).click();
  const [csvDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: 'Export CSV' }).click(),
  ]);
  expect(csvDownload.suggestedFilename()).toMatch(/\.csv$/);
  const csvPath = await csvDownload.path();
  const csv = readFileSync(csvPath!, 'utf8');
  expect(csv).toContain('Title,List,Labels');
  expect(csv).toContain('Refresh the pricing page');

  // JSON export, merge import, then replace import.
  await openSettingsFromAvatar(page);
  const settings2 = page.getByRole('dialog', { name: 'Make Kando yours' });
  const [jsonDownload] = await Promise.all([
    page.waitForEvent('download'),
    settings2.getByRole('button', { name: 'Export JSON' }).click(),
  ]);
  expect(jsonDownload.suggestedFilename()).toMatch(/\.json$/);
  const jsonPath = await jsonDownload.path();
  const backupText = readFileSync(jsonPath!, 'utf8');
  const backup = JSON.parse(backupText);
  expect(backup.version).toBe(5);
  expect(backup.workspaces).toHaveLength(1);
  expect(backup.workspaces[0].name).toBe('My workspace');
  expect(backup.boards).toHaveLength(3);

  await settings2
    .locator('input[aria-label="Choose backup file"]')
    .setInputFiles({ name: 'kando-backup.json', mimeType: 'application/json', buffer: Buffer.from(backupText) });
  await settings2.getByRole('button', { name: 'Import backup' }).click();
  await page
    .getByRole('alertdialog', { name: 'Confirm backup import' })
    .getByRole('button', { name: 'Merge boards' })
    .click();
  await expect(settings2).toBeHidden();
  await expect(page.locator('article')).toHaveCount(6);

  await openSettingsFromAvatar(page);
  const settings3 = page.getByRole('dialog', { name: 'Make Kando yours' });
  await settings3
    .locator('input[aria-label="Choose backup file"]')
    .setInputFiles({ name: 'kando-backup.json', mimeType: 'application/json', buffer: Buffer.from(backupText) });
  await settings3.getByRole('button', { name: 'Replace workspace' }).click();
  await settings3.getByRole('button', { name: 'Import backup' }).click();
  await page
    .getByRole('alertdialog', { name: 'Confirm backup import' })
    .getByRole('button', { name: 'Replace workspace' })
    .click();
  await expect(settings3).toBeHidden();
  await expect(page.locator('article')).toHaveCount(3);

  // Archive a board, restore it, then archive and delete forever.
  await page.getByRole('button', { name: 'Board actions for Reading shelf' }).click();
  await page.getByRole('menuitem', { name: 'Archive board' }).click();
  await expect(page.locator('article')).toHaveCount(2);
  await pickWorkspaceMenu(page, 'Archive');
  const archive = page.getByRole('dialog', { name: 'Archived boards & items' });
  await expect(archive).toContainText('Reading shelf');
  await archive.getByRole('button', { name: 'Restore' }).click();
  await expect(archive).toContainText('No archived boards');
  await archive.getByRole('button', { name: 'Close archive' }).click();
  await expect(page.locator('article')).toHaveCount(3);

  await page.getByRole('button', { name: 'Board actions for Reading shelf' }).click();
  await page.getByRole('menuitem', { name: 'Archive board' }).click();
  await pickWorkspaceMenu(page, 'Archive');
  await archive.getByRole('button', { name: 'Delete forever' }).click();
  const confirm = page.getByRole('dialog', { name: 'Delete this board forever?' });
  await confirm.getByRole('button', { name: 'Delete forever' }).click();
  await expect(archive).toContainText('No archived boards');
  await archive.getByRole('button', { name: 'Close archive' }).click();
  await expect(page.locator('article')).toHaveCount(2);

  expect(errors).toEqual([]);
});

test('shortcuts, command palette, quick capture and inbox digest', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Open board: Product launch' }).click();
  await expect(page.getByRole('button', { name: 'Edit board title' })).toHaveText('Product launch');

  // ? opens the shortcut sheet, Escape closes it.
  await page.keyboard.press('?');
  const shortcuts = page.getByRole('dialog', { name: 'Shortcut sheet' });
  await expect(shortcuts).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(shortcuts).toBeHidden();

  // / focuses search; typing in a field does not fire shortcuts.
  await page.keyboard.press('/');
  const search = page.getByRole('combobox', { name: 'Search cards' });
  await expect(search).toBeFocused();
  await search.press('n');
  await expect(page.getByRole('textbox', { name: 'New card title in Backlog' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Clear search' }).click();
  await page.getByRole('button', { name: 'Board settings' }).focus();

  // N opens the composer in the focused list.
  await page.keyboard.press('n');
  const newCard = page.getByRole('textbox', { name: 'New card title in Backlog' });
  await expect(newCard).toBeVisible();
  await expect(newCard).toBeFocused();
  await newCard.fill('Shortcut card');
  await newCard.press('Enter');
  await expect(cardByTitle(page, 'Shortcut card')).toBeVisible();
  await newCard.press('Escape');

  // L opens the new list composer.
  await page.keyboard.press('l');
  const newList = page.getByRole('textbox', { name: 'New list title' });
  await expect(newList).toBeVisible();
  await newList.fill('Shortcut list');
  await newList.press('Enter');
  await expect(listByTitle(page, 'Shortcut list')).toBeVisible();

  // 1-4 switch board views.
  await page.keyboard.press('2');
  await expect(page.getByRole('tab', { name: 'List view' })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('3');
  await expect(page.getByRole('tab', { name: 'Calendar view' })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('4');
  await expect(page.getByRole('tab', { name: 'Archive view' })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('1');
  await expect(page.getByRole('tab', { name: 'Board view' })).toHaveAttribute('aria-selected', 'true');

  // Command palette: search, theme toggle, Escape.
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await expect(palette).toBeVisible();
  await palette.getByRole('textbox', { name: 'Search commands' }).fill('new board');
  await expect(palette.getByRole('option', { name: /Create a new board/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(palette).toBeHidden();

  await page.keyboard.press('Control+k');
  await palette.getByRole('textbox', { name: 'Search commands' }).fill('theme');
  await palette.getByRole('option', { name: /Switch to dark theme/ }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.keyboard.press('Control+k');
  await palette.getByRole('textbox', { name: 'Search commands' }).fill('light');
  await palette.getByRole('option', { name: /Switch to light theme/ }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

  // Q quick capture to another board.
  await page.keyboard.press('q');
  const capture = page.getByRole('dialog', { name: 'Quick capture' });
  await expect(capture).toBeVisible();
  await capture.getByRole('textbox', { name: 'Card title' }).fill('Quick idea');
  await capture.getByRole('combobox', { name: 'Board', exact: true }).selectOption({ label: 'Studio ops' });
  await capture.getByRole('combobox', { name: 'List', exact: true }).selectOption({ label: 'This week' });
  await capture.getByRole('button', { name: 'Capture card' }).click();
  await expect(capture).toBeHidden();
  await expect(page.getByRole('status', { name: 'Notification' })).toContainText('Captured “Quick idea”');

  await goHome(page);
  await page.getByRole('button', { name: 'Open board: Studio ops' }).click();
  await expect(cardByTitle(page, 'Quick idea')).toBeVisible();

  // Inbox digest jump opens the card.
  await page.getByRole('button', { name: /Open inbox and digest/ }).click();
  const inbox = page.getByRole('dialog', { name: 'Inbox & digest' });
  await expect(inbox).toBeVisible();
  await inbox.getByRole('button', { name: /Send invoices for September/ }).first().click();
  await expect(inbox).toBeHidden();
  const jumped = page.getByRole('dialog', { name: 'Card: Send invoices for September' });
  await expect(jumped).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(jumped).toBeHidden();

  expect(errors).toEqual([]);
});

test('cross-tab sync keeps both tabs live without overwriting newer data', async ({ context }) => {
  const pageA = await context.newPage();
  const pageB = await context.newPage();
  const errorsA = collectErrors(pageA);
  const errorsB = collectErrors(pageB);

  await pageA.goto('/');
  await pageB.goto('/');
  await pageA.getByRole('button', { name: 'Open board: Product launch' }).click();
  await pageB.getByRole('button', { name: 'Open board: Product launch' }).click();
  await expect(pageA.getByRole('button', { name: 'Edit board title' })).toHaveText('Product launch');
  await expect(pageB.getByRole('button', { name: 'Edit board title' })).toHaveText('Product launch');

  await addCardToList(pageA, 'Backlog', 'From tab A');
  await expect(cardByTitle(pageB, 'From tab A')).toBeVisible();

  await addCardToList(pageB, 'Backlog', 'From tab B');
  await expect(cardByTitle(pageA, 'From tab B')).toBeVisible();
  await expect(cardByTitle(pageA, 'From tab A')).toBeVisible();
  await expect(cardByTitle(pageB, 'From tab A')).toBeVisible();

  await pageA.getByRole('button', { name: 'Open card: From tab A' }).click();
  const dialogA = pageA.getByRole('dialog', { name: 'Card: From tab A' });
  await dialogA.getByRole('textbox', { name: 'Card title' }).fill('From tab A renamed');
  await dialogA.getByRole('textbox', { name: 'Card title' }).press('Enter');
  await pageA.keyboard.press('Escape');
  await expect(cardByTitle(pageB, 'From tab A renamed')).toBeVisible();
  await expect(cardByTitle(pageB, 'From tab B')).toBeVisible();

  expect(errorsA).toEqual([]);
  expect(errorsB).toEqual([]);
});

test.describe('phone and tablet layout', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('board, list, calendar and card detail fit 390 and 768 without page overflow', async ({
    page,
  }) => {
    const errors = collectErrors(page);
    await page.goto('/');
    await expectNoPageOverflow(page);
    await page.getByRole('button', { name: 'Open board: Product launch' }).click();
    await expect(cardByTitle(page, 'Refresh the pricing page')).toBeVisible();
    await expectNoPageOverflow(page);

    const chooseView = async (name: string) => {
      await page.getByTestId('mobile-view-button').click();
      await page.getByRole('dialog').getByRole('button', { name, exact: true }).click();
    };

    await chooseView('List');
    await expect(
      page
        .locator('ul[aria-label^="All cards"]')
        .getByRole('button', { name: /Refresh the pricing page/ }),
    ).toBeVisible();
    await expectNoPageOverflow(page);

    await chooseView('Calendar');
    await expect(page.getByRole('button', { name: 'Next month' })).toBeVisible();
    await expectNoPageOverflow(page);

    await chooseView('Board');
    await page.getByRole('button', { name: 'Open card: Refresh the pricing page' }).click();
    const dialog = page.getByRole('dialog', { name: 'Card: Refresh the pricing page' });
    await expect(dialog).toBeVisible();
    const box = await dialog.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeLessThanOrEqual(390);
    expect(box!.height).toBeLessThanOrEqual(844);
    const dialogOverflow = await dialog
      .locator('.kando-scroll')
      .first()
      .evaluate((element) => element.scrollWidth - element.clientWidth);
    expect(dialogOverflow).toBeLessThanOrEqual(1);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    await page.setViewportSize({ width: 768, height: 1024 });
    await expectNoPageOverflow(page);
    await page.getByRole('tab', { name: 'List view' }).click();
    await expect(page.getByRole('table')).toBeVisible();
    await expectNoPageOverflow(page);

    expect(errors).toEqual([]);
  });
});
