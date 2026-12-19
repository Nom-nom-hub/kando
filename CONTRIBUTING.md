# Contributing to Kando

Thanks for wanting to make Kando better. Kando is open source under AGPLv3, and contributions of every size are welcome: bug reports, docs fixes, tests and code.

## Before you start

- Search the [issues](https://github.com/Nom-nom-hub/kando/issues) to see if someone already reported or asked for the same thing.
- For anything large (a new view, a change to the data model, a new integration), open an issue first so we can agree on the shape before you write a lot of code.
- Small fixes can go straight to a pull request.

## Setting up

You need Go 1.24 or newer, Node.js 22 or newer and npm.

```bash
npm install
cd server && go test ./...
```

Run the app during development:

```bash
npm run dev            # web app with hot reload
cd server && go run .  # Kando server on http://localhost:8080
```

Other useful commands are listed in the README and in `package.json`.

## Making a change

1. Fork the repo and create a branch from `main`.
2. Keep the change focused. One fix or one feature per pull request.
3. Follow the style of the code around you.
4. Add or update tests for behaviour you change. Run `go test ./...` in `server/` and `npm test` at the root.
5. If the change touches the UI, check it at a desktop width and a phone width.
6. Rebase on `main` before you open the pull request.

## Commits and pull requests

- Write a clear commit message that says why, not only what.
- Describe what changed, how you tested it, and anything left open in the pull request.
- By contributing you agree that your work is licensed under the same AGPLv3 licence as the rest of the repo.

## Reporting bugs and asking for features

Use the issue templates. Plain, reproducible reports are gold: steps, what you expected, what happened, your browser or OS.

## Security

Do not open a public issue for security problems. Follow [SECURITY.md](SECURITY.md).
