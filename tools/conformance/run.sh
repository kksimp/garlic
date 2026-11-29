#!/usr/bin/env bash
# Conformance runs against recorded baselines (plan-correctness W6). Prints each suite's rate,
# then only regressions and new passes; exits 1 when a suite regressed.
#   tools/conformance/run.sh [h5] [t262] [wpt]      all three by default (about 15 minutes)
#   tools/conformance/run.sh --update t262          records the run as the new baseline
# Suites: h5 = html5lib tree-construction (document tests, scripting off) through DOMParser,
# t262 = every 4th test262 test (T262_STRIDE) on the JS engine's CLI, wpt = the files of
# wpt.txt on wpt.live (WPT_BASE). Suites are fetched by fetch.sh into $CONFORMANCE_CACHE
# (~/.cache/garlic-conformance) at the commits in pins.txt; baselines are in baseline/.
# Environment: AIL_DIR (../ail), GARLIC and GJS (built binaries), CONFORMANCE_OUT
# (/tmp/conformance) for the raw results.
set -u
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd "$here/../.." && pwd)"
ail_dir="${AIL_DIR:-$root/../ail}"
out="${CONFORMANCE_OUT:-/tmp/conformance}"
mkdir -p "$out"
update=0; suites=()
for a in "$@"; do
    case "$a" in
        --update) update=1 ;;
        h5|t262|wpt) suites+=("$a") ;;
        *) echo "conformance: unknown argument $a (h5, t262, wpt, --update)" >&2; exit 2 ;;
    esac
done
[ "${#suites[@]}" -gt 0 ] || suites=(h5 t262 wpt)
need_garlic=0; for s in "${suites[@]}"; do [ "$s" != t262 ] && need_garlic=1; done
garlic="${GARLIC:-}"
if [ "$need_garlic" = 1 ] && [ -z "$garlic" ]; then
    garlic="$out/garlic"
    (cd "$root" && "$ail_dir/ail" build garlic.ail -o "$garlic") >&2 || { echo "conformance: the build failed" >&2; exit 1; }
fi
rc=0
for s in "${suites[@]}"; do
    t0=$(date +%s)
    case "$s" in
        h5)
            wpt_dir="$("$here/fetch.sh" wpt | tail -1)" || exit 1
            python3 -I "$here/h5.py" "$wpt_dir/html/syntax/parsing/resources" "$garlic" "$out/h5" > "$out/h5.txt" ;;
        t262)
            dir="$("$here/fetch.sh" test262 | tail -1)" || exit 1
            gjs="${GJS:-}"
            if [ -z "$gjs" ]; then
                gjs="$out/gjs"
                (cd "$root/js" && "$ail_dir/ail" build . -o "$gjs") >&2 || { echo "conformance: the js build failed" >&2; exit 1; }
            fi
            python3 -I "$here/t262.py" "$dir" "$gjs" "${T262_STRIDE:-4}" "${T262_WORKERS:-3}" > "$out/t262.txt" ;;
        wpt)
            "$here/wpt.sh" "$garlic" "${WPT_BASE:-https://wpt.live}" > "$out/wpt.txt" ;;
    esac
    args=("$s" "$out/$s.txt" "$here/baseline/$s.txt")
    [ "$update" = 1 ] && args+=(--update)
    python3 -I "$here/compare.py" "${args[@]}" || rc=1
    echo "  ($s: $(( $(date +%s) - t0 )) s, results in $out/$s.txt)"
done
exit "$rc"
