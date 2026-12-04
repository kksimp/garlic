#!/usr/bin/env bash
# Page-load benchmark: Garlic's window against Chromium, per site (plan-speed W8).
#   tools/loadbench.sh                every site of tools/parity/sites.txt, live network
#   tools/loadbench.sh hn wiki-main   only these (names from that file, or name=URL)
#   tools/loadbench.sh record [NAME...]    record the sites' network (live, both browsers)
#   tools/loadbench.sh --replay [NAME...]  both browsers answered from the recordings
# Recorded network (`record`, `--replay`): `record` loads each site live in Garlic's window with
# GARLIC_RECORD (images/replay.ail: every request and its answer, the page clock), then in
# Chromium, which gets Garlic's answers and adds what it asked for that Garlic did not (far
# pictures, fonts, frames). `--replay` copies the recordings under LOADBENCH_OUT and answers both
# browsers from them, nothing from the network: the same bytes, each answer after LOADBENCH_DELAY
# ms (40) plus its bytes at LOADBENCH_MBPS megabits a second (0: none), the page clock of the
# recording and seeded random numbers; a request never recorded fails as a refused connection
# in both (counted, `miss C/G`); one whose address differs from a recorded one only in runs of
# letters and digits that hold a digit (times, random numbers, fresh ids in beacons) gets the
# first such answer, in both (counted, `near C/G` in the notes). Both run at LOADBENCH_NICE (-10 when root: other jobs on the
# box move the numbers less), Chromium headless. The network itself (connections, TLS, the
# proxy: ail's std.net) is left out; the live mode keeps it. Recordings: LOADBENCH_REC
# (/mnt/project-files/garlic/loadbench when /mnt/project-files/garlic exists, else
# ~/.cache/garlic/loadbench), DIR/NAME/{clock.txt,net/}. A site whose recording is a bot check
# page is listed in tools/loadbench/no-replay.txt and left out of `--replay`.
# Prints, per site, the medians for both and Garlic over Chromium of three pairs, Garlic's peak
# RSS (VmHWM, MB), then the geometric means. Garlic runs in the std.app window under Xvfb with
# --timings; every time is ms from the start of the load.
#   paint  Chromium's first-contentful-paint against the moment the host began to draw the first
#          page canvas with content on it (`first.drawn.ms`, read from the host's AIL_HOST_DEBUG
#          log): the first draw once Garlic's first frame with text or a picture that came went out
#          (`first.contentful.ms`, when its update returned, about 20 ms earlier). Background and
#          boxes alone are not content, as for Chromium; before 2026-12-01 the first draw after
#          `first.frame.ms` counted, so a near-blank first frame (Reddit's shell) was paint
#          or not depending on a few ms of draw timing.
#   load   Chromium's load event against the later of `scripts.in.ms` (the document's scripts and
#          load handlers ran and no script or module script they inserted waits; `import()` targets
#          don't hold it, as they don't hold Chromium's) and `pictures.in.ms`
#          (the last batch of pictures near the window came): what the load event waits for. Not the same
#          in two ways, one each way: Chromium also waits for pictures far below the window that
#          are not `loading=lazy`, for frames and for fonts in use; Garlic's own `load` handlers
#          run before the scripts the page inserted.
#   done   Chromium's network going quiet after load (`quiet`, tools/loadbench/chrome.js) against
#          `load.complete.ms`: the scripts' requests answered, their timers run, the page laid
#          out, the pictures near the window in. The last column is `done` over Chromium's load
#          event, the strict reading of the round-5 target.
# Chromium (Playwright) runs headless, a process per run as Garlic's is; a site whose headless
# status is 400 or more (a bot wall for "HeadlessChrome") runs headful under Xvfb instead and
# is marked "headful" (a window drawn by Xvfb costs Chromium about 150 ms of first paint); one
# still 400 or more, one that shows a check page and one in tools/parity/exclude.txt is no
# reference: its ratios are left out of the means and marked "ref?". The two browsers run in
# turn, round by round, after one plain request for the page (LOADBENCH_PRIME=0: none).
# Environment: AIL_DIR (../ail), LOADBENCH_OUT (/tmp/loadbench), GARLIC (a built binary),
# AIL_APP_HOST (a built GTK host), LOADBENCH_ROUNDS (3), LOADBENCH_TIMEOUT (25 s a run; a
# site that times out is not run again). The table is also written as LOADBENCH_OUT/summary.json;
# tools/loadbench/spread.py OUT1 OUT2 ... prints the run-to-run spread of several runs.
# Where the load time goes: LOADBENCH_THREADS=1 (Garlic's threads' CPU every 20 ms) and
# LOADBENCH_TRACE=1 (Chromium's trace), then tools/loadbench/timeline.py OUT NAME...; both
# cost their browser time, so such a run is for the breakdown, not the table.
# LOADBENCH_OUT must be where files can be made executable. Needs xvfb-run, GTK 3 headers (or
# AIL_APP_HOST), node with playwright and python3. About 12 minutes for the 16 reference sites.
set -u
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd "$here/.." && pwd)"
ail_dir="${AIL_DIR:-$root/../ail}"
out="${LOADBENCH_OUT:-/tmp/loadbench}"
rounds="${LOADBENCH_ROUNDS:-3}"
cap="${LOADBENCH_TIMEOUT:-25}"
bench=live
case "${1:-}" in record) bench=record; shift ;; --replay) bench=replay; shift ;; esac
if [ -n "${LOADBENCH_REC:-}" ]; then rec="$LOADBENCH_REC"
elif [ -d /mnt/project-files/garlic ]; then rec=/mnt/project-files/garlic/loadbench
else rec="$HOME/.cache/garlic/loadbench"; fi
delay="${LOADBENCH_DELAY:-40}"
mbps="${LOADBENCH_MBPS:-0}"
nice_by="${LOADBENCH_NICE:-}"
[ -z "$nice_by" ] && { if [ "$bench" = replay ] && [ "$(id -u)" = 0 ]; then nice_by=-10; else nice_by=0; fi; }
rm -rf "$out/runs"; mkdir -p "$out/runs"
bin="${GARLIC:-}"
if [ -z "$bin" ]; then
    bin="$out/garlic"
    (cd "$root" && AIL_FIX=0 "$ail_dir/ail" build garlic.ail -o "$bin") >&2 || { echo "loadbench: the build failed" >&2; exit 1; }
fi
host="${AIL_APP_HOST:-$out/ail-app-host}"
if [ ! -x "$host" ]; then
    # shellcheck disable=SC2046
    gcc -O2 -w -o "$host" "$ail_dir/tools/app-host/linux/host.c" $(pkg-config --cflags --libs gtk+-3.0 fontconfig pangoft2) -lm >&2 ||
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
if [ "$bench" = replay ]; then
    # The sites with a recording, copied where reading them costs the same every run.
    # Not the ones in tools/loadbench/no-replay.txt: their recording is a bot check page.
    rm -rf "$out/rec"; mkdir -p "$out/rec"
    while read -r name url; do
        why="$(awk -v n="$name" '$1 == n { $1 = ""; print substr($0, 2) }' "$here/loadbench/no-replay.txt")"
        if [ -n "$why" ]; then echo "loadbench: $name left out of the replay: $why" >&2
        elif [ -d "$rec/$name/net" ]; then cp -r "$rec/$name" "$out/rec/$name"
        else echo "loadbench: no recording of $name in $rec (tools/loadbench.sh record $name)" >&2; fi
    done < "$sites"
    awk -v d="$out/rec" '{ if (system("test -d " d "/" $1) == 0) print }' "$sites" > "$sites.rec"; mv "$sites.rec" "$sites"
fi
t_start=$(date +%s)
rm -rf "$out/chromium"; mkdir -p "$out/chromium" "$out/chromium-headful"
: > "$out/chromium.jsonl"; : > "$out/chromium-headful.jsonl"
# One Chromium run (a process of its own, as Garlic's is): chrome_run NAME URL ROUND MODE,
# MODE headless or headful (under Xvfb). Prints the status it got.
chrome_run() {
    local name="$1" url="$2" r="$3" mode="$4" one="$out/one.txt" row
    echo "$name $url" > "$one"
    if [ "$bench" = replay ] || [ "$bench" = record ]; then
        local how=LOADBENCH_REPLAY where="$out/rec"
        [ "$bench" = record ] && { how=LOADBENCH_RECORD; where="$rec"; }
        row="$(env "$how=$where" LOADBENCH_ROUND="$r" LOADBENCH_DELAY="$delay" LOADBENCH_MBPS="$mbps" LOADBENCH_TIMEOUT="$cap" nice -n "$nice_by" timeout $((cap + 40)) node "$here/loadbench/chrome.js" "$one" 1 "$out/chromium" 2>> "$out/errors.log" | tail -1)"
        echo "$row" >> "$out/chromium.jsonl"
    elif [ "$mode" = headful ]; then
        row="$(LOADBENCH_HEADLESS=0 LOADBENCH_TIMEOUT="$cap" xvfb-run -a -s "-screen 0 1280x900x24" node "$here/loadbench/chrome.js" "$one" 1 2>> "$out/errors.log" | tail -1)"
        echo "$row" >> "$out/chromium-headful.jsonl"
    else
        row="$(LOADBENCH_HEADLESS=1 LOADBENCH_ROUND="$r" LOADBENCH_TIMEOUT="$cap" node "$here/loadbench/chrome.js" "$one" 1 "$out/chromium" 2>> "$out/errors.log" | tail -1)"
        echo "$row" >> "$out/chromium.jsonl"
    fi
    echo "$row" | sed -n 's/.*"status":\([0-9]*\).*/\1/p'
}
# One window run: waits for load.complete.ms (or nav.total and 5 s more, or the cap), then stops.
garlic_run() {
    local f="$1" url="$2" done_at=0 i
    # The host's debug log through a pipe, each line stamped as it comes (ms since 1970).
    rm -f "$out/host.fifo" "$f.host"; mkfifo "$out/host.fifo"
    python3 -c 'import sys, time
for line in open(sys.argv[1]):
    sys.stdout.write("%d %s" % (time.time() * 1000, line)); sys.stdout.flush()' "$out/host.fifo" > "$f.host" 2>/dev/null &
    local stamper=$!
    local genv=()
    case "$bench" in
        replay) genv=(GARLIC_REPLAY="$out/rec/$3" GARLIC_REPLAY_DELAY="$delay" GARLIC_REPLAY_MBPS="$mbps" GARLIC_REPLAY_LOG=1) ;;
        record) genv=(GARLIC_RECORD="$rec/$3") ;;
    esac
    env "${genv[@]}" AIL_HOST_DEBUG="$out/host.fifo" AIL_APP_HOST="$host" setsid nice -n "$nice_by" timeout "$cap" xvfb-run -a -s "-screen 0 1280x900x24" "$bin" --noisy --timings "$url" > "$f" 2>&1 < /dev/null &
    local pid=$!
    # LOADBENCH_THREADS=1: each thread's CPU time every 20 ms in RUN.threads (timeline.py).
    [ "${LOADBENCH_THREADS:-0}" = 1 ] && python3 "$here/loadbench/threads.py" "$pid" "$(basename "$bin")" "$f.threads" &
    local hwm=0 g h cpu=0 c
    for i in $(seq 1 $((cap * 10))); do
        sleep 0.1
        # Peak RSS of the browser process (VmHWM), sampled every tick until it is stopped, and
        # its CPU time (user + system, all threads) so far: the last sample is within a tick of
        # the load's end.
        for g in $(pgrep -s "$pid" -x "$(basename "$bin" | cut -c1-15)" 2>/dev/null); do
            h="$(awk '/^VmHWM:/ { print $2 }' "/proc/$g/status" 2>/dev/null)"
            [ -n "$h" ] && [ "$h" -gt "$hwm" ] && hwm=$h
            c="$(sed 's/.*) //' "/proc/$g/stat" 2>/dev/null | awk '{ print $12 + $13 }')"
            [ -n "$c" ] && cpu=$c
        done
        grep -aq "load.complete.ms" "$f" 2>/dev/null && break
        if [ "$done_at" = 0 ] && grep -aq "nav.total" "$f" 2>/dev/null; then done_at=$i; fi
        [ "$done_at" != 0 ] && [ $((i - done_at)) -ge 50 ] && break
        kill -0 "$pid" 2>/dev/null || break
    done
    kill -TERM -- "-$pid" 2>/dev/null; sleep 0.2; kill -KILL -- "-$pid" 2>/dev/null
    wait "$pid" 2>/dev/null
    # A host that never opened the pipe leaves the stamper waiting: open it once.
    : > "$out/host.fifo" & sleep 0.1; kill "$stamper" $! 2>/dev/null; wait "$stamper" 2>/dev/null
    [ "$hwm" -gt 0 ] && echo "timings: peak.rss.mb $((hwm / 1024))" >> "$f"
    [ "$cpu" -gt 0 ] && echo "timings: cpu.ms $((cpu * 1000 / $(getconf CLK_TCK)))" >> "$f"
    # The host's first draw of the page canvas once the first frame with content (text or a
    # picture that came: `first.contentful.ms`, as Chromium's first-contentful-paint) was ready,
    # the last document's when the page navigated itself, from the load's start. Without the
    # content mark (a page with none), from the first frame.
    local start frame drawn
    start="$(grep -a "^timings: start.epoch.ms " "$f" | tail -1 | awk '{ print $3 }')"
    frame="$(grep -a "^timings: first.contentful.ms " "$f" | tail -1 | awk '{ print $3 }')"
    [ -n "$frame" ] || frame="$(grep -a "^timings: first.frame.ms " "$f" | tail -1 | awk '{ print $3 }')"
    if [ -n "$start" ] && [ -n "$frame" ]; then
        drawn="$(awk -v s="$start" -v fr="$frame" '$2 == "draw" && $4 == "page" && $1 >= s + fr { for (i = 5; i < NF; i++) if ($i == "ops" && $(i + 1) > 1) { print $1 - s; exit } }' "$f.host")"
        [ -n "$drawn" ] && echo "timings: first.drawn.ms $drawn" >> "$f"
    fi
}
: > "$out/garlic.txt"
if [ "$bench" = record ]; then
    # Garlic first (its answers are the recording), then Chromium, which adds what it lacks.
    while read -r name url; do
        rm -rf "${rec:?}/$name"; mkdir -p "$rec/$name"
        garlic_run "$out/runs/$name.rec.txt" "$url" "$name"
        g_n=$(find "$rec/$name/net" -name '*.meta' 2>/dev/null | wc -l)
        chrome_run "$name" "$url" 1 headless > /dev/null
        c_n=$(find "$rec/$name/net" -name '*.meta' 2>/dev/null | wc -l)
        echo "loadbench: recorded $name: $g_n answers from Garlic, $((c_n - g_n)) more from Chromium ($(( $(date +%s) - t_start )) s)"
    done < "$sites"
    exit 0
fi
# The runs of one site: the two browsers in turn, round by round, the first of a round
# changing each round and each site, after one plain request for the page, so both find the
# proxy's own connection to the site open (it stays open a few seconds, and the browser that
# went second was up to 150 ms ahead on every new connection). Replayed, nothing is primed.
site_no=0
while read -r name url; do
    site_no=$((site_no + 1))
    mode=headless; garlic_out=0
    for r in $(seq 1 "$rounds"); do
        [ "$bench" = live ] && [ "${LOADBENCH_PRIME:-1}" = 1 ] && curl -s -o /dev/null -m 10 "$url" 2>/dev/null
        for turn in 0 1; do
            if [ $(( (r + site_no + turn) % 2 )) = 0 ]; then
                st="$(chrome_run "$name" "$url" "$r" "$mode")"
                # A bot wall for "HeadlessChrome": this site's reference runs with a window.
                if [ "$mode" = headless ] && [ "${st:-0}" -ge 400 ]; then
                    mode=headful
                    chrome_run "$name" "$url" "$r" "$mode" > /dev/null
                fi
                continue
            fi
            [ "$garlic_out" = 1 ] && continue
            f="$out/runs/$name.$r.txt"
            garlic_run "$f" "$url" "$name"
            for k in first.frame.ms first.contentful.ms first.drawn.ms nav.total first.picture.ms scripts.in.ms pictures.in.ms load.complete.ms hops js.stopped peak.rss.mb cpu.ms js.steps script.run script.parse script.compile layout.pixels; do
                v="$(grep -a "^timings: $k " "$f" | tail -1 | awk '{ print $3 }')"
                [ -n "$v" ] && echo "$name $r $k $v" >> "$out/garlic.txt"
            done
            if [ "$bench" = replay ]; then
                echo "$name $r replay.miss $(grep -ao 'replay: [0-9]* miss ' "$f" | wc -l)" >> "$out/garlic.txt"
                echo "$name $r replay.near $(grep -ao 'replay: [0-9]* near ' "$f" | wc -l)" >> "$out/garlic.txt"
            fi
            fault="$(grep -a -m1 -o 'trap\[[^]]*\]\|Segmentation fault\|out of memory' "$f")"
            [ -n "$fault" ] && echo "$name $r fault ${fault// /_}" >> "$out/garlic.txt"
            grep -aq "nav.total" "$f" || { echo "$name $r timeout $cap" >> "$out/garlic.txt"; garlic_out=1; }
        done
    done
    echo "loadbench: $name done ($(( $(date +%s) - t_start )) s)" >&2
done < "$sites"

echo "loadbench: $bench network, $(date -u +%Y-%m-%dT%H:%MZ), garlic $(git -C "$root" rev-parse --short HEAD 2>/dev/null), load average $(cut -d' ' -f1-3 /proc/loadavg)$([ "$bench" = replay ] && echo ", delay $delay ms, $mbps Mbit/s (0: no limit), nice $nice_by")"
python3 "$here/loadbench/table.py" "$out/chromium.jsonl" "$out/garlic.txt" "$sites" "$out/chromium-headful.jsonl" "$root/tools/parity/exclude.txt" "$out"
echo "($(( $(date +%s) - t_start )) s; runs in $out/runs)"
