import { test, expect, type Page } from '@playwright/test';

const SERVER = 'http://127.0.0.1:8080';
const FEED = 'http://127.0.0.1:18888/updates.json';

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

test('updates: admin sees the banner, reads What\'s new, Later hides it, and a member sees no banner', async ({
  browser,
}) => {
  const adminContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const adminPage = await adminContext.newPage();
  const adminErrors = collectErrors(adminPage);

  await signIn(adminPage, 'ada@example.com', 'password-ada-1');
  const banner = adminPage.getByTestId('update-banner');
  await expect(banner).toBeVisible({ timeout: 15_000 });
  await expect(banner).toContainText('Kando 1.2.0 is available');
  await expect(banner).toContainText('In-app updates for your team server');

  // What's new lists version, date, title, summary and the change list.
  await banner.getByRole('button', { name: "What's new" }).click();
  const whatsNew = adminPage.getByRole('dialog', { name: "What's new in Kando 1.2.0" });
  await expect(whatsNew).toBeVisible();
  await expect(whatsNew).toContainText('Kando 1.2.0');
  await expect(whatsNew).toContainText('Released December 17, 2026');
  await expect(whatsNew).toContainText('In-app updates for your team server');
  await expect(whatsNew).toContainText(
    'Kando can now tell Admins about new versions and install them safely from inside the app.',
  );
  const changes = whatsNew.getByTestId('whats-new-changes');
  await expect(changes).toContainText('Updates');
  await expect(changes).toContainText('Admins see a friendly update notice inside Kando');
  await expect(changes).toContainText('Update now takes a fresh safety backup');
  await expect(changes).toContainText('If an update fails, Kando rolls back to the previous version');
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
  await expect(memberPage.getByRole('button', { name: 'Admin', exact: true })).toHaveCount(0);

  expect(adminErrors).toEqual([]);
  expect(memberErrors).toEqual([]);
  await adminContext.close();
  await memberContext.close();
});

test('updates: Admin Updates section shows current version, feed URL, Check for updates and history', async ({
  browser,
}) => {
  const adminContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const adminPage = await adminContext.newPage();
  const errors = collectErrors(adminPage);
  await signIn(adminPage, 'ada@example.com', 'password-ada-1');

  await adminPage.getByRole('button', { name: 'Admin', exact: true }).click();
  const adminDialog = adminPage.getByRole('dialog');
  await adminDialog.getByTestId('entitlements-card').waitFor();
  await adminDialog.getByRole('tab', { name: 'Updates', exact: true }).click();
  const panel = adminDialog.getByTestId('updates-panel');
  await expect(panel).toBeVisible();
  await expect(panel.getByTestId('updates-current-version')).toHaveText('Kando 1.1.0');
  await expect(panel.getByTestId('updates-feed-url')).toHaveValue(FEED);
  await expect(panel.getByTestId('updates-last-checked')).not.toHaveText('Not checked yet');
  await expect(panel.getByTestId('updates-available')).toContainText(
    'Kando 1.2.0 is available',
  );
  await expect(panel.getByTestId('updates-history-empty')).toHaveText('No updates applied yet.');

  const checkButton = panel.getByRole('button', { name: 'Check for updates' });
  await expect(checkButton).toBeEnabled();
  await checkButton.click();
  await expect(panel.getByTestId('updates-check-message')).toHaveCount(0);
  await expect(checkButton).toHaveText('Check for updates');
  await expect(panel.getByTestId('updates-last-checked')).not.toHaveText('Not checked yet');
  await expect(panel.getByTestId('updates-current-version')).toHaveText('Kando 1.1.0');

  expect(errors).toEqual([]);
  await adminContext.close();
});
