import { chromium } from '@playwright/test';
import { readFileSync, mkdirSync } from 'node:fs';

const LOCAL = 'http://127.0.0.1:5173';
const SERVER = 'http://127.0.0.1:8080';
const FEED = 'http://127.0.0.1:18888/updates.json';
const appVersion = JSON.parse(readFileSync('package.json', 'utf8')).version;
mkdirSync('screenshots', { recursive: true });

const browser = await chromium.launch();
const results = [];
const allErrors = [];

function assert(condition, message) {
  if (!condition) throw new Error(`CHECK FAILED: ${message}`);
}

async function shot(page, name) {
  await page.waitForTimeout(280);
  await page.screenshot({ path: `screenshots/${name}` });
  console.log(`  saved screenshots/${name}`);
}

function track(page, label) {
  page.on('console', (message) => {
    if (message.type() === 'error') allErrors.push(`${label} console: ${message.text()}`);
  });
  page.on('pageerror', (error) => allErrors.push(`${label} pageerror: ${error.message}`));
}

async function seedManyBoards(page) {
  await page.evaluate(async () => {
    const state = await new Promise((resolve, reject) => {
      const open = indexedDB.open('kando-local', 1);
      open.onerror = () => reject(open.error);
      open.onupgradeneeded = () => {
        if (!open.result.objectStoreNames.contains('workspace')) {
          open.result.createObjectStore('workspace');
        }
      };
      open.onsuccess = () => {
        const tx = open.result.transaction('workspace', 'readonly');
        const get = tx.objectStore('workspace').get('state');
        get.onsuccess = () => resolve(get.result);
        get.onerror = () => reject(get.error);
      };
    });
    const base = structuredClone(state.boards.find((board) => board.id === 'board-product-launch') ?? state.boards[0]);
    const workspaceId = state.workspaces[0]?.id ?? 'workspace';
    const now = new Date().toISOString();
    for (let index = 1; index <= 105; index += 1) {
      const id = `seed-board-${index}`;
      if (state.boards.some((board) => board.id === id)) continue;
      const title =
        index === 42
          ? 'Atlas planning board'
          : index === 77
            ? 'Quarterly review'
            : `Programme board ${String(index).padStart(3, '0')}`;
      const description =
        index === 42
          ? 'A quiet home for omega-needle planning across teams'
          : `Seeded workspace board ${index} for the many-board switcher check`;
      state.boards.push({
        ...base,
        id,
        title,
        description,
        workspaceId,
        collectionId: null,
        starred: index === 77 || index === 5,
        archived: false,
        lists: [],
        createdAt: now,
        updatedAt: now,
      });
    }
    state.recentBoardIds = [];
    state.updatedAt = now;
    await new Promise((resolve, reject) => {
      const open = indexedDB.open('kando-local', 1);
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const tx = open.result.transaction('workspace', 'readwrite');
        tx.objectStore('workspace').put(state, 'state');
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      };
    });
  });
}

// ---------------------------------------------------------------------------
// 1. Team server: update dialog retry path and stale failure hidden after install.
// ---------------------------------------------------------------------------
console.log('Team server checks (1440)...');
const teamContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const teamPage = await teamContext.newPage();
track(teamPage, 'team-1440');
await teamPage.goto(`${SERVER}/`);
await teamPage.getByTestId('setup-wizard').waitFor();
await teamPage.locator('#setup-name').fill('Ada Admin');
await teamPage.locator('#setup-email').fill('ada@example.com');
await teamPage.locator('#setup-password').fill('password-ada-1');
await teamPage.getByRole('button', { name: 'Create admin account' }).click();
await teamPage.locator('#setup-server-name').waitFor();
await teamPage.locator('#setup-server-name').fill('Ada Studio');
await teamPage.getByRole('radio', { name: /Invite only/ }).click();
await teamPage.getByRole('button', { name: 'Save and continue' }).click();
await teamPage.getByRole('button', { name: 'Finish setup' }).click();
await teamPage.getByRole('button', { name: 'Open my workspace' }).click();
await teamPage.getByTestId('team-bar').waitFor();

// Open Admin > Updates > What's new and fail an apply against the 404 fixture archive.
await teamPage.getByRole('button', { name: 'Admin', exact: true }).click();
const adminDialog = teamPage.getByRole('dialog');
await adminDialog.getByTestId('entitlements-card').waitFor();
await adminDialog.getByRole('tab', { name: 'Updates', exact: true }).click();
const panel = adminDialog.getByTestId('updates-panel');
await panel.getByRole('button', { name: /What's new in 1\.2\.0/ }).click();
const whatsNew = teamPage.getByRole('dialog', { name: "What's new in Kando 1.2.0" });
await whatsNew.waitFor();
await whatsNew.getByRole('button', { name: 'Update now' }).click();
const confirm = whatsNew.getByRole('group', { name: 'Confirm update' });
await confirm.waitFor();
await confirm.getByRole('button', { name: 'Update now' }).click();
const failure = whatsNew.getByTestId('update-result');
await failure.waitFor({ timeout: 30_000 });
const failureText = await failure.innerText();
assert(failureText.includes('Update failed'), `update failure text: ${failureText}`);
assert(failureText.includes('HTTP 404'), `update failure HTTP 404: ${failureText}`);
assert(await whatsNew.getByRole('button', { name: 'Try again' }).isVisible(), 'Try again button visible after failure');
// Retry path: Try again must show the confirm box again with a clean failed state.
await whatsNew.getByRole('button', { name: 'Try again' }).click();
await confirm.waitFor();
assert(!(await confirm.getByRole('button', { name: 'Update now' }).isDisabled()), 'retry confirm Update now enabled');
assert((await failure.count()) === 0, 'failed result hidden while retry confirm is open');
await shot(teamPage, 'stage13-1440-update-retry.png');
await confirm.getByRole('button', { name: 'Cancel' }).click();
await whatsNew.getByRole('button', { name: /Close what's new/ }).click();
results.push('1440 update dialog retry path: Try again opens Confirm update with clean state (screenshot)');

// Stale failure hidden after install; a fresh check finding a newer release clears the failure.
const latest120 = {
  version: '1.2.0',
  date: '2026-12-17',
  title: 'A calmer board and safer updates',
  summary: 'Fresh release details.',
  changes: [{ heading: 'Updates', items: ['A fresh release.'] }],
};
const latest130 = {
  ...latest120,
  version: '1.3.0',
  title: 'A newer release',
  summary: 'A newer release for the clear-on-check check.',
};
const failed120 = {
  version: '1.2.0',
  at: '2026-12-17T10:00:00Z',
  status: 'failed',
  message: 'Update failed, Kando is still on 1.1.0: the update download failed with HTTP 404',
};
const failed110 = {
  version: '1.1.0',
  at: '2026-12-16T10:00:00Z',
  status: 'failed',
  message: 'Update failed, Kando is still on 1.0.0: the update download failed with HTTP 410',
};
const baseStatus = {
  hosted: false,
  supported: true,
  currentVersion: '1.2.0',
  platform: 'linux-amd64',
  feedUrl: FEED,
  lastCheckedAt: '2026-12-17T10:00:00Z',
  applying: false,
};
const staleStatus = {
  ...baseStatus,
  available: false,
  dismissed: false,
  latest: latest120,
  lastResult: failed120,
  history: [failed120, failed110],
};
const clearedStatus = {
  ...baseStatus,
  available: true,
  dismissed: false,
  latest: latest130,
  lastResult: null,
  history: [failed120, failed110],
};
let checked = false;
await teamPage.route(/\/api\/admin\/updates(?:\/check)?$/, async (route) => {
  const request = route.request();
  if (request.method() === 'POST') {
    checked = true;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(clearedStatus) });
    return;
  }
  await route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(checked ? clearedStatus : staleStatus),
  });
});
await teamPage.reload();
await teamPage.getByTestId('team-bar').waitFor();
await teamPage.getByRole('button', { name: 'Admin', exact: true }).click();
const staleAdmin = teamPage.getByRole('dialog');
await staleAdmin.getByTestId('entitlements-card').waitFor();
await staleAdmin.getByRole('tab', { name: 'Updates', exact: true }).click();
const stalePanel = staleAdmin.getByTestId('updates-panel');
await stalePanel.getByTestId('updates-current-version').waitFor();
assert((await stalePanel.getByTestId('updates-current-version').innerText()) === 'Kando 1.2.0', 'current version 1.2.0');
assert((await stalePanel.getByTestId('updates-last-result').count()) === 0, 'stale failed result hidden after install');
assert((await stalePanel.getByTestId('update-history-entry').count()) === 2, 'failed entries kept in history');
assert((await stalePanel.getByTestId('updates-available').innerText()).includes('Kando 1.2.0 is up to date'), 'up to date copy');
await shot(teamPage, 'stage13-1440-stale-hidden.png');
await stalePanel.getByRole('button', { name: 'Check for updates' }).click();
await teamPage.waitForFunction(
  () => document.querySelector('[data-testid="updates-available"]')?.textContent?.includes('Kando 1.3.0 is available'),
);
assert((await stalePanel.getByTestId('updates-last-result').count()) === 0, 'check clears failure presentation');
assert((await stalePanel.getByTestId('update-history-entry').count()) === 2, 'history still shows two entries after check');
assert((await stalePanel.getByTestId('updates-check-message').count()) === 0, 'no check message after success');
await shot(teamPage, 'stage13-1440-stale-cleared.png');
results.push('1440 stale failure hidden after install + Check for updates clear (screenshots)');
await teamContext.close();

// ---------------------------------------------------------------------------
// 2. Local app at 1440, 1280, 1024 and 390.
// ---------------------------------------------------------------------------
for (const viewport of [
  { width: 1440, height: 900 },
  { width: 1280, height: 800 },
  { width: 1024, height: 768 },
  { width: 390, height: 844 },
]) {
  const width = viewport.width;
  console.log(`Local checks at ${width}...`);
  const context = await browser.newContext({
    viewport,
    ...(width === 390 ? { isMobile: true, hasTouch: true } : {}),
  });
  const page = await context.newPage();
  track(page, `local-${width}`);
  await page.goto(`${LOCAL}/`);
  await page.getByRole('button', { name: 'Open board: Product launch' }).first().waitFor();
  await seedManyBoards(page);
  await page.reload();
  await page.getByRole('button', { name: 'Open board: Product launch' }).first().waitFor();
  await page.waitForTimeout(350);

  // Footer: real version, never v3.0, no reset link in the normal app.
  const version = await page.getByTestId('home-version').innerText();
  assert(version.trim() === `Kando · v${appVersion}`, `${width} footer version is "${version}"`);
  const homeText = await page.getByTestId('home-view').innerText();
  assert(!homeText.includes('v3.0'), `${width} home does not say v3.0`);
  assert((await page.locator('footer').getByRole('button', { name: /Reset sample data/i }).count()) === 0, `${width} footer has no reset`);
  assert((await page.getByTestId('home-view').getByRole('button', { name: /Reset sample data/i }).count()) === 0, `${width} home has no reset`);
  await shot(page, `stage13-${width}-home.png`);
  results.push(`${width} footer shows "${version.trim()}" and no reset link`);

  // Board switcher: many boards, scroll, search title/description, keyboard switching, recent, Escape, outside.
  const trigger = page.locator('header').getByRole('button', { name: /^Switch board:/ });
  await trigger.click();
  const panel = page.getByTestId('board-switcher-panel');
  await panel.waitFor();
  const search = panel.getByRole('searchbox', { name: 'Search boards' });
  assert(await search.evaluate((el) => el === document.activeElement), `${width} search focused on open`);
  const allCount = await panel.getByTestId('board-section-all').getByRole('option').count();
  assert(allCount >= 100, `${width} all boards has ${allCount} options`);
  const scroll = await panel.getByRole('listbox', { name: 'Boards' }).evaluate((el) => ({
    overflowY: getComputedStyle(el).overflowY,
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
  }));
  assert(scroll.overflowY === 'auto' && scroll.scrollHeight > scroll.clientHeight, `${width} all boards list scrolls`);
  await shot(page, `stage13-${width}-switcher-many.png`);

  await search.fill('omega-needle');
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="board-switcher-panel"] [role="option"]').length === 1,
  );
  assert(await panel.getByRole('option', { name: 'Atlas planning board' }).isVisible(), `${width} description search finds Atlas`);
  await shot(page, `stage13-${width}-switcher-search.png`);

  await search.fill('Programme board 10');
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="board-switcher-panel"] [role="option"]').length === 6,
  );
  await search.press('ArrowDown');
  assert(
    (await panel.locator('[data-active="true"]').getAttribute('aria-label')) === 'Programme board 101',
    `${width} ArrowDown moves to next board`,
  );
  await search.press('ArrowUp');
  assert(
    (await panel.locator('[data-active="true"]').getAttribute('aria-label')) === 'Programme board 100',
    `${width} ArrowUp moves to previous board`,
  );
  await search.press('ArrowDown');
  await search.press('Enter');
  await page.waitForFunction(() => !document.querySelector('[data-testid="board-switcher-panel"]'));
  await page.waitForFunction(() => location.hash.includes('/board/seed-board-101'));
  await page
    .locator('header')
    .getByRole('button', { name: 'Switch board: Programme board 101' })
    .waitFor();
  results.push(`${width} switcher: ${allCount} All boards options, scrollable, description search, ArrowUp/Down + Enter switching`);

  // Recent order: Programme board 101, then Atlas; Escape and outside click close.
  await trigger.click();
  await panel.waitFor();
  await page.waitForFunction(() => document.activeElement?.getAttribute('type') === 'search');
  await panel.getByRole('searchbox', { name: 'Search boards' }).fill('Atlas');
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="board-switcher-panel"] [role="option"]').length === 1,
  );
  await search.press('Enter');
  await page.waitForFunction(() => location.hash.includes('/board/seed-board-42'));
  await trigger.click();
  await panel.waitFor();
  const recentLabels = await panel
    .getByTestId('board-section-recent')
    .getByRole('option')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label')));
  assert(
    recentLabels.join('|') === 'Atlas planning board|Programme board 101',
    `${width} recent order is ${recentLabels.join('|')}`,
  );
  await search.press('Escape');
  await page.waitForFunction(() => !document.querySelector('[data-testid="board-switcher-panel"]'));
  await page.waitForFunction(() =>
    (document.activeElement?.getAttribute('aria-label') ?? '').startsWith('Switch board:'),
  );
  await trigger.click();
  await panel.waitFor();
  await page.mouse.click(2, Math.floor(viewport.height / 2));
  await page.waitForFunction(() => !document.querySelector('[data-testid="board-switcher-panel"]'));
  results.push(`${width} recent order newest first; Escape restores focus; click outside closes`);

  // Workspace menu keeps every destination; no flat board list.
  const menuButton = page.locator('header').getByRole('button', { name: 'Workspace menu' });
  assert(await menuButton.isVisible(), `${width} Workspace menu button visible`);
  await menuButton.click();
  const menu = page.getByRole('menu', { name: 'Workspace menu' });
  await menu.waitFor();
  for (const name of ['Boards', 'Inbox', 'Planner', 'My cards', 'Reports', 'Activity', 'Archive', 'Workspace settings']) {
    assert(await menu.getByRole('menuitem', { name, exact: true }).isVisible(), `${width} menu has ${name}`);
  }
  assert((await menu.getByRole('menuitem', { name: /^Open board:/ }).count()) === 0, `${width} menu has no board list`);
  await shot(page, `stage13-${width}-workspace-menu.png`);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('[role="menu"][aria-label="Workspace menu"]'));

  const pick = async (name) => {
    await menuButton.click();
    await menu.waitFor();
    await menu.getByRole('menuitem', { name, exact: true }).click();
    await page.waitForFunction(() => !document.querySelector('[role="menu"][aria-label="Workspace menu"]'));
  };
  await pick('Inbox');
  await page.getByTestId('inbox-view').waitFor();
  await pick('Planner');
  await page.getByTestId('planner-view').waitFor();
  await pick('My cards');
  await page.getByRole('heading', { name: 'My cards', exact: true }).waitFor();
  await pick('Reports');
  await page.getByRole('heading', { name: 'Reports', exact: true }).waitFor();
  await pick('Activity');
  await page.getByRole('heading', { name: 'Activity', exact: true }).waitFor();
  await pick('Archive');
  await page.getByRole('dialog', { name: 'Archived boards & items' }).waitFor();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('[role="dialog"][aria-label="Archived boards & items"]'));
  await pick('Workspace settings');
  await page.getByRole('dialog', { name: 'Workspace settings' }).waitFor();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('[role="dialog"][aria-label="Workspace settings"]'));
  await pick('Boards');
  await page.getByTestId('home-view').waitFor();
  results.push(`${width} Workspace menu reaches all 8 destinations`);

  // Settings still keeps Reset sample data.
  await page.locator('header').getByRole('button', { name: /^Open settings\./ }).first().click();
  const settings = page.getByRole('dialog');
  await settings.waitFor();
  assert(await settings.getByRole('button', { name: 'Reset sample data' }).isVisible(), `${width} Settings keeps reset`);
  await page.keyboard.press('Escape');
  await settings.waitFor({ state: 'detached' });
  results.push(`${width} Settings still offers Reset sample data`);

  if (width >= 1024) {
    // Board workspace: drag Inbox/Planner divider deep right to close Planner like a drawer.
    await trigger.click();
    await panel.waitFor();
    await panel.getByRole('searchbox', { name: 'Search boards' }).fill('Programme board 101');
    await page.waitForFunction(
      () => document.querySelectorAll('[data-testid="board-switcher-panel"] [role="option"]').length === 1,
    );
    await search.press('Enter');
    await page.getByTestId('workspace-panes').waitFor();
    await page.locator('[data-pane="planner"]').waitFor();
    await page.waitForTimeout(450);
    const divider = await page.getByTestId('pane-divider-1').boundingBox();
    assert(divider, `${width} divider1 exists`);
    const x = divider.x + divider.width / 2;
    const y = divider.y + divider.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 150, y, { steps: 8 });
    assert((await page.getByTestId('pane-close-hint').count()) === 0, `${width} no close hint near limit`);
    await page.mouse.move(x + 330, y, { steps: 12 });
    const hint = page.getByTestId('pane-close-hint');
    await hint.waitFor();
    assert((await hint.innerText()).includes('Release to close Planner'), `${width} close hint names Planner`);
    await page.mouse.up();
    await page.waitForTimeout(450);
    assert((await page.getByTestId('pane-toggle-planner').getAttribute('aria-pressed')) === 'false', `${width} planner toggle off`);
    assert((await page.getByTestId('planner-pane').count()) === 0, `${width} planner pane closed`);
    const notice = await page.getByTestId('pane-closed-notice').innerText();
    assert(notice.includes('Planner pane closed'), `${width} closed notice: ${notice}`);
    const closedWidths = await page.evaluate(() => ({
      inbox: Math.round(document.querySelector('[data-pane="inbox"]')?.getBoundingClientRect().width ?? 0),
      board: Math.round(document.querySelector('[data-pane="board"]')?.getBoundingClientRect().width ?? 0),
      overflow: document.documentElement.scrollWidth <= window.innerWidth + 1,
    }));
    assert(Math.abs(closedWidths.inbox - 250) <= 2, `${width} inbox width sane after close (${closedWidths.inbox})`);
    assert(closedWidths.board >= 500, `${width} board width sane after close (${closedWidths.board})`);
    assert(closedWidths.overflow, `${width} no overflow after close`);
    await shot(page, `stage13-${width}-pane-closed.png`);
    await page.reload();
    await page.locator('[data-board-canvas]').first().waitFor();
    await page.waitForTimeout(450);
    assert((await page.getByTestId('pane-toggle-planner').getAttribute('aria-pressed')) === 'false', `${width} closed state persists`);
    assert((await page.getByTestId('planner-pane').count()) === 0, `${width} planner stays closed after reload`);
    await page.getByTestId('pane-toggle-planner').click();
    await page.waitForTimeout(400);
    await page.getByTestId('planner-pane').waitFor();
    const reopened = await page.evaluate(() => Math.round(document.querySelector('[data-pane="planner"]').getBoundingClientRect().width));
    assert(Math.abs(reopened - 260) <= 2, `${width} reopened planner width sane (${reopened})`);
    await shot(page, `stage13-${width}-pane-reopened.png`);
    results.push(`${width} pane drag-to-close: hint armed, Planner closed, saved widths sane, persisted, reopened at ${reopened}px`);
  } else {
    // Phone: bottom bar still reaches Inbox, Planner and Board; switcher works at 390.
    await trigger.click();
    await panel.waitFor();
    await panel.getByRole('searchbox', { name: 'Search boards' }).fill('Programme board 101');
    await page.waitForFunction(
      () => document.querySelectorAll('[data-testid="board-switcher-panel"] [role="option"]').length === 1,
    );
    await search.press('Enter');
    await page.locator('[data-board-canvas]').first().waitFor();
    await page.waitForTimeout(350);
    const nav = page.getByTestId('mobile-bottom-nav');
    await nav.waitFor();
    await nav.getByRole('button', { name: 'Inbox', exact: true }).click();
    await page.getByTestId('inbox-view').waitFor();
    await nav.getByRole('button', { name: 'Planner', exact: true }).click();
    await page.getByTestId('planner-view').waitFor();
    await nav.getByRole('button', { name: 'Board', exact: true }).click();
    await page.locator('[data-board-canvas]').waitFor();
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), '390 no overflow');
    await shot(page, 'stage13-390-board.png');
    results.push('390 phone bottom bar reaches Inbox, Planner, Board with no overflow; switcher works');
  }

  await context.close();
}

assert(allErrors.length === 0, `console/page errors: ${allErrors.join('; ')}`);
await browser.close();
console.log('\nCHECKS PASSED:');
for (const line of results) console.log(`  - ${line}`);
