# Kando MCP server (`kando mcp`)

Kando includes a Model Context Protocol (MCP) server so AI agents such as Claude Code, Codex, Cursor and Freebuff can read and update a user's Kando boards. The agent talks to the `kando mcp` process over stdio (JSON-RPC 2.0 on stdin/stdout). `kando mcp` talks to a running Kando server through its REST API with a workspace token.

Every action runs as the token's user. The server enforces workspace roles, board visibility and board role overrides, mentions and plan rules. A viewer token (Observer or Guest) can read and search, but cannot write.

## 1. Create a workspace token

1. Sign in to your running Kando server (self-hosted or hosted). Tokens work with local and team servers.
2. Open **Settings** (the gear button) and scroll to **AI access tokens**.
3. Enter a name such as `Claude Code` and select **Create token**.
4. Copy the token now. It starts with `kando_pat_` and is shown only once; the server stores only a hash.
5. The same screen lists each token's short prefix, creation date and **Last used** time. Select **Revoke** then **Confirm revoke** to stop a token immediately. Revoked tokens cannot be used again.

A token is scoped to one workspace and acts with your current role. If an Admin changes your role, the new role applies to the next MCP request. If your account is removed or disabled, the token stops working.

## 2. Start the server and install `kando`

`kando mcp` is built into the `kando` binary. The token needs a running server:

```bash
kando serve --port 8080
```

Use the address your browser uses to open Kando as `KANDO_URL` (for example `http://localhost:8080` on the same computer, or `https://kando.example.com` for a team server). Put the `kando` binary (or full path to `kando.exe` on Windows) on `PATH`, because AI clients start `kando mcp` themselves.

`kando mcp` reads two settings:

| Variable | Meaning |
| --- | --- |
| `KANDO_URL` | Base URL of the running Kando server, with `http://` or `https://`. |
| `KANDO_TOKEN` | Workspace token from **Settings → AI access tokens**. |

You can also pass `--url` and `--token` on the command line, but environment variables keep the token out of shell history and config files.

> Do not use `kando mcp` by itself in a terminal and expect output. It is a stdio server: it waits for JSON-RPC messages on stdin and writes responses on stdout. Your AI client starts it and sends `initialize`, `tools/list` and `tools/call`.

## 3. Copy-paste config

Replace `http://localhost:8080` with your server address and `kando_pat_your_token_here` with your token in the examples below.

### Claude Code

Add it with one command:

```bash
claude mcp add kando \
  --env KANDO_URL=http://localhost:8080 \
  --env KANDO_TOKEN=kando_pat_your_token_here \
  -- kando mcp
```

Or project or user `.mcp.json`:

```json
{
  "mcpServers": {
    "kando": {
      "command": "kando",
      "args": ["mcp"],
      "env": {
        "KANDO_URL": "http://localhost:8080",
        "KANDO_TOKEN": "kando_pat_your_token_here"
      }
    }
  }
}
```

On Windows use the full path to `kando.exe` in `command`, for example `C:\\Users\\you\\AppData\\Local\\Kando\\kando.exe`.

### Codex

Add it with one command (writes `~/.codex/config.toml`):

```bash
codex mcp add kando \
  --env KANDO_URL=http://localhost:8080 \
  --env KANDO_TOKEN=kando_pat_your_token_here \
  -- kando mcp
```

Or edit `~/.codex/config.toml` (or `.codex/config.toml` for one trusted project):

```toml
[mcp_servers.kando]
command = "kando"
args = ["mcp"]
env = { KANDO_URL = "http://localhost:8080", KANDO_TOKEN = "kando_pat_your_token_here" }
```

To keep the secret in your shell instead of the file, export `KANDO_URL` and `KANDO_TOKEN` and use:

```toml
[mcp_servers.kando]
command = "kando"
args = ["mcp"]
env_vars = ["KANDO_URL", "KANDO_TOKEN"]
```

### Cursor

Edit `.cursor/mcp.json` in your project (or `~/.cursor/mcp.json` for all projects):

```json
{
  "mcpServers": {
    "kando": {
      "command": "kando",
      "args": ["mcp"],
      "env": {
        "KANDO_URL": "http://localhost:8080",
        "KANDO_TOKEN": "kando_pat_your_token_here"
      }
    }
  }
}
```

### Freebuff

For Freebuff CLI, edit `.agents/mcp.json` in the project (or `~/.agents/mcp.json` for all projects):

```json
{
  "mcpServers": {
    "kando": {
      "command": "kando",
      "args": ["mcp"],
      "env": {
        "KANDO_URL": "http://localhost:8080",
        "KANDO_TOKEN": "kando_pat_your_token_here"
      }
    }
  }
}
```

Freebuff CLI resolves `$KANDO_TOKEN` in `env` from your shell, so you can write `"KANDO_TOKEN": "$KANDO_TOKEN"` instead of pasting the token after you export it. In Freebuff Desktop, open **Settings → MCP → Add server** and paste the same JSON. Approve the server when Freebuff asks, then allow the Kando tools you want. Use the full path to `kando` if it is not on `PATH`.

## 4. Tools

| Tool | What it does |
| --- | --- |
| `list_workspaces` | List the workspace this token can access and your role. |
| `list_boards` | List readable boards with list and card counts. Private boards of other users are hidden. |
| `get_board` | Read one board with lists, cards, labels, members, checklists and completion state. |
| `search_cards` | Search readable boards by title, description, comment or checklist text. |
| `create_card` | Create a card in an active list you can edit. |
| `update_card` | Change title, description, priority, due date, start date, labels or members. |
| `move_card` | Move a card to another active list, or reorder it at the top or bottom. |
| `complete_card` | Move a card to the board's Done list, or set the completion flag when there is no Done list. |
| `add_comment` | Add a comment as your account; `@Name` mentions notify teammates. |
| `list_inbox` | List your own notifications, newest first. Other users' inboxes are never shown. |
| `list_due` | List incomplete cards that are overdue or due within a number of days. |
| `add_checklist` | Add a checklist with items to a card. |

Each tool returns compact JSON text with the IDs needed for the next call. On a permission or validation error, the tool returns `isError: true` with a clear message.

## 5. Safety and limits

- **Acts as you:** every request uses the token's user, workspace and current role. Viewer roles (Observer, Guest) and board-level observer/guest overrides cannot write.
- **Private data stays private:** private boards you cannot read are omitted from lists and search and look missing by ID. Inbox notifications are only your own.
- **No destructive tools:** MCP has no delete, archive, share, permission or bulk tools. `update_card` rejects those fields. No destructive action exists to confirm.
- **Plan rules stay enforced:** MCP saves use the same server checks as the web app, including automation plan rules. It cannot bypass license or plan caps.
- **Rate limit:** each token allows 120 requests per minute. A 429 response tells the agent how many seconds to wait and includes `Retry-After`.
- **Revocation:** revoking a token stops it immediately, including for a running agent process.

## 6. Example prompts

- "List my Kando boards and summarize the cards in the Product launch board."
- "Search my boards for onboarding. Move the missing-docs cards to Ready and add a three-item checklist to each."
- "What is overdue or due in the next 7 days? Group the cards by board and show their priority."
- "Create a high-priority card in Backlog from this bug report and add the reproduction steps as a checklist."
- "Add a comment to card card_123 with a short status update and mention @Teck."
- "Check my inbox and tell me which mentions still need a reply."

## 7. Troubleshooting

| Message or symptom | What to do |
| --- | --- |
| `KANDO_URL is required` or `KANDO_TOKEN is required` | Set both variables in the MCP client's `env` block (or shell for Freebuff's `$KANDO_TOKEN`). |
| `HTTP 401: This workspace token is invalid or was revoked` | Check the token value; create a new token if the old one was revoked. Confirm the server URL. |
| `HTTP 403: View-only access` | Your account or board role is read-only. Ask an Admin for Member or Admin access, or use an account that can edit. |
| `HTTP 404: Board not found or you do not have access to it` | Use `list_boards` to see readable boards. Private boards of other users are not accessible. |
| `HTTP 429: Rate limit reached` | Wait the seconds shown in the message or `Retry-After` header, then retry. |
| Server starts but the client shows no tools | Check the client log. `kando mcp` writes no startup message to stdout; it must be launched by the MCP client. Run `kando mcp --help` to confirm the binary path. |
