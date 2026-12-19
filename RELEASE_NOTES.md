# Kando {{VERSION}} — Windows updates that finish, a better calendar and full-width pages

Kando 1.2.7 fixes Windows auto-updates and brings every fix since 1.2.6: a compact top bar, an upgraded calendar, readable page headers, cloud workspace creation, and full-width pages with even side padding. The web app and self-hosted server are version 1.2.7.

## Windows desktop updates

- The Windows updater now installs the new version, opens Kando again in the same mode (local or cloud), and checks that the app reports the new version. If an update fails, Kando opens with a clear message and a download link.
- The update window follows your light or dark theme, including the system theme, and changes with it while open.
- The installer is a one-click per-user NSIS setup (`Kando-Setup-{{VERSION}}.exe`). It needs no Administrator rights, adds Start Menu and desktop shortcuts, and keeps your boards and data in `%APPDATA%\Kando`.
- Install Kando 1.2.7 by hand once. After that, updates install from inside the app.
- The Windows installer is not code-signed. Windows SmartScreen may show “Windows protected your PC” on a new PC. Choose **More info**, then **Run anyway**.

## Calendar

- The board calendar has Month, Week and Day views.
- Filters work in the calendar, so you can focus on the cards you need.
- Drag a card to another day to change its due date. Cards that span several days show across their dates.

## Compact top bar and profile menu

- The top bar is more compact and leaves more room for your boards.
- Plan & billing, Settings and Admin now live in your profile menu.

## Readable page headers

- Page headers use stronger contrast and are easier to read, including the Dashboard header over board backgrounds.
- The desktop header and pane bar are tighter.

## Cloud workspaces

- You can create a new workspace in the cloud app. Kando saves the workspace on the server and opens it for you.

## Full-width pages

- Pages use the full width of your window on wide screens, with even side padding from phones to large monitors.
- Top bars and page content share the same left and right edges.
- Only narrow things stay centered: dialogs, forms, short text and empty states.

## More fixes

- Learn videos and links now load in the demo build, and the Learn section picker stays in view on phones.
- Filter bars and toolbars wrap cleanly on phones and do not push board content off screen.
