# Kando — Product Notes

## What it is

Kando is a free, local-first project-management workspace for the browser, with an optional self-hosted team server for small teams (5 to 15 people). Local mode gives one person a calm place to plan projects, move work forward, and see what needs attention next, and keeps everything in the browser. Team mode runs on a Go + SQLite server that the team hosts on their own computer, office network or VPS: everyone signs in, boards stay in sync, and no cloud service of ours is involved. Stage 5 adds a hosted mode to the same server: many separate customer workspaces on one server with public sign-up, plans, a billing layer (built-in test provider by default, Stripe by env vars) and an owner console. Hosting, live payments and real email are switched on later by the owner; nothing in this stage charges a card or sends a real email. Kando has its own name, brand, wording, illustrations, and warm light theme, plus an optional dark theme. It does not use Trello logos, assets, fonts, copy, or colours; the Trello name appears only to describe the JSON import.

## What is included

### Workspaces, members and collections
- **Workspace switcher** in the header: switch between workspaces, create a new one, and open workspace settings. Each workspace keeps its own boards, collections, members, and default board background.
- **Create, rename, duplicate, archive, and delete** workspaces. Delete asks for confirmation and warns when the workspace still has boards.
- **Workspace members**: name, colour, initials avatar, optional local email label, and a role label (Admin, Member, Observer, Guest). The current user (You) is Admin. In local mode roles and emails are local labels only; in team mode the server enforces roles and visibility.
- **Board permissions**: each board stores a permission list mapping workspace members to Admin, Member, Observer, or Guest access. Board members are picked from workspace members.
- **View as**: Settings and workspace settings let you preview the app as another workspace member. If that member is Observer or Guest on a board (or has no access), the board shows a clear read-only banner and hides editing controls.
- **Collections**: create named collections in workspace settings, move boards into them from the board actions menu, and collapse or expand collection sections on the workspace home. Toggle **All boards** / **By collection**.
- **Recently viewed boards** on the workspace home, with one-click return to the last boards you opened.

### Local-pro board features
- **Board info** in the header: description and visibility label (Private, Workspace, Public link) with a short note about sharing. Local mode keeps these as local labels; team mode enforces board visibility on the server.
- **Board activity** panel from the board menu: records board created or renamed, list and card adds, moves and archives, member, label, permission, and custom field changes.
- **Priority** on cards: None, Low, Medium, High, or Urgent, with a badge on the card front, a control in card detail, a filter option, and a column in List view.
- **Custom fields** per board: text, number, date, dropdown with options, or checkbox. Managed in board settings, edited in card detail, shown as chips on the card front, filterable on the filter bar, and shown in List view. Deleting a field removes its values after confirmation.
- **Card templates**: **Save as template** from card detail or the card menu. **From template** appears in each list's add-card menu and in the add-card and quick-capture dialogs. Templates keep title, description, labels, priority, checklists, and custom field defaults, and can be managed or deleted in board settings.
- **Recurring cards**: repeat None, Daily, Weekdays, Weekly, or Monthly with an optional end date. Ticking the due date done or moving the card into a list marked as a Done list creates the next copy with the next due date, resets checklist ticks, and shows a repeat icon on the card.
- **Card links**: Related, Blocking, and Blocked by links added with a `#` search picker in card detail. Linked cards are listed on the card. Blocked cards show a red badge on the front, cards that block others show a warning badge, and moving a card that blocks others opens a warning dialog.
- **Subtasks**: **Add subtask** creates a real child card in the same board and links it to the parent. Tick a subtask to complete it (it moves to the Done list if one exists, otherwise it is marked done). Parent cards show a progress bar on the front, and card detail lists subtasks with progress.
- **Voting and watching**: toggle a vote with a count and toggle watching with an eye marker, shown in card detail and on the card front.
- **Time tracking**: optional estimate in hours, Start/Stop timer, and manual add minutes. Card detail shows tracked time against the estimate with a progress bar; the card front shows an amber overtime badge when tracked time passes the estimate.
- **Bulk edit**: checkboxes in List view, or **Select** mode or `Ctrl/Cmd+click` in Board view. The bulk bar moves cards, adds or removes labels, assigns members, sets priority, archives, or deletes the selection, with undo.
- **Saved filters and search**: the filter bar has **Save this filter**; saved filters persist per board and can be applied or deleted from the **Saved filters** dropdown. Search covers titles, descriptions, comments, and attachment file names, highlights matches, and shows which field matched.
- **List upgrades**: inline list description from the list menu, optional WIP limit with an amber warning when over, collapse/expand with the card count kept, and one-time sorting by due date, priority, title, or created date with a visible “sorted” state. Manual drag still works.
- **My Cards**: a workspace-level page listing cards assigned to the chosen member (defaults to the View as member) across boards, grouped by Overdue, Today, Next 7 days, Later, and No date. Each card jumps straight to it, and a member selector and board filter narrow the list.

### Local-pro stage 2
- **Automation (per board)**: a dedicated **Automation** panel from the board menu (and command palette). Rules list their name, enabled switch, plain-language trigger and condition summary, ordered actions, and runs in the last 24 hours, with Edit, Duplicate and Delete buttons. The rule builder follows sentence steps: **When** a trigger happens, **If** any number of conditions match (all by default, or any), **Then** run one or more actions in order, with a live plain-language preview.
- **Automation triggers**: card created, card moved to a list (choose list), card moved out of a list, label added, label removed, member assigned, priority changed, custom field changed, checklist completed, comment posted, due date set or changed, due date reached (overdue or within N days), and a scheduled time while Kando is open.
- **Automation conditions**: has label, does not have label, in list, assigned to member, priority is, due within N days, is overdue, has incomplete checklist, custom field equals, and title contains text. Multiple conditions use match all (default) or match any.
- **Automation actions**: move card to list, add label, remove label, assign member, unassign member, set priority, set due date in N days, add comment, add checklist with items, archive card, duplicate card, create a new card in a list, watch card, and vote on card. Actions run in order.
- **Automation templates**: six one-click rules: **Moved to Done: archive after adding comment**, **Label Urgent: set priority Urgent**, **Assigned to someone: add comment**, **Due in 2 days: add label Due soon**, **Checklist complete: move to Review**, and **New card in Requests: assign member**. Adding a template creates missing labels when the rule needs them.
- **Automation run log and JSON**: per-board log with time, rule name, card, trigger, actions taken, and OK or Error, newest first, clearable, with run counts in the last 24 hours. Rules import and export as JSON for the board, with shape and reference checks before import.
- **Automation safety**: the same rule fires at most once on the same card in a pass; at most 10 chained runs happen per card per event; at most 100 runs happen per pass. A cap logs a clear error and stops further runs. A failing rule logs an error and other rules still run. Due-reached and scheduled checks run when Kando opens and every 3 minutes while it is open, and the panel states clearly that no rules run while the app is closed.
- **Dashboard view**: a new board view with six stat cards (total, open, completed, overdue, due this week, completion percentage), breakdown tables (per list, member, priority, label, custom field values), inline SVG and CSS charts (bars per list, stacked workload bars per member, priority donut, bars per label) with accessible names and text alternatives, and recent board activity. Fits 1440, 768 and 390.
- **Timeline and Gantt view**: a new board view with horizontal bars across weeks or months, Month and Quarter zoom, a Today marker, due-only one-day markers, a separate no-dates list, an outside-range list, blocking connector arrows between dated cards, and subtle dependency highlights. Rows are grouped by list with list headers. The chart scrolls sideways on phones. It is a pure view over the same card data with no drag editing.
- **Workspace reports**: a workspace-level page from the header chart button or workspace menu. Shows weekly completed and created trends from activity logs, current overdue cards with jumps to each card, workload and tracked time per member, tracked time and completion percentage per board, average cycle time (created to done) and lead time (created to due) in days, and a 14-day burndown of open cards with a note on how it is computed. Filters cover 7, 30, 90 days or all time and one board or all boards. **Export CSV** downloads the current report tables, **Print / Save as PDF** uses print styles, and empty states explain when there is not enough history.
- **Card history**: a **History** section in card detail after comments. It lists earlier title and description versions with time and author, opens any older version in full, and offers **Restore**, which saves the current text as a new version first and can be undone. Each card keeps at most its last 20 versions.
- **Workspace activity**: a workspace-level **Activity** page from the header activity button or workspace menu. Lists recent events across all active boards (card created, moved, completed, archived, comments, automation runs), filters by board and member, and jumps to the card on click. Automation entries show author **Automation**.

### Trello import
- **Easy entry points**: **Import from Trello** appears in the workspace home hero, the empty workspace state, the header workspace menu, the board menu, and the command palette. It opens a dedicated Import dialog that works fully offline in the browser.
- **Trello export JSON file**: drop the file from Trello's board menu → Export as JSON on the drop zone, or pick it from disk. The file is read locally; there is no Trello link or API import and no network call. Empty files, files over 20 MB, invalid JSON, and JSON that is not a Trello board export show plain-word errors.
- **Preview before import**: the dialog shows the Trello board name and counts for open lists, open cards, labels, checklists and checklist items, members, link attachments, comments, due dates, and archived cards. Notes explain what will be skipped or kept (closed lists, cards in closed lists, archived cards, uploaded files). A checkbox list chooses whether to import comments, link attachments, checklists, members, and archived cards (all on by default). If a board with the same name already exists, the dialog shows the saved name: `Name (Trello)`, then `Name (Trello 2)` and so on.
- **Lists and cards**: open Trello lists become Kando lists in order (closed lists are skipped). Open cards become cards in order within each list. Closed cards are kept in the board archive (and shown in the Archive view) when **Archived cards** is on, or skipped when it is off. Card names and descriptions carry over; Trello Markdown is converted to Kando Markdown with strikethrough markers removed and horizontal rules dropped. Start date, due date, and due-done carry over.
- **Labels, members, checklists, comments**: Trello labels keep their names, with legacy board label names used when a label name is empty, and colours map to the closest Kando label colours. Member names match existing workspace members by name (case-insensitive) and reuse them, or add new local members; assigned Trello members become card members. Board checklists become card checklists with items and checked state. Trello comments become card comments with author name and date.
- **Attachments and covers**: Trello link attachments become link attachments on the card with their URL and name, and show **Link attachment** plus **Open link** instead of Download. Uploaded Trello files are not downloaded and are noted in the preview. Card covers carry over when they are a colour or an image URL from a link attachment or cover URL. The Trello board background colour maps to the closest Kando background.
- **New board and marker**: the import creates a new normal Kando board with the Trello name (or the conflict suffix) and a small **Imported from Trello** marker on the home board card and in board settings. Board activity records the import.
- **Big boards, progress and undo**: cards are built asynchronously with a yield to the browser every 20 cards, so boards with 500 or more cards keep the UI responsive. The dialog shows a progress bar with the card count while the board is built. The import is one undo step, with **Undo** in the toast and the header. Imported data is ordinary Kando data: editable, searchable, filterable, exportable, usable by automation, and included in backups and cross-tab sync.

### Team server (stage 4)
- **Self-hosted Go server with SQLite** in `server/`: one binary embeds the built web app and serves it with the API and live events on one port (default 8080, `PORT`), with one data folder (default `./kando-data`, `DATA_DIR`) for `kando.db`, uploads and backups. No external services, no CDN fonts, no telemetry. Commands: `kando serve`, `kando backup`, `kando restore <file>`, `kando version`.
- **Local mode stays unchanged**: dev, preview and static builds make no `/api` calls. **Connect to server** in the workspace menu and Settings opens the server's sign-in screen.
- **Accounts**: email and password (bcrypt), display name, sign-up open/closed by an Admin, login, logout, HttpOnly SameSite cookies (Secure on HTTPS or through a proxy sending `X-Forwarded-Proto`), password change (signs out other sessions), and the first account on a fresh server becomes workspace Admin. No email is sent.
- **Roles and permissions on the server**: Admin, Member, Observer, Guest. Observers and Guests are read-only everywhere; Guests do not use a seat. Board visibility (`workspace` or `private`) and per-user board role overrides are checked on every read and write: private boards return 403 to members without a role, only a workspace Admin or board Admin can change sharing, and non-admins cannot promote themselves. Unauthenticated requests get 401.
- **Team sync**: board edits push as diffs (about 120 ms debounce). Live events arrive over Server-Sent Events (`/api/events`) with a 6-second poll fallback. Changes from one browser show up in another without a reload. Team mode caches the latest snapshot and pending edits in IndexedDB `kando-team`; offline edits save on the device and push when back online. The team strip shows Online, Syncing… or Offline — changes saved on this device.
- **Conflicts**: last write wins per board. A save based on an older revision still wins (the newest save is kept), and both clients see a toast: “Updated by X.” with a refresh. New comments and activity entries are stamped by the server with the real author and the server time so they are not overwritten.
- **Presence**: the team strip shows avatars and “N people viewing this board” (or the online count on other pages), with a heartbeat every 20 seconds and 45-second expiry.
- **@mentions and notifications**: `@Display Name` or `@email` in a new card comment notifies each mentioned teammate once per comment (never the author). The bell button shows an unread count; the inbox lists mentions with author, card title and time, and has Mark as read, Mark all as read and Open board (jumps to the card).
- **Admin area**: tabs for Members, Invites, Server and Backups. Members shows active users against the limit, the entitlements card, a create-account form (display name, email, temporary password, role), and each member with role select, status, last sign-in, online state, Deactivate/Activate and Remove (with confirmation). Invites create one-time links (optional email, role) with copy and revoke. Server sets the server name, sign-up open/closed and the license key. Backups downloads a backup, runs today's backup, lists automatic backups, and restores from a file with confirmation.
- **Entitlements and licensing** in one server package (`internal/licensing`): free self-hosted up to 10 active users (non-Guest accounts signed in within 30 days). Over 10 needs an offline-verified Ed25519 license key (`KANDO1.<payload>.<signature>`, claims customer, seats, expiry); the repo tool `server/cmd/kando-keygen` creates keys. Expiry, removal or downgrade never locks or deletes data: boards stay readable and exportable; Admins, Guests and existing active users can still sign in; over the limit only new sign-ups, invites, seat accounts and new non-Admin sign-ins are blocked with a plain message. Admins free seats by removing, deactivating or changing members to Guest.
- **Backups**: automatic daily JSON backups in `DATA_DIR/backups/` keeping the newest 7 (startup, then every 6 hours, skip if today's exists). Admin can download a full backup (includes password hashes), run today's backup, and restore with confirmation; restore clears sessions, signs the restoring Admin back in and writes `pre-restore-<timestamp>.json` first. CLI `kando backup` and `kando restore` do the same with the server stopped.
- **Migration**: in team mode, Settings → Bring boards from this browser copies local-mode boards from the same browser to the team workspace (the user becomes board Admin on each copy) without deleting local boards. JSON backup import in team mode always merges and gives matching ids fresh copies. Local-mode JSON export works as before.
- **Team UI**: team strip under the header (status, server name, presence, notifications with badge, Admin, account role, Sign out). Team sign-in screen with sign-in, create-account and invite modes, server name, first-account setup copy and plain errors. Invite links at `/invite/<token>` (one-time, 7 days). Settings in team mode show Team account (email, role, change password, open Admin, sign out), hide View as and sample reset, keep export and merge-only import, and add Bring local boards. Comments show a “Use @Name to notify a teammate” hint. The storage-error banner is local-mode only.
- **Docs and screenshots**: README has a Team server section (build, run, env vars, roles, sync, presence, mentions, license keys, backups, migration, LAN/VPS, systemd, Caddy and nginx examples). Eight team screenshots cover sign-in, admin members, presence and notifications at 1440 and 390.

### Hosted service and billing prep (stage 5)
- **Hosted mode on the same server:** `KANDO_MODE=hosted` runs many separate customer workspaces on one Go + SQLite server. The default (`selfhosted`) keeps one workspace and stays unchanged. Every query, API call, sync diff, board read/write, notification, presence entry, SSE stream, Admin action, backup, restore and export is scoped to the caller's workspace; another workspace's ids answer 404. Two workspaces cannot read or change each other's boards, members, notifications, exports or backups.
- **Hosted sign-up screen:** workspace name, name, work email and password. The first user of a workspace is its Admin. The sign-in screen links to the public pricing page. Sign-up creates a verification token, sends a `verify_signup` email with a `/verify?token=...` link (single use, 48 hours), and shows a resend/dismiss banner in the app until the email is verified.
- **Sign-up modes and waiting list:** open, waitlist or closed, set in the owner console. Waitlist sign-ups return 202, store the request with a hashed password, send a `waiting_list_confirmation` email and create no account. The owner can approve (creates the workspace and first Admin, sends the welcome email), decline, or send an invite email.
- **Password reset hook:** `POST /api/auth/password-reset` answers 501 with a plain message. Token storage and the `password_reset` email template are ready for a later stage.
- **Plans exactly as approved:** Free $0 forever (10 active users, same 30-day rule); Pro $39 / year (10 active users plus automation rules, templates, reports, dashboard, timeline); Team $3 / user / month (unlimited active users, per-seat billing); Business $6 / user / month as a later option kept in the plan table (`Available: false`). One entitlement system (`internal/licensing` plan table + `ComputePlan`) sets limits for self-hosted and hosted.
- **Downgrades never lock or delete data:** cancelled or expired subscriptions fall back to Free limits with a plain notice; past-due subscriptions keep their plan with a notice. Boards stay readable and exportable; existing users over the limit can still sign in; only new seats above the limit and new paid features (adding an automation rule on Free) are blocked.
- **Billing layer:** one interface with a built-in test provider and a Stripe provider. Stripe uses Checkout for Pro yearly and Team monthly per seat, the customer portal, and `POST /api/billing/webhook` with raw-body signature checks and event-id idempotency. All settings are env vars; missing keys fall back to the test provider with a plain note. The test provider simulates checkout, success, cancel, renewal, failed payment and cancellation through the same endpoints, with a test checkout page at `/billing/test-checkout`.
- **Plan & billing page:** in workspace Admin (and from the team bar Plan button), showing the current plan, seats used, renewal date, billing provider, upgrade/downgrade buttons, the invoice list with paid/open state, Manage billing, Cancel plan, and in test mode the simulate renewal/failed payment/cancellation buttons.
- **Public pricing page:** read-only `/pricing` with Free, Pro $39/yr, Team $3/user/mo, Business $6/user/mo, the “paid plans arrive at launch” note and plain answers about active users and downgrades.
- **Production signing seed:** the development seed never signs real keys in hosted mode or with `KANDO_PRODUCTION=1`; the server refuses to start without `KANDO_LICENSE_SEED` (at least 32 characters, not the dev seed). `kando seed` prints a new random seed. `kando-keygen` uses `KANDO_LICENSE_SEED` and refuses the dev seed in production. Hosted purchases update the workspace plan directly; self-hosted buyers get offline keys from the owner console (emailed and listed for download by the buyer email).
- **Owner console (`/owner`):** operator accounts only (`KANDO_OPERATOR_EMAILS`; a self-hosted Admin counts when the list is empty; hosted locks the console when empty). Shows mode, billing provider with test/live state, email sender, seed state, sign-up mode selector, every workspace with plan, active seats, paid seats and status, the waiting list with Approve / Invite / Decline, license keys with issue / copy / revoke, and the email outbox (newest 100) with template, status and a message preview. It never shows passwords, hashes or secrets.
- **Email layer:** one interface with an SMTP sender (host, port, user, pass, from; STARTTLS, implicit TLS on 465) and a console sender. Without SMTP, email is logged to the server console and stored in the `email_outbox` table with status `logged`; with SMTP the status is `sent` or `failed`. Templates: verify sign-up, welcome, invite, payment succeeded, payment failed, plan cancelled, license key delivery, waiting-list confirmation, waiting-list invite, password reset (later). Tests use a capture sender and never send real email.
- **Backups per workspace:** hosted backups live in `DATA_DIR/backups/<workspace-id>/` (newest 7 per workspace); Admin backup download, run and restore act only on the caller's workspace, and restoring another workspace's backup file is refused. `kando backup` with `KANDO_MODE=hosted` writes one backup per workspace.
- **Docs, screenshots and real run:** README has a Hosted mode section (modes, env vars, plans, test-to-Stripe switch, seed handling, email, per-workspace backups, HTTPS). Eight hosted screenshots cover sign-up, pricing, Plan & billing and owner console at 1440 and 390. `STAGE5-REAL-RUN.md` records a real run in hosted mode with the test provider and no external accounts: two separate teams, isolation checks, a Team upgrade, limits, renewal, failed payment, cancellation, owner console, waitlist, keys and a browser click-through.

### Workspace home
- Boards shown as cards with a cover, title, description, list and card counts, and a starred flag.
- Boards grouped into collapsible collection sections, with a toggle for All boards or By collection.
- Recently viewed boards row.
- My cards button and workspace switcher in the header.
- Create a board with a title, optional short description, and one of 12 backgrounds: Sunset Clay, Quiet Grove, Soft Iris, Golden Hour, Sea Glass, Rose Quartz, Midnight Ink, Lime Meadow, Violet Dusk, Deep Lagoon, Warm Sand, and Linen Texture.
- **New from template** opens a gallery of six ready boards: **Kanban**, **Sprint**, **Weekly planner**, **Content calendar**, **Job hunt**, and **Trip plan**. Each comes with realistic lists, cards, labels, checklists, and relative due dates.
- **Import from Trello** in the hero and empty state opens the Trello import dialog. Imported boards show a small **Imported from Trello** marker on the board card.
- Rename a board inline, change its cover, star or unstar it, duplicate it, export its cards as CSV, archive it, and delete it with confirmation.
- Filter boards by All or Starred.
- A workspace pulse panel shows board, card, starred, and due/overdue counts plus checklist progress.
- Empty workspace state with actions to create a first board, start from a template, or restore the sample boards.
- Workspace archive dialog lists archived boards and archived cards/lists on active boards, with restore and delete forever.

### Board view and views
- Lists in a horizontal row, each with a title, card count, and menu.
- Add, rename, reorder, duplicate, archive, and delete lists. Deleting a list removes its cards and is undoable.
- Add, rename, reorder, move, duplicate, archive, and delete cards. Deleting a card is undoable.
- Drag cards to reorder inside a list or move between lists. Drag lists to reorder them. Order persists after reload.
- Keyboard-accessible moves: card menus have Move up, Move down, Move left, and Move right; list menus have Move list left and Move list right. Drag handles also support keyboard drag.
- **Board view** shows the list columns on the chosen background.
- **List view** shows a clean table of all cards with title, list, labels, members, and due date. On phones it becomes a stack of readable cards.
- **Calendar view** shows a month grid with cards placed on their due date, with previous, next, and Today controls. On phones the grid scrolls inside the calendar without page overflow.
- **Dashboard view** shows stat cards, chart breakdowns and recent board activity (key `5`).
- **Timeline view** (Gantt style) groups dated cards by list with list headers, bars, a Today marker, Month/Quarter zoom and blocking arrows (key `6`). On phones the chart scrolls sideways inside its panel.
- **Archive view** shows archived cards and lists for the board with Restore and Delete forever (with confirmation).
- The chosen view is saved per board.
- Empty board state with a first-list form.

### Filters
- A filter bar on every board view except Archive.
- Filter by text, labels, members, and due date: Any due date, Overdue, Due soon (3 days), Due this week, or No date.
- Active filters appear as removable chips, with a one-click **Clear all**.
- When filters hide every card, the board shows a clear message and a Clear filters action.

### Card detail
- Opens in a modal; full-screen on phone widths.
- Title, Markdown description, labels, members, start date, due date, due-done tick, multiple checklists, attachments, comments, cover, and activity.
- **Markdown descriptions**: bold, italic, headings, bullet and numbered lists, links, inline code, and fenced code blocks. Rendered preview is shown by default with an Edit/Preview toggle. Raw HTML is escaped and only http, https, mailto, and relative links are allowed.
- **Covers**: no cover, six colour strips, four gradient strips, or an uploaded image. The card front shows the strip or image.
- **Attachments**: add files from the device up to 10 MB each. Images show a thumbnail preview; other files show name, size, and a download link. Link attachments imported from Trello show **Link attachment** and an **Open link** action instead of Download. Attachments can be deleted. Files are stored locally in IndexedDB as data URLs.
- **Checklists**: add, rename, and delete several checklists per card; add, tick, rename, reorder, and delete items; copy items from another checklist on the board as a template. The card front shows total checklist progress.
- **Members**: a local people list per board with name, colour, and initials avatar. Add members from board settings or card detail, assign one or more to a card, and see avatars on the card front.
- **Due dates**: optional start date, optional due date, and a done tick. Badges show overdue in red, due soon (next 3 days) in amber, and done in green. The filter bar has a Due this week option.
- **Comments**: edit and delete your own comments, and toggle six emoji reactions (👍 🎉 ❤️ 😄 🤔 👀) with counts.
- **Activity**: every meaningful change is logged with author name and readable time, newest first.
- **Copy and move**: duplicate a card, list, or board; move a card to another board and list. Duplicates get fresh ids and keep labels, checklists, due dates, and descriptions.
- Card front shows cover, label chips, member avatars, due badge, checklist progress, comment count, attachment count, and a description marker.
- Changes save as you type.

### Board settings
- Edit the board title and description.
- **Label manager**: create, rename, recolour, and delete labels. The 8 default labels (Coral, Amber, Lime, Fern, Teal, Sky, Iris, Rose) are the starting set. Deleting a label removes it from every card on that board.
- **Members**: add, rename, recolour, and remove local members.
- **Background**: choose any of the 12 backgrounds for the board.

### Search, capture and digest
- **Search**: one search box in the header. On the home page it searches cards across all boards; on a board it searches that board. Matches titles and descriptions, shows the board and list for each result, and jumps to the card with a short highlight.
- **Quick capture**: press `Q` or use the header button to type a card title, pick a board and list, and land the card there.
- **Inbox and digest**: the header inbox button lists cards assigned to the current user, overdue cards, and cards due in the next 3 days across all boards. Each item jumps to the card. A badge shows how many items need attention.

### Undo, redo and shortcuts
- Undo and redo cover every edit: adds, moves, renames, deletes, checklist ticks, archive and restore, imports, and so on.
- Toolbar buttons show a short label of what will be undone or redone. `Ctrl/Cmd+Z` undoes; `Ctrl/Cmd+Shift+Z` or `Ctrl+Y` redoes.
- Deleting, archiving, clearing, and similar actions also show a toast with Undo.
- **Command palette**: `Ctrl/Cmd+K` opens a searchable menu for creating cards, lists, and boards, switching boards, switching views, opening settings, toggling theme and density, exporting, and more. Local-pro additions include opening My Cards, opening workspace settings, creating a new workspace, opening the workspace archive, and starting a new board from a template. Stage 2 additions include **Open automation**, **Switch to Dashboard view**, **Switch to Timeline view**, **Open reports**, and **Open workspace activity**. The command palette also has **Import from Trello**.
- **Shortcut sheet**: `?` opens the full list.
- Shortcuts: `N` new card in the focused list, `L` new list, `/` focus search, `Q` quick capture, `1`–`6` switch Board/List/Calendar/Archive/Dashboard/Timeline views, `Esc` closes, `Enter` saves or opens, `Space` picks up or drops with the keyboard. Shortcuts do not fire while typing in a field or while a dialog is open.
- Shortcuts do not fire while typing in a field or while a modal is open.

### Archive and backup
- Archive a card, a list (with its cards), or a board. Archived items do not show on the board.
- Restore archived items, or delete them forever with confirmation.
- **Backup**: export the whole workspace as a JSON file, import it back with Merge or Replace (with confirmation), and export one board's cards as a CSV file that opens in a spreadsheet.

### Appearance
- Theme choice: Light, Dark, or System.
- Density: Comfortable or Compact.
- 12 board backgrounds including gradients and a linen texture.
- Choices persist per workspace.

### Cross-tab sync and installable app
- Open tabs stay live through `BroadcastChannel` (`kando-sync`) and storage events. Newer data wins by `updatedAt`, so an older tab does not overwrite newer changes.
- A web app manifest sets the name Kando, standalone display, theme colour `#1C231F`, and 192/512/maskable icons.
- The production build registers a service worker (`kando-shell-v3`) that caches the shell, assets, fonts, manifest, and icons so reloads work offline after the first online load.

### Small details
- Double-click or press Enter on a title to edit it; Enter saves and Escape cancels.
- Escape closes modals and menus.
- Deleting a board and resetting sample data use confirmation dialogs.
- Reset sample data restores the three original sample boards.
- Settings hold the local display name (default “You”) used for comments, activity, and reactions.

### Responsive layout
- Full layout at 1440 wide.
- Usable tablet layout at 768 wide.
- Phone layout at 390 wide: lists scroll sideways, the header compacts, the card modal fills the screen, List view becomes stacked cards, Calendar view scrolls inside its panel, and the Trello import preview scrolls inside the dialog with its footer actions pinned. No sideways page overflow.

### Accessibility and quality
- Visible keyboard focus styles, labelled buttons and inputs, semantic headings, and a focus trap in modals.
- Text and controls use contrast-checked colours in both light and dark themes.
- No console errors in the checked flows, no broken images, and no sideways page overflow at 1440, 768, or 390.
- Offline use after the first online load of the production build.

## Design and brand

- **Theme**: warm light by default. Canvas `#F3EFE6`, ink `#1C231F`, ember accent `#D4522D` / `#B94120`, fern green for positive states. Dark theme uses deep green-ink surfaces with warm paper text.
- **Type**: Fraunces Variable for display headings and Manrope Variable for interface text, both bundled locally.
- **Mark**: custom K tile with an ember dot.
- **Backgrounds**: 12 options with original abstract SVG art (sun, peaks, orbit, arch, tide, bloom, grid, dunes), plus a linen texture.
- **Labels**: Coral, Amber, Lime, Fern, Teal, Sky, Iris, Rose as the default set, editable per board.
- **Sample workspace**: one workspace named My workspace with three collections (Product, Studio, Personal) and four members (You Admin, Mira, Sam, Riley Observer). Product launch (starred) includes priority, custom fields (Effort, Channel, Ready for review), a Launch checklist template, a saved High priority filter, subtasks, blocking links, a WIP limit, a Done list with completed cards, sample automation rules with a seeded run log, and sample card history versions; Studio ops includes a Done list, completed activity and a monthly recurring card; Reading shelf has a Finished Done list with a completed book and completes the set.

## Roadmap

| Stage | Status | Scope |
| --- | --- | --- |
| Stage 1 — Core workspace | Done | Boards, lists, cards, views, checklists, filters, backup, offline shell |
| Stage 2 — Local pro, part 1 | Done | Workspaces, roles and View as, collections, custom fields, templates, recurrence, links, subtasks, votes and watch, time tracking, bulk edit, saved filters, My Cards |
| Stage 3 — Local pro, part 2 | Done | Per-board automation, dashboard, timeline, workspace reports, card history, workspace activity |
| Trello import | Done | JSON board export preview, import options, progress, undo, link attachments, Trello marker |
| Stage 4 — Team server | Done | Go + SQLite server, local accounts and roles, team sync, presence, @mentions, admin area, backups, licensing, local-to-server migration |
| Stage 5 — Hosted sign-up and billing prep | Done | Hosted mode with many workspaces, sign-up with verification and waiting list, plans and entitlements, Stripe + test billing provider, production seed, email layer + outbox, pricing/billing/owner screens, docs, screenshots, real run |

Local mode (everything above except the server) stays local in the browser. Stage 4 (team server) and stage 5 (hosted mode and billing prep) are done. Hosted billing runs on the built-in test provider by default; switching on real payments and email is an owner step of setting Stripe and SMTP env vars (see README).

## Limits and out of scope

- **Three modes.** Local mode is local-first and single-device: workspaces, members, roles, permissions, email labels, votes, watch state and visibility labels are stored only in this browser and are labels and local UI rules, not server-enforced access control. Self-hosted team mode runs on the Go server with one workspace, where accounts, roles, board visibility and board role overrides are enforced on every request. Hosted mode (`KANDO_MODE=hosted`) runs many separate workspaces on one server with the same enforcement, each scoped to the caller's workspace.
- **View as** changes the local UI: Observer and Guest members get a read-only banner and hidden editing controls. This is a preview for one local person, not sign-in or authentication; it is hidden in team mode.
- **Public link** visibility remains a stored label. Real sharing in team mode uses server accounts, invite links (`/invite/<token>`, one-time, 7 days) and server-enforced roles and visibility.
- **Self-hosted team server limits:** one workspace per server with members from server memberships. No email is sent in self-hosted mode, so there is no password reset by email; an Admin can create an account with a temporary password. Sessions use HttpOnly, SameSite=Lax cookies (Secure on HTTPS or through a proxy sending `X-Forwarded-Proto`). The workspace needs at least one active Admin.
- **Hosted mode limits:** many workspaces per server, one per customer team; accounts belong to one workspace and emails are unique across the server. Hosted mode requires a real `KANDO_LICENSE_SEED` (and `KANDO_PRODUCTION=1` enforces the same in any mode). Verification tokens are single use and last 48 hours; unverified accounts can still sign in. Password reset by email is a 501 hook. Sign-up modes are open, waitlist and closed. Stripe and SMTP are configured only by env vars; missing Stripe keys fall back to the built-in test provider, and missing SMTP logs email to the console and outbox. Verification, password-reset, invite and waitlist tokens are stored hashed. Hosted mode needs a public HTTPS URL in `KANDO_BASE_URL` for correct email and billing links. In hosted mode Free blocks adding new automation rules; existing rules stay and can be edited and run.
- **Team seats and licensing:** active means a non-Guest account that signed in or was seen within the last 30 days. Free servers allow 10 active users. Over the limit, boards stay readable and exportable; Admins, Guests and existing active users can still sign in; new signups, invites, seat accounts and additional non-Admin sign-ins are blocked with a plain message until an Admin frees a seat or adds a license key. License keys are signed with Ed25519 and checked offline; expiry date is valid through the end of that day UTC. An expired, invalid or removed key falls back to the free limit without locking or deleting data. The development signing seed is in `server/internal/licensing/licensing.go` and must be replaced before selling licenses.
- **Team sync details:** last write wins per board (newest save wins; both sides see an “Updated by X.” toast and refresh). Server stamps new comments and activity entries with the real author and time. Board diffs push within about 120 ms; live events use Server-Sent Events with a 6-second poll fallback. Team offline cache is IndexedDB `kando-team` with the last snapshot and pending edits; a rejected push (deleted board, access removed) discards the pending edit and reloads the server state with a toast. Signing out clears the team cache. The service worker never caches `/api` calls.
- **Team presence and mentions:** presence is in memory per server process, heartbeats every 20 seconds, entries expire after 45 seconds, and presence resets on server restart. Mentions match `@Display Name` or `@email` on new comments only, case-insensitive, one notification per mentioned member per comment, never for the author. Notifications are stored on the server; there is no email or push notification.
- **Team backups:** full JSON export including password hashes, stored in `DATA_DIR/backups/` (newest 7). Downloads are sensitive. Restore clears sessions, signs the restoring Admin back in and writes a `pre-restore-<timestamp>.json` safety copy first. `kando backup` and `kando restore` do the same with the server stopped.
- **Team attachments** stay inside the board JSON as data URLs (capped at 10 MB per file in the UI), so they sync and back up with the board; uploads live under `DATA_DIR/uploads/`. On a LAN, plain HTTP on port 8080 works; on the public internet, use an HTTPS reverse proxy as shown in README (keep buffering off for live events).
- **Self-hosted licensing:** license keys are created with `kando-keygen` or issued (and revoked) in the owner console, emailed to the buyer email and listed for download by that buyer account; the Admin enters the key in **Admin → Server**. Hosted billing uses the plan table and the billing layer instead of keys; live payments are not switched on in this stage.
- State version is 5. Older saved data (versions 1–4) migrates automatically: existing boards, cards, comments, attachments and settings carry over. Version 3 data gets empty automation defaults (rules, run log, scheduled and fired markers) and an empty card history list. Version 4 data gets `importedFrom: null` on each board and keeps optional http/https `url` values on link attachments. Old backups run through the same migration.
- Automation runs only while Kando is open. Due-reached and scheduled rules are checked on open and every 3 minutes while the app stays open; no rules run while the app is closed. Scheduled rules use local time and fire at or after the set time once per day per rule. Due-reached rules fire once per card for each due date and mode.
- Automation safety limits: same rule on same card once per pass, 10 chained runs per card per event, and 100 runs per pass. Cap hits log an error and stop further runs. A failing rule logs an error and other rules continue. The run log keeps the last 300 runs per board, and rule import rejects rules with missing board references.
- Manual edits and the automation rules they trigger save as one undo step. Timed runs and idle automation save without an undo step. Automation changes leave card and board activity entries by **Automation**.
- Card history records title and description edits only and keeps at most 20 versions per card. History starts from version 4; past changes are not rebuilt, except the seeded sample versions. Restoring saves the current text as a new version first.
- Dashboard, timeline, reports and workspace activity are read-only views over current data. Timeline has no drag editing and only Month/Quarter zoom. Reports cover the active workspace only. Cycle time uses creation to latest completion; lead time uses creation date to due date for cards with a due date. The 14-day burndown replays activity for cards that still exist, so deleted cards are not replayed. CSV reflects the active filters and report sections. Print / Save as PDF uses the print stylesheet.
- Workspace activity shows the latest 200 events in the active workspace. It includes automation events from card activity and failed automation runs from board activity.
- Trello import reads a JSON board export only. It does not use the Trello API, links, accounts, or keys, and makes no network requests. Files over 20 MB are rejected. Uploaded Trello files are not downloaded (they are listed in the preview notes); link attachments keep their URL and name and show **Open link** on the card. Closed lists are skipped; closed cards go to the board archive by default and can be skipped with **Archived cards**. Unchecking **Comments**, **Link attachments**, **Checklists**, or **Members** skips those parts. Trello member names match existing workspace members by name and reuse them; other members are added as new local members. Trello colours map to the closest Kando label colour, and the Trello board background maps to the closest Kando background. Prose formatting converts to Kando Markdown; strikethrough markers are removed and horizontal rules are dropped. Card covers carry over only for a colour or an image URL. The imported board is a normal Kando board with a small **Imported from Trello** marker and no link back to Trello. Importing is one undo step in the active workspace. Big boards build in chunks of 20 cards with progress, and the dialog stays responsive.
- Recurrence has no background scheduler: the next copy is created when the due date is ticked done or the card is moved into a Done list while the app is open. Monthly recurrence clamps to the last day of shorter months.
- Link cycle prevention stops a card from blocking itself directly or through a chain of Blocking/Blocked by links. Related links are informational and do not block moves.
- Time tracking uses the browser clock while the card is open; totals are saved when a timer stops or minutes are added manually. There is no background timer.
- Subtask completion moves the child card to the first list marked as a Done list; without one, the child card's due-done state is ticked instead.
- Recurrence copies keep the title, description, labels, members, checklists (with ticks reset), custom fields, priority, repeat setting, and estimate. Comments, attachments, links, votes, watchers, tracked time, and parent/subtask links are cleared on the copy. The source card's repeat setting is cleared once the next copy is created.
- Custom fields are per board; values for fields that do not exist on a target board are dropped when moving a card. Templates belong to one board.
- Saved filters are stored per board. Search matches titles, descriptions, comments, and attachment names only; it does not match checklist items or custom field values.
- My Cards uses the selected member and active workspace only; it does not aggregate across workspaces.
- Cross-tab sync works between tabs in the same browser profile through `BroadcastChannel` and storage events in local mode; team mode syncs across browsers and devices through your server.
- Local-mode data stays in this browser profile. Clearing site data removes it; export a JSON backup first if you want a copy. Team-mode data lives on the server in `DATA_DIR`; clearing site data only removes the browser cache.
- Attachments and uploaded covers are stored as data URLs in IndexedDB. Each file is capped at 10 MB; total workspace size is limited by the browser's storage quota.
- Markdown supports bold, italic, headings, bullet and numbered lists, links, inline code, and fenced code blocks. Raw HTML is escaped and only http, https, mailto, and relative links are allowed. Tables, images, and task lists are not rendered.
- Comments can be edited and deleted by their author; there are no threaded replies. Local mode has no mentions; team mode adds @mentions and server notifications.
- Labels and members are per board. Moving a card to another board maps labels and members by id or matching name, and drops ones that do not exist on the target board.
- Due dates are dates only, with no times, reminders, or notifications. Recurrence uses date-only arithmetic on due dates.
- Search matches titles, descriptions, comments, and attachment file names (case-insensitive) and highlights matches. Filters are per board and reset when you leave the board; saved filters persist per board in local state.
- Offline support and install apply to the production build after the first online load. The dev server does not register the service worker.
- Tested in Chromium. Other modern browsers should work but were not verified.
