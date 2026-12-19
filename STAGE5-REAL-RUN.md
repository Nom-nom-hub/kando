# Stage 5 real run report — hosted mode with the test billing provider

- Date: 2026-12-17
- Command: `node scripts/hosted-real-run.mjs`
- Server: `server/kando serve --port 18082` with `KANDO_MODE=hosted`, `KANDO_WEB_DIR=dist`, a fresh temp data folder, `KANDO_LICENSE_SEED=kando-seed-realrun-0123456789abcdef0123456789`, `KANDO_OPERATOR_EMAILS=owner@kando.test`, `KANDO_BASE_URL=http://127.0.0.1:18082`.
- Billing: `KANDO_BILLING_PROVIDER` unset and no `STRIPE_*` variables, so the built-in **test provider** runs. No Stripe account, no card, no charge.
- Email: `KANDO_SMTP_HOST` unset, so every message goes to the console and the outbox only. No real email.
- Hosting: none. The server runs on `127.0.0.1` and stops when the script ends.
- Browser: Playwright Chromium (1440 x 900 desktop and 390 x 844 phone) against the same local server.

The script uses only the public HTTP API and the real web app. It checks the server mode and the three-plan table (Free, Pro, Team; no Business), signs up separate teams, proves isolation between them (boards, sync, members, exports, backups), fills Team A to the hosted Free limit of 3 active users, checks that basic automation is free and advanced automation is blocked, upgrades Team A to Team at the flat $30 per month through the test checkout with no seats or quantity (double click proves idempotency), runs renewal, failed payment and cancellation, checks the owner console, sign-up modes, waitlist approval, license key issue/revoke, and email outbox, then clicks through verification, pricing at both widths, hosted sign-up, the billing page with test checkout and plan changes, and waitlist approval in the browser.

## Captured output

```text
Kando stage 5 real run: hosted mode, built-in test billing provider, no external accounts.
Server: http://127.0.0.1:18082 (temp data folder, KANDO_MODE=hosted, KANDO_BILLING_PROVIDER unset -> test)

== 1. Server health and public plan table
  ok   health: mode=hosted
  ok   billing: provider=test, testMode=true
  ok   signup: mode=open
  ok   plans: Free, Pro, Team
  ok   Free: $0, hosted limit 3, self-hosted unlimited active users
  ok   Pro: $39 / year, does not raise the workspace cap
  ok   Team: $30 / month flat, unlimited users
  ok   Business is removed from the plan table

== 2. Sign up two separate teams
  ok   Team A: alice@team-a.test is Admin of "Team A" (ws_0e0d584bfbb2a4b1b6c4e952)
  ok   verification email queued, email starts unverified
  ok   Team B: bob@team-b.test is Admin of "Team B" (ws_19a956c088f6deb5a969a24f)
  ok   the two teams have different workspace ids

== 3. Isolation: teams cannot read or change each other
  ok   Team A creates board "Team A roadmap"
  ok   Team B GET Team A board -> 404 (not found)
  ok   Team B PUT Team A board -> 404
  ok   Team B DELETE Team A board -> 404
  ok   Team A board is unchanged after Team B attempts
  ok   sync: Team A sees 1 board, Team B sees 0
  ok   Team B sync is scoped to Team B workspace
  ok   Team A admin overview lists only Alice
  ok   Team B admin overview lists only Bob
  ok   Team B PATCH Team A member -> 404
  ok   Team A export holds only Team A data
  ok   Team B export holds only Team B data
  ok   Team B restore of Team A backup -> 400 (refused)
  ok   Team A restore of Team B backup -> 400 (refused)
  ok   Team B is still empty after refused restore

== 4. Free plan limit (3 active users) on Team A
  ok   Team A starts on Free, limit 3, provider test
  ok   Team A at the limit: 3 of 3 active users
  ok   4th active user is blocked: "This workspace has reached its limit of 3 active users. Upgrade the workspace plan for more active users, or remove an active user first. Boards stay readable."
  ok   Free plan allows a basic automation rule
  ok   Free plan blocks an advanced automation rule -> 403
  ok   Free plan still allows a normal board

== 5. Upgrade Team A to Team ($30 / month flat) through the test provider
  ok   checkout URL: http://127.0.0.1:18082/billing/test-checkout?session=test_cs_1
  ok   test checkout session: Team $30 / month = $30, no seats
  ok   Team B cannot open Team A checkout session -> 404
  ok   test checkout completed
  ok   test checkout completed again (same event id)
  ok   Team A plan: Team, status active
  ok   Team entitlements: unlimited users + advanced automation
  ok   invoices after double click: 1 paid invoice of $30 (idempotent)
  ok   Team allows the 4th member
  ok   Team allows a board with advanced automation rules
  ok   Team A now has 4 active users, limit 0 (unlimited)
  ok   Team B is still Free with 1 active user and no invoices
  ok   Team B (Free) still cannot add advanced automation rules

== 6. Renewal, failed payment and cancellation through test billing
  ok   simulate renewal -> 200
  ok   renewal added invoice #2 and moved period end 2027-01-17T16:00:31.358Z -> 2027-02-17T16:00:31.358Z
  ok   simulate failed payment -> 200
  ok   past due: plan stays Team with notice
  ok   failed payment recorded an open invoice
  ok   another renewal clears past_due
  ok   simulate cancellation -> 200
  ok   after cancel: effective plan Free, subscription canceled
  ok   fallback notice: "Your Team plan has ended. This workspace is on Free (3 active users). Boards and cards stay readable and exportable; new users above the free limit need an upgrade. This workspace has 4 active users and its limit is 3. Boards and cards stay readable and exportable. Remove users in Admin, or upgrade the plan."
  ok   nothing deleted on downgrade: automation board still readable
  ok   after cancellation new users above the Free limit are blocked
  ok   existing 4 active users can still sign in while over the Free limit

== 7. Owner console, sign-up modes and waiting list
  ok   operator account signs up and is marked operator
  ok   owner overview: mode=hosted, billing=test (test)
  ok   owner sees 3 workspaces: Team A (Team, canceled, 4/3); Team B (Free, active, 1/3); Kando HQ (Free, active, 1/3)
  ok   non-operator workspace Admin gets 403 on the owner console
  ok   email outbox has 14 messages: payment_failed, payment_succeeded, plan_cancelled, verify_signup, welcome
  ok   no SMTP configured: every email is "logged" in the outbox, nothing was sent
  ok   owner switches sign-up mode to waitlist
  ok   waitlist sign-up -> 202 waitlisted, no account or session
  ok   waitlisted person cannot sign in before approval
  ok   owner sees the waiting request without any password hash
  ok   owner approves waiting request -> workspace ws_0832a2d081492898b191b6f8
  ok   approved user signs in as Admin of Team C
  ok   Team C starts empty and separate from Team A and Team B
  ok   owner issues a KANDO1 license key for a self-hosted buyer
  ok   key is listed as active in the owner console
  ok   owner revokes the key
  ok   outbox templates now include: license_key_delivery, payment_failed, payment_succeeded, plan_cancelled, verify_signup, waiting_list_confirmation, welcome

== 8. UI click-through (browser)
  ok   verification token found in the owner outbox email
  ok   verify page: "Email verified" after opening the emailed link
  ok   verify page: used token is refused the second time
  ok   pricing page at 1440px shows Free, Pro and Team with flat Team pricing and no Business
  ok   pricing page at 390px shows Free, Pro and Team with flat Team pricing and no Business
  ok   sign-up page: hosted form creates "Team D" with workspace name and signs in as Admin
  ok   verify banner is shown for an unverified hosted account
  ok   billing page: Team B starts on Free
  ok   billing page: UI checkout through test provider upgrades Team B to Team
  ok   billing page: one invoice shown after the upgrade
  ok   billing page: test failed payment shows the past-due notice
  ok   billing page: test cancellation returns to Free with "plan has ended" notice
  ok   billing page: workspace data stays readable after cancellation
  ok   owner console UI lists 5 workspaces (Team A, Team B, Team C, Team D, Kando HQ)
  ok   owner console shows workspace names, plans and test billing mode
  ok   waitlist sign-up for Team E stored (202)
  ok   owner console UI: approve creates Team E for the waiting person

REAL RUN PASSED: all checks passed.
```

## What this run shows

- Hosted mode serves the real built web app and API on one server with no external account.
- Team A and Team B cannot read or change each other's boards, members, exports or backups.
- Hosted Free stops at 3 active users. Basic automation rules are free; advanced rules need Pro or Team. Team removes the user limit and allows advanced automation.
- The test provider completes checkout, renewal, failed payment and cancellation through the same endpoints and event handler as Stripe. Team checkout is one flat $30 per month with no seats or quantity. Repeating the checkout completion does not add a second invoice. Cancellation keeps all data readable and only blocks new users above the Free limit.
- The owner console is operator-only, shows each workspace with plan, active users and status, approves a waitlist request, issues and revokes a self-hosted Team key, and lists every email in the outbox as `logged` with nothing sent.
- The browser flow works at 1440 and 390: verify page, pricing with Free, Pro and Team, hosted sign-up with workspace name, Plan & billing with test checkout, past-due and cancellation notices, and waitlist approval.

## Not covered by this run (owner steps for live payments)

- A live Stripe checkout, portal session and real webhook delivery. The Stripe provider is tested against a fake Stripe HTTP server in `server/internal/server/hosted_test.go` (`TestStripeProviderHTTPFlow`, `TestWebhookSignatureAndIdempotency`), including bad signatures and duplicate events.
- Real SMTP delivery. The SMTP sender is tested with a local capture server in Go tests; this run uses the console + outbox sender.
- Public hosting, DNS, TLS certificate and `KANDO_BASE_URL` on a real HTTPS domain.

See the README section **Hosted mode** for the env vars and the test-to-Stripe switch checklist.
