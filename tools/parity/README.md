# Parity harness

Garlic against Chromium at 1280 x 800, light colour scheme, en-US, UTC. `run.sh` captures each site
with Chromium and loads it in Garlic straight after (a live page changes; a reference 20 minutes older
than Garlic's run turned hn from 100 into 34), scores the pair and prints one row per site and the mean.

```
tools/parity/run.sh                      every site of sites.txt
tools/parity/run.sh hn wiki-main         some; NAME=URL for any page
tools/parity/run.sh --fixtures           fixtures/*.html, exits 1 under a floor of floor.txt
tools/parity/run.sh --frozen [SITE...]   script-free copies (freeze.js) in PARITY_OUT/frozen/, made once,
                                         served to both browsers from 127.0.0.1 (serve.py)
tools/parity/run.sh --firefox [SITE...]  adds Firefox's row (NAME/fi), scored in Garlic's place
tools/parity/run.sh --first-diff SITE [N]   the first N elements whose box diverges, document order
python3 tools/parity/score.py --runs DIR...  median and half range over runs (PARITY_OUT directories)
```

Environment: `GARLIC` (a built binary), `PARITY_OUT` (`/tmp/parity`), `PARITY_SHOTS=0` (no window
pictures: `look` is "-" and `parity` the mean of the other three), `PARITY_REUSE=1`, `PARITY_SCHEME=dark`,
`PARITY_HEADLESS=1`, `PARITY_SO_WAIT=0` (below), `PARITY_MAX_Y` (6000).
`PARITY_FROZEN=1` makes `--first-diff` use the frozen page.

A frozen page keeps the webfonts Chromium loaded (`NAME.files/`), and its `@font-face` rules point at
`__PARITY_ORIGIN__`, which `serve.py` replaces with its own origin. From `file://` Chromium refused
every cross-origin font without CORS headers and fell back to another face (mdn's Inter, ddg's
DuckSans), while Garlic loaded them; that cost mdn about 30 parity points. Pages frozen before
2026-11-30 have no fonts kept: freeze them again.

The pictures and fonts a frozen page still names on the live site (picture elements' `src`, `poster`
and `srcset`, CSS `url()`) are served from `PARITY_OUT/frozen/ext/` too: `run.sh --frozen` fetches
the missing ones first (`serve.py --warm`, an HTTP error kept as the answer), and `serve.py` points
the pages at them. Fetched live in each run, duckduckgo.com's stalled 10 s about a third of the
time, so the same binary scored ddg's `look` 93 or 53, and a reference captured during a stall
lacks a picture for good (ddg's illustration: 9964 px tall instead of 10346). References captured
before 2026-12-01 loaded them live: capture them again (`PARITY_REUSE=0`). `PARITY_EXT=0` serves
the pages as they are.

## The reference

- Chromium runs **headful** under `xvfb-run` with `--hide-scrollbars` (else the layout viewport is 1265 px).
  Headless Chromium says `HeadlessChrome` in its user agent and gets bot walls on ddg-html, stackoverflow,
  x and reddit. The user agent is not changed and nothing hides automation (`navigator.webdriver` is true).
- Settle: `load`, then network idle (at most 8 s), `document.fonts.ready`, the animations that end
  (at most 5 s), 1 s.
- A first answer that is not 200 (a JS check) gets up to 20 s for the page's own redirect to a 200:
  stackoverflow answers 307, 403, then its own script passes Cloudflare's check and navigates (301, 200,
  about 12 s). No interaction and no user-agent change: a real browser sitting through the check (the
  designer approved this on 2026-11-30). `PARITY_SO_WAIT=0` records the first answer and stops instead.
  A row whose final status is still not 200 prints `status N` and is left out of the mean.
- A final status of 429 or 503 is retried once (hn answers 503 after many fetches in a short time).
- A row is `ref-invalid` (left out of the mean, reason printed) when the final status is not 200, the
  page has under 20 words, or the site is in `exclude.txt`: amazon (an interstitial that needs a click, in
  every browser). github was excluded too while std.net trapped out of memory on it through this
  container's proxy (kksimp/ail#1740); since the ail pin of 2026-12-01 it loads and scores.
- Words: every visible word (`\S+`) of the DOM and open shadow trees, with its exact x and width, cut by
  the overflow clips that contain it (`<body>` overflow is the viewport's; fixed and absolute boxes escape
  static ancestors' clips). Boxes: every element with a size, in document order, by tag path
  (`html[1]/body[1]/div[2]`, `HOST/#shadow-root[1]/...` in a shadow tree), with id, class, position, float.
- Firefox (`--firefox`) uses a profile that trusts the proxy's CA (`certutil`, made once in PARITY_OUT).

## The score

`parity` is the mean of four parts, 0-100 each:

| part | question | definition |
|---|---|---|
| `content` | Is everything there, and nothing that should be hidden? | F1 of recall (Chromium's words Garlic draws) and precision (Garlic's words Chromium shows) |
| `words` | Does each paragraph, cell and menu read and wrap the same? | % of Chromium's words at the same offset from the first word of their block (nearest non-inline ancestor); a one-word block is measured from the nearest enclosing block with more words. Blind to a shift from above, by design |
| `blocks` | Are columns, cards and sections the same size and arrangement? | % of Chromium's block-level boxes Garlic has with the same width and height, x offset in the parent, and gap to the previous sibling (or offset in the parent): a wrong height is charged once |
| `look` | Does it look like the page? | first viewport at 32 x 20 RGB (40 px cells), the best over shifts of Garlic's picture: `100 * max(0, 1 - D(shift(garlic), chromium) / max(D(blank, chromium), D(blank, garlic))) - (\|dx\| + \|dy\|) / 10`. 0 = no better than an empty page in Chromium's background colour |

`look` details (decided 2026-11-30, designer: keep the old score beside it):
- **Shifts** (`LOOK_SHIFTS`): a fine ring (dx, dy in -4, -2, -1, 0, 1, 2, 4 px) for a pixel or two of
  rounding, and a coarse grid (dx -20, 0, 20; dy -40 to 40 in 10 px steps) for rows a little out.
  The gaps are filled with Chromium's background colour, and each px of shift costs 0.1 point.
  Where things sit is scored by `fold`, `placed` and `p24`, so `look` scores paint (colours,
  pictures, backgrounds, text ink), not layout a second time.
- **Denominator** `max(D(blank, chromium), D(blank, garlic))`. Ink in the wrong place is no longer
  charged twice past an empty page, and a page full of the wrong ink still scores about 0.
- **`look0`** is the old score: `100 * max(0, 1 - D(garlic, chromium) / D(blank, chromium))`, with no
  shift. It is printed for comparison and does not feed `parity`. A page whose paint is right but
  40 px out scores 0 there.
- **Check:** `python3 score.py --selftest` scores synthetic pages:

| case | look0 | look |
|---|---|---|
| identical | 100 | 100 |
| shifted 1 px both ways | 97.9 | 99.8 |
| shifted 2 px both ways | 95.7 | 99.5 |
| missing box | 46.5 | 46.5 |
| box in the wrong colour | 59.2 | 59.2 |
| blank page | 0 | 0 |

Rejected: SSIM (ignores colour, adds a dependency), a coarser 16 x 10 grid (hides small paint
errors too), and the sum `d0 + dG` as the denominator (it gives a wrong page 20-41 points). See
`/mnt/project-files/garlic/parity/look-metric.md` for the measurements.

Strict secondaries, always printed: `fold` and `placed` (% of words at the same absolute place, first
800 px and whole page; `placed` is the round-1 score with tight tolerances), `p24` (`placed` at 24 px both
ways, the round-1 tolerance, now with Garlic's real word x) and `flow` (neighbouring words keep their offset).

Word pairing: Chromium's words are paired with Garlic's in order (`difflib`), what is left with the
nearest same word. A repeated word ("Share", "days ago", a menu shown in the header and the footer) can
then pair with the wrong copy when the engines list part of the page in another order (Garlic lists a
positioned layer where it paints it). `settle_repeats` fixes that, the same way for both engines: a pair
of a word that occurs more than once on either side is out of place when its vertical offset is more
than 4 font sizes (the larger word's) from the median offset of the once-only words within 300 px of it,
around both the Chromium word and Garlic's; two out-of-place pairs of the same word swap partners when
that puts one of them in place and lowers their summed distance. A pair in place never moves. On the
frozen pages (2026-11-30) `words` went from 93.1 to 98.0 on reddit, 91.9 to 94.8 on ddg, 96.0 to 96.6 on
bbc and 99.1 to 99.8 on stackoverflow; the other sites did not change.

Words under 1 x 1 px (text of `font-size: 0`, as GitHub's table header) are skipped on both sides:
chromium.js never lists them, and score.py drops them from Garlic's dump.

Tolerances: vertical half the font size (at least 4 px), horizontal one font size, box edges 8 px. Garlic's
word x and width come from its `word` dump lines (the layout's own measure), not an estimate.

Boxes are matched element to element: the children of two matched elements are aligned by `tag#id.class`,
what is left by `tag[n]`, then by tag; then unmatched elements with the same unique id. One script-inserted
element shifts nothing when its siblings carry an id or class (bbc: 95% of Chromium's blocks found, 0.3%
by tag path). Siblings are taken in document order on both sides: Chromium's `k` and the number on
Garlic's `box` line, which is the element's place in tree order, not its node id (a script that builds a
menu's content before its heading gives the content the lower id; matched by id, wiki-browser's live
Appearance menu lost 11 points of blocks). `--first-diff` walks Chromium's in-flow boxes in document order and prints those whose gap to
the previous sibling, height (unexplained by the children), x in the parent or width differs by over 3 px.

`parity` is the official metric for the 95-97% target (the designer's decision, 2026-11-30). A site
passes at `parity` >= 95 with no part under 90. The MEAN row covers the sites with a valid reference and
says how many; `placed` was the round-1 number and stays as a strict secondary.

## Baseline

Three paired runs, 2026-11-30, Garlic at the lane base (ecf6045 plus this harness), headful Chromium,
window pictures for `look`; median, and half the range when the runs differ
(`score.py --runs /tmp/parity/run1 /tmp/parity/run2 /tmp/parity/run3`).

| site | parity | content | words | blocks | look | fold | placed | p24 | reference |
|---|---|---|---|---|---|---|---|---|---|
| example | 74.6 | 100.0 | 39.1 | 66.7 | 92.7 | 27.8 | 27.8 | 33.8 | ok |
| hn | 97.2 ±0.1 | 100.0 | 100.0 | 94.3 | 94.3 | 100.0 | 100.0 | 100.0 | ok |
| cnn-lite | 92.8 | 96.3 | 98.3 | 95.6 | 81.1 | 100.0 | 98.3 | 99.5 | ok |
| ddg-html | 70.2 ±4.0 | 89.6 ±2.4 | 80.8 ±3.5 | 82.7 ±5.6 | 22.1 ±7.2 | 0.0 | 0.0 | 0.0 | ok |
| wiki-main | 60.2 | 99.1 | 69.5 | 24.3 | 47.8 | 1.6 | 0.3 | 7.7 | ok |
| wiki-browser | 36.1 ±0.1 | 86.5 | 31.5 | 9.2 | 17.0 ±0.1 | 5.2 | 0.6 | 1.0 | ok |
| mdn | 36.3 ±3.4 | 97.7 ±0.8 | 37.7 ±0.4 | 8.2 | 0.0 ±14.1 | 2.2 | 0.6 | 5.3 ±0.4 | ok |
| bbc | 54.9 ±1.0 | 97.0 ±0.2 | 55.3 ±1.1 | 61.9 ±0.4 | 5.2 ±2.6 | 23.2 ±10.4 | 3.8 ±1.9 | 7.9 ±1.5 | ok |
| ddg | 47.9 ±0.1 | 87.7 | 60.8 | 43.1 ±0.4 | 0.0 | 0.0 | 0.0 | 0.0 | ok |
| apple | 41.0 | 98.9 | 56.6 | 8.5 | 0.0 | 0.0 | 6.5 | 15.6 | ok |
| reddit | 20.5 ±1.8 | 44.1 ±1.7 | 21.7 ±1.3 | 5.4 ±0.2 | 9.4 ±4.8 | 0.0 | 0.0 | 0.0 | ok |
| x | 51.6 | 94.1 | 85.9 | 26.5 | 0.0 | 0.0 | 0.0 | 0.0 | ok |
| youtube | 1.9 ±1.1 | 0.0 | 0.0 | 7.6 ±4.3 | 0.0 | 0.0 | 0.0 | 0.0 | ok |
| **mean, 13 sites** | **52.7** | **83.9** | **56.7** | **41.1** | **28.4** | **20.0** | **18.3** | **20.8** | |
| stackoverflow | 0.0 | 0.0 | 0.0 | - | - | - | 0.0 | 0.0 | status 403 (out) |
| github | 2.9 | 3.7 | 0.3 | 0.0 | 7.6 | 0.0 | 0.0 | 0.0 | proxy (out) |
| amazon | 0.0 | 0.0 | 0.0 | - | - | - | 0.0 | 0.0 | interstitial (out) |

References: 13 valid sites in each run, plus github (Chromium gets the page; left out for Garlic's
proxy). stackoverflow was captured with the wait off in these runs; with it (now the default) stackoverflow
is valid too (2463 words, status 200; Garlic 0 words, parity 0.1): 15 of 16, all but amazon. Run to run, parity moved by 0.2 or less on example, hn, cnn-lite,
wiki-main, wiki-browser, ddg, apple and x; the rest move with the page (ddg-html results, bbc adverts),
Garlic's wall-clock script limit (reddit, youtube) or the window picture (mdn `look` 0 or 28). Mean range
over sites: parity 1.8, content 0.8, words 1.0, blocks 1.7, look 4.4, placed 0.3.

Firefox in Garlic's place (`--firefox`, same 13 sites, one run, Firefox's own picture for `look`):
parity 83.0, content 95.9, words 75.8, blocks 87.0, look 73.3, fold 59.6, placed 47.5. Firefox draws
`sans-serif` with a face about 7% wider (hn placed 12.1, cnn-lite 1.7) and gets Wikipedia's banner on some
loads; on web-font sites it reaches 99-100 (apple, ddg, youtube, example).

Fixtures (`--fixtures`, no `look`): parity 90.4, placed 80.3; floors in `floor.txt`. Frozen
(`--frozen`, no `look`): wiki-main 65.6, mdn 55.5, example 68.6, bbc 71.6 (parity without `look`; live
the same parts give wiki-main 64.3, mdn 47.7, bbc 71.2).

## Known limits

- Live pages change between captures: bbc's adverts, Wikipedia's fundraising banner (shown to some
  loads: 1825 against 1514 words), DuckDuckGo's results. Chromium against its own second capture scores
  100 on cnn-lite and 99.5 on apple, 94 on mdn, 70-74 on wiki-main and bbc. `--frozen` removes this for
  layout work.
- Garlic's script limit is wall clock (10 s), so reddit, x, youtube and bbc depend on machine load.
- Chromium draws with real fonts (Liberation, Inter, web fonts); headless Garlic measures with one
  Helvetica table, so `placed` drifts on long text until the font work lands.
- Frozen pages are made in PARITY_OUT, not committed: they are copies of third-party pages.
