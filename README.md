# Kando

**The project management platform you own, not rent.**

Kando is a local-first project workspace for teams and individuals who want the power of a full project tool without handing their work to someone else's cloud. It runs in your browser, stores everything on your own device, works offline, and asks for no account, no login and no subscription.

The free version is the product: unlimited workspaces, unlimited boards, unlimited cards and a self-hosted team of up to 10 active people. Paid plans, when they arrive, add advanced features, bigger teams and business controls. Your data stays yours and stays open even if a plan ends.

> Status: in active development. The local workspace is built and tested. Automation, dashboards, reports and the self-hosted team server are the next stages (see [Roadmap](#roadmap)).

![Kando workspace home](screenshots/workspace-home-collections-1440.png)

## Why Kando

- **You own the data.** Boards live in your browser's local database. Self-hosted teams will keep everything on their own computer.
- **Free is genuinely useful.** Unlimited local projects, every view, templates, custom fields, checklists, attachments and exports. No trial, no locked core.
- **Privacy by default.** No accounts, no tracking, no analytics, no paid APIs, no cloud calls at runtime. It works with the internet off.
- **Fair plans.** Free for local use and 10 self-hosted teammates. Pro at $39 a year, flat. Team at $3 per user a month. Business at $6 per user a month. Enterprise custom.
- **No lock-out.** If a licence expires or a team downgrades, the data and local features stay available. Nothing is deleted or locked.
- **Built for real work.** Workspaces, roles, custom fields, priorities, dependencies, recurring cards, time tracking, templates, bulk edit, saved filters, a command palette and undo everywhere.

## Screenshots

| Workspace | Board |
| --- | --- |
| ![Workspace home grouped by collections](screenshots/workspace-home-collections-1440.png) | ![Board view with pro badges](screenshots/board-badges-1440.png) |
| **List view and bulk edit** | **Calendar view** |
| ![List view with selected rows and bulk action bar](screenshots/list-bulk-1440.png) | ![Calendar month grid](screenshots/calendar-view-1440.png) |
| **Card detail** | **Time tracking** |
| ![Card detail with custom fields, subtasks and linked cards](screenshots/card-pro-1440.png) | ![Time estimate, tracked time and timer](screenshots/card-pro-time-1440.png) |
| **My Cards** | **Workspace members and roles** |
| ![My Cards grouped by due date](screenshots/my-cards-1440.png) | ![Workspace members, roles and collections](screenshots/workspace-members-collections-1440.png) |

<p align="center">
  <img src="screenshots/board-390.png" alt="Kando board on a phone" width="260" />
  <img src="screenshots/card-pro-390.png" alt="Card detail on a phone" width="260" />
  <img src="screenshots/my-cards-390.png" alt="My Cards on a phone" width="260" />
</p>

All 49 captures are listed in [Screenshots gallery](#screenshots-gallery).

## Feature tour

### Workspaces and organization
- Multiple workspaces with a header switcher: create, rename, duplicate, archive and delete (with confirmation and a board warning).
- Workspace settings for name, description and default board background.
- Collections to group boards, shown as collapsible sections on the home page, with an All boards view.
- Workspace members with name, colour, initials avatar, optional email label and role: Admin, Member, Observer or Guest.
- Per-board permission list with a View as preview that enforces read-only access for Observers and Guests.
- Workspace archive, recently viewed boards, and a workspace-wide My Cards page.

### Boards, lists and views
- Unlimited boards with covers (12 backgrounds), starring, duplication, CSV export, archive and restore.
- Six ready board templates: Kanban, Sprint, Weekly planner, Content calendar, Job hunt and Trip plan.
- Board description, visibility label (Private, Workspace, Public link) and a board activity log.
- Lists with descriptions, WIP limits and amber warnings, collapse and expand, duplication, archiving and one-time sorting by due date, priority, title or created order.
- Drag and drop for cards and lists, with full keyboard moves and keyboard drag.
- Board, List, Calendar and Archive views per board, remembered per board.

### Cards and tasks
- Rich card detail: Markdown description with safe rendering, labels, members, covers, attachments, multiple checklists, comments and activity.
- Priorities: Low, Medium, High, Urgent, with badges on cards, in lists and in filters.
- Custom fields per board: text, number, date, dropdown and checkbox, with chips on the card front, filters and list columns.
- Start and due dates with done ticks and overdue, due soon and done colours.
- Recurring cards: daily, weekdays, weekly or monthly, with an end date; the next copy is created when the due date is ticked done or the card reaches a Done list.
- Card links: Related, Blocking and Blocked by, with blocked badges, move warnings and cycle prevention.
- Subtasks as real child cards with progress bars on the parent.
- Card templates saved from any card, reusable from each list and from quick capture.
- Voting and watching, with counts and markers.
- Time estimates, a Start and Stop timer, manual time entries, progress and overtime badges.
- Duplicate, copy and move cards between boards and lists, and archive with restore.

### Checklists, comments and files
- Several checklists per card with item reorder, copy from another checklist and total progress on the card front.
- Comments with edit, delete and six emoji reactions.
- Attachments up to 10 MB with image thumbnails, file names, sizes, download links and delete.
- Full activity history on every card, newest first.

### Find, filter and capture
- Search across titles, descriptions, comments and attachment names, with highlighted matches.
- Board filters by text, labels, members, due date, priority and custom fields, shown as removable chips.
- Saved filters per board, applied or removed from a dropdown.
- Global quick capture with `Q`: title, board, list, done.
- Inbox and overdue digest across all boards, plus the My Cards page grouped by Overdue, Today, Next 7 days, Later and No date.

### Bulk work, history and speed
- Bulk edit in List and Board views: move, label, assign, set priority, archive or delete many cards with undo.
- Undo and redo for every edit from toolbar buttons or keyboard, with a label that says what will change.
- Command palette (`Ctrl/Cmd+K`) for creating, switching, exporting and opening tools.
- Cross-tab sync so open tabs stay live without overwriting newer work.

### Look and feel
- Light, Dark and System themes, comfortable or compact density, and 12 board backgrounds.
- Responsive layouts at desktop, tablet and phone sizes.
- Installable web app with offline support after the first load.
- Accessible labels, focus-trapped dialogs and full keyboard paths.

### Data and portability
- Everything is stored locally and saved automatically as you work.
- One-click JSON backup of the whole workspace, with Merge or Replace import.
- CSV export of any board.
- Automatic migration from every earlier version, so old boards still load.

## Keyboard shortcuts

| Keys | Action |
| --- | --- |
| `Ctrl/Cmd+K` | Open the command palette |
| `?` | Open the shortcut sheet |
| `Q` | Quick capture a card to any board and list |
| `N` | New card in the focused list |
| `L` | New list on the current board |
| `/` | Focus the card search box |
| `1` / `2` / `3` / `4` | Switch to Board / List / Calendar / Archive view |
| `Ctrl/Cmd+Z` | Undo |
| `Ctrl/Cmd+Shift+Z` or `Ctrl+Y` | Redo |
| `Esc` | Close a modal or menu, or cancel an edit |
| `Enter` | Save a title, or open the focused card |
| `Space` | Pick up or drop a card or list with the keyboard |

Shortcuts do not fire while typing in a field or while a modal is open.

## Plans

| Plan | Price | For |
| --- | --- | --- |
| **Free** | $0 forever | Unlimited local use and projects, every view, templates, custom fields, checklists, attachments, exports, offline, and self-hosted collaboration for up to 10 active users. |
| **Pro** | $39 / year | Advanced individual features: automation, dashboards, timeline and Gantt views, reports, saved views and more as stages land. |
| **Team** | $3 / user / month | Unlimited self-hosted team members and advanced collaboration: live sync, accounts, presence, mentions and notifications, team permissions and shared templates. |
| **Business** | $6 / user / month | Advanced administration, API, webhooks, SSO, audit logs, retention and organisation-wide controls. |
| **Enterprise** | Custom | Central identity, compliance, custom deployment and dedicated support. |

These are proposed launch prices. Rules we hold to: read-only guests should not use a paid seat where practical, licences are checked by one entitlement system, local features never need the internet or account checks, self-hosted data stays fully under the customer's control, and no customer data is deleted or locked when a licence ends.

## Roadmap

Built in stages, one pushed and tested round at a time.

1. **Local core** (done): boards, lists, cards, checklists, comments, attachments, templates, views, filters, backup, offline app.
2. **Local pro, part 1** (done): workspaces, collections, members and roles, priorities, custom fields, card templates, recurring cards, links, subtasks, voting, watching, time tracking, bulk edit, saved filters, My Cards.
3. **Local pro, part 2** (next): automation rules with triggers, conditions, actions and logs; dashboard, timeline and Gantt views; reports; card history.
4. **Team server**: self-hosted server with accounts, live sync, presence, mentions, notifications, permissions and backups. Free for up to 10 active users.
5. **Business**: API, webhooks, SSO, audit logs, retention.
6. **Later**: template and plugin marketplace, integrations (Slack, GitHub, Drive, calendars), report builder, phone apps (late 2027).

No hosted cloud is planned at launch. Self-hosted runs on the customer's own hardware, so it brings no server cost to us.

## Quick start

```bash
npm install
npm run dev
```

- URL: http://localhost:5173
- Port `5173` is strict; Vite fails if it is taken.

The first open seeds one workspace, **My workspace**, with three collections (Product, Studio, Personal), four local members (You as Admin, Mira and Sam as Members, Riley as Observer) and three sample boards: **Product launch**, **Studio ops** and **Reading shelf**. Use **Reset sample data** in the footer or Settings to restore them at any time.

## Production build, install and offline use

```bash
npm run build
npm run preview
```

- `npm run build` runs the TypeScript check and writes the production bundle to `dist/`.
- `npm run preview` serves the build at http://localhost:4173.
- After the first online load, a service worker caches the app shell, styles, scripts, fonts, manifest and icons. Reloads and navigation then work offline.
- The build is an installable web app: the manifest sets the name **Kando**, standalone display, theme colour `#1C231F` and 192, 512 and maskable icons. Use the browser's Install app action.
- The dev server does not register the service worker.

## Tests and checks

```bash
npm run typecheck   # TypeScript, no emit
npm test            # Vitest: 4 files, 70 tests
npm run test:e2e    # Playwright: 15 end-to-end flows
```

- Vitest covers core state operations, moving and reordering, checklists, comments and reactions, labels, members, due dates, filters, views, archive and restore, duplicate and move, undo and redo, Markdown sanitising, CSV export, digest, backup import and merge, migrations, cross-tab sync and IndexedDB save and load. It also covers workspace isolation, roles and read-only rules, collections, custom fields, templates, recurrence, dependency rules, subtask progress, votes and watch, time totals, sort logic, saved filters, search fields, My Cards grouping and board activity.
- Playwright covers the full board, card, drag and edit path, templates, views, filters, covers, attachments, members, archive, undo, command palette, quick capture, inbox, appearance, backup, CSV, cross-tab sync, responsive layouts, and eight local-pro flows from workspace creation to read-only enforcement.
- `npm run screenshots` regenerates every capture. Set `KANDO_URL` to capture another URL.

## Screenshots gallery

Real captures from the running app live in [`screenshots/`](screenshots).

| File | What it shows |
| --- | --- |
| `workspace-home-collections-1440.png` | Workspace home grouped by collections |
| `workspace-switcher-1440.png` | Workspace switcher menu in the header |
| `workspace-settings-1440.png` | Workspace settings: name, description and default background |
| `workspace-members-collections-1440.png` | Workspace members with roles, collections and View as |
| `workspace-collections-viewas-1440.png` | Workspace collections and View as selector |
| `home-1440.png` | Workspace home at 1440 wide |
| `templates-1440.png` | Templates gallery with six ready boards |
| `templates-390.png` | Templates gallery at 390 wide |
| `home-390.png` | Home at 390 wide |
| `empty-home-1440.png` | Empty workspace state |
| `board-1440.png` | Board view at 1440 wide |
| `board-badges-1440.png` | Board with priority, field, link, subtask, vote, watch, repeat and overtime badges |
| `board-badges-390.png` | Board with pro badges at 390 wide |
| `board-768.png` | Board at 768 wide |
| `board-390.png` | Board at 390 wide (lists scroll sideways) |
| `empty-board-1440.png` | Empty board state |
| `filters-1440.png` | Active text and due-date filters with chips and Clear all |
| `saved-filters-1440.png` | Saved filters panel with a saved filter on a board |
| `board-info-1440.png` | Board header info with description and visibility |
| `board-activity-1440.png` | Board activity panel from the board menu |
| `board-wip-collapse-1440.png` | List WIP amber warning and collapsed list with count |
| `board-settings-1440.png` | Board settings: details, labels, members, background |
| `board-settings-permissions-fields-1440.png` | Board settings: visibility and per-board permissions |
| `board-settings-templates-1440.png` | Card templates manager in board settings |
| `custom-fields-manager-1440.png` | Custom field manager in board settings |
| `list-view-1440.png` | List view table with title, list, labels, members, due date |
| `list-bulk-1440.png` | List view with selected rows and bulk action bar |
| `list-view-768.png` | List view at 768 wide |
| `list-view-390.png` | Phone list view |
| `calendar-view-1440.png` | Calendar month grid with cards on due dates |
| `calendar-view-390.png` | Phone calendar view (scrolls inside the calendar) |
| `card-detail-1440.png` | Card modal: title, labels, members, dates, description, checklists |
| `card-detail-390.png` | Full-screen card modal at 390 wide |
| `card-detail-activity-1440.png` | Card modal scrolled to comments and activity |
| `card-pro-1440.png` | Card detail: custom fields, subtasks, linked cards, repeat |
| `card-pro-top-1440.png` | Card detail: priority, votes, watch and custom fields |
| `card-pro-time-1440.png` | Card detail: time estimate, tracked time, running timer and overtime |
| `card-pro-390.png` | Card detail extras at 390 wide |
| `card-cover-attachments-1440.png` | Card detail with uploaded cover, image thumbnail, file attachment and activity |
| `card-cover-front-1440.png` | Card front with image cover, attachment badge and labels |
| `archive-1440.png` | Archive view with an archived list and restore or delete forever |
| `inbox-digest-1440.png` | Inbox and digest panel across boards |
| `my-cards-1440.png` | My Cards grouped by due date with member and board filters |
| `my-cards-390.png` | My Cards at 390 wide |
| `command-palette-1440.png` | Command palette |
| `settings-appearance-1440.png` | Workspace settings: theme, density, backup and restore |
| `drag-card-1440.png` | Card drag state with overlay and highlighted target list |
| `drag-list-1440.png` | List drag state with overlay |
| `search-empty-1440.png` | Search with no matches |

## Data, privacy and limits

- Everything is stored in IndexedDB database `kando-local` (object store `workspace`). Every change saves automatically, and writes are queued so an older save cannot overwrite a newer one.
- Older data migrates automatically to state version 3. Existing boards, labels, members, covers, attachments and settings carry over; old backups import through the same migration.
- Nothing is sent to a server. There are no analytics, accounts or network calls at runtime.
- Roles, permissions, visibility labels and email labels are local labels today. Real sharing, accounts and a team server arrive in the team stage; until then **Public link** is only a label.
- Recurring cards create the next copy only while Kando is open and a due date is ticked done or a card moves to a Done list. No background scheduler runs while the browser is closed.
- Timers run while the card is open in a tab; tracked time is saved when the timer stops.
- Custom fields belong to one board. Moving a card to another board keeps values only for fields with the same id.
- Saved filters belong to one board. Search matches text in titles, descriptions, comments and attachment names; it does not search checklist text or custom field values.
- Attachments and uploaded covers are stored as data URLs in IndexedDB. Each file is capped at 10 MB; total size is limited by the browser's storage quota.
- Clearing site data removes your boards. Export a JSON backup first.
- Single user per device today. Cross-tab sync works between tabs in the same browser profile.
- Offline support and install apply to the production build after the first online load.
- Tested in Chromium. Other modern browsers should work but were not verified.

## Tech stack

- React 19, TypeScript, Vite 8, Tailwind CSS 4
- dnd-kit for drag and drop
- `idb` for IndexedDB
- Fraunces and Manrope variable fonts, bundled locally (no runtime font requests)
- Vitest with fake-indexeddb for logic and storage tests
- Playwright for end-to-end tests and screenshots

## Project layout

```
src/
  App.tsx                 App shell, routing, load/save, history, sync, shortcuts, dialogs
  components/             Home, board views, lists, cards, card modal, dialogs, header
  lib/
    boardState.ts         Pure immutable state functions
    pro.ts                Local-pro mutations (workspaces, roles, fields, templates, bulk ops)
    migration.ts          v1/v2 to v3 workspace migration and normalisation
    storage.ts            IndexedDB wrapper, write queue and migration entry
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
    backgrounds.ts        Board backgrounds and cover presets
    labels.ts             Label palette and styles
    date.ts               Due-date and timestamp formatting
    offline.ts            Service worker registration and shell caching
  index.css               Theme tokens, dark mode, compact density, Markdown styles
public/                   Service worker, manifest, icons, favicon
e2e/                      Playwright flows (kando, features, pro)
scripts/                  Screenshot capture and icon generation
screenshots/              Captured app screenshots
```

See [PRODUCT.md](PRODUCT.md) for design choices and detailed limits.

## License

Private project. All rights reserved.
