# Kando {{VERSION}} — Desktop updates, clearer notices and more templates

Kando 1.2.5 gives the Windows desktop app its own update check, notice, download, checksum check and silent installer relaunch. The web app and self-hosted server are also version 1.2.5, with clearer empty-workspace notices, corrected billing copy and a larger template gallery.

## Windows desktop app update

- The desktop shell checks for a newer desktop version in both local and cloud mode, shortly after the window is ready and again every 6 hours.
- It uses the update feed at `https://kando.here/updates.json` by default, and `KANDO_UPDATE_FEED` can override the feed for testing. It reads the desktop/Windows installer entry: version, notes, installer URL and SHA256.
- If the feed has no desktop entry, it falls back to the public GitHub latest release API for `Nom-nom-hub/kando`. It sends a `User-Agent`, needs no token, uses the asset `Kando-Setup-<version>.exe` and reads its hash from `SHA256SUMS.txt`.
- When a newer version exists, a clean child window drawn by the shell shows the new version, short bullet lines from the release notes, and **Update now** and **Later**. It works over the cloud page at `https://app.kando.here` without injecting scripts into the page.
- **Later** remembers the dismissed version in `%APPDATA%\Kando\desktop-update-dismissed.json`, so the same version does not nag on every launch. A newer version shows later.
- Nothing is downloaded or installed without clicking **Update now**. Then the installer downloads to a temp folder with progress shown, and its SHA256 is checked against the feed value or `SHA256SUMS.txt`. If the hash does not match, Kando deletes the file and shows a plain error; it never runs it.
- When the hash matches, Kando stops the local server when local mode is on, quits, runs the installer silently with NSIS `/S`, and opens the new app again in the same saved mode. Boards and data in `%APPDATA%\Kando` stay untouched.
- The existing hosted/server Admin update notice is unchanged.

## Installer and upgrade notes

- The installer is a per-user NSIS installer (`Kando-Setup-{{VERSION}}.exe`). It needs no Administrator rights, adds Start Menu and desktop shortcuts, and includes an uninstaller that asks whether to remove your Kando data.
- **The Windows installer is not code-signed.** Windows SmartScreen may show “Windows protected your PC” on a new PC. Choose **More info**, then **Run anyway**. Code signing is not included in this release.
- Existing local desktop installations keep their boards, saved mode and data in `%APPDATA%\Kando`.

## Web app and server 1.2.5

- Create-a-board notices clear as soon as a board exists, and the empty states follow create, import, delete and undo.
- The footer tells the truth in each mode: local boards stay in this browser, and hosted boards sync to the workspace.
- Billing shows Pro at `$39 / year`, hides the renewal row for Free, and keeps Team and Pro wording consistent.
- The template gallery has 26 ready boards across work, life, home, school and research, with search and category filters.
