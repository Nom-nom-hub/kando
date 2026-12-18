<p align="center">
  <img src="public/favicon.svg" width="76" alt="Kando" />
</p>

<h1 align="center">Kando</h1>

<p align="center"><em>The project management platform you own, not rent.</em></p>

<p align="center">
  <a href="#quick-start"><img src="https://img.shields.io/badge/start-in%20one%20command-D4522D?style=for-the-badge&labelColor=1C231F" alt="Quick start" /></a>
  <a href="SELF-HOSTING.md"><img src="https://img.shields.io/badge/self--host-guide-1C231F?style=for-the-badge" alt="Self-hosting guide" /></a>
  <img src="https://img.shields.io/badge/license-AGPL--3.0-D4522D?style=for-the-badge&labelColor=1C231F" alt="License: AGPL-3.0" />
</p>

<p align="center">
  <img src="https://img.shields.io/badge/server-Go%201.24%20%2B%20SQLite-1C231F?style=for-the-badge&logo=go&logoColor=white" alt="Go 1.24 and SQLite" />
  <img src="https://img.shields.io/badge/web-React%2019%20%2B%20TypeScript-1C231F?style=for-the-badge&logo=react&logoColor=61DAFB" alt="React 19 and TypeScript" />
  <img src="https://img.shields.io/badge/offline-first%20PWA-2F6B4F?style=for-the-badge" alt="Offline-first PWA" />
  <img src="https://img.shields.io/badge/AI%20agents-MCP%20ready-2F6B4F?style=for-the-badge" alt="MCP ready" />
</p>

<p align="center">
  <img src="screenshots/board-badges-1440.png" width="100%" alt="Kando board with priorities, labels, custom fields, checklists, links and time badges" />
</p>

Kando is a calm, local-first workspace for teams who want boards as good as anything they rent, without handing over their data. Use it in your browser with no account. Self-host it for your team on one small server. Run it on a laptop with no internet at all.

One Go binary embeds the whole app and its SQLite database. Every view, card tool, automation, report and agent hook is included. No telemetry, no CDN fonts, no external database, no per-seat math.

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

| Workspace home | Board, List and views |
| --- | --- |
| ![Workspace home](screenshots/home-1440.png) | ![Board view](screenshots/board-1440.png) |
| **Inbox** | **Planner** |
| ![Inbox](screenshots/inbox-page-1440.png) | ![Planner](screenshots/planner-1440.png) |
| **Automation builder** | **Dashboard** |
| ![Automation builder](screenshots/automation-builder-1440.png) | ![Dashboard](screenshots/dashboard-1440.png) |
| **Timeline** | **Reports** |
| ![Timeline](screenshots/timeline-1440.png) | ![Reports](screenshots/reports-1440.png) |
| **Card detail** | **Trello import** |
| ![Card detail](screenshots/card-pro-1440.png) | ![Trello import](screenshots/trello-import-1440.png) |
| **Team admin** | **Admin updates** |
| ![Team admin](screenshots/team-admin-1440.png) | ![Admin updates](screenshots/admin-updates-1440.png) |
| **Phone home** | **Phone card detail** |
| ![Phone home](screenshots/home-390.png) | ![Phone card detail](screenshots/card-detail-390.png) |

More real captures live in [`screenshots/`](screenshots), and `npm run screenshots` regenerates them.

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
- **Updates:** a notice appears for Admins with **What's new**, **Update now** and **Later**. An update takes a safety backup first, verifies the checksum, swaps the binary and rolls back on any failure.
- **No lock-in:** **Bring boards from this browser** copies local boards to the team workspace; JSON and CSV export are always there.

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
| [PRODUCT.md](PRODUCT.md) | Product notes: everything included, limits and out of scope |
| [RELEASE_NOTES.md](RELEASE_NOTES.md) | What ships in each release |
| [STAGE6-REAL-RUN.md](STAGE6-REAL-RUN.md) | Real run of the release binaries, wizard and installer |
| [STAGE5-REAL-RUN.md](STAGE5-REAL-RUN.md) | Real run of hosted sign-up, billing and the owner console |

## What's next

- A real Windows desktop app with its own window, tray icon and Start menu entry.
- **Learn Kando**, a built-in illustrated guide with short animated lessons.
- The public open-source release under AGPL-3.0, plus the hosted cloud.
- Integrations: webhooks and API keys, a calendar feed, Slack, GitHub, email-to-board and Zapier or Make.

## License

Kando is licensed under the GNU Affero General Public License v3.0. The full license text lands in `LICENSE` with the public release. You can use it, self-host it and change it freely. If you host a modified Kando for others, you share your changes under the same license.

<p align="center"><sub>Own your work. Made with care for teams who would rather build than rent.</sub></p>
