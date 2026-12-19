// Real run of Kando in hosted mode with the built-in test billing provider.
// Starts server/kando (built from server/, serving dist/), signs up two teams,
// upgrades one to Team, checks limits and isolation, clicks through the UI
// pages, and prints a report. No external accounts, keys, charges or emails.
//
// Usage:
//   npm run build && npm run sync:web
//   (cd server && go build -o kando .)
//   node scripts/hosted-real-run.mjs
import { chromium, request } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = Number(process.env.KANDO_HOSTED_PORT ?? 18082);
const BASE = `http://127.0.0.1:${PORT}`;
const SEED = process.env.KANDO_LICENSE_SEED ?? 'kando-seed-realrun-0123456789abcdef0123456789';

const lines = [];
let failures = 0;
function log(message) {
  lines.push(message);
  console.log(message);
}
function check(condition, message) {
  if (condition) {
    log(`  ok   ${message}`);
  } else {
    failures += 1;
    log(`  FAIL ${message}`);
  }
}
function section(title) {
  log('');
  log(`== ${title}`);
}

const dataDir = await mkdtemp(join(tmpdir(), 'kando-hosted-realrun-'));
const env = { ...process.env };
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
  delete env[key];
}
const server = spawn('server/kando', ['serve', '--port', String(PORT), '--data-dir', dataDir], {
  env: {
    ...env,
    KANDO_WEB_DIR: 'dist',
    KANDO_MODE: 'hosted',
    KANDO_LICENSE_SEED: SEED,
    KANDO_OPERATOR_EMAILS: 'owner@kando.test',
    KANDO_BASE_URL: BASE,
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
server.stdout.on('data', (chunk) => {
  serverLog += String(chunk);
});
server.stderr.on('data', (chunk) => {
  serverLog += String(chunk);
});

async function waitForServer() {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return;
    } catch {
      // still starting
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Hosted server did not start. Log:\n${serverLog}`);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let browser;
try {
  await waitForServer();
  log('Kando stage 5 real run: hosted mode, built-in test billing provider, no external accounts.');
  log(`Server: ${BASE} (temp data folder, KANDO_MODE=hosted, KANDO_BILLING_PROVIDER unset -> test)`);

  section('1. Server health and public plan table');
  const anon = await request.newContext({ baseURL: BASE });
  const health = await (await anon.get('/api/health')).json();
  check(health.ok === true && health.mode === 'hosted', `health: mode=${health.mode}`);
  check(health.billingProvider === 'test' && health.testMode === true, `billing: provider=${health.billingProvider}, testMode=${health.testMode}`);
  check(health.signupMode === 'open' && health.signupOpen === true, `signup: mode=${health.signupMode}`);
  const plansRes = await (await anon.get('/api/plans')).json();
  const byId = Object.fromEntries(plansRes.plans.map((plan) => [plan.id, plan]));
  check(plansRes.plans.length === 3, `plans: ${plansRes.plans.map((p) => p.name).join(', ')}`);
  check(byId.free.priceCents === 0 && byId.free.activeUserLimit === 3 && byId.free.selfHostedActiveUserLimit === 0, 'Free: $0, hosted limit 3, self-hosted unlimited active users');
  check(byId.pro.priceCents === 3900 && byId.pro.interval === 'year' && byId.pro.activeUserLimit === 3, 'Pro: $39 / year, does not raise the workspace cap');
  check(byId.team.priceCents === 3000 && byId.team.interval === 'month' && byId.team.activeUserLimit === 0, 'Team: $30 / month flat, unlimited users');
  check(!byId.business, 'Business is removed from the plan table');
  await anon.dispose();

  section('2. Sign up two separate teams');
  const teamA = await request.newContext({ baseURL: BASE });
  const signA = await teamA.post('/api/auth/signup', {
    data: { email: 'alice@team-a.test', displayName: 'Alice Morgan', password: 'password123', workspaceName: 'Team A' },
  });
  const authA = await signA.json();
  check(signA.status() === 201 && authA.workspace?.name === 'Team A' && authA.role === 'Admin', `Team A: ${authA.user?.email} is Admin of "${authA.workspace?.name}" (${authA.workspace?.id})`);
  check(authA.verificationSent === true && authA.user?.emailVerified === false, 'verification email queued, email starts unverified');
  const teamB = await request.newContext({ baseURL: BASE });
  const signB = await teamB.post('/api/auth/signup', {
    data: { email: 'bob@team-b.test', displayName: 'Bob Chen', password: 'password123', workspaceName: 'Team B' },
  });
  const authB = await signB.json();
  check(signB.status() === 201 && authB.workspace?.name === 'Team B' && authB.role === 'Admin', `Team B: ${authB.user?.email} is Admin of "${authB.workspace?.name}" (${authB.workspace?.id})`);
  check(authA.workspace.id !== authB.workspace.id, 'the two teams have different workspace ids');

  section('3. Isolation: teams cannot read or change each other');
  const newBoard = (id, title) => ({
    id,
    title,
    visibility: 'workspace',
    lists: [{ id: 'list-1', title: 'To do', cards: [{ id: 'card-1', title: 'First card', comments: [], activity: [] }] }],
    activity: [],
    permissions: { roles: {} },
  });
  const createA = await teamA.post('/api/boards', { data: { board: newBoard('board-team-a', 'Team A roadmap') } });
  check(createA.status() === 201, 'Team A creates board "Team A roadmap"');
  const bReadA = await teamB.get('/api/boards/board-team-a');
  check(bReadA.status() === 404, `Team B GET Team A board -> ${bReadA.status()} (not found)`);
  const bWriteA = await teamB.put('/api/boards/board-team-a', { data: { board: newBoard('board-team-a', 'Hacked'), baseRevision: 1 } });
  check(bWriteA.status() === 404, `Team B PUT Team A board -> ${bWriteA.status()}`);
  const bDeleteA = await teamB.delete('/api/boards/board-team-a');
  check(bDeleteA.status() === 404, `Team B DELETE Team A board -> ${bDeleteA.status()}`);
  const stillA = await (await teamA.get('/api/boards/board-team-a')).json();
  check(stillA.board?.title === 'Team A roadmap' && stillA.revision === 1, 'Team A board is unchanged after Team B attempts');
  const syncB = await (await teamB.get('/api/sync')).json();
  const syncA = await (await teamA.get('/api/sync')).json();
  check(syncB.state.boards.length === 0 && syncA.state.boards.length === 1, `sync: Team A sees ${syncA.state.boards.length} board, Team B sees ${syncB.state.boards.length}`);
  check(syncB.state.activeWorkspaceId === authB.workspace.id, 'Team B sync is scoped to Team B workspace');
  const overviewA = await (await teamA.get('/api/admin/overview')).json();
  const overviewB = await (await teamB.get('/api/admin/overview')).json();
  check(overviewA.members.length === 1 && overviewA.members[0].email === 'alice@team-a.test', 'Team A admin overview lists only Alice');
  check(overviewB.members.length === 1 && overviewB.members[0].email === 'bob@team-b.test', 'Team B admin overview lists only Bob');
  const bPatchA = await teamB.patch(`/api/admin/members/${authA.user.id}`, { data: { role: 'Guest' } });
  check(bPatchA.status() === 404, `Team B PATCH Team A member -> ${bPatchA.status()}`);
  const backupA = await (await teamA.get('/api/admin/backup')).json();
  const backupB = await (await teamB.get('/api/admin/backup')).json();
  check(backupA.workspaceId === authA.workspace.id && backupA.boards.length === 1 && backupA.boards[0].id === 'board-team-a', 'Team A export holds only Team A data');
  check(backupB.workspaceId === authB.workspace.id && backupB.boards.length === 0, 'Team B export holds only Team B data');
  const restoreB = await teamB.post('/api/admin/restore', { data: backupA });
  check(restoreB.status() === 400, `Team B restore of Team A backup -> ${restoreB.status()} (refused)`);
  const restoreA = await teamA.post('/api/admin/restore', { data: backupB });
  check(restoreA.status() === 400, `Team A restore of Team B backup -> ${restoreA.status()} (refused)`);
  const syncAfter = await (await teamB.get('/api/sync')).json();
  check(syncAfter.state.boards.length === 0, 'Team B is still empty after refused restore');

  section('4. Free plan limit (3 active users) on Team A');
  const billingA0 = await (await teamA.get('/api/billing')).json();
  check(billingA0.plan.id === 'free' && billingA0.entitlements.limit === 3, `Team A starts on Free, limit ${billingA0.entitlements.limit}, provider ${billingA0.provider}`);
  for (let index = 1; index <= 2; index += 1) {
    const email = `member${String(index).padStart(2, '0')}@team-a.test`;
    const created = await teamA.post('/api/admin/members', {
      data: { email, displayName: `Member ${String(index).padStart(2, '0')}`, password: 'password123', role: 'Member' },
    });
    if (created.status() !== 201) throw new Error(`member ${index} create failed: ${created.status()}`);
    const memberCtx = await request.newContext({ baseURL: BASE });
    const login = await memberCtx.post('/api/auth/login', { data: { email, password: 'password123' } });
    if (login.status() !== 200) throw new Error(`member ${index} login failed: ${login.status()}`);
    await memberCtx.dispose();
  }
  const billingA1 = await (await teamA.get('/api/billing')).json();
  check(billingA1.entitlements.activeUsers === 3 && billingA1.entitlements.limit === 3, `Team A at the limit: ${billingA1.entitlements.activeUsers} of ${billingA1.entitlements.limit} active users`);
  const fourth = await teamA.post('/api/admin/members', {
    data: { email: 'member04@team-a.test', displayName: 'Member Four', password: 'password123', role: 'Member' },
  });
  const fourthBody = await fourth.json();
  check(fourth.status() === 403 && /limit of 3/.test(fourthBody.error ?? ''), `4th active user is blocked: "${fourthBody.error}"`);
  const basicBoard = newBoard('board-team-a-basic', 'Basic automation board');
  basicBoard.automation = {
    rules: [
      {
        id: 'rule-basic',
        name: 'Basic rule',
        trigger: { type: 'card_created' },
        conditions: [],
        actions: [{ id: 'action-1', type: 'add_comment', text: 'Hello' }],
      },
    ],
  };
  const basicAuto = await teamA.post('/api/boards', { data: { board: basicBoard } });
  check(basicAuto.status() === 201, 'Free plan allows a basic automation rule');
  const freeBoard = newBoard('board-team-a-auto', 'Advanced automation board');
  freeBoard.automation = {
    rules: [
      {
        id: 'rule-1',
        name: 'Advanced rule',
        trigger: { type: 'card_created' },
        conditions: [{ id: 'condition-1', type: 'in_list', listId: 'list-1' }],
        actions: [{ id: 'action-1', type: 'add_comment', text: 'Hi' }],
      },
    ],
  };
  const freeAuto = await teamA.post('/api/boards', { data: { board: freeBoard } });
  check(freeAuto.status() === 403, `Free plan blocks an advanced automation rule -> ${freeAuto.status()}`);
  delete freeBoard.automation;
  const plainBoard = await teamA.post('/api/boards', { data: { board: freeBoard } });
  check(plainBoard.status() === 201, 'Free plan still allows a normal board');

  section('5. Upgrade Team A to Team ($30 / month flat) through the test provider');
  const checkout = await teamA.post('/api/billing/checkout', { data: { plan: 'team' } });
  const checkoutBody = await checkout.json();
  check(checkout.status() === 200 && checkoutBody.provider === 'test' && checkoutBody.url.includes('/billing/test-checkout?session='), `checkout URL: ${checkoutBody.url}`);
  const sessionId = checkoutBody.sessionId;
  const sessionInfo = await (await teamA.get(`/api/billing/test/session/${sessionId}`)).json();
  check(sessionInfo.session?.amountCents === 3000 && sessionInfo.session?.seats === undefined && sessionInfo.session?.priceLabel === '$30 / month', `test checkout session: ${sessionInfo.session?.planName} ${sessionInfo.session?.priceLabel} = $${(sessionInfo.session?.amountCents ?? 0) / 100}, no seats`);
  const otherTeamSession = await teamB.get(`/api/billing/test/session/${sessionId}`);
  check(otherTeamSession.status() === 404, `Team B cannot open Team A checkout session -> ${otherTeamSession.status()}`);
  const complete1 = await teamA.post(`/api/billing/test/session/${sessionId}/complete`);
  check(complete1.status() === 200, 'test checkout completed');
  const complete2 = await teamA.post(`/api/billing/test/session/${sessionId}/complete`);
  check(complete2.status() === 200, 'test checkout completed again (same event id)');
  const billingA2 = await (await teamA.get('/api/billing')).json();
  check(billingA2.plan.id === 'team' && billingA2.subscription.status === 'active', `Team A plan: ${billingA2.plan.name}, status ${billingA2.subscription.status}`);
  check(billingA2.entitlements.limit === 0 && billingA2.entitlements.features.includes('advanced-automation'), 'Team entitlements: unlimited users + advanced automation');
  check(billingA2.invoices.length === 1 && billingA2.invoices[0].amountCents === 3000 && billingA2.invoices[0].status === 'paid', `invoices after double click: ${billingA2.invoices.length} paid invoice of $${billingA2.invoices[0].amountCents / 100} (idempotent)`);
  const fourthAfter = await teamA.post('/api/admin/members', {
    data: { email: 'member04@team-a.test', displayName: 'Member Four', password: 'password123', role: 'Member' },
  });
  check(fourthAfter.status() === 201, 'Team allows the 4th member');
  const member04 = await request.newContext({ baseURL: BASE });
  await member04.post('/api/auth/login', { data: { email: 'member04@team-a.test', password: 'password123' } });
  await member04.dispose();
  const autoBoard = newBoard('board-team-a-auto2', 'Advanced automation board 2');
  autoBoard.automation = {
    rules: [
      {
        id: 'rule-1',
        name: 'Advanced rule',
        trigger: { type: 'card_created' },
        conditions: [{ id: 'condition-1', type: 'in_list', listId: 'list-1' }],
        actions: [{ id: 'action-1', type: 'add_comment', text: 'Hi' }],
      },
    ],
  };
  const teamAuto = await teamA.post('/api/boards', { data: { board: autoBoard } });
  check(teamAuto.status() === 201, 'Team allows a board with advanced automation rules');
  const billingA3 = await (await teamA.get('/api/billing')).json();
  check(billingA3.entitlements.activeUsers === 4 && billingA3.entitlements.limit === 0, `Team A now has ${billingA3.entitlements.activeUsers} active users, limit 0 (unlimited)`);
  const teamBBilling = await (await teamB.get('/api/billing')).json();
  check(teamBBilling.plan.id === 'free' && teamBBilling.entitlements.activeUsers === 1 && teamBBilling.invoices.length === 0, 'Team B is still Free with 1 active user and no invoices');
  const teamBNoAuto = newBoard('board-team-b-auto', 'Beta automation');
  teamBNoAuto.automation = {
    rules: [
      {
        id: 'r1',
        name: 'Advanced rule',
        trigger: { type: 'card_created' },
        conditions: [{ id: 'c1', type: 'in_list', listId: 'list-1' }],
        actions: [{ id: 'a1', type: 'add_comment', text: 'Hi' }],
      },
    ],
  };
  const teamBAuto = await teamB.post('/api/boards', { data: { board: teamBNoAuto } });
  check(teamBAuto.status() === 403, 'Team B (Free) still cannot add advanced automation rules');

  section('6. Renewal, failed payment and cancellation through test billing');
  const endBefore = billingA3.subscription.currentPeriodEnd;
  const renew = await teamA.post('/api/billing/test/renew');
  check(renew.status() === 200, 'simulate renewal -> 200');
  const billingA4 = await (await teamA.get('/api/billing')).json();
  check(billingA4.invoices.length === 2 && billingA4.subscription.currentPeriodEnd > endBefore, `renewal added invoice #${billingA4.invoices.length} and moved period end ${endBefore} -> ${billingA4.subscription.currentPeriodEnd}`);
  const fail = await teamA.post('/api/billing/test/fail');
  check(fail.status() === 200, 'simulate failed payment -> 200');
  const billingA5 = await (await teamA.get('/api/billing')).json();
  check(billingA5.subscription.status === 'past_due' && /last payment did not go through/.test(billingA5.entitlements.notice ?? ''), `past due: plan stays ${billingA5.plan.name} with notice`);
  check(billingA5.invoices.length === 3, 'failed payment recorded an open invoice');
  await teamA.post('/api/billing/test/renew');
  const billingA6 = await (await teamA.get('/api/billing')).json();
  check(billingA6.subscription.status === 'active', 'another renewal clears past_due');
  const cancel = await teamA.post('/api/billing/test/cancel');
  check(cancel.status() === 200, 'simulate cancellation -> 200');
  const billingA7 = await (await teamA.get('/api/billing')).json();
  check(billingA7.plan.id === 'free' && billingA7.entitlements.plan === 'free' && billingA7.subscription.status === 'canceled', `after cancel: effective plan ${billingA7.plan.name}, subscription ${billingA7.subscription.status}`);
  check(billingA7.entitlements.limit === 3 && billingA7.entitlements.overLimit === true && /Team plan has ended/.test(billingA7.entitlements.notice ?? ''), `fallback notice: "${billingA7.entitlements.notice}"`);
  const boardAfterCancel = await teamA.get('/api/boards/board-team-a-auto2');
  check(boardAfterCancel.status() === 200, 'nothing deleted on downgrade: automation board still readable');
  const blocked12 = await teamA.post('/api/admin/members', {
    data: { email: 'member12@team-a.test', displayName: 'Member Twelve', password: 'password123', role: 'Member' },
  });
  check(blocked12.status() === 403, 'after cancellation new users above the Free limit are blocked');
  const existingLogin = await request.newContext({ baseURL: BASE });
  const relogin = await existingLogin.post('/api/auth/login', { data: { email: 'member04@team-a.test', password: 'password123' } });
  check(relogin.status() === 200, 'existing 4 active users can still sign in while over the Free limit');
  await existingLogin.dispose();

  section('7. Owner console, sign-up modes and waiting list');
  const owner = await request.newContext({ baseURL: BASE });
  const ownerSignup = await owner.post('/api/auth/signup', {
    data: { email: 'owner@kando.test', displayName: 'Maya Owner', password: 'password123', workspaceName: 'Kando HQ' },
  });
  const ownerAuth = await ownerSignup.json();
  check(ownerSignup.status() === 201 && ownerAuth.user?.operator === true, 'operator account signs up and is marked operator');
  const ownerOverview = await (await owner.get('/api/owner/overview')).json();
  check(ownerOverview.mode === 'hosted' && ownerOverview.billing.provider === 'test' && ownerOverview.billing.testMode === true, `owner overview: mode=${ownerOverview.mode}, billing=${ownerOverview.billing.provider} (test)`);
  check(ownerOverview.workspaces.length === 3, `owner sees ${ownerOverview.workspaces.length} workspaces: ${ownerOverview.workspaces.map((w) => `${w.name} (${w.planName}, ${w.status}, ${w.activeUsers}/${w.limit === 0 ? '∞' : w.limit})`).join('; ')}`);
  const ownerNoAccess = await teamA.get('/api/owner/overview');
  check(ownerNoAccess.status() === 403, `non-operator workspace Admin gets ${ownerNoAccess.status()} on the owner console`);
  const templates = new Set(ownerOverview.outbox.map((entry) => entry.template));
  check(templates.has('verify_signup') && templates.has('welcome') && templates.has('payment_succeeded') && templates.has('payment_failed') && templates.has('plan_cancelled'), `email outbox has ${ownerOverview.outbox.length} messages: ${[...templates].sort().join(', ')}`);
  check(ownerOverview.outbox.every((entry) => entry.status === 'logged'), 'no SMTP configured: every email is "logged" in the outbox, nothing was sent');

  const setWaitlist = await owner.put('/api/owner/settings', { data: { signupMode: 'waitlist' } });
  check(setWaitlist.status() === 200, 'owner switches sign-up mode to waitlist');
  const waitCtx = await request.newContext({ baseURL: BASE });
  const waitSignup = await waitCtx.post('/api/auth/signup', {
    data: { email: 'wanda@team-c.test', displayName: 'Wanda Lane', password: 'password123', workspaceName: 'Team C' },
  });
  const waitBody = await waitSignup.json();
  check(waitSignup.status() === 202 && waitBody.waitlisted === true && waitBody.authenticated === false, 'waitlist sign-up -> 202 waitlisted, no account or session');
  await waitCtx.dispose();
  const waitLogin = await request.newContext({ baseURL: BASE });
  const waitLoginRes = await waitLogin.post('/api/auth/login', { data: { email: 'wanda@team-c.test', password: 'password123' } });
  check(waitLoginRes.status() === 401, 'waitlisted person cannot sign in before approval');
  await waitLogin.dispose();
  const overviewWait = await (await owner.get('/api/owner/overview')).json();
  const wanda = overviewWait.waitingList.find((item) => item.email === 'wanda@team-c.test');
  check(wanda?.status === 'waiting' && !JSON.stringify(overviewWait).includes('passwordHash'), 'owner sees the waiting request without any password hash');
  const approve = await owner.post(`/api/owner/waitlist/${wanda.id}/approve`);
  const approveBody = await approve.json();
  check(approve.status() === 200 && approveBody.workspaceId, `owner approves waiting request -> workspace ${approveBody.workspaceId}`);
  const wandaCtx = await request.newContext({ baseURL: BASE });
  const wandaLogin = await wandaCtx.post('/api/auth/login', { data: { email: 'wanda@team-c.test', password: 'password123' } });
  const wandaAuth = await wandaLogin.json();
  check(wandaLogin.status() === 200 && wandaAuth.workspace?.name === 'Team C' && wandaAuth.role === 'Admin', 'approved user signs in as Admin of Team C');
  const wandaSync = await (await wandaCtx.get('/api/sync')).json();
  check(wandaSync.state.boards.length === 0, 'Team C starts empty and separate from Team A and Team B');
  await wandaCtx.dispose();
  await owner.put('/api/owner/settings', { data: { signupMode: 'open' } });

  const issueKey = await owner.post('/api/owner/keys', {
    data: { customer: 'Self-hosted Co', email: 'buyer@selfhosted.test', expires: '2027-12-31' },
  });
  const issued = await issueKey.json();
  check(issueKey.status() === 201 && issued.key?.key?.startsWith('KANDO1.'), 'owner issues a KANDO1 license key for a self-hosted buyer');
  const overviewKeys = await (await owner.get('/api/owner/overview')).json();
  check(overviewKeys.keys.length === 1 && overviewKeys.keys[0].status === 'active', 'key is listed as active in the owner console');
  const revoke = await owner.post(`/api/owner/keys/${issued.key.id}/revoke`);
  check(revoke.status() === 200, 'owner revokes the key');
  const templatesAfter = new Set((await (await owner.get('/api/owner/overview')).json()).outbox.map((entry) => entry.template));
  check(templatesAfter.has('license_key_delivery') && templatesAfter.has('waiting_list_confirmation') && templatesAfter.has('waiting_list_invite') === false, `outbox templates now include: ${[...templatesAfter].sort().join(', ')}`);
  await owner.dispose();

  section('8. UI click-through (browser)');
  browser = await chromium.launch();

  // Verify page: read Alice's verification token from the owner outbox via API.
  const ownerCtx2 = await request.newContext({ baseURL: BASE });
  await ownerCtx2.post('/api/auth/login', { data: { email: 'owner@kando.test', password: 'password123' } });
  const ownerOv2 = await (await ownerCtx2.get('/api/owner/overview')).json();
  const aliceMail = ownerOv2.outbox.find((entry) => entry.toEmail === 'alice@team-a.test' && entry.template === 'verify_signup');
  const verifyToken = /token=([A-Za-z0-9_-]+)/.exec(aliceMail?.body ?? '')?.[1];
  await ownerCtx2.dispose();
  check(Boolean(verifyToken), 'verification token found in the owner outbox email');
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/verify?token=${verifyToken}`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'Email verified' }).waitFor({ timeout: 10000 });
    check(true, 'verify page: "Email verified" after opening the emailed link');
    await page.goto(`${BASE}/verify?token=${verifyToken}`, { waitUntil: 'domcontentloaded' });
    await page.getByText('This link did not work').waitFor({ timeout: 10000 });
    check(true, 'verify page: used token is refused the second time');
    await ctx.close();
  }

  // Pricing page at 1440 and 390.
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const ctx = await browser.newContext({ viewport: { width, height } });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/pricing`, { waitUntil: 'networkidle' });
    await page.getByTestId('pricing-page').waitFor();
    const text = await page.locator('body').innerText();
    check(
      ['Free', 'Pro', 'Team', '$39 / year', '$30 / month', 'No seats, no minimum, no per-user math'].every((part) => text.includes(part)) && !text.includes('Business'),
      `pricing page at ${width}px shows Free, Pro and Team with flat Team pricing and no Business`,
    );
    await ctx.close();
  }

  // Sign-up page: create Team D through the real form with a workspace name.
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('team-auth-title').waitFor();
    await page.getByRole('button', { name: 'Create a free workspace' }).click();
    await page.locator('#auth-workspace-name').waitFor();
    await page.locator('#auth-workspace-name').fill('Team D');
    await page.locator('#auth-display-name').fill('Dana Diaz');
    await page.locator('#auth-email').fill('dana@team-d.test');
    await page.locator('#auth-password').fill('password123');
    await page.getByRole('button', { name: 'Create workspace' }).click();
    await page.getByTestId('team-bar').waitFor({ timeout: 15000 });
    await page.getByTestId('verify-banner').waitFor();
    const syncText = await page.evaluate(async () => {
      const res = await fetch('/api/sync');
      return res.text();
    });
    const sync = JSON.parse(syncText);
    check(sync.state.workspaces?.[0]?.name === 'Team D' && sync.role === 'Admin', 'sign-up page: hosted form creates "Team D" with workspace name and signs in as Admin');
    check(sync.user?.emailVerified === false, 'verify banner is shown for an unverified hosted account');
    await ctx.close();
  }

  // Billing page: Bob (Team B) upgrades to Team through the test checkout, fails a payment, then cancels.
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('team-auth-title').waitFor();
    await page.locator('#auth-email').fill('bob@team-b.test');
    await page.locator('#auth-password').fill('password123');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByTestId('team-bar').waitFor({ timeout: 15000 });
    await page.getByRole('button', { name: 'Plan', exact: true }).click();
    await page.getByTestId('billing-current-plan').waitFor();
    await page.waitForURL('**/billing');
    check((await page.getByTestId('billing-plan-name').innerText()).trim() === 'Free', 'billing page: Team B starts on Free');
    await page.getByTestId('billing-choose-team').click();
    await page.waitForURL('**/billing/test-checkout?session=*', { timeout: 10000 });
    await page.getByTestId('test-checkout-pay').waitFor();
    await page.getByTestId('test-checkout-pay').click();
    await page.waitForURL('**/billing?checkout=success', { timeout: 10000 });
    await page.getByTestId('billing-current-plan').waitFor();
    await page.getByTestId('billing-plan-name').filter({ hasText: 'Team' }).waitFor({ timeout: 10000 });
    check(true, 'billing page: UI checkout through test provider upgrades Team B to Team');
    check((await page.getByTestId('billing-invoice-row').count()) === 1, 'billing page: one invoice shown after the upgrade');
    await page.getByTestId('test-fail').click();
    await page.getByTestId('billing-notice').filter({ hasText: 'last payment did not go through' }).waitFor({ timeout: 10000 });
    check(true, 'billing page: test failed payment shows the past-due notice');
    await page.getByTestId('test-cancel').click();
    await page.getByTestId('billing-plan-name').filter({ hasText: 'Free' }).waitFor({ timeout: 10000 });
    await page.getByTestId('billing-notice').filter({ hasText: 'plan has ended' }).waitFor({ timeout: 10000 });
    check(true, 'billing page: test cancellation returns to Free with "plan has ended" notice');
    const boardStill = await page.evaluate(async () => (await fetch('/api/sync')).status);
    check(boardStill === 200, 'billing page: workspace data stays readable after cancellation');
    await ctx.close();
  }

  // Owner console: waiting list approve through the UI, and check workspaces table.
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('team-auth-title').waitFor();
    await page.locator('#auth-email').fill('owner@kando.test');
    await page.locator('#auth-password').fill('password123');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByTestId('team-bar').waitFor({ timeout: 15000 });
    await page.getByRole('link', { name: 'Owner' }).click();
    await page.getByTestId('owner-workspaces').waitFor();
    await page.waitForURL('**/owner');
    const rows = await page.getByTestId('owner-workspace-row').count();
    check(rows >= 4, `owner console UI lists ${rows} workspaces (Team A, Team B, Team C, Team D, Kando HQ)`);
    const body = (await page.locator('body').innerText()).toLowerCase();
    check(body.includes('team a') && body.includes('team b') && body.includes('free') && body.includes('test mode'), 'owner console shows workspace names, plans and test billing mode');
    // Waiting list through the UI: switch mode to waitlist, submit a request via API, approve in the UI.
    await page.getByLabel('Sign-up mode').selectOption('waitlist');
    await page.getByRole('button', { name: 'Save sign-up mode' }).click();
    await page.getByText('Waiting-list mode is on').waitFor({ timeout: 10000 });
    const wl = await request.newContext({ baseURL: BASE });
    const wlSignup = await wl.post('/api/auth/signup', {
      data: { email: 'sam@team-e.test', displayName: 'Sam Rivera', password: 'password123', workspaceName: 'Team E' },
    });
    check(wlSignup.status() === 202, 'waitlist sign-up for Team E stored (202)');
    await wl.dispose();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByTestId('owner-workspaces').waitFor();
    const row = page.getByTestId('owner-waitlist-row').filter({ hasText: 'sam@team-e.test' });
    await row.waitFor();
    await row.getByTestId('owner-approve').click();
    await page.getByText('was created for sam@team-e.test').waitFor({ timeout: 10000 });
    check(true, 'owner console UI: approve creates Team E for the waiting person');
    await page.getByLabel('Sign-up mode').selectOption('open');
    await page.getByRole('button', { name: 'Save sign-up mode' }).click();
    await page.getByText('Sign-up is open').waitFor({ timeout: 10000 });
    await ctx.close();
  }

  log('');
  log(failures === 0 ? 'REAL RUN PASSED: all checks passed.' : `REAL RUN FAILED: ${failures} check(s) failed.`);
  if (failures > 0) process.exitCode = 1;
} catch (error) {
  console.error('Real run stopped with an error:', error);
  console.error('Server log tail:', serverLog.slice(-2000));
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  server.kill('SIGTERM');
  await sleep(400);
  await rm(dataDir, { recursive: true, force: true }).catch(() => {});
}
