#!/usr/bin/env bash
# Restore the verified main-game public asset snapshot into workspace cache.
# Usage: bash tools/restore-main-assets.sh /path/to/main-game-public-assets-baseline.tar.gz
set -euo pipefail
if [ "$#" -ne 1 ]; then echo "Usage: bash $0 PUBLIC_ASSETS.tar.gz" >&2; exit 2; fi
ARCHIVE=$(realpath "$1"); ROOT=$(cd "$(dirname "$0")/.." && pwd)
EXPECTED=4810d01eabadb7c0f040376691f2cb5adef3b0348d0abb89fa9b9c00d0cc4cd3
printf '%s  %s\n' "$EXPECTED" "$ARCHIVE" | sha256sum -c -
CACHE="${HOME}/.cache/main-game-assets"
if [ -e "$CACHE/public" ]; then echo "Refusing to overwrite existing $CACHE/public" >&2; exit 2; fi
if [ -e "$ROOT/public" ] && [ ! -L "$ROOT/public" ]; then echo "Refusing to overwrite real $ROOT/public" >&2; exit 2; fi
mkdir -p "$CACHE"
tar -xzf "$ARCHIVE" -C "$CACHE"
if [ ! -d "$CACHE/public" ]; then echo 'Asset archive did not contain public/' >&2; exit 1; fi
if [ -L "$ROOT/public" ]; then rm "$ROOT/public"; fi
ln -s "$CACHE/public" "$ROOT/public"
echo "Assets restored. Run npm ci in $ROOT to restore dependencies."
