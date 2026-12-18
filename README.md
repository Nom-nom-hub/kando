# Kando

Kando is a calm, local-first project workspace. Local mode runs entirely in your browser with no account and no server. It is a board app with multiple workspaces, collections, member roles, custom fields, card templates, recurring cards, links, subtasks, time tracking, per-board automation, dashboards, a timeline view, workspace reports, card history, workspace activity, and easy import from a Trello board export JSON file. Local mode has no cloud service, no AI and no paid APIs; your data lives in IndexedDB on this device.

Stage 4 adds an optional **self-hosted team server** in [`server/`](server) for small teams (5 to 15 people) on their own computer, office network or VPS. It is one Go binary with SQLite and serves the same web app. Team mode adds local accounts, server-enforced roles and board visibility, live sync, offline caching, presence, @mention notifications, an admin area, backups and restore, local-to-server migration, and offline-verified license keys. There is no cloud service of ours, no telemetry, and no internet connection is needed.

Stage 5 adds **hosted mode** to the same server (`KANDO_MODE=hosted`): many separate customer workspaces on one server, public hosted sign-up with email verification and a waiting list, the plan table (Free, Pro, Team), a billing layer with Stripe and a built-in test provider, production license-seed handling, an email layer with SMTP or console + outbox, a public pricing page, a Plan & billing page, and an owner console. No hosting, live keys, charges or emails are switched on yet; see [Hosted mode](#hosted-mode).

Stage 6 closes the self-hosted setup gap. A release workflow (`.github/workflows/release.yml`) builds ready-to-run files for Windows, Linux and macOS on a version tag, with one-command install scripts and release notes. A first-run setup wizard walks the first Admin through the admin account, server name, sign-up mode and share address (with the local network address and Copy buttons), then shows a checklist. **Admin → Get your team in** holds one-time invite links, open/close sign-up and the plain free-plan note. The full guide is in [SELF-HOSTING.md](SELF-HOSTING.md); the real run is in [STAGE6-REAL-RUN.md](STAGE6-REAL-RUN.md).

Stage 7 makes the team server easy to reach from other devices. **Admin → Access** has an **Access from other devices** panel with the actual listening port, labelled private LAN addresses first, Copy buttons and a server-made QR code for every reachable address (no external QR service, no internet needed). It shows a clear warning and restart command when the server is bound to localhost only. The **Remote access** section is off by default and gives guided, checkable steps for two explicit admin choices: **Tailscale** (private, recommended, no router ports, with `tailscale serve` / `tailscale cert` HTTPS) and an **own domain with HTTPS** (DNS, router forward, copyable Caddy and nginx examples with WebSocket and live-update support, `KANDO_BASE_URL`, security warnings). Kando never opens ports, uses UPnP, or enables remote access by itself.

The next stage adds **`kando mcp`**, a stdio MCP server for AI agents such as Claude Code, Codex, Cursor and Freebuff. Users create a workspace personal access token in **Settings → AI access tokens**, then connect their AI tool to a running Kando server. Tokens act as the token's user with their current role, stay scoped to one workspace, track last use, and can be revoked at once. Twelve tools cover workspaces, boards, search, cards, comments, checklists, inbox and due dates; viewer tokens can read but cannot write, private boards and other users' inboxes stay hidden, and there are no destructive tools. The server enforces roles, board permissions and plan rules on every call and rate-limits each token. See [docs/mcp.md](docs/mcp.md).

Stage 9 adds **in-app updates** for the self-hosted server Admin. Kando checks a public JSON update feed (`KANDO_UPDATE_FEED`, with a published default) shortly after start and every 6 hours with a plain GET and no telemetry, and shows the Admin a small **Kando 1.2.2 is available** banner with **What's new**, **Update now** and **Later**. **What's new** lists the version, date, title, summary and change list; **Later** hides that version for that Admin until a newer one appears. **Admin → Updates** shows the current version, last checked time, **Check for updates**, the feed URL and the history of applied updates. A failed result is not shown as current once that version is installed or a newer release is found by **Check for updates**; the entry stays in history. If a stored archive URL returns 404 or 410, the server re-fetches the feed once and retries the same version with fresh sha256 and size checks before recording a failure. **Try again** in the update dialog opens the confirm box again. Only after the Admin confirms does the server take a fresh safety backup (`kando backup --label pre-update`), download the archive for this platform, verify its sha256, extract it to a staging folder next to the binary, run the staged `version` check and any listed migration steps, swap the binary (keeping `.rollback`), restart on the same port and data folder, and confirm the new version is serving over `/api/health`. Any failure rolls back to the old binary and restores the old version with the data untouched. Hosted mode keeps its operator-managed updates and hides these controls.

Stage 8 upgrades the board experience. Boards have 15 background themes (12 gradients and 3 textures), colored translucent list panels with an 8-color list palette, image, color and video-link covers, and card fronts with label pills, due-state pills, member avatars and small count badges for comments, attachments, checklists and description. The toolbar has member avatars, **Share** (opens the existing invite flow), a single **Create** button, star, filter, visibility and board menu. A real navigation sidebar adds **Inbox**, **Planner**, boards and a local-first note; phones get a fixed bottom bar (**Inbox / Planner / Board / Switch boards**) with bottom padding so the last **Add a card** stays clear. Inline quick add, list header actions (count, quick add, collapse with persistence, set color, sort, move, archive), hover quick card actions, Undo for card/list moves and archive/delete, member/label/due filters, `/` and `Ctrl/Cmd+K` card search, copy or move a card to another board, new keyboard shortcuts and guiding empty states make the board feel smooth. **Inbox** groups cards assigned to you, watching/mentions, overdue, due soon and recent activity, with private quick capture. **Planner** adds a week view across active workspace boards. Audio and video attachments play inline in card detail; audio clips play from the card front one at a time; Loom, YouTube, Vimeo and direct video links get a stored preview cover when added (plain-link fallback when offline); and a simple browser voice-note recorder saves as an attachment. No third-party trackers or uploads are added: files stay in local storage or on your own team server.

Sprint **card move + UX/readability polish** makes card drag across lists work from the card body with a mouse and from the grip on touch. A card drops once, keeps its order, persists after reload, and syncs through the team server. Undo stays clickable in the inline status chip, the card and list menus, and the top bar. The type scale is raised across every page (15–16px body text, card titles at 15–16px, nothing important under 13px). Contrast is audited in light and dark themes, including colored list panels, covers, buttons, badges and avatars, and the Dashboard **Cards per list** title stays inside its panel in normal flow at every width. Workspace home has a compact header, a slim Workspace pulse strip and side-by-side collection columns with an empty-collection hint, so Recently viewed boards and Your boards stay above the fold at 1440x900 and 1280x800. Inbox has quick capture at the top, filter chips with counts, compact collapsible two-column sections, Show more, and one-line board · list · due · priority meta. One persistent app shell (a 68px top bar) runs across Home, Board, Inbox, Planner, My cards, Calendar, Dashboard, Reports, Activity and settings; the top bar follows the theme (warm light in light mode, dark in dark mode), and board title and board tools live inside that shell. Bottom toasts are replaced by a quiet inline status chip at the right of the top bar (**Moved to Done · Undo**, **Card added**, **Deleted · Undo**) that fades after about 4 seconds and never covers cards or the Add a card row. Errors that need a decision show as an inline banner at the top of the pane.

Stage 11 fixes **collection board cards** so the favourite star, open button and board menu sit in fixed side-by-side slots with a gap and never overlap the title, badges or each other on narrow columns and phones. The **status chip** now overlays a fixed slot in the top bar, truncates its message while **Undo** stays visible inside the viewport, and causes zero layout shift when it appears, changes text or fades. It also adds the **Owner Pro unlock** for self-hosted servers (`KANDO_OWNER_PRO=1`): the whole single self-hosted workspace is treated as licensed Team with all Pro/Team features and unlimited active users, without billing. It is off by default, ignored in hosted mode, and labelled **Team (owner)** in Plan & billing and Admin.

Stage 12 **removes the desktop left navigation sidebar**. The Board workspace (Inbox, Planner and Board panes) and the Boards home view now use the full width under the top bar, with no collapsed rail. A compact **Workspace menu** in the top bar holds **Boards**, **Inbox**, **Planner**, **My cards**, **Reports**, **Activity**, **Archive**, **Workspace settings** and workspace switching, each with a tooltip and accessible name. Existing top bar icons stay for Inbox digest, Planner, Reports, Activity and My cards. The resizable panes now appear at **1024px and wider**; below 1024px the secondary bar tabs and the phone bottom bar work as before.

Stage 13 adds a dedicated **board switcher** in the top bar, separate from the Workspace menu and visible on every view and on phones. Its button shows the current board name (or **Boards** on home). The panel focuses a search field that filters by title and description, shows **Recent boards** first (most recent first), then **Starred**, then a scrollable **All boards** list, highlights the current board, supports ArrowUp/ArrowDown/Enter/Escape and click-outside, and has an **All boards** link to Boards home. The footer now shows the real app version (for example **Kando · v1.2.2**) and the **Reset sample data** link is removed from the normal app footer; it stays in Settings and in demo builds (`VITE_KANDO_DEMO=1`). Dragging a pane divider deep into its neighbour past a clear snap threshold closes that pane like a drawer; a hint appears before release, the closed state is shown, the pane reopens from its pane toggle button (or the phone bottom bar), and saved widths stay sane.

Stage 14 is a **full mobile redesign** for phones from 360 to 430 CSS px. Every page keeps its main content under a compact 64px top bar (logo/home, board switcher, **Search cards**, and **Workspace menu**) and above a safe-area bottom bar. Filters, search, sort, view toggles and segmented controls collapse into one **Filter** (or **Search**) button with an active-count badge that opens a bottom sheet with **Reset** and **Apply**; active filters show as removable chips in one scrollable row. Boards home becomes a single column of thumb-sized cards with several boards visible on the first screen. Board view shows one full-width list at a time with a scrollable list-tab row, readable touch cards, visible card quick actions and bottom padding so the last card clears the bottom bar. Inbox, My cards, Planner, Calendar, Dashboard, Reports, Activity, Archive and Settings use readable rows (13px minimum on phones), fit the width with no horizontal page scroll, and give controls 44px touch targets. Card detail and dialogs open full-screen with a scrollable body, sticky bottom action bar, inline media and an easy close button; secondary card actions sit in an overflow menu. Team mode reaches Admin and Sign out from Settings on phones so the top bar stays a single row.

Stage 10 adds **resizable side-by-side Inbox, Planner and Board panes** to the board workspace. On screens 1024px and wider, the board route shows a compact Inbox pane, a compact Planner pane (the current week) and the main Board pane together, each with its own scroll and header. A slim secondary bar under the top bar holds a segmented Inbox / Planner / Board control: each button shows its open state and toggles that pane. Drag the dividers between panes to resize them (minimum and maximum widths, no text selection, `col-resize` cursor, arrow keys on a focused divider, double-click to reset). Open panes and widths are saved per device in `localStorage` and restored on reload. Opening and closing panes animates the grid tracks and fades/slides pane content over 240ms with `cubic-bezier(0.16, 1, 0.3, 1)`; the Board pane reflows smoothly while a divider moves; toggle buttons have a small spring press; and `prefers-reduced-motion` removes the motion. Clicking a pane makes it active with a smooth accent transition. Below 1024px the panes become full views via the secondary bar tabs on tablets and the existing bottom bar on phones, with no sideways overflow. Keyboard shortcuts `Alt+1`, `Alt+2` and `Alt+3` toggle the Inbox, Planner and Board panes and are listed in the shortcut sheet.

## Quick start

```bash
npm install
npm run dev
```

- Start command: `npm run dev`
- URL: http://localhost:5173
- Port: `5173` (strict; Vite fails if the port is taken)

The first open seeds one workspace, **My workspace**, with three collections (Product, Studio, Personal) and four local members: You (Admin), Mira (Member), Sam (Member), and Riley (Observer). The three sample boards are **Product launch**, **Studio ops**, and **Reading shelf**. Use **Reset sample data** in Settings to restore them at any time. Demo builds (`VITE_KANDO_DEMO=1`) also show the reset shortcut in the footer.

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

### Install and start (no build needed)

Use a release file when you do not want to build from source. A step-by-step guide for non-developers is in [SELF-HOSTING.md](SELF-HOSTING.md). One command downloads the right file for your computer, checks its SHA-256 checksum, installs it and starts the server (internet is needed once for the download):

```powershell
# Windows PowerShell (no Administrator rights needed)
irm https://raw.githubusercontent.com/Nom-nom-hub/kando/main/scripts/install.ps1 | iex
```

```bash
# Linux and macOS
curl -fsSL https://raw.githubusercontent.com/Nom-nom-hub/kando/main/scripts/install.sh | bash
```

- Defaults: the Windows script installs `kando.exe` and your data in `%LOCALAPPDATA%\Kando`; the Linux/macOS script installs `kando` and your data in `~/.local/share/kando`. Both start the server on port `8080`.
- Options: `KANDO_VERSION=v1.2.2`, `KANDO_INSTALL_DIR`, `KANDO_DATA_DIR`, `PORT`, `KANDO_NO_START=1` on Linux/macOS; `-Version`, `-InstallDir`, `-DataDir`, `-Port`, `-NoStart` on Windows. `KANDO_GITHUB_TOKEN` makes the scripts work with a private repository.
- Or download a file from the Releases page and start it yourself: `kando-<version>-windows-amd64.zip` (unzip and double-click `start-kando.cmd`), or `kando-<version>-linux-amd64.tar.gz`, `kando-<version>-linux-arm64.tar.gz`, `kando-<version>-macos-amd64.tar.gz`, `kando-<version>-macos-arm64.tar.gz` (unpack, then `./kando serve`). Each release also has `SHA256SUMS.txt`.
- **Private repository:** the one-line links and release downloads need the repository to be public. While it is private, use a GitHub token with `KANDO_GITHUB_TOKEN`, or download release files from the Releases page while signed in to GitHub.
- Same-Wi-Fi access (with QR codes and a localhost-only warning), remote access with Tailscale or your own domain with HTTPS, backups and restore, upgrades and the 10 active user limit are in [SELF-HOSTING.md](SELF-HOSTING.md) and in **Admin → Access**.

**Publishing a release:** update the version in `server/main.go` and `package.json`, commit to `main`, then create and push a version tag such as `v1.2.2`. `.github/workflows/release.yml` runs the typecheck, tests and build checks, builds all five release files (Windows, Linux and macOS, Intel/AMD and ARM64), writes `SHA256SUMS.txt`, and creates the GitHub Release with the notes from [`RELEASE_NOTES.md`](RELEASE_NOTES.md). It can also be started by hand from the Actions tab.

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
- `kando serve` serves the app, the API and live events on one port. Open http://localhost:8080 (or the Network URL printed at start); on a fresh server the first-run setup wizard opens. By default it listens on all network interfaces; add `--bind 127.0.0.1` or `KANDO_BIND=127.0.0.1` to allow only this computer.
- `KANDO_WEB_DIR=dist` serves a built web folder instead of the embedded copy (used by tests and development).
- Other commands: `kando version`, `kando backup`, `kando restore <file>`.
- Go 1.24 or newer is needed to build. The server uses `modernc.org/sqlite` (pure Go, no CGO) and `golang.org/x/crypto` (bcrypt).

### Environment variables and flags

| Setting | Default | What it does |
| --- | --- | --- |
| `PORT` or `--port` | `8080` | Port for the app, API and live events |
| `KANDO_BIND` or `--bind` | unset (all network interfaces) | Listen address. `0.0.0.0` allows local network devices; `127.0.0.1` allows only this computer. `--bind` wins over `KANDO_BIND` |
| `KANDO_DATA_DIR`, `DATA_DIR`, or `--data-dir` | `./kando-data` | Folder for `kando.db`, `attachments/` and `backups/`. `KANDO_DATA_DIR` wins over `DATA_DIR`; `--data-dir` wins over both |
| `KANDO_WEB_DIR` | unset | Optional folder with a built web app to serve instead of the embedded one |
| `KANDO_SECURE_COOKIES` | unset | Set to `1` to force `Secure` session cookies behind a TLS proxy that does not send `X-Forwarded-Proto` |
| `KANDO_UPDATE_FEED` | `https://nom-nom-hub.github.io/kando-landing/updates.json` | Public JSON update feed for the in-app updates notice. Kando sends a plain GET only; set another URL to use your own mirror |
| `KANDO_MODE` | `selfhosted` | Set to `hosted` to run many customer workspaces with sign-up, billing and the owner console; the default keeps one self-hosted workspace |
| `KANDO_PRODUCTION` | unset | Set to `1` to refuse to start without a real `KANDO_LICENSE_SEED` |
| `KANDO_LICENSE_SEED` | unset | Private signing seed for license keys. Required in hosted mode or with `KANDO_PRODUCTION=1`; generate one with `kando seed` |
| `KANDO_OWNER_PRO` | unset (off) | Owner/testing switch for a **self-hosted** server only. Set to `1` to treat the whole single self-hosted workspace as licensed **Team (owner)** with every Pro/Team feature and unlimited active users, without billing. Ignored in hosted mode; never available to regular users |
| `KANDO_BASE_URL` | unset | Public base URL (for example `https://app.example.com`) used in email and billing links |
| `KANDO_OPERATOR_EMAILS` | unset | Comma-separated account emails allowed into the owner console (hosted mode needs this; `KANDO_OPERATOR_EMAIL` also works) |
| `KANDO_BILLING_PROVIDER` | `test` | Billing provider in hosted mode: `test` or `stripe`. Missing Stripe settings fall back to the test provider |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_PRO`, `STRIPE_PRICE_TEAM` | unset | Stripe settings for live billing; see [Hosted mode](#hosted-mode) |
| `STRIPE_API_BASE` | unset | Optional Stripe API base URL override (used by tests only) |
| `KANDO_SMTP_HOST`, `KANDO_SMTP_PORT`, `KANDO_SMTP_USER`, `KANDO_SMTP_PASS`, `KANDO_SMTP_FROM` | unset | SMTP email sender. Without `KANDO_SMTP_HOST`, email is logged to the console and stored in the outbox |

### Accounts and roles

- On a fresh server the **setup wizard** creates the first **Admin** account, sets the team/server name, chooses **open sign-up** or **invite only**, and shows the server address plus the local network address (when on a LAN) with Copy buttons. If the server is bound to localhost only, it shows the restart command to allow same-Wi-Fi access. It points to **Admin → Access** for remote access and ends on a checklist (invite teammates, open Kando on another device, download a backup, optional custom domain) and **Open my workspace**. If you leave before the end, sign in as the Admin and the wizard continues. A server that already had accounts before stage 6 skips the wizard. Hosted mode never shows it.
- **Admin → Get your team in** (self-hosted) holds the share addresses (server and local network), an **Open sign-up** / **Invite only** switch, one-time invite links with role, Copy link and Revoke, and a plain note that self-hosted Kando is free for up to 10 active users, that more needs a Team license key at the same flat $30 per month for unlimited active users, and that expiry never locks or deletes data. The same sign-up switch and server name stay in **Admin → Server**.
- Accounts use email and password (hashed with bcrypt). Sessions use an HttpOnly, SameSite=Lax cookie; the cookie is `Secure` when the request came over HTTPS or through a proxy that sends `X-Forwarded-Proto: https`. Self-hosted password reset uses SMTP when `KANDO_SMTP_HOST` is set; without SMTP the reset link is logged to the server console and the UI says email sending is not set up. Invites are shared as links directly. In hosted mode, verification, invite and billing email goes through the email layer (console + outbox by default, SMTP when configured).
- Sign in at the server URL. From local mode, use **Workspace menu → Connect to server** or **Settings → Team server → Connect to server…**. Invite links look like `https://your-server/invite/<token>`, work once, and expire after 7 days.
- Roles: **Admin** (full access and the admin area), **Member** (works on boards they can see), **Observer** (read-only everywhere), **Guest** (read-only everywhere, free, does not count as an active user).
- Board visibility and role overrides are enforced on the server for every read and write: `private` boards are hidden from members without a board role, role overrides (observer or guest) make a board read-only, and only a workspace Admin or board Admin can change sharing. Unauthenticated requests get `401`; forbidden requests get `403`.
- **Admin → Members** lists everyone with role, status, last sign-in, active user state and online state. Admins can create accounts with a temporary password, change roles, deactivate (signs the person out and keeps their data), remove accounts, and create or revoke one-time invite links.
- **Change password** is in **Settings → Team account**. Changing a password signs out the other sessions of that account.

### Access from other devices and remote access

- **Admin → Access → Access from other devices** (self-hosted) shows the port Kando is actually listening on, then every usable local IPv4 address. Private LAN addresses (`192.168.x.x`, `10.x.x.x`, `172.16–31.x.x`) come first and are labelled **Private LAN**; other addresses are labelled **Other network**. Each reachable address has a Copy button and a QR code generated on the server with `github.com/skip2/go-qrcode` as a PNG data URL. No external QR image service and no internet connection is used.
- If Kando is bound to localhost only (`--bind 127.0.0.1` or `KANDO_BIND=127.0.0.1`), the panel shows an **Only this computer can connect right now** warning, the restart command `kando serve --bind 0.0.0.0 --port <actual port>`, and the `KANDO_BIND=0.0.0.0` / PowerShell option. Addresses stay listed but are marked not reachable and get no QR code. The panel also has a Windows/macOS/Linux firewall hint and a note that browsers need HTTPS for app install (PWA).
- The **Remote access** section is **Off** by default. It shows status checks from the server (`tailscale` CLI found/connected with detected Tailscale IP and MagicDNS name when available, and the current `KANDO_BASE_URL`), plus two guides with checkable steps saved on the device:
  - **Tailscale (recommended, private):** install Tailscale on the server and phone/laptop, sign in to the same tailnet, open the Tailscale address or MagicDNS name, and use `tailscale serve --bg http://127.0.0.1:<port>` for private HTTPS or `tailscale cert <MagicDNS name>` for a certificate file. No router ports need to open.
  - **Own domain with HTTPS:** point DNS at the network, run a reverse proxy with the copyable Caddy or nginx example for the actual port (live updates and WebSocket headers included), set `KANDO_BASE_URL=https://...`, forward port 443, and test from a phone on mobile data. It warns that opening a port exposes Kando to the internet and that you need a strong Admin password, HTTPS and updates.
- Kando never changes router or firewall rules, never uses UPnP, and never turns remote access on by itself. Remote access is always an explicit admin choice.
- Invite links use `KANDO_BASE_URL` when set; otherwise they use the address the Admin is using, so links work from a LAN address, a Tailscale address, or a public HTTPS domain. The app uses relative API and live-event URLs, so sync, presence and PWA assets work on any address that reaches the server.

### Team sync, presence and mentions

- Board edits are pushed within a moment as a diff (create, update, delete). The server sends Server-Sent Events to open tabs, and the app also polls every 6 seconds as a fallback. A card added in one browser appears in the other without a reload.
- **Offline:** team mode caches the workspace in IndexedDB (`kando-team`, separate from local mode's `kando-local`). A short disconnect keeps the UI usable; edits are saved on the device and pushed when the connection returns. The team strip shows **Online**, **Syncing…**, or **Offline — changes saved on this device**.
- **Conflict rule:** last write wins per board. Each save carries the revision it was based on. If someone else saved first, the newest save wins and both clients show a plain toast: **“Updated by X.”** with a refresh. New comments and activity entries are stamped by the server with the real author and time, so they are never silently overwritten.
- **Presence:** the team strip shows avatars and **“N people viewing this board”** (or the online count on other pages). Presence uses a heartbeat every 20 seconds and expires after 45 seconds without a heartbeat.
- **@mentions:** type `@Display Name` (or `@email`) in a card comment. Each mentioned teammate gets one notification per comment (never for yourself). The bell button in the team strip shows an unread count; the inbox lists mentions, can mark one or all as read, and **Open board** jumps to the card.

### Entitlements and license key

- The **free self-hosted plan** includes unlimited local use of the web app and up to **10 active users** on a server. An active user is a non-Guest account that signed in within the last 30 days. Guests are free and read-only.
- Active users over 10 need a **Team license key** at the same flat **$30 per month** for unlimited active users, entered in **Admin → Server → License key**. The entitlement rules live in one place on the server: `server/internal/licensing`.
- Keys are verified offline with Ed25519 signatures. Format: `KANDO1.<base64url payload>.<base64url signature>`. The payload holds `customer`, `plan` (`team`), `seats` (`0` for unlimited), `expires` (`YYYY-MM-DD`, valid through the end of that day UTC; empty means no expiry) and `issued_at`. Legacy seat keys still verify, unlock Team features and keep their cap. The repo includes a small generator:
  ```bash
  cd server
  go run ./cmd/kando-keygen -customer "Acme Studio" -expires 2027-12-31
  ```
  The command prints one key line. Paste it into **Admin → Server → License key** and save. The keygen reads `KANDO_LICENSE_SEED` when set and refuses the development seed when `KANDO_PRODUCTION=1`. Hosted mode and `KANDO_PRODUCTION=1` refuse to start without a real `KANDO_LICENSE_SEED`; see [Production signing seed](#production-signing-seed). Keep the keygen out of customer hands.
- **Owner mode for self-hosted testing (`KANDO_OWNER_PRO=1`):** the server owner can start a self-hosted server with `KANDO_OWNER_PRO=1` to unlock Team/Pro entitlements without billing (custom themes, advanced automation, time tracking, dependencies, workload, portfolios, saved filters, advanced export) and unlimited active users. The whole single self-hosted workspace is treated as licensed Team and shows **Team (owner)** in Plan & billing and Admin. It is off by default, ignored in hosted mode, and cannot be enabled by regular users. On Windows PowerShell, with the installed app:
  ```powershell
  $env:KANDO_OWNER_PRO = "1"
  & "$env:LOCALAPPDATA\Kando\kando.exe" serve --port 8080 --data-dir "$env:LOCALAPPDATA\Kando\data"
  ```
  From an unzipped release folder: `$env:KANDO_OWNER_PRO = "1"; .\kando.exe serve --port 8080 --data-dir .\kando-data`. Close the window or run `Remove-Item Env:KANDO_OWNER_PRO` to turn it off. On Linux/macOS: `KANDO_OWNER_PRO=1 ./kando serve`. See [SELF-HOSTING.md](SELF-HOSTING.md#owner-mode-for-local-testing-kando_owner_pro1).
- **Expiry and downgrades never lock or delete data.** Boards and cards stay readable and exportable; Admins and Guests can always sign in. When the workspace is over its limit, new sign-ups, new invites, new accounts and sign-ins for additional non-Admin accounts are blocked with a plain message that explains the limit. Free capacity by deactivating, removing, or changing a member to Guest in **Admin → Members**, or by letting 30 days pass with no sign-in. An expired or invalid key shows a notice in Admin, and the free limit applies again.

### Backups and restore

- The server writes a full JSON backup once a day to `DATA_DIR/backups/backup-YYYY-MM-DD.json` and keeps the newest 7. It runs at startup and every 6 hours after that, and skips a run when today's file already exists.
- **Admin → Backups**: **Download backup** (full server export, including password hashes — keep it private), **Run today's backup**, the list of automatic backups, and **Restore from a backup file** with confirmation.
- Restore replaces settings, accounts, boards, memberships, invites and notifications. All sessions are cleared and the restoring Admin is signed in again with their existing password. A safety copy `pre-restore-<timestamp>.json` is written to `DATA_DIR/backups/` before the restore.
- CLI path (safest with the server stopped): `./kando backup --data-dir /var/lib/kando`, then `./kando restore --data-dir /var/lib/kando backups/backup-2026-12-17.json`. Start `kando serve` again afterwards; everyone signs in again.

### Updates

Self-hosted Kando can tell the workspace Admin about newer releases and install them from inside the app. Hosted mode keeps updates with the operator and hides these controls.

- **Feed:** a small JSON document with a top-level `schemaVersion` (`1`) and `releases` newest first. Each release has `version` (semver), `date` (ISO), `title`, `summary`, `changes` (plain sentences or `{ "heading", "items" }` groups), optional `migrations`, and a `downloads` entry for `windows-amd64`, `linux-amd64`, `darwin-arm64` and `darwin-amd64` with `url`, `sha256` and `size`. A sample for 1.2.2 with the mirrored public checksums and sizes is in [`docs/updates.json`](docs/updates.json); the public landing site feed uses the same download URLs.
- **Fetching:** the server reads `KANDO_UPDATE_FEED` (default `https://nom-nom-hub.github.io/kando-landing/updates.json`). It checks shortly after start and every 6 hours, plus **Admin → Updates → Check for updates**. Checks are a plain GET of the feed only: no account, installation ID, usage or telemetry is sent. Network errors are silent in the background; pressing Check for updates shows **Could not check right now.** when the feed cannot be reached.
- **Admin notice:** only the workspace Admin of a self-hosted server sees the banner **Kando 1.2.2 is available** (non-admin members never see update controls). **What's new** lists the version, date, title, summary and change list. **Later** saves that version for this Admin in workspace settings and hides the notice until a newer version appears. Nothing updates without the Admin clicking **Update now** and confirming.
- **What Update now does:** first it writes a fresh safety backup with `kando backup --label pre-update` into `DATA_DIR/backups/backup-pre-update-<timestamp>.json` (it always takes a new snapshot, even if today's daily backup exists). Then it downloads the archive for the current platform, verifies the sha256 and size against the feed, extracts `kando`/`kando.exe` into a staging folder next to the binary (`.kando-update-<version>`), runs the new binary's `version` check, and runs migration steps listed in the release (`migrate` runs `kando migrate --data-dir DATA_DIR`). It writes a restart plan, the supervising `kando serve` process swaps the binary (keeping the old one as `kando.rollback`/`kando.exe.rollback`), starts the new worker on the same port and data folder, and confirms the target version answers on `/api/health`.
- **Rollback:** if the download, checksum, extraction, version check, migration, swap or new server start fails, Kando stops the new worker, restores the old binary, starts the old version on the same port, and records **Update failed, Kando is still on <old version>: <short reason>** in **Admin → Updates**. The data folder is never rewritten or deleted by the updater; the new binary's own startup migration handles schema changes, and the safety backup stays for recovery.
- **Admin → Updates:** shows the current version, last checked time, **Check for updates**, the feed URL for transparency, the available release, and the history of applied updates with times and results. The Admin can also open **What's new** and confirm **Update now** there.
- **Permissions:** the process needs write access to the folder that holds the `kando`/`kando.exe` binary (for the staging folder, the swap and the `.rollback` file), write access to the data folder and its `backups/` folder, and permission to start a child process. If Kando runs under systemd or another service manager, keep managing the `kando serve` process it started; its supervisor stays alive across updates. Windows users: install under a folder the service account can write to, and allow `kando.exe` in antivirus if it blocks replacing a running file.
- **CLI:** `kando migrate --data-dir ./kando-data` opens the data folder and applies any schema migrations (safe to run again). `kando backup --data-dir ./kando-data --label pre-update` writes a fresh labeled safety backup.

### Move local boards to the server (migration)

- **Settings → Backup & restore → Bring boards from this browser** in team mode reads the local-mode workspace from the same browser, copies its non-archived boards into the team workspace (you become board Admin on each copy), and syncs them to the server. Local boards are not deleted.
- Or export a JSON backup in local mode and import it in team mode: **Settings → Backup & restore → Import backup** always merges in team mode. Boards with matching ids get fresh copies, so nothing on the server is overwritten. New boards sync to the whole team.

### LAN, VPS and HTTPS

The full hands-off guide is in [SELF-HOSTING.md](SELF-HOSTING.md). Short version:

- **Office LAN:** run `./kando serve` on any computer (or use the install script). The start log, setup wizard and **Admin → Get your team in** show the Network URL (for example `http://192.168.1.20:8080`). Teammates on the same network open that URL. Allow the port in the computer's firewall.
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

## MCP server for AI agents

Kando includes `kando mcp`, a stdio MCP server (JSON-RPC 2.0 over stdin/stdout) so Claude Code, Codex, Cursor and Freebuff can work on a user's boards. It talks to a running Kando server through the REST API with a workspace personal access token.

1. Sign in and open **Settings → AI access tokens**. Name a token, create it, and copy it once (it starts with `kando_pat_`). The list shows the prefix, creation date and last used time; **Revoke** stops a token immediately.
2. Configure the AI client with `kando mcp` and two variables: `KANDO_URL` (your server address) and `KANDO_TOKEN` (the workspace token). Copy-paste configs for Claude Code, Codex, Cursor and Freebuff are in [`docs/mcp.md`](docs/mcp.md).
3. Ask the agent to list boards, search cards, create or update cards, move or complete cards, add comments and checklists, list due cards or check your inbox.

Tokens are hashed on the server and scoped to one workspace. Every action runs as the token's user with the live membership role and board permissions: Observer and Guest tokens cannot write, private boards of other users are hidden, and inbox results are only the user's own. MCP has no delete, archive, sharing or permission tools, and card updates reject those fields. Plan and license checks stay in force, and each token is rate-limited to 120 requests per minute with a clear `429` response. Tokens work on self-hosted and hosted servers.

```text
Tools: list_workspaces, list_boards, get_board, search_cards, create_card, update_card,
       move_card, complete_card, add_comment, list_inbox, list_due, add_checklist
API:   /api/tokens (session; create/list/revoke), /api/mcp/* (Bearer workspace token)
Docs:  docs/mcp.md
```

## Hosted mode

`KANDO_MODE=hosted` turns the same Go server into a hosted service: one server holds many separate customer workspaces, one per team. The default mode (unset or `selfhosted`) keeps one workspace and works exactly as before. No hosting, live Stripe account, card charge or real email is part of this repo; everything runs in test mode without any paid account.

```bash
cd server
./kando seed                      # prints a new KANDO_LICENSE_SEED value; save it as a secret
KANDO_MODE=hosted \
KANDO_LICENSE_SEED="<value from kando seed>" \
KANDO_OPERATOR_EMAILS="owner@your-domain.example" \
KANDO_BASE_URL="https://app.your-domain.example" \
./kando serve
```

With no Stripe keys and no SMTP host, hosted mode uses the built-in **test billing provider** and logs email to the console and the outbox. The whole hosted flow then works with zero external accounts.

### Workspace isolation

- Every hosted account belongs to one workspace. Email addresses are unique across the server, and an invite adds the person to the workspace of the invite, never another one.
- Every API call, sync diff, board read/write, board delete, notification, presence entry, SSE event, Admin call, backup download, backup restore and export is scoped to the caller's workspace. Another workspace's ids answer `404`.
- Two workspaces cannot read or change each other's boards, members, notifications, exports or backups; the Go test `TestHostedWorkspaceIsolation` and the real-run report prove it.
- A user can be an Admin of one workspace and a Member of another if they are added to it by invite; each session works in one workspace at a time.

### Sign-up, verification and waiting list

The public landing screen in hosted mode is a **Create a free workspace** form: workspace name, your name, work email and password. The first user of a workspace is its **Admin**.

- Sign-up creates an account, a workspace and a first Admin membership, and sends a `verify_signup` email with a link to `/verify?token=...`. The token is single use and expires after 48 hours. Unverified accounts can sign in and see a banner in the app with **Resend email**.
- Sign-up mode lives in the owner console: **open** (default), **waitlist** or **closed**. A waitlist sign-up returns `202`, stores the request (name, email, workspace name; the password is hashed and kept until a decision), and sends a `waiting_list_confirmation` email. No account or workspace exists until the owner approves the request.
- In the owner console the operator can approve a waiting request (creates the workspace, puts the person first as Admin and sends the welcome email), decline it, or send an invite (`waiting_list_invite`). Approved people then sign in normally.
- **Password reset by email** is not built yet. The hook `POST /api/auth/password-reset` answers `501` with a plain message; the token table and reset hooks are in place for a later stage.
- Invites in hosted mode are emailed (`invite` template) with a one-time link that expires after 7 days and join the inviter's workspace.

### Plans and entitlements

| Plan | Price | Active users | Notes |
| --- | --- | --- | --- |
| Free | $0 forever | Hosted 3 · self-hosted 10 | Full local app unlimited; all views, basic automation, custom fields, Trello import. Read-only guests are free and use no seat |
| Pro | $39 / year | Hosted 3 (does not raise the cap) | For one person: advanced automation, time tracking, dependencies, workload, portfolios, saved filters, advanced export, custom themes. Works in the local app and any hosted workspace you join |
| Team | $30 / month flat | Unlimited | Whole workspace, hosted or self-hosted: every Pro feature for every member. No seats, no minimum, no per-user math |

- One entitlement system: the plan table in `server/internal/licensing/licensing.go` and `ComputePlan(...)` set every limit. Active users follow the same 30-day rule as stage 4 (a non-Guest account that signed in or was seen within 30 days).
- A workspace's effective plan is Free unless it has an active (or past-due grace) Team subscription. Pro is a separate per-person plan: the workspace stays Free or Team, and the person gets Pro features in the local app and any hosted workspace they join. Pro never raises a workspace user cap. Hosted purchases update the workspace or user entitlement directly on the server; there is no license key to paste.
- **Downgrades and expired or cancelled subscriptions never lock or delete data.** Boards and cards stay readable and exportable. The plan stops new users above its limit and new paid features: on Free, basic automation rules stay free, adding an advanced rule is blocked with `403`, and existing rules stay and can still be edited and run. A past-due subscription keeps its plan as grace with a notice; a cancelled or expired one falls back to Free with a plain notice in the billing page.
- The public, read-only **pricing page** is at `/pricing` (linked from the sign-in screen). It lists Free, Pro and Team.

### Billing layer

One interface (`server/internal/billing`) with two providers behind it.

- **Built-in test provider** (default when `KANDO_BILLING_PROVIDER` is unset or not `stripe`, or when a Stripe setting is missing): simulates checkout, success, cancel, renewal, failed payment and cancellation through the same endpoints and UI. Checkout opens `/billing/test-checkout?session=...`; the plan and total are shown, and **Pay** or **Cancel** finishes the flow. The billing page then offers **Simulate renewal**, **Simulate failed payment** and **Cancel plan**, which send the same billing events as the Stripe webhook through the shared `handleBillingEvent` pipeline.
- **Stripe provider**: Stripe Checkout for Pro yearly (one person, single price) and Team monthly (one flat price per workspace, no quantity), the customer portal (`POST /api/billing/portal`), cancellation, and the webhook endpoint `POST /api/billing/webhook`. The webhook checks the `Stripe-Signature` HMAC on the raw body before trusting any JSON, rejects bad or missing signatures with `400`, and makes retries safe: each Stripe event id is stored once in `billing_events`, so a repeated delivery is acknowledged and ignored. Unknown workspaces answer `500` so Stripe retries.
- Billing is configured **only by env vars**: `KANDO_BILLING_PROVIDER=stripe`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_PRO`, `STRIPE_PRICE_TEAM`, and optionally `STRIPE_API_BASE` for tests. Keys are never committed, logged or printed; the server only says whether billing is in test mode or live.
- Events that change a plan: `checkout.session.completed`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.updated`, `customer.subscription.deleted`. Each paid or failed invoice is stored in `invoices` and listed on the billing page; emails go to the workspace Admins (`payment_succeeded`, `payment_failed`, `plan_cancelled`).
- **Switching from test to Stripe:**
  1. Create the Pro yearly price ($39, one person) and the Team monthly flat price ($30 per workspace, no per-seat or quantity pricing) in Stripe, and note their price ids.
  2. Set env vars on the server: `KANDO_BILLING_PROVIDER=stripe`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_PRO`, `STRIPE_PRICE_TEAM`, plus `KANDO_BASE_URL` with your public HTTPS URL.
  3. Add the webhook endpoint in Stripe: `https://<your-host>/api/billing/webhook` with the events listed above, and put its signing secret in `STRIPE_WEBHOOK_SECRET`.
  4. Enable the customer portal in Stripe.
  5. Restart the server. The start log and the owner console show `Billing: stripe (test mode: false)`. If any Stripe setting is missing, the server falls back to the test provider and prints which variable is missing instead of taking live payments.

### Production signing seed

- The development seed in `server/internal/licensing/licensing.go` never signs real keys in hosted mode or production. Hosted mode, and any mode with `KANDO_PRODUCTION=1`, **refuses to start** when `KANDO_LICENSE_SEED` is missing, the development seed, or shorter than 32 characters.
- `./kando seed` prints a new random seed (`kando-seed-...`). Save it as `KANDO_LICENSE_SEED` in your server secrets. Keep it private: anyone with the seed can sign license keys. Changing the seed invalidates keys signed with the old seed, so keep it stable.
- `go run ./cmd/kando-keygen` and `./kando-keygen` sign keys with `KANDO_LICENSE_SEED` and refuse the development seed when `KANDO_PRODUCTION=1`.
- Hosted buyers never paste keys: a paid checkout updates the workspace plan directly on the server. Self-hosted buyers still use offline keys; the owner console issues a key (`POST /api/owner/keys`), emails it with the `license_key_delivery` template to the buyer's account, lists it as active and can revoke it. A signed-in buyer account can download its keys from `GET /api/license/keys`.
- Owner console (`/owner`, operator accounts only) shows the billing provider and test/live state, sign-up mode, all workspaces with plan, active users and status, the waiting list, license keys, and the email outbox. It never shows passwords, password hashes or secret keys. Operators are set by `KANDO_OPERATOR_EMAILS` (comma-separated, or `KANDO_OPERATOR_EMAIL`); a self-hosted Admin counts as operator when the list is empty; in hosted mode an empty list locks the owner console for everyone.

### Email layer

- One interface (`server/internal/email`) with an SMTP sender configured only by env vars: `KANDO_SMTP_HOST`, `KANDO_SMTP_PORT` (default 587), `KANDO_SMTP_USER`, `KANDO_SMTP_PASS`, `KANDO_SMTP_FROM` (default `no-reply@kando.local`). STARTTLS is used when the server offers it; port `465` uses implicit TLS.
- Without `KANDO_SMTP_HOST`, every message is logged to the server console and stored in the `email_outbox` table, which the owner console shows with recipient, template, subject, time and status. Nothing is sent.
- Every message is stored in the outbox with status `logged` (no SMTP), `sent` or `failed` (with the error); the newest 100 are listed for the operator.
- Templates: `verify_signup`, `welcome`, `invite`, `payment_succeeded`, `payment_failed`, `plan_cancelled`, `license_key_delivery`, `waiting_list_confirmation`, `waiting_list_invite`, and `password_reset` (kept for the later reset flow).
- Tests use an in-memory capture sender and never send real email; the real run and screenshots use the console sender.

### Backups per workspace

- In hosted mode backups live in `DATA_DIR/backups/<workspace-id>/backup-YYYY-MM-DD.json`, newest 7 per workspace. The daily writer runs at startup and every 6 hours for each workspace.
- **Admin → Backups** downloads, runs and restores only the caller's workspace. A backup file from another workspace is refused on restore; the restoring workspace is never changed. Restore still writes a `pre-restore-<timestamp>.json` safety copy and signs the restoring Admin back in.
- `kando backup --data-dir <dir>` with `KANDO_MODE=hosted` writes one daily backup per workspace and prints each path. `kando restore` restores a whole data folder from a full export as before.

### Self-hosted release path and first-run setup

- **Release files:** `.github/workflows/release.yml` runs on tags `v*` (and by hand). After typecheck and tests it builds `kando-<version>-windows-amd64.zip`, `kando-<version>-linux-amd64.tar.gz`, `kando-<version>-linux-arm64.tar.gz`, `kando-<version>-macos-amd64.tar.gz` and `kando-<version>-macos-arm64.tar.gz`. Each archive holds the standalone binary with the web app embedded, plus `SELF-HOSTING.md` and `RELEASE_NOTES.md`; the Windows zip adds `start-kando.cmd`. The workflow publishes a GitHub Release with `SHA256SUMS.txt` and notes from `RELEASE_NOTES.md`.
- **Install scripts:** [`scripts/install.ps1`](scripts/install.ps1) (Windows, PowerShell 5+), [`scripts/install.sh`](scripts/install.sh) (Linux and macOS) and [`scripts/start-kando.cmd`](scripts/start-kando.cmd). The scripts find the newest release (or `KANDO_VERSION`), pick the right platform file, check the SHA-256 checksum, install the binary, create the data folder and start `kando serve`. No build tools are needed on the team's computer.
- **Setup wizard** (`GET /api/setup`, `PUT /api/setup`): on a fresh self-hosted server `GET /api/setup` returns `needsSetup: true` and the web app shows the wizard before the sign-in screen. The first account created through sign-up becomes Admin and marks setup pending (`setup_complete = 0`). `PUT /api/setup` (Admin only) saves the server name, sign-up mode and `complete: true` (`setup_complete = 1`). A server with accounts but no marker counts as a finished legacy server. Hosted mode reports `hosted: true, setupComplete: true` and refuses `PUT /api/setup` with `403`.
- **Share addresses:** `ServerInfo` and `/api/health` now include `setupComplete`, `serverUrl` and `lanUrls`. `serverUrl` uses `KANDO_BASE_URL` when set, otherwise the request host (`X-Forwarded-Proto: https` aware). `lanUrls` lists non-loopback IPv4 addresses with the server port when no base URL is set. The wizard and **Get your team in** show these with Copy buttons.
- **Admin tabs:** self-hosted Admin shows Members, **Get your team in**, Access, Plan & billing, Server, **Updates** and Backups; the old Invites tab is replaced by **Get your team in** (one-time links and sign-up switch). Hosted Admin stays Members, Invites, Plan & billing and Backups (Updates is hidden).
- **Backward compatibility:** self-hosted stays the default; local mode still needs no server or account; hosted mode behavior is unchanged (no wizard, no Get your team in tab); expiry and downgrades still never lock or delete data.
- **Docs and real run:** [SELF-HOSTING.md](SELF-HOSTING.md), [RELEASE_NOTES.md](RELEASE_NOTES.md) and [STAGE6-REAL-RUN.md](STAGE6-REAL-RUN.md). `scripts/selfhost-real-run.mjs` cross-builds all five binaries, starts the Linux release binary on its own with an embedded web app, walks the wizard in a browser, downloads a backup, invites a second user, switches sign-up, restarts on the same data folder, and runs `scripts/install.sh` against a local release mirror. Eleven new screenshots cover the wizard (account step, share address step, checklist) and **Get your team in** (addresses and sign-up, one-time invite link, free plan note) at 1440 and 390.

### Hosted screens and HTTPS

- Hosted sign-up screen (landing page), public `/pricing`, workspace **Admin → Plan & billing** (current plan, active users, personal Pro, Team, upgrade/downgrade, invoices, **Manage billing**), and the operator `/owner` console. In hosted mode the self-hosted **Server** tab in Admin is hidden; sign-up mode lives in the owner console.
- Hosted mode is meant to run behind an **HTTPS** reverse proxy: Stripe needs a public HTTPS webhook, cookies are `Secure` over HTTPS, and email links use `KANDO_BASE_URL` (set it to your public `https://` URL). The Caddy and nginx examples above work unchanged; keep `proxy_buffering off` for live events.
- The real run report is in [`STAGE5-REAL-RUN.md`](STAGE5-REAL-RUN.md): `node scripts/hosted-real-run.mjs` starts the server in hosted mode with the test provider, signs up separate teams, upgrades one to Team, checks limits and isolation through the API and clicks through the UI.

## Tests and checks

`internal/server/token_test.go` covers workspace token create/list/revoke, hashed storage, last used, per-user and per-workspace scoping, MCP role and board permission enforcement (viewer and guest tokens cannot write, board observer overrides, demotions and disabled accounts), private-board and inbox isolation, rate limits and rejected unsafe fields. `internal/server/mcp_e2e_test.go` builds the `kando` binary and drives `kando mcp` over stdio through `initialize`, `notifications/initialized`, `ping`, `tools/list` and real tool calls (workspaces, boards, search, create card, update card, move card, complete card, add comment, add checklist, list due, list inbox), including a denied viewer write. The manual copy-paste setup guide is [`docs/mcp.md`](docs/mcp.md).

```bash
npm run typecheck   # TypeScript, no emit
npm test            # Vitest: state logic, feature helpers, stage 2/3 modules, Trello import, team helpers, IndexedDB persistence (12 files, 211 tests)
npm run test:e2e    # Playwright: 45 end-to-end browser flows (starts Vite, a local update feed and the Go server)
cd server && go test ./...   # Go tests: auth, permissions, sync, active users, licensing, access, backups, SSE, hosted isolation, sign-up, billing, owner console, updater feed/checksum/staging/swap/rollback
node scripts/hosted-real-run.mjs  # Hosted real run: test billing + API checks + browser click-through (needs server/kando and dist/)
node scripts/selfhost-real-run.mjs  # Self-hosted real run: release binaries, setup wizard, invite, backup, install script (needs Go and dist/)
```

- Vitest covers board/list/card operations, moving and reordering, checklists, comments and reactions, labels, members, due dates, filters, view helpers, archive/restore, duplicate/move, undo/redo history, Markdown sanitising, CSV export, digest selection, backup import/merge, v1–v3 → v4 migration, cross-tab sync helpers, and IndexedDB save/load. `src/lib/pro.test.ts` adds local-pro logic: workspace migration and isolation, board permissions and read-only roles, collections, custom fields, templates, recurrence dates, dependency rules and cycle prevention, subtask progress, votes and watch, time totals, sort logic, saved filters, search fields, My Cards grouping, and board activity. Stage 2 tests cover the automation engine (trigger matching, conditions, actions, loop caps, due-reached and scheduled checks, templates, import/export validation), dashboard aggregation, timeline placement and date scaling, reports (weekly trends, cycle time, lead time, burndown, CSV, empty states), card history versions and restore, workspace activity filtering, and completion tracking. `src/lib/trelloImport.test.ts` uses a realistic fixture (`src/lib/trelloFixture.json`) with lists, cards, labels, checklists, comments, link and uploaded attachments, due and start dates, covers, members, and closed items to test parsing, plain errors, preview counts, Markdown conversion, colour mapping, option toggles, name conflicts, progress on a 520-card board, workspace integration, and version 4 → 5 and Trello marker migration. `src/lib/stage3.test.ts` adds 17 tests for board backgrounds and list colors, card video/image/link-preview covers, copy/complete/link attachment logic, preview fallbacks, inbox grouping, planner week data, filter combinations, undo/redo, migration of new fields, and one-at-a-time audio playback.
- Playwright needs Chromium: `npx playwright install chromium`. The config starts the dev server automatically on port `5173` if it is not already running.
- End-to-end flows cover the original board/card/drag/edit/reload path and home actions, templates, Board/List/Calendar views, filters, covers, attachments, members, archive/restore, undo/redo, command palette, quick capture, inbox digest, appearance, board settings, JSON backup export/import, CSV export, cross-tab sync, and 390/768 responsive layouts. `e2e/pro.spec.ts` adds eight local-pro flows: workspace switch, create, collections, recent boards and My Cards jump; custom field add, set, filter and delete; template save/use and recurring copy; blocking badges, move warning and `#` link picker; subtask progress, timer and overtime; bulk move/archive with undo and saved filters; board info, activity, list WIP, description, sort and collapse; and read-only Observer enforcement. `e2e/localPro2.spec.ts` adds nine stage 2 flows: create a rule and fire it on a move; add a template rule with undo and redo and fire it on assignment; dashboard stats, charts and activity; timeline bars, due-only markers, links, undated cards and zoom; reports range change, board filter, overdue jump, CSV export and print; card history view, edit snapshot and restore with undo; workspace activity filters and card jump; command palette entries for the new views; and phone/tablet layout for the new views. `e2e/trelloImport.spec.ts` adds five Trello import flows with `e2e/fixtures/trello-sample.json`: preview, import, board data, card details and marker; undo removes the new board; plain errors for invalid JSON, non-Trello JSON and empty files; board menu entry, command palette entry and name conflict suffix; and phone layout for the preview and imported board. `e2e/stage3.spec.ts` adds five board UX flows: background themes, list colors, image/color/video covers, badges and Share; inline add, Add another list, collapse persistence, list sort/move/archive with Undo, hover quick actions, card move/copy and Undo; inline audio/video players, audio button on the card front, video cover and direct video link preview; member/label/due filters, card quick search, shortcut sheet, Inbox with quick capture and Planner week view; and the phone bottom bar, touch layout and no-overflow checks.
- `npm run test:e2e` starts three servers: the Vite dev server on port `5173`, a local test update feed on port `18888` (`scripts/serve-update-feed.mjs` serving `e2e/fixtures/updates.json`), and the real Go server on port `8080` with a fresh temp data folder (`/tmp/kando-e2e-data`), the built web app, the embedded binary and `KANDO_UPDATE_FEED=http://127.0.0.1:18888/updates.json`. It needs the Go toolchain, builds `dist/`, runs `npm run sync:web`, and runs `go build` in `server/` before the tests start. `e2e/team.spec.ts` has four tests against the Go server. The first uses two browser contexts and covers the first-run setup wizard (admin account, server name, invite-only sign-up, share address, checklist, Open my workspace), creating a member in the admin area, a shared board, presence (“2 people viewing this board”), a card added by one person appearing for the other without a reload, a comment that @mentions the Admin, the unread badge, the notification inbox and mark as read. The second opens Admin → Get your team in as the Admin, checks the free plan note, switches sign-up to open, creates and copies an invite link, and has a third person join through it. The third opens Admin → Access and checks the real listening port, labelled LAN addresses, server PNG QR code, one-click copy, **Remote access: Off**, both guides with checkable steps, and the localhost-only warning state. The fourth checks live list reorder sync between two accounts and reload persistence. `e2e/updateNotice.spec.ts` adds two update flows against the same Go server: the Admin sees the **Kando 1.2.0 is available** banner, opens **What's new** and checks the version, date, title, summary and change list, presses **Later** and sees the banner stay hidden after reload, and a non-admin member sees no banner or Admin controls; then Admin → Updates shows the current version, feed URL, last checked time, **Check for updates**, available release and empty applied history. All check for no console errors. `e2e/overflow.spec.ts` adds four layout regression flows with long unbroken titles, descriptions, comments, emails, URLs, labels, fields and chips at 1440, 1280, 390 and 360: every main view (home, Inbox, Planner, My cards, Reports, Activity, Board, List, Calendar, Dashboard, Timeline, Archive); dialogs, menus, search results and filter panels; Inbox recent activity staying inside its pane and scrolling on its own; and a single clean pane close hint while dragging a divider closed, with reopen from the pane button. `scripts/capture-layout-screenshots.mjs` captures the matching `layout-*.png` screenshots.
- Go tests (`cd server && go test ./...`) cover unauthenticated `401` and forbidden `403` matrices, signup/login/logout, password change, cookies, role and board visibility enforcement including private boards and role overrides, sharing escalation, last-write-wins sync with `stale` and `previousUpdatedBy`, comment and activity author stamps, mention notifications and unread counts, active-user counting (Guests free, 30-day active window), the self-hosted free limit of 10, license key verification (Team unlimited and legacy seat keys), expiry and over-limit behavior (data stays readable, Admin and Guest sign-in still works), admin member and invite flows, backup export/restore and daily retention of 7, SSE presence expiry, live board and notification events, and the team flag injected into the static web app. A stage 8 Go test checks that list color, video cover, link previews and video attachments survive board sync. Stage 9 tests cover update feed parsing (plain and grouped changes), semver comparison, per-admin **Later** suppression and newer-release reappearance, checksum and size verification, staging with a fake binary and migrations, swap/rollback for good and failed updates, admin auth on all four update endpoints, manual check failure text, apply validation, failure history, and hosted-mode disabling. `internal/updater` adds focused tests for feed fetching with a plain GET (no auth or cookie headers), semver ordering, archive extraction, and rollback history messages. `internal/server/hosted_test.go` adds stage 5 coverage: the exact plan table, two-workspace isolation (boards, members, notifications, exports, backups), hosted sign-up with verification tokens and resend, open/waitlist/closed modes and waitlist approve/decline/invite, the hosted Free limit of 3, Pro overlay without raising the cap, flat Team upgrades, downgrade and cancellation behavior (no data lost, new users and advanced automation rules blocked), the test billing provider, Stripe provider HTTP flow against a fake Stripe server, webhook signature checks and idempotency, fallback to the test provider when Stripe keys are missing, owner console access control, owner license key issue/revoke and buyer download, and production seed handling (hosted mode and `KANDO_PRODUCTION=1` refuse to start without a real seed; the generator never signs with the dev seed). `internal/server/setup_test.go` adds stage 6 coverage: the first-run setup flow (sign-up marks setup pending, Admin saves name, sign-up mode and completion, wizard stays closed afterwards), legacy servers with accounts skipping the wizard, setup share addresses (base URL, request host, LAN addresses and the `X-Forwarded-Proto` HTTPS case), and hosted mode reporting setup complete while refusing `PUT /api/setup` with `403`.
- `scripts/selfhost-real-run.mjs` is the stage 6 real run on port `18083` (and `18084` for the installer check): it cross-builds the five release binaries, checks each file type, starts the Linux binary with no `KANDO_*` settings and no `dist/` folder, walks the setup wizard in Chromium (admin account, server name, invite-only, share address with Copy, checklist, backup download parsed as a JSON backup, Open my workspace), checks the Get your team in panel (free note, invite link with Copy, second user joins through the link, one-time use, open/close sign-up), restarts the server on the same data folder (setup stays done, sessions and accounts survive), and runs `scripts/install.sh` against a local release mirror (download, SHA-256 check, install, start, health and setup status). PowerShell is not on the Linux test machine, so `install.ps1` was not run there. The captured result is in [`STAGE6-REAL-RUN.md`](STAGE6-REAL-RUN.md).
- `scripts/hosted-real-run.mjs` is the stage 5 real run: it starts `server/kando` in hosted mode on port `18082` with the test billing provider, the console email sender and a temp data folder, checks health, the plan table, two-team sign-up and isolation, Free limits, a Team upgrade with an idempotent double click, renewal, failed payment and cancellation, the owner console, waitlist and license keys, then clicks through verification, pricing at 1440 and 390, hosted sign-up, test checkout, plan changes and waitlist approval in a real browser. It needs `server/kando` built, `dist/` built, and Playwright Chromium with its system libraries (`LD_LIBRARY_PATH` on minimal Linux). The captured result is in [`STAGE5-REAL-RUN.md`](STAGE5-REAL-RUN.md).
- Offline reload and the manifest/icons were verified against `npm run preview` with the browser set offline after the first load. The same offline check imports a Trello export while offline.
- `npm run screenshots` also needs `server/kando` built (it starts the Go server on port `18080` for the team screenshots and on port `18081` in hosted mode for the hosted screenshots) and `dist/` built (it serves the app from `dist`).

## Screenshots

Real captures from the running app are in [`screenshots/`](screenshots):

| File | What it shows |
| --- | --- |
| `home-1440.png` | Workspace home at 1440 wide |
| `templates-1440.png` | Templates gallery with six ready boards |
| `board-1440.png` | Board view at 1440 wide with Aurora Mesh background and colored list panels |
| `board-covers-colors-1440.png` | Board with image, color and video covers, play buttons and card front badges |
| `board-backgrounds-1440.png` | Board settings background themes: gradients and textures |
| `inbox-page-1440.png` | Real Inbox page with assigned, watching, overdue, due soon and activity sections plus quick capture |
| `planner-1440.png` | Planner week view across active workspace boards |
| `audio-player-1440.png` | Card detail with inline audio and video players for local attachments |
| `video-card-1440.png` | Card detail with a video cover preview and inline video link player |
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
| `mobile-bottom-nav-390.png` | Phone board with covers, colored lists and the fixed bottom navigation bar |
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
| `setup-wizard-1440.png` | First-run setup wizard step 1: create the first Admin account |
| `setup-wizard-390.png` | Setup wizard step 1 at 390 wide |
| `setup-address-1440.png` | Setup wizard share address step: server address, local network address and Copy buttons |
| `setup-checklist-1440.png` | Setup checklist: invite teammates, open Kando on another device, download a first backup, connect a custom domain |
| `setup-checklist-390.png` | Setup checklist at 390 wide |
| `get-team-in-1440.png` | Admin → Get your team in: share addresses with Copy, sign-up switch and the invite area |
| `get-team-in-invite-1440.png` | Get your team in: invite-only sign-up, a created one-time invite link with Copy link and pending invites |
| `get-team-in-free-note-1440.png` | Get your team in: free plan note (10 active users, license key, expiry never locks or deletes data) with Add a license key and Backups & restore |
| `get-team-in-390.png` | Get your team in at 390 wide: share addresses and sign-up switch |
| `get-team-in-invite-390.png` | Get your team in at 390 wide: create a one-time invite link |
| `get-team-in-free-note-390.png` | Get your team in at 390 wide: pending invite and free plan note |
| `access-other-devices-1440.png` | Admin → Access: Access from other devices with actual port, labelled LAN address, Copy and server QR code |
| `remote-access-1440.png` | Admin → Access: Remote access off by default with the Tailscale guide and detected-address status |
| `remote-access-domain-1440.png` | Remote access own-domain HTTPS guide with Caddy and nginx examples and KANDO_BASE_URL |
| `access-other-devices-390.png` | Access from other devices at 390 wide |
| `remote-access-390.png` | Remote access guides at 390 wide |
| `remote-access-domain-390.png` | Remote access own-domain guide at 390 wide |
| `team-admin-1440.png` | Admin area: active users of 10, add member form and member list with roles |
| `team-admin-390.png` | Admin area members at 390 wide |
| `team-presence-1440.png` | Team bar with Online status, presence avatars, “2 people viewing this board”, notifications and Admin |
| `team-presence-390.png` | Presence and team bar on a phone-width board |
| `team-notifications-1440.png` | Notification inbox with an unread @mention, unread badge and mark as read |
| `team-notifications-390.png` | Notification inbox at 390 wide |
| `updates-banner-1440.png` | Admin-only **Kando 1.2.0 is available** banner with What's new, Update now and Later above a team board |
| `updates-whats-new-1440.png` | What's new dialog: version, release date, title, summary, grouped change list, Update now and Later |
| `admin-updates-1440.png` | Admin → Updates: current version, last checked time, feed URL, Check for updates, available release and applied update history |
| `hosted-signup-1440.png` | Hosted sign-up screen with workspace name at 1440 wide |
| `hosted-signup-390.png` | Hosted sign-up screen at 390 wide |
| `pricing-1440.png` | Public read-only pricing page with Free, Pro and Team at 1440 wide |
| `pricing-390.png` | Pricing page at 390 wide |
| `hosted-billing-1440.png` | Plan & billing page for a Team workspace: current plan, active users, personal Pro, invoices, test billing actions |
| `hosted-billing-390.png` | Plan & billing page at 390 wide |
| `owner-console-1440.png` | Owner console: workspaces, plans, active users, status, waiting list, keys, outbox |
| `owner-console-390.png` | Owner console at 390 wide |
| `layout-inbox-activity-1440.png` | Compact Inbox pane with recent activity scrolled into view and its own scroll area |
| `layout-inbox-activity-390.png` | Inbox recent activity on a phone-width page |
| `layout-pane-close-hint-1440.png` | Dragging a pane divider closed: one clean close hint |
| `layout-long-board-1440.png` | Board view with long unbroken titles, labels, fields and comments |
| `layout-long-list-1440.png` | List table with long content and its own horizontal scroll |
| `layout-long-calendar-1440.png` | Calendar view with long card titles wrapping inside day cells |
| `layout-long-timeline-1440.png` | Timeline view with long group, card and bar labels |
| `layout-long-dashboard-1440.png` | Dashboard with long labels and stat cards that keep their labels intact |
| `layout-long-home-390.png` | Workspace home at 390 wide with long workspace and board names |
| `layout-long-list-390.png` | Phone list cards with long titles, labels and fields wrapping inside the card |
| `layout-long-card-detail-390.png` | Phone card detail with long title, labels and fields |

Regenerate them with a server running:

```bash
npm run screenshots
```

Set `KANDO_URL` to capture from another URL, for example `KANDO_URL=http://127.0.0.1:4173 npm run screenshots`.

## Using Kando

### Boards and templates
- **Workspace home**: create a board, start from one of six templates (**Kanban**, **Sprint**, **Weekly planner**, **Content calendar**, **Job hunt**, **Trip plan**), import a Trello board export, rename it inline, change its cover from 15 backgrounds (12 gradients and 3 textures), star or unstar it, duplicate it, export it as CSV, archive it, or delete it with confirmation. Filter boards by All or Starred.
- **Board**: add, rename, reorder, duplicate, archive, and delete lists. Add, rename, reorder, move, duplicate, archive, and delete cards. Drag cards inside a list or between lists, and drag lists to reorder them. Keyboard moves are in every card and list menu, and drag handles support keyboard drag with Space, arrow keys, and Space to drop.
- **List feel**: every list has a card count, a quick-add **+**, a collapse control whose state persists per board, and a menu for **Set color** (8 colors or clean default), **Sort** (due, priority, title, created), **Move left/right**, **Duplicate**, **Mark as Done list**, and **Archive**. Every list also has an inline **Add a card** composer at the bottom (Enter adds and stays open, Esc closes) and the board ends with **Add another list**. Colored, slightly translucent list panels keep readable contrast on every theme.
- **Board views**: switch between **Board**, **List** (table of all cards with title, list, labels, members, due date), **Calendar** (month grid placing cards on their due date), **Dashboard**, **Timeline**, and **Archive**. The chosen view is saved per board. Keys `5` and `6` open Dashboard and Timeline.
- **Board settings**: edit the board title and description, manage labels (create, rename, recolour, delete; the 8 default labels are the starting set), manage members (name, colour, initials avatar), and pick a board background from 15 themes: 12 gradients and 3 textures (Aurora Mesh, Terrazzo Texture, Linen and more). Deleting a label removes it from every card on that board.
- **Board toolbar and top bar navigation**: the toolbar keeps the workspace switcher fix and adds member avatars, **Share** (opens the existing share/invite flow), one prominent **Create** button, star, filter, visibility, info/settings and the board menu. The top bar has the workspace switcher, a dedicated **board switcher** (searchable; Recent boards, Starred, scrollable All boards, current highlight, keyboard navigation and an **All boards** link), a **Workspace menu** with **Boards**, **Inbox**, **Planner**, **My cards**, **Reports**, **Activity**, **Archive**, **Workspace settings** and workspace switching, plus direct icons for Planner, Reports, Activity and My cards. There is no left sidebar on desktop. The profile button opens settings and the Boards home shows the local-first workspace labels.
- **Hover quick actions**: on desktop, hover a card to edit its title, mark it complete (moves it to the Done list), move it, or copy its link. On touch screens these actions stay off.

### Cards
- **Card detail**: edit the title, Markdown description, labels, members, start date, due date, due-done tick, multiple checklists, attachments, comments, cover, and activity.
- **Markdown descriptions**: bold, italic, headings, bullet and numbered lists, links, inline code, and fenced code blocks. Rendered preview is shown by default with an Edit/Preview toggle. Raw HTML is escaped and only http, https, mailto, and relative links are allowed.
- **Covers**: no cover, a color preset, a color or gradient strip, an uploaded image, or a video/link preview thumbnail. Image covers show full-bleed at the top of the card. Video covers show a centered round play button. A small remove button sits on the cover on the card front. Cover settings live in card detail.
- **Attachments and media**: add files from the device (up to 10 MB each). Images show a thumbnail preview; audio files show an inline player with play/pause and a scrubber; video files show an inline HTML5 player — no download is needed first. A card with audio shows a small speaker/play button on the card front and plays one clip at a time. Link attachments and imported Trello links show **Open link**. Card detail has a link field that accepts Loom, YouTube, Vimeo and direct video file URLs, fetches preview metadata only when the link is added, stores the preview, and degrades to a plain link when offline or blocked. A **Record voice note** button uses the browser's own MediaRecorder and saves the clip as an attachment. Attachments can be deleted. Files stay local in IndexedDB (local mode) or on your own server (team mode).
- **Checklists**: add, rename, and delete several checklists per card; add, tick, rename, reorder, and delete items; copy items from another checklist on the board as a template. The card front shows total checklist progress.
- **Members**: a local people list per board with name, colour, and initials avatar. Add members from board settings or card detail, assign one or more to a card, and see avatars on the card front.
- **Due dates**: optional start date, optional due date, and a done tick. Badges show overdue in red, due soon (next 3 days) in amber, and done in green. The filter bar has a **Due this week** option.
- **Comments**: edit and delete your own comments, and toggle six emoji reactions (👍 🎉 ❤️ 😄 🤔 👀) with counts.
- **Activity**: every meaningful change is logged with author name and readable time, newest first, in card detail.
- **Copy and move**: duplicate a card, list, or board; move a card to another board and list. Duplicates get fresh ids and keep labels, checklists, due dates, and descriptions.

### Find, filter and capture
- **Filters**: filter the current board by text, labels, members, priority and due date (overdue, due soon (3 days), due this week, no date). Active filters show as chips with a count on the filter button, and one-click **Clear all**. Press `F` to focus the filter bar.
- **Search**: the header search box filters cards by title and description. On the home page it searches every board; on a board it searches that board. Pick a result to jump to the card and highlight it. Press `/` to focus the card search box or `Ctrl/Cmd+K` to open quick search across workspace cards and commands; pick a card result to open it on its board.
- **Quick capture**: press `Q` or use the header button to type a card title, pick a board and list, and land the card there.
- **Inbox**: the **Inbox** page (from the Workspace menu) and the header digest list cards assigned to you, cards you watch or where you are mentioned, overdue cards, cards due in the next 3 days, and recent activity on your cards. Each section has an empty state; the page is private to you and has quick capture into a board and list in the workspace.
- **Planner**: the **Planner** page (from the Workspace menu or the top bar Planner icon) shows a week view of cards with due dates across the active workspace's boards. Move between weeks, return to **This week**, open a card from a day, and see a guiding empty state for quiet weeks.
- **Archive**: archive a card, a list (with its cards), or a board. The board Archive view and the workspace archive dialog show archived items with Restore and Delete forever (with confirmation). Archived items do not show on the board.

### Editing, history and appearance
- **Undo and redo**: every edit is undoable and redoable from the toolbar buttons, `Ctrl/Cmd+Z`, and `Ctrl/Cmd+Shift+Z` (or `Ctrl+Y`). The toolbar shows a short label of what will be undone or redone. Moving a card to another list or board, reordering or moving a list, archiving, and deleting show a toast with **Undo**; on team boards the action goes through the server so Undo restores the server-backed state too.
- **Command palette**: `Ctrl/Cmd+K` opens a searchable menu for creating cards, lists, and boards, switching boards, switching views, opening settings, toggling theme and density, exporting, and more.
- **Appearance**: Light, Dark, or System theme; comfortable or compact density; 15 board backgrounds including gradients and textures. Choices persist per workspace.
- **Cross-tab sync**: open tabs stay live through `BroadcastChannel` (`kando-sync`) and storage events. Newer data wins by `updatedAt`, so an older tab does not overwrite newer changes.
- **Backup**: export the whole workspace as JSON, import it back with **Merge** or **Replace** (with confirmation), and export one board's cards as a CSV file that opens in a spreadsheet.

### Keyboard shortcuts

| Keys | Action |
| --- | --- |
| `Ctrl/Cmd+K` | Open quick search: workspace cards and commands |
| `?` | Open the shortcut sheet |
| `Q` | Quick capture a card to any board and list |
| `N` | New card in the focused list |
| `L` | New list on the current board |
| `F` | Focus the board filter bar |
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

- **Accounts and sessions:** email plus password (bcrypt). **Forgot password?** on sign-in sends a single-use reset link that expires after 60 minutes, hashes the token at rest, revokes all existing sessions after the reset, never reveals whether an email exists, and rate limits requests. Email goes through SMTP from `KANDO_SMTP_HOST`, `KANDO_SMTP_PORT`, `KANDO_SMTP_USER`, `KANDO_SMTP_PASS` and `KANDO_SMTP_FROM`; without SMTP the link is logged to the server console and the response is 501 with a clear disabled-email message in the UI (see [SELF-HOSTING.md](SELF-HOSTING.md#password-reset-by-email)). An Admin can also create accounts in **Admin → Members**. Sessions use HttpOnly, SameSite=Lax cookies (Secure on HTTPS or through a proxy sending `X-Forwarded-Proto: https`). Invite links are one-time and expire after 7 days. The first account on a fresh server is the workspace Admin, and the workspace needs at least one active Admin.
- **One workspace per server (self-hosted mode):** self-hosted mode stores one team workspace; its members come from server memberships. `KANDO_MODE=hosted` stores many separate workspaces on one server; see [Hosted mode](#hosted-mode).
- **Active users and limits:** active means a non-Guest account that signed in (or was seen) within the last 30 days. Free servers allow 10 active users. Over the limit, boards stay readable and exportable; Admins, Guests and existing active users can still sign in; new signups, invites, new accounts and additional non-Admin sign-ins are blocked with a plain message until an Admin frees capacity or adds a Team license key.
- **License keys:** signed with Ed25519 and checked offline; expiry date is valid through the end of that day UTC. A Team key unlocks unlimited active users; legacy seat keys keep their cap. An expired, invalid or removed key falls back to the free limit of 10 without locking or deleting data. Keys are generated by `server/cmd/kando-keygen`; the development signing seed is in `server/internal/licensing/licensing.go` and must be replaced before selling licenses.
- **Sync and conflicts:** per-card and per-list sync. Each change carries the `updatedAt` version it was based on, and only changed cards/lists are written, so a stale write to one card does not erase a newer edit on another card or list. When the same card or list was changed by someone else, the server rejects only that entity, the UI shows a clear “changed by someone else” message, and that card/list reloads to the latest version while unrelated edits still merge. The server stamps card/list versions, new comments and activity entries with the real author name and server time. Changes are pushed within about 120 ms; live events use Server-Sent Events with a 6-second poll fallback. When an event stream is unavailable the poll catches up.
- **Offline cache:** team mode keeps the last snapshot and pending edits in IndexedDB `kando-team`; a short disconnect keeps edits on the device and pushes them when the connection returns. If the server rejects a push (for example the board was deleted or access was removed), the local pending edit is discarded and the server state is reloaded with a toast. Only the boards a user can see are cached; signing out clears the team cache.
- **Presence:** in-memory per server process, heartbeats every 20 seconds, entries expire after 45 seconds. Presence resets when the server restarts.
- **Mentions:** match `@Display Name` or `@email` against workspace member names, case-insensitive, on new comments only. One notification per mentioned member per comment, never for the comment author. Notifications are stored on the server; there is no email or push notification.
- **Attachments:** uploaded attachment files are stored on disk in `<data-dir>/attachments/` next to `kando.db` (set the folder with `KANDO_DATA_DIR`, `DATA_DIR`, or `--data-dir`; `KANDO_DATA_DIR` wins over `DATA_DIR`). Boards store only metadata and the URL `/api/attachments/<id>`, not the file bytes. Older inline `data:` attachments migrate to disk on startup, board write, or restore. Serving checks the signed-in session and the board read permission; uploads check the board write permission and are capped at 10 MB. Backups embed the attachment files as base64 and restore writes them back to the attachments folder.
- **Backups:** full JSON export including password hashes and attachment files (embedded as base64), stored in `<data-dir>/backups/` (newest 7). Download backups are sensitive; store them safely. Restore writes attachment files back into `<data-dir>/attachments/`, clears sessions and signs the restoring Admin back in; a `pre-restore-<timestamp>.json` safety copy is written first. The CLI `kando backup` / `kando restore` work with the server stopped.
- **Shared-machine TLS:** on a LAN, plain HTTP on port 8080 is supported. On the public internet, put the server behind an HTTPS reverse proxy as shown above.
- **Self-hosted billing:** Team license keys (flat $30 per month, unlimited active users) are created with the keygen or issued from the owner console and entered by the Admin (or downloaded by the buyer). Online checkout on a hosted server is described in [Hosted mode](#hosted-mode).

## Roadmap

| Stage | Status | Scope |
| --- | --- | --- |
| Stage 1 — Core workspace | Done | Boards, lists, cards, views, checklists, filters, backup, offline shell |
| Stage 2 — Local pro, part 1 | Done | Workspaces, roles and View as, collections, custom fields, templates, recurrence, links, subtasks, votes and watch, time tracking, bulk edit, saved filters, My Cards |
| Stage 3 — Local pro, part 2 | Done | Per-board automation, dashboard, timeline, workspace reports, card history, workspace activity |
| Trello import | Done | JSON board export preview, import options, progress, undo, link attachments, Trello marker |
| Stage 4 — Team server | Done | Go + SQLite server, local accounts and roles, team sync, presence, @mentions, admin area, backups, licensing, local-to-server migration |
| Stage 5 — Hosted sign-up and billing prep | Done | Hosted mode with many workspaces, sign-up with verification and waiting list, plans and entitlements, Stripe + test billing provider, production seed, email layer + outbox, pricing/billing/owner screens, docs, screenshots, real run |
| Stage 8 — Board UX and media | Done | 15 board backgrounds, colored list panels/colors, image/color/video covers, card front pills and badges, sidebar and clean toolbar, inline add, list header actions, persisted collapse, Inbox page, Planner week, phone bottom nav, hover quick actions, Undo toasts, filters, quick search, copy/move card, shortcuts, empty states, inline audio/video players, video link previews and voice notes |

Local mode (everything above except the server) still works with no server. Team mode runs on the self-hosted Go server in `server/` and adds accounts, server-enforced roles, live sync, presence, mentions, the admin area, backups and license keys. Hosted mode (`KANDO_MODE=hosted`) runs many customer workspaces on the same server with hosted sign-up, plans, billing (test provider by default, Stripe by env vars) and an owner console. Live payments, real email and real hosting are switched on later by the owner.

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
    audioPlayer.ts        One-at-a-time card front audio playback
    linkPreviews.ts       Loom/YouTube/Vimeo/direct video link parsing, add-time preview fetch and safe fallback
    inbox.ts              Private Inbox grouping (assigned, watching/mentions, overdue, due soon, activity)
    planner.ts            Planner week grouping across active workspace boards
    stage3.test.ts        Board look/feel/media, Inbox, Planner, filters, undo and migration tests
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
    team.ts               Team API client, team IndexedDB cache, SSE/polling sync, presence, notifications, hosted helpers
    team.test.ts          Team helper tests (server URL, roles, read-only rules)
  components/
    TeamAuthScreen.tsx    Self-hosted sign-in/create and hosted sign-up with workspace name, waitlist and closed modes
    PricingPage.tsx       Public read-only pricing page (/pricing)
    BillingPage.tsx       Plan & billing page (/billing) with BillingPanel
    TestCheckoutPage.tsx  Built-in test provider checkout page (/billing/test-checkout)
    VerifyPage.tsx        Email verification page (/verify)
    OwnerConsole.tsx      Operator console (/owner): workspaces, sign-up mode, waiting list, keys, outbox
    BoardSwitcher.tsx     Dedicated top-bar board switcher: search, Recent, Starred, All boards, keyboard, All boards link
    AppHeader.tsx         Top bar: workspace switcher, BoardSwitcher, Workspace menu, search, Planner/Reports/Activity/My cards icons, status chip
    MobileNav.tsx         Fixed phone bottom bar: Inbox, Planner, Board, Switch boards
    InboxView.tsx         Private Inbox page with grouped sections and quick capture
    PlannerView.tsx       Week view of due-date cards across active workspace boards
  index.css               Theme tokens, dark mode, compact density, Markdown styles, card/list micro-animations
public/
  sw.js                   Offline shell service worker (never caches /api)
  manifest.webmanifest    Installable app manifest
  icons/                  App icons (192, 512, maskable 512)
  favicon.svg             Kando mark
server/
  main.go                 CLI: serve, backup, restore, seed, version; embeds server/web
  go.mod, go.sum          Go module (modernc.org/sqlite, golang.org/x/crypto)
  web/                    Built web app copied from dist/ for embedding (npm run sync:web)
  cmd/kando-keygen/       Offline license key generator tool
  internal/auth/          Password hashing, validation, ids
  internal/licensing/     Plans, entitlements, active-user rules, seed handling, Ed25519 license keys
  internal/billing/       Billing interface, Stripe provider (Checkout, portal, webhook) and built-in test provider
  internal/email/         Email interface, SMTP sender, console sender, templates and outbox
  internal/store/         SQLite schema, sessions, boards, memberships, workspaces, backups, verification/waitlist, plans, invoices, keys, outbox
  internal/server/        HTTP handlers, permissions, sync, mentions, SSE hub, admin, hosted sign-up/billing/owner, static web
  internal/server/server_test.go  Go tests for auth, permissions, sync, active users, licensing, backups, SSE
  internal/server/hosted_test.go  Go tests for hosted isolation, sign-up/waitlist, plans, billing/webhooks, owner console, seeds
e2e/
  kando.spec.ts           Core Playwright flows
  features.spec.ts        Feature, sync and responsive Playwright flows
  pro.spec.ts             Local-pro Playwright flows
  localPro2.spec.ts       Stage 2 automation, dashboard, timeline, reports, history and activity flows
  trelloImport.spec.ts    Trello import preview, import, undo, errors, entry points and phone layout flows
  team.spec.ts            Two browsers against the real Go server: accounts, live card sync, mention notification
  updateNotice.spec.ts    Admin update banner, What's new, Later suppression, non-admin no banner, Admin Updates panel
  stage3.spec.ts          Board look/feel/media, filters, quick search, Inbox, Planner, phone bottom nav and Undo flows
  fixtures/
    trello-sample.json    Small Trello export fixture for browser tests and screenshots
scripts/
  capture-screenshots.mjs Screenshot capture script (starts the Go server for team and hosted shots)
  hosted-real-run.mjs     Hosted real run: test billing, API checks and browser click-through
  sync-server-web.mjs     Copies dist/ into server/web for the embedded web app
  generate-icons.mjs      App icon generator
screenshots/              Captured app screenshots
```

See [PRODUCT.md](PRODUCT.md) for features, design choices, and limits, and [STAGE5-REAL-RUN.md](STAGE5-REAL-RUN.md) for the hosted real run report.
