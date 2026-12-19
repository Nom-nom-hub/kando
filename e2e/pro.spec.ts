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

async function openBoard(page: Page, title: string) {
  await page.getByRole('button', { name: `Open board: ${title}` }).click();
  await expect(page.getByRole('button', { name: 'Open profile menu. Local profile: You' })).toBeVisible();
}

async function openCard(page: Page, title: string, which: 'first' | 'last' = 'first') {
  const card = which === 'first' ? cardByTitle(page, title).first() : cardByTitle(page, title).last();
  await card.getByRole('button', { name: `Open card: ${title}` }).click();
  const dialog = page.getByRole('dialog', { name: `Card: ${title}` });
  await expect(dialog).toBeVisible();
  return dialog;
}

test('workspace switcher, collections, recent boards and My cards jump', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.goto('/');

  // Collections group boards on the workspace home and can collapse.
  const productSection = page.getByRole('region', { name: 'Collection: Product' });
  await expect(productSection).toBeVisible();
  await expect(page.getByRole('region', { name: 'Collection: Studio' })).toBeVisible();
  await expect(productSection.getByRole('button', { name: `Open board: Product launch` })).toBeVisible();
  await productSection.getByRole('button', { name: /Product/ }).first().click();
  await expect(productSection.getByRole('button', { name: `Open board: Product launch` })).toHaveCount(0);
  await productSection.getByRole('button', { name: /Product/ }).first().click();
  await expect(productSection.getByRole('button', { name: `Open board: Product launch` })).toBeVisible();

  const groupToggle = page.getByRole('group', { name: 'Group boards' });
  await groupToggle.getByRole('button', { name: 'All boards' }).click();
  await expect(page.getByRole('region', { name: 'Collection: Product' })).toHaveCount(0);
  await groupToggle.getByRole('button', { name: 'By collection' }).click();
  await expect(page.getByRole('region', { name: 'Collection: Product' })).toBeVisible();

  // Viewing a board records it under Recently viewed boards.
  await openBoard(page, 'Product launch');
  await goHome(page);
  await expect(page.getByRole('heading', { name: 'Recently viewed boards' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open recent board: Product launch' })).toBeVisible();

  // Create a workspace from the header switcher; it starts empty.
  await page.getByRole('button', { name: 'Switch workspace: My workspace' }).click();
  await page.getByRole('menuitem', { name: 'New workspace' }).click();
  const wsDialog = page.getByRole('dialog', { name: 'Workspace settings' });
  await expect(wsDialog).toBeVisible();
  await wsDialog.getByRole('textbox', { name: 'New workspace name' }).fill('Client work');
  await wsDialog.getByRole('button', { name: 'Create workspace' }).click();
  await wsDialog.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('button', { name: 'Switch workspace: Client work' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'A clear desk starts here.' })).toBeVisible();

  // Switch back to My workspace; boards return.
  await page.getByRole('button', { name: 'Switch workspace: Client work' }).click();
  await page.getByRole('menuitem', { name: 'My workspace' }).click();
  await expect(page.getByRole('button', { name: 'Open board: Product launch' })).toBeVisible();

  // Workspace settings: add a member, add and delete a collection.
  await pickWorkspaceMenu(page, 'Workspace settings');
  const settings = page.getByRole('dialog', { name: 'Workspace settings' });
  await settings.getByRole('textbox', { name: 'New workspace member name' }).fill('Alex');
  await settings.getByRole('combobox', { name: 'New workspace member role' }).selectOption('Member');
  await settings.getByRole('button', { name: 'Add member' }).click();
  await expect(settings.getByRole('textbox', { name: 'Workspace member name: Alex' })).toBeVisible();
  await settings.getByRole('textbox', { name: 'New collection name' }).fill('Archive 2027');
  await settings.getByRole('button', { name: 'Add collection' }).click();
  await expect(settings.getByRole('textbox', { name: 'Collection name: Archive 2027' })).toBeVisible();
  await settings.getByRole('button', { name: 'Delete collection: Archive 2027' }).click();
  await expect(settings.getByRole('textbox', { name: 'Collection name: Archive 2027' })).toHaveCount(0);
  await settings.getByRole('button', { name: 'Done' }).click();

  // My cards opens the workspace page and jumps straight to the card on its board.
  await pickWorkspaceMenu(page, 'My cards');
  await expect(page.getByRole('heading', { name: 'My cards' })).toBeVisible();
  const jump = page.getByRole('button', { name: 'Open card: Design the onboarding checklist' }).first();
  await expect(jump).toBeVisible();
  await jump.click();
  await expect(page.getByRole('dialog', { name: 'Card: Design the onboarding checklist' })).toBeVisible();
  await expect(page).toHaveURL(/#\/board\//);
  await page.getByRole('button', { name: 'Close card' }).click();

  expect(errors).toEqual([]);
});

test('adds a custom field, sets its value in card detail and filters by it', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await openBoard(page, 'Product launch');

  await page.getByRole('button', { name: 'Board settings' }).click();
  const settings = page.getByRole('dialog', { name: 'Board settings' });
  await settings.getByRole('textbox', { name: 'New field name' }).fill('Budget');
  await settings.getByRole('combobox', { name: 'New field type' }).selectOption('number');
  await settings.getByRole('button', { name: 'Add field' }).click();
  await expect(settings.getByRole('textbox', { name: 'Custom field name: Budget' })).toBeVisible();

  // Deleting a field asks for confirmation and removes it.
  await settings.getByRole('button', { name: 'Delete custom field Ready for review' }).click();
  await page.getByRole('button', { name: 'Delete field' }).click();
  await expect(settings.getByRole('textbox', { name: 'Custom field name: Ready for review' })).toHaveCount(0);
  await settings.getByRole('button', { name: 'Done' }).click();

  const dialog = await openCard(page, 'Refresh the pricing page');
  const budget = dialog.getByRole('spinbutton', { name: 'Budget' });
  await budget.fill('1200');
  await budget.press('Enter');
  await page.getByRole('button', { name: 'Close card' }).click();
  // Custom field values stay in card detail and views, not as card-front badges.
  await expect(cardByTitle(page, 'Refresh the pricing page')).not.toContainText('Budget:');

  // Filter through the Fields panel.
  await page.getByRole('button', { name: 'Filter cards' }).click();
  await page.getByRole('button', { name: /^Fields/ }).click();
  await page.getByLabel('Filter by Budget').fill('1200');
  await expect(cardByTitle(page, 'Refresh the pricing page')).toBeVisible();
  await expect(cardByTitle(page, 'Draft customer interview guide')).toHaveCount(0);
  await page.getByRole('button', { name: /Clear all/ }).click();
  await expect(cardByTitle(page, 'Draft customer interview guide')).toBeVisible();

  // Priority filter.
  await page.getByRole('button', { name: 'Filter cards' }).click();
  await page.getByRole('combobox', { name: 'Filter by priority' }).selectOption('high');
  await expect(cardByTitle(page, 'Refresh the pricing page')).toBeVisible();
  await expect(cardByTitle(page, 'Draft customer interview guide')).toHaveCount(0);
  await page.getByRole('button', { name: /Clear all/ }).click();

  expect(errors).toEqual([]);
});

test('saves a template, creates a card from it and spawns the next recurring copy', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await openBoard(page, 'Product launch');

  const dialog = await openCard(page, 'Refresh the pricing page');
  await dialog.getByRole('button', { name: 'Save as template' }).click();
  await page.getByRole('button', { name: 'Close card' }).click();

  // Template appears in the list add-card menu.
  await listByTitle(page, 'Backlog')
    .getByRole('button', { name: 'Add from template to Backlog' })
    .click();
  await page.getByRole('menuitem', { name: 'Use template: Refresh the pricing page' }).click();
  await expect(cardByTitle(page, 'Refresh the pricing page')).toHaveCount(2);

  // Turn the original card into a daily recurring card and tick the due date.
  const original = await openCard(page, 'Refresh the pricing page', 'first');
  await original.getByRole('combobox', { name: 'Repeat' }).selectOption('daily');
  await original.getByLabel('Due date', { exact: true }).fill('2026-12-17');
  await original.getByRole('checkbox', { name: 'Due date done' }).check();
  await expect(original.getByRole('combobox', { name: 'Repeat' })).toHaveValue('none');
  await page.getByRole('button', { name: 'Close card' }).click();

  await expect(cardByTitle(page, 'Refresh the pricing page')).toHaveCount(3);
  await expect(page.locator('[data-card-id] [title="Repeats daily"]')).toHaveCount(1);

  // The template is listed and can be deleted in board settings.
  await page.getByRole('button', { name: 'Board settings' }).click();
  const settings = page.getByRole('dialog', { name: 'Board settings' });
  await expect(settings.getByText('Card templates (2)')).toBeVisible();
  await settings.getByRole('button', { name: 'Delete template Refresh the pricing page' }).click();
  await expect(settings.getByRole('button', { name: 'Delete template Refresh the pricing page' })).toHaveCount(0);
  await settings.getByRole('button', { name: 'Done' }).click();

  expect(errors).toEqual([]);
});

test('card links show blocking badges, warn before moving a blocking card and add links with # search', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await openBoard(page, 'Product launch');

  await expect(cardByTitle(page, 'Write release notes for v2.4')).toContainText('Blocking');
  await expect(cardByTitle(page, 'Finalise launch-day email')).toContainText('Blocked');

  // Moving a blocking card shows a warning dialog first.
  const actions = cardByTitle(page, 'Write release notes for v2.4').getByRole('button', {
    name: 'Card actions for Write release notes for v2.4',
  });
  await actions.click();
  await page.getByRole('menuitem', { name: 'Move right' }).click();
  await expect(page.getByRole('button', { name: 'Move anyway' })).toBeVisible();
  await expect(page.getByRole('dialog').last()).toContainText('Finalise launch-day email');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('button', { name: 'Move anyway' })).toHaveCount(0);

  await actions.click();
  await page.getByRole('menuitem', { name: 'Move right' }).click();
  await page.getByRole('button', { name: 'Move anyway' }).click();
  await expect(cardByTitle(page, 'Write release notes for v2.4')).toBeVisible();

  // Add a "Blocked by" link through the card picker.
  const dialog = await openCard(page, 'Draft customer interview guide');
  await dialog.getByRole('combobox', { name: 'Link type' }).selectOption('blocked_by');
  await dialog.getByRole('textbox', { name: 'Search cards to link' }).fill('release notes');
  await dialog.getByRole('button', { name: /Link as Blocked by/ }).click();
  const linked = dialog.getByRole('list', { name: 'Linked cards' });
  await expect(linked).toContainText('Write release notes for v2.4');
  await page.getByRole('button', { name: 'Close card' }).click();
  await expect(cardByTitle(page, 'Draft customer interview guide')).toContainText('Blocked');

  expect(errors).toEqual([]);
});

test('adds a subtask with progress and tracks time with the timer and overtime badge', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await openBoard(page, 'Product launch');

  const parent = await openCard(page, 'Design the onboarding checklist');
  await parent.getByRole('textbox', { name: 'New subtask title' }).fill('QA the welcome email');
  await parent.getByRole('button', { name: 'Add subtask' }).click();
  const toggle = parent.getByRole('checkbox', { name: 'Toggle subtask QA the welcome email' });
  await expect(toggle).toBeVisible();
  await toggle.check();
  await expect(toggle).toBeChecked();
  await expect(parent.getByText(/\d+ of \d+ done/)).toBeVisible();
  await page.getByRole('button', { name: 'Close card' }).click();
  await expect(
    cardByTitle(page, 'Design the onboarding checklist').locator('[title^="Subtasks:"]'),
  ).toBeVisible();

  // Time tracking: estimate, timer start/stop, manual minutes, overtime.
  const dialog = await openCard(page, 'Write release notes for v2.4');
  const estimate = dialog.getByLabel('Time estimate in hours');
  await estimate.fill('0.5');
  await estimate.press('Enter');
  await dialog.getByRole('button', { name: 'Start timer' }).click();
  await expect(dialog.getByText('Timer running')).toBeVisible();
  await dialog.getByRole('button', { name: 'Stop timer' }).click();
  await expect(dialog.getByRole('button', { name: 'Start timer' })).toBeVisible();
  await dialog.getByLabel('Add minutes').fill('40');
  await dialog.getByRole('button', { name: 'Add time' }).click();
  await expect(dialog.getByText('Over estimate')).toBeVisible();
  await page.getByRole('button', { name: 'Close card' }).click();
  await expect(cardByTitle(page, 'Write release notes for v2.4')).toContainText('Over estimate');

  expect(errors).toEqual([]);
});

test('bulk moves and archives from list view with undo, and saved filters persist', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await openBoard(page, 'Product launch');

  await page.getByRole('tab', { name: 'List view' }).click();
  await page.getByRole('checkbox', { name: 'Select card Beta feedback round-up' }).check();
  await page.getByRole('checkbox', { name: 'Select card Press kit illustrations' }).check();
  const bulk = page.getByRole('region', { name: 'Bulk actions' });
  await expect(bulk).toContainText('2 selected');
  await bulk.getByRole('combobox', { name: 'Move selected cards to list' }).selectOption({ label: 'Backlog' });
  await expect(bulk).toHaveCount(0);
  await expect(page.locator('tr', { hasText: 'Beta feedback round-up' })).toContainText('Backlog');

  await page.getByRole('checkbox', { name: 'Select card Refresh the pricing page' }).check();
  await page.getByRole('checkbox', { name: 'Select card Draft customer interview guide' }).check();
  await bulk.getByRole('combobox', { name: 'Set priority for selected cards' }).selectOption('urgent');
  await bulk.getByRole('button', { name: 'Archive selected' }).click();
  await expect(page.getByRole('checkbox', { name: 'Select card Refresh the pricing page' })).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(page.getByRole('checkbox', { name: 'Select card Refresh the pricing page' })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Select card Draft customer interview guide' })).toBeVisible();

  // Save a filter, apply it, keep it across a reload, then delete it.
  await page.getByRole('button', { name: 'Filter cards' }).click();
  await page.getByRole('combobox', { name: 'Filter by priority' }).selectOption('high');
  await page.getByRole('button', { name: 'Save this filter' }).click();
  await page.getByRole('textbox', { name: 'Saved filter name' }).fill('High priority only');
  await page.getByRole('button', { name: 'Save filter' }).click();
  await expect(page.getByRole('button', { name: 'Apply saved filter High priority only' })).toBeVisible();
  await page.getByRole('button', { name: 'Apply saved filter High priority only' }).click();
  await expect(page.getByRole('combobox', { name: 'Filter by priority' })).toHaveValue('high');

  await page.reload();
  await expect(page.getByRole('button', { name: 'Open profile menu. Local profile: You' })).toBeVisible();
  await page.getByRole('button', { name: 'Filter cards' }).click();
  await page.getByRole('button', { name: /^Saved filters/ }).click();
  await page.getByRole('button', { name: 'Apply saved filter High priority only' }).click();
  await expect(page.getByRole('combobox', { name: 'Filter by priority' })).toHaveValue('high');
  await page.getByRole('button', { name: /^Saved filters/ }).click();
  await page.getByRole('button', { name: 'Delete saved filter High priority only' }).click();
  await expect(page.getByRole('button', { name: 'Apply saved filter High priority only' })).toHaveCount(0);

  await page.getByRole('button', { name: /Clear all/ }).click();
  await page.getByRole('tab', { name: 'Board view' }).click();
  await expect(cardByTitle(page, 'Refresh the pricing page')).toBeVisible();

  expect(errors).toEqual([]);
});

test('board info, activity log and list WIP, description and collapse work', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await openBoard(page, 'Product launch');

  // Board info shows the description and the local visibility note.
  await page.getByRole('button', { name: 'Board info' }).click();
  const info = page.getByRole('region', { name: 'Board info panel' });
  await expect(info).toContainText('Visibility is stored locally');
  await expect(info).toContainText('Workspace');
  await page.getByRole('button', { name: 'Close board info' }).click();

  // Board activity panel.
  await page.getByRole('button', { name: 'Board menu' }).click();
  await page.getByRole('menuitem', { name: 'Board activity' }).click();
  const activity = page.getByRole('dialog', { name: 'Board activity' });
  await expect(activity.getByRole('list', { name: 'Board activity entries' })).toContainText('created this board');
  await activity.getByRole('button', { name: 'Done' }).click();

  // List menu: description, WIP limit, sort and collapse.
  const backlog = listByTitle(page, 'Backlog');
  await backlog.getByRole('button', { name: 'List actions for Backlog' }).click();
  await page.getByRole('menuitem', { name: /Edit description|Add description/ }).click();
  await backlog.getByRole('textbox', { name: 'List description for Backlog' }).fill('Ideas waiting for a slot.');
  await backlog.getByRole('button', { name: 'Save description' }).click();
  await expect(backlog).toContainText('Ideas waiting for a slot.');

  await backlog.getByRole('button', { name: 'List actions for Backlog' }).click();
  await page.getByRole('menuitem', { name: 'Set WIP limit' }).click();
  await backlog.getByRole('spinbutton', { name: 'WIP limit for Backlog' }).fill('1');
  await backlog.getByRole('button', { name: 'Save WIP' }).click();
  await expect(backlog.getByText(/Over WIP/)).toBeVisible();

  await backlog.getByRole('button', { name: 'List actions for Backlog' }).click();
  await page.getByRole('menuitem', { name: 'Sort by title' }).click();
  await expect(backlog.getByText('Sorted by Title')).toBeVisible();
  const titles = await backlog.locator('[data-card-id] h4').allInnerTexts();
  expect([...titles].sort((a, b) => a.localeCompare(b))).toEqual(titles);

  await backlog.getByRole('button', { name: 'Collapse list Backlog' }).click();
  await expect(backlog.getByRole('button', { name: 'Expand list Backlog' })).toBeVisible();
  await expect(backlog.locator('[data-card-id]')).toHaveCount(0);
  await backlog.getByRole('button', { name: 'Expand list Backlog' }).click();
  await expect(backlog.locator('[data-card-id]').first()).toBeVisible();

  expect(errors).toEqual([]);
});

test('View as Observer makes a board read-only and hides editing controls', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.goto('/');

  await openSettingsFromAvatar(page);
  const settings = page.getByRole('dialog', { name: 'Make Kando yours' });
  await settings.getByRole('combobox', { name: 'View as member' }).selectOption({ label: 'Riley (Observer)' });
  await settings.getByRole('button', { name: 'Cancel' }).click();

  await openBoard(page, 'Product launch');
  await expect(page.getByRole('status').filter({ hasText: 'View only' })).toContainText('Riley');
  await expect(page.getByRole('button', { name: 'Board settings' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Select mode' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Quick capture a card (Q)' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add a card to Backlog' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Drag card / })).toHaveCount(0);

  const dialog = await openCard(page, 'Refresh the pricing page');
  await expect(dialog.getByText('View only', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('textbox', { name: 'Card title' })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Post comment' })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Save as template' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Close card' }).click();

  // Switch back to the local Admin and editing returns.
  await openSettingsFromAvatar(page);
  const settings2 = page.getByRole('dialog', { name: 'Make Kando yours' });
  await settings2.getByRole('combobox', { name: 'View as member' }).selectOption({ label: 'You (current user, Admin)' });
  await settings2.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'View only' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add a card to Backlog' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Board settings' })).toBeVisible();

  expect(errors).toEqual([]);
});
