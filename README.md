<p align="center">
  <img src="public/favicon.svg" width="76" alt="Kando" />
</p>

<h1 align="center">Kando</h1>

<p align="center"><em>The project management platform you own, not rent.</em></p>

<p align="center">
  <a href="#quick-start"><img src="https://img.shields.io/badge/start-in%20one%20command-D4522D?style=for-the-badge&labelColor=1C231F" alt="Quick start" /></a>
  <a href="SELF-HOSTING.md"><img src="https://img.shields.io/badge/self--host-guide-1C231F?style=for-the-badge" alt="Self-hosting guide" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-D4522D?style=for-the-badge&labelColor=1C231F" alt="License: AGPL-3.0" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/server-Go%201.24%20%2B%20SQLite-1C231F?style=for-the-badge&logo=go&logoColor=white" alt="Go 1.24 and SQLite" />
  <img src="https://img.shields.io/badge/web-React%2019%20%2B%20TypeScript-1C231F?style=for-the-badge&logo=react&logoColor=61DAFB" alt="React 19 and TypeScript" />
  <img src="https://img.shields.io/badge/offline-first%20PWA-2F6B4F?style=for-the-badge" alt="Offline-first PWA" />
  <img src="https://img.shields.io/badge/AI%20agents-MCP%20ready-2F6B4F?style=for-the-badge" alt="MCP ready" />
</p>

Kando is a calm, local-first workspace for teams who want boards as good as anything they rent, without handing over their data. Use it in your browser with no account. Self-host it for your team on one small server. Run it on a laptop with no internet at all.

One Go binary embeds the whole app and its SQLite database. Every view, card tool, automation, report and agent hook is included. No telemetry, no CDN fonts, no external database, no per-seat math.

A built-in **Learn Kando** guide at `#/learn` teaches the app with 28 short lessons, real screenshots and short looping clips, live search and **Try it** buttons that open the real screen.

---

## Why teams choose Kando

| | |
| --- | --- |
| **You own the data** | Local mode lives in your browser. Team mode is a single SQLite file on your server, with plain JSON backups and CSV exports. Leaving is as easy as arriving. |
| **One flat price** | Team is **$30 a month for the whole workspace**, unlimited people, every feature. Pro is **$39 a year** for one person. Local use and self-hosting are free, with no user limit. |
| **All of it is included** | Six views, automation, custom fields, templates, recurring cards, dependencies, time tracking, reports, history, themes. Nothing is parked behind a higher tier. |
| **Your AI tools can work in it** | `kando mcp` is a built-in MCP server for Claude Code, Codex, Cursor and Freebuff. Twelve tools, scoped workspace tokens, server-enforced permissions. |
| **Switch in minutes** | One-click Trello import from a board export JSON file: lists, cards, labels, members, checklists, comments, links, covers and due dates. |
| **Own the whole stack** | One binary, one data folder, five OS targets, one-command installers, guided LAN and remote access, built-in updates with rollback. |

---

## A look inside

<p align="center">
  <img src="screenshots/readme/board.png" alt="Kando board view: Inbox, Planner and a board with Backlog, In progress and Ready to ship lists" width="100%" />
</p>

<p align="center"><sub><strong>One calm workspace.</strong> Boards, Inbox and Planner sit side by side and keep their width.</sub></p>

<table>
  <tr>
    <td width="33%" align="center" valign="top">
      <img src="screenshots/readme/home.png" alt="Kando workspace home with board cards" width="100%" /><br />
      <sub><strong>Home</strong><br />Your boards, collections and workspace pulse.</sub>
    </td>
    <td width="33%" align="center" valign="top">
      <img src="screenshots/readme/inbox.png" alt="Kando Inbox with assigned cards, overdue and due soon" width="100%" /><br />
      <sub><strong>Inbox</strong><br />Assigned cards, overdue work, mentions and quick capture.</sub>
    </td>
    <td width="33%" align="center" valign="top">
      <img src="screenshots/readme/planner.png" alt="Kando Planner week view" width="100%" /><br />
      <sub><strong>Planner</strong><br />Every due card across your boards in one week view.</sub>
    </td>
  </tr>
  <tr>
    <td width="33%" align="center" valign="top">
      <img src="screenshots/readme/card-detail.png" alt="Kando card detail with labels, members, dates, cover and priority" width="100%" /><br />
      <sub><strong>Card detail</strong><br />Labels, members, dates, covers, checklists, comments and history.</sub>
    </td>
    <td width="33%" align="center" valign="top">
      <img src="screenshots/readme/automation-builder.png" alt="Kando automation builder with a condition and two actions" width="100%" /><br />
      <sub><strong>Automation builder</strong><br />Plain sentences: when this happens, if these match, then do this.</sub>
    </td>
    <td width="33%" align="center" valign="top">
      <img src="screenshots/readme/dashboard.png" alt="Kando board dashboard with totals, workload and cards per list" width="100%" /><br />
      <sub><strong>Dashboard</strong><br />Totals, workload, completion and cards per list at a glance.</sub>
    </td>
  </tr>
  <tr>
    <td width="33%" align="center" valign="top">
      <img src="screenshots/readme/timeline.png" alt="Kando timeline with dated cards and blocking links" width="100%" /><br />
      <sub><strong>Timeline</strong><br />A Gantt view with a Today marker and blocking links.</sub>
    </td>
    <td width="33%" align="center" valign="top">
      <img src="screenshots/readme/reports.png" alt="Kando workspace Reports with trends, completion and tracked time" width="100%" /><br />
      <sub><strong>Reports</strong><br />Completion trends, cycle time, workload and tracked time, with CSV export.</sub>
    </td>
    <td width="33%" align="center" valign="top">
      <img src="screenshots/readme/trello-import.png" alt="Kando Trello import preview with counts and options" width="100%" /><br />
      <sub><strong>Trello import</strong><br />Preview a Trello board export, choose what to carry, undo in one step.</sub>
    </td>
  </tr>
  <tr>
    <td width="33%" align="center" valign="top">
      <img src="screenshots/readme/team-admin.png" alt="Kando team admin with active users, members and roles" width="100%" /><br />
      <sub><strong>Team admin</strong><br />Members, roles, invites, access, plans and backups in one place.</sub>
    </td>
    <td width="33%" align="center" valign="top">
      <img src="screenshots/readme/admin-updates.png" alt="Kando Admin Updates panel with current version and available release" width="100%" /><br />
      <sub><strong>Admin updates</strong><br />Check the update feed, read what's new and install on click.</sub>
    </td>
    <td width="33%" align="center" valign="top">
      <img src="screenshots/readme/learn-guide.png" alt="Learn Kando guide with searchable lessons" width="100%" /><br />
      <sub><strong>Learn Kando</strong><br />28 short lessons with real media and Try it buttons.</sub>
    </td>
  </tr>
</table>

<p align="center"><strong>On your phone, too</strong></p>

<table>
  <tr>
    <td width="33%" align="center" valign="top">
      <img src="screenshots/readme/phone-home.png" alt="Kando phone home" width="72%" /><br />
      <sub><strong>Home</strong></sub>
    </td>
    <td width="33%" align="center" valign="top">
      <img src="screenshots/readme/phone-board.png" alt="Kando phone board with one list at a time" width="72%" /><br />
      <sub><strong>Board</strong><br />One full-width list at a time.</sub>
    </td>
    <td width="33%" align="center" valign="top">
      <img src="screenshots/readme/phone-card-detail.png" alt="Kando phone card detail, full screen" width="72%" /><br />
      <sub><strong>Card detail</strong><br />Full-screen card editing with large touch targets.</sub>
    </td>
  </tr>
</table>

---

## Everything in the box

<details open>
<summary><strong>Boards, lists and cards</strong></summary>

- Boards with 15 background themes, colored list panels, image, color and gradient covers.
- Cards with Markdown descriptions, labels, members, start and due dates, priority, covers and front badges for checklists, comments, attachments and description.
- Drag cards and lists with a mouse or touch, plus keyboard moves and keyboard drag.
- List tools: rename, duplicate, color, collapse, one-time sort, move, archive, delete, WIP limits and descriptions.
- Card tools: inline add, duplicate, move to another board, archive, delete, bulk edit with undo.
- Custom fields: text, number, date, dropdown and checkbox, filterable and shown in List view.
- Card templates, recurring cards (daily, weekdays, weekly, monthly), voting, watching and card links (related, blocking, blocked by).
- Subtasks as real child cards with progress bars.
- Checklists, attachments up to 10 MB, inline image and audio and video playback, voice notes, and previews for Loom, YouTube and Vimeo links.
- Comments with edit, delete and six emoji reactions; card activity log and version history with restore.
- Time tracking with estimates, a start and stop timer, manual minutes and an overtime badge.

</details>

<details open>
<summary><strong>Views, filters and navigation</strong></summary>

- **Board**, **List**, **Calendar**, **Dashboard**, **Timeline** (Gantt with Month and Quarter zoom, Today marker and blocking arrows) and **Archive** views, saved per board.
- Filters for text, labels, members, due date, priority and custom fields, with removable chips, Clear all and saved filters.
- Search across a board or the whole workspace that jumps to the card and highlights the match.
- **My Cards** grouped by Overdue, Today, Next 7 days, Later and No date.
- **Inbox** with assigned cards, mentions, overdue, due soon, recent activity, quick capture and filter chips.
- **Planner** week view across active boards.
- Resizable **Inbox**, **Planner** and **Board** panes side by side on wide screens, with drag to resize, drag to close and double-click to reset.
- Workspace menu, board switcher with search and keyboard navigation, quick capture on `Q`, command palette on `Ctrl/Cmd+K`, shortcut sheet on `?`.

</details>

<details open>
<summary><strong>Automation, reports and history</strong></summary>

- Per-board automation builder in plain sentences: **When** a trigger happens, **If** conditions match, **Then** run actions in order, with a live preview.
- Triggers include card created, moved, label added or removed, assigned, priority changed, custom field changed, checklist complete, comment posted, due date set or reached and a scheduled time while Kando is open.
- Actions include move, label, assign, priority, due date, comment, checklist, archive, duplicate, create card, watch and vote.
- Six one-click templates, a run log, enable and disable, duplicate, rule export and import as JSON, and safety caps.
- Workspace **Reports**: completion trends, overdue cards, workload and tracked time per member, board totals, cycle and lead time, burndown, CSV export and print or PDF.
- Workspace **Activity** across every board, with board and member filters.

</details>

<details open>
<summary><strong>Trello import</strong></summary>

- Import from a Trello board export JSON file, fully offline: preview counts, choose what to carry over, watch progress on big boards, undo the whole import in one step.
- Lists, cards, labels, members, checklists, comments, link attachments, covers, due dates and descriptions come across. Imported boards get a small **Imported from Trello** marker.

</details>

<details open>
<summary><strong>Personalize</strong></summary>

- Light, dark and system themes, plus custom themes on Pro.
- Comfortable and compact density.
- Warm, original design system with locally bundled Fraunces and Manrope fonts.
- Full mobile layout from 360 px: one list at a time with list tabs, bottom bar, filter sheet, full-screen card detail and 44 px touch targets.
- Installable PWA that keeps working offline after the first load.

</details>

<details open>
<summary><strong>Learn Kando</strong></summary>

- Built-in guide at `#/learn` with 28 short lessons in four sections: Start here, Organise, Views and Power features.
- Every lesson has plain copy, a practical tip, a real screenshot or short muted looping clip from the current build, and a **Try it** button that opens the real screen.
- Live search, a sticky section index on desktop, stacked cards with section chips on phones, and entry from Home, the workspace menu, the avatar menu, the command palette or `#/learn`. Works signed in and in local mode with no account.

</details>

---

## Three ways to run it

| Mode | Best for | Where data lives | Needs a server |
| --- | --- | --- | --- |
| **Local** | One person, on one device | Your browser, IndexedDB | No |
| **Self-hosted team** | Any team on its own hardware or VPS, free with no user limit | Your server, one SQLite file | Yes, any small box |
| **Hosted cloud** *(launching soon)* | Teams that want zero setup | Our managed servers | No |

### Quick start

Run Kando on your own server with one command. No build tools, no account, no cloud.

```powershell
# Windows PowerShell (no Administrator rights needed)
irm https://raw.githubusercontent.com/Nom-nom-hub/kando/main/scripts/install.ps1 | iex
```

```bash
# Linux and macOS
curl -fsSL https://raw.githubusercontent.com/Nom-nom-hub/kando/main/scripts/install.sh | bash
```

The first-run wizard creates the Admin account, names the server, picks open or invite-only sign-up, and shows the address to share, including a QR code for phones on your Wi-Fi. The installer downloads the right release for your OS, checks its SHA-256 checksum, installs Kando and starts it on port 8080.

Prefer a file? Download the zip or tar.gz for Windows, Linux (x64 or ARM) or macOS (Intel or Apple silicon) from the Releases page and follow the steps in **[SELF-HOSTING.md](SELF-HOSTING.md)**. It covers LAN and remote access, HTTPS with Caddy or nginx, backups and troubleshooting.

### Build from source (developers)

```bash
npm install
npm run dev
```

Open http://localhost:5173. Kando seeds a sample workspace with three boards so you can try everything at once. Use **Reset sample data** in Settings to restore it any time.

Production build and offline use:

```bash
npm run build
npm run preview
```

Open http://localhost:4173 and install it as an app from the browser.

Build the server binary from source:

```bash
npm install
npm run build
npm run sync:web
cd server && go build -o kando .
./kando serve
```

---

## Plans

| | Free | Pro | Team |
| --- | --- | --- | --- |
| **Price** | $0 | **$39 / year**, one person | **$30 / month**, whole workspace |
| **Who it covers** | Local use with no limits. Self-hosted with no user limit. Hosted up to 3 active users. | One person, everywhere they work | Unlimited active users, hosted or self-hosted |
| **Features** | All views, basic automation, custom fields, Trello import, guests read-only for free | Everything in Free plus advanced automation, time tracking, dependencies, workload, portfolios, saved filters, advanced export and custom themes | Everything in Pro for every member |

Free self-hosting has no user limit. Guests are free and read-only. Downgrades and expiry never lock or delete data: boards stay readable and exportable.

---

## AI agents work here

Kando ships its own MCP server for any agent that speaks the Model Context Protocol:

```jsonc
{
  "mcpServers": {
    "kando": {
      "command": "kando",
      "args": ["mcp"],
      "env": {
        "KANDO_URL": "http://localhost:8080",
        "KANDO_TOKEN": "kando_pat_..."
      }
    }
  }
}
```

Create a workspace token in **Settings → AI access tokens**, then let your agent list boards, search cards, create and update cards, move them, complete them, add comments and checklists, and read inbox and due dates. Tokens stay scoped to one workspace, act as your role, track last use, can be revoked at once and are rate limited.

Copy-paste setups for Claude Code, Codex, Cursor and Freebuff, plus the twelve tools: **[docs/mcp.md](docs/mcp.md)**.

---

## For teams

- **Self-hosted server:** one Go binary, SQLite, live sync over SSE with a poll fallback, offline queue with per-card conflict protection.
- **Accounts and roles:** Admin, Member, Observer and Guest, enforced on every request; per-board visibility and role overrides.
- **Live presence:** see who is viewing a board.
- **@mentions:** a notification bell, unread count and a mention inbox.
- **Admin:** members, one-time invite links, server settings, sign-up switch, **Access** panel with LAN addresses and self-made QR codes, guided Tailscale and own-domain HTTPS setup, backups and updates.
- **Backups:** automatic daily backups with seven kept, download and restore with a safety copy, attachments included, plus `kando backup` and `kando restore` on the CLI.
- **Updates:** a notice appears for Admins with **What's new**, **Update now** and **Later**. An update takes a safety backup first, verifies the checksum, swaps the binary and rolls back on any failure. In **Admin → Updates**, the **Check for updates** toggle is on by default; switch it off and Kando makes no update checks and shows no update banner or notice for anyone.
- **No lock-in:** **Bring boards from this browser** copies local boards to the team workspace; JSON and CSV export are always there.

### Updates for self-hosted servers

Self-hosted Kando checks the public update feed shortly after start and every 6 hours. Only an Admin sees update controls, and Kando installs an update only when the Admin clicks **Update now** and confirms.

- **Admin toggle:** **Admin → Updates → Check for updates** is on by default. Switch it off to stop all checks and hide every update notice for everyone; switch it on to resume. The setting is saved in the data folder.
- **Turn checks off on the server:** set `KANDO_UPDATE_FEED=off`. Kando makes no update checks, shows no update banner or notice, and the Admin toggle stays off. Remove the setting or set a feed URL, then restart Kando.
- **Use your own feed:** set `KANDO_UPDATE_FEED` to any `http://` or `https://` URL that serves the same JSON format from your fork or release site. The default is `https://nom-nom-hub.github.io/kando-landing/updates.json`.

A custom feed JSON document needs:

- Top level: `schemaVersion` (`1`) and `releases` (a list, newest first).
- Each release: `version` (semver), `date` (ISO date), `title`, `summary`, `changes` and `downloads`; `migrations` (list of strings) is optional.
- `changes`: a list of plain sentences, or grouped `{ "heading", "items" }` sections.
- `downloads`: entries for `windows-amd64`, `linux-amd64`, `darwin-arm64` and `darwin-amd64`, each with `url` (`http` or `https`), `sha256` (64 hex characters) and `size` (bytes).

See [`docs/updates.json`](docs/updates.json) for a full sample and **[SELF-HOSTING.md](SELF-HOSTING.md#updates)** for the update flow and rollback details.

## For operators

The same server has a hosted mode for running many customer workspaces on one box: sign-up with email verification, open, waitlist or closed modes, the Free, Pro and Team plans, Stripe checkout and portal plus a built-in test provider, an email layer with SMTP or a console outbox, per-workspace backups and an owner console for workspaces, the waiting list, license keys and email. Hosted mode runs in the same binary with `KANDO_MODE=hosted`. See [STAGE5-REAL-RUN.md](STAGE5-REAL-RUN.md) for the full real run.

---

## Under the hood

| Layer | Choice |
| --- | --- |
| Web app | React 19, TypeScript, Vite 8, Tailwind CSS 4 |
| Drag and drop | dnd-kit |
| Local storage | IndexedDB via `idb`, service worker shell cache, `BroadcastChannel` cross-tab sync |
| Server | Go 1.24, `modernc.org/sqlite` (pure Go, no CGO), bcrypt, Ed25519 license keys |
| Fonts | Fraunces and Manrope, bundled locally with `@fontsource-variable` |
| Tests | Vitest with fake-indexeddb, Playwright for browser flows, Go tests for the server, real-run scripts for hosted and self-hosted |

```text
src/                 React app: shell, board views, card modal, inbox, planner, admin, MCP token screen
  lib/               Pure logic: board state, automation, reports, timeline, Trello import, storage, roles
server/              Go team server: API, auth, sync, billing, email, updates, MCP, embedded web app
  internal/          server, licensing, updater, store packages
scripts/             install.ps1, install.sh, start-kando.cmd, real-run and screenshot scripts
docs/mcp.md          Agent setup guide
SELF-HOSTING.md      Plain-language self-hosting guide
screenshots/         Real captures of every screen at desktop, tablet and phone widths
e2e/                 Playwright flows
```

### Checks

```bash
npm run typecheck            # TypeScript
npm test                     # Vitest unit tests
npm run test:e2e             # Playwright browser flows
cd server && go test ./...   # Go server tests
```

---

## Documentation

| Document | What it covers |
| --- | --- |
| [SELF-HOSTING.md](SELF-HOSTING.md) | Install, first-run wizard, LAN and remote access, HTTPS, backups, upgrades, license keys |
| [docs/mcp.md](docs/mcp.md) | Agent tokens and copy-paste MCP setups |
| [docs/desktop.md](docs/desktop.md) | Windows desktop app: data folder, tray, updates, SmartScreen, code signing |
| [PRODUCT.md](PRODUCT.md) | Product notes: everything included, limits and out of scope |
| [RELEASE_NOTES.md](RELEASE_NOTES.md) | What ships in each release |
| [STAGE6-REAL-RUN.md](STAGE6-REAL-RUN.md) | Real run of the release binaries, wizard and installer |
| [STAGE5-REAL-RUN.md](STAGE5-REAL-RUN.md) | Real run of hosted sign-up, billing and the owner console |

## What's next

- The public open-source release under AGPL-3.0, plus the hosted cloud.
- Integrations: webhooks and API keys, a calendar feed, Slack, GitHub, email-to-board and Zapier or Make.

## License

Kando is licensed under the [GNU Affero General Public License v3.0](LICENSE). You can use it, self-host it and change it freely. If you host a modified Kando for others, you share your changes under the same license.

<p align="center"><sub>Own your work. Made with care for teams that would rather build than rent.</sub></p>
