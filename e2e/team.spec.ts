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

async function listTitles(page: Page): Promise<string[]> {
  return page.locator('[data-list-id] h3').allInnerTexts();
}

async function cardTitlesInList(page: Page, listTitle: string): Promise<string[]> {
  return listByTitle(page, listTitle).locator('[data-card-id] h4').allInnerTexts();
}

async function dragCardOnto(page: Page, sourceTitle: string, targetTitle: string) {
  const source = cardByTitle(page, sourceTitle);
  await source.scrollIntoViewIfNeeded();
  await source.hover();
  const handle = source.getByRole('button', { name: `Drag card ${sourceTitle}` });
  const handleBox = await handle.boundingBox();
  const targetBox = await cardByTitle(page, targetTitle).boundingBox();
  if (!handleBox || !targetBox) throw new Error('Could not measure card drag source or target');
  const startX = handleBox.x + handleBox.width / 2;
  const startY = handleBox.y + handleBox.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 14, startY + 10, { steps: 5 });
  await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height * 0.25, {
    steps: 14,
  });
  await page.waitForTimeout(250);
  await page.mouse.up();
  await page.waitForTimeout(400);
}

async function dragListOnto(page: Page, sourceTitle: string, targetTitle: string) {
  const handle = page.getByRole('button', { name: `Drag list ${sourceTitle}` });
  await handle.scrollIntoViewIfNeeded();
  const handleBox = await handle.boundingBox();
  const targetBox = await listByTitle(page, targetTitle).boundingBox();
  if (!handleBox || !targetBox) throw new Error('Could not measure list drag source or target');
  const startX = handleBox.x + handleBox.width / 2;
  const startY = handleBox.y + handleBox.height / 2;
  const endX = targetBox.x + targetBox.width / 2;
  const endY = targetBox.y + Math.min(targetBox.height * 0.4, 90);
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + (endX > startX ? 14 : -14), startY + 10, { steps: 5 });
  await page.mouse.move(endX, endY, { steps: 16 });
  await page.waitForTimeout(250);
  await page.mouse.up();
  await page.waitForTimeout(450);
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

  // 1. First-run setup wizard on a fresh server: the first account becomes Admin,
  // names the server, chooses invite-only sign-up, sees the share address, and
  // finishes on the checklist.
  await adminPage.goto(`${SERVER}/`);
  await expect(adminPage.getByTestId('setup-wizard')).toBeVisible();
  await expect(adminPage.getByTestId('setup-title')).toHaveText('Set up your team server');
  await adminPage.locator('#setup-name').fill('Ada Admin');
  await adminPage.locator('#setup-email').fill('ada@example.com');
  await adminPage.locator('#setup-password').fill('password-ada-1');
  await adminPage.getByRole('button', { name: 'Create admin account' }).click();
  await expect(adminPage.getByTestId('setup-step-details')).toBeVisible();
  await adminPage.locator('#setup-server-name').fill('Ada Studio');
  await adminPage.getByRole('radio', { name: /Invite only/ }).click();
  await expect(adminPage.getByTestId('setup-signup-invite')).toHaveAttribute('aria-checked', 'true');
  await adminPage.getByRole('button', { name: 'Save and continue' }).click();
  await expect(adminPage.getByTestId('setup-step-address')).toBeVisible();
  await expect(adminPage.getByTestId('setup-server-url')).toContainText('http://127.0.0.1:8080');
  await adminPage.getByRole('button', { name: 'Finish setup' }).click();
  await expect(adminPage.getByTestId('setup-step-done')).toBeVisible();
  await expect(adminPage.getByTestId('setup-checklist')).toContainText('Invite your teammates');
  await expect(adminPage.getByTestId('setup-checklist')).toContainText('Download a first backup');
  await expect(adminPage.getByTestId('setup-checklist')).toContainText('Connect a custom domain');
  await adminPage.getByRole('button', { name: 'Open my workspace' }).click();
  await expect(adminPage.getByTestId('team-bar')).toBeVisible();
  await expect(adminPage.getByTestId('team-bar')).toContainText('Ada Studio');
  await expect(adminPage.getByTestId('team-status')).toContainText('Online');

  // 2. Admin creates a second account from the Admin area.
  await adminPage.locator('header').getByRole('button', { name: /Open profile menu/ }).click();
  await adminPage.getByRole('menuitem', { name: 'Admin', exact: true }).click();
  const adminDialog = adminPage.getByRole('dialog');
  await expect(adminDialog.getByTestId('entitlements-card')).toBeVisible();
  await expect(adminDialog.getByTestId('entitlements-card')).toContainText('Free self-hosted plan');
  await expect(adminDialog.getByTestId('entitlements-card')).toContainText('of unlimited');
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

test('self-hosted get your team in: copy an invite, switch sign-up, see the free plan note', async ({
  browser,
}) => {
  const adminContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const adminPage = await adminContext.newPage();
  const errors = collectErrors(adminPage);

  // Sign in as the Admin from the first test (server name Ada Studio).
  await adminPage.goto(`${SERVER}/`);
  await expect(adminPage.getByTestId('team-auth-title')).toContainText('Sign in to');
  await adminPage.locator('#auth-email').fill('ada@example.com');
  await adminPage.locator('#auth-password').fill('password-ada-1');
  await adminPage.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(adminPage.getByTestId('team-bar')).toBeVisible();

  await adminPage.locator('header').getByRole('button', { name: /Open profile menu/ }).click();
  await adminPage.getByRole('menuitem', { name: 'Admin', exact: true }).click();
  const adminDialog = adminPage.getByRole('dialog');
  await adminDialog.getByRole('tab', { name: 'Get your team in' }).click();
  await expect(adminDialog.getByTestId('get-team-in-panel')).toBeVisible();
  await expect(adminDialog.getByTestId('get-team-in-server-url')).toHaveValue(
    'http://127.0.0.1:8080',
  );
  await expect(adminDialog.getByTestId('get-team-in-free-note')).toContainText(
    'Free with no active-user limit',
  );
  await expect(adminDialog.getByTestId('get-team-in-free-note')).toContainText(
    'A Team license key at the same flat $30 per month adds Team features for everyone; you never need a key to add more people.',
  );
  await expect(adminDialog.getByTestId('get-team-in-free-note')).toContainText(
    'Expiry never locks or deletes your data.',
  );

  // Sign-up started as invite-only in the wizard. Switch it to open.
  await expect(adminDialog.getByTestId('signup-mode-invite')).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await adminDialog.getByTestId('signup-mode-open').click();
  await expect(adminDialog.getByTestId('signup-mode-open')).toHaveAttribute('aria-checked', 'true');
  await expect(adminDialog.getByRole('status')).toContainText('Sign-up is open.');

  // Create a one-time invite link and accept it in a fresh browser context.
  await adminDialog.getByLabel('Invite role').selectOption('Member');
  await adminDialog.getByRole('button', { name: 'Create invite link' }).click();
  const created = adminDialog.getByTestId('created-invite');
  await expect(created).toBeVisible();
  const inviteUrl = await created.getByLabel('New invite link').inputValue();
  expect(inviteUrl).toContain('/invite/');
  await created.getByRole('button', { name: 'Copy link' }).click();
  await expect(created.getByRole('button', { name: 'Copied' })).toBeVisible();

  await adminDialog.getByRole('button', { name: 'Close admin' }).click();
  await expect(adminDialog).toHaveCount(0);

  const joinContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const joinPage = await joinContext.newPage();
  const joinErrors = collectErrors(joinPage);
  await joinPage.goto(inviteUrl);
  await expect(joinPage.getByTestId('team-auth-title')).toContainText('Join Ada Studio');
  await joinPage.locator('#auth-display-name').fill('Carol Guest');
  await joinPage.locator('#auth-email').fill('carol@example.com');
  await joinPage.locator('#auth-password').fill('password-carol-1');
  await joinPage.getByRole('button', { name: 'Join workspace' }).click();
  await expect(joinPage.getByTestId('team-bar')).toBeVisible();
  await expect(joinPage.getByTestId('team-bar')).toContainText('Carol Guest · Member');

  expect(errors).toEqual([]);
  expect(joinErrors).toEqual([]);
  await joinContext.close();
  await adminContext.close();
});

test('admin access panel shows LAN addresses, QR, localhost-only warning and remote access guides', async ({
  browser,
}) => {
  const adminContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await adminContext.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: SERVER });
  const adminPage = await adminContext.newPage();
  const errors = collectErrors(adminPage);

  // Sign in as the Admin from the first test.
  await adminPage.goto(`${SERVER}/`);
  await expect(adminPage.getByTestId('team-auth-title')).toContainText('Sign in to');
  await adminPage.locator('#auth-email').fill('ada@example.com');
  await adminPage.locator('#auth-password').fill('password-ada-1');
  await adminPage.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(adminPage.getByTestId('team-bar')).toBeVisible();

  await adminPage.locator('header').getByRole('button', { name: /Open profile menu/ }).click();
  await adminPage.getByRole('menuitem', { name: 'Admin', exact: true }).click();
  const adminDialog = adminPage.getByRole('dialog');
  await adminDialog.getByTestId('entitlements-card').waitFor();
  await adminDialog.getByRole('tab', { name: 'Access', exact: true }).click();
  const panel = adminDialog.getByTestId('access-panel');
  await expect(panel).toBeVisible();

  // The panel reports the actual listening port and lists real LAN addresses.
  await expect(adminDialog.getByTestId('access-listen')).toContainText('Listening on port 8080');
  const rows = adminDialog.getByTestId('access-address');
  await expect(rows.first()).toBeVisible();
  const first = rows.first();
  await expect(first).toHaveAttribute('data-reachable', 'true');
  await expect(first).toContainText('Private LAN');
  await expect(first.getByLabel('Network address 1')).toHaveValue(/^http:\/\/.+:8080$/);
  const qr = first.getByTestId('access-qr');
  await expect(qr).toBeVisible();
  expect(await qr.getAttribute('src')).toMatch(/^data:image\/png;base64,/);

  // One-click copy works.
  await first.getByRole('button', { name: 'Copy', exact: true }).click();
  await expect(first.getByRole('button', { name: 'Copied', exact: true })).toBeVisible();

  // Remote access is off by default. Both guides are visible with checkable steps.
  await expect(adminDialog.getByTestId('remote-access-status')).toHaveText('Off');
  await expect(adminDialog.getByTestId('remote-access')).toContainText(
    'Remote access is off by default',
  );
  const tailscaleGuide = adminDialog.getByTestId('tailscale-guide');
  const domainGuide = adminDialog.getByTestId('domain-guide');
  await expect(tailscaleGuide).toBeVisible();
  await expect(tailscaleGuide).toContainText('Tailscale');
  await expect(tailscaleGuide).toContainText('tailscale serve');
  await expect(tailscaleGuide).toContainText('tailscale cert');
  await expect(domainGuide).toBeVisible();
  await expect(domainGuide).toContainText('reverse_proxy');
  await expect(domainGuide).toContainText('proxy_set_header Upgrade');
  await expect(domainGuide).toContainText('KANDO_BASE_URL=https://kando.example.com');
  await expect(domainGuide).toContainText('Opening a port exposes Kando to the internet');

  const tailscaleStep = tailscaleGuide.getByRole('checkbox').first();
  await expect(tailscaleStep).not.toBeChecked();
  await tailscaleStep.check();
  await expect(tailscaleStep).toBeChecked();
  const domainStep = domainGuide.getByRole('checkbox').first();
  await expect(domainStep).not.toBeChecked();
  await domainStep.check();
  await expect(domainStep).toBeChecked();

  // Localhost-only warning state: override the access response, then refresh in the panel.
  await adminPage.route('**/api/admin/access', async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    data.listen = {
      ...data.listen,
      host: '127.0.0.1',
      displayHost: '127.0.0.1 (this computer only)',
      bindAddress: `127.0.0.1:${data.listen.port}`,
      localhostOnly: true,
      allInterfaces: false,
      bindCommand: `kando serve --bind 0.0.0.0 --port ${data.listen.port}`,
      hint: 'Kando is bound to 127.0.0.1, so only this computer can connect.',
    };
    const baseAddress = data.addresses[0] ?? {
      url: `http://192.168.1.20:${data.listen.port}`,
      ip: '192.168.1.20',
      port: data.listen.port,
      interface: 'en0',
      label: 'Private LAN',
      private: true,
    };
    data.addresses = [{ ...baseAddress, reachable: false, qr: '' }];
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(data),
    });
  });
  await adminDialog.getByRole('button', { name: 'Refresh', exact: true }).click();
  const warning = adminDialog.getByTestId('localhost-only-warning');
  await expect(warning).toBeVisible();
  await expect(warning).toContainText('kando serve --bind 0.0.0.0 --port 8080');
  await expect(adminDialog.getByTestId('access-listen')).toContainText('This computer only');
  await expect(rows.first()).toHaveAttribute('data-reachable', 'false');
  await expect(rows.first()).toContainText('Not reachable right now');
  await expect(rows.first().getByTestId('access-qr')).toHaveCount(0);

  expect(errors).toEqual([]);
  await adminContext.close();
});

test('team mode: list reorder syncs live to teammates and survives reload with cards intact', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const adminContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const memberContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const adminPage = await adminContext.newPage();
  const memberPage = await memberContext.newPage();
  const adminErrors = collectErrors(adminPage);
  const memberErrors = collectErrors(memberPage);

  const signIn = async (page: Page, email: string, password: string) => {
    await page.goto(`${SERVER}/`);
    await expect(page.getByTestId('team-auth-title')).toContainText('Sign in to');
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill(password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByTestId('team-bar')).toBeVisible();
  };

  await signIn(adminPage, 'ada@example.com', 'password-ada-1');
  await signIn(memberPage, 'bob@example.com', 'password-bob-1');

  await adminPage.getByRole('button', { name: 'Open board: Team Launch' }).click();
  await expect(adminPage.getByRole('button', { name: 'Edit board title' })).toHaveText('Team Launch');
  for (const title of ['Doing', 'Done']) {
    await adminPage.getByRole('button', { name: 'Add a list' }).click();
    await adminPage.getByRole('textbox', { name: 'New list title' }).fill(title);
    await adminPage.getByRole('button', { name: 'Add list', exact: true }).click();
    await expect(listByTitle(adminPage, title)).toBeVisible();
  }
  await addCardToList(adminPage, 'Doing', 'Doing card');
  await addCardToList(adminPage, 'Done', 'Done card');
  await listByTitle(adminPage, 'Doing').getByRole('button', { name: 'Cancel adding card' }).click();
  await listByTitle(adminPage, 'Done').getByRole('button', { name: 'Cancel adding card' }).click();

  await memberPage.getByRole('button', { name: 'Open board: Team Launch' }).click();
  await expect(memberPage.getByRole('button', { name: 'Edit board title' })).toHaveText('Team Launch');
  await expect(listByTitle(memberPage, 'Doing')).toBeVisible({ timeout: 12_000 });
  await expect(listByTitle(memberPage, 'Done')).toBeVisible();
  await expect(cardByTitle(memberPage, 'Done card')).toBeVisible();

  // Move a card into another list, then reorder the lists around it.
  await dragCardOnto(adminPage, 'Plan the kickoff', 'Doing card');
  expect(await cardTitlesInList(adminPage, 'Doing')).toContain('Plan the kickoff');
  await expect(
    listByTitle(memberPage, 'Doing').getByRole('button', { name: 'Open card: Plan the kickoff' }),
  ).toBeVisible({ timeout: 12_000 });
  await expect(
    listByTitle(memberPage, 'To do').getByRole('button', { name: 'Open card: Plan the kickoff' }),
  ).toHaveCount(0);

  await dragListOnto(adminPage, 'Done', 'To do');
  const expectedOrder = ['Done', 'To do', 'Doing'];
  expect(await listTitles(adminPage)).toEqual(expectedOrder);
  await adminPage.waitForTimeout(600);
  expect(await listTitles(adminPage)).toEqual(expectedOrder);
  expect(await cardTitlesInList(adminPage, 'Done')).toEqual(['Done card']);
  expect(await cardTitlesInList(adminPage, 'Doing')).toEqual(
    expect.arrayContaining(['Plan the kickoff', 'Doing card']),
  );
  await expect(
    listByTitle(adminPage, 'To do').getByRole('button', { name: 'Open card: Plan the kickoff' }),
  ).toHaveCount(0);

  // The teammate sees the new list order and card positions live.
  await expect.poll(() => listTitles(memberPage), { timeout: 12_000 }).toEqual(expectedOrder);
  await expect(
    listByTitle(memberPage, 'Done').getByRole('button', { name: 'Open card: Done card' }),
  ).toBeVisible();
  await expect(
    listByTitle(memberPage, 'To do').getByRole('button', { name: 'Open card: Beta checklist' }),
  ).toBeVisible();
  await expect(
    listByTitle(memberPage, 'Doing').getByRole('button', { name: 'Open card: Plan the kickoff' }),
  ).toBeVisible();
  await expect(
    listByTitle(memberPage, 'Doing').getByRole('button', { name: 'Open card: Doing card' }),
  ).toBeVisible();

  // Both reload with the same list order and card positions.
  await adminPage.reload();
  await memberPage.reload();
  await expect(adminPage.getByRole('button', { name: 'Edit board title' })).toHaveText('Team Launch');
  await expect(memberPage.getByRole('button', { name: 'Edit board title' })).toHaveText('Team Launch');
  await expect.poll(() => listTitles(adminPage)).toEqual(expectedOrder);
  await expect.poll(() => listTitles(memberPage), { timeout: 12_000 }).toEqual(expectedOrder);
  expect(await cardTitlesInList(adminPage, 'Done')).toEqual(['Done card']);
  expect(await cardTitlesInList(adminPage, 'Doing')).toEqual(
    expect.arrayContaining(['Plan the kickoff', 'Doing card']),
  );
  await expect(
    listByTitle(memberPage, 'Done').getByRole('button', { name: 'Open card: Done card' }),
  ).toBeVisible();
  await expect(
    listByTitle(memberPage, 'Doing').getByRole('button', { name: 'Open card: Plan the kickoff' }),
  ).toBeVisible();

  expect(adminErrors).toEqual([]);
  expect(memberErrors).toEqual([]);
  await adminContext.close();
  await memberContext.close();
});

test('team mode: concurrent card edits merge, and an offline same-card edit reloads with a clear message', async ({
  browser,
}) => {
  test.setTimeout(150_000);
  const adminContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const memberContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const adminPage = await adminContext.newPage();
  const memberPage = await memberContext.newPage();
  const adminErrors = collectErrors(adminPage);
  const memberErrors = collectErrors(memberPage);

  for (const [page, email, password] of [
    [adminPage, 'ada@example.com', 'password-ada-1'],
    [memberPage, 'bob@example.com', 'password-bob-1'],
  ] as const) {
    await page.goto(`${SERVER}/`);
    await expect(page.getByTestId('team-auth-title')).toContainText('Sign in to');
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill(password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByTestId('team-bar')).toBeVisible();
  }

  // Create a fresh board with two cards from the Admin UI.
  await adminPage.getByRole('button', { name: 'New board' }).first().click();
  const createDialog = adminPage.getByRole('dialog');
  await createDialog.getByRole('textbox', { name: 'Board title' }).fill('Sync Board E2E');
  await createDialog.getByRole('button', { name: 'Create board' }).click();
  await expect(adminPage).toHaveURL(/#\/board\//);
  await adminPage.getByRole('textbox', { name: 'First list title' }).fill('Sync list');
  await adminPage.getByRole('button', { name: 'Add first list' }).click();
  await expect(listByTitle(adminPage, 'Sync list')).toBeVisible();
  await addCardToList(adminPage, 'Sync list', 'Sync card A');
  await addCardToList(adminPage, 'Sync list', 'Sync card B');
  await expect(adminPage.getByTestId('team-status')).toContainText('Online');

  await memberPage.goto(adminPage.url());
  for (const page of [adminPage, memberPage]) {
    await expect(page.getByRole('button', { name: 'Edit board title' })).toHaveText('Sync Board E2E');
    await expect(cardByTitle(page, 'Sync card A')).toBeVisible({ timeout: 12_000 });
    await expect(cardByTitle(page, 'Sync card B')).toBeVisible();
  }

  // Both clients edit a different card from the same base at the same time.
  await adminPage.getByRole('button', { name: 'Open card: Sync card A' }).click();
  await memberPage.getByRole('button', { name: 'Open card: Sync card B' }).click();
  const adminDialog = adminPage.getByRole('dialog', { name: /^Card: / });
  const memberDialog = memberPage.getByRole('dialog', { name: /^Card: / });
  await adminDialog.getByRole('textbox', { name: 'Card title' }).fill('Sync card A edited');
  await memberDialog.getByRole('textbox', { name: 'Card title' }).fill('Sync card B edited');
  await adminDialog.getByRole('textbox', { name: 'Card title' }).press('Enter');
  await memberDialog.getByRole('textbox', { name: 'Card title' }).press('Enter');
  await adminPage.keyboard.press('Escape');
  await memberPage.keyboard.press('Escape');

  await expect(cardByTitle(adminPage, 'Sync card A edited')).toBeVisible();
  await expect(cardByTitle(memberPage, 'Sync card B edited')).toBeVisible();
  await expect(cardByTitle(memberPage, 'Sync card A edited')).toBeVisible({ timeout: 12_000 });
  await expect(cardByTitle(adminPage, 'Sync card B edited')).toBeVisible({ timeout: 12_000 });

  // Member goes offline, edits card A, while Admin edits the same card online.
  await memberContext.setOffline(true);
  await memberPage.getByRole('button', { name: 'Open card: Sync card A edited' }).click();
  const offlineDialog = memberPage.getByRole('dialog', { name: /^Card: / });
  await offlineDialog.getByRole('textbox', { name: 'Card title' }).fill('Member offline edit');
  await offlineDialog.getByRole('textbox', { name: 'Card title' }).press('Enter');
  await memberPage.keyboard.press('Escape');
  await expect(cardByTitle(memberPage, 'Member offline edit')).toBeVisible();

  await adminPage.getByRole('button', { name: 'Open card: Sync card A edited' }).click();
  const onlineDialog = adminPage.getByRole('dialog', { name: /^Card: / });
  await onlineDialog.getByRole('textbox', { name: 'Card title' }).fill('Admin online edit');
  await onlineDialog.getByRole('textbox', { name: 'Card title' }).press('Enter');
  await adminPage.keyboard.press('Escape');
  await expect(cardByTitle(adminPage, 'Admin online edit')).toBeVisible();
  const boardId = decodeURIComponent(adminPage.url().split('#/board/')[1]?.split('?')[0] ?? '');
  await expect
    .poll(
      async () =>
        adminPage.evaluate(async (id) => {
          const response = await fetch(`/api/boards/${encodeURIComponent(id)}`);
          if (!response.ok) return [];
          const data = (await response.json()) as {
            board?: { lists?: Array<{ cards?: Array<{ title: string }> }> };
          };
          return (data.board?.lists ?? []).flatMap((list) => (list.cards ?? []).map((card) => card.title));
        }, boardId),
      { timeout: 8_000 },
    )
    .toContain('Admin online edit');

  // On reconnect the offline queue pushes, hits the same-card conflict, shows the
  // clear message, and reloads that card to Admin's latest version.
  await memberContext.setOffline(false);
  await expect(memberPage.getByText(/was changed by someone else/)).toBeVisible({ timeout: 15_000 });
  await expect(cardByTitle(memberPage, 'Admin online edit')).toBeVisible({ timeout: 12_000 });
  await expect(cardByTitle(memberPage, 'Member offline edit')).toHaveCount(0);
  await expect(cardByTitle(memberPage, 'Sync card B edited')).toBeVisible();

  expect(adminErrors).toEqual([]);
  expect(memberErrors.filter((error) => !error.includes('ERR_INTERNET_DISCONNECTED'))).toEqual([]);
  await adminContext.close();
  await memberContext.close();
});

test('password reset: forgot password explains the disabled-but-logged path without SMTP and reset page validates tokens', async ({
  browser,
}) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors = collectErrors(page);

  await page.goto(`${SERVER}/`);
  await expect(page.getByTestId('team-auth-title')).toContainText('Sign in to');
  await page.getByRole('button', { name: /Forgot password\?/ }).click();
  await expect(page.getByTestId('team-auth-title')).toContainText('Reset your password');
  await page.locator('#auth-email').fill('nobody@example.com');
  await page.getByRole('button', { name: 'Send reset link' }).click();
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('Email sending is not set up');
  await expect(alert).toContainText('server console');

  await page.goto(`${SERVER}/reset-password?token=not-a-real-token`);
  await expect(page.getByTestId('reset-password-page')).toBeVisible();
  await page.locator('#reset-password').fill('newpassword456');
  await page.locator('#reset-password-confirm').fill('newpassword456');
  await page.getByRole('button', { name: 'Set new password' }).click();
  await expect(page.getByRole('alert')).toContainText('not valid');

  expect(
    errors.filter(
      (error) => !error.includes('501 (Not Implemented)') && !error.includes('400 (Bad Request)'),
    ),
  ).toEqual([]);
  await context.close();
});
