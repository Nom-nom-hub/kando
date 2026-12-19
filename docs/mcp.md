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

## 4. Tools and HTTP routes

The MCP tools and the `/api/mcp` HTTP API stay in sync: each tool calls one route below, and every route has a tool. All requests need `Authorization: Bearer kando_pat_…` with a workspace token.

| Tool | HTTP route | What it does | Example arguments |
| --- | --- | --- | --- |
| `list_workspaces` | `GET /api/mcp/workspaces` | List the workspace this token can access and your role. | none |
| `get_workspace` | `GET /api/mcp/workspace` | Read workspace details: name, description, default background, collections and your role. | none |
| `update_workspace` | `PATCH /api/mcp/workspace` | Change workspace name, description, default background or collections. Requires a workspace Admin. Collections need Pro or Team. | `{"name":"Acme","default_background":"grove"}` |
| `list_members` | `GET /api/mcp/workspace/members` | List workspace members with IDs, names, emails and roles. | none |
| `list_boards` | `GET /api/mcp/boards` | List readable boards with list and card counts. Private boards of other users stay hidden. | `{"include_archived":true}` |
| `create_board` | `POST /api/mcp/boards` | Create a board with web app defaults: eight colored labels, sunset background and a default “To do” list. Requires Member or Admin. | `{"title":"Launch","lists":["Backlog","Done"]}` |
| `get_board` | `GET /api/mcp/boards/{id}` | Read one board with lists, cards, labels, members and checklists. | `{"board_id":"board_123","include_archived":true}` |
| `update_board` | `PATCH /api/mcp/boards/{id}` | Rename a board or change its description or visibility. Visibility changes need a workspace Admin or board Admin. | `{"board_id":"board_123","title":"Launch 2","description":"Q1 work"}` |
| `archive_board` | `POST /api/mcp/boards/{id}/archive` | Archive a board. It stays readable with `include_archived`. | `{"board_id":"board_123"}` |
| `unarchive_board` | `POST /api/mcp/boards/{id}/unarchive` | Restore an archived board. | `{"board_id":"board_123"}` |
| `delete_board` | `DELETE /api/mcp/boards/{id}` | Permanently delete a board and all its lists and cards. Needs workspace Admin or board Admin. | `{"board_id":"board_123"}` |
| `create_list` | `POST /api/mcp/boards/{id}/lists` | Create a list at the end of a board. | `{"board_id":"board_123","title":"Review","is_done_list":false}` |
| `update_list` | `PATCH /api/mcp/boards/{id}/lists/{list_id}` | Rename a list or change its description, `is_done_list` flag or color. | `{"board_id":"board_123","list_id":"list_123","title":"QA","is_done_list":true}` |
| `move_list` | `POST /api/mcp/boards/{id}/lists/{list_id}/move` | Reorder a list by `position` (`top`/`bottom`) or zero-based `index`. | `{"board_id":"board_123","list_id":"list_123","position":"top"}` |
| `archive_list` | `POST /api/mcp/boards/{id}/lists/{list_id}/archive` | Archive a list and keep its cards. | `{"board_id":"board_123","list_id":"list_123"}` |
| `unarchive_list` | `POST /api/mcp/boards/{id}/lists/{list_id}/unarchive` | Restore an archived list. | `{"board_id":"board_123","list_id":"list_123"}` |
| `delete_list` | `DELETE /api/mcp/boards/{id}/lists/{list_id}` | Permanently delete a list and all its cards. | `{"board_id":"board_123","list_id":"list_123"}` |
| `search_cards` | `GET /api/mcp/search` | Search boards by title or description, and cards by title, description, comment or checklist text. | `{"query":"onboarding","limit":10}` |
| `create_card` | `POST /api/mcp/boards/{id}/cards` | Create a card at the bottom of an active list. | `{"board_id":"board_123","list_id":"list_123","title":"Fix login"}` |
| `update_card` | `PATCH /api/mcp/boards/{id}/cards/{card_id}` | Change title, description, priority, dates, labels or members. | `{"board_id":"board_123","card_id":"card_123","priority":"high","labels":["Bug"]}` |
| `move_card` | `POST /api/mcp/boards/{id}/cards/{card_id}/move` | Move a card to any active list and position (`top`, `bottom` or zero-based `index`). | `{"board_id":"board_123","card_id":"card_123","list_id":"list_done","index":0}` |
| `complete_card` | `POST /api/mcp/boards/{id}/cards/{card_id}/complete` | Move a card to the Done list, or set the completion flag when there is no Done list. | `{"board_id":"board_123","card_id":"card_123"}` |
| `archive_card` | `POST /api/mcp/boards/{id}/cards/{card_id}/archive` | Archive an active card. | `{"board_id":"board_123","card_id":"card_123"}` |
| `unarchive_card` | `POST /api/mcp/boards/{id}/cards/{card_id}/unarchive` | Restore an archived card. | `{"board_id":"board_123","card_id":"card_123"}` |
| `delete_card` | `DELETE /api/mcp/boards/{id}/cards/{card_id}` | Permanently delete a card. | `{"board_id":"board_123","card_id":"card_123"}` |
| `assign_member` | `POST /api/mcp/boards/{id}/cards/{card_id}/members` | Assign a real workspace member by ID or name. | `{"board_id":"board_123","card_id":"card_123","member":"Teck"}` |
| `unassign_member` | `DELETE /api/mcp/boards/{id}/cards/{card_id}/members/{member_id}` | Remove a workspace member from a card by ID or name. | `{"board_id":"board_123","card_id":"card_123","member":"Teck"}` |
| `add_comment` | `POST /api/mcp/boards/{id}/cards/{card_id}/comments` | Add a comment as your account; `@Name` mentions notify teammates. | `{"board_id":"board_123","card_id":"card_123","text":"Ready for review"}` |
| `list_comments` | `GET /api/mcp/boards/{id}/cards/{card_id}/comments` | List comments on a card. | `{"board_id":"board_123","card_id":"card_123"}` |
| `edit_comment` | `PATCH /api/mcp/boards/{id}/cards/{card_id}/comments/{comment_id}` | Edit a comment's text. | `{"board_id":"board_123","card_id":"card_123","comment_id":"comment_123","text":"Updated"}` |
| `delete_comment` | `DELETE /api/mcp/boards/{id}/cards/{card_id}/comments/{comment_id}` | Delete a comment. | `{"board_id":"board_123","card_id":"card_123","comment_id":"comment_123"}` |
| `add_checklist` | `POST /api/mcp/boards/{id}/cards/{card_id}/checklists` | Add a checklist with unchecked items. | `{"board_id":"board_123","card_id":"card_123","title":"QA","items":["Check logs"]}` |
| `list_checklists` | `GET /api/mcp/boards/{id}/cards/{card_id}/checklists` | List checklists and items on a card. | `{"board_id":"board_123","card_id":"card_123"}` |
| `update_checklist` | `PATCH /api/mcp/boards/{id}/cards/{card_id}/checklists/{checklist_id}` | Rename a checklist. | `{"board_id":"board_123","card_id":"card_123","checklist_id":"checklist_123","title":"QA steps"}` |
| `delete_checklist` | `DELETE /api/mcp/boards/{id}/cards/{card_id}/checklists/{checklist_id}` | Delete a checklist. | `{"board_id":"board_123","card_id":"card_123","checklist_id":"checklist_123"}` |
| `add_checklist_item` | `POST /api/mcp/boards/{id}/cards/{card_id}/checklists/{checklist_id}/items` | Add an unchecked item to a checklist. | `{"board_id":"board_123","card_id":"card_123","checklist_id":"checklist_123","text":"Run smoke test"}` |
| `update_checklist_item` | `PATCH /api/mcp/boards/{id}/cards/{card_id}/checklists/{checklist_id}/items/{item_id}` | Change item text and/or toggle done. | `{"board_id":"board_123","card_id":"card_123","checklist_id":"checklist_123","item_id":"item_123","done":true}` |
| `delete_checklist_item` | `DELETE /api/mcp/boards/{id}/cards/{card_id}/checklists/{checklist_id}/items/{item_id}` | Remove an item from a checklist. | `{"board_id":"board_123","card_id":"card_123","checklist_id":"checklist_123","item_id":"item_123"}` |
| `list_labels` | `GET /api/mcp/boards/{id}/labels` | List labels on a readable board with colors. | `{"board_id":"board_123"}` |
| `create_label` | `POST /api/mcp/boards/{id}/labels` | Create a label. Color is optional; the next palette color is used when omitted. | `{"board_id":"board_123","name":"Urgent","color":"#E0653E"}` |
| `update_label` | `PATCH /api/mcp/boards/{id}/labels/{label_id}` | Rename a label and/or change its color. | `{"board_id":"board_123","label_id":"label_123","name":"Critical","color":"#D9482B"}` |
| `delete_label` | `DELETE /api/mcp/boards/{id}/labels/{label_id}` | Delete a label and remove it from every card on the board. | `{"board_id":"board_123","label_id":"label_123"}` |
| `list_inbox` | `GET /api/mcp/inbox` | List your own notifications, newest first. | `{"limit":10,"unread_only":true}` |
| `list_due` | `GET /api/mcp/due` | List incomplete cards that are overdue or due within a number of days. | `{"days":7}` |

For `move_card` and `move_list`, you can also pass `position` as a zero-based number instead of `index`. The HTTP API accepts the same JSON body as the tool arguments, with path IDs in the URL. For example:

```bash
curl -s -X PATCH "$KANDO_URL/api/mcp/boards/board_123/labels/label_123" \
  -H "Authorization: Bearer $KANDO_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name":"Critical","color":"#D9482B"}'
```

Each tool returns compact JSON text with the IDs needed for the next call. On a permission or validation error, the tool returns `isError: true` with a clear message.

## 5. Safety and limits

- **Acts as you:** every request uses the token's user, workspace and current role. Viewer roles (Observer, Guest) and board-level observer/guest overrides cannot write.
- **Private data stays private:** private boards you cannot read are omitted from lists and search and look missing by ID. Inbox notifications are only your own.
- **Destructive tools exist:** `delete_board`, `delete_list`, `delete_card`, `delete_label`, `delete_comment`, `delete_checklist` and `delete_checklist_item` permanently remove data. Archive and unarchive tools keep data and can be reversed. Delete board needs a workspace Admin or board Admin; other deletes need edit access to the board. Viewer roles get a clear permission error.
- **Sharing stays protected:** `update_board` can change visibility only for a workspace Admin or board Admin. Other board editors cannot change sharing.
- **Plan rules stay enforced:** MCP saves use the same server checks as the web app, including automation plan rules and the Pro/Team portfolios gate for workspace collections. It cannot bypass license or plan caps.
- **Rate limit:** each token allows 120 requests per minute. A 429 response tells the agent how many seconds to wait and includes `Retry-After`.
- **Revocation:** revoking a token stops it immediately, including for a running agent process.

## 6. Example prompts

- "List my Kando boards and summarize the cards in the Product launch board."
- "Search my boards for onboarding. Move the missing-docs cards to Ready and add a three-item checklist to each."
- "What is overdue or due in the next 7 days? Group the cards by board and show their priority."
- "Create a high-priority card in Backlog from this bug report and add the reproduction steps as a checklist."
- "Add a comment to card card_123 with a short status update and mention @Teck."
- "Check my inbox and tell me which mentions still need a reply."
- "Create a board called Website refresh with Backlog, In progress and Done lists, then add the default labels check."
- "Set up a new label called Urgent, put it on every high-priority card in Launch, and list what changed."
- "Clean up old cards: archive the duplicate cards in Done and tell me which ones you archived."
- "Rename the workspace to Acme and update its description."

## 7. Troubleshooting

| Message or symptom | What to do |
| --- | --- |
| `KANDO_URL is required` or `KANDO_TOKEN is required` | Set both variables in the MCP client's `env` block (or shell for Freebuff's `$KANDO_TOKEN`). |
| `HTTP 401: This workspace token is invalid or was revoked` | Check the token value; create a new token if the old one was revoked. Confirm the server URL. |
| `HTTP 403: View-only access` | Your account or board role is read-only. Ask an Admin for Member or Admin access, or use an account that can edit. |
| `HTTP 404: Board not found or you do not have access to it` | Use `list_boards` to see readable boards. Private boards of other users are not accessible. |
| `HTTP 429: Rate limit reached` | Wait the seconds shown in the message or `Retry-After` header, then retry. |
| Server starts but the client shows no tools | Check the client log. `kando mcp` writes no startup message to stdout; it must be launched by the MCP client. Run `kando mcp --help` to confirm the binary path. |
