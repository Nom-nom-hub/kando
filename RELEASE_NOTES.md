# Kando {{VERSION}} — Windows desktop: choose this PC or Kando cloud

Kando 1.2.4 updates the Windows desktop app so it can sign in to Kando cloud. Hosted Kando and self-hosted servers are unchanged.

## Windows desktop app

- On first launch the app shows a start screen inside the desktop window with two choices:
  - **Use Kando on this PC** keeps boards on this PC with no account, exactly as before.
  - **Sign in to Kando cloud** opens your kando.here account and hosted workspaces at `https://app.kando.here` inside the same app window.
- The cloud session is kept in a persistent Electron partition, so you stay signed in between launches. The app does not inject or proxy anything.
- Kando remembers your choice. Later launches open cloud directly (showing sign in if the session expired) or open the local workspace directly, with no start screen.
- The tray menu now has **Use this PC (local)** and **Sign in to Kando cloud**, checked against the current mode. Switching restarts the window into that mode. Closing to tray, start on sign-in and **Quit** keep working in both modes, and start on sign-in restores the chosen mode without showing the start screen.
- If the PC goes offline in cloud mode, the app shows a simple offline message with **Try again**, never the local workspace.
- The installer is a per-user NSIS installer (`Kando-Setup-{{VERSION}}.exe`). It needs no Administrator rights, adds Start Menu and desktop shortcuts, and includes an uninstaller that asks whether to remove your Kando data.
- **The Windows installer is not code-signed.** Windows SmartScreen may show “Windows protected your PC” on a new PC. Choose **More info**, then **Run anyway**. Code signing is not included in this release.

## Upgrade notes

- Existing local desktop installations keep their boards in `%APPDATA%\Kando`. The first launch after upgrading asks for your choice unless a mode was already saved.
- Hosted Kando and self-hosted Kando servers stay on version 1.2.3 and are not changed by this desktop update.
