#!/usr/bin/env bash
# Checks this app against the pinned AIL commit (see .ail-version). Linux, macOS or a cloud container.
# Expects the ail repository at ../ail (or AIL_DIR) checked out at the pinned commit.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ail_dir="${AIL_DIR:-$here/../ail}"
want="$(head -n 1 "$here/.ail-version")"
have="$(git -C "$ail_dir" rev-parse HEAD)"
[ "$have" = "$want" ] || { echo "check: $ail_dir is at $have, pinned $want" >&2; exit 2; }
cd "$here"
"$ail_dir/ail" check .
"$ail_dir/ail" fmt --check .
"$ail_dir/ail" test garlic.ail
# Opt-in, slower checks that need the network or Chromium: GARLIC_PARITY=1 runs the
# parity fixtures against their floors, GARLIC_CONFORMANCE=1 the conformance baselines.
if [ "${GARLIC_PARITY:-0}" = 1 ]; then
    PARITY_SHOTS=0 AIL_DIR="$ail_dir" tools/parity/run.sh --fixtures
fi
if [ "${GARLIC_CONFORMANCE:-0}" = 1 ]; then
    AIL_DIR="$ail_dir" tools/conformance/run.sh
fi
