# Kando desktop app (Windows)

Kando for Windows is a real desktop app: it opens in its own window, not a browser tab. The window talks to a bundled Kando Go server on `127.0.0.1` with a free port, so it does not collide with a self-hosted server on port 8080. You do not need to run any commands or install Go, Node or a database.

## What it does

- **Own window:** 1280 × 820 by default, with a 960 × 640 minimum. The title is `Kando` and the icon is the Kando K tile in ink, paper and ember.
- **Your data stays on your PC:** the server data folder is `%APPDATA%\Kando`. Boards, accounts, settings, backups and update history live there.
- **Local only:** the bundled server binds to `127.0.0.1`. Other devices cannot reach it.
- **Close and tray:** closing the window keeps Kando running in the notification area (tray). Right-click the tray icon for **Open Kando**, **Start Kando when I sign in** and **Quit**. **Quit** stops the local server cleanly before the app exits.
- **Start on sign-in:** tick **Start Kando when I sign in** in the tray menu to launch Kando when you sign in to Windows. Untick it to stop.
- **Updates:** the app uses the existing update feed. When a newer release is available, the usual update notice appears inside the app for the workspace Admin, with **What's new**, **Update now** and **Later**. Kando only notifies you; it downloads and installs an update when you click **Update now**, after taking a safety backup.
- **Installer:** a per-user Windows installer (`Kando-Setup-<version>.exe`). It installs under your user account without Administrator rights, adds a Start Menu shortcut, offers a desktop shortcut and has a normal uninstaller in **Settings → Apps**.
- **Uninstall:** removes the app and its programs. The uninstaller asks whether to remove your Kando data too; **No** is the default, so your boards in `%APPDATA%\Kando` are kept unless you choose to delete them.

Local browser mode, self-hosted team servers and hosted mode are unchanged. The desktop app is an extra way to run Kando.

## SmartScreen and code signing

The installer is **not code-signed** yet. On a PC that has never seen Kando, Windows SmartScreen can show:

> Windows protected your PC

Choose **More info**, then **Run anyway** to continue. This is expected for a new unsigned app.

Code signing removes that prompt. A standard organisation-validated (OV) code-signing certificate costs roughly US$200–$400 per year, and an extended-validation (EV) certificate or a cloud signing service costs more. Signing also needs to be kept up to date and the private key stored safely. The installer is unsigned for now, and this document does not claim otherwise.

## What is checked where

- Linux tests cover the desktop shell logic: free port pick, `%APPDATA%\Kando` data folder, sidecar start and stop, close-to-tray behaviour, start-on-sign-in options, and a real sidecar run that signs in, reads the update notice and shuts down cleanly.
- The Windows workflow builds the Go sidecar, loads the app in Electron in a smoke test, runs the sidecar integration test, and builds the NSIS installer on `windows-latest`. The installer itself is uploaded as a workflow artifact.
- Installing and running the installer on a real Windows desktop, tray behaviour, Start Menu and desktop shortcuts, start-on-sign-in and the uninstaller data prompt are checked on a Windows PC after the workflow artifact is available.

## Build files

- `desktop/main.cjs` — Electron main process: window, tray, sign-in setting, update notice host.
- `desktop/lib.cjs` — pure helpers for the sidecar, data folder, port pick, close behaviour and start-on-sign-in.
- `desktop/test/` — Node tests and the real-sidecar integration test.
- `server/internal/server/desktop.go` — desktop mode on the Go server: local account and workspace on first launch, one-time desktop sign-in and clean shutdown.
- `.github/workflows/desktop.yml` — Windows build, smoke test, integration test and installer artifact.
