#!/usr/bin/env bash
# Selected WPT files in Garlic: wpt.sh GARLIC [BASE] > RESULTS, one line per file of wpt.txt:
# `PATH PASS|FAIL<TAB>pass=N fail=N harness=STATUS`, PASS when every subtest passed. BASE is
# https://wpt.live (WPT's own live server, which builds the .any.html pages) unless given.
# Three files at once, 120 s each (WPT_TIMEOUT).
set -u
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
garlic="$1"; base="${2:-https://wpt.live}"
one() {
    local p="$1" o pass fail hs
    o="$(timeout "${WPT_TIMEOUT:-120}" "$garlic" --print --width 300 "$base/$p" 2>/dev/null | tr -d '\000')"
    pass="$(grep -o '[0-9]* Pass' <<< "$o" | head -1 | grep -o '[0-9]*')"
    fail="$(grep -o '[0-9]* \(Fail\|Timeout\|Not Run\|Precondition Failed\)' <<< "$o" | grep -o '^[0-9]*' | paste -sd+ | bc 2>/dev/null)"
    hs="$(grep -o 'Harness status: [A-Za-z]*' <<< "$o" | head -1 | sed 's/.*: //')"
    pass="${pass:-0}"; fail="${fail:-0}"; hs="${hs:-NONE}"
    local verdict=FAIL
    [ "$hs" = OK ] && [ "$pass" -gt 0 ] && [ "$fail" = 0 ] && verdict=PASS
    printf '%s %s\tpass=%s fail=%s harness=%s\n' "$p" "$verdict" "$pass" "$fail" "$hs"
}
export -f one
export garlic base
grep -v '^#' "$here/wpt.txt" | awk 'NF' | xargs -P 3 -I{} bash -c 'one "$1"' _ {} | sort
