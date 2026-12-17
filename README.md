# Kando

Kando is a calm, local-first kanban workspace that runs entirely in your browser. It is a single-user board app with no accounts, no login, no AI, no paid APIs, and no cloud service. Your boards live in IndexedDB on this device.

## Quick start

```bash
npm install
npm run dev
```

- Start command: `npm run dev`
- URL: http://localhost:5173
- Port: `5173` (strict; Vite fails if the port is taken)

The first open seeds three sample boards: **Product launch**, **Studio ops**, and **Reading shelf**. Use **Reset sample data** in the footer or Settings to restore them at any time.

## Production build and offline use

```bash
npm run build
npm run preview
```

- `npm run build` runs the TypeScript check and writes the production bundle to `dist/`.
- `npm run preview` serves the build at http://localhost:4173 (port `4173`).
- Offline support is enabled in the production build only. After the first online load finishes, a service worker caches the app shell, styles, scripts, and fonts. Reloads and navigation then work without a network connection.
- The dev server (`npm run dev`) does not register the service worker.

## Tests and checks

```bash
npm run typecheck   # TypeScript, no emit
npm test            # Vitest: board/card state logic and IndexedDB persistence
npm run test:e2e    # Playwright: two end-to-end browser flows
```

- Unit tests cover board, list, and card creation; moving and reordering; checklist items; comments; labels; due dates; search; undo snapshots; and IndexedDB save/load.
- Playwright needs Chromium: `npx playwright install chromium`. The config starts the dev server automatically on port `5173` if it is not already running.
- The end-to-end flows cover creating a board, adding lists and cards, dragging cards across lists and within a list, moving a card with the menu, editing the card, reloading to confirm persistence, plus home actions, search jump, undo, settings, and reset.

## Screenshots

Real captures from the running app are in [`screenshots/`](screenshots):

| File | What it shows |
| --- | --- |
| `home-1440.png` | Workspace home at 1440 wide |
| `board-1440.png` | Board view at 1440 wide |
| `card-detail-1440.png` | Card modal: title, labels, due date, description, checklist |
| `card-detail-activity-1440.png` | Card modal scrolled to the activity and comments |
| `drag-card-1440.png` | Card drag state with overlay and highlighted target list |
| `drag-list-1440.png` | List drag state with overlay |
| `board-768.png` | Board at 768 wide |
| `board-390.png` | Board at 390 wide (lists scroll sideways) |
| `card-detail-390.png` | Full-screen card modal at 390 wide |
| `home-390.png` | Home at 390 wide |
| `empty-home-1440.png` | Empty workspace state |
| `empty-board-1440.png` | Empty board state |
| `search-empty-1440.png` | Search with no matches |

Regenerate them with the dev server running:

```bash
npm run screenshots
```

Set `KANDO_URL` to capture from another URL, for example `KANDO_URL=http://127.0.0.1:4173 npm run screenshots`.

## Using Kando

- **Workspace home**: create a board, rename it inline, change its cover from 8 presets, star or unstar it, and delete it with confirmation. Filter boards by All or Starred.
- **Board**: add, rename, reorder, and delete lists. Add, rename, reorder, move, and delete cards. Drag cards inside a list or between lists, and drag lists to reorder them.
- **Keyboard moves**: every card menu has Move up, Move down, Move left, and Move right. Every list menu has Move list left and Move list right. Drag handles also support keyboard drag with Space, arrow keys, and Space to drop.
- **Card detail**: edit the title, description, labels (8 fixed colours, multiple per card), due date, checklist, and comments. Comments use the local display name from Settings (default “You”).
- **Card front**: shows label chips, due badge (with overdue styling), checklist progress, comment count, and a description marker.
- **Search**: the header search box filters cards by title and description. On the home page it searches every board; on a board it searches that board. Pick a result to jump to the card and highlight it.
- **Undo**: deleting a card or list shows a toast with Undo for 8 seconds. Deleting a board and resetting sample data use confirmation dialogs.
- **Editing**: double-click a title, or focus it and press Enter, to edit. Press Enter to save and Escape to cancel. Escape closes modals and menus.
- **Settings**: change the local display name and reset sample data.

## Data and privacy

- Everything is stored in IndexedDB database `kando-local` (object store `workspace`).
- Every change saves automatically. Writes are queued so an older save cannot overwrite a newer one.
- Nothing is sent to a server. There are no analytics, accounts, or network calls at runtime.
- Clearing site data for the app removes your boards. There is no export or import yet.

## Tech stack

- React 19, TypeScript, Vite 8, Tailwind CSS 4
- dnd-kit for drag and drop
- `idb` for IndexedDB
- Fraunces and Manrope variable fonts, bundled with `@fontsource-variable` (no runtime font requests)
- Vitest and fake-indexeddb for logic tests
- Playwright for end-to-end tests and screenshots

## Project layout

```
src/
  App.tsx                 App shell, routing, load/save, dialogs, undo toasts
  components/             Home, board, lists, cards, card modal, dialogs, header
  lib/
    boardState.ts         Pure immutable state functions
    boardState.test.ts    State logic tests
    storage.ts            IndexedDB wrapper and write queue
    storage.test.ts       Persistence tests
    search.ts             Card search
    sampleData.ts         First-run sample workspace
    backgrounds.ts        Cover presets and SVG art
    labels.ts             Fixed label palette
    date.ts               Due-date and timestamp formatting
    offline.ts            Service worker registration and shell caching
  index.css               Theme tokens, base styles, animations
public/
  sw.js                   Offline shell service worker
  favicon.svg             Kando mark
e2e/
  kando.spec.ts           Playwright end-to-end flows
scripts/
  capture-screenshots.mjs Screenshot capture script
screenshots/              Captured app screenshots
```

See [PRODUCT.md](PRODUCT.md) for features, design choices, and limits.
