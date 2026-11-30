#!/usr/bin/env bash
# Replayed script benchmark (plan-scripts item 6): a site's load, its network recorded once and
# answered from the recording, so every run sees the same bytes, clock and random numbers and
# the page's scripts run the same statements.
#   tools/jsbench.sh record [NAME...]   record the sites of tools/jsbench/sites.txt (live network)
#   tools/jsbench.sh [NAME...]          replay them: steps, script time and CPU per site
#   tools/jsbench.sh cg [NAME...]       the same under callgrind: instructions (slow, ~20x)
# Per site it prints js.steps (statements; equal on every run of one build), script.run (ms of
# wall time), cpu (user + system seconds of the whole process) and, with cg, Ir (instructions).
# Environment: AIL_DIR (../ail), GARLIC (a built binary, else one is built), JSBENCH_DIR (the
# recordings: /mnt/project-files/garlic/jsbench when it exists, else ~/.cache/garlic/jsbench),
# JSBENCH_ROUNDS (2), JSBENCH_OUT (/tmp/jsbench). A recording is DIR/NAME/: clock.txt (the page
# clock) and net/ (every request and its answer, by hash: images/replay.ail).
set -u
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd "$here/.." && pwd)"
ail_dir="${AIL_DIR:-$root/../ail}"
out="${JSBENCH_OUT:-/tmp/jsbench}"
rounds="${JSBENCH_ROUNDS:-2}"
if [ -n "${JSBENCH_DIR:-}" ]; then dir="$JSBENCH_DIR"
elif [ -d /mnt/project-files/garlic/jsbench ]; then dir=/mnt/project-files/garlic/jsbench
else dir="$HOME/.cache/garlic/jsbench"; fi
mode=replay
case "${1:-}" in record|cg) mode="$1"; shift ;; esac
mkdir -p "$out"
bin="${GARLIC:-}"
if [ -z "$bin" ]; then
    bin="$out/garlic"
    (cd "$root" && AIL_FIX=0 "$ail_dir/ail" build garlic.ail -o "$bin") > "$out/build.log" 2>&1 ||
        { cat "$out/build.log" >&2; echo "jsbench: the build failed" >&2; exit 1; }
fi
sites="$out/sites.txt"
grep -v '^#' "$here/jsbench/sites.txt" | awk 'NF == 3' > "$sites"
if [ "$#" -gt 0 ]; then
    : > "$sites.want"
    for a in "$@"; do
        awk -v n="$a" '$1 == n' "$here/jsbench/sites.txt" >> "$sites.want"
        grep -q "^$a " "$sites.want" || { echo "jsbench: no site named $a in tools/jsbench/sites.txt" >&2; exit 2; }
    done
    mv "$sites.want" "$sites"
fi
# One load: garlic --print with the site's step cap and no time limit; writes $2.{out,err,time}.
load() {
    local url="$1" f="$2" cap="$3"; shift 3
    /usr/bin/time -f "%U %S" -o "$f.time" "$@" "$bin" --print --console --timings --width 200 \
        --script-ms 0 --script-steps "$cap" "$url" > "$f.out" 2> "$f.err"
}
timing() { awk -v k="$2" '$1 == "timings:" && $2 == k { s += $3 } END { print s + 0 }' "$1.err"; }
if [ "$mode" = record ]; then
    while read -r name url cap; do
        rm -rf "${dir:?}/$name"; mkdir -p "$dir/$name"
        GARLIC_RECORD="$dir/$name" load "$url" "$out/$name.rec" "$cap" env
        echo "$name: recorded $(ls "$dir/$name/net" | grep -c '\.meta$') answers, js.steps $(timing "$out/$name.rec" js.steps)"
    done < "$sites"
    exit 0
fi
printf '%-8s %12s %12s %10s %8s %s\n' site js.steps script.ms cpu.s ok "Ir (cg)"
status=0
while read -r name url cap; do
    [ -d "$dir/$name/net" ] || { echo "jsbench: no recording of $name in $dir (tools/jsbench.sh record $name)" >&2; status=1; continue; }
    first=""; same=yes
    for r in $(seq 1 "$rounds"); do
        f="$out/$name.$r"
        if [ "$mode" = cg ]; then
            GARLIC_REPLAY="$dir/$name" load "$url" "$f" "$cap" valgrind --tool=callgrind --callgrind-out-file="$f.cg" -q
            ir=$(callgrind_annotate "$f.cg" 2>/dev/null | awk '/PROGRAM TOTALS/ { gsub(",", "", $1); print $1 }')
        else
            GARLIC_REPLAY="$dir/$name" load "$url" "$f" "$cap" env
            ir=-
        fi
        steps=$(timing "$f" js.steps)
        [ -z "$first" ] && first="$steps"
        [ "$steps" = "$first" ] || same=no
        cpu=$(awk '{ printf "%.2f", $1 + $2 }' "$f.time")
        printf '%-8s %12s %12s %10s %8s %s\n' "$name" "$steps" "$(timing "$f" script.run)" "$cpu" "$same" "$ir"
    done
    [ "$same" = yes ] || status=1
done < "$sites"
exit $status
