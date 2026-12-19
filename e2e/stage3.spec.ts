import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=',
  'base64',
);

function makeWavBuffer(seconds = 0.35, sampleRate = 8000): Buffer {
  const samples = Math.floor(seconds * sampleRate);
  const buffer = Buffer.alloc(44 + samples * 2);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + samples * 2, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i += 1) {
    const value = Math.round(Math.sin((i / sampleRate) * 2 * Math.PI * 440) * 9000);
    buffer.writeInt16LE(value, 44 + i * 2);
  }
  return buffer;
}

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

async function openProductBoard(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Open board: Product launch' }).click();
  await expect(page.locator('header').getByRole('button', { name: 'Switch board: Product launch' })).toBeVisible();
  await expect(listByTitle(page, 'Backlog')).toBeVisible();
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

test('board look: backgrounds, list colors, covers, badges and share', async ({ page }) => {
  const errors = collectErrors(page);
  await openProductBoard(page);

  // Board background theme from board settings.
  const boardMain = page.locator('[data-board-canvas]').first();
  const initialBackground = await boardMain.evaluate((element) => element.style.background);
  await page.getByRole('button', { name: 'Board settings' }).click();
  const settings = page.getByRole('dialog', { name: 'Board settings' });
  await expect(settings).toBeVisible();
  await settings.getByRole('button', { name: 'Background: Terrazzo Texture' }).click();
  await expect(settings.getByRole('button', { name: 'Background: Terrazzo Texture' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.keyboard.press('Escape');
  await expect(settings).toBeHidden();
  await expect
    .poll(() => boardMain.evaluate((element) => element.style.background))
    .not.toBe(initialBackground);
  expect(await boardMain.evaluate((element) => element.style.background)).toContain('radial-gradient');

  // List color from the list menu, visible on the panel and marked in the menu.
  const backlog = listByTitle(page, 'Backlog');
  await backlog.getByRole('button', { name: 'List actions for Backlog' }).click();
  await page.getByRole('menuitem', { name: /Color: Iris/ }).click();
  await expect
    .poll(() => backlog.evaluate((element) => element.style.background))
    .toContain('color-mix');
  await backlog.getByRole('button', { name: 'List actions for Backlog' }).click();
  await expect(page.getByRole('menuitem', { name: /Color: Iris/ })).toContainText('Current');
  await page.keyboard.press('Escape');

  // Card front badges: labels, due pill, member avatars, comments, checklist, description.
  const onboarding = cardByTitle(page, 'Design the onboarding checklist');
  await expect(onboarding.getByText('Coral', { exact: true })).toBeVisible();
  await expect(onboarding.getByText('Amber', { exact: true })).toBeVisible();
  await expect(onboarding.locator('[title^="Checklists:"]')).toContainText('2/4');
  await expect(onboarding.locator('[title$="comments"]')).toContainText('2');
  await expect(onboarding.locator('[title="This card has a description"]')).toBeVisible();
  await expect(onboarding.locator('[title^="Due"]').first()).toBeVisible();
  await expect(onboarding.getByRole('img', { name: 'You' })).toBeVisible();

  // Color cover then image cover on the same card, with remove button on the front.
  await page.getByRole('button', { name: 'Open card: Press kit illustrations' }).click();
  const dialog = page.getByRole('dialog', { name: 'Card: Press kit illustrations' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Cover: Iris' }).click();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  const pressKit = cardByTitle(page, 'Press kit illustrations');
  await expect(pressKit.locator('div[style*="background"]').first()).toBeVisible();
  // Card fronts no longer show a cover remove cross; covers are removed from card detail.
  await expect(pressKit.getByRole('button', { name: /Remove cover/ })).toHaveCount(0);

  await page.getByRole('button', { name: 'Open card: Press kit illustrations' }).click();
  await dialog.waitFor();
  await dialog.locator('input[aria-label="Upload cover image"]').setInputFiles({
    name: 'cover.png',
    mimeType: 'image/png',
    buffer: PNG_1X1,
  });
  await expect(dialog.getByRole('img', { name: 'Current card cover' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(pressKit.locator('img').first()).toBeVisible();
  await page.getByRole('button', { name: 'Open card: Press kit illustrations' }).click();
  await dialog.waitFor();
  await dialog.getByRole('button', { name: 'Cover: None' }).click();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(pressKit.locator('img')).toHaveCount(0);

  // Share opens the existing share/invite flow (workspace settings in local mode).
  await page.getByRole('button', { name: 'Share board' }).click();
  const shareDialog = page.getByRole('dialog', { name: 'Workspace settings' });
  await expect(shareDialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(shareDialog).toBeHidden();

  expect(errors).toEqual([]);
});

test('board feel: inline add, add another list, collapse, list menu, move/copy and undo', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await openProductBoard(page);

  // Inline quick add stays open after Enter and closes on Escape.
  const backlog = listByTitle(page, 'Backlog');
  await backlog.getByRole('button', { name: 'Add a card to Backlog' }).click();
  const composer = backlog.getByRole('textbox', { name: 'New card title in Backlog' });
  await expect(composer).toBeVisible();
  await composer.fill('Inline quick card');
  await composer.press('Enter');
  await expect(cardByTitle(page, 'Inline quick card')).toBeVisible();
  await expect(composer).toBeVisible();
  await expect(composer).toBeFocused();
  await composer.fill('Second inline card');
  await composer.press('Enter');
  await expect(cardByTitle(page, 'Second inline card')).toBeVisible();
  await composer.press('Escape');
  await expect(composer).toBeHidden();

  // Add another list at the end of the board.
  await page.getByRole('button', { name: 'Add a list' }).click();
  const listInput = page.getByRole('textbox', { name: 'New list title' });
  await listInput.fill('QA queue');
  await listInput.press('Enter');
  await expect(listByTitle(page, 'QA queue')).toBeVisible();

  // Collapse persists after reload.
  await backlog.getByRole('button', { name: 'Collapse list Backlog' }).click();
  await expect(cardByTitle(page, 'Refresh the pricing page')).toHaveCount(0);
  await page.reload();
  await expect(listByTitle(page, 'Backlog')).toBeVisible();
  await expect(cardByTitle(page, 'Refresh the pricing page')).toHaveCount(0);
  await listByTitle(page, 'Backlog').getByRole('button', { name: 'Expand list Backlog' }).click();
  await expect(cardByTitle(page, 'Refresh the pricing page')).toBeVisible();

  // List menu: sort, move and archive with Undo.
  await listByTitle(page, 'Backlog').getByRole('button', { name: 'List actions for Backlog' }).click();
  await page.getByRole('menuitem', { name: 'Sort by title' }).click();
  await expect(listByTitle(page, 'Backlog').getByText('Sorted by Title')).toBeVisible();
  await listByTitle(page, 'Backlog').getByRole('button', { name: 'List actions for Backlog' }).click();
  await page.getByRole('menuitem', { name: 'Clear sort' }).click();
  await listByTitle(page, 'Backlog').getByRole('button', { name: 'List actions for Backlog' }).click();
  await page.getByRole('menuitem', { name: 'Move right' }).click();
  const orderAfterMove = await page.locator('[data-list-id] h3').allInnerTexts();
  expect(orderAfterMove[0]).toBe('In progress');
  await listByTitle(page, 'Backlog').getByRole('button', { name: 'List actions for Backlog' }).click();
  await page.getByRole('menuitem', { name: 'Archive list' }).click();
  await expect(listByTitle(page, 'Backlog')).toHaveCount(0);
  await page.getByRole('status', { name: 'Notification' }).getByRole('button', { name: 'Undo' }).click();
  await expect(listByTitle(page, 'Backlog')).toBeVisible();

  // Hover quick actions: edit title, mark complete, copy link.
  const pricing = cardByTitle(page, 'Refresh the pricing page');
  await pricing.hover();
  await pricing.getByRole('button', { name: 'Edit title of Refresh the pricing page' }).click();
  const titleInput = page.getByRole('textbox', { name: 'card title: Refresh the pricing page' });
  await titleInput.fill('Refresh the pricing page v2');
  await titleInput.press('Enter');
  await expect(cardByTitle(page, 'Refresh the pricing page v2')).toBeVisible();
  await cardByTitle(page, 'Refresh the pricing page v2').hover();
  await cardByTitle(page, 'Refresh the pricing page v2')
    .getByRole('button', { name: 'Mark Refresh the pricing page v2 complete' })
    .click();
  await expect(listByTitle(page, 'Done').getByRole('button', { name: 'Open card: Refresh the pricing page v2' })).toBeVisible();
  await page.getByRole('status', { name: 'Notification' }).getByRole('button', { name: 'Undo' }).click();
  await expect(listByTitle(page, 'Backlog').getByRole('button', { name: 'Open card: Refresh the pricing page v2' })).toBeVisible();

  // Move card to another board, then Undo restores it.
  await cardByTitle(page, 'Refresh the pricing page v2')
    .getByRole('button', { name: 'Card actions for Refresh the pricing page v2' })
    .click();
  await page.getByRole('menuitem', { name: 'Move to another board…' }).click();
  const moveDialog = page.getByRole('dialog', { name: /Move “Refresh the pricing page v2”/ });
  await expect(moveDialog).toBeVisible();
  await moveDialog.locator('select').nth(0).selectOption({ label: 'Studio ops' });
  await moveDialog.locator('select').nth(1).selectOption({ label: 'This week' });
  await moveDialog.getByRole('button', { name: 'Move card', exact: true }).click();
  await expect(moveDialog).toBeHidden();
  await expect(cardByTitle(page, 'Refresh the pricing page v2')).toHaveCount(0);
  await page.getByRole('status', { name: 'Notification' }).getByRole('button', { name: 'Undo' }).click();
  await expect(listByTitle(page, 'Backlog').getByRole('button', { name: 'Open card: Refresh the pricing page v2' })).toBeVisible();

  // Copy card to another board and list.
  await cardByTitle(page, 'Refresh the pricing page v2')
    .getByRole('button', { name: 'Card actions for Refresh the pricing page v2' })
    .click();
  await page.getByRole('menuitem', { name: 'Copy to another board…' }).click();
  const copyDialog = page.getByRole('dialog', { name: /Copy “Refresh the pricing page v2”/ });
  await expect(copyDialog).toBeVisible();
  await copyDialog.locator('select').nth(0).selectOption({ label: 'Studio ops' });
  await copyDialog.locator('select').nth(1).selectOption({ label: 'This week' });
  await copyDialog.getByRole('button', { name: 'Copy card', exact: true }).click();
  await expect(copyDialog).toBeHidden();
  await expect(cardByTitle(page, 'Refresh the pricing page v2')).toBeVisible();
  await page.locator('header').getByRole('button', { name: /^Switch board:/ }).click();
  await page.getByTestId('board-switcher-panel').getByRole('option', { name: 'Studio ops', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Edit board title' })).toHaveText('Studio ops');
  await expect(cardByTitle(page, 'Refresh the pricing page v2')).toBeVisible();

  expect(errors).toEqual([]);
});

test('media: inline audio and video players, front audio button, video cover and link preview', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await openProductBoard(page);

  await page.getByRole('button', { name: 'Open card: Press kit illustrations' }).click();
  const dialog = page.getByRole('dialog', { name: 'Card: Press kit illustrations' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Record voice note' })).toBeVisible();

  await dialog.locator('input[aria-label="Add attachment file"]').setInputFiles([
    {
      name: 'press-kit-voice.wav',
      mimeType: 'audio/wav',
      buffer: makeWavBuffer(),
    },
    {
      name: 'launch-clip.webm',
      mimeType: 'video/webm',
      buffer: readFileSync('public/sample-video.webm'),
    },
  ]);
  const attachments = dialog.getByRole('list', { name: 'Attachments' });
  await expect(attachments.getByText('press-kit-voice.wav')).toBeVisible();
  await expect(attachments.getByText('launch-clip.webm')).toBeVisible();
  await expect(dialog.getByLabel('Audio player for press-kit-voice.wav')).toBeVisible();
  await expect(dialog.getByLabel('Video player for launch-clip.webm')).toBeVisible();

  // Direct video link preview: saved as an attachment, preview fetched, plays inline.
  await dialog.locator('#card-link-url').fill('http://127.0.0.1:5173/sample-video.webm');
  await dialog.getByRole('button', { name: 'Add link', exact: true }).click();
  await expect(dialog.getByText('Link saved with a video preview.')).toBeVisible();
  const videoLinks = dialog.locator('section', { has: page.getByRole('heading', { name: 'Video links' }) });
  await expect(videoLinks).toBeVisible();
  await videoLinks.getByRole('button', { name: /Play here/ }).click();
  await expect(videoLinks.locator('video')).toBeVisible();

  // Video link as cover.
  await dialog.locator('#cover-video-link').fill('http://127.0.0.1:5173/sample-video.webm');
  await dialog.getByRole('button', { name: 'Set video cover' }).click();
  await expect(dialog.locator('#cover-video-link')).toHaveValue('');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  const pressKit = cardByTitle(page, 'Press kit illustrations');
  await expect(pressKit.getByRole('button', { name: 'Play video on Press kit illustrations' })).toBeVisible();
  await expect(pressKit.getByRole('button', { name: 'Play audio on Press kit illustrations' })).toBeVisible();
  await pressKit.getByRole('button', { name: 'Play audio on Press kit illustrations' }).click();
  await expect(pressKit.getByRole('button', { name: 'Pause audio on Press kit illustrations' })).toBeVisible();
  await pressKit.getByRole('button', { name: 'Pause audio on Press kit illustrations' }).click();
  await expect(pressKit.getByRole('button', { name: 'Play audio on Press kit illustrations' })).toBeVisible();

  // Clicking the video cover opens the card detail.
  await pressKit.getByRole('button', { name: 'Play video on Press kit illustrations' }).click();
  await expect(page.getByRole('dialog', { name: 'Card: Press kit illustrations' })).toBeVisible();
  await page.keyboard.press('Escape');

  expect(errors).toEqual([]);
});

test('filters, quick search, shortcuts, inbox and planner', async ({ page }) => {
  const errors = collectErrors(page);
  await openProductBoard(page);

  // Filter bar: member, label, due states, active chips and clear.
  await page.getByRole('button', { name: 'Filter cards' }).click();
  const filters = page.getByRole('region', { name: 'Card filters' });
  await expect(filters).toBeVisible();
  await filters.getByRole('button', { name: 'Members' }).click();
  await filters.getByRole('group', { name: 'Filter by member' }).getByRole('button', { name: 'Mira' }).click();
  await expect(cardByTitle(page, 'Refresh the pricing page')).toBeVisible();
  await expect(cardByTitle(page, 'Design the onboarding checklist')).toHaveCount(0);
  await expect(filters.getByRole('button', { name: /Remove filter:.*Mira/ })).toBeVisible();
  await filters.getByRole('button', { name: /Clear all/ }).click();
  await expect(cardByTitle(page, 'Design the onboarding checklist')).toBeVisible();

  await page.getByRole('button', { name: 'Filter cards' }).click();
  await filters.getByRole('button', { name: 'Labels' }).click();
  await filters.getByRole('group', { name: 'Filter by label' }).getByRole('button', { name: 'Coral' }).click();
  await expect(cardByTitle(page, 'Design the onboarding checklist')).toBeVisible();
  await expect(cardByTitle(page, 'Refresh the pricing page')).toHaveCount(0);
  await filters.getByRole('button', { name: /Clear all/ }).click();

  await page.getByRole('button', { name: 'Filter cards' }).click();
  await filters.getByRole('combobox', { name: 'Filter by due date' }).selectOption({ label: 'Overdue' });
  await expect(cardByTitle(page, 'Finalise launch-day email')).toBeVisible();
  await expect(cardByTitle(page, 'Design the onboarding checklist')).toHaveCount(0);
  await filters.getByRole('combobox', { name: 'Filter by due date' }).selectOption({ label: 'Due soon (3 days)' });
  await expect(cardByTitle(page, 'Design the onboarding checklist')).toBeVisible();
  await expect(cardByTitle(page, 'Finalise launch-day email')).toHaveCount(0);
  await filters.getByRole('combobox', { name: 'Filter by due date' }).selectOption({ label: 'No date' });
  await expect(cardByTitle(page, 'Press kit illustrations')).toBeVisible();
  await expect(cardByTitle(page, 'Design the onboarding checklist')).toHaveCount(0);
  await filters.getByRole('button', { name: /Clear all/ }).click();
  await expect(cardByTitle(page, 'Design the onboarding checklist')).toBeVisible();

  // Quick search via Ctrl+K finds workspace cards and jumps to them.
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await expect(palette).toBeVisible();
  await palette.getByRole('textbox', { name: 'Search commands' }).fill('onboarding');
  await palette.getByRole('option', { name: /Open card: Design the onboarding checklist/ }).click();
  await expect(palette).toBeHidden();
  const jumped = page.getByRole('dialog', { name: 'Card: Design the onboarding checklist' });
  await expect(jumped).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(jumped).toBeHidden();

  // / focuses the board search box.
  await page.keyboard.press('/');
  const cardSearch = page.getByRole('combobox', { name: 'Search cards' });
  await expect(cardSearch).toBeFocused();
  await cardSearch.fill('pricing');
  await page.getByRole('button', { name: 'Clear search' }).click();
  await page.getByRole('button', { name: 'Board settings' }).focus();

  // ? opens the shortcut sheet with the new shortcuts.
  await page.keyboard.press('?');
  const shortcuts = page.getByRole('dialog', { name: 'Shortcut sheet' });
  await expect(shortcuts).toBeVisible();
  await expect(shortcuts).toContainText('New card in the focused list');
  await expect(shortcuts).toContainText('New list on the current board');
  await expect(shortcuts).toContainText('Focus the board filters');
  await expect(shortcuts).toContainText('Open quick search');
  await page.keyboard.press('Escape');
  await expect(shortcuts).toBeHidden();

  // Workspace menu Inbox opens the real inbox, lists assigned cards and captures a card.
  const workspaceMenu = page.locator('header').getByRole('button', { name: 'Workspace menu' });
  await workspaceMenu.click();
  await page.getByRole('menuitem', { name: 'Inbox', exact: true }).click();
  await expect(page).toHaveURL(/#\/inbox/);
  await expect(page.getByRole('heading', { name: 'Inbox', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Assigned to you' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Watching & mentions' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Overdue' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Due in the next 3 days' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Recent activity on your cards' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open card: Design the onboarding checklist' }).first()).toBeVisible();
  const capture = page.getByRole('complementary', { name: 'Inbox quick capture' });
  await capture.getByRole('textbox', { name: 'Card title' }).fill('Inbox captured card');
  await capture.getByRole('combobox', { name: 'Inbox board' }).selectOption({ label: 'Product launch' });
  await capture.getByRole('combobox', { name: 'Inbox list' }).selectOption({ label: 'Backlog' });
  await capture.getByRole('button', { name: 'Add to board' }).click();
  await expect(capture.getByRole('status')).toContainText('Inbox captured card');
  await page.locator('header').getByRole('button', { name: /^Switch board:/ }).click();
  await page.getByTestId('board-switcher-panel').getByRole('option', { name: 'Product launch', exact: true }).click();
  await expect(cardByTitle(page, 'Inbox captured card')).toBeVisible();

  // Planner opens a week view across boards and has an empty state for a quiet week.
  await workspaceMenu.click();
  await page.getByRole('menuitem', { name: 'Planner', exact: true }).click();
  await expect(page).toHaveURL(/#\/planner/);
  await expect(page.getByRole('heading', { name: 'Planner', exact: true })).toBeVisible();
  const plannerCard = page.getByRole('button', {
    name: 'Open planner card: Design the onboarding checklist',
  });
  let cardInNextWeek = false;
  if (!(await plannerCard.isVisible().catch(() => false))) {
    await page.getByRole('button', { name: 'Next week' }).click();
    cardInNextWeek = true;
  }
  await expect(plannerCard).toBeVisible();
  await expect(plannerCard).toContainText('Product launch');
  await expect(plannerCard).toContainText('In progress');
  for (let i = 0; i < 4; i += 1) {
    await page.getByRole('button', { name: 'Next week' }).click();
  }
  await expect(page.getByRole('heading', { name: 'No due dates this week' })).toBeVisible();
  await page.getByRole('button', { name: 'This week' }).click();
  if (cardInNextWeek) {
    await page.getByRole('button', { name: 'Next week' }).click();
  }
  await expect(plannerCard).toBeVisible();
  await plannerCard.click();
  await expect(page.getByRole('dialog', { name: 'Card: Design the onboarding checklist' })).toBeVisible();
  await page.keyboard.press('Escape');

  expect(errors).toEqual([]);
});

test('mobile bottom nav, touch layout and empty inbox state', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  const errors = collectErrors(page);
  await openProductBoard(page);

  const nav = page.getByTestId('mobile-bottom-nav');
  await expect(nav).toBeVisible();
  await expect(nav).toHaveCSS('position', 'fixed');
  await expect(nav.getByRole('button', { name: 'Inbox' })).toBeVisible();
  await expect(nav.getByRole('button', { name: 'Planner' })).toBeVisible();
  await expect(nav.getByRole('button', { name: 'Board', exact: true })).toBeVisible();
  await expect(nav.getByRole('button', { name: 'Home', exact: true })).toBeVisible();
  await expect(nav.getByRole('button', { name: 'Board', exact: true })).toHaveAttribute('aria-current', 'page');

  // Board scroll area leaves room for the fixed bottom bar.
  const boardScroll = page.locator('.board-scroll');
  const paddingBottom = await boardScroll.evaluate((element) =>
    Number.parseFloat(getComputedStyle(element).paddingBottom),
  );
  expect(paddingBottom).toBeGreaterThanOrEqual(80);
  const addCard = listByTitle(page, 'Backlog').getByRole('button', { name: 'Add a card to Backlog' });
  await addCard.scrollIntoViewIfNeeded();
  await addCard.click();
  await expect(page.getByRole('textbox', { name: 'New card title in Backlog' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel adding card' }).click();

  // Touch screens show card quick actions directly instead of hover only.
  const quickActions = cardByTitle(page, 'Refresh the pricing page').locator('.card-quick-actions');
  await expect(quickActions).toBeVisible();
  await expect(quickActions).toHaveCSS('display', 'flex');

  await nav.getByRole('button', { name: 'Inbox', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Inbox', exact: true })).toBeVisible();
  await expect(nav.getByRole('button', { name: 'Inbox', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(nav.getByRole('button', { name: 'Board', exact: true })).not.toHaveAttribute('aria-current', 'page');
  await expectNoPageOverflow(page);
  await nav.getByRole('button', { name: 'Planner', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Planner', exact: true })).toBeVisible();
  await expect(nav.getByRole('button', { name: 'Planner', exact: true })).toHaveAttribute('aria-current', 'page');
  await expectNoPageOverflow(page);
  await nav.getByRole('button', { name: 'Board', exact: true }).click();
  await expect(page.locator('header').getByRole('button', { name: 'Switch board: Product launch' })).toBeVisible();
  await nav.getByRole('button', { name: 'Home', exact: true }).click();
  await expect(page.getByTestId('home-view')).toBeVisible();
  await expect(nav.getByRole('button', { name: 'Home', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('header').getByRole('button', { name: /^Switch board:/ })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Your boards', exact: true })).toBeVisible();
  await expect(page.locator('[data-board-card]').filter({ hasText: 'Product launch' }).first()).toBeVisible();

  expect(errors).toEqual([]);
  await context.close();
});
