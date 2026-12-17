# Kando

Kando is a calm, local-first project workspace. Local mode runs entirely in your browser with no account and no server. It is a board app with multiple workspaces, collections, member roles, custom fields, card templates, recurring cards, links, subtasks, time tracking, per-board automation, dashboards, a timeline view, workspace reports, card history, workspace activity, and easy import from a Trello board export JSON file. Local mode has no cloud service, no AI and no paid APIs; your data lives in IndexedDB on this device.

Stage 4 adds an optional **self-hosted team server** in [`server/`](server) for small teams (5 to 15 people) on their own computer, office network or VPS. It is one Go binary with SQLite and serves the same web app. Team mode adds local accounts, server-enforced roles and board visibility, live sync, offline caching, presence, @mention notifications, an admin area, backups and restore, local-to-server migration, and offline-verified license keys. There is no cloud service of ours, no telemetry, and no internet connection is needed.

## Quick start

```bash
npm install
npm run dev
```

- Start command: `npm run dev`
- URL: http://localhost:5173
- Port: `5173` (strict; Vite fails if the port is taken)

The first open seeds one workspace, **My workspace**, with three collections (Product, Studio, Personal) and four local members: You (Admin), Mira (Member), Sam (Member), and Riley (Observer). The three sample boards are **Product launch**, **Studio ops**, and **Reading shelf**. Use **Reset sample data** in the footer or Settings to restore them at any time.

## Production build, install and offline use

```bash
npm run build
npm run preview
```

- `npm run build` runs the TypeScript check and writes the production bundle to `dist/`.
- `npm run preview` serves the build at http://localhost:4173 (port `4173`).
- Offline support is enabled in the production build only. After the first online load finishes, a service worker (`public/sw.js`, cache `kando-shell-v3`) caches the app shell, styles, scripts, fonts, manifest, and icons. Reloads and navigation then work without a network connection.
- The production build is an installable web app: `public/manifest.webmanifest` sets the name **Kando**, standalone display, theme colour `#1C231F`, and 192/512/maskable icons. Use the browser's Install app action after loading the preview or a deployed build.
- The dev server (`npm run dev`) does not register the service worker.

## Team server

Kando ships with an optional self-hosted team server in [`server/`](server). It is one Go binary with SQLite that serves the same web app, with no cloud service, no CDN fonts, no external database, no internet connection, and no telemetry.

### Build and run

```bash
# From the repo root: build the web app and copy it into the server for embedding
npm install
npm run build
npm run sync:web

# Build and run the single server binary
cd server
go build -o kando .
./kando serve
```

- `go build` alone also works from a fresh clone: `server/web/` in the repo holds the built web app that gets embedded. Run `npm run build && npm run sync:web` after web changes to refresh it.
- `kando serve` serves the app, the API and live events on one port. Open http://localhost:8080 (or the Network URL printed at start) and create the first account.
- `KANDO_WEB_DIR=dist` serves a built web folder instead of the embedded copy (used by tests and development).
- Other commands: `kando version`, `kando backup`, `kando restore <file>`.
- Go 1.24 or newer is needed to build. The server uses `modernc.org/sqlite` (pure Go, no CGO) and `golang.org/x/crypto` (bcrypt).

### Environment variables and flags

| Setting | Default | What it does |
| --- | --- | --- |
| `PORT` or `--port` | `8080` | Port for the app, API and live events |
| `DATA_DIR` or `--data-dir` | `./kando-data` | Folder for `kando.db`, `uploads/` and `backups/` |
| `KANDO_WEB_DIR` | unset | Optional folder with a built web app to serve instead of the embedded one |
| `KANDO_SECURE_COOKIES` | unset | Set to `1` to force `Secure` session cookies behind a TLS proxy that does not send `X-Forwarded-Proto` |

### Accounts and roles

- The first account on a fresh server becomes the workspace **Admin**. Sign-up is open by default and can be closed in **Admin → Server → Server settings**.
- Accounts use email and password (hashed with bcrypt). Sessions use an HttpOnly, SameSite=Lax cookie; the cookie is `Secure` when the request came over HTTPS or through a proxy that sends `X-Forwarded-Proto: https`. No email is sent: share temporary passwords or invite links directly.
- Sign in at the server URL. From local mode, use **Workspace menu → Connect to server** or **Settings → Team server → Connect to server…**. Invite links look like `https://your-server/invite/<token>`, work once, and expire after 7 days.
- Roles: **Admin** (full access and the admin area), **Member** (works on boards they can see), **Observer** (read-only everywhere), **Guest** (read-only everywhere, free, does not use a seat).
- Board visibility and role overrides are enforced on the server for every read and write: `private` boards are hidden from members without a board role, role overrides (observer or guest) make a board read-only, and only a workspace Admin or board Admin can change sharing. Unauthenticated requests get `401`; forbidden requests get `403`.
- **Admin → Members** lists everyone with role, status, last sign-in, active seat state and online state. Admins can create accounts with a temporary password, change roles, deactivate (signs the person out and keeps their data), remove accounts, and create or revoke one-time invite links.
- **Change password** is in **Settings → Team account**. Changing a password signs out the other sessions of that account.

### Team sync, presence and mentions

- Board edits are pushed within a moment as a diff (create, update, delete). The server sends Server-Sent Events to open tabs, and the app also polls every 6 seconds as a fallback. A card added in one browser appears in the other without a reload.
- **Offline:** team mode caches the workspace in IndexedDB (`kando-team`, separate from local mode's `kando-local`). A short disconnect keeps the UI usable; edits are saved on the device and pushed when the connection returns. The team strip shows **Online**, **Syncing…**, or **Offline — changes saved on this device**.
- **Conflict rule:** last write wins per board. Each save carries the revision it was based on. If someone else saved first, the newest save wins and both clients show a plain toast: **“Updated by X.”** with a refresh. New comments and activity entries are stamped by the server with the real author and time, so they are never silently overwritten.
- **Presence:** the team strip shows avatars and **“N people viewing this board”** (or the online count on other pages). Presence uses a heartbeat every 20 seconds and expires after 45 seconds without a heartbeat.
- **@mentions:** type `@Display Name` (or `@email`) in a card comment. Each mentioned teammate gets one notification per comment (never for yourself). The bell button in the team strip shows an unread count; the inbox lists mentions, can mark one or all as read, and **Open board** jumps to the card.

### Entitlements and license key

- The **free self-hosted plan** includes unlimited local use of the web app and up to **10 active users** on a server. An active user is a non-Guest account that signed in within the last 30 days. Guests are free and read-only.
- Active users over 10 need a license key, entered in **Admin → Server → License key**. The entitlement rules live in one place on the server: `server/internal/licensing`.
- Keys are verified offline with Ed25519 signatures. Format: `KANDO1.<base64url payload>.<base64url signature>`. The payload holds `customer`, `seats`, `expires` (`YYYY-MM-DD`, valid through the end of that day UTC; empty means no expiry) and `issued_at`. The repo includes a small generator:
  ```bash
  cd server
  go run ./cmd/kando-keygen -customer "Acme Studio" -seats 15 -expires 2027-12-31
  ```
  The command prints one key line. Paste it into **Admin → Server → License key** and save. This stage signs keys with the development seed in `server/internal/licensing/licensing.go`; replace that seed with your own secret before selling licenses and keep the keygen out of customer hands.
- **Expiry and downgrades never lock or delete data.** Boards and cards stay readable and exportable; Admins and Guests can always sign in. When the workspace is over its limit, new sign-ups, new invites, new seat accounts and sign-ins for additional non-Admin accounts are blocked with a plain message that explains the limit. Free a seat by deactivating, removing, or changing a member to Guest in **Admin → Members**, or by letting 30 days pass with no sign-in. An expired or invalid key shows a notice in Admin, and the free limit applies again.

### Backups and restore

- The server writes a full JSON backup once a day to `DATA_DIR/backups/backup-YYYY-MM-DD.json` and keeps the newest 7. It runs at startup and every 6 hours after that, and skips a run when today's file already exists.
- **Admin → Backups**: **Download backup** (full server export, including password hashes — keep it private), **Run today's backup**, the list of automatic backups, and **Restore from a backup file** with confirmation.
- Restore replaces settings, accounts, boards, memberships, invites and notifications. All sessions are cleared and the restoring Admin is signed in again with their existing password. A safety copy `pre-restore-<timestamp>.json` is written to `DATA_DIR/backups/` before the restore.
- CLI path (safest with the server stopped): `./kando backup --data-dir /var/lib/kando`, then `./kando restore --data-dir /var/lib/kando backups/backup-2026-12-17.json`. Start `kando serve` again afterwards; everyone signs in again.

### Move local boards to the server (migration)

- **Settings → Backup & restore → Bring boards from this browser** in team mode reads the local-mode workspace from the same browser, copies its non-archived boards into the team workspace (you become board Admin on each copy), and syncs them to the server. Local boards are not deleted.
- Or export a JSON backup in local mode and import it in team mode: **Settings → Backup & restore → Import backup** always merges in team mode. Boards with matching ids get fresh copies, so nothing on the server is overwritten. New boards sync to the whole team.

### LAN, VPS and HTTPS

- **Office LAN:** run `./kando serve` on any computer. The start log prints the Network URL (for example `http://192.168.1.20:8080`). Teammates on the same network open that URL. Allow the port in the computer's firewall.
- **Linux VPS with systemd:** keep the data folder outside the repo, for example:
  ```ini
  # /etc/systemd/system/kando.service
  [Service]
  WorkingDirectory=/opt/kando
  Environment=PORT=8080
  Environment=DATA_DIR=/var/lib/kando
  ExecStart=/opt/kando/kando serve
  Restart=always
  [Install]
  WantedBy=multi-user.target
  ```
- **HTTPS reverse proxy (needed on the public internet):** cookies are marked `Secure` automatically when the proxy sends `X-Forwarded-Proto: https`, or set `KANDO_SECURE_COOKIES=1`.
  - Caddy (automatic TLS):
    ```
    kando.example.com {
      reverse_proxy 127.0.0.1:8080
    }
    ```
  - nginx:
    ```nginx
    server {
      listen 443 ssl;
      server_name kando.example.com;
      # ssl_certificate / ssl_certificate_key ...
      location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_buffering off;      # keep Server-Sent Events live
        proxy_read_timeout 1h;
      }
    }
    ```
  - Keep `proxy_buffering off` so live events (sync, presence, notifications) arrive immediately.

## Tests and checks

```bash
npm run typecheck   # TypeScript, no emit
npm test            # Vitest: state logic, feature helpers, stage 2 modules, Trello import, team helpers, IndexedDB persistence (11 files, 189 tests)
npm run test:e2e    # Playwright: 30 end-to-end browser flows (starts Vite and the Go server)
cd server && go test ./...   # Go tests: auth, permissions, sync, seats, licensing, backups, SSE
```

- Vitest covers board/list/card operations, moving and reordering, checklists, comments and reactions, labels, members, due dates, filters, view helpers, archive/restore, duplicate/move, undo/redo history, Markdown sanitising, CSV export, digest selection, backup import/merge, v1–v3 → v4 migration, cross-tab sync helpers, and IndexedDB save/load. `src/lib/pro.test.ts` adds local-pro logic: workspace migration and isolation, board permissions and read-only roles, collections, custom fields, templates, recurrence dates, dependency rules and cycle prevention, subtask progress, votes and watch, time totals, sort logic, saved filters, search fields, My Cards grouping, and board activity. Stage 2 tests cover the automation engine (trigger matching, conditions, actions, loop caps, due-reached and scheduled checks, templates, import/export validation), dashboard aggregation, timeline placement and date scaling, reports (weekly trends, cycle time, lead time, burndown, CSV, empty states), card history versions and restore, workspace activity filtering, and completion tracking. `src/lib/trelloImport.test.ts` uses a realistic fixture (`src/lib/trelloFixture.json`) with lists, cards, labels, checklists, comments, link and uploaded attachments, due and start dates, covers, members, and closed items to test parsing, plain errors, preview counts, Markdown conversion, colour mapping, option toggles, name conflicts, progress on a 520-card board, workspace integration, and version 4 → 5 and Trello marker migration.
- Playwright needs Chromium: `npx playwright install chromium`. The config starts the dev server automatically on port `5173` if it is not already running.
- End-to-end flows cover the original board/card/drag/edit/reload path and home actions, templates, Board/List/Calendar views, filters, covers, attachments, members, archive/restore, undo/redo, command palette, quick capture, inbox digest, appearance, board settings, JSON backup export/import, CSV export, cross-tab sync, and 390/768 responsive layouts. `e2e/pro.spec.ts` adds eight local-pro flows: workspace switch, create, collections, recent boards and My Cards jump; custom field add, set, filter and delete; template save/use and recurring copy; blocking badges, move warning and `#` link picker; subtask progress, timer and overtime; bulk move/archive with undo and saved filters; board info, activity, list WIP, description, sort and collapse; and read-only Observer enforcement. `e2e/localPro2.spec.ts` adds nine stage 2 flows: create a rule and fire it on a move; add a template rule with undo and redo and fire it on assignment; dashboard stats, charts and activity; timeline bars, due-only markers, links, undated cards and zoom; reports range change, board filter, overdue jump, CSV export and print; card history view, edit snapshot and restore with undo; workspace activity filters and card jump; command palette entries for the new views; and phone/tablet layout for the new views. `e2e/trelloImport.spec.ts` adds five Trello import flows with `e2e/fixtures/trello-sample.json`: preview, import, board data, card details and marker; undo removes the new board; plain errors for invalid JSON, non-Trello JSON and empty files; board menu entry, command palette entry and name conflict suffix; and phone layout for the preview and imported board.
- `npm run test:e2e` starts two servers: the Vite dev server on port `5173` and the real Go server on port `8080` with a fresh temp data folder (`/tmp/kando-e2e-data`), the built web app and the embedded binary. It needs the Go toolchain, builds `dist/`, runs `npm run sync:web`, and runs `go build` in `server/` before the tests start. `e2e/team.spec.ts` covers two browser contexts against the Go server: first-account Admin set-up, creating a member in the admin area, a shared board, presence (“2 people viewing this board”), a card added by one person appearing for the other without a reload, a comment that @mentions the Admin, the unread badge, the notification inbox and mark as read, with no console errors.
- Go tests (`cd server && go test ./...`) cover unauthenticated `401` and forbidden `403` matrices, signup/login/logout, password change, cookies, role and board visibility enforcement including private boards and role overrides, sharing escalation, last-write-wins sync with `stale` and `previousUpdatedBy`, comment and activity author stamps, mention notifications and unread counts, seat counting (Guests free, 30-day active window), the free limit of 10, license key verification, expiry and over-limit behavior (data stays readable, Admin and Guest sign-in still works), admin member and invite flows, backup export/restore and daily retention of 7, SSE presence expiry, live board and notification events, and the team flag injected into the static web app.
- Offline reload and the manifest/icons were verified against `npm run preview` with the browser set offline after the first load. The same offline check imports a Trello export while offline.
- `npm run screenshots` also needs `server/kando` built (it starts the Go server on port `18080` for the team screenshots) and `dist/` built (it serves the app from `dist`).

## Screenshots

Real captures from the running app are in [`screenshots/`](screenshots):

| File | What it shows |
| --- | --- |
| `home-1440.png` | Workspace home at 1440 wide |
| `templates-1440.png` | Templates gallery with six ready boards |
| `board-1440.png` | Board view at 1440 wide |
| `list-view-1440.png` | List view table with title, list, labels, members, due date |
| `calendar-view-1440.png` | Calendar month grid with cards on due dates |
| `filters-1440.png` | Active text and due-date filters with chips and Clear all |
| `card-detail-1440.png` | Card modal: title, labels, members, dates, description, checklists |
| `card-detail-activity-1440.png` | Card modal scrolled to comments and activity |
| `card-cover-attachments-1440.png` | Card detail with uploaded cover, image thumbnail, file attachment and activity |
| `card-cover-front-1440.png` | Card front with image cover, attachment badge and labels |
| `archive-1440.png` | Archive view with an archived list and restore / delete forever |
| `board-settings-1440.png` | Board settings: details, labels, members, background |
| `settings-appearance-1440.png` | Workspace settings: theme, density, backup and restore |
| `inbox-digest-1440.png` | Inbox and digest panel across boards |
| `command-palette-1440.png` | Command palette |
| `drag-card-1440.png` | Card drag state with overlay and highlighted target list |
| `drag-list-1440.png` | List drag state with overlay |
| `board-768.png` | Board at 768 wide |
| `list-view-768.png` | List view at 768 wide |
| `board-390.png` | Board at 390 wide (lists scroll sideways) |
| `list-view-390.png` | Phone list view |
| `calendar-view-390.png` | Phone calendar view (scrolls inside the calendar) |
| `card-detail-390.png` | Full-screen card modal at 390 wide |
| `home-390.png` | Home at 390 wide |
| `templates-390.png` | Templates gallery at 390 wide |
| `empty-home-1440.png` | Empty workspace state |
| `empty-board-1440.png` | Empty board state |
| `search-empty-1440.png` | Search with no matches |
| `workspace-home-collections-1440.png` | Workspace home grouped by collections |
| `workspace-switcher-1440.png` | Workspace switcher menu in the header |
| `workspace-settings-1440.png` | Workspace settings: name, description and default background |
| `workspace-members-collections-1440.png` | Workspace members with roles, collections and View as |
| `workspace-collections-viewas-1440.png` | Workspace collections and View as selector |
| `board-activity-1440.png` | Board activity panel from the board menu |
| `board-info-1440.png` | Board header info with description and visibility |
| `card-pro-1440.png` | Card detail: custom fields, subtasks, linked cards, repeat |
| `card-pro-top-1440.png` | Card detail: priority, votes, watch and custom fields |
| `card-pro-time-1440.png` | Card detail: time estimate, tracked time, running timer and overtime |
| `board-badges-1440.png` | Board with priority, custom field chips, links, subtasks, votes, watch, repeat and overtime badges |
| `board-settings-permissions-fields-1440.png` | Board settings: visibility and per-board permissions |
| `custom-fields-manager-1440.png` | Custom field manager in board settings |
| `board-settings-templates-1440.png` | Card templates manager in board settings |
| `board-wip-collapse-1440.png` | List WIP amber warning and collapsed list with count |
| `list-bulk-1440.png` | List view with selected rows and bulk action bar |
| `saved-filters-1440.png` | Saved filters panel with a saved filter on a board |
| `my-cards-1440.png` | My Cards grouped by due date with member and board filters |
| `my-cards-390.png` | My Cards at 390 wide |
| `board-badges-390.png` | Board with pro badges at 390 wide |
| `card-pro-390.png` | Card detail extras at 390 wide |
| `automation-rules-1440.png` | Automation panel: rules, run counts and one-click templates |
| `automation-builder-1440.png` | Rule builder with When / If / Then sentence steps |
| `automation-run-log-1440.png` | Automation run log, newest first |
| `dashboard-1440.png` | Board dashboard: stat cards, charts, breakdowns and recent activity |
| `timeline-1440.png` | Timeline view with bars, Today marker, dependency arrows and undated cards |
| `reports-1440.png` | Workspace reports with filters, weekly trend, workload and burndown |
| `card-history-1440.png` | Card history with an older version open and Restore |
| `workspace-activity-1440.png` | Workspace activity across all boards |
| `dashboard-390.png` | Dashboard at 390 wide |
| `timeline-390.png` | Timeline at 390 wide (the chart scrolls sideways) |
| `automation-rules-390.png` | Automation panel at 390 wide |
| `reports-390.png` | Reports at 390 wide |
| `workspace-activity-390.png` | Workspace activity at 390 wide |
| `trello-import-1440.png` | Import from Trello dialog with export preview, counts and import options |
| `trello-imported-board-1440.png` | Board imported from Trello at 1440 wide |
| `trello-import-390.png` | Import from Trello preview at 390 wide |
| `trello-imported-board-390.png` | Board imported from Trello at 390 wide |
| `team-signin-1440.png` | Team server sign-in screen at 1440 wide |
| `team-signin-390.png` | Team server sign-in screen at 390 wide |
| `team-admin-1440.png` | Admin area: active users of 10, add member form and member list with roles |
| `team-admin-390.png` | Admin area members at 390 wide |
| `team-presence-1440.png` | Team bar with Online status, presence avatars, “2 people viewing this board”, notifications and Admin |
| `team-presence-390.png` | Presence and team bar on a phone-width board |
| `team-notifications-1440.png` | Notification inbox with an unread @mention, unread badge and mark as read |
| `team-notifications-390.png` | Notification inbox at 390 wide |

Regenerate them with a server running:

```bash
npm run screenshots
```

Set `KANDO_URL` to capture from another URL, for example `KANDO_URL=http://127.0.0.1:4173 npm run screenshots`.

## Using Kando

### Boards and templates
- **Workspace home**: create a board, start from one of six templates (**Kanban**, **Sprint**, **Weekly planner**, **Content calendar**, **Job hunt**, **Trip plan**), import a Trello board export, rename it inline, change its cover from 12 backgrounds (11 gradients plus a linen texture), star or unstar it, duplicate it, export it as CSV, archive it, or delete it with confirmation. Filter boards by All or Starred.
- **Board**: add, rename, reorder, duplicate, archive, and delete lists. Add, rename, reorder, move, duplicate, archive, and delete cards. Drag cards inside a list or between lists, and drag lists to reorder them. Keyboard moves are in every card and list menu, and drag handles support keyboard drag with Space, arrow keys, and Space to drop.
- **Board views**: switch between **Board**, **List** (table of all cards with title, list, labels, members, due date), **Calendar** (month grid placing cards on their due date), **Dashboard**, **Timeline**, and **Archive**. The chosen view is saved per board. Keys `5` and `6` open Dashboard and Timeline.
- **Board settings**: edit the board title and description, manage labels (create, rename, recolour, delete; the 8 default labels are the starting set), manage members (name, colour, initials avatar), and pick the board background. Deleting a label removes it from every card on that board.

### Cards
- **Card detail**: edit the title, Markdown description, labels, members, start date, due date, due-done tick, multiple checklists, attachments, comments, cover, and activity.
- **Markdown descriptions**: bold, italic, headings, bullet and numbered lists, links, inline code, and fenced code blocks. Rendered preview is shown by default with an Edit/Preview toggle. Raw HTML is escaped and only http, https, mailto, and relative links are allowed.
- **Covers**: no cover, a colour or gradient strip, or an uploaded image. Cover settings live in card detail; the card front shows the strip or image.
- **Attachments**: add files from the device (up to 10 MB each). Images show a thumbnail preview; other files show name, size, and a download link. Link attachments imported from Trello show **Link attachment** and an **Open link** action instead of Download. Attachments can be deleted. Files are stored locally in IndexedDB as data URLs.
- **Checklists**: add, rename, and delete several checklists per card; add, tick, rename, reorder, and delete items; copy items from another checklist on the board as a template. The card front shows total checklist progress.
- **Members**: a local people list per board with name, colour, and initials avatar. Add members from board settings or card detail, assign one or more to a card, and see avatars on the card front.
- **Due dates**: optional start date, optional due date, and a done tick. Badges show overdue in red, due soon (next 3 days) in amber, and done in green. The filter bar has a **Due this week** option.
- **Comments**: edit and delete your own comments, and toggle six emoji reactions (👍 🎉 ❤️ 😄 🤔 👀) with counts.
- **Activity**: every meaningful change is logged with author name and readable time, newest first, in card detail.
- **Copy and move**: duplicate a card, list, or board; move a card to another board and list. Duplicates get fresh ids and keep labels, checklists, due dates, and descriptions.

### Find, filter and capture
- **Filters**: filter the current board by text, labels, members, and due date (overdue, due soon, due this week, no date). Active filters show as chips with one-click **Clear all**.
- **Search**: the header search box filters cards by title and description. On the home page it searches every board; on a board it searches that board. Pick a result to jump to the card and highlight it.
- **Quick capture**: press `Q` or use the header button to type a card title, pick a board and list, and land the card there.
- **Inbox and digest**: the header inbox button lists cards assigned to the current user, overdue cards, and cards due in the next 3 days across all boards. Each item jumps to the card.
- **Archive**: archive a card, a list (with its cards), or a board. The board Archive view and the workspace archive dialog show archived items with Restore and Delete forever (with confirmation). Archived items do not show on the board.

### Editing, history and appearance
- **Undo and redo**: every edit is undoable and redoable from the toolbar buttons, `Ctrl/Cmd+Z`, and `Ctrl/Cmd+Shift+Z` (or `Ctrl+Y`). The toolbar shows a short label of what will be undone or redone. Deleting, archiving, clearing, and similar actions also show a toast with Undo.
- **Command palette**: `Ctrl/Cmd+K` opens a searchable menu for creating cards, lists, and boards, switching boards, switching views, opening settings, toggling theme and density, exporting, and more.
- **Appearance**: Light, Dark, or System theme; comfortable or compact density; 12 board backgrounds including gradients and a linen texture. Choices persist per workspace.
- **Cross-tab sync**: open tabs stay live through `BroadcastChannel` (`kando-sync`) and storage events. Newer data wins by `updatedAt`, so an older tab does not overwrite newer changes.
- **Backup**: export the whole workspace as JSON, import it back with **Merge** or **Replace** (with confirmation), and export one board's cards as a CSV file that opens in a spreadsheet.

### Keyboard shortcuts

| Keys | Action |
| --- | --- |
| `Ctrl/Cmd+K` | Open the command palette |
| `?` | Open the shortcut sheet |
| `Q` | Quick capture a card to any board and list |
| `N` | New card in the focused list |
| `L` | New list on the current board |
| `/` | Focus the card search box |
| `1` / `2` / `3` / `4` / `5` / `6` | Switch to Board / List / Calendar / Archive / Dashboard / Timeline view |
| `Ctrl/Cmd+Z` | Undo |
| `Ctrl/Cmd+Shift+Z` or `Ctrl+Y` | Redo |
| `Esc` | Close a modal or menu, or cancel an edit |
| `Enter` | Save a title, or open the focused card |
| `Space` | Pick up or drop a card or list with the keyboard |

Shortcuts do not fire while typing in a field or while a modal is open. Double-click a title, or focus it and press Enter, to edit; Enter saves and Escape cancels.

### Local pro (stage 1)
- **Workspaces**: switch workspaces from the header. Create, rename, duplicate, archive, and delete workspaces (delete asks for confirmation; if the workspace still has boards, the confirmation warns about them). Workspace settings hold the name, description, default board background, members, collections, and View as.
- **Members and roles**: each workspace has local members with name, colour, initials avatar, optional local email label, and a role label (Admin, Member, Observer, Guest). You are Admin. Roles are local labels only. Every board stores a per-board permission list (`Board settings` → Permissions) that remembers each member's access level. Choose a member in **Settings → View as** (or Workspace settings) to preview their access: Observer and Guest see a read-only banner, and editing controls are hidden.
- **Collections**: create named collections in workspace settings and move boards into them from the board actions menu. Home groups boards by collection with collapsible sections; toggle **All boards** / **By collection**.
- **Board description and visibility**: board info in the header shows the description and a visibility label (Private, Workspace, Public link). Visibility is stored locally; the panel states that real sharing arrives with the team server.
- **Board activity**: board-level events (created, renamed, lists and cards added, moved, archived, members, labels, permissions, fields) appear in **Board menu → Board activity**.
- **Priority**: None, Low, Medium, High, or Urgent. Set it in card detail; a badge shows on the card front, in List view, and in filters.
- **Custom fields**: per-board fields of type text, number, date, dropdown with options, or checkbox. Manage them in board settings, edit values in card detail, show values as chips on the card front, filter by them, and see them in List view. Delete with confirmation.
- **Card templates**: **Save as template** from card detail or the card menu. **From template** appears in each list's add-card menu and in the add-card and quick-capture dialogs. Templates keep title, description, labels, priority, checklists, and custom field defaults. Manage and delete templates in board settings.
- **Recurring cards**: repeat None, Daily, Weekdays, Weekly, or Monthly, with an optional end date. Ticking the due date done or moving the card to a list marked **Done list** creates the next copy with the next due date and reset checklist ticks. A repeat icon shows on the card.
- **Card links**: link cards as Related, Blocking, or Blocked by using the `#` search picker in card detail. Linked cards appear in card detail. Blocked cards show a red badge on the front; cards that block others show a warning badge and ask for confirmation before they are moved.
- **Subtasks**: add a subtask from card detail to create a real child card in the same board and link it. Tick a subtask to complete it (it moves to the Done list if the board has one, or is marked done). Parent cards show a progress bar on the front; card detail lists subtasks with progress.
- **Voting and watching**: toggle a vote with a count and a watch toggle with an eye marker, in card detail and on the card front.
- **Time tracking**: optional estimate in hours, Start/Stop timer, and manual add minutes. Card detail shows tracked time against the estimate, and the card front shows an amber overtime badge when tracked time passes the estimate.
- **Bulk edit**: select cards with checkboxes in List view, or with **Select** mode or `Ctrl/Cmd+click` in Board view. The bulk bar moves, sets labels, assigns members, sets priority, archives, or deletes the selection, with undo.
- **Search and saved filters**: search covers titles, descriptions, comments, and attachment names, and highlights matches. **Save this filter** on the board filter bar stores the current filters per board; apply or delete them from the **Saved filters** dropdown.
- **List upgrades**: inline list description from the list menu, optional WIP limit with an amber warning when over, collapse/expand with the card count kept, and one-time sorting by due date, priority, title, or created order with a “sorted” state; manual drag still works.
- **My Cards**: a workspace-level page listing cards assigned to the selected member (defaults to the View as member) across boards, grouped by Overdue, Today, Next 7 days, Later, and No date, with a board filter and clickable cards. Workspace home shows **Recently viewed boards**.

### Keyboard shortcuts, undo and palette additions
- Undo/redo covers every new edit in this stage, including workspace, collection, custom field, template, recurrence, link, subtask, vote/watch, timer, bulk edit, saved filter, list sort, and permission changes.
- Shortcuts still do not fire while typing or while a modal is open.
- The command palette adds commands for opening My Cards, opening workspace settings, creating a new workspace, opening the workspace archive, and starting a new board from a template.

### Local pro (stage 2)
- **Automation (per board)**: open **Board menu → Automation**, or use the command palette. The panel lists rules with name, enabled switch, trigger and condition summary, ordered actions, runs in the last 24 hours, and Edit, Duplicate and Delete buttons. The builder uses sentence steps: **When** a trigger happens, **If** any number of conditions match (all by default, or any), **Then** run one or more actions in order, with a plain-language rule preview. Triggers cover card created, moved to a list, moved out of a list, label added or removed, member assigned, priority changed, custom field changed, checklist completed, comment posted, due date set or changed, due date reached (overdue or within N days), and a scheduled time. Conditions cover labels, list, member, priority, due days, overdue, incomplete checklist, custom field value, and title text. Actions cover move to list, add or remove label, assign or unassign member, set priority, set due date in N days, add comment, add checklist with items, archive, duplicate, create a new card, watch, and vote. Six templates add a working rule with one click: **Moved to Done: archive after adding comment**, **Label Urgent: set priority Urgent**, **Assigned to someone: add comment**, **Due in 2 days: add label Due soon**, **Checklist complete: move to Review**, and **New card in Requests: assign member**. Rules import and export as JSON for the board, with validation before import. The run log shows time, rule name, card, trigger, actions taken and OK or Error, newest first, with Clear and a 24-hour run count. A clear note says no rules run while the app is closed. Manual edits and the rules they trigger save as one undo step; timed runs save without an undo step and leave activity entries by **Automation**.
- **Dashboard view**: key `5` or the **Dashboard** tab. Stat cards show total cards, open, completed, overdue, due this week and completion percentage. Breakdowns show cards per list, per member (workload table), per priority donut, per label, custom field values and recent board activity. Charts use inline SVG and CSS, with accessible names and screen-reader tables or text summaries. Fits 1440, 768 and 390.
- **Timeline view**: key `6` or the **Timeline** tab. Cards with a start or due date become horizontal bars grouped by list with list header rows. Switch **Month** and **Quarter** zoom, see a **Today** marker, a separate **No dates** list, and an **Outside this range** list. Cards with only a due date show a one-day marker. Blocking links between dated cards draw connector arrows and add a subtle dependency highlight. It is a read-only view over the same data; the chart scrolls sideways on phones.
- **Workspace reports**: open from the header chart button or **Workspace menu → Workspace reports**. Covers the active workspace with completed and created cards per week (from activity logs), current overdue cards (each jumps to the card), workload and tracked time per member, time tracked and completion percentage per board, average cycle time (created to completed) and lead time (created to due) in days, and a 14-day burndown of open cards with a note that explains how it is computed. Filters cover 7, 30, 90 days or all time, plus one board or all boards. **Export CSV** downloads the current report tables. **Print / Save as PDF** uses print styles. Clear empty states show when there is not enough history.
- **Card history**: card detail has a **History** section after comments. Each earlier title and description version shows its time and author. **View** opens the full saved title and description; **Restore** brings it back, saving the current text as a new version, and is undoable. Each card keeps at most its last 20 versions. Only title and description changes create versions.
- **Workspace activity**: open from the header activity button or **Workspace menu → Workspace activity**. Lists recent events across every active board in the workspace: card created, moved, completed, archived, comments and automation runs. Filter by board and by member; click any card title to jump to that card on its board and open it.
- **Undo, palette and shortcuts**: undo and redo cover all new manual edits, including rule create, edit, enable, duplicate, delete, template add, import and clear log. Shortcuts do not fire while typing or while a modal is open. The command palette adds **Open automation**, **Switch to Dashboard view**, **Switch to Timeline view**, **Open reports** and **Open workspace activity**. The shortcut sheet lists keys `5` and `6`.

### Team mode (stage 4)
- **Connect to server**: in local mode, open **Workspace menu → Connect to server** or **Settings → Team server → Connect to server…**. Enter the server address (for example `http://192.168.1.20:8080` or `https://kando.example.com`) and the browser opens the server's sign-in screen. Local mode keeps working with no server: local boards, IndexedDB and cross-tab sync are unchanged, and local mode never calls `/api`.
- **Sign-in screen**: sign in with email and password, create an account when sign-up is open (the first account on a fresh server becomes Admin), or join with an invite link (`/invite/<token>`). The server tells the screen the server name, whether sign-up is open, and whether setup is needed.
- **Team strip** under the header shows **Online / Syncing… / Offline — changes saved on this device**, the server name, presence avatars and text, **Notifications** with an unread badge, **Admin** for Admins, the account name and role, and **Sign out**.
- **Read-only roles on the server**: Observers and Guests see a view-only banner and no editing controls on every board; Members see it on boards where they have an observer or guest board role or on private boards without a role. The server enforces the same rules, so bypassing the UI does not grant access.
- **Notifications inbox**: the bell button opens the inbox. Unread mentions are highlighted with a dot and **Mark as read**; **Mark all as read** clears the count; **Open board** marks the mention read and jumps to the card.
- **Settings in team mode**: the local **View as** preview and sample reset are hidden. **Team account** shows your email, role and server, with **Change password**, **Open Admin** and **Sign out**. **Backup & restore** keeps JSON export and merge-only import, and adds **Bring local boards** to copy local boards into the team workspace. Comments show a hint: use `@Name` to notify a teammate.
- **Conflict handling**: last write wins per board. A save based on an older revision still wins (the newest save is kept), and both clients see a toast: **“Updated by X.”** with a refresh; comments and activity keep server-stamped authors and times.
- **Banner and storage errors**: the storage-error banner is local-mode only; team mode caches in `kando-team` and never touches `kando-local`.

### Trello import
- **Where to find it**: **Import from Trello** is in the workspace home hero, the empty workspace state, the workspace menu in the header, the board menu, and the command palette. It opens a dedicated Import dialog.
- **File**: drop a Trello board export JSON file (Trello board menu → Export as JSON) on the drop zone, or pick it from disk. The file is read in the browser only; there is no Trello link or API import and no network call. Empty files, files over 20 MB, invalid JSON, and JSON that is not a Trello board export show plain-word errors.
- **Preview before import**: the dialog shows the board name and counts for open lists, open cards, labels, checklists (with checklist items), members, link attachments, comments, due dates, and archived cards. Notes explain closed lists that will be skipped, cards in closed lists, archived cards, and uploaded files that will not be downloaded. A checkbox list chooses what to import: **Comments**, **Link attachments**, **Checklists**, **Members**, and **Archived cards** (all on by default). If a board with the same name already exists, the dialog says the new board will be saved as `Name (Trello)` (or `Name (Trello 2)` and so on).
- **Mapping**: open Trello lists become Kando lists in order (closed lists are skipped). Open cards become cards in order within each list. Closed cards become archived cards on the board (in the board Archive view) when **Archived cards** is on, or are skipped. Card name and description carry over; Trello Markdown is converted to Kando Markdown (strikethrough markers are removed and horizontal rules are dropped). Start date, due date and due-done carry over. Trello labels keep their names, with legacy board label names used when a label name is empty, and colours map to the closest Kando label colours. Board checklists become card checklists with items and checked state. Comments become card comments with author name and date. Link attachments become link attachments on the card with their URL and name (uploaded Trello files are not downloaded). Member names are matched to workspace members by name and reused, or added as new local members and assigned to cards. Board background colour maps to the closest Kando background. Card covers carry over when they are a colour or an image URL from a link attachment or cover URL.
- **New board and marker**: the import creates a new normal Kando board with the Trello name (or a suffixed name on conflict) and a small **Imported from Trello** marker on the home board card and in board settings. Board activity records that the board was imported from Trello.
- **Big boards, progress and undo**: cards are built in small chunks with a yield to the browser every 20 cards, so boards with 500 or more cards keep the UI responsive. The dialog shows a progress bar and card count while the board is built. The import is one undo step: use **Undo** in the toast or the header Undo button to remove the new board. Imported boards, cards, labels, checklists, comments, link attachments, due dates, members and covers are ordinary Kando data: they can be edited, searched, filtered, automated, exported, backed up, and synced across tabs like any other board.

## Data, privacy and limits

Kando has two modes. **Local mode** is the default in dev, preview and static builds: everything stays in this browser. **Team mode** runs when the app is served by the Go server (`server/`): boards, accounts and presence live on that server, and the browser keeps a cache for offline use. Both modes use the same board and state shape (state version 5).

- Local mode stores everything in IndexedDB database `kando-local` (object store `workspace`). Team mode caches the latest server snapshot in a separate IndexedDB database `kando-team` (store `cache`). Every change saves automatically, and writes are queued so an older save cannot overwrite a newer one.
- Saved workspaces from older versions migrate automatically to state version 5. Version 1 checklists become the first checklist, the 8 default labels and a local member list are added, appearance defaults are filled in, and activity is seeded. Version 2 data and any older boards are moved into a first workspace named **My workspace**, board members receive matching workspace roles (for example the first local member becomes Admin), boards are filed under **Product** when they fit or left uncategorised, and existing boards, labels, members, covers, attachments, and settings all carry over. Version 3 data keeps every board, card, comment, attachment and setting, and gains the stage 3 fields: each board gets an empty automation rule list, run log, scheduled and fired markers, and each card gets an empty history list. Version 4 data keeps everything and adds the stage 4 fields: each board gets `importedFrom: null`, and link attachments keep an optional http/https `url` (older attachments stay local files). Old backups import through the same migration.
- In local mode nothing is sent to a server. There are no analytics, no accounts and no network calls at runtime. In team mode the app talks only to the server you run yourself (`/api/...` calls and the `/api/events` event stream); there is no telemetry and no third-party service.
- In local mode, roles, permissions, visibility labels and email labels are stored locally and are not enforced by a server; **Public link** is a local label only. In team mode the server enforces accounts, workspace roles, board visibility and per-user role overrides on every request.
- Recurring cards create the next copy only while Kando is open and the due-done tick is checked or a card is moved into a Done list. No background scheduler runs when the browser is closed.
- Timers run locally while the card is open in a tab; tracked time is saved when the timer stops. Timer accuracy depends on the browser timer while a tab is in the background.
- Custom fields belong to one board. Moving a card to another board keeps only values for fields with the same id on the target board.
- Saved filters are stored per board in local state and reset when the board is deleted. Search is case-insensitive text matching on titles, descriptions, comments, and attachment names; it does not search checklist text or custom field values.
- My Cards shows cards assigned to the selected local member across boards in the active workspace. It is not a cross-workspace inbox.
- Automation runs only while Kando is open. Due-reached and scheduled rules are checked when the app opens and every 3 minutes while it stays open. No rules run while the app is closed. Scheduled rules use local time and fire at or after the set time, once per day per rule. Due-reached rules fire once per card for each due date and mode.
- Automation safety limits: the same rule runs at most once on the same card in one pass, at most 10 chained rule runs happen per card per event, and at most 100 rule runs happen in one pass. When a cap is reached, a cap error is added to the run log and further runs stop. A failing rule logs an error line, and other rules still run. The run log keeps the last 300 runs per board.
- Automation rule import checks the JSON shape and checks that referenced lists, labels, members and custom fields exist on the target board. Rules with missing references are rejected with a message. Rule ids are kept for export/import.
- Undo reverts a manual edit together with any rules that edit triggered. Timed automation runs and automation that fires while idle are saved without an undo step. Automation changes add card and board activity entries with author **Automation**.
- Card history records title and description edits only and keeps at most the last 20 versions per card. History starts after the version 4 save; older versions are not rebuilt from past activity. Restoring a version saves the current text as a new version first, so the restore can be undone.
- Dashboard, timeline, reports and workspace activity are read-only views over current workspace data. Timeline has no drag editing and only Month and Quarter zoom. Reports cover the active workspace only. Cycle time uses card creation to the latest completed activity; lead time uses creation date to due date for cards that have a due date. Burndown replays creation, completion, archive and reopen events from activity for the last 14 days, and counts only cards that still exist (deleted cards are not replayed). CSV export reflects the active filters and report sections. Print / Save as PDF uses the browser print stylesheet.
- Workspace activity shows the latest 200 events for the active workspace and filters by board and member. Automation events appear when an automation run leaves card activity, and failed automation runs appear from board activity.
- Trello import reads a JSON board export only. It does not use the Trello API, links, accounts, or keys, and it makes no network requests. Files over 20 MB are rejected. Uploaded Trello files are not downloaded (they are listed in the preview notes); link attachments are kept as URLs and show **Open link** on the card. Closed lists are skipped; closed cards go to the board archive by default and can be skipped with the **Archived cards** checkbox. The **Comments**, **Link attachments**, **Checklists**, and **Members** checkboxes skip those parts when unchecked. Trello member names match existing workspace members by name (case-insensitive) and reuse them; other members are added as new local members. Trello colours map to the closest Kando palette colour, and the Trello board background maps to the closest Kando background. Trello Markdown becomes Kando Markdown; strikethrough markers are removed and horizontal rules are dropped. The imported board is a normal Kando board with a small **Imported from Trello** marker; it has no link back to Trello. Names appear only to describe the import; Kando does not use Trello logos, assets, fonts, or colours. Importing adds one undo step and creates the board in the active workspace. Big boards build in chunks of 20 cards with a progress bar, so the UI stays responsive.
- Attachments and uploaded covers are stored as data URLs in IndexedDB. Each file is capped at 10 MB; total workspace size is limited by the browser's storage quota. Link attachments from Trello store only the URL and do not add file data.
- Clearing site data for the app removes your boards. Export a JSON backup first if you want a copy.
- Local mode is single user: cross-tab sync works only between tabs in the same browser profile. Team mode syncs across browsers and devices through your server.
- Offline support and install apply to the production build after the first online load. The dev server does not register the service worker. The service worker never caches `/api` calls; team offline caching is handled by the team session instead.
- Tested in Chromium. Other modern browsers should work but were not verified.

### Team mode limits

- **Accounts and sessions:** email plus password (bcrypt), no email sending, so there is no password reset by email; an Admin can create a new account or reset a password by creating a fresh account. Sessions use HttpOnly, SameSite=Lax cookies (Secure on HTTPS or through a proxy sending `X-Forwarded-Proto: https`). Invite links are one-time and expire after 7 days. The first account on a fresh server is the workspace Admin, and the workspace needs at least one active Admin.
- **One workspace per server:** the server stores one team workspace; its members come from server memberships. Server-side workspaces are not created in the admin area.
- **Active users and seats:** active means a non-Guest account that signed in (or was seen) within the last 30 days. Free servers allow 10 active users. Over the limit, boards stay readable and exportable; Admins, Guests and existing active users can still sign in; new signups, invites, seat accounts and additional non-Admin sign-ins are blocked with a plain message until an Admin frees a seat or adds a license key.
- **License keys:** signed with Ed25519 and checked offline; expiry date is valid through the end of that day UTC. An expired, invalid or removed key falls back to the free limit of 10 without locking or deleting data. Keys are generated by `server/cmd/kando-keygen`; the development signing seed is in `server/internal/licensing/licensing.go` and must be replaced before selling licenses.
- **Sync and conflicts:** last write wins per board (newest save wins; both sides see an “Updated by X.” toast and refresh). The server stamps new comments and activity entries with the real author name and server time. Board diffs are pushed within about 120 ms; live events use Server-Sent Events with a 6-second poll fallback. When an event stream is unavailable the poll catches up.
- **Offline cache:** team mode keeps the last snapshot and pending edits in IndexedDB `kando-team`; a short disconnect keeps edits on the device and pushes them when the connection returns. If the server rejects a push (for example the board was deleted or access was removed), the local pending edit is discarded and the server state is reloaded with a toast. Only the boards a user can see are cached; signing out clears the team cache.
- **Presence:** in-memory per server process, heartbeats every 20 seconds, entries expire after 45 seconds. Presence resets when the server restarts.
- **Mentions:** match `@Display Name` or `@email` against workspace member names, case-insensitive, on new comments only. One notification per mentioned member per comment, never for the comment author. Notifications are stored on the server; there is no email or push notification.
- **Attachments:** attachments and covers stay inside the board JSON as data URLs (as in local mode), so they sync and back up with the board. Each file is capped at 10 MB in the UI; the server keeps uploads under `DATA_DIR/uploads/`.
- **Backups:** full JSON export including password hashes, stored in `DATA_DIR/backups/` (newest 7). Download backups are sensitive; store them safely. Restore clears sessions and signs the restoring Admin back in; a `pre-restore-<timestamp>.json` safety copy is written first. The CLI `kando backup` / `kando restore` work with the server stopped.
- **Shared-machine TLS:** on a LAN, plain HTTP on port 8080 is supported. On the public internet, put the server behind an HTTPS reverse proxy as shown above.
- **No payment system yet:** license keys are created with the repo tool and entered by the Admin; buying and issuing keys is the next stage.

## Roadmap

| Stage | Status | Scope |
| --- | --- | --- |
| Stage 1 — Core workspace | Done | Boards, lists, cards, views, checklists, filters, backup, offline shell |
| Stage 2 — Local pro, part 1 | Done | Workspaces, roles and View as, collections, custom fields, templates, recurrence, links, subtasks, votes and watch, time tracking, bulk edit, saved filters, My Cards |
| Stage 3 — Local pro, part 2 | Done | Per-board automation, dashboard, timeline, workspace reports, card history, workspace activity |
| Trello import | Done | JSON board export preview, import options, progress, undo, link attachments, Trello marker |
| Stage 4 — Team server | Done | Go + SQLite server, local accounts and roles, team sync, presence, @mentions, admin area, backups, licensing, local-to-server migration |

Local mode (everything above except the server) still works with no server. Team mode runs on the self-hosted Go server in `server/` and adds accounts, server-enforced roles, live sync, presence, mentions, the admin area, backups and license keys. A payment system is not built yet.

## Tech stack

- React 19, TypeScript, Vite 8, Tailwind CSS 4
- dnd-kit for drag and drop
- `idb` for IndexedDB
- Fraunces and Manrope variable fonts, bundled with `@fontsource-variable` (no runtime font requests)
- Go 1.24, `modernc.org/sqlite` (pure Go, no CGO) and `golang.org/x/crypto/bcrypt` for the team server
- Standard-library `crypto/ed25519` for offline license keys
- Vitest and fake-indexeddb for logic tests
- Playwright for end-to-end tests and screenshots

## Project layout

```
src/
  App.tsx                 App shell, routing, load/save, history, sync, shortcuts, dialogs
  components/             Home, board views, lists, cards, card modal, dialogs, header, team bar, auth screen, admin, notifications
  lib/
    boardState.ts         Pure immutable state functions
    boardState.test.ts    Core state logic tests
    features.test.ts      Feature logic tests (filters, views, archive, undo, markdown, CSV, digest)
    storage.ts            IndexedDB wrapper, write queue and migration entry
    storage.test.ts       Persistence tests
    migration.ts          v1–v4 → v5 workspace migration and normalisation
    pro.ts                Local-pro mutations (workspaces, roles, fields, templates, bulk ops, filters)
    pro.test.ts           Local-pro logic tests
    automation.ts         Automation engine, due and scheduled checks, rules, templates, import/export
    automation.test.ts    Automation engine tests
    dashboard.ts          Dashboard aggregation for stats, breakdowns and activity
    dashboard.test.ts     Dashboard aggregation tests
    timeline.ts           Timeline date scaling, bar placement and links
    timeline.test.ts      Timeline tests
    reports.ts            Reports trends, cycle/lead time, burndown and CSV
    reports.test.ts       Reports tests
    completion.ts         Shared completed-card rule (Done list or subtask fallback)
    workspaceActivity.ts  Workspace-level activity feed and filters
    stage2.test.ts        Card history, workspace activity and stage 2 undo/migration tests
    trelloImport.ts       Trello export parsing, preview, mapping, Markdown conversion and async board builder
    trelloImport.test.ts  Trello importer, options, big-board progress and migration tests
    trelloFixture.json    Realistic Trello export fixture for unit tests
    recurrence.ts         Recurrence next-date and end-date logic
    links.ts              Card links, blocking checks and cycle prevention
    customFields.ts       Custom field values, chips and filters
    roles.ts              Workspace and board roles, read-only checks
    listSort.ts           List sorting helpers
    myCards.ts            My Cards due-date grouping
    time.ts               Time estimate, tracked totals and overtime
    history.ts            Undo/redo stack helpers
    filters.ts            Board filter matching and chips
    views.ts              List, calendar and archive helpers
    digest.ts             Inbox and overdue digest selection
    markdown.ts           Safe Markdown renderer
    csv.ts                Board CSV export
    backup.ts             JSON backup export, validation, merge and replace
    templates.ts          Six ready board templates
    sync.ts               Cross-tab sync helpers
    attachments.ts        File validation, size cap and data URL reader
    search.ts             Card search
    sampleData.ts         First-run sample workspace
    backgrounds.ts        Board backgrounds and card cover presets
    labels.ts             Label palette and styles
    date.ts               Due-date and timestamp formatting
    offline.ts            Service worker registration and shell caching
    team.ts               Team API client, team IndexedDB cache, SSE/polling sync, presence, notifications
    team.test.ts          Team helper tests (server URL, roles, read-only rules)
  index.css               Theme tokens, dark mode, compact density, Markdown styles
public/
  sw.js                   Offline shell service worker (never caches /api)
  manifest.webmanifest    Installable app manifest
  icons/                  App icons (192, 512, maskable 512)
  favicon.svg             Kando mark
server/
  main.go                 CLI: serve, backup, restore, version; embeds server/web
  go.mod, go.sum          Go module (modernc.org/sqlite, golang.org/x/crypto)
  web/                    Built web app copied from dist/ for embedding (npm run sync:web)
  cmd/kando-keygen/       Offline license key generator tool
  internal/auth/          Password hashing, validation, ids
  internal/licensing/     Entitlements, active-user rules, Ed25519 license keys
  internal/store/         SQLite schema, sessions, boards, memberships, backups
  internal/server/        HTTP handlers, permissions, sync, mentions, SSE hub, admin, static web
  internal/server/server_test.go  Go tests for auth, permissions, sync, seats, licensing, backups, SSE
e2e/
  kando.spec.ts           Core Playwright flows
  features.spec.ts        Feature, sync and responsive Playwright flows
  pro.spec.ts             Local-pro Playwright flows
  localPro2.spec.ts       Stage 2 automation, dashboard, timeline, reports, history and activity flows
  trelloImport.spec.ts    Trello import preview, import, undo, errors, entry points and phone layout flows
  team.spec.ts            Two browsers against the real Go server: accounts, live card sync, mention notification
  fixtures/
    trello-sample.json    Small Trello export fixture for browser tests and screenshots
scripts/
  capture-screenshots.mjs Screenshot capture script (starts the Go server for team shots)
  sync-server-web.mjs     Copies dist/ into server/web for the embedded web app
  generate-icons.mjs      App icon generator
screenshots/              Captured app screenshots
```

See [PRODUCT.md](PRODUCT.md) for features, design choices, and limits.
