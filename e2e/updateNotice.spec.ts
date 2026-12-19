import { test, expect, type APIRequestContext, type Page } from '@playwright/test';

const SERVER = 'http://127.0.0.1:8080';
const FEED = 'http://127.0.0.1:18888/updates.json';

interface FeedRelease {
  version: string;
  date: string;
  title: string;
  summary: string;
  changes: Array<{ heading?: string; items: string[] }>;
}

async function currentRelease(request: APIRequestContext): Promise<FeedRelease> {
  const response = await request.get(FEED);
  expect(response.ok()).toBeTruthy();
  const feed = (await response.json()) as { releases: FeedRelease[] };
  expect(feed.releases.length).toBeGreaterThan(0);
  return feed.releases[0];
}

async function runningVersion(request: APIRequestContext): Promise<string> {
  const response = await request.get(`${SERVER}/api/health`);
  expect(response.ok()).toBeTruthy();
  const health = (await response.json()) as { version?: string };
  expect(health.version).toBeTruthy();
  return health.version as string;
}

function releaseDateLabel(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console.error: ${message.text()}`);
  });
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  return errors;
}

async function signIn(page: Page, email: string, password: string) {
  await page.goto(`${SERVER}/`);
  await expect(page.getByTestId('team-auth-title')).toContainText('Sign in to');
  await page.locator('#auth-email').fill(email);
  await page.locator('#auth-password').fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByTestId('team-bar')).toBeVisible();
}

test('updates: Admin can switch Check for updates off and on; off shows no banner or notice', async ({
  browser,
}) => {
  const adminContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const adminPage = await adminContext.newPage();
  const errors = collectErrors(adminPage);
  await signIn(adminPage, 'ada@example.com', 'password-ada-1');
  const banner = adminPage.getByTestId('update-banner');
  await expect(banner).toBeVisible({ timeout: 15_000 });

  await adminPage.locator('header').getByRole('button', { name: /Open profile menu/ }).click();
  await adminPage.getByRole('menuitem', { name: 'Admin', exact: true }).click();
  let adminDialog = adminPage.getByRole('dialog');
  await adminDialog.getByTestId('entitlements-card').waitFor();
  await adminDialog.getByRole('tab', { name: 'Updates', exact: true }).click();
  let panel = adminDialog.getByTestId('updates-panel');
  const toggle = panel.getByTestId('updates-checks-toggle');
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(panel).toContainText('Update checks are turned off');
  await expect(panel.getByRole('button', { name: 'Check for updates' })).toBeDisabled();

  // The banner is gone right away and stays gone after a reload.
  await adminDialog.getByRole('button', { name: 'Close admin' }).click();
  await expect(adminPage.getByTestId('update-banner')).toHaveCount(0);
  await adminPage.reload();
  await expect(adminPage.getByTestId('team-bar')).toBeVisible();
  await adminPage.waitForTimeout(700);
  await expect(adminPage.getByTestId('update-banner')).toHaveCount(0);

  // Switch it back on: the stored release notice returns.
  await adminPage.locator('header').getByRole('button', { name: /Open profile menu/ }).click();
  await adminPage.getByRole('menuitem', { name: 'Admin', exact: true }).click();
  adminDialog = adminPage.getByRole('dialog');
  await adminDialog.getByTestId('entitlements-card').waitFor();
  await adminDialog.getByRole('tab', { name: 'Updates', exact: true }).click();
  panel = adminDialog.getByTestId('updates-panel');
  await expect(panel.getByTestId('updates-checks-toggle')).toHaveAttribute('aria-checked', 'false');
  await panel.getByTestId('updates-checks-toggle').click();
  await expect(panel.getByTestId('updates-checks-toggle')).toHaveAttribute('aria-checked', 'true');
  await adminDialog.getByRole('button', { name: 'Close admin' }).click();
  await expect(adminPage.getByTestId('update-banner')).toBeVisible();

  expect(errors).toEqual([]);
  await adminContext.close();
});

test('updates: admin sees the banner, reads What\'s new, Later hides it, and a member sees no banner', async ({
  browser,
  request,
}) => {
  const release = await currentRelease(request);
  const adminContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const adminPage = await adminContext.newPage();
  const adminErrors = collectErrors(adminPage);

  await signIn(adminPage, 'ada@example.com', 'password-ada-1');
  const banner = adminPage.getByTestId('update-banner');
  await expect(banner).toBeVisible({ timeout: 15_000 });
  await expect(banner).toContainText(`Kando ${release.version} is available`);
  await expect(banner).toContainText(release.title);

  // What's new lists version, date, title, summary and the change list.
  await banner.getByRole('button', { name: "What's new" }).click();
  const whatsNew = adminPage.getByRole('dialog', { name: `What's new in Kando ${release.version}` });
  await expect(whatsNew).toBeVisible();
  await expect(whatsNew).toContainText(`Kando ${release.version}`);
  await expect(whatsNew).toContainText(`Released ${releaseDateLabel(release.date)}`);
  await expect(whatsNew).toContainText(release.title);
  await expect(whatsNew).toContainText(release.summary);
  const changes = whatsNew.getByTestId('whats-new-changes');
  for (const section of release.changes) {
    if (section.heading) await expect(changes).toContainText(section.heading);
    for (const item of section.items) await expect(changes).toContainText(item.slice(0, 48));
  }
  await expect(whatsNew.getByRole('button', { name: 'Update now' })).toBeVisible();
  await expect(whatsNew.getByRole('button', { name: 'Later' })).toBeVisible();
  await whatsNew.getByRole('button', { name: "Close what's new" }).click();
  await expect(whatsNew).toHaveCount(0);
  await expect(banner).toBeVisible();

  // Later hides the banner for this version and survives a reload.
  await banner.getByRole('button', { name: 'Later', exact: true }).click();
  await expect(banner).toHaveCount(0);
  await adminPage.reload();
  await expect(adminPage.getByTestId('team-bar')).toBeVisible();
  await expect(adminPage.getByTestId('update-banner')).toHaveCount(0);

  // Non-admin members never see the banner or Admin controls.
  const memberContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const memberPage = await memberContext.newPage();
  const memberErrors = collectErrors(memberPage);
  await signIn(memberPage, 'bob@example.com', 'password-bob-1');
  await memberPage.waitForTimeout(700);
  await expect(memberPage.getByTestId('update-banner')).toHaveCount(0);
  await expect(memberPage.getByTestId('update-applying-banner')).toHaveCount(0);
  await memberPage.locator('header').getByRole('button', { name: /Open profile menu/ }).click();
  await expect(memberPage.getByRole('menuitem', { name: 'Admin', exact: true })).toHaveCount(0);
  await memberPage.keyboard.press('Escape');

  expect(adminErrors).toEqual([]);
  expect(memberErrors).toEqual([]);
  await adminContext.close();
  await memberContext.close();
});

test('updates: Admin Updates section shows current version, feed URL, Check for updates and history', async ({
  browser,
  request,
}) => {
  const release = await currentRelease(request);
  const current = await runningVersion(request);
  const adminContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const adminPage = await adminContext.newPage();
  const errors = collectErrors(adminPage);
  await signIn(adminPage, 'ada@example.com', 'password-ada-1');

  await adminPage.locator('header').getByRole('button', { name: /Open profile menu/ }).click();
  await adminPage.getByRole('menuitem', { name: 'Admin', exact: true }).click();
  const adminDialog = adminPage.getByRole('dialog');
  await adminDialog.getByTestId('entitlements-card').waitFor();
  await adminDialog.getByRole('tab', { name: 'Updates', exact: true }).click();
  const panel = adminDialog.getByTestId('updates-panel');
  await expect(panel).toBeVisible();
  await expect(panel.getByTestId('updates-current-version')).toHaveText(`Kando ${current}`);
  await expect(panel.getByTestId('updates-feed-url')).toHaveValue(FEED);
  await expect(panel.getByTestId('updates-last-checked')).not.toHaveText('Not checked yet');
  await expect(panel.getByTestId('updates-available')).toContainText(
    `Kando ${release.version} is available`,
  );
  await expect(panel.getByTestId('updates-history-empty')).toHaveText('No updates applied yet.');

  const checkButton = panel.getByRole('button', { name: 'Check for updates' });
  await expect(checkButton).toBeEnabled();
  await checkButton.click();
  await expect(panel.getByTestId('updates-check-message')).toHaveCount(0);
  await expect(checkButton).toHaveText('Check for updates');
  await expect(panel.getByTestId('updates-last-checked')).not.toHaveText('Not checked yet');
  await expect(panel.getByTestId('updates-current-version')).toHaveText(`Kando ${current}`);

  expect(errors).toEqual([]);
  await adminContext.close();
});

test('updates: failed apply shows failure and Try again opens the confirm box with a clean state', async ({
  browser,
  request,
}) => {
  test.setTimeout(90_000);
  const release = await currentRelease(request);
  const adminContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const adminPage = await adminContext.newPage();
  const errors = collectErrors(adminPage);
  await signIn(adminPage, 'ada@example.com', 'password-ada-1');

  await adminPage.locator('header').getByRole('button', { name: /Open profile menu/ }).click();
  await adminPage.getByRole('menuitem', { name: 'Admin', exact: true }).click();
  const adminDialog = adminPage.getByRole('dialog');
  await adminDialog.getByTestId('entitlements-card').waitFor();
  await adminDialog.getByRole('tab', { name: 'Updates', exact: true }).click();
  const panel = adminDialog.getByTestId('updates-panel');
  await expect(panel).toBeVisible();
  await panel
    .getByRole('button', { name: new RegExp(`What's new in ${escapeRegExp(release.version)}`) })
    .click();
  const whatsNew = adminPage.getByRole('dialog', { name: `What's new in Kando ${release.version}` });
  await expect(whatsNew).toBeVisible();
  await whatsNew.getByRole('button', { name: 'Update now' }).click();
  const confirm = whatsNew.getByRole('group', { name: 'Confirm update' });
  await expect(confirm).toBeVisible();
  await expect(confirm).toContainText(`Update to Kando ${release.version}?`);
  await confirm.getByRole('button', { name: 'Update now' }).click();

  // The local test feed's archive URLs return 404. The server retries once after
  // re-fetching the feed, then records the failure; the dialog shows it.
  const failure = whatsNew.getByTestId('update-result');
  await expect(failure).toBeVisible({ timeout: 30_000 });
  await expect(failure).toContainText('Update failed');
  await expect(failure).toContainText('HTTP 404');
  await expect(whatsNew.getByRole('button', { name: 'Try again' })).toBeVisible();

  // Try again must open the confirm box again, not silently do nothing.
  await whatsNew.getByRole('button', { name: 'Try again' }).click();
  await expect(confirm).toBeVisible();
  await expect(confirm.getByRole('button', { name: 'Update now' })).toBeVisible();
  await expect(failure).toHaveCount(0);
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(confirm).toHaveCount(0);
  await expect(whatsNew.getByRole('button', { name: 'Try again' })).toBeVisible();
  await whatsNew.getByRole('button', { name: 'Try again' }).click();
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await whatsNew.getByRole('button', { name: "Close what's new" }).click();
  await expect(whatsNew).toHaveCount(0);

  // Admin > Updates also shows the failed result and keeps it in history.
  await adminPage.locator('header').getByRole('button', { name: /Open profile menu/ }).click();
  await adminPage.getByRole('menuitem', { name: 'Admin', exact: true }).click();
  const refreshed = adminPage.getByRole('dialog');
  await refreshed.getByRole('tab', { name: 'Updates', exact: true }).click();
  const refreshedPanel = refreshed.getByTestId('updates-panel');
  await expect(refreshedPanel.getByTestId('updates-last-result')).toContainText('HTTP 404');
  await expect(refreshedPanel.getByTestId('update-history-entry').first()).toContainText('Failed');

  expect(errors).toEqual([]);
  await adminContext.close();
});

test('updates: stale failed result is hidden after install and a fresh check clears the failure presentation', async ({
  browser,
}) => {
  const adminContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const adminPage = await adminContext.newPage();
  const errors = collectErrors(adminPage);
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
  const failed = {
    version: '1.2.0',
    at: '2026-12-17T10:00:00Z',
    status: 'failed',
    message: 'Update failed, Kando is still on 1.1.0: the update download failed with HTTP 404',
  };
  const olderFailed = {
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
    lastResult: failed,
    history: [failed, olderFailed],
  };
  const clearedStatus = {
    ...baseStatus,
    available: true,
    dismissed: false,
    latest: latest130,
    lastResult: null,
    history: [failed, olderFailed],
  };
  let checked = false;
  await adminPage.route(/\/api\/admin\/updates(?:\/check)?$/, async (route) => {
    const request = route.request();
    if (request.method() === 'POST') {
      checked = true;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(clearedStatus),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(checked ? clearedStatus : staleStatus),
    });
  });
  await signIn(adminPage, 'ada@example.com', 'password-ada-1');
  await adminPage.locator('header').getByRole('button', { name: /Open profile menu/ }).click();
  await adminPage.getByRole('menuitem', { name: 'Admin', exact: true }).click();
  const adminDialog = adminPage.getByRole('dialog');
  await adminDialog.getByTestId('entitlements-card').waitFor();
  await adminDialog.getByRole('tab', { name: 'Updates', exact: true }).click();
  const panel = adminDialog.getByTestId('updates-panel');
  await expect(panel.getByTestId('updates-current-version')).toHaveText('Kando 1.2.0');
  // A failure for 1.2.0 is stale while currentVersion is 1.2.0: hidden as current, kept in history.
  await expect(panel.getByTestId('updates-last-result')).toHaveCount(0);
  await expect(panel.getByTestId('update-history-entry')).toHaveCount(2);
  await expect(panel.getByTestId('update-history-entry').first()).toContainText('Failed');
  await expect(panel.getByTestId('updates-available')).toContainText('Kando 1.2.0 is up to date');

  // Check finds a newer release: the failure presentation clears, history remains.
  await panel.getByRole('button', { name: 'Check for updates' }).click();
  await expect(panel.getByTestId('updates-available')).toContainText('Kando 1.3.0 is available');
  await expect(panel.getByTestId('updates-last-result')).toHaveCount(0);
  await expect(panel.getByTestId('update-history-entry')).toHaveCount(2);
  await expect(panel.getByTestId('updates-check-message')).toHaveCount(0);

  expect(errors).toEqual([]);
  await adminContext.close();
});
