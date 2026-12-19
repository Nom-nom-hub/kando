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
- **Updates (local mode):** the local workspace uses the existing update feed. When a newer release is available, the usual update notice appears inside the app for the workspace Admin, with **What's new**, **Update now** and **Later**. Kando only notifies you; it downloads and installs an update when you click **Update now**, after taking a safety backup.
- **Installer:** a per-user Windows installer (`Kando-Setup-1.2.4.exe` for this desktop release; future builds use `Kando-Setup-<version>.exe`). It installs under your user account without Administrator rights, adds a Start Menu shortcut, offers a desktop shortcut and has a normal uninstaller in **Settings → Apps**.
- **Uninstall:** removes the app and its programs. The uninstaller asks whether to remove your Kando data too; **No** is the default, so your boards and the saved desktop mode in `%APPDATA%\Kando` are kept unless you choose to delete them.

Local browser mode, self-hosted team servers and hosted mode are unchanged. The desktop app is an extra way to run Kando.

## SmartScreen and code signing

The installer is **not code-signed** yet. On a PC that has never seen Kando, Windows SmartScreen can show:

> Windows protected your PC

Choose **More info**, then **Run anyway** to continue. This is expected for a new unsigned app.

Code signing removes that prompt. A standard organisation-validated (OV) code-signing certificate costs roughly US$200–$400 per year, and an extended-validation (EV) certificate or a cloud signing service costs more. Signing also needs to be kept up to date and the private key stored safely. The installer is unsigned for now, and this document does not claim otherwise.

## What is checked where

- Node tests on Linux cover the desktop shell logic: free port pick, `%APPDATA%\Kando` data folder, sidecar start and stop, close-to-tray behaviour, start-on-sign-in options, local/cloud mode persistence, the hosted URL and persistent cloud partition, the start screen copy and the offline retry screen, plus a real sidecar run that signs in, reads the update notice and shuts down cleanly.
- The Windows workflow builds the Go sidecar, loads the app in Electron in a smoke test (first-launch start screen, then the local workspace), runs the sidecar integration test, and builds the NSIS installer on `windows-latest`. The installer itself is uploaded as a workflow artifact.
- Electron can also run headless on Linux to check the first-launch start screen and the cloud offline screen. Installing and running the installer on a real Windows desktop, tray behaviour, Start Menu and desktop shortcuts, start-on-sign-in and the uninstaller data prompt are checked on a Windows PC after the workflow artifact is available.

## Build files

- `desktop/main.cjs` — Electron main process: window, tray, local/cloud mode, offline screen, sign-in setting, update notice host.
- `desktop/lib.cjs` — pure helpers for the sidecar, data folder, port pick, saved mode, cloud URL and partition, close behaviour and start-on-sign-in.
- `desktop/preload.cjs` — small bridge for the local start and offline screens only. Cloud and local app windows do not use a preload script.
- `desktop/start.html` — first-launch choice screen.
- `desktop/offline.html` — cloud offline screen with Retry.
- `desktop/test/` — Node tests and the real-sidecar integration test.
- `server/internal/server/desktop.go` — desktop mode on the Go server: local account and workspace on first launch, one-time desktop sign-in and clean shutdown.
- `.github/workflows/desktop.yml` — Windows build, smoke test, integration test and installer artifact.
