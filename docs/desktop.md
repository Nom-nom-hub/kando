# Kando desktop app (Windows)

Kando for Windows is a real desktop app: it opens in its own window, not a browser tab. It can run your boards on this PC with the bundled Kando Go server, or open Kando cloud in the same window so you can sign in to your `kando.here` account and hosted workspaces. You do not need to run any commands or install Go, Node or a database.

## First launch: local or cloud

On first launch the app shows a start screen inside the desktop window with two choices:

- **Use Kando on this PC** — keeps your boards on this PC, with no account. This is the local workspace from earlier releases: it starts the bundled Kando Go server on `127.0.0.1` with a free port, so it does not collide with a self-hosted server on port 8080, and it signs you in to the local workspace.
- **Sign in to Kando cloud** — opens `https://app.kando.here` in the same app window. The normal hosted sign in and sign up live there. No scripts are injected and nothing is proxied.

The choice is saved in `%APPDATA%\Kando\desktop-mode.json`. After you choose:

- **Local:** later launches open the local workspace directly, just like before, with no start screen.
- **Cloud:** later launches open `https://app.kando.here` directly. If the session has expired, the normal hosted sign in page shows there.

The cloud window uses Electron's persistent `persist:kando-cloud` partition, so the session is kept between launches.

**Start Kando when I sign in** restores the saved local or cloud mode without showing the start screen again.

## What it does

- **Own window:** 1280 × 820 by default, with a 960 × 640 minimum. The title is `Kando` and the icon is the Kando K tile in ink, paper and ember.
- **Local data stays on your PC:** in local mode the server data folder is `%APPDATA%\Kando`. Boards, accounts, settings, backups and update history live there. The bundled server binds to `127.0.0.1`; other devices cannot reach it.
- **Cloud mode:** the window loads `https://app.kando.here` directly. Links to other sites open in your normal browser. If the PC goes offline, the window shows a simple offline message with **Retry** and never falls back to the local workspace.
- **Close and tray:** closing the window keeps Kando running in the notification area (tray) in both modes. Right-click the tray icon for **Open Kando**, **Use this PC (local)**, **Sign in to Kando cloud**, **Start Kando when I sign in** and **Quit**. The two mode items are checked against the current mode; choosing the other one saves the choice and restarts the window into that mode. **Quit** stops the local server cleanly when it is running, then exits.
- **Start on sign-in:** tick **Start Kando when I sign in** in the tray menu to launch Kando when you sign in to Windows. Untick it to stop.
- **Updates (local workspace):** the local workspace still uses the existing server update notice for the workspace Admin, with **What's new**, **Update now** and **Later**. That hosted/server update notice is unchanged. It is separate from the desktop app update described next.
- **Installer:** a per-user Windows installer (`Kando-Setup-1.2.6.exe` for this desktop release; future builds use `Kando-Setup-<version>.exe`). It installs under your user account without Administrator rights, adds a Start Menu shortcut, offers a desktop shortcut and has a normal uninstaller in **Settings → Apps**.
- **Uninstall:** removes the app and its programs. The uninstaller asks whether to remove your Kando data too; **No** is the default, so your boards and the saved desktop mode in `%APPDATA%\Kando` are kept unless you choose to delete them.

Local browser mode, self-hosted team servers and hosted mode are unchanged. The desktop app is an extra way to run Kando.

## Desktop self-update

The desktop shell updates itself in both local and cloud mode. It does not inject scripts into `https://app.kando.here` and does not proxy the cloud page.

### When it checks

- The app checks shortly after the main window is ready, then again every 6 hours.
- The default feed is `https://kando.here/updates.json`.
- `KANDO_UPDATE_FEED` overrides the feed URL for testing or a mirror. Set `KANDO_UPDATE_FEED=off` to turn desktop update checks off.
- The desktop entry in the feed is `downloads["windows-desktop"]` inside a release: `url` (the installer), `sha256`, optional `size`, and optional `version`. Notes come from the entry's `notes` or `changelog`, or from the release `changes`, `summary` and `title`. A top-level `desktop` object with the same fields is also accepted. Server archives such as `downloads["windows-amd64"]` are not used for the desktop app.
- If the feed has no desktop entry, or the feed cannot be read, the app falls back to the public GitHub latest release API at `https://api.github.com/repos/Nom-nom-hub/kando/releases/latest`. It sends a `User-Agent` and needs no token. It uses the release asset `Kando-Setup-<version>.exe` and reads the matching hash from the release asset `SHA256SUMS.txt`. Release notes come from the release body.

### The notice

- When a newer version exists, a child window drawn by the shell shows the new version, a short bullet list of what changed, and **Update now** and **Later**.
- The notice is a separate shell window over the main window. It works in local mode and over the loaded cloud page without adding a preload script or injecting anything into the page. The shell reads the current resolved Kando theme (light or dark, including system) from the main window, passes it to the notice before first paint and sets the window background to match. The notice follows later theme changes while it is open.
- **Later** closes the notice and saves the dismissed version in `%APPDATA%\Kando\desktop-update-dismissed.json`. The same version does not show again on later launches or checks. A newer version shows later.
- Nothing is downloaded or installed until you click **Update now**.

### Update now

1. The installer downloads to a temporary folder (`Kando-Update` under the Windows temp folder) with a progress bar and byte counts.
2. The shell checks the file's SHA256 against the feed value or the GitHub `SHA256SUMS.txt` value. If it does not match, the shell deletes the file and shows a plain error. It never runs that file.
3. When the hash matches, the shell starts the update helper and only then stops the local sidecar and quits the app and tray. The helper waits for the old app to exit, runs the per-user one-click NSIS installer silently with `/S`, checks the installer exit code, verifies the installed `Kando.exe` version matches the new version, then opens the app again with the same mode (local or cloud). It uses the same per-user install folder and Start menu/desktop shortcuts as before, so the old version is replaced.
4. If the installer or relaunch fails, the helper starts Kando again with an error flag. Kando shows a clear update error and a link to download the installer from `https://kando.here`. If the helper cannot start at all, the current app stays open and shows the error and link instead of quitting. The update notice also shows the download link for download, checksum and installation errors.
5. The boards and data in `%APPDATA%\Kando` are not changed by the update. The new app keeps the saved mode, boards and local workspace.

The installer is still not code-signed. SmartScreen can show a warning when the installer is started; the silent `/S` install does not add a signature.

## SmartScreen and code signing

The installer is **not code-signed** yet. On a PC that has never seen Kando, Windows SmartScreen can show:

> Windows protected your PC

Choose **More info**, then **Run anyway** to continue. This is expected for a new unsigned app.

Code signing removes that prompt. A standard organisation-validated (OV) code-signing certificate costs roughly US$200–$400 per year, and an extended-validation (EV) certificate or a cloud signing service costs more. Signing also needs to be kept up to date and the private key stored safely. The installer is unsigned for now, and this document does not claim otherwise.

## What is checked where

- Node tests on Linux cover the desktop shell logic: free port pick, `%APPDATA%\Kando` data folder, sidecar start and stop, close-to-tray behaviour, start-on-sign-in options, local/cloud mode persistence, the hosted URL and persistent cloud partition, the start screen copy and the offline retry screen, plus a real sidecar run that signs in, reads the update notice and shuts down cleanly.
- Desktop update unit tests cover semantic version comparison, feed parsing for the desktop/Windows entry, GitHub latest-release fallback parsing with `SHA256SUMS.txt`, feed-to-GitHub fallback without a token, SHA256 verification, download progress and cleanup, dismissed-version memory, the one-click NSIS config, the Windows `/S` update helper with version check, mode arguments and failure path, theme resolution, and the themed update notice page.
- The Windows workflow builds the Go sidecar, runs typecheck, Vitest and desktop tests, runs the headless Electron smokes for the first-launch local workspace and the cloud offline screen, runs the real sidecar integration test, and builds the NSIS installer on `windows-latest`. The installer is uploaded as a workflow artifact.
- Electron can run headless on Linux to check the first-launch start screen, the cloud offline screen and the desktop update notice over the cloud window (`--smoke-test --smoke-update`, with a local test feed and **Later** memory). Installing and running the installer on a real Windows desktop, tray behaviour, Start Menu and desktop shortcuts, start-on-sign-in, the actual silent `/S` update and relaunch, and the uninstaller data prompt are checked on a Windows PC after the workflow artifact is available.

## Build files

- `desktop/main.cjs` — Electron main process: window, tray, local/cloud mode, offline screen, sign-in setting, desktop update checks, notice window, progress, hash check, installer launch and relaunch.
- `desktop/lib.cjs` — pure helpers for the sidecar, data folder, port pick, saved mode, cloud URL and partition, close behaviour, start-on-sign-in, version compare, feed/GitHub parsing, hash verification, download, dismissed-version memory and the Windows update helper.
- `desktop/preload.cjs` — small bridge for the local start, offline and update notice screens only. Cloud and local app windows do not use a preload script.
- `desktop/start.html` — first-launch choice screen.
- `desktop/offline.html` — cloud offline screen with Retry.
- `desktop/update.html` — desktop update notice with what's new, progress, error and **Update now** / **Later**.
- `desktop/test/` — Node tests, update tests and the real-sidecar integration test.
- `server/internal/server/desktop.go` — desktop mode on the Go server: local account and workspace on first launch, one-time desktop sign-in and clean shutdown.
- `.github/workflows/desktop.yml` — Windows build, smoke tests, integration test and installer artifact.
