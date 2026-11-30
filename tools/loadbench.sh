#!/usr/bin/env bash
# Page-load benchmark: Garlic's window against Chromium, per site (plan-speed W8).
#   tools/loadbench.sh                every site of tools/parity/sites.txt
#   tools/loadbench.sh hn wiki-main   only these (names from that file, or name=URL)
# Prints, per site, the medians of first paint and load complete for both and Garlic over
# Chromium, Garlic's peak RSS (VmHWM, MB), then the geometric means. Garlic runs in the std.app window under Xvfb with
# --timings: first paint is `first.frame.ms`, load complete is `load.complete.ms` (the load
# done and the pictures near the window in), else `nav.total`. Chromium (Playwright) gives
# first-contentful-paint and the load event. A row whose Chromium status is 400 or more is a
# bot wall, not a reference: its ratios are left out of the means and marked "ref?".
# Environment: AIL_DIR (../ail), LOADBENCH_OUT (/tmp/loadbench), GARLIC (a built binary),
# AIL_APP_HOST (a built GTK host), LOADBENCH_ROUNDS (3), LOADBENCH_TIMEOUT (25 s a run; a
# site that times out is not run again). Needs xvfb-run, GTK 3 headers (or AIL_APP_HOST), node
# with playwright and python3. About 8 minutes for the 16 reference sites.
set -u
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd "$here/.." && pwd)"
ail_dir="${AIL_DIR:-$root/../ail}"
out="${LOADBENCH_OUT:-/tmp/loadbench}"
rounds="${LOADBENCH_ROUNDS:-3}"
cap="${LOADBENCH_TIMEOUT:-25}"
mkdir -p "$out/runs"
bin="${GARLIC:-}"
if [ -z "$bin" ]; then
    bin="$out/garlic"
    (cd "$root" && "$ail_dir/ail" build garlic.ail -o "$bin") >&2 || { echo "loadbench: the build failed" >&2; exit 1; }
fi
host="${AIL_APP_HOST:-$out/ail-app-host}"
if [ ! -x "$host" ]; then
    # shellcheck disable=SC2046
    gcc -O2 -w -o "$host" "$ail_dir/tools/app-host/linux/host.c" $(pkg-config --cflags --libs gtk+-3.0 fontconfig) -lm >&2 ||
        { echo "loadbench: cannot build the GTK host (apt-get install libgtk-3-dev, or set AIL_APP_HOST)" >&2; exit 1; }
fi
sites="$out/sites.txt"; : > "$sites"
if [ "$#" -eq 0 ]; then
    grep -v '^#' "$root/tools/parity/sites.txt" | awk 'NF == 2' > "$sites"
else
    for a in "$@"; do
        case "$a" in
            *=*) echo "${a%%=*} ${a#*=}" >> "$sites" ;;
            *) u="$(awk -v n="$a" '$1 == n { print $2 }' "$root/tools/parity/sites.txt")"
               [ -n "$u" ] || { echo "loadbench: no site named $a in tools/parity/sites.txt" >&2; exit 2; }
               echo "$a $u" >> "$sites" ;;
        esac
    done
fi
t_start=$(date +%s)
echo "loadbench: Chromium, $rounds rounds" >&2
LOADBENCH_TIMEOUT="$cap" node "$here/loadbench/chrome.js" "$sites" "$rounds" > "$out/chromium.jsonl" 2>> "$out/errors.log"
# One window run: waits for load.complete.ms (or nav.total and 5 s more, or the cap), then stops.
garlic_run() {
    local f="$1" url="$2" done_at=0 i
    AIL_APP_HOST="$host" setsid timeout "$cap" xvfb-run -a -s "-screen 0 1280x900x24" "$bin" --noisy --timings "$url" > "$f" 2>&1 < /dev/null &
    local pid=$!
    local hwm=0 g h
    for i in $(seq 1 $((cap * 10))); do
        sleep 0.1
        # Peak RSS of the browser process (VmHWM), sampled every tick until it is stopped.
        for g in $(pgrep -s "$pid" -x "$(basename "$bin" | cut -c1-15)" 2>/dev/null); do
            h="$(awk '/^VmHWM:/ { print $2 }' "/proc/$g/status" 2>/dev/null)"
            [ -n "$h" ] && [ "$h" -gt "$hwm" ] && hwm=$h
        done
        grep -aq "load.complete.ms" "$f" 2>/dev/null && break
        if [ "$done_at" = 0 ] && grep -aq "nav.total" "$f" 2>/dev/null; then done_at=$i; fi
        [ "$done_at" != 0 ] && [ $((i - done_at)) -ge 50 ] && break
        kill -0 "$pid" 2>/dev/null || break
    done
    kill -TERM -- "-$pid" 2>/dev/null; sleep 0.2; kill -KILL -- "-$pid" 2>/dev/null
    wait "$pid" 2>/dev/null
    [ "$hwm" -gt 0 ] && echo "timings: peak.rss.mb $((hwm / 1024))" >> "$f"
}
: > "$out/garlic.txt"
while read -r name url; do
    for r in $(seq 1 "$rounds"); do
        f="$out/runs/$name.$r.txt"
        garlic_run "$f" "$url"
        for k in first.frame.ms nav.total first.picture.ms load.complete.ms peak.rss.mb; do
            v="$(grep -a "^timings: $k " "$f" | head -1 | awk '{ print $3 }')"
            [ -n "$v" ] && echo "$name $r $k $v" >> "$out/garlic.txt"
        done
        fault="$(grep -a -m1 -o 'trap\[[^]]*\]\|Segmentation fault\|out of memory' "$f")"
        [ -n "$fault" ] && echo "$name $r fault ${fault// /_}" >> "$out/garlic.txt"
        grep -aq "nav.total" "$f" || { echo "$name $r timeout $cap" >> "$out/garlic.txt"; break; }
    done
    echo "loadbench: $name done ($(( $(date +%s) - t_start )) s)" >&2
done < "$sites"
python3 "$here/loadbench/table.py" "$out/chromium.jsonl" "$out/garlic.txt" "$sites"
echo "($(( $(date +%s) - t_start )) s; runs in $out/runs)"
