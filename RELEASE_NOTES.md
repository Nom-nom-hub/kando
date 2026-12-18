# Kando {{VERSION}} — full mobile redesign, no-sidebar workspace and searchable board switcher

Kando 1.2.2 is a large release. It removes the desktop left sidebar, adds a searchable board switcher and full-width workspace panes, fixes update notices, and gives every phone page a full mobile redesign.

## Workspace and navigation

- The desktop left sidebar is removed. The board workspace now uses the full window width, with a clean top bar and a dedicated board switcher.
- The Inbox, Planner and Board panes sit side by side on desktop with draggable dividers, saved widths, keyboard resizing, double-click reset and smooth open and close transitions.
- Drag a pane divider deep into its neighbour to close that pane like a drawer. A hint shows before release, the closed state is shown, and the pane reopens from its toggle button or the phone bottom bar.
- The board switcher opens from the top bar on every view and on phones. It shows the current board, puts Recent boards first, then Starred and All boards, filters by title and description as you type, and supports keyboard navigation and an All boards link.
- The normal app footer shows the real version, for example **Kando · v1.2.2**. The **Reset sample data** link is removed from the normal app footer. It stays in Settings and in demo builds.

## Update notice fixes

- **Try again** in the update dialog opens the confirm box again with a clean state.
- A failed update result is hidden after that version is installed or a newer release is found, and stays only in history.
- If a stored archive URL returns 404 or 410, the server re-fetches the update feed once and retries the same version with fresh sha256 and size checks before it records a failure.

## Full mobile redesign (360–430 CSS px)

- **Compact top bar:** a single 64px row with home, the board switcher, search and the Workspace menu. It never wraps or overflows. Team Admin and Sign out live in Settings on phones.
- **Filters in a bottom sheet:** filters, search, sort, view toggles and segmented controls collapse into one Filter or Search button with an active-count badge. The bottom sheet has clear Reset and Apply buttons. Active filters show as small removable chips in one scrollable row.
- **Boards home:** a single column of thumb-sized cards. Several boards are visible on the first screen, with no overlap.
- **Board view:** one full-width list at a time with a scrollable list-tab row and a clear list title. Cards are readable and drag with touch. The bottom nav never covers the last card.
- **Readable pages:** Inbox, My cards, Planner, Calendar, Dashboard, Reports, Activity, Archive, Settings and Admin use rows with nothing under 13px on phones, 44px touch targets and no horizontal page scroll. Day and week views fit the phone width.
- **Card detail and dialogs:** full-screen sheets on phones with a scrollable body, sticky bottom action bar, inline media and an easy close button. Secondary actions sit in an overflow menu where needed.
- **Bottom nav:** safe-area padding, a clear active state and no overlap with content.
- Quick card actions show directly on touch screens instead of hover only.

## Release files

- `kando-1.2.2-windows-amd64.zip`
- `kando-1.2.2-linux-amd64.tar.gz`
- `kando-1.2.2-linux-arm64.tar.gz`
- `kando-1.2.2-macos-amd64.tar.gz`
- `kando-1.2.2-macos-arm64.tar.gz`
- `SHA256SUMS.txt`

Every archive is built by GitHub Actions from the tagged source and includes the web app.
`SHA256SUMS.txt` lists the SHA-256 checksum for every file.
