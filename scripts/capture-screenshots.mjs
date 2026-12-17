import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { readFileSync } from 'node:fs';

const BASE = process.env.KANDO_URL ?? 'http://127.0.0.1:5173';
const OUT = 'screenshots';
await mkdir(OUT, { recursive: true });

const browser = await chromium.launch();
const errors = [];

async function openPage(viewport, { mobile = false, dpr = 1 } = {}) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: dpr,
    isMobile: mobile,
    hasTouch: mobile,
  });
  const page = await context.newPage();
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') {
      errors.push(`${message.type()}: ${message.text()}`);
    }
  });
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  return { context, page };
}

async function settle(page, ms = 350) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(ms);
}

async function shot(page, name, options = {}) {
  await page.screenshot({ path: `${OUT}/${name}`, ...options });
  console.log(`saved ${name}`);
}

function listByTitle(page, title) {
  return page
    .locator('[data-list-id]')
    .filter({ has: page.getByRole('button', { name: `Edit list title: ${title}` }) });
}

function cardByTitle(page, title) {
  return page
    .locator('[data-card-id]')
    .filter({ has: page.getByRole('button', { name: `Edit card title: ${title}` }) });
}

async function openBoard(page, boardId = 'board-product-launch') {
  await page.goto(`${BASE}/#/board/${boardId}`, { waitUntil: 'networkidle' });
  await page.locator('[data-list-id]').first().waitFor();
  await settle(page);
}

// 1. Workspace home and templates gallery at 1440.
{
  const { context, page } = await openPage({ width: 1440, height: 900 });
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Open board: Product launch' }).waitFor();
  await settle(page);
  await shot(page, 'home-1440.png', { fullPage: true });

  await page.getByRole('button', { name: 'New from template' }).click();
  const templates = page.getByRole('dialog', { name: 'Start from a ready board' });
  await templates.waitFor();
  await settle(page, 450);
  await shot(page, 'templates-1440.png');
  await context.close();
}

// 2. Board, list and calendar views at 1440.
{
  const { context, page } = await openPage({ width: 1440, height: 900 });
  await openBoard(page);
  await shot(page, 'board-1440.png');

  await page.getByRole('tab', { name: 'List view' }).click();
  await page.getByRole('table').waitFor();
  await settle(page);
  await shot(page, 'list-view-1440.png');

  await page.getByRole('tab', { name: 'Calendar view' }).click();
  await page.getByRole('button', { name: 'Next month' }).waitFor();
  await settle(page);
  await shot(page, 'calendar-view-1440.png');
  await context.close();
}

// 3. Filters with active chips at 1440.
{
  const { context, page } = await openPage({ width: 1440, height: 900 });
  await openBoard(page);
  await page.getByRole('textbox', { name: 'Filter cards by text' }).fill('onboarding');
  await page.getByRole('combobox', { name: 'Filter by due date' }).selectOption({ label: 'Due soon (3 days)' });
  await expectVisible(cardByTitle(page, 'Design the onboarding checklist'));
  await settle(page);
  await shot(page, 'filters-1440.png');
  await context.close();
}

// 4. Card detail top and activity at 1440.
{
  const { context, page } = await openPage({ width: 1440, height: 900 });
  await openBoard(page);
  await page.getByRole('button', { name: 'Open card: Design the onboarding checklist' }).click();
  const dialog = page.getByRole('dialog', { name: 'Card: Design the onboarding checklist' });
  await dialog.waitFor();
  await page.waitForTimeout(450);
  await shot(page, 'card-detail-1440.png');

  await dialog.locator('.kando-scroll').evaluate((element) => {
    element.scrollTo({ top: element.scrollHeight });
  });
  await page.waitForTimeout(350);
  await shot(page, 'card-detail-activity-1440.png');
  await context.close();
}

// 5. Card with cover and attachments, plus the card front on the board.
// A taller 1440-wide viewport keeps the cover sidebar and attachments in one frame.
{
  const { context, page } = await openPage({ width: 1440, height: 1200 });
  await openBoard(page);
  await page.getByRole('button', { name: 'Open card: Press kit illustrations' }).click();
  const dialog = page.getByRole('dialog', { name: 'Card: Press kit illustrations' });
  await dialog.waitFor();

  await dialog.getByRole('button', { name: 'Cover: Sunrise' }).click();
  await dialog
    .locator('input[aria-label="Upload cover image"]')
    .setInputFiles('public/icons/icon-192.png');
  await dialog.getByRole('img', { name: 'Current card cover' }).waitFor();

  await dialog.locator('input[aria-label="Add attachment file"]').setInputFiles([
    {
      name: 'press-kit-cover.png',
      mimeType: 'image/png',
      buffer: readFileSync('public/icons/icon-192.png'),
    },
    { name: 'press-kit-brief.txt', mimeType: 'text/plain', buffer: Buffer.from('Kando press kit brief') },
  ]);
  const attachments = dialog.getByRole('list', { name: 'Attachments' });
  await attachments.getByText('press-kit-brief.txt').waitFor();
  await dialog.locator('.kando-scroll').evaluate((element) => {
    element.scrollTo({ top: 190 });
  });
  await settle(page, 450);
  await shot(page, 'card-cover-attachments-1440.png');

  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  await settle(page);
  await shot(page, 'card-cover-front-1440.png');
  await context.close();
}

// 6. Archive view with an archived card and list at 1440.
{
  const { context, page } = await openPage({ width: 1440, height: 900 });
  await openBoard(page);
  await page.getByRole('button', { name: 'Card actions for Press kit illustrations' }).click();
  await page.getByRole('menuitem', { name: 'Archive card' }).click();
  await page.getByRole('button', { name: 'List actions for Ready to ship' }).click();
  await page.getByRole('menuitem', { name: 'Archive list' }).click();
  await page.getByRole('tab', { name: 'Archive view' }).click();
  await page.getByRole('heading', { name: 'Archive', exact: true }).waitFor();
  await settle(page);
  await shot(page, 'archive-1440.png');
  await context.close();
}

// 7. Board settings (labels, members, background) and workspace settings/appearance.
{
  const { context, page } = await openPage({ width: 1440, height: 900 });
  await openBoard(page);
  await page.getByRole('button', { name: 'Board settings' }).click();
  const boardSettings = page.getByRole('dialog', { name: 'Board settings' });
  await boardSettings.waitFor();
  await settle(page, 450);
  await shot(page, 'board-settings-1440.png');
  await page.keyboard.press('Escape');
  await boardSettings.waitFor({ state: 'hidden' });

  await page.getByRole('button', { name: /Open settings/ }).click();
  const settings = page.getByRole('dialog', { name: 'Make Kando yours' });
  await settings.waitFor();
  await settle(page, 450);
  await shot(page, 'settings-appearance-1440.png');
  await context.close();
}

// 8. Inbox digest and command palette at 1440.
{
  const { context, page } = await openPage({ width: 1440, height: 900 });
  await openBoard(page);
  await page.getByRole('button', { name: /Open inbox and digest/ }).click();
  const inbox = page.getByRole('dialog', { name: 'Inbox & digest' });
  await inbox.waitFor();
  await settle(page, 450);
  await shot(page, 'inbox-digest-1440.png');
  await page.keyboard.press('Escape');
  await inbox.waitFor({ state: 'hidden' });

  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await palette.waitFor();
  await settle(page, 450);
  await shot(page, 'command-palette-1440.png');
  await context.close();
}

// 9. Card drag state at 1440.
{
  const { context, page } = await openPage({ width: 1440, height: 900 });
  await openBoard(page);
  const source = cardByTitle(page, 'Design the onboarding checklist');
  await source.hover();
  const handle = source.getByRole('button', { name: 'Drag card Design the onboarding checklist' });
  const handleBox = await handle.boundingBox();
  const targetBox = await cardByTitle(page, 'Refresh the pricing page').boundingBox();
  if (!handleBox || !targetBox) throw new Error('Missing drag boxes for card drag screenshot');
  const startX = handleBox.x + handleBox.width / 2;
  const startY = handleBox.y + handleBox.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX - 10, startY + 8, { steps: 5 });
  await page.mouse.move(targetBox.x + targetBox.width - 24, targetBox.y + targetBox.height * 0.72, {
    steps: 16,
  });
  await page.waitForTimeout(350);
  if ((await page.locator('.drag-overlay-card').count()) === 0) {
    throw new Error('Card drag overlay did not appear');
  }
  await shot(page, 'drag-card-1440.png');
  await page.mouse.up();
  await page.waitForTimeout(300);
  await context.close();
}

// 10. List drag state at 1440.
{
  const { context, page } = await openPage({ width: 1440, height: 900 });
  await openBoard(page);
  const sourceList = listByTitle(page, 'Ready to ship');
  const handle = sourceList.getByRole('button', { name: 'Drag list Ready to ship' });
  const handleBox = await handle.boundingBox();
  const targetBox = await listByTitle(page, 'Backlog').boundingBox();
  if (!handleBox || !targetBox) throw new Error('Missing drag boxes for list drag screenshot');
  const startX = handleBox.x + handleBox.width / 2;
  const startY = handleBox.y + handleBox.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX - 14, startY + 6, { steps: 5 });
  await page.mouse.move(targetBox.x + targetBox.width * 0.4, targetBox.y + 120, { steps: 18 });
  await page.waitForTimeout(400);
  if ((await page.locator('.drag-overlay-list').count()) === 0) {
    throw new Error('List drag overlay did not appear');
  }
  await shot(page, 'drag-list-1440.png');
  await page.mouse.up();
  await page.waitForTimeout(300);
  await context.close();
}

// 11. Tablet layout at 768: board and list view.
{
  const { context, page } = await openPage({ width: 768, height: 1024 });
  await openBoard(page);
  await shot(page, 'board-768.png');
  await page.getByRole('tab', { name: 'List view' }).click();
  await page.getByRole('table').waitFor();
  await settle(page);
  await shot(page, 'list-view-768.png');
  await context.close();
}

// 12. Phone layout at 390: board, list, calendar, card modal, templates, home.
{
  const { context, page } = await openPage({ width: 390, height: 844 }, { mobile: true, dpr: 2 });
  await openBoard(page);
  await shot(page, 'board-390.png');

  await page.getByRole('tab', { name: 'List view' }).click();
  await page.locator('ul[aria-label^="All cards"]').waitFor();
  await settle(page);
  await shot(page, 'list-view-390.png');

  await page.getByRole('tab', { name: 'Calendar view' }).click();
  await page.getByRole('button', { name: 'Next month' }).waitFor();
  await settle(page);
  await shot(page, 'calendar-view-390.png');

  await page.getByRole('tab', { name: 'Board view' }).click();
  await page.getByRole('button', { name: 'Open card: Design the onboarding checklist' }).click();
  const dialog = page.getByRole('dialog', { name: 'Card: Design the onboarding checklist' });
  await dialog.waitFor();
  await page.waitForTimeout(450);
  await shot(page, 'card-detail-390.png');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });

  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Open board: Product launch' }).waitFor();
  await settle(page);
  await shot(page, 'home-390.png', { fullPage: true });

  await page.getByRole('button', { name: 'New from template' }).click();
  const templates = page.getByRole('dialog', { name: 'Start from a ready board' });
  await templates.waitFor();
  await settle(page, 450);
  await shot(page, 'templates-390.png');
  await context.close();
}

// 13. Empty workspace, empty board and empty search.
{
  const { context, page } = await openPage({ width: 1440, height: 900 });
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Open board: Product launch' }).waitFor();
  await settle(page);

  for (const name of ['Product launch', 'Studio ops', 'Reading shelf']) {
    await page.getByRole('button', { name: `Board actions for ${name}` }).click();
    await page.getByRole('menuitem', { name: 'Delete board' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete board' }).click();
    await page.waitForTimeout(250);
  }
  await page.getByRole('status', { name: 'Notification' }).waitFor({ state: 'hidden', timeout: 9000 });
  await settle(page);
  await shot(page, 'empty-home-1440.png', { fullPage: true });

  await page.getByRole('button', { name: 'Create your first board' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Board title' }).fill('Fresh start');
  await dialog.getByRole('button', { name: 'Quiet Grove cover' }).click();
  await dialog.getByRole('button', { name: 'Create board' }).click();
  await page.locator('[data-list-id]').first().waitFor({ state: 'detached' }).catch(() => {});
  await page.getByRole('textbox', { name: 'First list title' }).waitFor();
  await page.getByRole('status', { name: 'Notification' }).waitFor({ state: 'hidden', timeout: 9000 });
  await settle(page);
  await shot(page, 'empty-board-1440.png');
  await context.close();
}

{
  const { context, page } = await openPage({ width: 1440, height: 900 });
  await openBoard(page);
  await page.getByRole('combobox', { name: 'Search cards' }).fill('zzzz');
  await page.getByText('No cards match “zzzz”').waitFor();
  await page.waitForTimeout(300);
  await shot(page, 'search-empty-1440.png');
  await context.close();
}

// 14. Local-pro: workspace home with collections, switcher and workspace settings.
{
  const { context, page } = await openPage({ width: 1440, height: 900 });
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Open board: Product launch' }).waitFor();
  await settle(page);
  await shot(page, 'workspace-home-collections-1440.png', { fullPage: true });

  await page.getByRole('button', { name: 'Switch workspace: My workspace' }).click();
  await page.getByRole('menu', { name: /Switch workspace/ }).waitFor();
  await settle(page, 250);
  await shot(page, 'workspace-switcher-1440.png');
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Workspace settings' }).click();
  const ws = page.getByRole('dialog', { name: 'Workspace settings' });
  await ws.waitFor();
  await settle(page, 450);
  await shot(page, 'workspace-settings-1440.png');
  await ws.locator('.kando-scroll').evaluate((el) => el.scrollTo({ top: 430 }));
  await settle(page, 300);
  await shot(page, 'workspace-members-collections-1440.png');
  await ws.locator('.kando-scroll').evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
  await settle(page, 300);
  await shot(page, 'workspace-collections-viewas-1440.png');
  await context.close();
}

// 15. Local-pro board: activity, board info, card extras, board settings sections and list WIP/collapse.
{
  const { context, page } = await openPage({ width: 1440, height: 1000 });
  await openBoard(page);

  await page.getByRole('button', { name: 'Board menu' }).click();
  await page.getByRole('menuitem', { name: 'Board activity' }).click();
  const activity = page.getByRole('dialog', { name: 'Board activity' });
  await activity.waitFor();
  await settle(page, 400);
  await shot(page, 'board-activity-1440.png');
  await activity.getByRole('button', { name: 'Done' }).click();
  await activity.waitFor({ state: 'hidden' });

  await page.getByRole('button', { name: 'Board info' }).click();
  await page.getByRole('region', { name: 'Board info panel' }).waitFor();
  await settle(page, 350);
  await shot(page, 'board-info-1440.png');
  await page.getByRole('button', { name: 'Close board info' }).click();

  await page.getByRole('button', { name: 'Open card: Refresh the pricing page' }).click();
  const dialog = page.getByRole('dialog', { name: 'Card: Refresh the pricing page' });
  await dialog.waitFor();
  await dialog.getByRole('button', { name: 'Vote for this card' }).click();
  await dialog.getByRole('button', { name: 'Watch this card' }).click();
  await dialog.getByRole('textbox', { name: 'New subtask title' }).fill('QA the tier comparison table');
  await dialog.getByRole('button', { name: 'Add subtask' }).click();
  await dialog.getByRole('combobox', { name: 'Link type' }).selectOption('related');
  await dialog.getByRole('textbox', { name: 'Search cards to link' }).fill('interview');
  await dialog.getByRole('button', { name: /Link as Related/ }).click();
  await dialog.getByRole('combobox', { name: 'Repeat' }).selectOption('weekly');
  const estimate = dialog.getByLabel('Time estimate in hours');
  await estimate.fill('2');
  await estimate.press('Enter');
  await dialog.getByLabel('Add minutes').fill('125');
  await dialog.getByRole('button', { name: 'Add time' }).click();
  await dialog.getByRole('button', { name: 'Start timer' }).click();
  await dialog.locator('.kando-scroll').evaluate((el) => el.scrollTo({ top: 600 }));
  await settle(page, 450);
  await shot(page, 'card-pro-1440.png');
  await dialog.getByRole('heading', { name: 'Time tracking' }).scrollIntoViewIfNeeded();
  await settle(page, 350);
  await shot(page, 'card-pro-time-1440.png');
  await dialog.locator('.kando-scroll').evaluate((el) => el.scrollTo({ top: 0 }));
  await settle(page, 300);
  await shot(page, 'card-pro-top-1440.png');
  await page.getByRole('button', { name: 'Close card' }).click();
  await dialog.waitFor({ state: 'hidden' });
  await settle(page, 350);
  await shot(page, 'board-badges-1440.png');

  await page.getByRole('button', { name: 'Board settings' }).click();
  const boardSettings = page.getByRole('dialog', { name: 'Board settings' });
  await boardSettings.waitFor();
  await settle(page, 400);
  await shot(page, 'board-settings-1440.png');
  await boardSettings.getByRole('heading', { name: /Board permissions/ }).scrollIntoViewIfNeeded();
  await settle(page, 300);
  await shot(page, 'board-settings-permissions-fields-1440.png');
  await boardSettings.getByRole('heading', { name: /Custom fields/ }).scrollIntoViewIfNeeded();
  await settle(page, 250);
  await shot(page, 'custom-fields-manager-1440.png');
  await boardSettings.getByRole('heading', { name: /Card templates/ }).scrollIntoViewIfNeeded();
  await settle(page, 250);
  await shot(page, 'board-settings-templates-1440.png');
  await page.keyboard.press('Escape');
  await boardSettings.waitFor({ state: 'hidden' });
  await page.waitForTimeout(250);

  const backlog = listByTitle(page, 'Backlog');
  await backlog.getByRole('button', { name: 'List actions for Backlog' }).click();
  await page.getByRole('menuitem', { name: 'Set WIP limit' }).click();
  await backlog.getByRole('spinbutton', { name: 'WIP limit for Backlog' }).fill('2');
  await backlog.getByRole('button', { name: 'Save WIP' }).click();
  await page.getByRole('button', { name: 'Collapse list Ready to ship' }).click();
  await settle(page, 400);
  await shot(page, 'board-wip-collapse-1440.png');
  await context.close();
}

// 16. Local-pro list view bulk bar and saved filters.
{
  const { context, page } = await openPage({ width: 1440, height: 900 });
  await openBoard(page);
  await page.getByRole('tab', { name: 'List view' }).click();
  await page.getByRole('table').waitFor();
  await page.getByRole('checkbox', { name: 'Select card Beta feedback round-up' }).check();
  await page.getByRole('checkbox', { name: 'Select card Press kit illustrations' }).check();
  await settle(page, 350);
  await shot(page, 'list-bulk-1440.png');
  await page.getByRole('button', { name: 'Clear selection' }).click();
  await page.getByRole('tab', { name: 'Board view' }).click();
  await page.getByRole('combobox', { name: 'Filter by priority' }).selectOption('high');
  await page.getByRole('button', { name: 'Save this filter' }).click();
  await page.getByRole('textbox', { name: 'Saved filter name' }).fill('High priority picks');
  await page.getByRole('button', { name: 'Save filter' }).click();
  const savedPanel = page.getByRole('button', { name: 'Apply saved filter High priority picks' });
  await savedPanel.waitFor();
  await settle(page, 350);
  await shot(page, 'saved-filters-1440.png');
  await context.close();
}

// 17. My cards at 1440 and phone views at 390.
{
  const { context, page } = await openPage({ width: 1440, height: 900 });
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Open board: Product launch' }).waitFor();
  await page.locator('header').getByRole('button', { name: 'My cards' }).click();
  await page.getByRole('heading', { name: 'My cards' }).waitFor();
  await settle(page, 450);
  await shot(page, 'my-cards-1440.png', { fullPage: true });
  await context.close();
}

{
  const { context, page } = await openPage({ width: 390, height: 844 }, { mobile: true, dpr: 2 });
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Open board: Product launch' }).waitFor();
  await page.locator('header').getByRole('button', { name: 'My cards' }).click();
  await page.getByRole('heading', { name: 'My cards' }).waitFor();
  await settle(page, 450);
  await shot(page, 'my-cards-390.png', { fullPage: true });

  await openBoard(page);
  await settle(page, 350);
  await shot(page, 'board-badges-390.png');

  await page.getByRole('button', { name: 'Open card: Refresh the pricing page' }).click();
  const dialog = page.getByRole('dialog', { name: 'Card: Refresh the pricing page' });
  await dialog.waitFor();
  await dialog.locator('.kando-scroll').evaluate((el) => {
    const target = Array.from(el.querySelectorAll('h3')).find((node) => node.textContent?.includes('Priority'));
    target?.scrollIntoView({ block: 'start' });
  });
  await page.waitForTimeout(450);
  await shot(page, 'card-pro-390.png');
  await context.close();
}

// 18. Local pro stage 2: automation, dashboard, timeline, reports, card history and workspace activity.
{
  const { context, page } = await openPage({ width: 1440, height: 1000 });
  await openBoard(page);
  await page.getByRole('button', { name: 'Board menu' }).click();
  await page.getByRole('menuitem', { name: 'Automation' }).click();
  const panel = page
    .getByRole('dialog')
    .filter({ has: page.getByRole('button', { name: 'Close automation' }) });
  await panel.waitFor();
  await settle(page, 450);
  await shot(page, 'automation-rules-1440.png');

  await panel.getByRole('button', { name: 'New rule' }).click();
  await panel.getByRole('textbox', { name: 'Rule name' }).fill('Ready to ship: notify Mira');
  await panel.getByRole('combobox', { name: 'Trigger', exact: true }).selectOption('card_moved_to_list');
  await panel.getByRole('combobox', { name: 'Trigger list' }).selectOption({ label: 'Ready to ship' });
  await panel.getByRole('button', { name: 'Add condition' }).click();
  await panel.getByRole('combobox', { name: 'Condition 1 type' }).selectOption('has_label');
  await panel.getByRole('combobox', { name: 'Condition 1 label' }).selectOption({ label: 'Rose' });
  await panel
    .locator('select[aria-label="Action 1 type"]')
    .selectOption('add_comment');
  await panel
    .getByRole('textbox', { name: 'Action 1 comment' })
    .fill('Ready for hand-off. Check the launch checklist before you start.');
  await panel.getByRole('button', { name: 'Add action' }).click();
  await panel.getByRole('combobox', { name: 'Action 2 type' }).selectOption('assign_member');
  await panel.getByRole('combobox', { name: 'Action 2 member' }).selectOption({ label: 'Mira' });
  await settle(page, 450);
  await shot(page, 'automation-builder-1440.png');

  await panel.getByRole('button', { name: 'Cancel' }).click();
  await panel.getByRole('tab', { name: /^Run log/ }).click();
  await panel.getByRole('list', { name: 'Automation run log' }).waitFor();
  await settle(page, 400);
  await shot(page, 'automation-run-log-1440.png');
  await context.close();
}

{
  const { context, page } = await openPage({ width: 1440, height: 1000 });
  await openBoard(page);
  await page.getByRole('tab', { name: 'Dashboard', exact: true }).click();
  await page.getByTestId('board-dashboard').waitFor();
  await settle(page, 450);
  await shot(page, 'dashboard-1440.png');
  await context.close();
}

{
  const { context, page } = await openPage({ width: 1440, height: 1000 });
  await openBoard(page);
  await page.getByRole('tab', { name: 'Timeline view' }).click();
  await page.getByTestId('timeline-view').waitFor();
  await page.getByRole('region', { name: 'Timeline chart, scroll horizontally' }).waitFor();
  await settle(page, 450);
  await shot(page, 'timeline-1440.png');
  await context.close();
}

{
  const { context, page } = await openPage({ width: 1440, height: 1000 });
  await page.goto(`${BASE}/#/reports`, { waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: 'Reports', level: 1 }).waitFor();
  await settle(page, 500);
  await shot(page, 'reports-1440.png');
  await context.close();
}

{
  const { context, page } = await openPage({ width: 1440, height: 1000 });
  await openBoard(page);
  await page.getByRole('button', { name: 'Open card: Design the onboarding checklist' }).click();
  const dialog = page.getByRole('dialog', { name: 'Card: Design the onboarding checklist' });
  await dialog.waitFor();
  const history = dialog.getByRole('region', { name: 'History' });
  await history.getByRole('button', { name: /^View version from / }).first().click();
  await history.scrollIntoViewIfNeeded();
  await settle(page, 450);
  await shot(page, 'card-history-1440.png');
  await context.close();
}

{
  const { context, page } = await openPage({ width: 1440, height: 1000 });
  await page.goto(`${BASE}/#/activity`, { waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: 'Activity', level: 1 }).waitFor();
  await settle(page, 500);
  await shot(page, 'workspace-activity-1440.png');
  await context.close();
}

{
  const { context, page } = await openPage({ width: 390, height: 844 }, { mobile: true, dpr: 2 });
  await openBoard(page);
  await page.getByRole('tab', { name: 'Dashboard', exact: true }).click();
  await page.getByTestId('board-dashboard').waitFor();
  await settle(page, 450);
  await shot(page, 'dashboard-390.png');

  await page.getByRole('tab', { name: 'Timeline view' }).click();
  await page.getByTestId('timeline-view').waitFor();
  await settle(page, 450);
  await shot(page, 'timeline-390.png');

  await page.getByRole('button', { name: 'Board menu' }).click();
  await page.getByRole('menuitem', { name: 'Automation' }).click();
  const panel = page
    .getByRole('dialog')
    .filter({ has: page.getByRole('button', { name: 'Close automation' }) });
  await panel.waitFor();
  await settle(page, 450);
  await shot(page, 'automation-rules-390.png');
  await panel.getByRole('button', { name: 'Close automation' }).click();
  await panel.waitFor({ state: 'hidden' });

  await page.goto(`${BASE}/#/reports`, { waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: 'Reports', level: 1 }).waitFor();
  await settle(page, 500);
  await shot(page, 'reports-390.png');

  await page.goto(`${BASE}/#/activity`, { waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: 'Activity', level: 1 }).waitFor();
  await settle(page, 500);
  await shot(page, 'workspace-activity-390.png');
  await context.close();
}

// 19. Trello import preview and imported board at 1440 and 390.
{
  const { context, page } = await openPage({ width: 1440, height: 900 });
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Import from Trello', exact: true }).click();
  const dialog = page
    .getByRole('dialog')
    .filter({ has: page.getByRole('heading', { name: 'Import from Trello' }) });
  await dialog.waitFor();
  await dialog.getByLabel('Trello export JSON file').setInputFiles('e2e/fixtures/trello-sample.json');
  await dialog.getByTestId('trello-import-preview').waitFor();
  await settle(page, 450);
  await shot(page, 'trello-import-1440.png');

  await dialog.getByRole('button', { name: 'Import board' }).click();
  await page.getByRole('button', { name: 'Edit board title' }).waitFor();
  await settle(page, 500);
  await shot(page, 'trello-imported-board-1440.png');
  await context.close();
}

{
  const { context, page } = await openPage({ width: 390, height: 844 }, { mobile: true, dpr: 2 });
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Import from Trello', exact: true }).click();
  const dialog = page
    .getByRole('dialog')
    .filter({ has: page.getByRole('heading', { name: 'Import from Trello' }) });
  await dialog.waitFor();
  await dialog.getByLabel('Trello export JSON file').setInputFiles('e2e/fixtures/trello-sample.json');
  await dialog.getByTestId('trello-import-preview').waitFor();
  await settle(page, 450);
  await shot(page, 'trello-import-390.png');

  await dialog.getByRole('button', { name: 'Import board' }).click();
  await page.getByRole('button', { name: 'Edit board title' }).waitFor();
  await settle(page, 500);
  await shot(page, 'trello-imported-board-390.png');
  await context.close();
}

await browser.close();

if (errors.length > 0) {
  console.error('Browser errors during capture:');
  for (const error of errors) console.error(`- ${error}`);
  process.exitCode = 1;
} else {
  console.log('All screenshots captured with no browser errors.');
}

async function expectVisible(locator) {
  await locator.waitFor({ state: 'visible', timeout: 8000 });
}
