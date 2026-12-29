#!/usr/bin/env bash
# Film one mob per line of work, side by side (the machine-wide client slots decide how many at once).
# Usage: film.sh <mc-version> <out-dir> <scenes> <mob> [mob ...]   (jar already built; run.sh's env applies to all)
# TAG=<x> keeps two film.sh runs on the same version apart.
set -uo pipefail
VER=$1; OUT=$2; SCENES=$3; shift 3
HERE=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$OUT"
for m in "$@"; do
    MOB=$m WORK_TAG="${TAG:-film}-$m" SKIP_BUILD=1 "$HERE/run.sh" "$VER" "$OUT/$m" "$SCENES" > "$OUT/$m.log" 2>&1 &
done
wait
for m in "$@"; do echo "$m: $(grep -E 'passed, (PASS|FAIL)' "$OUT/$m.log" | tail -1)"; grep -E '^ *FAIL|FAIL ' "$OUT/$m.log" | head -5; done
true
