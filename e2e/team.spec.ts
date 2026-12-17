import { test, expect, type Page } from '@playwright/test';

const SERVER = 'http://127.0.0.1:8080';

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

test('team mode: two accounts share a board, cards sync live, and a mention creates a notification', async ({
  browser,
}) => {
  const adminContext = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  const memberContext = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  const adminPage = await adminContext.newPage();
  const memberPage = await memberContext.newPage();
  const adminErrors = collectErrors(adminPage);
  const memberErrors = collectErrors(memberPage);

  // 1. First account on a fresh server becomes the workspace Admin.
  await adminPage.goto(`${SERVER}/`);
  await expect(adminPage.getByTestId('team-auth-title')).toHaveText('Set up your team server');
  await adminPage.locator('#auth-display-name').fill('Ada Admin');
  await adminPage.locator('#auth-email').fill('ada@example.com');
  await adminPage.locator('#auth-password').fill('password-ada-1');
  await adminPage.getByRole('button', { name: 'Create account' }).click();
  await expect(adminPage.getByTestId('team-bar')).toBeVisible();
  await expect(adminPage.getByTestId('team-status')).toContainText('Online');

  // 2. Admin creates a second account from the Admin area.
  await adminPage.getByRole('button', { name: 'Admin', exact: true }).click();
  const adminDialog = adminPage.getByRole('dialog');
  await expect(adminDialog.getByTestId('entitlements-card')).toBeVisible();
  await expect(adminDialog.getByTestId('entitlements-card')).toContainText('Free self-hosted plan');
  await expect(adminDialog.getByTestId('entitlements-card')).toContainText('of 10');
  await adminDialog.getByLabel('New member display name').fill('Bob Member');
  await adminDialog.getByLabel('New member email').fill('bob@example.com');
  await adminDialog.getByLabel('New member password').fill('password-bob-1');
  await adminDialog.getByLabel('New member role').selectOption('Member');
  await adminDialog.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(adminDialog.getByRole('status')).toContainText('Account created for bob@example.com');
  await expect(adminDialog.getByTestId('admin-member-row')).toHaveCount(2);
  await adminDialog.getByRole('button', { name: 'Close admin' }).click();
  await expect(adminDialog).toHaveCount(0);

  // 3. Admin creates a workspace board with a list and a card.
  await adminPage.getByRole('button', { name: 'New board' }).first().click();
  const createDialog = adminPage.getByRole('dialog');
  await createDialog.getByRole('textbox', { name: 'Board title' }).fill('Team Launch');
  await createDialog.getByRole('button', { name: 'Create board' }).click();
  await expect(adminPage).toHaveURL(/#\/board\//);
  await expect(adminPage.getByRole('button', { name: 'Edit board title' })).toHaveText('Team Launch');
  await adminPage.getByRole('textbox', { name: 'First list title' }).fill('To do');
  await adminPage.getByRole('button', { name: 'Add first list' }).click();
  await expect(listByTitle(adminPage, 'To do')).toBeVisible();
  await addCardToList(adminPage, 'To do', 'Plan the kickoff');
  await expect(adminPage.getByTestId('team-status')).toContainText('Online');

  // 4. Second person signs in, sees the shared board, and opens it.
  await memberPage.goto(`${SERVER}/`);
  await expect(memberPage.getByTestId('team-auth-title')).toContainText('Sign in to');
  await memberPage.locator('#auth-email').fill('bob@example.com');
  await memberPage.locator('#auth-password').fill('password-bob-1');
  await memberPage.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(memberPage.getByTestId('team-bar')).toBeVisible();
  await expect(memberPage.getByTestId('team-bar')).toContainText('Bob Member · Member');
  await memberPage.getByRole('button', { name: 'Open board: Team Launch' }).click();
  await expect(memberPage).toHaveURL(/#\/board\//);
  await expect(cardByTitle(memberPage, 'Plan the kickoff')).toBeVisible();

  // 5. Both see each other in the presence strip.
  await expect(adminPage.getByTestId('team-presence')).toContainText(
    '2 people viewing this board',
    { timeout: 15_000 },
  );
  await expect(memberPage.getByTestId('team-presence')).toContainText(
    '2 people viewing this board',
    { timeout: 15_000 },
  );

  // 6. A card added by the member shows up for the Admin without a reload.
  const adminUrlBefore = adminPage.url();
  await addCardToList(memberPage, 'To do', 'Beta checklist');
  await expect(cardByTitle(adminPage, 'Beta checklist')).toBeVisible({ timeout: 12_000 });
  expect(adminPage.url()).toBe(adminUrlBefore);

  // 7. The member mentions the Admin in a comment.
  await memberPage.getByRole('button', { name: 'Open card: Beta checklist' }).click();
  const memberCard = memberPage.getByRole('dialog', { name: 'Card: Beta checklist' });
  await memberCard
    .getByPlaceholder(/Comment as Bob Member/)
    .fill('@Ada Admin please review the beta checklist');
  await memberCard.getByRole('button', { name: 'Post comment' }).click();
  await expect(memberCard.getByRole('list', { name: 'Comments' })).toContainText(
    '@Ada Admin please review the beta checklist',
  );
  await expect(memberCard.getByRole('list', { name: 'Comments' })).toContainText('Bob Member');

  // 8. The Admin gets an unread badge, then finds the mention in the inbox.
  await expect(adminPage.getByTestId('team-unread')).toHaveText('1', { timeout: 12_000 });
  await adminPage.getByRole('button', { name: 'Open card: Beta checklist' }).click();
  const adminCard = adminPage.getByRole('dialog', { name: 'Card: Beta checklist' });
  await expect(adminCard.getByRole('list', { name: 'Comments' })).toContainText(
    '@Ada Admin please review the beta checklist',
  );
  await expect(adminCard.getByRole('list', { name: 'Comments' })).toContainText('Bob Member');
  await adminCard.getByRole('button', { name: 'Close card' }).click();

  await adminPage.getByRole('button', { name: /Notifications, 1 unread/ }).click();
  const inbox = adminPage.getByRole('dialog');
  const item = inbox.getByTestId('notification-item');
  await expect(item).toHaveCount(1);
  await expect(item).toHaveAttribute('data-unread', 'true');
  await expect(item).toContainText('Bob Member mentioned you in “Beta checklist”');

  await item.getByRole('button', { name: 'Mark as read' }).click();
  await expect(item).toHaveAttribute('data-unread', 'false');
  await expect(inbox.getByText('No unread notifications')).toBeVisible();
  await inbox.getByRole('button', { name: 'Close notifications' }).click();
  await expect(adminPage.getByTestId('team-unread')).toHaveCount(0);

  expect(adminErrors).toEqual([]);
  expect(memberErrors).toEqual([]);

  await adminContext.close();
  await memberContext.close();
});
