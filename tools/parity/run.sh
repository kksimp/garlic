#!/usr/bin/env bash
# The parity harness: Garlic against Chromium, per site, at 1280 x 800. See README.md.
#   tools/parity/run.sh                 every site of tools/parity/sites.txt
#   tools/parity/run.sh hn wiki-main    only these
#   tools/parity/run.sh name=URL        any page (a file:// URL works for fixtures)
#   tools/parity/run.sh --fixtures      every page of fixtures/ as fx-NAME, and
#                                       exits 1 when a row is under its floor in floor.txt
#   tools/parity/run.sh --frozen [SITE...]   the sites frozen (freeze.js: the DOM and CSS Chromium has
#                                       after load, no scripts, its webfonts kept) into PARITY_OUT/frozen/
#                                       once, then scored from there: layout alone, stable from run to run.
#                                       Both browsers load it from serve.py on 127.0.0.1, so the fonts load
#                                       same-origin (from file:// Chromium drops cross-origin fonts)
#   tools/parity/run.sh --firefox [SITE...]  also captures each site with Firefox and prints its row
#                                       (NAME/fi) scored in Garlic's place: what a second real browser reaches
#   tools/parity/run.sh --first-diff SITE [N]  captures SITE, runs Garlic, and prints the first N elements
#                                       (document order) whose box diverges from Chromium's; with
#                                       PARITY_FROZEN=1, of SITE's frozen page (frozen first if need be)
# Each site is captured by Chromium and then loaded by Garlic straight after, so a live page is the
# same page for both. Chromium runs headful under xvfb-run (headless gets bot walls); a capture whose
# final status is 429 or 503, or that wrote nothing, is retried once. Rows whose reference is not the page (status not 200,
# under 20 words, or listed in exclude.txt) print why and are left out of the mean.
# Environment: PARITY_SCHEME=dark runs both browsers in the dark system colour scheme (light by
# default), AIL_DIR (../ail), PARITY_OUT (/tmp/parity), PARITY_SHOTS=0 skips Garlic's window pictures
# (no GTK needed then; `look` prints "-"), PARITY_REUSE=1 keeps captures already in PARITY_OUT,
# GARLIC=path uses a built binary, PARITY_HEADLESS=1 captures headless, PARITY_SO_WAIT=0 stops a
# capture at a first answer that is not 200 instead of waiting for the page's own redirect (chromium.js). Needs node with playwright,
# python3 (Pillow for pictures), xvfb-run.
# Garlic runs with --noisy (nothing hidden by hush), since Chromium hides nothing.
set -u
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd "$here/../.." && pwd)"
ail_dir="${AIL_DIR:-$root/../ail}"
out="${PARITY_OUT:-/tmp/parity}"
mkdir -p "$out"
mode=""
case "${1:-}" in --fixtures|--frozen|--firefox|--first-diff) mode="$1"; shift ;; esac
bin="${GARLIC:-}"
if [ -z "$bin" ]; then
    bin="$out/garlic"
    (cd "$root" && AIL_FIX=0 "$ail_dir/ail" build garlic.ail -o "$bin") >&2 || { echo "parity: the build failed" >&2; exit 1; }
fi
host=""
if [ "${PARITY_SHOTS:-1}" = 1 ] && [ "$mode" != --first-diff ] && command -v xvfb-run >/dev/null && command -v xdotool >/dev/null && command -v import >/dev/null; then
    host="${AIL_APP_HOST:-$out/ail-app-host}"
    if [ ! -x "$host" ]; then
        if pkg-config --exists gtk+-3.0 2>/dev/null; then
            # shellcheck disable=SC2046
            gcc -O2 -w -o "$host" "$ail_dir/tools/app-host/linux/host.c" $(pkg-config --cflags --libs gtk+-3.0 fontconfig pangoft2) -lm >&2 || host=""
        else
            echo "parity: no GTK 3 headers (apt-get install libgtk-3-dev xdotool); scores only, no pictures" >&2
            host=""
        fi
    fi
fi
# The browser runs headful in its own X server unless asked otherwise.
xv=()
if [ "${PARITY_HEADLESS:-0}" != 1 ] && command -v xvfb-run >/dev/null; then
    xv=(xvfb-run -a -s "-screen 0 1400x1000x24 -nolisten tcp")
else
    export PARITY_HEADLESS=1
fi
lookup() { awk -v n="$1" '$1 == n { print $2 }' "$here/sites.txt"; }
sites=()
if [ "$mode" = --fixtures ]; then
    for f in "$here"/fixtures/*.html; do
        n="$(basename "$f" .html)"
        sites+=("fx-$n=file://$f")
    done
elif [ "$mode" = --first-diff ]; then
    u="$(lookup "${1:-}")"; case "${1:-}" in *=*) sites+=("$1") ;; *) [ -n "$u" ] && sites+=("$1=$u") ;; esac
    [ "${#sites[@]}" = 1 ] || { echo "parity: --first-diff takes one site of sites.txt or NAME=URL" >&2; exit 2; }
    shift
elif [ "$#" -eq 0 ]; then
    while read -r n u; do case "$n" in ''|'#'*) ;; *) sites+=("$n=$u") ;; esac; done < "$here/sites.txt"
else
    for a in "$@"; do
        case "$a" in
            *=*) sites+=("$a") ;;
            *) u="$(lookup "$a")"
               [ -n "$u" ] || { echo "parity: no site named $a in sites.txt" >&2; exit 2; }
               sites+=("$a=$u") ;;
        esac
    done
fi
export PARITY_SCHEME="${PARITY_SCHEME:-light}"
scheme=""; [ "$PARITY_SCHEME" = dark ] && scheme="--dark"
export PARITY_GARLIC_SCHEME="${scheme:---light}"
if [ "$mode" = --frozen ] || { [ "$mode" = --first-diff ] && [ "${PARITY_FROZEN:-0}" = 1 ]; }; then
    mkdir -p "$out/frozen"
    for k in "${!sites[@]}"; do
        name="${sites[$k]%%=*}"; url="${sites[$k]#*=}"
        if [ ! -s "$out/frozen/$name.html" ]; then
            (cd "$here" && "${xv[@]}" node freeze.js "$name" "$url" "$out/frozen") 2>> "$out/errors.log"
        fi
    done
    # The outside pictures and fonts the pages name, fetched once into frozen/ext/ (serve.py).
    [ "${PARITY_EXT:-1}" = 0 ] || python3 "$here/serve.py" --warm "$out/frozen" >&2
    # One server for the run; its port is on its first line.
    coproc SERVE { exec python3 "$here/serve.py" "$out/frozen"; }
    trap 'kill "$SERVE_PID" 2>/dev/null' EXIT
    read -r -t 10 port <&"${SERVE[0]}" || { echo "parity: serve.py did not start" >&2; exit 1; }
    for k in "${!sites[@]}"; do
        name="${sites[$k]%%=*}"
        sites[$k]="$name=http://127.0.0.1:$port/$name.html"
    done
fi
if [ "$mode" = --firefox ]; then
    ff="$out/ff-profile"
    if [ ! -d "$ff" ]; then   # a profile that trusts the proxy's CA, when there is one
        mkdir -p "$ff"
        ca="${PARITY_CA:-/usr/local/share/ca-certificates/ccr-agent-proxy.crt}"
        if command -v certutil >/dev/null && [ -f "$ca" ]; then
            certutil -N -d "sql:$ff" --empty-password && certutil -A -n proxy-ca -t C,, -i "$ca" -d "sql:$ff"
        fi
    fi
fi
capture() {   # capture NAME URL ENGINE
    local st
    for try in 1 2; do
        (cd "$here" && PARITY_ENGINE="$3" PARITY_FF_PROFILE="${ff:-}" timeout 150 "${xv[@]}" node chromium.js "$1" "$2" "$out") 2>> "$out/errors.log"
        st="$(python3 -c 'import json,sys; c=json.load(open(sys.argv[1])); print(c.get("final_status", c.get("status")))' "$out/$1.$3.json" 2>/dev/null)"
        case "$st" in 429|503|'') [ "$try" = 1 ] && sleep 20 ;; *) break ;; esac   # '' : no capture
    done
}
[ "$mode" = --first-diff ] || python3 "$here/score.py" --head
names=()
for s in "${sites[@]}"; do
    name="${s%%=*}"; url="${s#*=}"
    names+=("$name")
    if [ "${PARITY_REUSE:-0}" != 1 ] || [ ! -s "$out/$name.chromium.json" ]; then
        rm -f "$out/$name.chromium.json"
        capture "$name" "$url" chromium
    fi
    [ -s "$out/$name.chromium.json" ] || { echo "$name  chromium capture failed (see $out/errors.log)"; continue; }
    t0="$(date +%s%N)"
    timeout "${PARITY_TIMEOUT:-90}" "$bin" $scheme --noisy --pixels-dump --boxes-dump --pixel-width 1280 "$url" > "$out/$name.garlic.txt" 2> "$out/$name.garlic.err"
    rc=$?
    echo "$name rc=$rc ms=$(( ($(date +%s%N) - t0) / 1000000 )) at=$(date -u +%FT%TZ)" >> "$out/garlic-runs.log"
    if [ "$mode" = --first-diff ]; then
        python3 "$here/score.py" --first-diff "$name" "$out" "${1:-10}"
        exit 0
    fi
    if [ -n "$host" ]; then
        : > "$out/$name.garlic.png"   # never score a picture from an earlier run
        "$here/garlic-shot.sh" "$bin" "$host" "$url" "$out/$name.garlic.png" 1280 800 2>> "$out/errors.log" ||
            "$here/garlic-shot.sh" "$bin" "$host" "$url" "$out/$name.garlic.png" 1280 800 2>> "$out/errors.log"   # Xvfb sometimes loses a grab
    fi
    python3 "$here/score.py" "$name" "$out"
    if [ "$mode" = --firefox ]; then
        rm -f "$out/$name.firefox.json"
        capture "$name" "$url" firefox
        [ -s "$out/$name.firefox.json" ] && python3 "$here/score.py" "$name" "$out" --as firefox
    fi
done
python3 "$here/score.py" --mean "$out" "${names[@]}"
[ "$mode" = --firefox ] && python3 "$here/score.py" --mean "$out" "${names[@]}" --as firefox | sed 's/^MEAN   /MEAN-ff/'
# Floors (floor.txt: NAME PARITY PLACED, "-" for none; PARITY without `look`, so pictures or none
# give the same verdict): any row under its floor fails the run.
python3 - "$here/floor.txt" "$out" "${names[@]}" <<'PY'
import json, os, sys
floors = {}
for line in open(sys.argv[1]):
    f = line.split("#")[0].split()
    if len(f) == 3:
        floors[f[0]] = f[1:]
bad = 0
for name in sys.argv[3:]:
    if name not in floors:
        continue
    path = os.path.join(sys.argv[2], name + ".score.json")
    if not os.path.exists(path):
        print(f"floor: {name} has no score"); bad += 1; continue
    r = json.load(open(path))
    for key, want in zip(("parity3", "placed"), floors[name]):
        if want != "-" and (r.get(key) is None or r[key] < float(want)):
            print(f"floor: {name} {key} {r.get(key)} is under its floor {want}"); bad += 1
sys.exit(1 if bad else 0)
PY
