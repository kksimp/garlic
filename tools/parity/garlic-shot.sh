#!/usr/bin/env bash
# garlic-shot.sh GARLIC_BIN HOST_BIN URL OUT.png [WIDTH HEIGHT]
# Runs Garlic's window in the GTK std.app host under Xvfb, sizes the page area to
# WIDTH x HEIGHT, waits for the load to end (the `timings: nav.total` line that `--timings`
# prints once the load, scripts included, is finished and laid out; at most PARITY_WAIT s,
# 40), then until three pictures a second apart are the same (the pictures come in after),
# and writes the page area (no browser chrome) to OUT.png. Without the line it falls back to
# "the picture did not change for 3 s".
set -u
bin="$1"; host="$2"; url="$3"; out="$4"; w="${5:-1280}"; h="${6:-800}"
chrome_h=94   # the tab strip and toolbar above the page, in the host's pixels
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
export AIL_APP_HOST="$host" GARLIC_HISTORY="$tmp/history.txt" HOME="$tmp" GDK_BACKEND=x11 NO_AT_BRIDGE=1
export -n DISPLAY 2>/dev/null
xvfb-run -a -s "-screen 0 ${w}x$((h + chrome_h + 6))x24 -nolisten tcp" bash -c '
  bin="$0"; url="$1"; out="$2"; w="$3"; h="$4"; ch="$5"; tmp="$6"
  "$bin" "${PARITY_GARLIC_SCHEME:---light}" --noisy --timings "$url" >"$tmp/app.log" 2>&1 &
  pid=$!
  win=""
  for _ in $(seq 1 40); do
    win="$(xdotool search --onlyvisible --pid "$(pgrep -n -f ail-app-host)" 2>/dev/null | tail -1)"
    [ -n "$win" ] && break; sleep 0.25
  done
  [ -n "$win" ] || win="$(xdotool search --onlyvisible --name . 2>/dev/null | tail -1)"
  [ -n "$win" ] && xdotool windowmove "$win" 0 0 windowsize "$win" "$w" "$((h + ch))" 2>/dev/null
  loaded=0
  for _ in $(seq 1 $(( ${PARITY_WAIT:-40} * 4 ))); do
    if grep -q "timings: nav.total" "$tmp/app.log" 2>/dev/null; then loaded=1; break; fi
    sleep 0.25
  done
  # Garlic lays the page out again for the WIDTH the window was given; a big page (the
  # frozen stackoverflow) takes seconds, and the screen does not change meanwhile. Wait
  # until its CPU time stops growing (under 0.1 s in a second) before comparing pictures.
  cpu() { awk "{ print \$14 + \$15 }" "/proc/$pid/stat" 2>/dev/null || echo 0; }
  for _ in $(seq 1 "${PARITY_WAIT:-40}"); do
    c0="$(cpu)"; sleep 1; c1="$(cpu)"
    [ $((c1 - c0)) -lt 10 ] && break
  done
  # The window resize can wait behind the first load step and then lay the page out again after
  # the load ends, when the old picture is still up: the picture must stay the same for longer
  # than the load spent on pixel layouts (`layout.pixels`), or apple is taken at 1000 points wide.
  sleep 0.5
  px="$(awk "/timings: layout.pixels/ { print int(\$3 / 1000) + 1; exit }" "$tmp/app.log" 2>/dev/null)"
  prev=""; same=0
  need=$([ "$loaded" = 1 ] && echo $(( 2 + ${px:-0} )) || echo 3)
  for i in $(seq 1 "${PARITY_WAIT:-40}"); do
    sleep 1
    import -window root "$tmp/s.png" 2>/dev/null || continue
    # A wholly black screen is no window yet (or none any more), never a page: wait on.
    [ "$(convert "$tmp/s.png" -format "%[fx:maxima]" info: 2>/dev/null)" = 0 ] && { same=0; prev=""; continue; }
    cur="$(md5sum < "$tmp/s.png")"
    if [ "$cur" = "$prev" ] && { [ "$loaded" = 1 ] || [ "$i" -ge 5 ]; }; then same=$((same + 1)); else same=0; fi
    [ "$same" -ge "$need" ] && break
    prev="$cur"
  done
  [ "$loaded" = 1 ] || echo "garlic-shot: no load end in ${PARITY_WAIT:-40} s: $url" >&2
  [ -s "$tmp/s.png" ] && convert "$tmp/s.png" -crop "${w}x${h}+0+${ch}" +repage "$out"
  kill "$pid" 2>/dev/null; pkill -P "$pid" 2>/dev/null; wait "$pid" 2>/dev/null; true
' "$bin" "$url" "$out" "$w" "$h" "$chrome_h" "$tmp"
[ -s "$out" ]
