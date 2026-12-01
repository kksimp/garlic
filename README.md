# Garlic: a web browser written in AIL

License: AGPL-3.0 (see `LICENSE`). Moved from kksimp/ail (`tools/garlic`) with its history.

Needs the AIL toolchain: clone [kksimp/ail](https://github.com/kksimp/ail) next to this repo at the commit in `.ail-version` (ail main after v0.2.0, seed-2026.11.29b). Commands below use `../ail/ail`; `tools/check.sh` runs check, fmt and the tests against that pin. Linux (a dev machine or a cloud container) is the main test platform; macOS and Windows are checked later.

`garlic.ail` is a text-mode web browser written in AIL. The
design, scope and roadmap are in
[docs/design/garlic-browser.md](https://github.com/kksimp/ail/blob/main/docs/design/garlic-browser.md).

```sh
../ail/tools/app-host/macos/run.sh --native garlic.ail URL   # in a window, compiled
../ail/ail run garlic.ail --print URL|FILE         # the page as text
../ail/ail run garlic.ail --json URL|FILE          # the page model for agents
../ail/ail run garlic.ail --links URL|FILE         # the numbered links
../ail/ail run garlic.ail --follow 3 --print URL   # follow link 3 first (repeatable)
../ail/ail run garlic.ail --find TEXT --json URL   # scroll to TEXT first
../ail/ail run garlic.ail --do click:12 --json URL # an agent action first: follow:N, click:ID, type:ID=TEXT, submit:ID, check:ID, select:ID=OPT, open:URL, back, forward, find:TEXT, scroll:ROW, reload
../ail/ail run garlic.ail --session URL            # JSON actions on stdin, one page model per line out
../ail/ail run garlic.ail --viewport --json URL    # only the nodes in the viewport
../ail/ail run garlic.ail --budget 500 --json URL  # at most about 500 tokens: viewport, then headings, links and controls
../ail/ail run garlic.ail --diff --session URL     # after the first model, only what changed
../ail/ail run garlic.ail --keys                   # the keys
../ail/ail test garlic.ail                         # the headless tests
```

`--width N` and `--height N` set the size (100 by 32 by default).

Native macOS window (needs the SwiftUI host, ADR 0838): `../ail/tools/app-host/macos/run.sh --native garlic.ail URL` (or without `--native` to interpret); the pixel layout is the default, `--cells` selects the text grid.

| Module | Does |
|---|---|
| `html/` | WHATWG tokenizer and tree builder (all insertion modes, adoption agency, foster parenting, templates, foreign content); `html.parse(src).dump()` prints the html5lib-tests tree format; mutation functions (`set_attr`, `append`, `insert_before`, `detach`, `set_text`, `create`) record what changed |
| `css/` | CSS parser, selector matching and cascade (the properties text cells use) |
| `page/` | text-cell layout, link numbering, boxes with roles, names and positions, the page model JSON, URL resolution (RFC 3986) |
| `draw/` | the display list and colors both windows share |
| `chrome/`, `favicon/`, `history/` | the Chromium-style chrome (tab strip, toolbar, omnibox, menus), the tabs' favicons (ICO decoder included) and the history file behind the omnibox dropdown |
| `gfx/` | pixel layout: box model, proportional text, flex, grid, tables, images; `--app --pixels` |
| `--bench FILE [ROUNDS]` | page-load phases in milliseconds on a saved page: `ail build garlic.ail -o garlic && ./garlic --bench FILE [ROUNDS]` |
| `garlic.ail` | fetching, history, find, the `std.app` window and the command line |

## Pixel mode: forms, tabs, find

- Forms: click a field to type; Enter submits (GET/POST); clicking a select cycles its options.
- Tabs: Cmd-T new, Cmd-W close, Ctrl-Tab next, Cmd-Shift-T reopens; each tab keeps its own page. Right-click a tab for its menu. Many tabs shrink to their favicons; a narrow shown tab is its close button.
- Omnibox: click or Cmd-L to edit, Enter opens a URL or a DuckDuckGo search (`b`, `y`, `g` prefixes pick Bing, Yahoo, Google), Escape restores the address. Its caret, selection and the dimmed path sit by the host's measured text widths; long text slides to keep the caret in view. The icon is a padlock for https pages, an "i" for others and a magnifier while editing.
- Look: Chromium-style, light or dark as the system is (light when unknown, as in headless runs); `--light` or `--dark` fixes it (also in the toolbar menu). Pages see the same scheme (`prefers-color-scheme`, `light-dark()`, `matchMedia`). On macOS the tabs sit in the title bar beside the traffic lights (std.app.25); drag the empty strip to move the window, double-click it to zoom. Tabs show the site's favicon (`<link rel="icon">` or `/favicon.ico`; ICO, PNG, GIF, JPEG), fetched once per icon address.
- Find: Cmd-F (or the menu) opens Chromium's find bar at the top right; it searches as you type, shows `k/n`, Enter or Cmd-G steps to the next match (Shift for the previous), Escape closes. The match shown is orange, the others yellow. In the text layout `/` prompts instead and `n` finds the next.
- Omnibox dropdown: typing lists the text as a search or URL, then the pages from the history that match (kept across runs in `~/.garlic-history.txt`, or `$GARLIC_HISTORY`); Down and Up pick one, Enter opens it.
- About Garlic (menu): the Garlic and ail commits the running build came from, read from the checkout it was started in.
- Loading: the tab shows Chromium's spinner in place of the favicon while a page loads.
- Select and copy: drag over the page to select text (std.app.27); Cmd-C copies the selection, else the omnibox's text while you edit it, the find bar's text, or the link under the pointer (std.app.26); Escape clears the selection. A right-click on the page opens Chromium's page menu: Open link in new tab, Copy link address, Copy (the selection) or Copy text (the run under the pointer), Back, Forward, Reload.
- `garlic --pixels-dump URL` prints the canvas, ops (each `str` run followed by one `word X,Y WxH TEXT` line per word, where the layout puts it) and image decode status; `--boxes-dump` prints the element boxes instead (`box ID TAG X,Y WxH PATH [#ID] [.CLASS]`, border boxes in page pixels, PATH like `html[1]/body[1]/div[2]`, `invalid` for a box the layout gave no number), and both flags print both.

## Parity with Chromium: `tools/parity/run.sh`

Garlic against Chromium (Playwright, headful under Xvfb) at 1280 x 800, per site: `tools/parity/run.sh` (all of `tools/parity/sites.txt`), `tools/parity/run.sh hn wiki-main`, `tools/parity/run.sh name=URL`, `--fixtures` (the pages of `tools/parity/fixtures/`, exits 1 under a floor of `floor.txt`; `GARLIC_PARITY=1 tools/check.sh` adds it to the check), `--frozen` (script-free copies of the pages), `--firefox` (Firefox scored in Garlic's place, the calibration row) and `--first-diff SITE` (the first elements whose box diverges). The score is `parity`, the mean of `content`, `words`, `blocks` and `look`; `placed` (every word at Chromium's place) is printed beside it. [tools/parity/README.md](tools/parity/README.md) defines each column, the reference rules and the baseline.

## Load benchmark: `tools/loadbench.sh`

Garlic's window (std.app GTK host under Xvfb, `--timings`) against Chromium (Playwright) for the sites of `tools/parity/sites.txt`, three rounds each: medians of first paint (the host's first draw of Garlic's first frame with text or a picture that came, `first.drawn.ms` after `first.contentful.ms`, against first-contentful-paint; background and boxes alone are not content, for either) and load complete (`load.complete.ms`, else `nav.total`, against the `load` event), the Garlic over Chromium ratios, Garlic's `first.picture.ms` and peak RSS (the browser process's `VmHWM` in MB, sampled every 100 ms until the run stops), and the geometric means. `tools/loadbench.sh hn wiki-main` runs some. About 6 minutes for all 16 (`LOADBENCH_ROUNDS`, `LOADBENCH_TIMEOUT` 25 s; a site that times out is not run again). A Chromium status of 400 or more marks a bot wall (`ref?`), left out of the means; github.com answers this container's Garlic with a proxy refusal, so its row is not a reference either.

Recorded network, for changes of a few percent (live runs move by about 30%): `tools/loadbench.sh record` loads each site live in Garlic's window with `GARLIC_RECORD` and then in Chromium, which gets Garlic's answers and adds what only it asks for (far pictures, fonts, frames), into `/mnt/project-files/garlic/loadbench` (`LOADBENCH_REC`). `tools/loadbench.sh --replay [NAME...]` then answers both browsers from a copy of it under `LOADBENCH_OUT`, nothing from the network: the same bytes, each answer after `LOADBENCH_DELAY` ms (40) plus its size at `LOADBENCH_MBPS` (0, no limit), the recording's page clock and seeded random numbers, Chromium headless, both at `LOADBENCH_NICE` (-10 as root). Requests never recorded fail in both and are counted (`miss C/G`). Connection, TLS and proxy costs are not in it; the live mode keeps them. The `load` pair is like for like in both directions where the request logs allow (`far` and `C-only`: what Chromium's load event waited for that Garlic never asks for; `G-only`: pictures Garlic waited for that Chromium did not ask for before its load event; `raw C/G load` keeps the uncorrected pair; tools/loadbench/table.py says how). `G cpu` is the CPU time of Garlic's process at the load's end, which other jobs on a shared box move much less than the wall times. The last line, `loadbench: paint ... load ... done ... strict ...; Garlic geomean ms ... cpu ...`, is the one to quote per commit; `LOADBENCH_OUT/summary.json` keeps the table and `python3 tools/loadbench/spread.py OUT1 OUT2 ...` prints the run-to-run spread of several runs. For a before/after, build both binaries and run `GARLIC=BIN LOADBENCH_OUT=/tmp/lb-a tools/loadbench.sh --replay` with each, alternating, on the same box state, `LOADBENCH_ROUNDS=5` for small changes. Measured 2026-12-01 on the shared 4-core box (load average 3 to 9 from other lanes), five runs of 13 reference sites: the geomeans moved by 5% (Garlic CPU, done ratio), 10% (load ratio) and 18% (paint ratio; then the first draw after any first frame counted, and Reddit's near-blank first frame counted or not by a few ms of draw timing: paint has been the first contentful draw since 2026-12-01) from lowest to highest, single sites by up to 30-70% when another job peaked; on a quiet box the wall columns move less. Quote `G cpu` for CPU work and the wall columns over several runs.

## Script benchmark: `tools/jsbench.sh`

DuckDuckGo, X, BBC News and YouTube loaded headless from a recording of their network (`GARLIC_RECORD=DIR`, `GARLIC_REPLAY=DIR`; the page clock and random numbers are fixed too), so each run executes the same statements: it prints `js.steps`, `script.run` and CPU seconds per run, and `tools/jsbench.sh cg` the instructions under callgrind. `tools/jsbench.sh record` makes new recordings; those of 2026-11-30 are in `/mnt/project-files/garlic/jsbench` (`JSBENCH_DIR`). See docs/garlic-browser.md, "Script benchmark".

## Conformance: `tools/conformance/run.sh`

html5lib tree-construction (through `DOMParser`), every 4th test262 test (the `js` CLI) and the WPT files of `tools/conformance/wpt.txt` (on wpt.live), each against a recorded baseline in `tools/conformance/baseline/`: it prints the rates and only regressions and new passes, and exits 1 on a regression. `run.sh h5`, `run.sh t262`, `run.sh wpt` run one; `run.sh --update SUITE` records a new baseline. `fetch.sh` fetches the suites at the commits in `pins.txt` into `~/.cache/garlic-conformance` (shallow and sparse git fetches; see its header for what the proxy lets through and the fallbacks). `GARLIC_CONFORMANCE=1 tools/check.sh` adds it to the check, as `GARLIC_PARITY=1` adds the parity fixtures. Measured 2026-11-29 (about 7 minutes with built binaries): html5lib 332/1753 (18.9%; 34.2% ignoring the doctype line), test262 8023/13084 (61.3%, test262 of 2026-11-29), WPT 16/118 files, 1685/4738 subtests. WPT runs on the live server, so a timing-dependent file can move a little between runs (reported as `better`, or as a regression).

Network behaviour (cookies on redirects, the final address, gzip, sheets with cookie and Referer) is checked against a scripted site with `netcheck/check.sh` (`GARLIC=path` runs it against a native build).
## Agents: `garlic --serve`

An MCP server on stdio (JSON-RPC, one message per line). Tools: `open`, `observe`, `act`, `find`, `extract`, `screen` (what is drawn, as items an agent can ask about by point, region, role, colour or text, within a token budget; `std.screen`, ADR 0878), `screenshot` (the pixel layout as drawing operations). Same page model and actions as `--session`. `ail build garlic.ail` builds natively; the dumps match the interpreter's and run about 5x faster.

Trust rules in `--serve`: `--allow host,host` limits the sites an agent may open or use (default `*`); an `act` that sends data (`submit`) is held until repeated with `"confirm":true`; the `log` tool returns what the session did.

## Agents on the running window: `--attach`

`garlic --app --attach [--allow host,host]` starts the window with an MCP server on 127.0.0.1 (a free port, `POST /mcp`, JSON-RPC). The address and a bearer token go to `~/.garlic-attach.json` (mode 600); agents on this machine, including a Claude session on the same Mac, read it and send the same tools as `--serve`. The window shows an "Agent attached" line with the call count. An agent may use the sites the tabs show plus those from `--allow`; `submit` needs `"confirm":true`; the `log` tool lists what it did. It rides the `std.app` inbox (ADR 0861), so the window answers between user events. Without `--attach` nothing listens.

Watches and scheduled actions (attached sessions): `watch` (`url` or the live tab, `contains`, `every` seconds), `watches`, `unwatch`, `events` (changes seen since the last call); `schedule` (`tool`, `arguments`, `in` seconds), `schedules`, `unschedule`. A one-second timer posts to the window through the inbox; scheduled calls follow the same site and confirm rules as live ones, and their results appear in `events`.

In the window, an attached agent's request to use a site it may not, or to send data (`submit`), waits for the user: an "Allow / Deny" row appears and the agent's call stays open until one is pressed. Allow on a site adds it for the session; Allow on a send permits that one send.

## Quiet pages, extraction and forms for agents

- Cookie banners, ads and trackers are hidden by default (`hush`, lists in AIL, matched at the start of a class or id token or after `-`/`_`); `--noisy` shows them. The parity and load benchmarks run with `--noisy`, as Chromium hides nothing.
- `--tables` (JSON), `--csv N` (table N as CSV), `--reader` (main content, title and token count) and `--extract "Price,Stock"` (values by label) read structure out of a page; the MCP tools are `tables`, `reader` and `fields`.
- `--forms` lists the forms as a schema; the action `fill:{"Label": value}` fills by label and submits.
- `--at X,Y` and `--where TEXT|ROLE` ground a point or a word in the page model.
