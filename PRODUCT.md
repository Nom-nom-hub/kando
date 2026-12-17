# Kando — Product Notes

## What it is

Kando is a free, local-first, single-user kanban app for the browser. It gives one person a calm place to plan projects, move work forward, and see what needs attention next. It has its own name, brand, wording, illustrations, and warm light theme, plus an optional dark theme. It does not use Atlassian or Trello names, logos, assets, fonts, copy, or colours.

## What is included

### Workspace home
- Boards shown as cards with a cover, title, description, list and card counts, and a starred flag.
- Create a board with a title, optional short description, and one of 12 backgrounds: Sunset Clay, Quiet Grove, Soft Iris, Golden Hour, Sea Glass, Rose Quartz, Midnight Ink, Lime Meadow, Violet Dusk, Deep Lagoon, Warm Sand, and Linen Texture.
- **New from template** opens a gallery of six ready boards: **Kanban**, **Sprint**, **Weekly planner**, **Content calendar**, **Job hunt**, and **Trip plan**. Each comes with realistic lists, cards, labels, checklists, and relative due dates.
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
- **Attachments**: add files from the device up to 10 MB each. Images show a thumbnail preview; other files show name, size, and a download link. Attachments can be deleted. Files are stored locally in IndexedDB as data URLs.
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
- **Command palette**: `Ctrl/Cmd+K` opens a searchable menu for creating cards, lists, and boards, switching boards, switching views, opening settings, toggling theme and density, exporting, and more.
- **Shortcut sheet**: `?` opens the full list.
- Shortcuts: `N` new card in the focused list, `L` new list, `/` focus search, `Q` quick capture, `1`–`4` switch Board/List/Calendar/Archive views, `Esc` closes, `Enter` saves or opens, `Space` picks up or drops with the keyboard.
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
- Phone layout at 390 wide: lists scroll sideways, the header compacts, the card modal fills the screen, List view becomes stacked cards, and Calendar view scrolls inside its panel. No sideways page overflow.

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
- **Sample workspace**: Product launch (starred), Studio ops, and Reading shelf, with realistic cards, checklists, labels, members, due dates, comments, and activity.

## Limits and out of scope

- Single user only. There are no accounts, login, sharing, collaboration, or sync between devices or browser profiles.
- Cross-tab sync works between tabs in the same browser profile through `BroadcastChannel` and storage events; it is not a server sync.
- Data stays in this browser profile. Clearing site data removes it. Export a JSON backup first if you want a copy.
- Attachments and uploaded covers are stored as data URLs in IndexedDB. Each file is capped at 10 MB; total workspace size is limited by the browser's storage quota.
- Markdown supports bold, italic, headings, bullet and numbered lists, links, inline code, and fenced code blocks. Raw HTML is escaped and only http, https, mailto, and relative links are allowed. Tables, images, and task lists are not rendered.
- Comments can be edited and deleted by the local user; there are no threaded replies or mentions.
- Labels and members are per board. Moving a card to another board maps labels and members by id or matching name, and drops ones that do not exist on the target board.
- Due dates are dates only, with no times, reminders, or notifications.
- Search is a simple case-insensitive text match on titles and descriptions; filters are per board and reset when you leave the board.
- Offline support and install apply to the production build after the first online load. The dev server does not register the service worker.
- Tested in Chromium. Other modern browsers should work but were not verified.
