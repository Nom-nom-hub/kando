# Kando {{VERSION}} — collection card fixes, status chip polish, resizable panes and Owner mode

Kando 1.2.1 is a small release with two UI fixes, the resizable Inbox / Planner / Board panes,
and an explicit Owner mode for self-hosted testing.

## Collection board cards

- On **Boards home → By collection**, the favourite star and open buttons now sit side by side
  in fixed slots with a gap on the board cover. They never overlap each other, the title, the
  badges or the cover edge, including narrow collection columns and phones.
- The board menu stays in the title row, and the cover still opens the board.

## Status chip

- The inline status chip now overlays a fixed slot in the top bar, so it causes **zero layout
  shift** when it appears, changes text or fades. The board, sidebar and panes stay in place.
- The message truncates while **Undo** and Dismiss stay visible and fully inside the viewport at
  1440, 1280, 1024 and mobile widths.

## Resizable panes

- On screens 1100px and wider, the board workspace shows compact **Inbox**, **Planner** and
  **Board** panes side by side with draggable dividers, saved widths, keyboard resizing,
  double-click reset and smooth open/close transitions. Below 1100px they become full views.

## Owner mode for self-hosted testing

- Start a self-hosted server with `KANDO_OWNER_PRO=1` to treat the whole single self-hosted
  workspace as licensed **Team (owner)**: all Pro/Team features (custom themes, advanced
  automation, time tracking, dependencies, workload, portfolios, saved filters, advanced export)
  and unlimited active users, without billing or a license key.
- It is **off by default**, ignored in hosted mode, and cannot be turned on by regular users.
  Plan & billing and Admin show a small **Team (owner)** / **Owner mode** label.
- On Windows PowerShell with the installed app:

  ```powershell
  $env:KANDO_OWNER_PRO = "1"
  & "$env:LOCALAPPDATA\Kando\kando.exe" serve --port 8080 --data-dir "$env:LOCALAPPDATA\Kando\data"
  ```

  See [SELF-HOSTING.md](SELF-HOSTING.md) for the unzipped-folder command, Linux/macOS usage and
  how to turn it off.

## Release files

- `kando-1.2.1-windows-amd64.zip`
- `kando-1.2.1-linux-amd64.tar.gz`
- `kando-1.2.1-linux-arm64.tar.gz`
- `kando-1.2.1-macos-amd64.tar.gz`
- `kando-1.2.1-macos-arm64.tar.gz`
- `SHA256SUMS.txt`

Every archive is built by GitHub Actions from the tagged source and includes the web app.
`SHA256SUMS.txt` lists the SHA-256 checksum for every file.
