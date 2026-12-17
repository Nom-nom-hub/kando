# Self-hosting Kando: share it with your team

Kando can run on your own computer, an office computer on your local network, or a small server.
You get one file (`kando` or `kando.exe`) with the web app built in. You do not need Go, Node.js,
a database, a cloud account, or an internet connection to use it.

Self-hosted Kando is free for up to **10 active users**. See
[Free plan and the 10 active user limit](#free-plan-and-the-10-active-user-limit).

## What you need

- A computer that stays on while your team works: Windows 10/11 (64-bit), macOS 12 or newer
  (Intel or Apple chip), or 64-bit Linux (Intel/AMD or ARM64).
- A web browser for each person. No app install is needed.
- For your local network: a router and a Wi-Fi or cable connection. No internet is needed.
- For access from anywhere: a small server and a domain name (see
  [Custom domain and HTTPS](#custom-domain-and-https)).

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
& ([scriptblock]::Create($script)) -Version v1.1.0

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
`KANDO_VERSION=v1.1.0`, `PORT=8081`, `KANDO_DATA_DIR=/srv/kando/data`,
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
Kando team server 1.1.0 (selfhosted mode)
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
   the local network address (for example `http://192.168.1.20:8080`). Each address has a Copy
   button.
4. **Checklist.** Invite teammates, download your first backup, and an optional custom domain tip.
   Then choose **Open my workspace**.

If you close the browser before the wizard ends, sign in as the Admin and the wizard continues
where you left off. A server that already had accounts before this release goes straight to the
normal sign-in screen.

## Get your team in

Open **Admin → Get your team in** in the web app:

- **Share the server address:** copy the local address or a local network address.
- **Who can create an account?** Switch between **Open sign-up** and **Invite only**. Click the
  choice to save it. Invite links work in both modes.
- **One-time invite links:** pick a role (Member, Admin, Observer or Guest) and choose **Create
  invite link**, then **Copy link**. Send the link to one person. It works once and expires after
  7 days. You can copy or revoke pending links at any time. This server sends no email.
- **Free plan note:** shows how many of the 10 active users are in use, how to add a Team license
  key at the same flat $30 per month for unlimited active users, and that expiry never locks or
  deletes data.

## Where your data lives

Everything stays in one data folder:

- `kando.db`: accounts, sessions, boards, invites, settings and license key.
- `uploads/`: uploaded files.
- `backups/`: automatic daily backups, newest 7.

Default data folder:

- Install script on Windows: `%LOCALAPPDATA%\Kando\data`
- Install script on Linux/macOS: `~/.local/share/kando/data`
- Running a release binary by hand: `./kando-data` in the folder where you start it

Set `DATA_DIR` or pass `--data-dir <folder>` to choose another folder:

```bash
./kando serve --port 8080 --data-dir /var/lib/kando
```

## Run Kando on your local network (LAN)

This is the easiest way for a small office or home team. You do not need a domain or the internet.

1. Pick one computer that stays on, for example the office desktop or a spare laptop. Run the
   install script there as described above.
2. Open the app on that computer at `http://localhost:8080` and finish the setup wizard.
3. The wizard and the start log show a **Network** address such as `http://192.168.1.20:8080`.
   Copy it from **Admin → Get your team in** and send it to your team.
4. Teammates on the same Wi-Fi or office network open that address in their browser.

If teammates cannot connect:

- **Allow the port in the firewall.** On Windows, the first start may show a Windows Defender
  Firewall prompt; choose **Allow access** on private networks. To add the rule by hand in an
  Administrator PowerShell:
  ```powershell
  New-NetFirewallRule -DisplayName "Kando" -Direction Inbound -LocalPort 8080 -Protocol TCP -Action Allow
  ```
  On Linux with ufw: `sudo ufw allow 8080/tcp`. On macOS: **System Settings → Network →
  Firewall → Options** and allow incoming connections for `kando`.
- **Keep the computer's address the same.** If the router gives the computer a new IP address
  after a restart, the network address changes. Give it a static address in your router, or use a
  custom domain as below.
- **Check you are on the same network.** Guest Wi-Fi often blocks devices from talking to each
  other.
- **This address uses HTTP on your local network.** That is normal for a trusted LAN. For access
  from outside your network, put Kando behind HTTPS.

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

**Caddy** gets a free HTTPS certificate automatically:

```caddyfile
kando.example.com {
    reverse_proxy 127.0.0.1:8080
}
```

**nginx** with your certificate (for example from Certbot):

```nginx
server {
    listen 80;
    server_name kando.example.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    server_name kando.example.com;
    ssl_certificate     /etc/letsencrypt/live/kando.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/kando.example.com/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_buffering off;      # keeps live sync events moving
        proxy_read_timeout 1h;
    }
}
```

Keep `proxy_buffering off` so live board updates arrive right away.

- Kando marks session cookies `Secure` automatically when the proxy sends
  `X-Forwarded-Proto: https`. If your proxy does not send that header, set
  `KANDO_SECURE_COOKIES=1`.
- Set `KANDO_BASE_URL=https://kando.example.com` so links use the public address. The setup wizard
  shows this base URL instead of a local network address.
- After setup, open `https://kando.example.com` to check that sign-in works over HTTPS.

## Backups and restore

The server writes a full JSON backup every day at start and every 6 hours into
`DATA_DIR/backups/backup-YYYY-MM-DD.json`, and keeps the newest 7. It skips a run when today's file
already exists.

- **In the app:** **Admin → Backups** → **Download backup**, **Run today's backup**, and
  **Restore from a backup file**. A backup includes accounts and password hashes, so keep it
  private.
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

## Upgrade Kando

1. Download a backup first: **Admin → Backups → Download backup** (or `./kando backup`).
2. Stop the running server (`Ctrl+C`, or `sudo systemctl stop kando`).
3. Install the new release:
   - With the install script: run the same one-command install again. It downloads the newest
     release and replaces only the app file.
   - By hand: replace `kando` / `kando.exe` with the new file from the release archive. Leave the
     data folder where it is.
   - On a server: copy the new binary to `/opt/kando/kando` and run `sudo systemctl start kando`.
4. Start the server and check `kando version` and the web app. Your accounts, boards, uploads and
   backups stay in the data folder. The database updates itself at start when a newer release
   needs it.

Releases are built by the `.github/workflows/release.yml` workflow when a version tag such as
`v1.1.0` is pushed. The workflow runs the typecheck and tests, builds Windows, Linux and macOS
files, writes `SHA256SUMS.txt`, and publishes a GitHub Release with the notes from
`RELEASE_NOTES.md`.

Developers who want to build from source: see [README.md](README.md#team-server). You need Go 1.24
or newer and Node.js 22 or newer.

## Free plan and the 10 active user limit

- Self-hosted Kando is **free for up to 10 active users**. No account, card or internet connection
  is needed.
- An **active user** is a non-Guest account that signed in or was active in the last 30 days.
  **Guests** are free and read-only. Observers count as active users when they sign in.
- To add more than 10 active users, get a **Team license key** at the same flat **$30 per month**
  for unlimited active users and paste it in **Admin → Server → License key**. Keys are checked
  offline by the server; no activation call is made. The source repository includes `kando-keygen`
  for whoever issues your keys.
- **Expiry and downgrades never lock or delete data.** If a key expires or the server is over its
  limit: boards and cards stay readable and exportable, Admins and Guests can still sign in,
  existing members keep working, and only new users (new accounts, invites, or sign-ins for
  additional non-Admin accounts) are paused. Free capacity by deactivating, removing, or changing a
  member to Guest in **Admin → Members**, or by adding a Team license key.
- A license key with no expiry date lasts until it is removed. If you enter an expired or damaged
  key, the app shows a plain notice and the free 10-user limit applies; nothing is deleted.

## Commands and settings

| Command | What it does |
| --- | --- |
| `kando serve` | Start the server. Flags: `--port 8080`, `--data-dir ./kando-data` |
| `kando version` | Print the server version |
| `kando backup` | Write today's backup into the data folder |
| `kando restore <backup.json>` | Restore a backup file (stop the server first) |
| `kando seed` | Generate a `KANDO_LICENSE_SEED` for hosted mode |
| `kando help` | Show usage |

| Environment variable | Default | What it does |
| --- | --- | --- |
| `PORT` | `8080` | Port for the app, API and live updates |
| `DATA_DIR` | `./kando-data` | Folder for the database, uploads and backups |
| `KANDO_BASE_URL` | unset | Public address used in links, for example `https://kando.example.com` |
| `KANDO_SECURE_COOKIES` | unset | Set to `1` to force Secure cookies behind a TLS proxy |
| `KANDO_MODE` | `selfhosted` | Leave unset for a self-hosted team server; `hosted` runs many workspaces |
| `KANDO_PRODUCTION` | unset | Set to `1` to require a real `KANDO_LICENSE_SEED` at start |

## Troubleshooting

- **The port is already in use.** Start with another port: `./kando serve --port 8081` (or
  `start-kando.cmd` after setting `set PORT=8081`). On Windows, another program may use 8080.
- **Teammates cannot open the network address.** Check the firewall rule, check that you are on
  the same network, and confirm you copied the current Network address (not `localhost`).
- **I forgot the Admin password.** This release has no email password reset on a self-hosted
  server. Restore a backup where you know the password, or ask another Admin to create a new
  Admin account in **Admin → Members**. Keep a backup of the admin account.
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
