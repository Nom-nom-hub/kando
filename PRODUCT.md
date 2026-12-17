# Kando — Product Notes

## What it is

Kando is a free, local-first, single-user kanban app for the browser. It gives one person a calm place to plan projects, move work forward, and see what needs attention next. It has its own name, brand, wording, illustrations, and warm light theme. It does not use Atlassian or Trello names, logos, assets, fonts, copy, or colours.

## What is included

### Workspace home
- Boards shown as cards with a cover, title, description, list and card counts, and a starred flag.
- Create a board with a title, optional short description, and one of 8 cover presets: Sunset Clay, Quiet Grove, Soft Iris, Golden Hour, Sea Glass, Rose Quartz, Midnight Ink, and Lime Meadow.
- Rename a board inline, change its cover, star or unstar it, and delete it with confirmation.
- Filter boards by All or Starred.
- A workspace pulse panel shows board, card, starred, and due/overdue counts plus checklist progress.
- Empty workspace state with actions to create a first board or restore the sample boards.

### Board view
- Lists in a horizontal row, each with a title, card count, and menu.
- Add, rename, reorder, and delete lists. Deleting a list removes its cards and is undoable from the toast for 8 seconds.
- Add, rename, reorder, move, and delete cards. Deleting a card is undoable from the toast for 8 seconds.
- Drag cards to reorder inside a list or move between lists. Drag lists to reorder them. Order persists after reload.
- Keyboard-accessible moves: card menus have Move up, Move down, Move left, and Move right; list menus have Move list left and Move list right. Drag handles also support keyboard drag.
- Empty board state with a first-list form.
- Board canvas uses the selected cover gradient and matching original line art.

### Card detail
- Opens in a modal; full-screen on phone widths.
- Title, multiline description, fixed set of 8 labels (multiple per card), due date with overdue and today styling, checklist with tick boxes and progress, and comments.
- Comments show the local author name and a readable time; the newest comment appears first.
- Card front shows label chips, due badge, checklist count, comment count, and a description marker.
- Changes save as you type.

### Search
- One search box in the header.
- On the home page it searches cards across all boards; on a board it searches that board.
- Matches card titles and descriptions, shows the board and list for each result, and jumps to the card with a short highlight.

### Small details
- Double-click or press Enter on a title to edit it; Enter saves and Escape cancels.
- Escape closes modals and menus.
- Deleting a board and resetting sample data use confirmation dialogs.
- Reset sample data restores the three original sample boards.
- Settings hold the local display name (default “You”) used for new comments.

### Responsive layout
- Full layout at 1440 wide.
- Usable tablet layout at 768 wide.
- Phone layout at 390 wide: lists scroll sideways, the header compacts, and the card modal fills the screen.

### Accessibility and quality
- Visible keyboard focus styles, labelled buttons and inputs, semantic headings, and a focus trap in modals.
- Text and controls use contrast-checked colours on the warm light palette.
- No console errors in the checked flows, no broken images, and no sideways page scroll on the home page.
- Offline use after the first online load of the production build.

## Design and brand

- **Theme**: warm light. Canvas `#F3EFE6`, ink `#1C231F`, ember accent `#D4522D` / `#B94120`, fern green for positive states.
- **Type**: Fraunces Variable for display headings and Manrope Variable for interface text, both bundled locally.
- **Mark**: custom K tile with an ember dot.
- **Covers**: 8 gradients with original abstract SVG art (sun, peaks, orbit, arch, tide, bloom, grid, dunes).
- **Labels**: Coral, Amber, Lime, Fern, Teal, Sky, Iris, Rose, each with a tinted chip style.
- **Sample workspace**: Product launch (starred), Studio ops, and Reading shelf, with realistic cards, checklists, labels, due dates, and comments.

## Limits and out of scope

- Single user only. There are no accounts, login, sharing, collaboration, or live sync between devices or tabs.
- Data stays in this browser profile. Clearing site data removes it. There is no import or export yet.
- No file attachments, cover images, or rich text/Markdown in descriptions or comments.
- No inbox-style capture, calendar view, timeline, automation, or integrations.
- Labels are a fixed set of 8; you cannot add or rename labels.
- Checklist items can be added, ticked, and removed. Comments can be added, but they cannot be edited or deleted.
- Board descriptions are set when a board is created and cannot be edited later.
- Cards can move between lists on the same board, not between boards.
- Due dates are dates only, with no times, reminders, or notifications.
- Search is a simple case-insensitive text match on titles and descriptions; there is no advanced filter syntax.
- Offline support applies to the production build after the first online load. The dev server does not register the service worker.
- Tested in Chromium. Other modern browsers should work but were not verified.
