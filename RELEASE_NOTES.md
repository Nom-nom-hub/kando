# Kando {{VERSION}} — Integrations, CSV import and the full MCP tool set

Kando 1.2.6 adds six integrations, the full MCP tool set for agents, and a small CSV import fix. The web app and self-hosted server are version 1.2.6.

## Integrations

- **Outbound webhooks:** Send signed JSON POST requests when boards and cards change. Choose events such as card created, moved, updated, commented, assigned or due soon, and board created. Each request sends an `X-Kando-Signature` HMAC-SHA256 signature over the timestamp and body. You can send a test delivery and see recent deliveries.
- **CSV import:** Import cards from Jira, Asana or Linear CSV exports into a new board. Kando guesses the columns, lets you remap them, and shows a preview with a row-level error report before anything is created.
- **Slack:** Connect a Slack incoming webhook to post board activity, such as new, moved, assigned, commented or due-soon cards. A `/kando` slash command creates a card from Slack.
- **GitHub:** Link a GitHub repository to a board. Pull requests and commits that mention a card are shown on that card. Opening a pull request moves matching cards to a review list when one exists, and merging moves them to a done list. Setup uses a repository webhook and an optional token.
- **Browser push notifications:** Turn on browser notifications on each device for mentions, assignments and due-soon alerts. This uses Web Push with VAPID.
- **OIDC / SSO:** Self-hosted servers can use an OpenID Connect provider for sign-in. Set `KANDO_OIDC_ISSUER`, `KANDO_OIDC_CLIENT_ID` and the other OIDC settings to show a sign-in button on the login screen.

## MCP tools for agents

- The `kando mcp` server now has 44 tools for AI agents such as Claude Code, Codex, Cursor and Freebuff.
- Agents can read workspace and member details, manage boards, lists, cards, labels, comments and checklists, search cards, and read your inbox and due cards.
- Every tool uses the existing workspace token permissions and roles. Viewer tokens can read and search, but cannot make changes.

## Fixes

- After a CSV import, the confirmation now says “from CSV” instead of “from Trello”. Trello imports still say “from Trello”.
