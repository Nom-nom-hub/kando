# Self-hosting Kando: share it with your team

Kando can run on your own computer, an office computer on your local network, or a small server.
You get one file (`kando` or `kando.exe`) with the web app built in. You do not need Go, Node.js,
a database, a cloud account, or an internet connection to use it.

Self-hosted Kando is free with **no active-user limit**. See
[Free plan and license keys](#free-plan-and-license-keys).

## What you need

- A computer that stays on while your team works: Windows 10/11 (64-bit), macOS 12 or newer
  (Intel or Apple chip), or 64-bit Linux (Intel/AMD or ARM64).
- A web browser for each person. No app install is needed.
- For your local network: a router and a Wi-Fi or cable connection. No internet is needed.
- For access from anywhere: two supported paths. **Tailscale** is private and needs no router
  ports. **Own domain with HTTPS** needs a domain name and a router port forward. See
  [Remote access (off by default)](#remote-access-off-by-default).

## Quick start: one command

These scripts find the newest Kando release, download the right file for your computer, check its
SHA-256 checksum, install it and start the server. They need an internet connection once, for the
download. After that, local use needs no internet.

### Windows (first choice for most teams)

1. Open **PowerShell** from the Start menu (no Administrator rights are needed).
2. Paste this line and press Enter:

   ```powershell
   irm https://raw.githubusercontent.com/Nom-nom-hub/kando/main/scripts/install.ps1 | iex
   ```

3. Wait for `Installed Kando …` and `Starting Kando on port 8080`.
4. Open <http://localhost:8080> in your browser. The setup wizard starts.

What the script does: it puts `kando.exe` in `%LOCALAPPDATA%\Kando\kando.exe`, keeps your data in
`%LOCALAPPDATA%\Kando\data`, and starts the server in that same window. Keep the window open while
your team works. Press `Ctrl+C` or close the window to stop the server; your data stays.

Useful options (pass them to the script, or set them as environment variables):

```powershell
# A specific version
$script = irm https://raw.githubusercontent.com/Nom-nom-hub/kando/main/scripts/install.ps1
& ([scriptblock]::Create($script)) -Version v1.2.2

# Another port or data folder
& ([scriptblock]::Create($script)) -Port 8081 -DataDir "D:\Kando\data"

# Install only, then start later
& ([scriptblock]::Create($script)) -NoStart
```

On Windows 11 with an ARM chip, the 64-bit Intel build runs with built-in emulation.

### Linux

```bash
curl -fsSL https://raw.githubusercontent.com/Nom-nom-hub/kando/main/scripts/install.sh | bash
```

The script installs `kando` into `~/.local/share/kando/kando`, keeps data in
`~/.local/share/kando/data`, and starts the server. Press `Ctrl+C` to stop it. Use
`KANDO_VERSION=v1.2.2`, `PORT=8081`, `KANDO_DATA_DIR=/srv/kando/data`,
`KANDO_INSTALL_DIR=~/.local/bin` or `KANDO_NO_START=1` to change the defaults.

### macOS

```bash
curl -fsSL https://raw.githubusercontent.com/Nom-nom-hub/kando/main/scripts/install.sh | bash
```

The same script detects Intel or Apple chip Macs and installs into
`~/.local/share/kando/kando`. Data goes to `~/.local/share/kando/data`. Open the printed address,
or <http://localhost:8080>.

### Private GitHub repository

The one-line links above work when the GitHub repository is public. If it is private, either
download the release file from the Releases page while signed in to GitHub, or give the script a
GitHub token with read access to the repository:

```bash
KANDO_GITHUB_TOKEN=ghp_your_token curl -fsSL -H "Authorization: Bearer ghp_your_token" \
  https://raw.githubusercontent.com/Nom-nom-hub/kando/main/scripts/install.sh | bash
```

## Or download a release file

Open the [Releases page](https://github.com/Nom-nom-hub/kando/releases) and pick the file for your
computer. Check the release notes for the current version: they list every file and how to run it.

| Your computer | File | Start |
| --- | --- | --- |
| Windows 10/11 (64-bit) | `kando-<version>-windows-amd64.zip` | Unzip, open the folder, double-click `start-kando.cmd` |
| macOS, Apple chip | `kando-<version>-macos-arm64.tar.gz` | Unpack, open Terminal in the folder, run `./kando serve` |
| macOS, Intel chip | `kando-<version>-macos-amd64.tar.gz` | Unpack, open Terminal in the folder, run `./kando serve` |
| Linux, Intel/AMD 64-bit | `kando-<version>-linux-amd64.tar.gz` | `tar -xzf kando-<version>-linux-amd64.tar.gz` then `./kando serve` |
| Linux, ARM64 (Raspberry Pi 4/5 64-bit) | `kando-<version>-linux-arm64.tar.gz` | `tar -xzf kando-<version>-linux-arm64.tar.gz` then `./kando serve` |

Each archive holds the server binary, `SELF-HOSTING.md` and `RELEASE_NOTES.md`. The Windows zip
also holds `start-kando.cmd`.

- On macOS, the first time you open a downloaded `kando` file, macOS may block it. Open
  **System Settings → Privacy & Security** and choose **Open Anyway**, or run
  `xattr -dr com.apple.quarantine ./kando` in Terminal.
- On Windows, SmartScreen may warn about an unknown app. Choose **More info → Run anyway**.

The server prints its addresses at start:

```
Kando team server 1.2.2 (selfhosted mode)
  Local:   http://localhost:8080
  Network: http://192.168.1.20:8080
  Data:    /path/to/kando-data
```

Open the Local address in your browser.

## First-run setup wizard

On a new server, the web app opens a setup wizard with four steps:

1. **Admin account.** Your name, email and password. This first account is the workspace Admin.
   Passwords are hashed on your computer. No email is sent.
2. **Server name.** The team or server name people see on the sign-in screen, and whether sign-up
   is **open** (anyone with the address can create an account) or **invite only** (new people need
   a one-time invite link). You can change both later.
3. **Share address.** The wizard shows the server address and, when your computer is on a network,
   the local network address (for example `http://192.168.1.20:8080`) with a Copy button. If the
   server is bound to localhost only, it shows the safe restart command to allow same-Wi-Fi access.
   It also points to **Admin → Access** for remote access steps.
4. **Checklist.** Invite teammates, open Kando on another device through **Admin → Access** (local
   network addresses, QR codes, Tailscale and own-domain guides), download your first backup, and
   read the optional custom domain tip. Then choose **Open my workspace**.

If you close the browser before the wizard ends, sign in as the Admin and the wizard continues
where you left off. A server that already had accounts before this release goes straight to the
normal sign-in screen.

## Get your team in

Open **Admin → Get your team in** in the web app to invite people. Open **Admin → Access** for
same-Wi-Fi and remote access (see the next sections).

- **Share the server address:** copy the local address or a local network address.
- **Who can create an account?** Switch between **Open sign-up** and **Invite only**. Click the
  choice to save it. Invite links work in both modes.
- **One-time invite links:** pick a role (Member, Admin, Observer or Guest) and choose **Create
  invite link**, then **Copy link**. Send the link to one person. It works once and expires after
  7 days. You can copy or revoke pending links at any time. Invites are not emailed; password
  reset links can be sent when SMTP is configured (see [Password reset by email](#password-reset-by-email)).
- **Free plan note:** shows how many active users you have (there is no limit), explains that a
  Team license key at the same flat $30 per month adds Team features for everyone, and that
  expiry never locks or deletes data.

## Where your data lives

Everything stays in one data folder:

- `kando.db`: accounts, sessions, boards, invites, settings and license key.
- `attachments/`: uploaded attachment files, stored as individual files next to the database. Boards store only the authenticated attachment URL (`/api/attachments/<id>`), not the file bytes. Older inline attachments are moved here automatically at startup or when a board is read or saved.
- `backups/`: automatic daily backups, newest 7.

Default data folder:

- Install script on Windows: `%LOCALAPPDATA%\Kando\data`
- Install script on Linux/macOS: `~/.local/share/kando/data`
- Running a release binary by hand: `./kando-data` in the folder where you start it

Set `KANDO_DATA_DIR`, `DATA_DIR`, or pass `--data-dir <folder>` to choose another folder.
`KANDO_DATA_DIR` takes precedence over `DATA_DIR` when both are set:

```bash
KANDO_DATA_DIR=/var/lib/kando ./kando serve --port 8080
# or
./kando serve --port 8080 --data-dir /var/lib/kando
```

Attachment files use the same folder (`KANDO_DATA_DIR/attachments/` or `<data-dir>/attachments/`).
Keep this folder on persistent storage with enough room for attachments.

## Run Kando on your local network (LAN)

This is the easiest way for a small office or home team. You do not need a domain or the internet.

1. Pick one computer that stays on, for example the office desktop or a spare laptop. Run the
   install script there as described above.
2. Open the app on that computer at `http://localhost:8080` and finish the setup wizard.
3. In the app, open **Admin → Access**. The **Access from other devices** panel shows the port
   Kando is listening on and each local network address (for example
   `http://192.168.1.20:8080`). Private LAN addresses are listed first and labelled. Each reachable
   address has a Copy button and a QR code made by Kando itself, with no internet needed.
4. On a phone or another computer on the same Wi-Fi, open the address or scan the QR code with
   the phone camera. Teammates sign in or use an invite link from **Admin → Get your team in**.

If Kando is bound to localhost only, the panel shows an **Only this computer can connect right
now** warning. By default Kando listens on all network interfaces. To keep it on localhost and
allow the network later, restart it with:

```bash
kando serve --bind 0.0.0.0 --port 8080
```

Or set `KANDO_BIND=0.0.0.0` in the environment before you start Kando. On Windows PowerShell:
`$env:KANDO_BIND="0.0.0.0"; kando serve`. This opens Kando to your local network only, not the
internet. Kando never changes router settings or uses UPnP.

If another device cannot connect:

- **Allow the port in the firewall.** Windows may show a firewall prompt the first time Kando
  starts; choose **Allow access** on private networks. To add the rule by hand in an Administrator
  PowerShell (use your actual port if it is not 8080):
  ```powershell
  New-NetFirewallRule -DisplayName "Kando" -Direction Inbound -LocalPort 8080 -Protocol TCP -Action Allow
  ```
  On macOS, open **System Settings → Network → Firewall → Options** and allow incoming
  connections for `kando` (allow the prompt when it appears). On Linux with ufw:
  `sudo ufw allow 8080/tcp`.
- **Keep the computer's address the same.** If the router gives the computer a new IP address
  after a restart, the network address changes. Give it a static address in your router, or use a
  custom domain or Tailscale below.
- **Check you are on the same network.** Guest Wi-Fi often blocks devices from talking to each
  other.
- **This address uses HTTP on your local network.** That is normal for a trusted LAN. Sign-in,
  live sync and invites work over it. Browsers only offer app install (PWA) on HTTPS addresses,
  so use Tailscale HTTPS or your own HTTPS domain to install Kando as an app on a phone.

## Remote access (off by default)

Remote access is an explicit admin choice. Kando does not open router ports, change firewall
rules, use UPnP, or make the server public by itself. The **Remote access** section in
**Admin → Access** shows both supported paths with checkable steps, status checks, and copyable
examples. Pick one:

### Path A: Tailscale (recommended, private)

Tailscale connects your own devices in a private tailnet. No ports need to be opened on your
router, and only people in your tailnet can reach Kando.

1. Install Tailscale on the server computer and on your phone or laptop
   (<https://tailscale.com/download> or your phone's app store).
2. Sign in to the same tailnet on both devices.
3. On the phone or laptop, open Kando at this computer's Tailscale address (for example
   `http://100.x.x.x:8080`) or its MagicDNS name. When the `tailscale` command is available on
   the server, **Admin → Access** shows the detected Tailscale address and MagicDNS name.
4. For HTTPS, run this on the server computer (use your actual port):
   ```bash
   tailscale serve --bg http://127.0.0.1:8080
   ```
   Tailscale then gives this computer a private HTTPS address such as
   `https://your-computer.your-tailnet.ts.net`. Open that address on your phone or laptop. No
   router ports need to open. If you use a different HTTPS proxy, `tailscale cert
   your-computer.your-tailnet.ts.net` gets a certificate file for it.

### Path B: Own domain with HTTPS

Use this path for a public address such as `https://kando.example.com` that works from any network.
You need a domain, a reverse proxy, and a router port forward. **Opening a port exposes Kando to
the internet.** Before you do:

- Use a strong Admin password and do not share the Admin account.
- Use HTTPS only. Do not expose plain HTTP.
- Keep Kando up to date and keep backups on another disk.

Follow [Custom domain and HTTPS](#custom-domain-and-https) below. **Admin → Access** has the same
steps with checkable boxes and ready-to-copy Caddy and nginx examples for your actual port.

## Custom domain and HTTPS

To use Kando from outside your network, or with a nice address such as `https://kando.example.com`,
run Kando on a small server (a Linux VPS with 1 GB of memory is enough) or a home computer, and
put a reverse proxy in front of it. Use HTTPS: passwords and session cookies should not cross the
internet unencrypted. The **Own domain with HTTPS** guide in **Admin → Access** lists the same
steps with checkable boxes.

> **Security warning:** exposing a port to the internet needs a strong Admin password, HTTPS,
> and a kept-up-to-date Kando server. Do not use UPnP. Forward only the ports you need.


## Custom domain and HTTPS

To use Kando from outside your network, or with a nice address such as `https://kando.example.com`,
run Kando on a small server (a Linux VPS with 1 GB of memory is enough) and put a reverse proxy in
front of it. Use HTTPS: passwords and session cookies should not cross the internet unencrypted.

### 1. Put the binary and data on the server

```bash
# Ubuntu 24.04 example. Use a regular user with sudo.
curl -fsSL https://raw.githubusercontent.com/Nom-nom-hub/kando/main/scripts/install.sh | KANDO_NO_START=1 bash
sudo mkdir -p /opt/kando /var/lib/kando
sudo cp ~/.local/share/kando/kando /opt/kando/kando
sudo chown -R kando:kando /opt/kando /var/lib/kando 2>/dev/null || true
```

Or unpack the Linux release file into `/opt/kando` and keep the data folder in `/var/lib/kando`.

### 2. Run Kando as a service (systemd)

Use a dedicated user and keep the data outside the app folder:

```ini
# /etc/systemd/system/kando.service
[Unit]
Description=Kando team server
After=network.target

[Service]
User=kando
Group=kando
WorkingDirectory=/opt/kando
Environment=PORT=8080
Environment=KANDO_BIND=127.0.0.1
Environment=DATA_DIR=/var/lib/kando
Environment=KANDO_BASE_URL=https://kando.example.com
ExecStart=/opt/kando/kando serve
Restart=always

[Install]
WantedBy=multi-user.target
```

```bash
sudo useradd --system --home /var/lib/kando --shell /usr/sbin/nologin kando
sudo chown -R kando:kando /opt/kando /var/lib/kando
sudo systemctl daemon-reload
sudo systemctl enable --now kando
```

For a Windows server, run the install script once, then keep `kando.exe serve` running as a
Windows service with a tool such as NSSM, or use Task Scheduler with "At startup". Keep the data
folder on a disk that is backed up.

### 3. Point a domain at the server

Create a DNS `A` record (and `AAAA` for IPv6 if you use it) for `kando.example.com` that points to
your server's public IP address. Open inbound ports 80 and 443 in the server firewall and at your
hosting provider.

### 4. Add HTTPS with Caddy or nginx

**Caddy** gets a free HTTPS certificate automatically and passes live updates without buffering:

```caddyfile
kando.example.com {
    reverse_proxy 127.0.0.1:8080 {
        flush_interval -1
    }
}
```

**nginx** with your certificate (for example from Certbot) and WebSocket support:

```nginx
map $http_upgrade $connection_upgrade {
    default upgrade;
    ''      close;
}

server {
    listen 80;
    server_name kando.example.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name kando.example.com;
    ssl_certificate     /etc/letsencrypt/live/kando.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/kando.example.com/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $connection_upgrade;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_buffering off;      # keeps live sync events moving
        proxy_cache off;
        proxy_read_timeout 1h;
    }
}
```

Keep the WebSocket headers and `proxy_buffering off` (or Caddy's `flush_interval -1`) so live
sync, presence and notifications arrive right away. Invite links use `KANDO_BASE_URL` when set;
otherwise they use the address the Admin is using.

- On the same computer as the proxy, set `KANDO_BIND=127.0.0.1` (or start with
  `kando serve --bind 127.0.0.1`) so only the proxy can reach Kando. If the proxy runs on another
  machine, bind to the LAN address instead (for example `KANDO_BIND=192.168.1.20`).
- Forward TCP port 443 on your router (and port 80 for certificate renewal) to the computer that
  runs the reverse proxy. The proxy then forwards to Kando on its port. Do not use UPnP.
- Kando marks session cookies `Secure` automatically when the proxy sends
  `X-Forwarded-Proto: https`. If your proxy does not send that header, set
  `KANDO_SECURE_COOKIES=1`.
- Set `KANDO_BASE_URL=https://kando.example.com` so links use the public address. The setup wizard
  and invite links use this base URL instead of a local network address.
- After setup, open `https://kando.example.com/api/health` and then sign in over HTTPS from a phone
  on mobile data. Check that live updates work.

## Password reset by email

Teammates reset a forgotten password from the sign-in screen with **Forgot password?**. They enter
their email and receive a single-use link that expires after 60 minutes. The **Set new password**
page sets the new password and signs out every other session; the person signs in again with the
new password. The request answer is the same for existing and unknown emails, so the form never
reveals whether an account exists. Reset requests are rate limited (5 requests per 15 minutes per
email and per network address) and reset tokens are stored only as hashes.

Email is sent through SMTP when these environment variables are set:

```ini
Environment=KANDO_SMTP_HOST=smtp.example.com
Environment=KANDO_SMTP_PORT=587
Environment=KANDO_SMTP_USER=mailer@example.com
Environment=KANDO_SMTP_PASS=your-app-password
Environment=KANDO_SMTP_FROM=Kando <kando@example.com>
```

Port `465` uses implicit TLS; other ports use STARTTLS when the SMTP server offers it. Set
`KANDO_BASE_URL` (for example `https://kando.example.com`) so links in email use your public
address; otherwise Kando uses the address of the request.

**No SMTP?** Self-hosters without email still have a working reset path. Leave `KANDO_SMTP_HOST`
unset. The server logs the reset link in the server console (the terminal or systemd journal where
Kando runs) and the app shows a clear **Email sending is not set up** message pointing to that
console link. Only the console shows the link, and only for an existing active account. Copy the
link from the server window and open it in a browser.

## Backups and restore

The server writes a full JSON backup every day at start and every 6 hours into
`DATA_DIR/backups/backup-YYYY-MM-DD.json`, and keeps the newest 7. It skips a run when today's file
already exists.

- **In the app:** **Admin → Backups** → **Download backup**, **Run today's backup**, and
  **Restore from a backup file**. A backup includes accounts and password hashes plus every
  attachment file (embedded as base64 in the backup JSON), so keep it private. Restoring a backup
  writes the attachment files back into the attachments folder and keeps them readable.
- **From the command line** (safest with the server stopped):

  ```bash
  # Write today's backup to the data folder
  ./kando backup --data-dir /var/lib/kando

  # Restore a backup file (this replaces accounts, boards and settings)
  ./kando restore --data-dir /var/lib/kando backups/backup-2027-01-05.json
  ```

- Restore writes a safety copy `pre-restore-<time>.json` into `DATA_DIR/backups/` first, clears
  all sessions, and signs the restoring Admin back in with their existing password. Everyone else
  signs in again.
- **Keep a copy on another disk or cloud drive.** A daily backup in the same folder does not help
  if the computer's disk fails. Download a backup after setup and after big changes, or copy the
  `backups/` folder to another machine on a schedule.
- To move Kando to a new computer: stop the server, copy the whole data folder, install Kando on
  the new computer with the same version or newer, and start it with that data folder.

## Updates

Self-hosted Kando can tell the workspace Admin when a new version is available and install it from inside the app. Only an Admin sees the update controls; non-admin members do not. In hosted mode (`KANDO_MODE=hosted`) these controls are hidden and updates stay with the Kando operator.

### The update feed

Kando reads a small public JSON feed. The default is `https://nom-nom-hub.github.io/kando-landing/updates.json`. Set `KANDO_UPDATE_FEED` to an `http://` or `https://` URL to point at a mirror, your own fork, or your own release feed. The format is the same. Set `KANDO_UPDATE_FEED=off` to disable update checks completely: Kando then makes no checks, shows no update banner or notice for anyone, and the Admin toggle is locked off. The value is read at server start, so restart Kando after changing it.

The feed is a JSON document with these fields:

- Top level: `schemaVersion` (must be `1`) and `releases` (a list, newest first).
- Each release: `version` (semver like `1.3.0`), `date` (ISO date like `2027-01-05` or an RFC 3339 timestamp), `title`, `summary`, `changes`, and `downloads`. `migrations` (list of migration step strings) is optional.
- `changes`: a list of plain sentences (`["One change."]`) or grouped sections (`[{ "heading": "Boards", "items": ["One change."] }]`). At least one change is required.
- `downloads`: must include `windows-amd64`, `linux-amd64`, `darwin-arm64` and `darwin-amd64`. Each entry needs `url` (an `http` or `https` URL), `sha256` (64 hex characters) and `size` (bytes, a number).

See the sample [`docs/updates.json`](docs/updates.json) for 1.2.2; replace its placeholder checksums and download URLs with the public links when the feed is published. A custom feed is used for the update notice and for the built-in **Update now** flow, so its download archives must contain the right Kando binary for each platform.

Kando checks the feed shortly after start and every 6 hours, plus when an Admin presses **Check for updates** in **Admin → Updates**. Each check is a plain `GET` of the feed URL only: no account, email, installation ID, usage or telemetry is sent. A failed background check is silent. If a manual check fails, the Updates panel says **Could not check right now.** and nothing else changes.

### Turning update checks on or off

In **Admin → Updates** the **Check for updates** toggle is on by default. Switch it off to stop all update checks and hide every update banner and notice for everyone. Kando makes no feed request while it is off, including the manual check button and background timer. Switch it back on to resume checks; the stored release details show again. The choice is saved in the data folder. `KANDO_UPDATE_FEED=off` overrides the toggle and turns checks off at the server level.

### What the Admin sees

- A small banner at the top of the app says **Kando 1.2.2 is available** (the version comes from the feed). **What's new** opens a panel with the version, date, title, summary and the full change list. **Later** hides the notice for that version for that Admin until a newer version appears. Nothing is installed until the Admin clicks **Update now** and confirms.
- **Admin → Updates** shows the current version, last checked time, the **Check for updates** on/off toggle (on by default), the **Check for updates** button, the feed URL for transparency, the available release, and a history of applied updates with times and results.

### What Update now does

1. Takes a fresh safety backup with `kando backup --data-dir DATA_DIR --label pre-update`, saved as `DATA_DIR/backups/backup-pre-update-YYYY-MM-DD-HHMMSS.json`. This always takes a new snapshot, even if today's automatic backup already exists.
2. Downloads the archive for the current platform from the feed URL and checks its `size` and `sha256` against the feed. A mismatch stops the update.
3. Extracts `kando` (or `kando.exe`) into a staging folder next to the running binary (`.kando-update-<version>`).
4. Runs the staged binary's `version` check and confirms it reports the target version.
5. If the release lists migrations, runs them with the staged binary (for example `kando migrate --data-dir DATA_DIR`, which opens the store and applies its schema migrations). Otherwise the new binary's normal startup migration handles the data folder.
6. Swaps the binary, keeping the old one as `kando.rollback` (or `kando.exe.rollback`), restarts Kando on the same port with the same data folder, and confirms the new version is answering `/api/health`.
7. On success the update history records **Updated to Kando <version>.** and the app reloads to pick up any new web files.

### Failure and rollback

If anything fails — the download, checksum, extraction, version check, migration, binary swap or the new server not answering — Kando stops the new worker, restores the old binary from the rollback file, starts the old version again on the same port, and keeps the data folder untouched. **Admin → Updates** shows **Update failed, Kando is still on <old version>: <short reason>**. The safety backup from step 1 stays in `DATA_DIR/backups/` so you can restore it if you want.

The updater never deletes or rewrites the data folder beyond what the new version's own migration would do. The backup exists for safety.

### Permissions Kando needs

- **Write access to its own folder:** the server process must be able to create `.kando-update-<version>` next to the `kando`/`kando.exe` binary, rename the binary to `kando.rollback`, and move the staged binary into place. If the install folder is read-only, the update fails safely with a plain message and Kando keeps running the old version.
- **Write access to the data folder:** for the database, attachments, and the safety backup in `DATA_DIR/backups/`.
- **Start a child process and listen on the same port:** `kando serve` runs a small supervisor process that starts a worker, and after an update stops the worker and starts the new binary on the same port. Keep running `kando serve` under your service manager (for example systemd); the supervisor stays alive and brings Kando back on failure. If a reverse proxy sits in front, it keeps pointing at the same port.
- **Windows:** install where the account running Kando can write (for example `%LOCALAPPDATA%\Kando`), and allow `kando.exe` in antivirus if it blocks replacing a running executable. Run the server from a normal console or a service account with write access to the install folder, not from a read-only Program Files folder.

### Updating by hand or moving to a new computer

You can still update by hand or use the install script; the in-app updater is optional. Both paths keep the same data folder.

## Upgrade Kando

1. Download a backup first: **Admin → Backups → Download backup** (or `./kando backup`).
2. Stop the running server (`Ctrl+C`, or `sudo systemctl stop kando`).
3. Install the new release:
   - With the install script: run the same one-command install again. It downloads the newest
     release and replaces only the app file.
   - By hand: replace `kando` / `kando.exe` with the new file from the release archive. Leave the
     data folder where it is.
   - On a server: copy the new binary to `/opt/kando/kando` and run `sudo systemctl start kando`.
4. Start the server and check `kando version` and the web app. Your accounts, boards, attachments
   and backups stay in the data folder. The database updates itself at start when a newer release
   needs it.

Releases are built by the `.github/workflows/release.yml` workflow when a version tag such as
`v1.2.2` is pushed. The workflow runs the typecheck and tests, builds Windows, Linux and macOS
files, writes `SHA256SUMS.txt`, and publishes a GitHub Release with the notes from
`RELEASE_NOTES.md`.

Developers who want to build from source: see [README.md](README.md#team-server). You need Go 1.24
or newer and Node.js 22 or newer.

## Free plan and license keys

- Self-hosted Kando is **free with no active-user limit**. Any number of people can use one server.
  No account, card, license key or internet connection is needed.
- An **active user** is a non-Guest account that signed in or was active in the last 30 days. Kando
  shows this count for information. **Guests** are free and read-only. Observers count as active
  users when they sign in.
- There is **no user limit on any self-hosted server**. You never need a key to add more people;
  members, invites, sign-ups and sign-ins work above any count.
- A **Team license key** at the same flat **$30 per month** adds every Pro/Team feature for every
  member. Paste it in **Admin → Server → License key**. Keys are checked offline by the server; no
  activation call is made. The source repository includes `kando-keygen` for whoever issues your
  keys.
- **Expiry and downgrades never lock or delete data.** If a key expires or is removed: boards and
  cards stay readable and exportable, active users stay unlimited, Admins and Guests can still
  sign in, and existing members keep working. Only the Team features added by the key pause.
- A license key with no expiry date lasts until it is removed. If you enter an expired or damaged
  key, the app shows a plain notice; there is still no user limit and nothing is deleted.

## Owner mode for local testing (`KANDO_OWNER_PRO=1`)

If you run Kando on your own computer and want to test Pro and Team features without a license
key or billing, start the **self-hosted** server with the owner switch `KANDO_OWNER_PRO=1`.

- It is **off by default**. Without it, self-hosted Kando stays on the free plan with no
  active-user limit and free features.
- When it is on, the whole single self-hosted workspace is treated as licensed **Team (owner)**:
  all Pro/Team features (custom themes, advanced automation, time tracking, dependencies,
  workload, portfolios, saved filters, advanced export), with no billing and no license key.
  Active users are unlimited either way.
- It is **self-hosted only**. Hosted mode (`KANDO_MODE=hosted`) ignores it, and regular users
  cannot turn it on from the app. It is a server environment variable for the owner or for local
  testing, not a customer feature.
- Plan & billing and **Admin → Members** show a small **Team (owner)** / **Owner mode** label so
  it is clear the switch is active.

### Windows PowerShell

With the installed app (the default location used by `install.ps1`):

```powershell
$env:KANDO_OWNER_PRO = "1"
& "$env:LOCALAPPDATA\Kando\kando.exe" serve --port 8080 --data-dir "$env:LOCALAPPDATA\Kando\data"
```

From an unzipped release folder (for example `kando-1.2.2-windows-amd64`):

```powershell
$env:KANDO_OWNER_PRO = "1"
.\kando.exe serve --port 8080 --data-dir .\kando-data
```

Open <http://localhost:8080>. To turn owner mode off, close that PowerShell window, or run
`Remove-Item Env:KANDO_OWNER_PRO` in the same window before starting Kando again.

### Linux and macOS

```bash
KANDO_OWNER_PRO=1 ./kando serve --port 8080 --data-dir ./kando-data
```

## Commands and settings

| Command | What it does |
| --- | --- |
| `kando serve` | Start the server. Flags: `--port 8080`, `--bind 0.0.0.0`, `--data-dir ./kando-data` |
| `kando version` | Print the server version |
| `kando backup` | Write today's backup into the data folder. `--label pre-update` writes a fresh safety snapshot with a timestamp |
| `kando restore <backup.json>` | Restore a backup file (stop the server first) |
| `kando migrate` | Open the data folder and apply schema migrations (safe to run again; used by release migration steps) |
| `kando seed` | Generate a `KANDO_LICENSE_SEED` for hosted mode |
| `kando help` | Show usage |

| Environment variable | Default | What it does |
| --- | --- | --- |
| `PORT` | `8080` | Port for the app, API and live updates |
| `KANDO_BIND` | unset (all network interfaces) | Address to listen on. Set `127.0.0.1` to allow only this computer; set `0.0.0.0` to allow local network devices. Override with `--bind` |
| `KANDO_DATA_DIR` | unset | Data folder for the database, attachments and backups. Takes precedence over `DATA_DIR`; `--data-dir` takes precedence over both |
| `DATA_DIR` | `./kando-data` | Data folder used when `KANDO_DATA_DIR` and `--data-dir` are not set |
| `KANDO_SMTP_HOST` | unset | SMTP server host for password reset email. Leave unset to log reset links to the server console instead |
| `KANDO_SMTP_PORT` | `587` | SMTP port (`465` uses implicit TLS; other ports use STARTTLS when the server offers it) |
| `KANDO_SMTP_USER` | unset | SMTP sign-in user |
| `KANDO_SMTP_PASS` | unset | SMTP password |
| `KANDO_SMTP_FROM` | `no-reply@kando.local` | From address on Kando email |
| `KANDO_BASE_URL` | unset | Public address used in links, for example `https://kando.example.com` |
| `KANDO_SECURE_COOKIES` | unset | Set to `1` to force Secure cookies behind a TLS proxy |
| `KANDO_UPDATE_FEED` | `https://nom-nom-hub.github.io/kando-landing/updates.json` | Public JSON update feed used by Admin → Updates; plain GET only. Set an `http://` or `https://` URL for your own fork or release feed, or `off` to disable all update checks and notices |
| `KANDO_MODE` | `selfhosted` | Leave unset for a self-hosted team server; `hosted` runs many workspaces and hides update controls |
| `KANDO_PRODUCTION` | unset | Set to `1` to require a real `KANDO_LICENSE_SEED` at start |
| `KANDO_OWNER_PRO` | unset (off) | Owner/testing switch for a self-hosted server only. Set to `1` to treat the whole single self-hosted workspace as licensed Team (owner) with all Pro/Team features and unlimited active users, without billing. Ignored in hosted mode |

## Troubleshooting

- **The port is already in use.** Start with another port: `./kando serve --port 8081` (or
  `start-kando.cmd` after setting `set PORT=8081`). On Windows, another program may use 8080.
- **Teammates cannot open the network address.** Open **Admin → Access** and check the
  localhost-only warning. If the server is bound to `127.0.0.1`, restart it with
  `--bind 0.0.0.0` or `KANDO_BIND=0.0.0.0`. Check the firewall rule, check that you are on the same
  network, and confirm you copied the current network address (not `localhost`).
- **I cannot reach Kando from outside my home.** Remote access is off by default. Open
  **Admin → Access** and follow the Tailscale steps (recommended, no router ports), or the own
  domain with HTTPS steps. Check the Tailscale status or the `KANDO_BASE_URL` value shown there.
- **The phone does not offer "Install app".** Browsers need an HTTPS address for app install.
  On the local network use a Tailscale HTTPS address or your own HTTPS domain.
- **I forgot the Admin password.** On the sign-in screen choose **Forgot password?** and enter
  your email. With SMTP configured you get a single-use link by email that expires in 60 minutes.
  Without SMTP, the link is printed in the server console and the screen says email sending is
  not set up: copy the link from the server window and open it. You can also restore a backup
  where you know the password, or ask another Admin to create a new Admin account in
  **Admin → Members**. Keep a backup of the admin account.
- **The browser says the connection is not private.** The automatic certificates from Caddy need a
  real domain name that points at your server and ports 80/443 open. A bare IP address over HTTPS
  needs your own certificate.
- **Windows: "Windows protected your PC".** Choose **More info → Run anyway**, or use the install
  script in PowerShell.
- **macOS: "kando cannot be opened".** Open **System Settings → Privacy & Security → Open
  Anyway**, or run `xattr -dr com.apple.quarantine ./kando`.
- **I need to see what the server is doing.** The server window prints every request error and
  backup path. Start it in a terminal to read the log.

## Not sure about hosted mode?

Hosted mode is a different mode for running many customer workspaces on one server, with public
sign-up and billing. It is not needed for a self-hosted team. See the hosted mode section in
[README.md](README.md#hosted-mode).
