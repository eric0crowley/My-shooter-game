#!/usr/bin/env bash
# Copies the web build into the Android project (Capacitor `cap sync` needs Node 22;
# this does the same copy). The assets folder is git-ignored and NOT kept in the
# workspace (it is 48 MB) — run this right before every gradle build.
set -euo pipefail
cd "$(dirname "$0")/.."
A=android/app/src/main/assets/public
[ -f dist/index.html ] || { echo "run npm run build first" >&2; exit 1; }
rm -rf "$A" && mkdir -p "$A" && cp -r dist/. "$A/" && cp android/cordova-shim/cordova.js android/cordova-shim/cordova_plugins.js "$A/"
echo "synced $(du -sh "$A" | cut -f1) into $A"
