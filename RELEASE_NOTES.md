# Kando {{VERSION}} — Learn Kando, a cleaner UI, the Windows desktop app and unlimited free self-hosting

Kando 1.2.3 adds a built-in Learn Kando guide, a visual cleanup pass across the app, a Windows desktop app, and unlimited free self-hosting with no user cap. It also adds an Admin update check toggle, a configurable update feed, the Kando MCP server and several fixes.

## Learn Kando

- A built-in guide at `#/learn` has 28 short lessons in four sections: Start here, Organise, Views and Power features.
- Every lesson has plain copy, a practical tip, a real screenshot or short muted looping clip from this build, and a **Try it** button that opens the real screen.
- Live search, a sticky section index on desktop, stacked cards with section chips on phones, and entry points from Home, the workspace menu, the avatar menu, the command palette and `#/learn`.
- It works signed in and in local mode with no account, with no internet needed after the app loads.

## Visual cleanup and UI fixes

- A visual cleanup and simplification pass tightens spacing, type hierarchy, borders and control styles across the app, with less visual noise and more consistent actions.
- Inbox activity now scrolls inside its panel.
- The pane close hint shows clearly while a divider is dragged, and long text wraps without overflowing its layout.

## Windows desktop app

- Kando for Windows opens in its own window, not a browser tab. It starts a bundled Kando Go server on `127.0.0.1` with a free port, so it does not collide with a server on port 8080.
- Your data lives in `%APPDATA%\Kando`. The bundled server listens on localhost only.
- Closing the window keeps Kando in the notification area (tray). The tray menu has **Open Kando**, **Start Kando when I sign in** and **Quit**. **Quit** stops the local server cleanly.
- The app uses the normal update feed and shows the usual update notice to the workspace Admin.
- The installer is a per-user NSIS installer (`Kando-Setup-{{VERSION}}.exe`). It needs no Administrator rights, adds Start Menu and desktop shortcuts, and includes an uninstaller that asks whether to remove your Kando data.
- **The Windows installer is not code-signed.** Windows SmartScreen may show “Windows protected your PC” on a new PC. Choose **More info**, then **Run anyway**. Code signing is not included in this release.

## Self-hosted is free with no user cap

- Self-hosted Kando is free with **no active-user limit** on any server. Any number of people can use one server without a license key, account or card.
- The active-user count is shown for information only. Members, invites, sign-ups and sign-ins work above any count.
- A Team license key at the same flat $30 per month adds Team features for every member. Expiry or removal of a key pauses only those features; boards stay readable and exportable, active users stay unlimited, and no data is deleted.
- Hosted Free stays at 3 active users, local use stays unlimited, and Guests stay free and read-only.

## Admin update controls and custom feed

- **Admin → Updates** now has a **Check for updates** toggle, on by default. Switch it off and Kando makes no update checks and shows no update banner or notice for anyone; switch it on to resume. The setting is saved in the data folder.
- Set `KANDO_UPDATE_FEED=off` to turn update checks off on the server. Kando then makes no checks, shows no update notice, and the Admin toggle stays off.
- Set `KANDO_UPDATE_FEED` to any `http://` or `https://` URL to use your own feed with the same JSON format, such as a mirror or fork. The default feed is unchanged.
- The update notice, **What's new**, **Later**, and **Update now** with checksum check, backup and rollback keep working as before.

## Other changes and fixes

- **Kando MCP server:** `kando mcp` is a built-in Model Context Protocol server with workspace tokens, scoped permissions, last-use tracking and rate limits. Setup guides cover Claude Code, Codex, Cursor and Freebuff.
- **Password reset:** **Forgot password?** sends a single-use reset link by email when SMTP is configured, or prints the link in the server console when it is not. Reset signs out other sessions.
- **Per-card sync and disk attachments:** card sync is more reliable under concurrent edits, and uploaded attachments are stored as individual files next to the database instead of inline in board data.
- **Update notice tests:** end-to-end coverage for the update banner, **What's new**, **Later**, and update failure handling.
- **License and docs:** the repository now includes the GNU AGPL-3.0 license, and the README is rewritten as a product front page with a fresh screenshot gallery.
- **Self-hosting docs:** README and SELF-HOSTING.md explain the no-limit free plan, the update toggle, `KANDO_UPDATE_FEED` and the feed JSON fields.

## Release files

- `kando-{{VERSION}}-windows-amd64.zip`
- `kando-{{VERSION}}-linux-amd64.tar.gz`
- `kando-{{VERSION}}-linux-arm64.tar.gz`
- `kando-{{VERSION}}-macos-amd64.tar.gz`
- `kando-{{VERSION}}-macos-arm64.tar.gz`
- `SHA256SUMS.txt`
- `Kando-Setup-{{VERSION}}.exe` — Windows desktop installer (unsigned; see the SmartScreen note above)

The server archives are built by GitHub Actions from the tagged source and include the web app.
`SHA256SUMS.txt` lists the SHA-256 checksum for every server archive.
