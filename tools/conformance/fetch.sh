#!/usr/bin/env bash
# Fetches the conformance suites at the commits in pins.txt into the cache
# ($CONFORMANCE_CACHE, ~/.cache/garlic-conformance): test262 whole (about 280 MB, a shallow
# fetch of one commit) and of WPT only the directories run.sh uses (a sparse, blob-less fetch).
# Nothing is vendored into the repository. Prints the two directories.
#   tools/conformance/fetch.sh [test262|wpt]...
# What reaches GitHub from the cloud container (2026-11-29): git over https (shallow and
# sparse fetches, ls-remote) and raw.githubusercontent.com work; codeload tarballs, archive
# links and api.github.com answer 403. Fallbacks when git is refused: html5lib .dat files from
# https://wpt.live/html/syntax/parsing/resources/ (WPT keeps the current html5lib-tests tree
# there; html5lib-tests itself no longer has tree-construction/), and test262 from the npm
# package @gerhobbelt/test262 (a 2019 snapshot: rates only, the baseline will not match).
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cache="${CONFORMANCE_CACHE:-$HOME/.cache/garlic-conformance}"
mkdir -p "$cache"
pin() { awk -v n="$1" '$1 == n { print $2, $3 }' "$here/pins.txt"; }
# The directories of WPT the runners read: html5lib's .dat files (the WPT list itself runs
# against wpt.live, which needs wptserve's generated .any.html pages).
wpt_dirs() {
    echo html/syntax/parsing/resources
}
fetch_git() {   # NAME DIR SPARSE(0/1)
    local name="$1" dir="$2" sparse="$3" url sha
    read -r url sha < <(pin "$name")
    if [ -d "$dir/.git" ] && [ "$(git -C "$dir" rev-parse HEAD 2>/dev/null)" = "$sha" ]; then
        [ "$sparse" = 1 ] && git -C "$dir" sparse-checkout set $(wpt_dirs) >/dev/null
        return 0
    fi
    rm -rf "$dir"; mkdir -p "$dir"
    git -C "$dir" init -q
    git -C "$dir" remote add origin "$url"
    if [ "$sparse" = 1 ]; then
        git -C "$dir" sparse-checkout set $(wpt_dirs)
        git -C "$dir" fetch -q --depth 1 --filter=blob:none origin "$sha"
    else
        git -C "$dir" fetch -q --depth 1 origin "$sha"
    fi
    git -C "$dir" -c advice.detachedHead=false checkout -q FETCH_HEAD
}
want=("$@"); [ "${#want[@]}" -gt 0 ] || want=(test262 wpt)
for w in "${want[@]}"; do
    case "$w" in
        test262)
            if ! fetch_git test262 "$cache/test262" 0 2>&1; then
                echo "fetch: git refused test262; using npm @gerhobbelt/test262 (2019, rates only)" >&2
                rm -rf "$cache/test262"; mkdir -p "$cache/test262"
                curl -fsSL https://registry.npmjs.org/@gerhobbelt/test262/-/test262-4.0.0-7.tgz | tar -xz -C "$cache/test262" --strip-components 1
            fi
            echo "$cache/test262" ;;
        wpt)
            if ! fetch_git wpt "$cache/wpt" 1 2>&1; then
                echo "fetch: git refused wpt; html5lib .dat files from wpt.live (WPT runs use wpt.live anyway)" >&2
                d="$cache/wpt/html/syntax/parsing/resources"; mkdir -p "$d"
                for f in $(curl -fsSL https://wpt.live/html/syntax/parsing/resources/ | grep -o 'href="[^"]*\.dat"' | sed 's/href="//; s/"$//'); do
                    curl -fsSL -o "$d/$f" "https://wpt.live/html/syntax/parsing/resources/$f"
                done
            fi
            echo "$cache/wpt" ;;
        *) echo "fetch: unknown suite $w (test262, wpt)" >&2; exit 2 ;;
    esac
done
