#!/usr/bin/env bash
# End-of-turn safety copy: the full git history in one file (~36 MB) that is
# uploaded to Drive. Restore with:  git clone RageOfFight-backup.bundle user-shooter
set -euo pipefail
cd "$(dirname "$0")/.."
OUT=${1:-/home/user/.cache/RageOfFight-backup.bundle}
[ -z "$(git status --porcelain)" ] || echo "warning: uncommitted changes are NOT in the bundle" >&2
git bundle create "$OUT" --all 2>/dev/null
git bundle verify "$OUT" >/dev/null 2>&1 && echo "$OUT $(stat -c%s "$OUT") $(git rev-parse --short HEAD)"
