# Stage 6 real run: self-hosted release path and first-run setup

Command: `node scripts/selfhost-real-run.mjs` (Linux x86_64 test machine, Go 1.24.6, Node 22, Chromium from Playwright, no external accounts or network services).

What it does: cross-builds the five release binaries, starts the Linux release binary on its own (embedded web app, no `dist/`, no `KANDO_*` settings), walks the first-run setup wizard in a real browser, checks Copy buttons and the backup download, uses **Admin → Get your team in** to check the free plan note (self-hosted has no active-user limit, a Team license key at $30 per month flat adds Team features), create an invite link, add a second user and switch sign-up, restarts the server on the same data folder, and runs `scripts/install.sh` against a local mock release mirror. PowerShell is not installed on the Linux test machine, so `scripts/install.ps1` and `start-kando.cmd` were not executed here.

Captured output:

```text
Kando stage 6 real run: self-hosted release path, version 1.1.0, no external services.
Work folder: /tmp/kando-selfhost-realrun-H2OeTy

== 1. Build release binaries for all five targets
  ok   windows-amd64: kando.exe is a MZ file, 14.4 MB
  ok   linux-amd64: kando is a ELF file, 14.0 MB
  ok   linux-arm64: kando is a ELF file, 13.4 MB
  ok   macos-amd64: kando is a Mach-O file, 14.3 MB
  ok   macos-arm64: kando is a Mach-O file, 13.8 MB
  ok   linux binary version: Kando team server 1.1.0
  ok   scripts/start-kando.cmd starts kando.exe serve
  ok   scripts/install.sh and scripts/install.ps1 are present
  ok   SELF-HOSTING.md and RELEASE_NOTES.md are present

== 2. Start the Linux release binary with defaults, embedded web app, fresh data
  ok   server log names version 1.1.0
  ok   server log prints Local and Network addresses
  ok   health: mode=selfhosted, version=1.1.0
  ok   fresh server: needsSetup=true, setupComplete=false
  ok   serverUrl is the request address: http://127.0.0.1:18083
  ok   lanUrls is a list: [http://10.90.227.136:18083]
  ok   selfhosted health does not run hosted billing
  ok   server serves the web app from inside the binary (no dist folder, no KANDO_WEB_DIR)
  ok   GET /api/setup: self-hosted, setup needed
  ok   GET /api/setup: anonymous, sign-up open by default
  ok   GET /api/setup: addresses match health
  info local network address(es): http://10.90.227.136:18083

== 3. Browser: first-run setup wizard on the fresh server
  ok   wizard step 1: "Set up your team server"
  ok   wizard step 2: admin account created, server details step shown
  ok   wizard step 3: server address shows http://127.0.0.1:18083
  ok   wizard step 3: shows 1 local network address(es) (http://10.90.227.136:18083)
  ok   Copy button puts the server address on the clipboard: http://127.0.0.1:18083
  ok   Copy button puts the network address on the clipboard: http://10.90.227.136:18083
  ok   wizard step 4: checklist lists invite teammates, first backup and custom domain
  ok   checklist backup download: kando-backup-2026-12-17-160053.json (1491 bytes)
  ok   backup file: format=kando-server-backup, version=1
  ok   backup file: holds the first Admin account and its Admin membership
  ok   backup file: stores a password hash, not the password
  ok   backup file: holds workspace and server name setting
  ok   Open my workspace: team bar shows "Northwind Studio" and the Admin is online

== 4. Admin -> Get your team in: invite link, second user, open/close sign-up
  ok   panel shows the server address
  ok   panel lists the server address and 1 network address(es)
  ok   free plan note: self-hosted has no active-user limit; a Team key adds Team features at $30/month flat
  ok   free plan note: expiry never locks or deletes data
  ok   sign-up mode starts at Invite only (from the wizard)
  ok   invite-only: public sign-up is refused -> 403
  ok   one-time invite link created: http://127.0.0.1:18083/invite/…
  ok   panel confirms the invite link was created
  ok   invite Copy link button puts the link on the clipboard
  ok   panel notice confirms the invite link was copied
  ok   invite link opens "Join Northwind Studio"
  ok   second user Bob joins through the invite and sees "Northwind Studio"
  ok   admin page presence shows "2 people online"
  ok   the invite link cannot be used a second time
  ok   Open sign-up saves and is selected
  ok   open sign-up: third person signs up without an invite -> 201, role=Member
  ok   Invite only saves and is selected
  ok   invite-only again: another public sign-up is refused -> 403
  ok   admin overview lists 3 accounts: bob@northwind.test:Member, carol@northwind.test:Member, nora@northwind.test:Admin

== 5. Restart on the same data folder: setup stays done, sessions and accounts survive
  ok   automatic daily backup on the server: backup-2026-12-17.json
  ok   kando backup CLI writes today's backup: Backup is ready: /tmp/kando-selfhost-realrun-H2OeTy/data/backups/backup-2026-12-17.json
  ok   after restart: health needsSetup=false, setupComplete=true
  ok   after restart: GET /api/setup is complete for a signed-out visitor, serverName=Northwind Studio
  ok   after restart: the Admin session survives and the wizard does not show again
  ok   after restart: Bob's session and Member role survive
  ok   after restart: a signed-out visitor gets the sign-in screen for Northwind Studio, not the wizard
  ok   browser console errors before restart: none
  ok   browser console errors after restart beyond dropped connections: none
  info after restart the open tabs logged 2 dropped-connection message(s) while the server was down

== 6. scripts/install.sh against a local mirror of the release files
  ok   install.sh downloaded the archive from the mock release mirror
  ok   install.sh verified the SHA-256 checksum from SHA256SUMS.txt
  ok   install.sh installed the binary to /tmp/kando-selfhost-realrun-H2OeTy/installed/kando
  ok   install.sh created the data folder: /tmp/kando-selfhost-realrun-H2OeTy/installed-data
  ok   installed binary runs: Kando team server 1.1.0
  ok   installed server answers with defaults: ok=true, version=1.1.0, needsSetup=true
  ok   installed server setup status: serverUrl=http://127.0.0.1:18084
  ok   installed binary serves the web app without any extra files

== 7. Windows-style flow notes
  ok   Windows kando.exe release binary was built and is a valid PE file
  info PowerShell is not installed on this Linux machine, so install.ps1 could not be run here.
       The flow above (server start, wizard, invite, backup download, restart) ran against the release-built Linux binary.
       The release workflow builds kando.exe and the Windows zip; check start-kando.cmd and install.ps1 on a Windows computer.

SELFHOST REAL RUN PASSED: all checks passed.
```

Note: the two dropped-connection console messages after the restart come from the open tabs' live-event stream and poll while the server is stopped on purpose; the same tabs recover with their sessions intact. The `kando build` outputs for Windows, Linux and macOS above are the same `go build -trimpath -ldflags "-s -w -X main.Version=1.1.0" -o ... .` steps that `.github/workflows/release.yml` runs.
