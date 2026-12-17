import { test, expect, type Page } from '@playwright/test';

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
  await expect(cardFront).toContainText('Dec 20');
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
  await expect(reloadedCard).toContainText('Dec 20');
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
  await page.getByRole('button', { name: /Open settings/ }).click();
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

  // Reset sample data restores the original three boards.
  await page.getByRole('button', { name: 'All boards' }).click();
  await expect(page.locator('article')).toHaveCount(2);
  await page.getByRole('button', { name: 'Reset sample data' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Reset sample data' }).click();
  await expect(page.locator('article')).toHaveCount(3);
  await expect(page.getByRole('button', { name: 'Open board: Studio ops' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open board: Product launch' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open board: Reading shelf' })).toBeVisible();

  expect(errors).toEqual([]);
});
