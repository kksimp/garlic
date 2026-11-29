#!/usr/bin/env bash
# The parity harness: Garlic against Chromium, per site, at 1280 x 800.
#   tools/parity/run.sh                 every site of tools/parity/sites.txt
#   tools/parity/run.sh hn wiki-main    only these
#   tools/parity/run.sh name=URL        any page (a file:// URL works for fixtures)
# Environment: AIL_DIR (../ail), PARITY_OUT (/tmp/parity), PARITY_SHOTS=0 skips Garlic's window
# pictures (no GTK or Xvfb needed then), PARITY_REUSE=1 keeps Chromium captures already in
# PARITY_OUT, GARLIC=path uses a built binary. Prints one row per site and the mean; see score.py
# for what the columns mean. Needs node with playwright, python3 (Pillow for pictures).
set -u
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd "$here/../.." && pwd)"
ail_dir="${AIL_DIR:-$root/../ail}"
out="${PARITY_OUT:-/tmp/parity}"
mkdir -p "$out"
bin="${GARLIC:-}"
if [ -z "$bin" ]; then
    bin="$out/garlic"
    (cd "$root" && "$ail_dir/ail" build garlic.ail -o "$bin") >&2 || { echo "parity: the build failed" >&2; exit 1; }
fi
host=""
if [ "${PARITY_SHOTS:-1}" = 1 ] && command -v xvfb-run >/dev/null && command -v xdotool >/dev/null && command -v import >/dev/null; then
    host="${AIL_APP_HOST:-$out/ail-app-host}"
    if [ ! -x "$host" ]; then
        if pkg-config --exists gtk+-3.0 2>/dev/null; then
            # shellcheck disable=SC2046
            gcc -O2 -w -o "$host" "$ail_dir/tools/app-host/linux/host.c" $(pkg-config --cflags --libs gtk+-3.0 fontconfig) -lm >&2 || host=""
        else
            echo "parity: no GTK 3 headers (apt-get install libgtk-3-dev xdotool); scores only, no pictures" >&2
            host=""
        fi
    fi
fi
sites=()
if [ "$#" -eq 0 ]; then
    while read -r n u; do case "$n" in ''|'#'*) ;; *) sites+=("$n=$u") ;; esac; done < "$here/sites.txt"
else
    for a in "$@"; do
        case "$a" in
            *=*) sites+=("$a") ;;
            *) u="$(awk -v n="$a" '$1 == n { print $2 }' "$here/sites.txt")"
               [ -n "$u" ] || { echo "parity: no site named $a in sites.txt" >&2; exit 2; }
               sites+=("$a=$u") ;;
        esac
    done
fi
python3 "$here/score.py" --head
rows="$out/rows.txt"; : > "$rows"
for s in "${sites[@]}"; do
    name="${s%%=*}"; url="${s#*=}"
    if [ "${PARITY_REUSE:-0}" != 1 ] || [ ! -s "$out/$name.chromium.json" ]; then
        (cd "$here" && node chromium.js "$name" "$url" "$out") 2>> "$out/errors.log"
    fi
    [ -s "$out/$name.chromium.json" ] || { echo "$name  chromium capture failed (see $out/errors.log)"; continue; }
    t0="$(date +%s%N)"
    timeout "${PARITY_TIMEOUT:-90}" "$bin" --pixels-dump --pixel-width 1280 "$url" > "$out/$name.garlic.txt" 2> "$out/$name.garlic.err"
    rc=$?
    echo "$name rc=$rc ms=$(( ($(date +%s%N) - t0) / 1000000 ))" >> "$out/garlic-runs.log"
    if [ -n "$host" ]; then
        : > "$out/$name.garlic.png"   # never score a picture from an earlier run
        "$here/garlic-shot.sh" "$bin" "$host" "$url" "$out/$name.garlic.png" 1280 800 2>> "$out/errors.log" ||
            "$here/garlic-shot.sh" "$bin" "$host" "$url" "$out/$name.garlic.png" 1280 800 2>> "$out/errors.log"   # Xvfb sometimes loses a grab
    fi
    python3 "$here/score.py" "$name" "$out" | tee -a "$rows"
done
awk '{ n += 1; p += $2; y += $3; f += $4; t += $5 } END { if (n) printf "%-14s%7.1f%6.1f%6.1f%6.1f   (%d sites)\n", "MEAN", p / n, y / n, f / n, t / n, n }' "$rows"
