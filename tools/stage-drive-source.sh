#!/usr/bin/env bash
# Stage a web source snapshot, not a clone, APK, or a public release.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
ref=$(node -p "require('./project-manifest.json').development.ref")
sha=$(node -p "require('./project-manifest.json').verifiedBuild.source")
[[ $(git symbolic-ref HEAD) == "$ref" && $(git ls-remote origin "$ref" | cut -f1) == "$(git rev-parse HEAD)" ]]
git merge-base --is-ancestor "$sha" HEAD
run=$(node -p "require('./project-manifest.json').verifiedBuild.run")
[[ $(gh api "repos/{owner}/{repo}/actions/runs/$run" --jq '.head_sha+":"+.conclusion') == "$sha:success" ]]
mkdir -p .cache/drive
out=".cache/drive/rof-web-$sha.tar.gz"
files=(src public index.html package.json package-lock.json vite.config.js version.json CREDITS.md)
paths=$(git ls-tree -r --name-only "$sha" -- "${files[@]}")
if grep -Eiq '(^|/)(node_modules|\.cache|\.env[^/]*|credentials|secrets)(/|$)|\.(pem|key|keystore|jks|p12|apk)$' <<<"$paths"; then exit 1; fi
stage=$(mktemp .cache/drive/source.XXXXXX)
trap 'rm -f "$stage"' EXIT
git archive --format=tar "$sha" -- "${files[@]}" | gzip -n >"$stage"
[[ $(gzip -dc "$stage" | git get-tar-commit-id) == "$sha" ]]
if [[ -e "$out" ]]; then cmp "$stage" "$out"; else ln "$stage" "$out"; fi
sha256sum "$out"
