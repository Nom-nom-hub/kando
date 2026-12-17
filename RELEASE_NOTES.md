# Kando {{VERSION}} — pricing, remote access, richer boards and in-app updates

Kando is a calm, local-first project workspace. The team server is one file you run on your own
computer or small server. No cloud account, no external database, and no internet connection are
needed.

This release adds clear plans (**Free**, **Pro** and **Team**), remote access with QR codes,
Tailscale and your own domain, a visual, UX and media upgrade, in-app updates for Admins, and a
UX/readability polish sprint. Prebuilt apps for Windows, Linux and macOS are still included.

## Plans and pricing: Free, Pro and Team

Kando now has three clear plans: **Free**, **Pro** and **Team**. There is no Business plan.

- **Free ($0):** the full local app with unlimited boards, lists, cards, views, basic automation,
  custom fields and Trello import. Hosted workspaces include up to 3 active users. Self-hosted
  servers include up to 10 active users. Read-only guests are free and use no seat.
- **Pro ($39 per year, one person):** every Free feature plus advanced automation, time tracking,
  dependencies, workload, portfolios, saved filters, advanced export and custom themes. Pro works
  in the local app and in any hosted workspace you join. It does not raise a workspace user cap.
- **Team ($30 per month, flat for the whole workspace):** every Pro feature for every member and
  unlimited active users, hosted or self-hosted. No seats, no minimum and no per-user math.
- **Plan pages and billing:** the public `/pricing` page compares the three plans. Hosted
  workspace owners see **Plan & billing** with checkout, invoices and plan changes. Self-hosted
  Admins can add a Team license key. A downgrade or expired key never locks or deletes your data.

## Sprint: card move + UX/readability polish

- **Card move fixed:** drag any card across lists from the card body with a mouse, or from the
  grip on touch. A card drops once, keeps its order, persists after reload, and syncs through the
  team server.
- **Readable type scale:** body text is 15–16px, card titles are 15–16px, and no important label,
  pill, badge, menu item or empty state drops under 13px across Board, card detail, Planner,
  Inbox, My cards, Calendar, Dashboard, Reports, Activity, admin/settings and modals.
- **Contrast in light and dark:** white text appears only on dark-enough fills; dark ink is used
  on light list panels, covers, badges and avatars. The Dashboard **Cards per list** title now
  stays inside its panel in normal flow and never floats over content.
- **Compact Boards home:** a smaller header with inline buttons and a slim Workspace pulse strip
  keep Recently viewed and Your boards above the fold at 1440x900 and 1280x800. The landing page
  hero is unchanged.
- **Collections side by side:** each collection is its own column with a header and count, boards
  sit in a wrapping grid, and an empty collection shows a short hint. All / Starred and All boards
  / By collection toggles remain.
- **Compact Inbox:** quick capture stays at the top; filter chips (All / Assigned / Due / Mentions)
  show counts; sections collapse and cap at five rows with **Show more**; a two-column wide layout
  shows about eight cards at once with board, list, due and priority meta on one line.
- **Theme-aware sidebar and one shell:** the sidebar is warm light in light mode and dark in dark
  mode. Home, Board, Inbox, Planner, My cards, Calendar, Dashboard, Reports, Activity and settings
  share the same 232px sidebar, active nav style, 68px top bar and controls; board title and board
  tools sit inside that shell above the board cover.
- **Quiet inline status:** bottom toasts are gone. A small status chip at the right of the top bar
  shows **Moved to Done · Undo**, **Card added** or **Deleted · Undo**, fades after about 4 seconds,
  and never covers cards or the Add a card row. Undo also remains in the card/list menus and the
  top bar. Errors that need a decision show as an inline banner at the top of the pane.
- **Not in this stage:** resizable Inbox/Planner/Board panes and their show/hide bar come next.

## In-app update notice and self-update

- **Update notice:** the workspace Admin sees a small banner, **Kando 1.2.0 is available**, when the public update feed lists a newer release. Non-admin members never see update controls. **What's new** shows the version, release date, title, summary and change list before the Admin chooses **Update now** or **Later**. **Later** hides that version for that Admin until a newer version appears.
- **Admin → Updates:** shows the current Kando version, last checked time, **Check for updates**, the feed URL for transparency, the available release, and the history of applied updates with times and results.
- **Safe self-update:** only after **Update now** and a confirmation, Kando takes a fresh safety backup (`kando backup --label pre-update`), downloads the archive for the current platform, verifies its sha256 against the feed, extracts the new binary into a staging folder next to the running binary, runs the new binary's `version` check and any migration steps listed in the release, keeps the old binary as a rollback file, restarts on the same port and data folder, and confirms the new version is serving. If anything fails, Kando rolls back to the old binary, brings the old version back up, leaves the data untouched, and reports **Update failed, Kando is still on <old version>** with a short reason.
- **Feed:** the server reads `KANDO_UPDATE_FEED` (default `https://nom-nom-hub.github.io/kando-landing/updates.json`) shortly after start and every 6 hours with a plain GET and no telemetry. A sample 1.2.0 feed is in `docs/updates.json`. Network failures are silent in the background; a failed manual check only says **Could not check right now.**
- **Hosted mode:** hosted servers keep working and hide the self-hosted update controls; updates stay with the Kando operator.
- **Permissions:** the updater needs write access to the folder that holds the `kando`/`kando.exe` binary (staging folder, swap and `.rollback` file) and to the data folder for the safety backup. README and SELF-HOSTING.md explain the feed, backup, rollback and permissions.

## Visual, UX and media upgrade

- **Board look:** boards have 15 background themes (12 gradients and 3 textures, including
  **Aurora Mesh** and **Terrazzo Texture**), set in **Board settings → Background**. Lists sit on
  the board as colored, slightly translucent panels with rounded corners and depth.
- **List color:** each list has an accent color from an 8-color palette (Coral, Amber, Lime, Fern,
  Teal, Sky, Iris, Rose) or stays clean by default. The color shows on the list panel and header
  dot, and the list menu marks the current color.
- **Card covers:** a card can show an uploaded image, a color or gradient, or a video link preview
  at the top of the card front. Image covers are full-bleed; video covers have a centered round
  play button. A small button on the cover removes it.
- **Card front:** labels appear as colored pills, due dates change color when due soon, overdue or
  done, member avatars show on the card, and small badges show counts for comments, attachments,
  checklist progress (for example `2/4`) and a description icon. Set items show; unset items hide.
- **Cleaner board tools:** the toolbar keeps the workspace switcher fix and adds member avatars,
  **Share** (opens the existing invite/share flow), a single prominent **Create** button, star,
  filter, visibility, info/settings and board menu, with no clipping. The compact two-row header
  stays on narrow screens.
- **Sidebar:** a theme-aware navigation sidebar (warm light in light mode, dark in dark mode) holds
  **Inbox**, **Planner**, **Boards**, **My cards**, the board list, a small local-first card
  ("Your boards live on your server, not ours") and the private user footer.
- **Smooth board habits:** every list has an inline **Add a card** composer (Enter adds and stays
  open, Esc closes) plus a card count, quick-add **+**, persisted collapse, and a menu for color,
  sort, move, duplicate, Done list and archive. The board ends with **Add another list**.
- **Inbox page:** a private Inbox groups cards assigned to you, cards you watch or where you are
  mentioned, overdue cards, cards due in the next 3 days, and recent activity on your cards. It has
  empty states and its own **Add a card** quick capture into any list in the workspace.
- **Planner:** a week view of cards with due dates across active workspace boards, with previous /
  next week, **This week**, jump-to-card and a guiding empty state.
- **Phones:** a fixed bottom bar holds **Inbox**, **Planner**, **Board** and **Switch boards**. The
  board adds bottom padding so the last list's **Add a card** stays clear of the bar.
- **Quick actions and Undo:** hover a card on desktop for edit title, mark complete, move and copy
  link (off on touch). Moving a card, reordering or moving a list, archiving or deleting shows a
  status chip with **Undo** that restores the previous state; team-board actions restore through
  the server too.
- **Filters, search and shortcuts:** filter by member, label, priority and due state (overdue, due
  soon, due this week, no date) with a clear button and visible active state. Press `/` or
  `Ctrl/Cmd+K` to search cards in the workspace and jump to them. Copy or move a card to another
  board or list. Shortcuts include `N`, `L`, `F`, `/`, `Esc` and `?`, listed in the shortcut sheet.
- **Guiding empty states:** clear next steps on empty board, empty Inbox, empty Planner and empty
  search results.
- **Audio and video:** audio and video attachments play inline in card detail — audio with
  play/pause and a scrubber, video in an HTML5 player. A card with audio shows a speaker/play
  button on the board that plays one clip at a time. Loom, YouTube, Vimeo and direct video links
  get a preview cover and inline player; the preview is fetched only when the link is added and
  saved, and a failed or offline fetch leaves a plain link without blocking the card save. A
  simple **Record voice note** button uses the browser's own recorder and saves the clip as an
  attachment. Everything stays local-first: files live in the browser or on your own server,
  with no third-party uploads or trackers.

## Remote access: QR codes, Tailscale and your own domain

- Open **Admin → Access → Access from other devices** on the server computer. It shows the port
  Kando is listening on and each local network address (for example `http://192.168.1.20:8080`)
  with a Copy button and a QR code. Private LAN addresses come first and are labelled. QR codes
  are made by Kando itself and need no internet or outside service.
- Use a phone camera on the same Wi-Fi to scan the QR code and open Kando on the phone.
- If the server is bound to localhost only (`--bind 127.0.0.1` or `KANDO_BIND=127.0.0.1`), the
  panel shows a clear warning and the safe restart command: `kando serve --bind 0.0.0.0 --port
  8080` (or set `KANDO_BIND=0.0.0.0`). It also has a firewall hint for Windows, macOS and Linux.
- **Remote access** is off by default and stays an explicit admin choice. Kando never opens
  router ports, never uses UPnP, and never makes the server public by itself. The panel has two
  guided paths with checkable steps:
  - **Tailscale (recommended, private):** install Tailscale on the server and phone/laptop, sign
    in to the same tailnet, and use the server's Tailscale address or MagicDNS name. For HTTPS,
    run `tailscale serve --bg http://127.0.0.1:8080` (or `tailscale cert` for a certificate file).
    No router ports need to open. The panel shows the detected Tailscale address when the
    `tailscale` command is installed on the server.
  - **Own domain with HTTPS:** point a domain at your network, run a reverse proxy with the
    copyable Caddy or nginx example (WebSocket and live-update support included), set
    `KANDO_BASE_URL=https://...`, and forward port 443. Opening a port needs a strong Admin
    password, HTTPS and an up-to-date Kando server. The panel warns about this.
- The setup wizard mentions the same-Wi-Fi step and points to **Admin → Access** for remote
  access. The checklist adds **Open Kando on another device**.
- Invite links use `KANDO_BASE_URL` when set; otherwise they use the address the Admin is using.
  Sync, live updates and app assets work from LAN, Tailscale and public HTTPS addresses.

## What to download

Pick the file for your computer from the files below this text.

| Your computer | Download this file | How to start it |
| --- | --- | --- |
| Windows 10 or 11 (64-bit) | `kando-{{VERSION}}-windows-amd64.zip` | Unzip the folder, open it, and double-click `start-kando.cmd`. Or run `.\kando.exe serve` in PowerShell. |
| macOS with Apple chip (M1, M2, M3, M4) | `kando-{{VERSION}}-macos-arm64.tar.gz` | Double-click the file to unpack it, then run `./kando serve` in Terminal inside that folder. |
| macOS with Intel chip | `kando-{{VERSION}}-macos-amd64.tar.gz` | Double-click the file to unpack it, then run `./kando serve` in Terminal inside that folder. |
| Linux (64-bit Intel or AMD) | `kando-{{VERSION}}-linux-amd64.tar.gz` | Run `tar -xzf kando-{{VERSION}}-linux-amd64.tar.gz`, then `./kando serve`. |
| Linux (ARM64, for example Raspberry Pi 4 or 5 with a 64-bit system) | `kando-{{VERSION}}-linux-arm64.tar.gz` | Run `tar -xzf kando-{{VERSION}}-linux-arm64.tar.gz`, then `./kando serve`. |

`SHA256SUMS.txt` lists the SHA-256 checksum for every file so you can check your download.

### The fastest path: one command

These scripts download the right file for your computer, check its checksum, install it and start
the server.

- **Windows (PowerShell):**
  ```powershell
  irm https://raw.githubusercontent.com/Nom-nom-hub/kando/main/scripts/install.ps1 | iex
  ```
- **Linux or macOS (Terminal):**
  ```bash
  curl -fsSL https://raw.githubusercontent.com/Nom-nom-hub/kando/main/scripts/install.sh | bash
  ```

If the GitHub repository is private, download the release file from the Releases page with your
GitHub account, or set `KANDO_GITHUB_TOKEN` before you run a script.

## Run it for the first time

1. Start the server. The window prints `Local: http://localhost:8080` and, on a network, a
   `Network: http://192.168.x.x:8080` address.
2. Open `http://localhost:8080` in your browser. The setup wizard walks you through four steps:
   create the first admin account, name your server, choose open sign-up or invite-only, and copy
   the address to share with your team. On a local network the wizard shows the network address.
   If the server is bound to localhost only, it shows the restart command for same-Wi-Fi access.
3. Finish setup. The checklist then offers the next steps: invite teammates, open Kando on
   another device through **Admin → Access**, download your first backup, and connect a custom
   domain if you want one.
4. Open **Admin → Get your team in** to copy one-time invite links, switch sign-up between open and
   invite-only, and see the free plan note. Open **Admin → Access** for LAN addresses with QR
   codes and the Tailscale or own-domain HTTPS guides.
5. To add a second computer or a server, keep the same data folder. On Windows the default is
   `%LOCALAPPDATA%\Kando\data`. On Linux and macOS it is `./kando-data` when you run the binary by
   hand, or `~/.local/share/kando/data` with the install script.

## Upgrades and data

- Stop the server, keep your data folder, replace the app with the new release, and start it
  again. Your accounts, boards, uploads and backups stay in the data folder.
- `kando backup` and `kando restore` work from the command line. Admin → Backups downloads,
  writes and restores backups in the browser.
- Plans are Free, Pro and Team. Self-hosted Kando is free for up to 10 active users. A Team
  license key at the same flat $30 per month unlocks unlimited active users. An expired key or a
  downgrade never locks or deletes your data.

## More help

- [SELF-HOSTING.md](https://github.com/Nom-nom-hub/kando/blob/main/SELF-HOSTING.md) covers Windows,
  Linux and macOS steps, running on a LAN, remote access with Tailscale or your own domain with
  HTTPS, backups and restore, upgrades, and the 10 active user limit.
- [README.md](https://github.com/Nom-nom-hub/kando/blob/main/README.md) covers the full feature set,
  hosted mode, tests and checks.

## Checksums

Every archive is built by GitHub Actions from the tagged source. `SHA256SUMS.txt` is in the release
files. The built files contain the web app, so `server/web` does not need to be built on your
computer.
