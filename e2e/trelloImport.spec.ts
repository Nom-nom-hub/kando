import { test, expect, type Locator, type Page } from '@playwright/test';

const SAMPLE = 'e2e/fixtures/trello-sample.json';

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console.error: ${message.text()}`);
  });
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  return errors;
}

async function expectNoPageOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

async function openImportDialog(page: Page) {
  await page.getByRole('button', { name: 'Import from Trello', exact: true }).first().click();
  const dialog = page
    .getByRole('dialog')
    .filter({ has: page.getByRole('heading', { name: 'Import from Trello' }) });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function pickSample(dialog: Locator) {
  await dialog.getByLabel('Trello export JSON file').setInputFiles(SAMPLE);
  await expect(dialog.getByTestId('trello-import-preview')).toBeVisible();
}

test('trello import: preview, import, board data, card details and marker', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.goto('/');

  const dialog = await openImportDialog(page);
  await expect(dialog.getByText('Drop your Trello export here')).toBeVisible();
  await pickSample(dialog);

  await expect(dialog.getByText('Trello sample board').first()).toBeVisible();
  await expect(dialog.getByTestId('trello-preview-lists')).toContainText('3');
  await expect(dialog.getByTestId('trello-preview-cards')).toContainText('3');
  await expect(dialog.getByTestId('trello-preview-labels')).toContainText('2');
  await expect(dialog.getByTestId('trello-preview-checklists')).toContainText('1');
  await expect(dialog.getByTestId('trello-preview-members')).toContainText('2');
  await expect(dialog.getByTestId('trello-preview-attachments')).toContainText('1');
  await expect(dialog.getByTestId('trello-preview-comments')).toContainText('1');
  await expect(dialog.getByTestId('trello-preview-due')).toContainText('2');
  await expect(dialog.getByTestId('trello-preview-archived')).toContainText('1');
  const notes = dialog.getByRole('list', { name: 'Import notes' });
  await expect(notes).toContainText('1 closed list will be skipped.');
  await expect(notes).toContainText('1 card in closed or missing lists will be skipped.');
  await expect(notes).toContainText('1 archived card will be kept in the board archive.');
  await expect(dialog.getByRole('checkbox', { name: /Comments/ })).toBeChecked();
  await expect(dialog.getByRole('checkbox', { name: /Link attachments/ })).toBeChecked();
  await expect(dialog.getByRole('checkbox', { name: /Checklists/ })).toBeChecked();
  await expect(dialog.getByRole('checkbox', { name: /Members/ })).toBeChecked();
  await expect(dialog.getByRole('checkbox', { name: /Archived cards/ })).toBeChecked();

  await dialog.getByRole('button', { name: 'Import board' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('tablist', { name: 'Board views' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit board title' })).toHaveText(
    'Trello sample board',
  );

  await expect(page.getByRole('button', { name: 'Edit list title: To do' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit list title: Doing' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit list title: Done' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit list title: Old list' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Edit card title: Plan launch post' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit card title: Ship the update' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit card title: Old draft' })).toHaveCount(0);

  // Board settings shows the Trello marker.
  await page.getByRole('button', { name: 'Board settings' }).click();
  const settings = page
    .getByRole('dialog')
    .filter({ has: page.getByRole('heading', { name: 'Board settings' }) });
  await expect(settings.getByText('Imported from Trello')).toBeVisible();
  await settings.getByRole('button', { name: 'Close board settings' }).click();
  await expect(settings).toBeHidden();

  // Card details came across as normal Kando data.
  await page
    .getByRole('button', { name: 'Open card: Plan launch post' })
    .click();
  const card = page
    .getByRole('dialog')
    .filter({ has: page.getByRole('textbox', { name: 'Card title' }) });
  await expect(card).toBeVisible();
  await expect(card.getByRole('textbox', { name: 'Card title' })).toHaveValue('Plan launch post');
  await card
    .getByRole('group', { name: 'Description mode' })
    .getByRole('button', { name: 'Edit', exact: true })
    .click();
  await expect(card.getByLabel('Card description')).toHaveValue(
    '# Launch post\n\nWrite the **announcement** and old notes.\n\n- Pick a headline\n- Add a screenshot',
  );
  await expect(card.getByLabel('Start date', { exact: true })).toHaveValue('2026-12-15');
  await expect(card.getByLabel('Due date', { exact: true })).toHaveValue('2026-12-20');
  await expect(card.getByRole('button', { name: 'Toggle label Content' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(card.getByRole('button', { name: 'Toggle label Urgent' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(card.getByRole('button', { name: 'Toggle member Mira' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(card.getByRole('button', { name: 'Toggle member New Teammate' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(card.getByRole('checkbox', { name: 'Toggle Draft copy' })).toBeChecked();
  await expect(card.getByRole('checkbox', { name: 'Toggle Get review' })).not.toBeChecked();
  const comments = card.getByRole('list', { name: 'Comments' });
  await expect(comments).toContainText('Mira');
  await expect(comments).toContainText('Looks good to me!');
  const link = card.getByRole('link', { name: 'Open link Launch brief' });
  await expect(link).toHaveAttribute('href', 'https://example.com/brief');
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(card.getByText('Link attachment')).toBeVisible();
  await card.getByRole('button', { name: 'Close card' }).click();
  await expect(card).toBeHidden();

  // Home shows the imported marker on the board card.
  await page.getByRole('button', { name: 'All boards' }).click();
  await expect(page.getByRole('button', { name: 'Open board: Trello sample board' })).toBeVisible();
  await expect(page.getByText('Imported from Trello').first()).toBeVisible();

  expect(errors).toEqual([]);
});

test('trello import: undo removes the new board', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.goto('/');
  const dialog = await openImportDialog(page);
  await pickSample(dialog);
  await dialog.getByRole('button', { name: 'Import board' }).click();
  await expect(page.getByRole('button', { name: 'Edit board title' })).toHaveText(
    'Trello sample board',
  );

  const notification = page.getByRole('status', { name: 'Notification' });
  await expect(notification).toContainText('Imported “Trello sample board” from Trello.');
  await notification.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('heading', { name: 'Your boards' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open board: Trello sample board' })).toHaveCount(0);

  expect(errors).toEqual([]);
});

test('trello import: plain errors for bad files', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.goto('/');
  const dialog = await openImportDialog(page);
  const input = dialog.getByLabel('Trello export JSON file');

  await input.setInputFiles({
    name: 'notes.json',
    mimeType: 'application/json',
    buffer: Buffer.from('not json at all'),
  });
  await expect(dialog.getByRole('alert')).toContainText('This file is not valid JSON.');
  await expect(dialog.getByTestId('trello-import-preview')).toHaveCount(0);

  await input.setInputFiles({
    name: 'other.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ hello: 'world' })),
  });
  await expect(dialog.getByRole('alert')).toContainText(
    'This file does not look like a Trello board export.',
  );
  await expect(dialog.getByTestId('trello-import-preview')).toHaveCount(0);

  await input.setInputFiles({
    name: 'empty.json',
    mimeType: 'application/json',
    buffer: Buffer.alloc(0),
  });
  await expect(dialog.getByRole('alert')).toContainText('“empty.json” is empty.');

  await dialog.getByRole('button', { name: 'Close Trello import' }).click();
  await expect(dialog).toBeHidden();
  expect(errors).toEqual([]);
});

test('trello import: board menu, command palette and name conflict', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Open board: Product launch' }).click();
  await expect(page.getByRole('tablist', { name: 'Board views' })).toBeVisible();

  await page.getByRole('button', { name: 'Board menu' }).click();
  await page.getByRole('menuitem', { name: 'Import from Trello' }).click();
  const dialog = page
    .getByRole('dialog')
    .filter({ has: page.getByRole('heading', { name: 'Import from Trello' }) });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Close Trello import' }).click();
  await expect(dialog).toBeHidden();

  await page.keyboard.press('Control+K');
  const palette = page
    .getByRole('dialog')
    .filter({ has: page.getByRole('heading', { name: 'Command palette' }) });
  await expect(palette).toBeVisible();
  await palette.getByLabel('Search commands').fill('trello');
  await palette.getByRole('option', { name: /Import from Trello/ }).click();
  await expect(dialog).toBeVisible();

  await pickSample(dialog);
  await dialog.getByRole('button', { name: 'Import board' }).click();
  await expect(page.getByRole('button', { name: 'Edit board title' })).toHaveText(
    'Trello sample board',
  );

  // Importing the same file again adds " (Trello)" to the new board name.
  await page.getByRole('button', { name: 'All boards' }).click();
  const secondDialog = await openImportDialog(page);
  await pickSample(secondDialog);
  await expect(secondDialog.getByText(/already exists/)).toContainText(
    'Trello sample board (Trello)',
  );
  await secondDialog.getByRole('button', { name: 'Import board' }).click();
  await expect(page.getByRole('button', { name: 'Edit board title' })).toHaveText(
    'Trello sample board (Trello)',
  );

  expect(errors).toEqual([]);
});

test('trello import: phone layout fits the preview and imported board', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expectNoPageOverflow(page);

  const dialog = await openImportDialog(page);
  await pickSample(dialog);
  await expectNoPageOverflow(page);
  const box = await dialog.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  expect(box!.y + box!.height).toBeLessThanOrEqual(844);

  await dialog.getByRole('button', { name: 'Import board' }).click();
  await expect(
    page.locator('header').getByRole('button', { name: 'Switch board: Trello sample board' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit list title: To do' })).toBeVisible();
  await expectNoPageOverflow(page);

  expect(errors).toEqual([]);
});
