#!/usr/bin/env bash
# Reproduce historical ZIP bytes from reachable Git objects without extracting
# or storing any second source tree. Output is informational; never deletes.
set -euo pipefail
cd "$(dirname "$0")/.."
node tools/verify-project.mjs >&2
patch=21
for commit in 614b6c2 fd5c461 a9e860b 600a74d 2eb5410 615de74 3e95ee1 \
  fc245fa 43ab89d 05100c3 4810356 01d90ae 472dab5 e885d0f 321ddda \
  a3517d8 ebe09f8 3a39508 9300c64 dfd1d08 a3e5947 2f83ddd 5344199 1ce3f77 05b9b57; do
  git merge-base --is-ancestor "$commit" HEAD
  name="My-shooter-game-v1.9.$patch-r$((patch+51))"
  case "$patch" in
    23|24|25|30|31) prefix="$name/" ;;
    26|27|32|33|34|35|44|45) prefix='' ;;
    *) prefix='My-shooter-game/' ;;
  esac
  hash=$(git archive --format=zip --prefix="$prefix" "$commit" | sha256sum)
  printf '%s  %s.zip\n' "${hash%% *}" "$name"
  ((patch+=1))
done
