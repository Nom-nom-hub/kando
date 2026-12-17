# Kando {{VERSION}} — self-hosted setup made simple

Kando is a calm, local-first project workspace. The team server is one file you run on your own
computer or small server. No cloud account, no external database, and no internet connection are
needed.

This release adds prebuilt apps for Windows, Linux and macOS, a first-run setup wizard, a
**Get your team in** panel, and a self-hosting guide. You no longer need to build Kando from
source to use it with your team.

## What to download

Pick the file for your computer from the files below this text.

| Your computer | Download this file | How to start it |
| --- | --- | --- |
| Windows 10 or 11 (64-bit) | `kando-{{VERSION}}-windows-amd64.zip` | Unzip the folder, open it, and double-click `start-kando.cmd`. Or run `.\kando.exe serve` in PowerShell. |
| macOS with Apple chip (M1, M2, M3, M4) | `kando-{{VERSION}}-macos-arm64.tar.gz` | Double-click the file to unpack it, then run `./kando serve` in Terminal inside that folder. |
| macOS with Intel chip | `kando-{{VERSION}}-macos-amd64.tar.gz` | Double-click the file to unpack it, then run `./kando serve` in Terminal inside that folder. |
| Linux (64-bit Intel or AMD) | `kando-{{VERSION}}-linux-amd64.tar.gz` | Run `tar -xzf kando-{{VERSION}}-linux-amd64.tar.gz`, then `./kando serve`. |
| Linux (ARM64, for example Raspberry Pi 4 or 5 with a 64-bit system) | `kando-{{VERSION}}-linux-arm64.tar.gz` | Run `tar -xzf kando-{{VERSION}}-linux-arm64.tar.gz`, then `./kando serve`. |

`SHA256SUMS.txt` lists the SHA-256 checksum for every file so you can check your download.

### The fastest path: one command

These scripts download the right file for your computer, check its checksum, install it and start
the server.

- **Windows (PowerShell):**
  ```powershell
  irm https://raw.githubusercontent.com/Nom-nom-hub/kando/main/scripts/install.ps1 | iex
  ```
- **Linux or macOS (Terminal):**
  ```bash
  curl -fsSL https://raw.githubusercontent.com/Nom-nom-hub/kando/main/scripts/install.sh | bash
  ```

If the GitHub repository is private, download the release file from the Releases page with your
GitHub account, or set `KANDO_GITHUB_TOKEN` before you run a script.

## Run it for the first time

1. Start the server. The window prints `Local: http://localhost:8080` and, on a network, a
   `Network: http://192.168.x.x:8080` address.
2. Open `http://localhost:8080` in your browser. The setup wizard walks you through four steps:
   create the first admin account, name your server, choose open sign-up or invite-only, and copy
   the address to share with your team. On a local network the wizard shows the network address.
3. Finish setup. The checklist then offers the next steps: invite teammates, download your first
   backup, and connect a custom domain if you want one.
4. Open **Admin → Get your team in** to copy one-time invite links, switch sign-up between open and
   invite-only, and see the free plan note.
5. To add a second computer or a server, keep the same data folder. On Windows the default is
   `%LOCALAPPDATA%\Kando\data`. On Linux and macOS it is `./kando-data` when you run the binary by
   hand, or `~/.local/share/kando/data` with the install script.

## Upgrades and data

- Stop the server, keep your data folder, replace the app with the new release, and start it
  again. Your accounts, boards, uploads and backups stay in the data folder.
- `kando backup` and `kando restore` work from the command line. Admin → Backups downloads,
  writes and restores backups in the browser.
- Self-hosted Kando is free for up to 10 active users. A Team license key at the same flat $30
  per month unlocks unlimited active users. An expired key or a downgrade never locks or deletes
  your data.

## More help

- [SELF-HOSTING.md](https://github.com/Nom-nom-hub/kando/blob/main/SELF-HOSTING.md) covers Windows,
  Linux and macOS steps, running on a LAN, running on a small server with a domain and HTTPS,
  backups and restore, upgrades, and the 10 active user limit.
- [README.md](https://github.com/Nom-nom-hub/kando/blob/main/README.md) covers the full feature set,
  hosted mode, tests and checks.

## Checksums

Every archive is built by GitHub Actions from the tagged source. `SHA256SUMS.txt` is in the release
files. The built files contain the web app, so `server/web` does not need to be built on your
computer.
