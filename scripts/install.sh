#!/usr/bin/env bash
# Kando self-hosted installer for Linux and macOS.
#
# Downloads the prebuilt Kando server for this computer, checks its SHA-256
# checksum, installs it and starts the server.
#
# One-line use:
#   curl -fsSL https://raw.githubusercontent.com/Nom-nom-hub/kando/main/scripts/install.sh | bash
#
# Environment variables:
#   KANDO_VERSION        Release tag, for example v1.1.0 (default: latest)
#   KANDO_INSTALL_DIR    Folder for the kando binary (default: ~/.local/share/kando)
#   KANDO_DATA_DIR       Data folder (default: <install dir>/data)
#   PORT                 Port to listen on (default: 8080)
#   KANDO_NO_START=1     Install only; do not start the server
#   KANDO_GITHUB_TOKEN   Token when the GitHub repository is private
#   KANDO_REPO           GitHub repository (default: Nom-nom-hub/kando)
#   KANDO_DOWNLOAD_BASE  Release download base URL (default: GitHub Releases)
set -euo pipefail

REPO="${KANDO_REPO:-Nom-nom-hub/kando}"
BASE_URL="${KANDO_DOWNLOAD_BASE:-https://github.com/$REPO/releases/download}"
API_URL="https://api.github.com/repos/$REPO"
TOKEN="${KANDO_GITHUB_TOKEN:-${GH_TOKEN:-}}"
VERSION="${KANDO_VERSION:-}"
PORT="${PORT:-8080}"
INSTALL_DIR="${KANDO_INSTALL_DIR:-${HOME}/.local/share/kando}"
DATA_DIR="${KANDO_DATA_DIR:-${INSTALL_DIR}/data}"

say() { printf '%s\n' "$*"; }
die() { printf 'Kando install: %s\n' "$*" >&2; exit 1; }
need() { command -v "$1" >/dev/null 2>&1 || die "This script needs '$1', but it is not installed."; }

need curl
need tar
need uname

case "$(uname -s)" in
  Linux)
    case "$(uname -m)" in
      x86_64|amd64) asset="linux-amd64" ;;
      aarch64|arm64) asset="linux-arm64" ;;
      *) die "Linux architecture $(uname -m) is not supported. Download a file from https://github.com/$REPO/releases instead." ;;
    esac
    ;;
  Darwin)
    case "$(uname -m)" in
      x86_64) asset="macos-amd64" ;;
      arm64) asset="macos-arm64" ;;
      *) die "macOS architecture $(uname -m) is not supported. Download a file from https://github.com/$REPO/releases instead." ;;
    esac
    ;;
  *)
    die "This script is for Linux and macOS. On Windows, run scripts/install.ps1 in PowerShell."
    ;;
esac

auth=()
if [ -n "$TOKEN" ]; then auth=(-H "Authorization: Bearer $TOKEN"); fi

# Find the newest release tag when no version was chosen.
if [ -z "$VERSION" ]; then
  if [ -n "$TOKEN" ]; then
    VERSION="$(curl -fsSL "${auth[@]}" -H "Accept: application/vnd.github+json" "$API_URL/releases/latest" \
      | sed -n 's/.*"tag_name"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n 1)"
  else
    resolved="$(curl -fsSLI -o /dev/null -w '%{url_effective}' "https://github.com/$REPO/releases/latest" 2>/dev/null || true)"
    VERSION="${resolved##*/}"
    case "$VERSION" in v*) ;; *) VERSION="" ;; esac
  fi
  [ -n "$VERSION" ] || die "Could not find the latest Kando release. Set KANDO_VERSION (for example v1.1.0) and try again."
fi
case "$VERSION" in
  v*) TAG="$VERSION"; NUM="${VERSION#v}" ;;
  *) TAG="v$VERSION"; NUM="$VERSION" ;;
esac
ASSET_FILE="kando-${NUM}-${asset}.tar.gz"

# Download one file from the release. A token switches to the GitHub API asset
# endpoint so a private repository works too.
download_asset() {
  name="$1"
  dest="$2"
  if [ -n "${KANDO_DOWNLOAD_BASE:-}" ] || [ -z "$TOKEN" ]; then
    curl -fsSL "$BASE_URL/$TAG/$name" -o "$dest"
    return 0
  fi
  release_json="$(curl -fsSL "${auth[@]}" -H "Accept: application/vnd.github+json" "$API_URL/releases/tags/$TAG")"
  asset_id="$(printf '%s\n' "$release_json" | awk -v target="$name" '
    /"url": "https:\/\/api\.github\.com\/.*\/releases\/assets\// { if (match($0, /assets\/[0-9]+/)) id = substr($0, RSTART + 7, RLENGTH - 7) }
    /"name": "/ { if (index($0, "\"" target "\"") > 0) { print id; exit } }
  ')"
  [ -n "$asset_id" ] || die "Release $TAG has no file named $name."
  curl -fsSL "${auth[@]}" -H "Accept: application/octet-stream" "$API_URL/releases/assets/$asset_id" -o "$dest"
}

if [ -x "$INSTALL_DIR/kando" ] && [ "$("$INSTALL_DIR/kando" version 2>/dev/null || true)" = "Kando team server ${NUM}" ]; then
  say "Kando ${NUM} is already installed in $INSTALL_DIR."
else
  tmpdir="$(mktemp -d)"
  trap 'rm -rf "$tmpdir"' EXIT
  say "Downloading Kando ${NUM} for ${asset}…"
  if ! download_asset "$ASSET_FILE" "$tmpdir/$ASSET_FILE"; then
    die "Could not download $ASSET_FILE from release $TAG. Check your connection and that the release exists."
  fi
  if download_asset "SHA256SUMS.txt" "$tmpdir/SHA256SUMS.txt" 2>/dev/null; then
    expected="$(awk -v f="$ASSET_FILE" '$2 == f { print $1 }' "$tmpdir/SHA256SUMS.txt" | head -n 1)"
    if [ -z "$expected" ]; then
      die "SHA256SUMS.txt does not list $ASSET_FILE."
    fi
    if command -v sha256sum >/dev/null 2>&1; then
      actual="$(sha256sum "$tmpdir/$ASSET_FILE" | awk '{ print $1 }')"
    elif command -v shasum >/dev/null 2>&1; then
      actual="$(shasum -a 256 "$tmpdir/$ASSET_FILE" | awk '{ print $1 }')"
    else
      die "This script needs sha256sum or shasum to check the download."
    fi
    if [ "$expected" != "$actual" ]; then
      die "Checksum check failed for $ASSET_FILE. The download may be damaged. Try again."
    fi
    say "Checksum OK."
  else
    say "Note: SHA256SUMS.txt was not available, so the checksum was not checked."
  fi
  mkdir -p "$tmpdir/unpack"
  tar -xzf "$tmpdir/$ASSET_FILE" -C "$tmpdir/unpack" || die "Could not unpack $ASSET_FILE."
  [ -f "$tmpdir/unpack/kando" ] || die "The release file did not contain the kando binary."
  mkdir -p "$INSTALL_DIR"
  cp "$tmpdir/unpack/kando" "$INSTALL_DIR/kando.new"
  chmod 755 "$INSTALL_DIR/kando.new"
  mv -f "$INSTALL_DIR/kando.new" "$INSTALL_DIR/kando"
  say "Installed Kando ${NUM} to $INSTALL_DIR/kando"
fi

mkdir -p "$DATA_DIR"
say "Data folder: $DATA_DIR"

if [ "${KANDO_NO_START:-0}" = "1" ]; then
  say "Start it later with: \"$INSTALL_DIR/kando\" serve --port $PORT --data-dir \"$DATA_DIR\""
  exit 0
fi

say ""
say "Starting Kando on port $PORT. Open http://localhost:$PORT in your browser."
say "The first-run wizard creates the admin account and shows the address to share."
say "Press Ctrl+C to stop the server. Your data stays in: $DATA_DIR"
say ""
exec "$INSTALL_DIR/kando" serve --port "$PORT" --data-dir "$DATA_DIR"
