import { chromium, request } from '@playwright/test';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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

function makeWav(seconds = 0.4, sampleRate = 8000) {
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
    buffer.writeInt16LE(Math.round(Math.sin((i / sampleRate) * 2 * Math.PI * 440) * 9000), 44 + i * 2);
  }
  return buffer;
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
  const sourceList = listByTitle(page, 'In progress');
  const handle = sourceList.getByRole('button', { name: 'Drag list In progress' });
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
  await page.getByRole('button', { name: 'My cards', exact: true }).click();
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

// 19b. Board UX and visual upgrade: backgrounds, list colors, covers, badges, media, Inbox, Planner and mobile nav.
{
  const { context, page } = await openPage({ width: 1440, height: 1000 });
  await openBoard(page);

  // Board settings background themes.
  await page.getByRole('button', { name: 'Board settings' }).click();
  const boardSettings = page.getByRole('dialog', { name: 'Board settings' });
  await boardSettings.waitFor();
  await boardSettings.getByRole('button', { name: 'Background: Aurora Mesh' }).scrollIntoViewIfNeeded();
  await settle(page, 400);
  await shot(page, 'board-backgrounds-1440.png');
  await page.keyboard.press('Escape');
  await boardSettings.waitFor({ state: 'hidden' });

  // Image cover and audio/video attachments on Press kit illustrations.
  await page.getByRole('button', { name: 'Open card: Press kit illustrations' }).click();
  const mediaDialog = page.getByRole('dialog', { name: 'Card: Press kit illustrations' });
  await mediaDialog.waitFor();
  await mediaDialog
    .locator('input[aria-label="Upload cover image"]')
    .setInputFiles('public/icons/icon-192.png');
  await mediaDialog.getByRole('img', { name: 'Current card cover' }).waitFor();
  await mediaDialog.locator('input[aria-label="Add attachment file"]').setInputFiles([
    { name: 'voice-note-clip.wav', mimeType: 'audio/wav', buffer: makeWav() },
    {
      name: 'launch-clip.webm',
      mimeType: 'video/webm',
      buffer: readFileSync('public/sample-video.webm'),
    },
  ]);
  await mediaDialog
    .getByRole('list', { name: 'Attachments' })
    .getByText('voice-note-clip.wav')
    .waitFor();
  await mediaDialog.getByRole('heading', { name: 'Attachments' }).evaluate((heading) => {
    const scroller = heading.closest('.kando-scroll');
    if (!scroller) return;
    const offset = heading.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    scroller.scrollTo({ top: scroller.scrollTop + offset - 82 });
  });
  await settle(page, 450);
  await shot(page, 'audio-player-1440.png');
  await page.keyboard.press('Escape');
  await mediaDialog.waitFor({ state: 'hidden' });

  // Color cover on Draft customer interview guide.
  await page.getByRole('button', { name: 'Open card: Draft customer interview guide' }).click();
  const colorDialog = page.getByRole('dialog', { name: 'Card: Draft customer interview guide' });
  await colorDialog.waitFor();
  await colorDialog.getByRole('button', { name: 'Cover: Fern' }).click();
  await page.keyboard.press('Escape');
  await colorDialog.waitFor({ state: 'hidden' });

  // Video cover and direct video link preview on Beta feedback round-up.
  await page.getByRole('button', { name: 'Open card: Beta feedback round-up' }).click();
  const videoDialog = page.getByRole('dialog', { name: 'Card: Beta feedback round-up' });
  await videoDialog.waitFor();
  await videoDialog.locator('#cover-video-link').fill(`${BASE}/sample-video.webm`);
  await videoDialog.getByRole('button', { name: 'Set video cover' }).click();
  await videoDialog.locator('#cover-video-link').waitFor();
  await page.waitForFunction(
    () => (document.querySelector('#cover-video-link'))?.value === '',
    null,
    { timeout: 8000 },
  );
  await videoDialog.locator('#card-link-url').fill(`${BASE}/sample-video.webm`);
  await videoDialog.getByRole('button', { name: 'Add link', exact: true }).click();
  await videoDialog.getByText('Link saved with a video preview.').waitFor();
  await videoDialog.getByRole('heading', { name: 'Video links' }).scrollIntoViewIfNeeded();
  await settle(page, 450);
  await shot(page, 'video-card-1440.png');
  await page.keyboard.press('Escape');
  await videoDialog.waitFor({ state: 'hidden' });

  await cardByTitle(page, 'Beta feedback round-up').scrollIntoViewIfNeeded();
  await settle(page, 400);
  await shot(page, 'board-covers-colors-1440.png');

  // Real Inbox page from the top-bar workspace menu.
  const workspaceMenu = page.locator('header').getByRole('button', { name: 'Workspace menu' });
  await workspaceMenu.click();
  await page.getByRole('menuitem', { name: 'Inbox', exact: true }).click();
  await page.getByRole('heading', { name: 'Inbox', exact: true }).waitFor();
  await settle(page, 450);
  await shot(page, 'inbox-page-1440.png');

  // Planner week view.
  await workspaceMenu.click();
  await page.getByRole('menuitem', { name: 'Planner', exact: true }).click();
  await page.getByRole('heading', { name: 'Planner', exact: true }).waitFor();
  await settle(page, 450);
  await shot(page, 'planner-1440.png');
  await context.close();
}

// Mobile board with colored covers and the fixed bottom navigation bar.
{
  const { context, page } = await openPage({ width: 390, height: 844 }, { mobile: true, dpr: 2 });
  await openBoard(page);

  await page.getByRole('button', { name: 'Open card: Press kit illustrations' }).click();
  const mobileCover = page.getByRole('dialog', { name: 'Card: Press kit illustrations' });
  await mobileCover.waitFor();
  await mobileCover.getByRole('button', { name: 'Cover: Iris' }).click();
  await page.keyboard.press('Escape');
  await mobileCover.waitFor({ state: 'hidden' });

  await page.getByRole('button', { name: 'Open card: Beta feedback round-up' }).click();
  const mobileVideo = page.getByRole('dialog', { name: 'Card: Beta feedback round-up' });
  await mobileVideo.waitFor();
  await mobileVideo.locator('#cover-video-link').fill(`${BASE}/sample-video.webm`);
  await mobileVideo.getByRole('button', { name: 'Set video cover' }).click();
  await page.waitForFunction(
    () => (document.querySelector('#cover-video-link'))?.value === '',
    null,
    { timeout: 8000 },
  );
  await page.keyboard.press('Escape');
  await mobileVideo.waitFor({ state: 'hidden' });

  await cardByTitle(page, 'Press kit illustrations').scrollIntoViewIfNeeded();
  await settle(page, 450);
  await shot(page, 'mobile-bottom-nav-390.png');
  await context.close();
}

// 20. Team server: sign-in, admin members, presence and notifications at 1440 and 390.
// Starts the Go server (server/kando) against a temp data folder and the built web app (dist).
{
  const TEAM_PORT = 18080;
  const TEAM_BASE = `http://127.0.0.1:${TEAM_PORT}`;
  const teamData = await mkdtemp(join(tmpdir(), 'kando-team-shots-'));
  // Local test update feed so the admin update banner and What's new screenshots
  // show the real flow without touching a published feed.
  const updateFeedBody = readFileSync('e2e/fixtures/updates.json');
  const updateFeedServer = createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/updates.json') {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(updateFeedBody);
      return;
    }
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('Not found.');
  });
  await new Promise((resolve) => updateFeedServer.listen(0, '127.0.0.1', resolve));
  const updateFeedAddress = updateFeedServer.address();
  const updateFeedPort = typeof updateFeedAddress === 'object' && updateFeedAddress ? updateFeedAddress.port : 0;
  const updateFeedUrl = `http://127.0.0.1:${updateFeedPort}/updates.json`;
  const teamServer = spawn(
    'server/kando',
    ['serve', '--port', String(TEAM_PORT), '--data-dir', teamData],
    {
      env: { ...process.env, KANDO_WEB_DIR: 'dist', KANDO_UPDATE_FEED: updateFeedUrl },
      stdio: 'ignore',
    },
  );
  let teamServerError = null;
  teamServer.on('error', (error) => {
    teamServerError = error;
  });

  const waitForTeam = async (url, attempts = 80) => {
    for (let index = 0; index < attempts; index += 1) {
      if (teamServerError) {
        throw new Error(
          'Could not start server/kando for team screenshots. Run "npm run build", "npm run sync:web" and "go build -o kando ." in server/ first.',
        );
      }
      try {
        const res = await fetch(url);
        if (res.ok) return;
      } catch {
        // Server still starting.
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error('Team server did not start for screenshots.');
  };

  const teamContexts = [];
  const openTeamPage = async (viewport, options = {}) => {
    const opened = await openPage(viewport, options);
    teamContexts.push(opened.context);
    return opened;
  };
  const waitOnline = async (page) => {
    await page.waitForFunction(
      () => document.querySelector('[data-testid="team-status"]')?.textContent?.includes('Online'),
      null,
      { timeout: 15000 },
    );
  };
  const teamAddCard = async (page, listTitle, title) => {
    const list = page
      .locator('[data-list-id]')
      .filter({ has: page.getByRole('button', { name: `Edit list title: ${listTitle}` }) });
    await list.getByRole('button', { name: `Add a card to ${listTitle}` }).click();
    const input = list.getByRole('textbox', { name: `New card title in ${listTitle}` });
    await input.fill(title);
    await input.press('Enter');
    await page.getByRole('button', { name: `Edit card title: ${title}` }).waitFor();
    await list.getByRole('button', { name: 'Cancel adding card' }).click();
  };
  const teamSignIn = async (page, email, password) => {
    await page.goto(`${TEAM_BASE}/`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('team-auth-title').waitFor();
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill(password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByTestId('team-bar').waitFor();
  };

  try {
    await waitForTeam(`${TEAM_BASE}/api/health`);

    // First-run setup wizard on the fresh server, at 390 and 1440. The phone
    // context only looks at step 1; the desktop context walks every step,
    // finishes on the checklist, then opens the workspace.
    const wizardPhone = await openTeamPage(
      { width: 390, height: 844 },
      { mobile: true, dpr: 2 },
    );
    await wizardPhone.page.goto(`${TEAM_BASE}/`, { waitUntil: 'domcontentloaded' });
    await wizardPhone.page.getByTestId('setup-wizard').waitFor();
    await settle(wizardPhone.page, 450);
    await shot(wizardPhone.page, 'setup-wizard-390.png');
    await wizardPhone.context.close();

    const wizard = await openTeamPage({ width: 1440, height: 900 });
    const wizardPage = wizard.page;
    await wizardPage.goto(`${TEAM_BASE}/`, { waitUntil: 'domcontentloaded' });
    await wizardPage.getByTestId('setup-wizard').waitFor();
    await settle(wizardPage, 450);
    await shot(wizardPage, 'setup-wizard-1440.png');
    await wizardPage.locator('#setup-name').fill('Ada Lovelace');
    await wizardPage.locator('#setup-email').fill('ada@example.com');
    await wizardPage.locator('#setup-password').fill('kando-team-1');
    await wizardPage.getByRole('button', { name: 'Create admin account' }).click();
    await wizardPage.getByTestId('setup-step-details').waitFor();
    await wizardPage.locator('#setup-server-name').fill('Studio Nine');
    await wizardPage.getByRole('radio', { name: /Invite only/ }).click();
    await wizardPage.getByRole('button', { name: 'Save and continue' }).click();
    await wizardPage.getByTestId('setup-step-address').waitFor();
    await settle(wizardPage, 450);
    await shot(wizardPage, 'setup-address-1440.png');
    await wizardPage.getByRole('button', { name: 'Finish setup' }).click();
    await wizardPage.getByTestId('setup-step-done').waitFor();
    await settle(wizardPage, 450);
    await shot(wizardPage, 'setup-checklist-1440.png');
    await wizardPage.setViewportSize({ width: 390, height: 844 });
    await settle(wizardPage, 500);
    await shot(wizardPage, 'setup-checklist-390.png');
    await wizardPage.setViewportSize({ width: 1440, height: 900 });
    await settle(wizardPage, 400);
    await wizardPage.getByRole('button', { name: 'Open my workspace' }).click();
    await wizardPage.getByTestId('team-bar').waitFor();
    await waitOnline(wizardPage);
    await wizard.context.close();

    // Seed the rest of the team through the real API: Ada is Admin; the rest are made in Admin.
    const seed = await request.newContext({ baseURL: TEAM_BASE });
    const adaAccount = {
      email: 'ada@example.com',
      displayName: 'Ada Lovelace',
      password: 'kando-team-1',
    };
    const seedLogin = await seed.post('/api/auth/login', {
      data: { email: adaAccount.email, password: adaAccount.password },
    });
    if (!seedLogin.ok()) throw new Error(`Team seed login failed: ${seedLogin.status()}`);
    const members = [
      { email: 'bob@example.com', displayName: 'Bob Chen', password: 'kando-team-2', role: 'Member' },
      { email: 'priya@example.com', displayName: 'Priya Nair', password: 'kando-team-3', role: 'Member' },
      { email: 'dan@example.com', displayName: 'Dan Okafor', password: 'kando-team-4', role: 'Observer' },
      { email: 'erin@example.com', displayName: 'Erin Moss', password: 'kando-team-5', role: 'Guest' },
    ];
    for (const member of members) {
      const res = await seed.post('/api/admin/members', { data: member });
      if (!res.ok()) throw new Error(`Team seed member failed: ${res.status()}`);
    }
    await seed.dispose();

    // Sign-in screen at both widths (signed out, accounts already exist).
    for (const [width, height, name, mobile] of [
      [1440, 900, 'team-signin-1440.png', false],
      [390, 844, 'team-signin-390.png', true],
    ]) {
      const { context, page } = await openTeamPage(
        { width, height },
        mobile ? { mobile: true, dpr: 2 } : {},
      );
      await page.goto(`${TEAM_BASE}/`, { waitUntil: 'domcontentloaded' });
      await page.getByTestId('team-auth-title').filter({ hasText: 'Sign in to' }).waitFor();
      await settle(page, 450);
      await shot(page, name);
      await context.close();
    }

    // Ada signs in, builds a small team board, and keeps the board open.
    const ada = await openTeamPage({ width: 1440, height: 900 });
    const adaPage = ada.page;
    await teamSignIn(adaPage, adaAccount.email, adaAccount.password);
    await adaPage.getByRole('button', { name: 'New board' }).first().click();
    const createDialog = adaPage.getByRole('dialog');
    await createDialog.getByRole('textbox', { name: 'Board title' }).fill('Team launch');
    await createDialog.getByRole('button', { name: 'Create board' }).click();
    await adaPage.getByRole('textbox', { name: 'First list title' }).fill('To do');
    await adaPage.getByRole('button', { name: 'Add first list' }).click();
    await listByTitle(adaPage, 'To do').waitFor();
    await teamAddCard(adaPage, 'To do', 'Draft launch brief');
    await teamAddCard(adaPage, 'To do', 'Collect beta feedback');
    for (const [listTitle, cardTitle] of [
      ['In progress', 'Ship the beta'],
      ['Done', 'Publish release notes'],
    ]) {
      await adaPage.getByRole('button', { name: 'Add a list' }).click();
      await adaPage.getByRole('textbox', { name: 'New list title' }).fill(listTitle);
      await adaPage.getByRole('button', { name: 'Add list', exact: true }).click();
      await listByTitle(adaPage, listTitle).waitFor();
      await teamAddCard(adaPage, listTitle, cardTitle);
    }
    await waitOnline(adaPage);
    await settle(adaPage, 500);

    // Admin area: members, roles and the active-user meter.
    await adaPage.getByRole('button', { name: 'Admin', exact: true }).click();
    const adminDialog = adaPage.getByRole('dialog');
    await adminDialog.getByTestId('entitlements-card').waitFor();
    await adminDialog.getByTestId('admin-member-row').first().waitFor();
    await settle(adaPage, 450);
    await shot(adaPage, 'team-admin-1440.png');
    await adaPage.setViewportSize({ width: 390, height: 844 });
    await settle(adaPage, 500);
    await adaPage.evaluate(() => {
      const dialog = document.querySelector('[role="dialog"]');
      const scroller = Array.from(dialog?.querySelectorAll('div') ?? []).find((el) =>
        el.classList.contains('overflow-y-auto'),
      );
      if (scroller) scroller.scrollTop = 600;
    });
    await settle(adaPage, 400);
    await shot(adaPage, 'team-admin-390.png');
    await adaPage.setViewportSize({ width: 1440, height: 900 });
    await settle(adaPage, 400);

    // Get your team in: invite-only sign-up, a created invite link with Copy,
    // and the free plan note. The panel is tall, so capture the top, the
    // invite section and the free plan note at each width.
    await adminDialog.getByRole('tab', { name: 'Get your team in' }).click();
    await adminDialog.getByTestId('get-team-in-panel').waitFor();
    await adminDialog.getByRole('button', { name: 'Create invite link' }).click();
    await adminDialog.getByTestId('created-invite').waitFor();
    await settle(adaPage, 450);
    const scrollTeamPanel = async (top) => {
      await adaPage.evaluate((value) => {
        const dialog = document.querySelector('[role="dialog"]');
        const scroller = Array.from(dialog?.querySelectorAll('div') ?? []).find((el) =>
          el.classList.contains('overflow-y-auto'),
        );
        if (!scroller) return;
        scroller.scrollTop = value === 'bottom' ? scroller.scrollHeight : value;
      }, top);
      await settle(adaPage, 400);
    };
    await scrollTeamPanel(0);
    await shot(adaPage, 'get-team-in-1440.png');
    await scrollTeamPanel(330);
    await shot(adaPage, 'get-team-in-invite-1440.png');
    await scrollTeamPanel('bottom');
    await shot(adaPage, 'get-team-in-free-note-1440.png');
    await adaPage.setViewportSize({ width: 390, height: 844 });
    await settle(adaPage, 500);
    await scrollTeamPanel(0);
    await shot(adaPage, 'get-team-in-390.png');
    await scrollTeamPanel(600);
    await shot(adaPage, 'get-team-in-invite-390.png');
    await scrollTeamPanel('bottom');
    await shot(adaPage, 'get-team-in-free-note-390.png');
    await adaPage.setViewportSize({ width: 1440, height: 900 });
    await settle(adaPage, 400);

    // Access from other devices and remote access guides.
    await adminDialog.getByRole('tab', { name: 'Access', exact: true }).click();
    await adminDialog.getByTestId('access-panel').waitFor();
    await adminDialog.getByTestId('access-listen').waitFor();
    await scrollTeamPanel(0);
    await shot(adaPage, 'access-other-devices-1440.png');
    const scrollToRemote = async () => {
      await adaPage.evaluate(() => {
        const target = document.querySelector('[data-testid="remote-access"]');
        target?.scrollIntoView({ block: 'start' });
      });
      await settle(adaPage, 400);
    };
    await scrollToRemote();
    await shot(adaPage, 'remote-access-1440.png');
    const scrollToDomain = async () => {
      await adaPage.evaluate(() => {
        const target = document.querySelector('[data-testid="domain-guide"]');
        target?.scrollIntoView({ block: 'start' });
      });
      await settle(adaPage, 400);
    };
    await scrollToDomain();
    await shot(adaPage, 'remote-access-domain-1440.png');
    await adaPage.setViewportSize({ width: 390, height: 844 });
    await settle(adaPage, 500);
    await scrollTeamPanel(0);
    await shot(adaPage, 'access-other-devices-390.png');
    await scrollToRemote();
    await shot(adaPage, 'remote-access-390.png');
    await scrollToDomain();
    await shot(adaPage, 'remote-access-domain-390.png');
    await adaPage.setViewportSize({ width: 1440, height: 900 });
    await settle(adaPage, 400);
    await adminDialog.getByRole('button', { name: 'Close admin' }).click();
    await adminDialog.waitFor({ state: 'hidden' });

    // Bob signs in and opens the same board: presence shows two people.
    const bob = await openTeamPage({ width: 1440, height: 900 });
    const bobPage = bob.page;
    await teamSignIn(bobPage, 'bob@example.com', 'kando-team-2');
    await bobPage.getByRole('button', { name: 'Open board: Team launch' }).click();
    await listByTitle(bobPage, 'To do').waitFor();
    await adaPage.getByTestId('team-presence').filter({ hasText: '2 people viewing this board' }).waitFor({ timeout: 15000 });
    await settle(adaPage, 500);
    await shot(adaPage, 'team-presence-1440.png');

    // A second session for Ada on a phone width sees the same board and presence.
    const adaPhone = await openTeamPage({ width: 390, height: 844 }, { mobile: true, dpr: 2 });
    await teamSignIn(adaPhone.page, adaAccount.email, adaAccount.password);
    await adaPhone.page.getByRole('button', { name: 'Open board: Team launch' }).click();
    await listByTitle(adaPhone.page, 'To do').waitFor();
    await adaPhone.page.getByTestId('team-presence').filter({ hasText: '2 people viewing this board' }).waitFor({ timeout: 15000 });
    await settle(adaPhone.page, 550);
    await shot(adaPhone.page, 'team-presence-390.png');

    // Bob mentions Ada in a comment; Ada gets an unread badge and the inbox entry.
    await bobPage.getByRole('button', { name: 'Open card: Draft launch brief' }).click();
    const bobCard = bobPage.getByRole('dialog', { name: 'Card: Draft launch brief' });
    await bobCard
      .getByPlaceholder(/Comment as Bob Chen/)
      .fill('@Ada Lovelace can you review the launch checklist before Friday?');
    await bobCard.getByRole('button', { name: 'Post comment' }).click();
    await bobCard.getByRole('list', { name: 'Comments' }).filter({ hasText: 'review the launch checklist' }).waitFor();
    await adaPage.getByTestId('team-unread').waitFor({ timeout: 12000 });
    await adaPage.getByRole('button', { name: /Notifications, 1 unread/ }).click();
    const inbox = adaPage.getByRole('dialog');
    await inbox.getByTestId('notification-item').first().waitFor();
    await settle(adaPage, 450);
    await shot(adaPage, 'team-notifications-1440.png');
    await adaPage.setViewportSize({ width: 390, height: 844 });
    await settle(adaPage, 500);
    await shot(adaPage, 'team-notifications-390.png');
    await adaPage.setViewportSize({ width: 1440, height: 900 });
    await adaPage.keyboard.press('Escape');
    await inbox.waitFor({ state: 'hidden' });

    // Admin update notice: banner, What's new with change list, and Admin → Updates.
    const updateBanner = adaPage.getByTestId('update-banner');
    await updateBanner.waitFor({ state: 'visible', timeout: 15000 });
    await settle(adaPage, 450);
    await shot(adaPage, 'updates-banner-1440.png');
    await updateBanner.getByRole('button', { name: "What's new" }).click();
    const whatsNewDialog = adaPage.getByRole('dialog', { name: "What's new in Kando 9.9.9" });
    await whatsNewDialog.waitFor({ state: 'visible' });
    await settle(adaPage, 450);
    await shot(adaPage, 'updates-whats-new-1440.png');
    await whatsNewDialog.getByRole('button', { name: "Close what's new" }).click();
    await whatsNewDialog.waitFor({ state: 'hidden' });
    await adaPage.getByRole('button', { name: 'Admin', exact: true }).click();
    const updatesAdminDialog = adaPage.getByRole('dialog');
    await updatesAdminDialog.getByTestId('entitlements-card').waitFor();
    await updatesAdminDialog.getByRole('tab', { name: 'Updates', exact: true }).click();
    await updatesAdminDialog.getByTestId('updates-panel').waitFor();
    await updatesAdminDialog.getByTestId('updates-current-version').waitFor();
    await settle(adaPage, 500);
    await shot(adaPage, 'admin-updates-1440.png');
    await updatesAdminDialog.getByRole('button', { name: 'Close admin' }).click();
    await updatesAdminDialog.waitFor({ state: 'hidden' });
  } finally {
    for (const context of teamContexts) {
      await context.close().catch(() => {});
    }
    teamServer.kill('SIGTERM');
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 2000);
      teamServer.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
    });
    await new Promise((resolve) => updateFeedServer.close(resolve));
    await rm(teamData, { recursive: true, force: true }).catch(() => {});
  }
}

// 21. Hosted mode: sign-up, pricing, plan & billing and owner console at 1440 and 390.
// Starts the Go server in hosted mode with the built-in test billing provider and
// the console email sender. No external account, key, charge or email is used.
{
  const HOSTED_PORT = 18081;
  const HOSTED_BASE = `http://127.0.0.1:${HOSTED_PORT}`;
  const hostedData = await mkdtemp(join(tmpdir(), 'kando-hosted-shots-'));
  const hostedEnv = { ...process.env };
  for (const key of [
    'STRIPE_SECRET_KEY',
    'STRIPE_WEBHOOK_SECRET',
    'STRIPE_PRICE_PRO',
    'STRIPE_PRICE_TEAM',
    'KANDO_BILLING_PROVIDER',
    'KANDO_SMTP_HOST',
    'KANDO_OPERATOR_EMAILS',
    'KANDO_LICENSE_SEED',
  ]) {
    delete hostedEnv[key];
  }
  const hostedServer = spawn(
    'server/kando',
    ['serve', '--port', String(HOSTED_PORT), '--data-dir', hostedData],
    {
      env: {
        ...hostedEnv,
        KANDO_WEB_DIR: 'dist',
        KANDO_MODE: 'hosted',
        KANDO_LICENSE_SEED: 'kando-seed-screenshots-0123456789abcdef0123456789',
        KANDO_OPERATOR_EMAILS: 'owner@kando.test',
        KANDO_BASE_URL: HOSTED_BASE,
      },
      stdio: 'ignore',
    },
  );
  let hostedServerError = null;
  hostedServer.on('error', (error) => {
    hostedServerError = error;
  });
  const waitForHosted = async (url, attempts = 80) => {
    for (let index = 0; index < attempts; index += 1) {
      if (hostedServerError) {
        throw new Error(
          'Could not start server/kando for hosted screenshots. Run "npm run build", "npm run sync:web" and "go build -o kando ." in server/ first.',
        );
      }
      try {
        const res = await fetch(url);
        if (res.ok) return;
      } catch {
        // Server still starting.
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error('Hosted server did not start for screenshots.');
  };
  const hostedContexts = [];
  const openHostedPage = async (viewport, options = {}) => {
    const opened = await openPage(viewport, options);
    hostedContexts.push(opened.context);
    return opened;
  };
  const hostedSignIn = async (page, email, password) => {
    await page.goto(`${HOSTED_BASE}/`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('team-auth-title').waitFor();
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill(password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByTestId('team-bar').waitFor({ timeout: 15000 });
  };

  try {
    await waitForHosted(`${HOSTED_BASE}/api/health`);

    // Seed the hosted server through its real API.
    const seedApi = await request.newContext({ baseURL: HOSTED_BASE });
    const okSignup = async (data) => {
      const res = await seedApi.post('/api/auth/signup', { data });
      if (!res.ok()) throw new Error(`Hosted seed signup failed: ${res.status()}`);
    };
    await okSignup({ email: 'owner@kando.test', displayName: 'Maya Owner', password: 'kando-owner-1', workspaceName: 'Kando HQ' });

    // Acme Studio: paid Team plan (flat $30/month), 4 active users, two paid invoices.
    const acme = await request.newContext({ baseURL: HOSTED_BASE });
    const acmeSignup = await acme.post('/api/auth/signup', {
      data: { email: 'alice@acme.test', displayName: 'Alice Morgan', password: 'kando-acme-1', workspaceName: 'Acme Studio' },
    });
    if (!acmeSignup.ok()) throw new Error(`Acme signup failed: ${acmeSignup.status()}`);
    const checkout = await (
      await acme.post('/api/billing/checkout', { data: { plan: 'team' } })
    ).json();
    if (!checkout.sessionId) throw new Error('Hosted seed: test checkout did not start');
    await acme.post(`/api/billing/test/session/${checkout.sessionId}/complete`);
    await acme.post('/api/billing/test/renew');
    for (const [email, name] of [
      ['ben@acme.test', 'Ben Carter'],
      ['chloe@acme.test', 'Chloe Park'],
      ['devon@acme.test', 'Devon Reed'],
    ]) {
      const created = await acme.post('/api/admin/members', {
        data: { email, displayName: name, password: 'kando-acme-2', role: 'Member' },
      });
      if (!created.ok()) throw new Error(`Acme member seed failed: ${created.status()}`);
      const memberCtx = await request.newContext({ baseURL: HOSTED_BASE });
      await memberCtx.post('/api/auth/login', { data: { email, password: 'kando-acme-2' } });
      await memberCtx.dispose();
    }
    await acme.dispose();

    // Northwind Lab: a Free workspace next to Acme Studio in the owner console.
    await okSignup({ email: 'nora@northwind.test', displayName: 'Nora Blake', password: 'kando-north-1', workspaceName: 'Northwind Lab' });

    // Waiting-list entries, then back to open sign-up for the sign-up screenshot.
    const ownerApi = await request.newContext({ baseURL: HOSTED_BASE });
    await ownerApi.post('/api/auth/login', { data: { email: 'owner@kando.test', password: 'kando-owner-1' } });
    await ownerApi.put('/api/owner/settings', { data: { signupMode: 'waitlist' } });
    for (const data of [
      { email: 'sam@studionine.test', displayName: 'Sam Rivera', password: 'kando-wait-1', workspaceName: 'Studio Nine' },
      { email: 'lee@craft.test', displayName: 'Lee Park', password: 'kando-wait-2', workspaceName: 'Craft & Co' },
    ]) {
      const waitCtx = await request.newContext({ baseURL: HOSTED_BASE });
      await waitCtx.post('/api/auth/signup', { data });
      await waitCtx.dispose();
    }
    await ownerApi.put('/api/owner/settings', { data: { signupMode: 'open' } });
    await ownerApi.post('/api/owner/keys', {
      data: { customer: 'Harbor Studio', email: 'buyer@harbor.test', expires: '2027-12-31' },
    });
    await ownerApi.dispose();
    await seedApi.dispose();

    // Hosted sign-up screen (workspace name, name, email, password) at both widths.
    for (const [width, height, name, mobile] of [
      [1440, 900, 'hosted-signup-1440.png', false],
      [390, 844, 'hosted-signup-390.png', true],
    ]) {
      const { context, page } = await openHostedPage(
        { width, height },
        mobile ? { mobile: true, dpr: 2 } : {},
      );
      await page.goto(`${HOSTED_BASE}/`, { waitUntil: 'domcontentloaded' });
      await page.getByTestId('team-auth-title').waitFor();
      await page.getByRole('button', { name: 'Create a free workspace' }).click();
      await page.locator('#auth-workspace-name').waitFor();
      await page.locator('#auth-workspace-name').fill('Studio Nine');
      await page.locator('#auth-display-name').fill('Ada Lovelace');
      await page.locator('#auth-email').fill('ada@studionine.test');
      await page.locator('#auth-password').fill('kando-demo-1');
      await settle(page, 450);
      await shot(page, name);
      await context.close();
    }

    // Public read-only pricing page at both widths (full page, all three plans).
    for (const [width, height, name, mobile] of [
      [1440, 900, 'pricing-1440.png', false],
      [390, 844, 'pricing-390.png', true],
    ]) {
      const { context, page } = await openHostedPage(
        { width, height },
        mobile ? { mobile: true, dpr: 2 } : {},
      );
      await page.goto(`${HOSTED_BASE}/pricing`, { waitUntil: 'networkidle' });
      await page.getByTestId('pricing-page').waitFor();
      await page.getByTestId('plan-card-pro').waitFor();
      await page.getByTestId('plan-card-team').waitFor();
      await settle(page, 450);
      await shot(page, name, { fullPage: true });
      await context.close();
    }

    // Plan & billing page for the Acme Studio Admin (Team plan, invoices, test actions).
    for (const [width, height, name, mobile] of [
      [1440, 900, 'hosted-billing-1440.png', false],
      [390, 844, 'hosted-billing-390.png', true],
    ]) {
      const { context, page } = await openHostedPage(
        { width, height },
        mobile ? { mobile: true, dpr: 2 } : {},
      );
      await hostedSignIn(page, 'alice@acme.test', 'kando-acme-1');
      await page.goto(`${HOSTED_BASE}/billing`, { waitUntil: 'networkidle' });
      await page.getByTestId('billing-current-plan').waitFor();
      await page.getByTestId('billing-plan-name').filter({ hasText: 'Team' }).waitFor();
      await page.getByTestId('billing-invoice-row').first().waitFor();
      await settle(page, 500);
      await shot(page, name, { fullPage: true });
      await context.close();
    }

    // Owner console for the operator account at both widths.
    for (const [width, height, name, mobile] of [
      [1440, 900, 'owner-console-1440.png', false],
      [390, 844, 'owner-console-390.png', true],
    ]) {
      const { context, page } = await openHostedPage(
        { width, height },
        mobile ? { mobile: true, dpr: 2 } : {},
      );
      await hostedSignIn(page, 'owner@kando.test', 'kando-owner-1');
      await page.goto(`${HOSTED_BASE}/owner`, { waitUntil: 'networkidle' });
      await page.getByTestId('owner-workspaces').waitFor();
      await page.getByTestId('owner-workspace-row').first().waitFor();
      await page.getByTestId('owner-outbox-row').first().waitFor();
      await settle(page, 500);
      await shot(page, name, { fullPage: true });
      await context.close();
    }
  } finally {
    for (const context of hostedContexts) {
      await context.close().catch(() => {});
    }
    hostedServer.kill('SIGTERM');
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 2000);
      hostedServer.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
    });
    await rm(hostedData, { recursive: true, force: true }).catch(() => {});
  }
}

// Sprint: card move, unified shell, compact home, inbox, inline status and dark contrast.
{
  const { context, page } = await openPage({ width: 1440, height: 900 });
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Open board: Product launch' }).waitFor();
  await settle(page);
  await shot(page, 'sprint-home-1440.png');
  await openBoard(page);
  await settle(page);
  await shot(page, 'sprint-board-1440.png');
  const backlog = listByTitle(page, 'Backlog');
  await backlog.getByRole('button', { name: 'Add a card to Backlog' }).click();
  const composer = backlog.getByRole('textbox', { name: 'New card title in Backlog' });
  await composer.fill('Sprint status check');
  await composer.press('Enter');
  await cardByTitle(page, 'Sprint status check').waitFor();
  const status = page.getByRole('status', { name: 'Notification' });
  await status.waitFor();
  await settle(page, 200);
  await shot(page, 'sprint-inline-status-1440.png');
  await status.getByRole('button', { name: 'Dismiss notification' }).click();
  await page.getByRole('button', { name: 'All boards' }).click();
  await page.getByTestId('home-view').waitFor();
  await settle(page);
  await shot(page, 'sprint-home-recent-1440.png');
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await palette.getByRole('textbox', { name: 'Search commands' }).fill('theme');
  await palette.getByRole('option', { name: /Switch to dark theme/ }).click();
  await page.waitForTimeout(200);
  await settle(page);
  await shot(page, 'sprint-home-dark-1440.png');
  await openBoard(page);
  await settle(page);
  await shot(page, 'sprint-board-dark-1440.png');
  await context.close();
}
{
  const { context, page } = await openPage({ width: 1280, height: 800 });
  await openBoard(page);
  await page.getByRole('button', { name: 'All boards' }).click();
  await page.getByTestId('home-view').waitFor();
  await settle(page);
  await shot(page, 'sprint-home-recent-1280.png');
  await context.close();
}
{
  const { context, page } = await openPage({ width: 390, height: 844 }, { mobile: true, dpr: 2 });
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Open board: Product launch' }).waitFor();
  await settle(page);
  await shot(page, 'sprint-home-mobile-390.png');
  await context.close();
}

// Resizable side-by-side Inbox, Planner and Board panes: light, dark, 1280 and mid-transition frames.
{
  const { context, page } = await openPage({ width: 1440, height: 900 });
  await openBoard(page);
  await settle(page, 450);
  await shot(page, 'panes-1440-light.png');

  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await palette.getByRole('textbox', { name: 'Search commands' }).fill('theme');
  await palette.getByRole('option', { name: /Switch to dark theme/ }).click();
  await page.waitForTimeout(250);
  await settle(page, 450);
  await shot(page, 'panes-1440-dark.png');
  await context.close();
}
{
  const { context, page } = await openPage({ width: 1280, height: 800 });
  await openBoard(page);
  await settle(page, 450);
  await shot(page, 'panes-1280-light.png');
  await context.close();
}
{
  const { context, page } = await openPage({ width: 1440, height: 900 });
  await openBoard(page);
  await settle(page, 450);
  const client = await context.newCDPSession(page);
  await client.send('Animation.enable');
  await client.send('Animation.setPlaybackRate', { playbackRate: 0.15 });
  await page.getByTestId('pane-toggle-inbox').click();
  await page.waitForTimeout(200);
  const closingWidth = await page
    .locator('[data-pane="inbox"]')
    .evaluate((element) => Math.round(element.getBoundingClientRect().width));
  console.log(`mid-transition closing inbox width: ${closingWidth}px`);
  await shot(page, 'panes-transition-closing-1440.png');
  await page.waitForTimeout(1700);
  await page.getByTestId('pane-toggle-inbox').click();
  await page.waitForTimeout(200);
  const openingWidth = await page
    .locator('[data-pane="inbox"]')
    .evaluate((element) => Math.round(element.getBoundingClientRect().width));
  console.log(`mid-transition opening inbox width: ${openingWidth}px`);
  await shot(page, 'panes-transition-opening-1440.png');
  await page.waitForTimeout(1700);
  await client.send('Animation.setPlaybackRate', { playbackRate: 1 });
  await client.send('Animation.disable');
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
