# Garlic: a web browser written in AIL

> **Non-normative design note**, 2026-10-20. The designer asked for a browser
> written entirely in AIL, named Garlic, that the browser itself or an AI agent
> driving it is "hyper-aware of what's on screen". This note covers the
> architecture, the first scope, the agent-facing page model and the
> dependencies. Code lives in [`tools/garlic/`](../../tools/garlic/).

## Name

A preliminary search (2026-10-20, web search only: the USPTO, WIPO, EUIPO
registers and domain checks were unreachable from the build container) found
no web browser named Garlic and no software trademark for the word. Other
software uses it: GarlicOS (a retro-handheld OS), an AI advertising platform,
restaurant-stock and recipe apps, and a molecular viewer packaged in Debian.
"Garlic routing" is I2P's anonymity technique. This is **not legal
clearance**. The designer chose (2026-10-20) to keep the name with no
further check; it stays an internal tool until they decide otherwise.

## Goals

1. **Written in AIL**, on the standard library, no third-party engine
   (ADR 0009, ADR 0010). Ported algorithms and test data must be
   Apache-2.0-compatible (ADR 0510); the HTML and CSS algorithms are written
   from the WHATWG and W3C specifications.
2. **Agent-first.** Every frame the browser draws is also a structured page
   model an agent can read and act on, with no screenshots and no OCR: the
   browser knows what it drew and where, because it drew it.
3. **Useful early.** Each milestone is a browser someone would use for
   something.

## Architecture

The pipeline is the classic one, with one addition: the layout output is kept
as data and exposed, not only painted.

```
url ─► fetch (std.net) ─► bytes ─► decode ─► HTML tokenizer ─► tree builder ─► DOM
                                                                      │
                     CSS (UA sheet, <style>, style=) ─► cascade ──────┤
                                                                      ▼
                                   layout (boxes, lines, positions) ─► paint ─► std.ui window
                                                  │
                                                  └─► page model (roles, names, rects,
                                                      actions) ─► agent: --json, panel
```

| Stage | Module | First milestone | Later |
|---|---|---|---|
| Fetch | `std.net` | `net.request_bytes` over in-house TLS 1.3 (ADR 0360), which follows redirects; `Accept-Encoding: gzip, deflate, br, zstd` (pictures: std.net's own `gzip, deflate, br`) | cookies (with the JS engine's jar), HTTP/2 |
| Decode | `str` | gzip, deflate, br and zstd undone (`body_text`); charset from `Content-Type`, then a `<meta charset>` in the first 1024 bytes, then UTF-8 when valid and windows-1252 when not; UTF-8 and windows-1252 (with its aliases `iso-8859-1`, `us-ascii`) decoded | other legacy charsets |
| Tokenize | `html` | WHATWG tokenizer driven by the tree builder: data, RCDATA, RAWTEXT, script data (with its escaped states), PLAINTEXT, CDATA in foreign content, tags, attributes, comments, doctype with public and system ids, the full named-reference table (`html/entities.ail`, legacy names without `;`) | parse-error reporting; encoding sniffing is elsewhere |
| Tree | `html` | WHATWG tree construction: every insertion mode, active formatting elements and the adoption agency algorithm, foster parenting, templates (contents are the template's children), foreign content (SVG, MathML namespaces in `TreeNode.ns`), quirks mode (`Doc.quirks`). html5lib-tests tree-construction (html5lib 1.1 data, no fragment or scripting-on cases): 1515/1516 through `html.parse(src).dump()`. Fragment parsing (13.4, `html.parse_fragment` with a context element) for `innerHTML`, `outerHTML` and `insertAdjacentHTML`, and `DOMParser` documents, through the JS engine's `HtmlParser` hook (`jsdom.PageParser`); tools/conformance h5 through DOMParser: 1583/1753. Shadow trees (DOM §4.8): a shadow root is an element named `#shadow-root` whose `parent` is its host (`TreeNode.shadow` links the host to it), declarative ones (`<template shadowrootmode>`) attached by `Doc.declarative_shadows` after a page parses; layout and `--print` walk the flat tree (`Doc.kids`: a host's shadow children, each `<slot>` replaced by its assigned nodes or its fallback) | `document.write` still uses the engine's small parser; the customizable `<select>` and processing-instruction rules; slot `display` other than `contents` |
| Style | `css` | a fixed user-agent model (block vs inline elements, headings, `pre`, hidden elements) plus author CSS from `<style>`, linked sheets and their leading `@import` rules (64 sheets at most, each address fetched once, `disabled` and `alternate` links and print-only sheets skipped, imports 4 deep with their media queries; a link after a `<style>` element overrides it, one between two `<style>` elements still loses to the later) and `style=`; `@media` and `media=` by the window's width at 8 CSS pixels per cell (`min-width`, `max-width`, ranges, `px`/`em`/`rem`; a light screen without hover): type, `#id`, `.class` (with `\` escapes such as `.md\:flex`), `[attr]` and `[attr=~|^$*v]`, `:not()`, `:has()` (relative selectors), `:first-child`, `:last-child`, `:only-child`, `:nth-child()` and the `-last-` and `-of-type` forms, `:empty`, `:checked`, `:disabled`, `:enabled`, `:link`, `:host` and `:host(sel)`, the descendant, `>`, `+` and `~` combinators, specificity, order, `!important`; a shadow tree's `<style>` rules apply only in that tree and through `:host` to its host, the document's only outside shadow trees (`Rule.scope`); a host's own tree wins over its `:host` rules unless they are `!important`; shadow roots whose `<style>` elements are the same share one parsed and indexed copy of their rules (`Sheet.shares`), so a component's thousand instances cost one sheet; the sheets a document or shadow root adopted (`adoptedStyleSheets`, kept in the `data-garlic-adopted` attribute of the document or `#shadow-root` node with a key that lets roots with the same sheets share one parse) follow its `<style>` elements; a `:host` rule reaches only its own tree's host, never an element of the tree or of the document; `::slotted(sel)` and `slot::slotted(sel)` reach the elements assigned to that tree's slots and lose to the elements' own tree as `:host` rules do; hex escapes (`\2c `) take their trailing space `H::part(a b)` reaches the elements of H's shadow tree whose `part` names a and b, and wins over their own tree's normal rules (no `exportparts` forwarding yet); `:host-context(sel)` matches the host when it or a shadow-including ancestor matches `sel`; a `<slot>` is a box of its own, `display: contents` by default (the user-agent sheet's), so `slot { display: inline-flex }` lays it out, and inheritance, `inherit` and custom properties follow the flat tree (a slotted element inherits from its slot, a shadow root's child from the host); `display` (`none`, block or inline), `visibility: hidden`, `font-weight`, `font-style`, `text-transform: uppercase`, `white-space: pre` | dynamic pseudo-classes (`:hover`, `:active`; a static page never matches them, so the rule is dropped; `:focus`, `:focus-within` and `:focus-visible` match the element the scripts focused, `Doc.focused`), `:is`, `:where`, pseudo-elements other than `::before` and `::after`, `@supports`, colors and margins on cells, then the box model in pixels |
| Layout | `page` | text cells: block flow, inline runs, whitespace collapsing, word wrap to the window's width, lists, block quotes, `pre`; data tables (one line of text and links per cell, no `colspan`, fits the width) as aligned columns, others as cells joined by ` | ` | CSS box model on the cell grid, then pixels (needs a pixel layer) |
| Paint | `std.ui` | the text-cell window (`put_styled`), colors per run, link highlighting | pixels, images, fonts (see Dependencies) |
| Script | none | no JavaScript (decision pending with the designer) | see below |

### Why text cells first

`std.ui` is a text-cell window today (ADR 0177) and no lane covers pixels,
images or font rendering. Text-mode browsers (Lynx, w3m) show that a
cell-grid browser is genuinely useful for documentation, Wikipedia, news,
search results and forms. Rendering into cells also keeps layout exact and
testable: a page renders to a list of text rows that a test compares, the
way the editor's screen does (ADR 0181).

## First milestone (built with this note)

`./ail run tools/garlic URL|FILE`:

- **Fetch and follow**: `http`, `https` and local files (redirects followed
  by `std.net`); relative links resolved against the page URL (RFC 3986).
  A non-ASCII host name (typed, in a link, or in JS `URL`) is sent in its
  ASCII form, `bücher.example` as `xn--bcher-kva.example` (`page.ascii_host`).
- **Read**: headings, paragraphs, lists, block quotes, `pre`, horizontal
  rules, simple tables and inline emphasis, wrapped to the window width.
  Lines break at spaces and where UAX #14 allows inside a run (`unicode.line_segments`
  via `page.line_pieces`, in text cells and pixels): after hyphens, between Chinese
  and Japanese characters, never before `。` or `)`. Runs of ASCII letters, digits and
  `.,:;'"` skip the tables.
  Links are numbered `[3]`, and the title is in the window title.
- **Navigate**: Tab and Shift-Tab move between links, Enter or a click
  follows, Backspace goes back and Alt-Right forward (the last 16 pages left are kept, tree and scroll place, so neither fetches), Up/Down/PageUp/PageDown/Home/End and the
  wheel scroll, `g` opens a URL, `/` finds text (`n` again), `r` reloads,
  `q` quits.
- **Headless**: `--print` writes the rendered page as text; `--json` writes
  the page model (below); `--links` lists the links; `--follow N` and
  `--find TEXT` act first; `--width N` and `--height N` set the size. Tests
  run headless.
- **Error pages**: a 4xx or 5xx response is shown as the server sent it
  (bot checks and error pages have their own content); the status goes to
  the status line (`HTTP status 403`), and only an empty body gets Garlic's
  own page.
- **Timings**: `--timings` (or `GARLIC_TIMINGS=1`) prints where the last
  load's time went to standard error, one `timings: NAME VALUE` line each:
  `nav.total` (from the start of the load to the pixel layout after its
  last step in the window, or to the end of the headless run),
  `start.epoch.ms` (when the load began, ms since 1970, so a log stamped
  from outside can be read against it), then the
  phases that ran, in milliseconds, in load order (`fetch.document`,
  `html.parse`, `paint.first` (the first frame's sheets and layout, window
  only), `fetch.scripts`, `fetch.modules`, `script.run`, `script.parse`
  and `script.compile` (the page engine's parsing of scripts and lazy
  function bodies, and its bytecode compiles: parts of `script.run`, summed
  per document from `time.mono_ns`), `fetch.replies`,
  `fetch.sheets`, `css.parse` of linked sheets, `sheet.build` (joining the
  linked sheets and the `<style>` rules, inside a layout), `layout.cells`,
  `fetch.images` with their decoding, `layout.pixels` with the display list,
  `fetch.favicon`), then counters: `first.frame.ms` (from the start of the
  load to the update after which its first frame goes out, window only),
  `requests`, `bytes` (as received, before decompression),
  `requests.failed`, `fetch.batches` (side-by-side batches),
  `net.retries` (requests sent again after a reset), and at
  `load.complete.ms` the process's `net.stats` (std.net.78):
  `net.connections`, `net.reused`, `net.tls.full`, `net.tls.resumed`,
  `net.http1`, `net.h2`,
  `cache.fresh`, `cache.revalidated`, `sheets`, `scripts`,
  `scripts.inserted`, `modules`, `replies`, `dom.nodes.parsed`,
  `dom.mutations`, `js.steps`, `js.stopped` (the step limit or the time
  limit ended the page's scripts), `js.timed_out` (the time limit did), `script.slices` and `script.slice.max.ms` (the slices the
  scripts ran in and the longest; headless, the run is one or two slices),
  `repaints.during.load`, `relayouts`, `relayouts.skipped`, `sheet.builds`
  (page sheets built: one per style version, `css.style_version`, not one
  per layout),
  `layouts.pixels`, `cascade.calls` (element cascades the pixel layouts
  worked out, not kept from an earlier layout), `images` (pictures taken
  by the window's steps), `pictures.relayouts` (picture batches whose sizes
  moved the layout), `fetched.ahead` (scripts taken from the background
  fetch), `hops` (documents the page went on to by itself; the first
  frame, script and picture marks are the last document's), `scripts.in.ms`
  (the document's scripts and `load` handlers ran and no script or module
  script they inserted waits; a module only `import()` asked for does
  not hold it, as it does not hold Chromium's `load`), `first.picture.ms`, `pictures.in.ms` and
  `load.complete.ms` (window only: from the start of the load to the first
  and to the last batch of pictures the window took before the load's end,
  and to the step that found the load done and no picture near the window
  missing; these come after the other lines, each on its own line, the
  last `pictures.in.ms` standing), and before the load's end one
  `timings: picture.in MS URL` line per picture of each batch the window
  took (`tools/loadbench.sh` matches them against Chromium's requests). Chromium's `load` event is nearest to
  the later of `scripts.in.ms` and `pictures.in.ms`; `load.complete.ms`
  also waits for what the scripts fetch, their timers and the last layout
  (`tools/loadbench.sh` prints both against Chromium). The window asks for
  no favicon before its first load begins: the request used to open the
  site's connection before the load's clock started. Image
  and favicon requests are timed but not counted as `requests` (they go
  through `images` and `favicon`). Clocks are `time.now_ms`, so phases
  under a millisecond show as 0.
- **Net trace**: `--trace-net` (or `GARLIC_TRACE_NET=1`) prints one line
  per request to standard error as it ends: `net: GET 200 5120B 87ms URL`,
  then ` -> FINAL` after redirects and ` failed: WHY` (a std.net error as
  `Kind: message`, or `HTTP status N`); a window's picture batch adds
  `net: image WxH URL` or `net: image failed URL`.
- **Script errors**: `--console` prints the page's console lines and
  uncaught errors with their stack, innermost first, as Chrome shows it
  (`at f (url:line:col)`, ten frames at most); a frame's address is the
  script the function was made in (classes, generators and async
  functions included), and a function with no name of its own shows the
  one it was given (`var f = function () {}`, a method, `get x`). A script that does not parse reports
  `Uncaught SyntaxError: ... (at url:line:col)` with its own address (a
  module's too). Lines of an inline script count from the start of the
  script, not of the document.
- **Loading in steps** (the window): a load is a few steps, and the window
  sends a frame after each, handling the clicks, scrolls and keys that came
  meanwhile before the next: (1) the document is fetched and parsed, its
  style sheets fetched, its scripts sent to the background fetch, and it is
  laid out with `<noscript>` hidden: this frame is the first paint. As
  Chromium's preload scanner does, step (1) asks for everything the parsed
  document names before the first layout: first the first sixteen eager
  `<img>`s (their source chosen as the layout chooses it: `<picture>`
  sources by `media` and type, `srcset` by `sizes`) and
  `<link rel=preload as=image>` addresses (`media`, `imagesrcset`,
  `imagesizes`), fetched side by side in the background and sized once
  the first frame is out (an SVG's size is a parse), not decoded until the
  layout puts them near the window; then the sheets in fetch lanes; then,
  once they are in and parsed, the parser scripts (with
  `<link rel=preload as=script>` in a batch of its own). The script lanes parse what they
  fetch (`parsed_in_lane`, into the shared `vm.Preludes`), but only once the
  first frame is out (`Gate`, or after 3 s): their allocations stop the
  window thread at a GC. The first page of a window waits for the host's
  page size, not laid out first at a guessed one, and lays out only the
  page's top, two windows deep, with the rest laid out once the load is
  done or a scroll or key may need it (`gfx.layout_cut`); the pixel window
  lays the text cells out only when an agent or a key reads them
  (`Browser.ready_cells`). Each sheet is parsed
  once per load and its `@font-face` rules read once; (2) its scripts come from the background (the step waits for the
  `fetched` event, not blocking the window), its modules are fetched and
  its engine started; (3) its load runs in slices of about 40 ms
  (`SCRIPT_SLICE_MS`); (4) what its scripts asked for (`fetch` and
  XMLHttpRequest replies, inserted scripts, modules, sockets, workers) is
  answered, in slices too (the inserted scripts, modules and GET requests
  waiting together are fetched side by side, then used in turn,
  `Serving.fetch_ahead`); a refresh or a script navigation is another (1)
  to (4); (5) the page as the scripts left it is laid out with its sheets
  (the ones (1) fetched are not fetched again); then the favicon. From the
  first frame on, the pictures near the window go to the background in
  batches of sixteen, three side by side (`PICTURE_FETCHERS`), each picture
  taken as it comes; a lazy one below a first frame that was cut short
  waits for the whole layout, and the load's pictures are not done until it
  is laid out; a batch
  lays the page out again only when a picture's shape differs from the room
  it was drawn in (during the load, with the next repaint). Until a picture arrives its `<img>` keeps the room its `width` and
  `height` (or CSS) give, drawn as a light placeholder, and one with neither
  has no room. `Browser.step` runs a step; `Garlic.continue_load` asks a
  small task (`step_poster`) to post the next `load-step` event, because
  `update` itself must never post to the inbox it alone empties (a full
  inbox would wait for ever). An agent's call and a scheduled job finish
  the load first; headless runs and tests load in one call, as before, and
  get the same page. Rejected: running the load in a task that hands frames
  to the window, since the script engine holds `ref` cells a task can't
  share, so scripts must run on the window's thread anyway.
- **Scripts in slices** (the window): YouTube's scripts held the window for
  7.5 s and X's for 14 s in one step. The load (`Vm.load_page`) is now a
  row of pieces the engine runs in the same order whether whole or sliced
  (`jsdom.begin`, `Session.load_some`): each parser script, the end of
  parsing, each `defer` or module script, the load events, then each timer
  task with its microtasks; and `serve_page` answers one ask per turn
  (`Serving.turn`). A slice runs pieces until 40 ms have passed, then the
  window handles the events that came (input, resize, scroll), sends a
  frame, and runs the next slice. Escape stops the load and keeps the page
  as its scripts left it, with its engine; a link or a typed address leaves
  it. Between slices the page is laid out again only when the scripts
  changed it and at most every 250 ms (`REPAINT_MS`), or every four
  layouts' time when a layout takes longer (`repaint_gap`), with the first
  frame's sheets. Text widths the host measures during a load are laid out
  with the next repaint, or at the load's end, not in a layout of their own,
  so the first frame goes out before its runs are measured (they are asked
  for with the next update). Once the batch's scripts are in, the engine
  starts in that `fetched` event, not after the events queued before its
  step. Not cut: one script or one timer callback that runs for
  seconds, since the engine walks the syntax tree recursively and keeps no
  state a slice could resume from; a step budget inside a script needs a
  resumable interpreter (a bytecode loop or explicit frames). A canvas a
  script draws on is published at each slice's end, so a sliced load may
  show a canvas's intermediate drawings. Headless, a slice has no time
  limit, so the load runs in one call. Rejected for slicing: a wall-clock
  check in the engine's statement counter (`Vm.tick`) that throws out of a
  long script, since the script could not be resumed and the page would
  break.
- **Time limit**: the same check is the load's watchdog. A page's scripts
  get 10 s of their own running time per document (`SCRIPT_MS`,
  `--script-ms N`, 0 for none), in the window and headless: the deadline
  moves on by the time spent fetching what the scripts asked for
  (`Serving.waited`), so a slow server does not eat the scripts' budget,
  and every hop (a script navigation or refresh, at most 5) starts a new
  engine with a fresh 10 s. The engine reads the clock every 4,096
  statements (`Vm.deadline`), and past it the scripts stop for good, as the
  step limit stops them; the step limit is 50,000,000 statements per
  document (`SCRIPT_STEPS`, `--script-steps N`, 0 for none), a guard against
  a clock that does not move rather than the working limit (until
  2026-11-30 it was 5,000,000 and stopped X and YouTube before 10 s).
  `js.stopped` and `js.timed_out` in `--timings`, and the status line says
  "scripts stopped". Script callbacks after the load (clicks, input) have
  no time limit. A page whose scripts send the browser back to its own
  address is followed once (`MAX_SELF_HOPS`); after that its scripts' DOM
  is shown (`js.reloads.stopped`; BBC News reloads itself after its
  hydration fails).
- **Script benchmark** (`tools/jsbench.sh`, `images/replay.ail`):
  `GARLIC_RECORD=DIR` keeps every request `images.request` sends and its
  answer in `DIR/net/` (by a hash of method, address and body; the first
  answer wins) and the page clock in `DIR/clock.txt`; `GARLIC_REPLAY=DIR`
  answers from there, and a request that was not recorded fails as a refused
  connection, as do WebSockets. `GARLIC_REPLAY_DELAY=MS` and
  `GARLIC_REPLAY_MBPS=N` hold each answer back by a latency plus its bytes
  at a rate, and `GARLIC_REPLAY_LOG=1` prints `replay: MS METHOD STATUS
  BYTES URL` (`replay: MS miss METHOD URL` for one not recorded) as each is
  handed over: `tools/loadbench.sh --replay` gives Chromium the same
  answers after the same delays (README, "Load benchmark"). Both fix the page clock to the recorded one
  and `crypto.getRandomValues` and `Math.random` to fixed sequences, so a replayed load runs the same
  statements every time. Otherwise each load seeds `Math.random` from the clock (`jsdom.random_seed`):
  a page that samples (Wikipedia's fundraising banner shows on about a quarter of loads) samples as
  in a browser.
  `tools/jsbench.sh record` records the sites of `tools/jsbench/sites.txt`
  (DuckDuckGo, X, BBC News, YouTube), `tools/jsbench.sh` replays them and
  prints `js.steps`, `script.run` and CPU seconds per run, and
  `tools/jsbench.sh cg` instructions under callgrind. The recordings of
  2026-11-30 (7 MB) are in `/mnt/project-files/garlic/jsbench`
  (`JSBENCH_DIR`). `--js-prof` prints where the statements went, tree
  walker and bytecode alike, one sample per 4,096 by script and function
  (`jsprof: STEPS URL FUNCTION`), and
  `--dom-dump` prints the document after the scripts in the html5lib tree
  format.
- **Side-by-side fetches**: a page's linked sheets (a level of `@import`s at
  a time), its `<script src>`, its module graph (a level at a time, with its
  `<link rel=modulepreload>` addresses in the first) and its pictures go out
  sixteen at a time from short tasks (lanes) the caller waits for, and are used
  in document order, so the page is the one a serial load gives. Lanes get
  plain values (addresses, headers, a copy of the jar); the cookies they
  bring are stored in the jar afterwards, in order, and the cache is
  consulted before and updated after on the window's thread. Pictures are
  decoded in the lanes too. Module
  imports are found by a scan of the source (`jsdom.import_specifiers`)
  instead of a parse, so each module is parsed once, when it runs; an
  import the scan misses is still asked for by the engine.
- **A page's requests** (`Wire` in `garlic.ail`): a script's `fetch` and
  XMLHttpRequest go to sixteen lanes that `main` starts for the whole run,
  as they are asked, and each reply is handed to the page when it comes,
  in the order asked among those that came; while none has come the load
  waits up to 50 ms a turn (the window keeps its frames) and that wait
  moves the scripts' deadline on. A slow request holds up no other reply
  and no script: YouTube's player gets a 403 from googlevideo.com after
  about 1.5 s, three times in a row, and the old batches waited for each
  (4.5 s a load). Up to 256 replies are made per serving (was 32, which
  left 60 of YouTube's icons unanswered); the cap only stops a page that
  polls for ever.
- **Connections** (`images/fetch.ail`): every request, a lane's too, goes
  through std.net's keep-alive pool (`images.request`), which is safe across
  tasks (std.net.19): requests that overlap at an HTTP/2 origin are streams
  of one connection (std.net.31) and TLS sessions are resumed. A lane takes
  the next request from one queue; HTTP/1.1 origins are bounded by the
  pool. A sub-resource has a 3 s connect and 10 s read limit. A `GET` or
  `HEAD` that fails with kind `closed` (a reset: a proxy that loses its
  tunnel can only reset) is sent again once, as browsers retry an
  idempotent request. One that fails with kind `tls` is not: the retry for
  ail's TLS resumption race (`bad_record_mac` when several tasks handshake
  at once) went when ail fixed it (kksimp/ail#1739, 2026-12-01).
  Documents, sheets
  and scripts offer `gzip, deflate, br, zstd` and `body_text` undoes them
  (std.net offers no `zstd`); pictures set no `Accept-Encoding`, so std.net
  offers and undoes `gzip`, `deflate` and `br`. Before 2026-11-29 each lane
  held its own HTTP/1.1 connections (`images/conns.ail`, written while the
  pool had no lock), and with a proxy set every lane request paid a TCP and
  TLS handshake: MDN `fetch.sheets` 2.5-3.1 s, now about 50 ms; BBC lost
  6-11 of 52 requests per load, now none. Rejected: keeping the HTTP/1.1
  lanes (no HTTP/2, a handshake per origin per lane and batch).
- **Fetch Metadata** (`page.fetch_site`, `page.fetch_meta`): every request
  to an `https` or loopback address carries `Sec-Fetch-Site`, `-Mode` and
  `-Dest` (W3C Fetch Metadata Request Headers), and a typed address also
  `Sec-Fetch-User: ?1`. The site is `none` for a typed address, else the
  least related hop of the redirect chain (`walk_on` sets it per hop;
  pictures and fonts per address, std.net following their redirects).
  Modes and destinations: documents `navigate`/`document`, classic scripts
  `no-cors`/`script`, modules `cors`/`script`, sheets `no-cors`/`style`,
  pictures `no-cors`/`image`, fonts `cors`/`font`, a page's `fetch` and
  XMLHttpRequest `cors`/`empty`. A site is the host's registrable domain by
  the Public Suffix List (`psl.site_of`, std.net.94, as std.net.jar). Every browser sends them; without
  them this container's egress proxy answered `github.com` pages 403
  (it lets a request with `Sec-Fetch-Site` through as a browser's).
  Since then `html.duckduckgo.com` answers Garlic's search with its 202
  "bots use DuckDuckGo too" challenge (2026-11-30: 8 of 8 loads, 0 of 8
  with the `Sec-Fetch-*` headers left out). It is the whole set it keys on,
  not a wrong value: leaving out any one of `sec-ch-ua`, `Sec-Fetch-Site`,
  `-Mode`/`-Dest` or `-User` gets the results, a Garlic-only user agent
  and brand list do not, and curl sending Garlic's exact headers in
  Garlic's order over HTTP/2 gets the results. So the check is the
  Chromium request headers over a TLS and HTTP/2 stack that is not
  Chromium's. Garlic sends what Chromium sends for a typed address and
  keeps them: dropping one to pass, or copying Chromium's TLS fingerprint,
  would be bot-check evasion. Round 3 got results only because it sent no
  `Sec-Fetch-*` at all.
- **No client hints**: Garlic sends no `Sec-CH-UA`, `-Mobile` or
  `-Platform` headers and has no `navigator.userAgentData`, as Firefox and
  Safari: User-Agent Client Hints are Chromium's, and Garlic is not
  Chromium. Its `User-Agent` string is unchanged.
- **Layouts for the scripts** (`--pixels-dump`, `Browser.lay_for_scripts`):
  the page is laid out for its scripts on demand only: when one read a box
  (`getBoundingClientRect`, `offset*`/`client*`/`scroll*` sizes,
  `getClientRects`, `elementFromPoint`) or gave an IntersectionObserver or
  ResizeObserver a new target since the last layout, and the page changed
  or the target is new (`Session.wants_layout`). The first chance is once
  the parser's scripts and `load` have run; after that the scripts run in
  100 ms slices with at most 4 more layouts between them, spaced by twice
  the last layout's cost and at least 250 ms. At the end only a new
  target's first report is worth one. A layout goes as deep as the
  observers look (the viewport grown by `rootMargin`, `Vm.io_reach`), at
  most four viewports (`layout_cut`), and keeps its sized sheet and
  cascades for the next while the `<style>` elements are unchanged.
  A page that asks for none (Hacker News) runs as before, in one slice.
  `getBoundingClientRect` and IntersectionObserver answer from those
  boxes, so a feed loads the pages a browser would (Reddit: 1 more page,
  as Chromium, not 3, and 18 telemetry posts, not 84) and its scripts
  finish (8.5 M steps and the 10 s limit before, 3.8 M after, replayed).
  The layouts' time moves the scripts' deadline on. Rejected: a layout
  after every slice that changed the page (Wikipedia's Web_browser
  1.7 s against 1.4 s replayed, 1.2 s with no layouts; X 4.8 s against
  4.3 s), for answers no script asked for.
- **Background fetches** (the window): tasks (`fetcher`, two for scripts,
  three for pictures) take jobs from two queues, the page's scripts (with
  its module preloads) as the document is parsed, and the pictures (its
  first eager ones at parse, then those near the window once its first frame
  is laid out), and post a `fetched` event when one is done
  (`Garlic.take_fetched`). A job carries plain values (a copy of the jar);
  the window applies cookies and cache entries in document order, as a
  side-by-side batch does (`fetch_gots_with`). Results carry their load's
  serial; those of a load that was left are dropped. A load waits at most
  30 s for its scripts before fetching them itself. Headless loads fetch
  inline, as before. Wikipedia Web_browser: pictures used to wait for the
  load's end (about 5 s); the first is now taken while the scripts run.
- **Priorities**: render-blocking sheets are fetched first (with the first
  frame), the scripts beside them, then the pictures, during the load. Before a scroll the window fetches only the pictures near what
  it shows (from half a screen above the window to a screen below it, so
  the first two screens of a page not yet scrolled, `near_view`); a
  picture not laid out yet (no size known) takes the box of its element or
  nearest drawn ancestor. The rest keep their placeholders until a scroll
  of a quarter window or more brings them near (`Gui.picture_step`).
  Headless, every picture is fetched as before.
- **Cascades kept across layouts** (`gfx.layout_kept`, `Gui.casc`): each
  element's selector cascade and resolved style are kept for the next layout
  with the same sheet and window size. A number per element (`gfx.prints`)
  folds in everything matching reads: its type and attributes, its place
  among its siblings and their types, whether it is empty, its parent's
  number and its previous element sibling's; a cascade is reused when the
  number is unchanged, so a change invalidates the node, its descendants
  and its following siblings. `garlic --bench FILE` prints the second
  layout after one attribute change (`gfx kept`): Wikipedia's Web_browser
  page works out 23 of 3,760 cascades again. A class change on the root
  (Wikipedia's `client-js`) still recomputes everything. Rejected: the
  document's `changed` list (a node is listed once per load, and the window
  lays out fresh copies of the load's tree), and Blink-style invalidation
  sets per attribute (more code than the gain at this size).
- **Incremental relayout** (`gfx` "Incremental relayout", `Seg`): a
  window lays a page out 15 to 25 times while it loads, and most blocks
  are the same each time. A block flow, flex or grid container (not the
  root, a table, a list item, a form control, a picture, an absolute,
  fixed, sticky, floated or transformed box, nor anything laid out while
  measuring or inside an absolute box a late pass lays out) is kept after
  it is laid out: its operations, links, element boxes, floats, stacking
  layers, inline SVG pictures, and the flow it left (the y, pending
  margin, baselines, reach). The next layout with the same sheet and
  window size replays it, moved down by a whole number of pixels to where
  it now starts, when nothing it read changed. Dirty blocks are found by
  comparing rather than marking (Chromium's NeedsLayout bits are set by
  every mutation; Garlic's window lays out fresh copies of the load's
  tree, so there is no mutation log to read): a number per node
  (`lay_prints`: type, attributes, text, children; script and style text
  by length only) folded with the resolved styles of the subtree and its
  `::before` and `::after` (`Ctx.sub_print`); the document's address,
  doctype, quirks and density; the flow where the block starts (x, width,
  pending margin, whether its top margin adjoins, direction, containing
  block height and column, forced flex or grid size, the parent's and
  strut's styles); the faces the book gave its text's families
  (`Seg.fonts`, checked again, so a web font that arrives misses only the
  blocks whose text it draws); and, when the block read them, the
  pictures' sizes or a text width estimated before the host measured it.
  A relative box is kept with its layer, and with the absolute boxes it
  holds; a block whose absolute box is held from outside it (or is fixed)
  is laid afresh, since that holder's late pass places it again, as is
  one that left a float or a list marker waiting or was cut off by a
  first frame. Flex and grid items keep two versions (a grid lays its
  items out twice); other blocks one, since every collection marks what
  is kept. An inline SVG is drawn again only when its subtree or styles
  changed and it reaches nothing outside itself (`<use>`, `url()`). The
  min-content and max-content widths a flex, grid or shrink-to-fit box
  measures its children by are kept the same way (`Intrinsic`, one per
  element and measure, checked as a block is), with what the measure left
  behind: the widths of the nodes inside it and the background pictures
  it wants, so a later measure inside sees what a fresh one would; on a
  YouTube load the blocks laid out while measuring fell from 6,800 to
  1,600. A layout whose inputs are all unchanged (`inputs_print`: the sheet's key,
  the window, the nodes, focus, custom elements, shadow roots, picture
  sizes, measured widths, fonts) returns the last one: a repaint after a
  script changed only a `<script>` or a long hidden text. A measure
  (`Ctx.extent`) takes back every layer it made. `GARLIC_RELAYOUT=check`
  lays every layout out both ways and prints `relayout: same` or what
  differs (element boxes, operations, links, estimates; a top may differ
  by float rounding, under a millionth of a pixel), and for an unchanged
  layout compares the last one too; `GARLIC_RELAYOUT=off` lays every
  block afresh; `GARLIC_SEGWHY=1` says why each block was not kept or
  replayed. One layout after the first, in instructions (frozen pages,
  2026-12-01, against `GARLIC_RELAYOUT=off`): BBC News 338 M to 42 M,
  Stack Overflow 4.09 G to 1.65 G, Reddit 5.50 G to 4.51 G. Window loads
  replayed from recordings, `layout.pixels` over the load, mean of two:
  BBC News 1,237 to 731 ms, YouTube 628 to 508 ms, Reddit 4,867 to
  3,871 ms, Stack Overflow 4,035 to 4,213 ms (noise; most of its time is
  outside the kept blocks); peak memory within the runs' spread. Rejected: a mutation log (the window's tree
  is a new copy per layout, and the cascade's per-node numbers already
  find the changes); nested blocks sharing one copy of their operations
  (a parent shifts its children's operations after they are kept, so a
  shared copy would need comparing anyway); the web fonts in the
  document's number (each arrival missed every block: YouTube's three
  Roboto faces).
- **Style sharing across layouts**: the page's sheet (linked sheets plus
  `<style>` rules, all indexed) is built once per style version: the linked
  sheets' generation and a hash of every `<style>` element's `media`, text
  and script-inserted rules. A new style version parses only the sources
  whose contents are new (`css.ParseKeep`, shared by the window, the
  layouts for the load's scripts and their `getComputedStyle`): Reddit's
  six builds parsed 1.4 s of rules, now about 0.6 s. A layout picks the
  rules for its window size in place (`css.select_size`, no rule copied). Each layout first
  `css.prepare`s the document once: per element its id, class list,
  element-sibling positions and a 2 x 64-bit ancestor filter (Blink's Bloom
  filter); a rule whose selector needs an ancestor type, id or class the
  filter lacks is dropped before matching. `--bench FILE` prints `page
  sheet` (that build) apart from the two layouts.
- **Speed**: the Go specification (290 KB of HTML) parses, cascades and
  lays out in 1.5 s on the bytecode tier (Linux x86-64; 1.1 s before CSS).

Tested live on 2026-10-20 (macOS ARM64): google.com loads in about
0.6 s (redirect, TLS 1.3 with Google's ECDSA certificates, the search form
and every link). A search submits correctly, but Google answers any client
without JavaScript with its "enable JavaScript" page, so results wait for
the JS engine (the designer's choice, 2026-10-20; no user-agent spoofing).
Google sends that page with HTTP 200 and a `<meta http-equiv=refresh
content="0;url=/httpservice/retry/enablejs?...">` inside `<noscript>`, so
Garlic follows a meta refresh at once when its delay is at most 5 s (up to
5 hops; longer delays stay, as the page asks to be read). A script's
`location.reload()` is such a hop too (`jsdom.Outcome.reload`): a bot check
such as AWS WAF sets its cookie and reloads, and the page comes back.
Cloudflare's check (stackoverflow: 403 "Just a moment...") runs its script,
posts its results, then submits its own form; the answer redirects to the
question, as in Chromium (about 3 s live, 2026-11-30; nothing is faked). Once scripts run,
`<noscript>` content must be skipped (HTML parses it as raw text when
scripting is on), or this refresh would fire on every search. Captures of
Google's pages, taken with Garlic's headers, are in the project files for
the JS engine.

Known limits: `std.net` follows redirects itself but doesn't report the
final URL, so relative links on a redirected page resolve against the URL
asked for; only UTF-8 and windows-1252 bodies decode; `std.ui` draws Latin-1, so other
characters show as `?` in the window (not in `--print` or `--json`).

## The page model for agents

An agent driving Garlic gets what the browser knows, not pixels. The model is
the DOM reduced to what a user perceives, like an accessibility tree, plus
where each thing was drawn:

```json
{"api":1,"url":"https://example.com/","title":"Example Domain","width":80,"height":23,"scroll":0,"rows":7,
 "nodes":[
  {"id":6,"role":"heading","name":"Example Domain","level":1,"row":0,"col":2,"end_row":1,"end_col":16,"visible":true},
  {"id":11,"role":"link","name":"More information...","href":"https://www.iana.org/domains/example","row":4,"col":0,"end_row":5,"end_col":22,"visible":true,"link":1,"actions":["follow"]}
 ]}
```

| Key | Meaning |
|---|---|
| `id` | the DOM node's index; stable for one load of a page |
| `role` | `heading`, `paragraph`, `link`, `list`, `listitem`, `blockquote`, `code`, `table`, `row`, `cell`, `image`, `button`, `textbox`, `combobox`, `navigation`, `separator` (ARIA role names; an explicit `role=` attribute wins) |
| `name` | the accessible name: `aria-label`, `alt`, else the text content (cut to 40 characters for paragraphs, items and cells, whose text is on the page anyway; none for lists, tables and rows); `title`, `placeholder` or `value` when there is no text |
| `row`, `col`, `end_row`, `end_col` | the cells it was drawn in, 0-based, ends exclusive as in `ail api` spans; `end_col` is the end on the last row |
| `visible` | whether any of it is in the viewport (`height` rows from `scroll`) |
| `href`, `level`, `link` | links' resolved targets and numbers (the `[n]` drawn after them); headings' levels |
| `actions` | what an agent can do: `follow` (links), later `type`, `press`, `select` |

The same model drives the window (Tab goes to the next `link` node), so what
an agent sees is exactly what a person sees. The design follows `ail api`
(versioned `"api":1`, byte-stable, one schema) and the editor's agent panel
(ADR 0312): the program reports its own state instead of the agent scraping it.

### Agent actions

An agent drives Garlic headless, with no window:

- `--do ACTION:ARG` (repeatable, in order) before `--json` or `--print`:
  `follow:3` (link number), `click:12` (node id, as Enter: follows a link,
  presses a button, toggles a box), `type:12=TEXT`, `submit:12` (the form
  of node 12), `check:12`, `select:12=OPTION`, `open:URL`, `back`, `forward`,
  `find:TEXT`, `scroll:ROW`, `reload`.
  On a page with scripts the engine stays alive after load: `click`, `type`
  and `submit` first dispatch `click`, `input`/`change` and `submit` through
  the page's listeners (a cancelled event stops the default), replay what
  they changed into the tree, and run due timers. Pages restored by Back
  have no live engine.
- `--session` keeps one browser open: one JSON action per line on stdin
  (`{"do":"follow","link":3}`, `{"do":"type","id":12,"text":"garlic"}`; the
  argument is `link`, `id` or `row`, or `url` or `text`), answered with the
  page model on one line. A failed action adds `"message"` to the model.
- Form controls are targets like links: `textbox`, `checkbox`, `radio`,
  `combobox` and `button` nodes carry `value` or `checked` and their
  `actions`; names come from `aria-label`, `<label>`, `placeholder` or
  `name`. Submitting follows HTML's form submission (simplified): GET puts
  the URL-encoded fields in the query, POST sends them as the body.
- `"changed"` lists the node ids changed since the page loaded (typing,
  checking, and later scripts through the `html.Doc` mutation functions),
  so an agent sees what its action or a script did.
- `--viewport` lists only the nodes in the viewport. On the Go specification
  at 80 by 24 the model drops from 316 KB to 1.4 KB, which an agent can read
  page by page with `scroll`.

- `--diff` (with `--session`): after the first model on a page, each answer
  lists only the nodes that are new or changed (moved, edited, scrolled in
  or out of view) and the ids `removed`, with `"diff":true`.
- `--budget N` keeps the model within about N tokens (4 characters each):
  the viewport's nodes first, then headings, links and form controls, then
  the rest, in document order, with `"omitted"` counting what was left out.
  On the Go specification `--budget 500` gives 2.0 KB instead of 316 KB.

Next for the agent angle:

1. **Provenance**: each node keeps its source position in the HTML, so an
   agent can tell markup from rendering problems.

The same idea gives the designer's PDF viewer its "search without OCR": a
PDF's text operators already carry the text and its position, so a viewer
that keeps them as data (like this page model) can search and point at
text directly. Scanned image-only PDFs still need OCR; that limit is in the
file, not the viewer.

## Native window

Kaleb asked (2026-10-21) for Garlic in a native macOS window as the fast
route to a real site (`projects.voltare.us`). The window is the SwiftUI
thread's `std.app`: an AIL program holds state, `update(event)` and
`view()`, and a generic host draws the node tree and sends events back over
a pipe. Garlic keeps its fetch, parse, style and layout, and hands the host
a display list.

- **Nodes**: a column of two canvases: the chrome (`chrome` module) and the
  page, which fills the window. The chrome is drawn Chromium-style (Kaleb,
  2026-11-07: a familiar look for adoption; speed and agent features
  differentiate): a tab strip whose shown tab flares into the toolbar,
  back, forward, reload, a pill omnibox edited in AIL (caret, select-all,
  host bright and path dimmed at rest), an Agent chip when `--attach` is on,
  a kebab menu, an infobar for an agent's Allow / Deny, and the status as a
  bubble over the page's bottom-left corner (the link under the pointer,
  prompts, messages). Light or dark as the system is (Kaleb, 2026-11-29,
  like Chrome): light when it is not known (headless runs, and the window
  until the host sends `appearance`, std.app.30), dark when the host says
  so; `--light` and `--dark` (or the toolbar menu) fix it. One `dark` flag
  on the browser drives the chrome, `prefers-color-scheme`, `matchMedia`
  and `light-dark()`; a page whose root `color-scheme` allows dark (and the
  system is dark, or it offers only dark) gets Chromium's dark canvas
  (#121212) and text, any other page stays light.
  No native field: three hosts would give three looks, and the omnibox needs
  its own drawing for the dimmed path and, later, a suggestion dropdown.
  Rejected: copying Chrome's assets (Google branding); the icons are stroked.
- **First cut**: the page model's rows draw in a monospace font. The host
  reports its cell size in points, so `cols = width / cell_w` and a click
  at (x, y) is cell (x / cell_w, y / cell_h). Layout stays exactly the one
  the `std.ui` window and `--json` show, and the page needs no pixel layout.
- **Display list** (`draw` module): `Rect(x, y, w, h, color)` for the page
  background and the focused link, and `Text(x, y, text, fg, bold, italic,
  underline)` for each run, in points. `draw.display_list` builds it from
  `pg.rows[scroll..]`; the `std.ui` window shares its colors.
- **Events**: click, scroll (points, accumulated into lines), keys with the
  `std.ui` names, field edit and submit, and resize with the cell size.
- **Entry**: `--app` starts it (cell mode, verified on macOS 2026-10-21:
  address bar, links, back, reload, wheel and key scrolling). `--app`
  uses the pixel layout below (default since 2026-10-22); `--cells` keeps the grid. The `std.ui` window stays the
  default.

### Pixel layout (`gfx`, the `--app` default)

Kaleb chose a full pixel layout with sans fonts (2026-10-21). The `gfx`
module lays the document out in CSS pixels, with no cells:

- **Box model**: margins (adjoining ones collapse, negative ones subtract),
  borders, padding, `width`, `max-width` with `auto` margins, backgrounds,
  canvas color from `body`/`html`. `width`, `height` and their limits size
  the content box unless `box-sizing: border-box` (buttons and selects are
  border-box by default).
- **Text**: proportional, sized by `font-size`, `line-height`, `text-align`
  (`justify` widens the spaces of every line but the last and those a
  forced break ends),
  weight, style, color, underline; every word is drawn at its own x (so
  drift between fonts never accumulates). Widths come from the font files
  (see "Fonts" below); without one, from a Helvetica advance-width table.
  `line-height: normal` is the face's ascent, descent and line gap, each
  rounded to whole pixels as Chromium does (Liberation Sans or Serif 18 px
  at 16 px, DejaVu Sans Mono 19, Inter 20); a length or percentage is
  inherited as pixels; text sits half its leading below the line top.
  `sup`, `sub` and `vertical-align: super | sub | <length>` shift the
  baseline. An `a` without `href` is plain text. The `font` shorthand sets
  size, weight, line height and family; `rem` is the root element's font
  size. The generic `monospace` alone takes Chromium's fixed size where the
  size comes from a keyword (13 px for `medium`, its own keyword table, 13/16
  of a size relative to a keyword), never under a length; `smaller` and
  `larger` divide and multiply by 1.2. `letter-spacing` and `word-spacing` widen words and spaces (a spaced
  word is drawn at its own x, as one string, and its spacing counts in
  shrink-to-fit widths, negative spacing too); the words of two text nodes
  with nothing between are two strings; a line takes words up to its width
  with only float noise over (`FIT_SLACK`, as Chromium's 1/64 px units); a
  list in a list has no block margins; a line breaks after a hyphen between
  digits (`2299-` `0984`, as ICU) and before a `nowrap` box when what
  precedes it wraps (a citation after `.`); `line-height: 0` is no line
  height (`St.lh_zero`), not `normal`; an inline box's edges sit on the
  line as its text does; an empty floated `::before` or `::after` of a set
  size is a float the lines go around (Wikipedia's caption corner); a
  `counter()` takes its list style (`lower-alpha`, `roman`); a picture's
  percentage width is of its containing block;
  `overflow-wrap: anywhere | break-word` (and `word-wrap`) cut a word wider
  than its line between characters, `word-break: break-all` cuts any word
  that overflows, `anywhere` and `break-all` also in min-content; a soft
  hyphen takes no room;
  `text-indent` moves the first line of a block (lengths and percentages).
- **Fonts** (`fonts/`, a metrics-only OpenType reader): the command-line
  browser builds a `fonts.Book` of the system's font directories
  (`/usr/share/fonts`, `~/.local/share/fonts`, macOS and Windows ones;
  `GARLIC_FONT_DIRS` replaces them, `GARLIC_FONTS=off` keeps the estimate)
  and puts it on the page's sheet (`css.Sheet.book`); tests use none. A
  `font-family` list resolves by Chromium's table on Linux (`fonts.ALIASES`:
  `sans-serif`, Arial, Helvetica to Liberation Sans; `serif`, Times and any
  list that matches nothing to Liberation Serif; `monospace` to DejaVu Sans
  Mono; Courier to Liberation Mono; `system-ui`, `-apple-system`, Segoe UI
  to Inter; `GARLIC_FONT_ALIAS` adds entries), then to a face by CSS Fonts 4
  §5.2 weight and style matching. A run's width is its `hmtx` advances plus
  GPOS `kern` pair adjustments (else the `kern` table), kerning included
  across the gap between a word and the space after it; characters the face
  lacks come from the faces fontconfig gives Chromium on Linux, in its
  order (DejaVu Sans, the CJK faces, Loma, FreeSans, FreeSerif, Unifont),
  else 0.6 em (1 em for CJK); emoji from Noto Color Emoji first, a skin
  tone or a joined emoji taking no room. With `line-height: normal` a word
  drawn partly from fallback faces is as tall as the most room above and
  below the baseline any of them takes (rounded ascent and descent, the
  line gap's lower half above: `Book.line_room`, `Book.fallback_line`), as
  Chromium unites a line's used fonts. Right-to-left words in a
  left-to-right line are drawn in reverse order (`ltr_visual_order`). TrueType and CFF (`.otf`) faces and collections are read; widths are
  cached per face. Web fonts: the `@font-face` rules of the linked sheets and
  `<style>` elements whose `unicode-range` holds Latin letters are fetched
  side by side (24 at most, once per address; first the faces of families
  the sheets use, in the weights they name, upright unless something is
  italic; in the window in the background, so the first frame does not
  wait: the page is laid out again in them when they arrive) and read from TTF/OTF, WOFF
  (zlib) or WOFF2 (Brotli; a transformed `hmtx` keeps its advances).
  Variable faces are measured at the CSS weight and an optical size of the
  font size in pixels (`fvar`, `avar`, `HVAR`). A drawing operation's
  `font` is the face's family (`Liberation Sans`, `Inter SemiBold`) or
  `web:uHASH[@WEIGHT]` (a hash of the font address's path and query), so the window's host draws and measures the face
  that was measured; `--pixels-dump` writes it with `_` for spaces. Arabic
  runs are shaped for width (joining forms from GSUB, `rlig` ligatures,
  GDEF marks take no room). The window gives the host each web face its
  text is drawn in once (std.app `Font`), rebuilt as an sfnt file
  (`fonts/sfnt.ail`: WOFF inflated, WOFF2's transformed `glyf`, `loca` and
  `hmtx` rebuilt, a `name` table of its own, `Garlic web fN`). The Linux
  GTK host keeps such fonts but its Pango does not see them yet (an ail
  host fix: `pango_fc_font_map_config_changed`), so there `web:` text is
  still drawn in `sans`. A letter-spaced run is one operation with its
  `spacing`; the window draws it a character at a time. Not yet: other
  scripts' shaping (Indic, Thai), `gvar` advances of a variable font without
  `HVAR`, kerning variations, `size-adjust`.
- **Inline formatting**: a line breaks only where the text allows it (UAX
  #14 across inline box edges: a link followed by "." stays on its line);
  an inline box's margin, border and padding take room at its start and
  end; inline pictures keep their margin, border and padding; `<video>` is
  a replaced box (its `poster`, 300 by 150 by default). Each line box starts
  with the block's strut (standards mode only, as Chromium's quirks mode
  lets a line of pictures be as tall as they are). `vertical-align`
  `middle`, `top`, `bottom`, `text-top` and `text-bottom` place pictures and
  inline boxes; an `inline-block` sits on its last line's baseline,
  `inline-flex`/`-grid`/`-table` on their first. `::before` and `::after`
  (and `:before`/`:after`) generate their `content` (strings with escapes,
  `attr()`, quotes, `counter()` as the element's place among its siblings),
  inline or as a sized `inline-block`; a block one with no text draws
  nothing. `display: -webkit-box; -webkit-line-clamp: N` shows N lines.
  `white-space: pre-wrap` (and `break-spaces`) keeps spaces and wraps,
  `pre-line` collapses spaces and keeps line breaks.
- **Cascade** (`css/shorthand.ail`): shorthands (`margin`, `padding`,
  `inset`, `border*`, `font`, `background`, `flex`, `flex-flow`, `gap`,
  `overflow`, `grid-template`, `grid-area`, `grid-row`/`-column`, `place-*`,
  `columns`, `list-style`) and the logical `*-block`/`*-inline` properties
  are split into physical longhands at parse, so the cascade picks a winner
  per longhand (a later `margin: 0` beats an earlier `margin-top`). A
  shorthand with `var()` is split after substitution. An element's custom
  properties see each other whatever their order, and one in a reference
  cycle is invalid, so a `var()` naming it takes its fallback. `inherit`,
  `initial`, `unset` and `revert` work on every longhand (`initial` takes
  the property's initial value; `revert` leaves the tag's default). Border
  sides are cascaded per width, style and colour and joined again for the
  layout. A registered custom property (`@property`) takes its
  `initial-value` wherever it is not set (a `:where(:root)` declaration;
  simplified: it inherits even with `inherits: false`), as Tailwind 4's
  `border-style: var(--tw-border-style)` needs. A `scale()` keeps its
  `transform-origin` point (keywords, lengths, percentages; the centre by
  default). A block-level text field with a set `line-height` is that line
  tall, plus Chromium's 1 px padding and 2 px border where the page sets
  none.
- **Blocks**: lists with markers, tables (CSS 2.1 §17.5.2.2 automatic
  layout: a cell grid with `colspan`/`rowspan`, column minimum and maximum
  widths measured by laying cells out at 1 px and unbounded, shrink-to-fit
  unless `width` is set, `border-spacing` (2 px default) or collapsed
  borders, `vertical-align` middle by default, cell backgrounds and borders
  filling their rows; the presentational attributes `width`, `height`,
  `bgcolor`, `align`, `valign`, `cellpadding`, `cellspacing`, `border`,
  `nowrap`, `<center>` and `<font>` are hints below author CSS; quirks-mode
  tables reset the inherited font size and alignment; `table-layout: fixed`
  with a set `width` takes the columns from `col` and the first row's cells
  and shares the rest equally, §17.5.2.1; a cell is its columns' width and
  its content is aligned within a set `height`), `text-box: cap
  alphabetic` (CSS Inline 3 `text-box-trim`/`-edge`) on a block of lines
  (cap height from OS/2), a `display: block` `::before`/`::after` of a set
  `height`,
  flexbox rows (`gap`, `flex-grow`, `justify-content`, `flex-wrap`; lines
  break on sizes within `min-width` (`auto`: the content's narrowest layout)
  and `max-width`, and grow and shrink with the §9.7 freeze loop; items
  stretch to the line, `min-height` sets a line's least height, a row's
  `::before` and `::after` are items too, `auto` margins share no space
  while a row is measured, and a column's centred or
  end-aligned item is as wide as its width or content within its
  `max-width` and `min-width`), grid
  tracks (`repeat`, `fr`, `minmax`: a `minmax(lo, length)` track starts at
  `lo` and grows before `fr` tracks, which keep their own least width;
  `min-content`/`max-content` tracks do not stretch (a `min-content` track takes its items' narrowest layout), nor do auto tracks under a `justify-content` other than `normal`/`stretch`, which places them; an empty template row keeps its gutter; with `grid-template-areas`, items without an area are auto-placed into the cells no item's area takes), a set length `height` that is exact (content overflows it) except on a table cell, where it is a least height, a `box-sizing: border-box` flex basis no smaller than its padding and border, shrink-to-fit widths
  (floats, inline-blocks, cells) that take `min-width` as a floor and stop
  at `max-width`, a `display: table` element with a `table-caption` child
  as wide as its other children, floats per block formatting context
  (floats, flex and grid items, `overflow`, `flow-root`, inline-blocks and
  tables keep their floats and see none from outside; such a box goes
  beside the floats around it or below them, and holds its floats;
  same-side floats stack, a line whose first word does not fit beside them
  moves below, `clear` puts the border edge below the floats, and a float
  met while its block's top margin is still open moves down with the
  collapsed margin), images with `width`/`height` attributes (an unsized one takes the size its
  header gives: `images.prefetch` fetches them side by side, see
  "Side-by-side fetches"). Pictures stay `bytes` from the response to the host: `image.dims` reads the
  size from a PNG, JPEG, GIF or WebP header and `image.decode` (std.image, chosen by the first bytes, never
  the address; a JPEG turned upright by its EXIF orientation) gives the RGBA pixels, sent as
  `img.pixels.base64()`. A picture from another origin whose response is HTML, JSON or XML with
  `X-Content-Type-Options: nosniff` is blocked, as Fetch's ORB does (`images.orb_blocks`). AVIF and JPEG XL candidates are skipped while another remains. An SVG file is drawn
  again at the size it is shown (`images.svg_key`). `background-image: url()` is drawn with
  `background-size`, `background-position` and `background-repeat` (whole tiles only; `cover` is stretched,
  since `draw.Op` has no clip); its picture is fetched after the first layout (`Scene.wants`) and the page is
  laid out again. A `mask-image` icon is its picture's alpha in the background colour (`images.mask_key`).
  A `linear-gradient` first layer is drawn as at most 96 bands along its nearest axis (`gfx.gradient_bands`;
  no rounding), `box-shadow` as four fading rings under the box, a transparent border keeps its width and
  draws nothing. An inline `<svg>` takes the page CSS of its shapes (`fill`, `stroke`, `fill-rule`,
  `display`; `images.svg_render_styled`), and `fill-rule: evenodd` is honoured. A custom property declared
  `initial`, or a missing one with no fallback, is invalid and drops the declaration; custom properties may
  name each other in any order. Each border side has its own colour (`Bx.bcolors`; the sides between the top
  and bottom borders); a rounded border on a box with no background draws only its ring
  (`rounded_ring`), so what is under it shows through. `border-radius` takes one to four corners
  (`Bx.radii`, `rounded_corners`; no elliptical `/` part, no longhands). A rounded box that cuts its
  overflow paints the corner pieces its content reaches with the colour drawn under it
  (`Ctx.round_corners`, `resolve_masks`), since the host's `Clip` is a rectangle. A box-shadow is drawn
  round a box with no background too. A styled `<button>` stretches in a flex line and centres what it
  holds; `justify-content: center` overflows both sides. An inline `<svg>`'s `<text>` is drawn as text through its `viewBox`
  (`Ctx.svg_texts`: `font-size`, `fill`, `font-weight`, `text-anchor`). An SVG file without a `viewBox`
  scales to its shown size (`images.file_view`); a PNG whose CRC or Adler-32 is wrong is read as browsers
  read it (`png.decode_lenient`, std.png.15); an unquoted `url()` with a quote, `(` or inner space names nothing.
  Relative `url()`s resolve against the page, not the style sheet, for now),
  buttons and fields drawn as boxes (not yet interactive).
- **Widths and lines**: `width: min-content | max-content | fit-content`
  (`keyword_width`); a root `scrollbar-gutter: stable` keeps 15 px, as
  Chromium does (`root_gutter`); a measure counts the margin box of nested
  framed blocks and inline boxes (`ops_right`, `Ctx.measured`) and skips
  absolutes. Lines break at a space by that space's `white-space`, never
  after a `/` before a letter or digit (`slash_glued`). `direction: rtl` and
  the `dir` attribute flip `start`/`end` and order each line's runs
  (`visual_order`, a simplified UAX #9 at level 1).
- **Output**: `draw.Op.Str`/`Pic`/`Rect` in page pixels plus a rectangle for
  each link (`Scene.link_at`); the window scrolls by points. An `overflow`
  that hides wraps its content in `Clip` ... `Unclip` (the host cuts at the
  edge; what lies wholly outside, and words starting past the right edge,
  are dropped from the scene).
- **Positioning and stacking**: relative offsets, `translate()` (px and %,
  also `translateX/Y`, `translate3d`, `matrix`) move a laid-out box; one moved
  wholly off the page's side is not drawn (parked menus). Absolutes without
  `width` shrink to fit; a percentage `top` is of the containing block's
  height, also for a box inside static blocks (the late pass looks through them); `top` and `bottom`
  with no `height` stretch the box between them, and a percentage `height` or `min-height` is of the
  positioned ancestor's height (laid in the late pass when only that knows it). Paint order: positioned and transformed boxes are layers, sorted
  stably by `z-index` within stacking contexts after the display list is
  built (`gfx.stacked`, a patch the box tree's paint walk will replace);
  `auto` margins on flex items take the free space. A fixed box anchored
  by `bottom` sits that far above the viewport's foot; a percentage `height`
  (also on `<svg>`) is of the containing block's set height. `position: relative`
  and `sticky` do not stop margins collapsing.
- **Not yet**: relative offsets on inline boxes,
  interactive form controls in pixel mode, page-model boxes with pixel
  rectangles, a host text-measuring call. Unverified on a real window.

The contract with the host is in the SwiftUI thread's spec (`std.app`).

## JavaScript

JavaScript is a separate, large decision (the engine is bigger than the
rest of the browser). The designer chose option 2 on 2026-10-20: **start an
in-house engine in AIL now**, as a parallel lane under `tools/garlic/js/`
(brief: lane 160). The options were:

1. **No JS now; an in-house engine in AIL later** (recommended): text and
   reader mode work on server-rendered pages; a JS lane (lexer, parser,
   bytecode interpreter, then the DOM bindings) starts once DOM and layout
   are solid.
2. **Start an engine now**, in parallel.
3. **QuickJS through FFI** as a stopgap (MIT, so licence-compatible), once
   lane 126 lands; costs ADR 0009's custom-by-default rule and a C dependency.
4. **Never run page JavaScript**: a no-script browser by design.

Until the engine lands, Garlic doesn't run scripts and renders `<noscript>`
content. The engine's DOM bindings work on `html.Doc`, and script changes to
the page show up in the page model so an agent can see what a script did.

## Dependencies

| Need | Where it stands | Blocks |
|---|---|---|
| HTTP GET over TLS 1.3 | done (`std.net`, ADR 0360) | nothing |
| Request headers and methods | done (`net.request`, lane 124): Garlic sends its own `User-Agent` and `Accept`, and POSTs forms | nothing |
| Cookies | `Response.all_headers` done (lane 124); the jar arrives with the JS engine's Garlic glue (lane 160) | logins |
| `fetch`, XMLHttpRequest | done (lane 177) | page scripts; see [garlic-js.md](garlic-js.md) |
| HTTP cache | done (lane 177) | pages, sheets and scripts (64 entries): `max-age` freshness, `ETag`/`Last-Modified` revalidation (304 renews), Reload always asks, `no-store` not kept, Back/Forward keep the last 16 pages without a request; Garlic follows redirects itself so each hop sends and stores cookies |
| Binary bodies | done (`net.request_bytes`, lane 123) | images and fonts still need decoders |
| gzip/deflate/br/zstd | done (`std.compress` on bytes, lane 128); Garlic sends `Accept-Encoding: gzip, deflate, br, zstd` | nothing |
| Regex | lane 127 | nothing essential (CSS and HTML are hand-written state machines) |
| Pixel drawing, images, fonts | **no lane** | graphical rendering. Needs a `std.ui` pixel surface (blit an RGBA buffer), PNG/JPEG decoders (PNG needs deflate), and text shaping and rasterization (a bitmap font first, then TrueType outlines) |
| JS engine | parallel lane (lane 160) | dynamic sites |
| Native backend (lane 120) | in progress | speed: today Garlic runs on the bytecode tier |

## Milestones

1. **Text mode** (this note): fetch, parse, wrap, links, history, page model.
2. **Forms and agent actions** (done): inputs, buttons, check boxes,
   selects, GET and POST forms; `--do` and the session mode. Cookies next.
3. **CSS on cells** (started): parser, selectors, cascade, `display`,
   visibility, bold, italic, uppercase, `white-space`, `@media` by window
   width, aligned data tables. Next: colors with a contrast floor,
   margins, and tables with `colspan` and multi-line cells.
4. **Pixels** (started): the `std.app` window draws a box-model layout in
   pixels (`gfx`, `--pixels`); next: verify on macOS, images without sizes,
   interactive controls, pixel rectangles in the page model.
5. **Scripts**: the JS engine's DOM bindings and event loop.

## Rejected alternatives

- **Embedding an existing engine** (WebKit, Servo, Ladybird's LibWeb): C++ or
  Rust, contradicts ADR 0009 and the goal, and hides the page from the agent
  behind a foreign API.
- **Screenshot plus OCR for agent awareness**: lossy and slow; the browser
  already has the exact text and positions.
- **A WebView in the native window** (WKWebView): shows every site at once,
  but it is Apple's engine, so the page and its layout are hidden from the
  agent and from AIL, against the goal (ADR 0009).
- **Pixels first**: blocked on a pixel layer, images and fonts that no lane
  covers; text mode delivers a usable browser now and its layout and page
  model carry over.
- **Exposing the raw DOM to agents**: far more tokens than the perceivable
  page (scripts, styles, wrappers), and no positions.
- **A fixed desktop width for `@media`** (always match as 1280 px): a
  narrow window would then get a desktop layout squeezed into too few
  cells. At 8 px per cell, small windows get sites' small-screen layouts,
  which are simpler to read.
- **Measuring table cells by laying them out twice**: exact, but it doubles
  the cost of every table. The estimate (text plus 4 cells per link)
  is right for text cells, and a wrong guess only shifts one row.
