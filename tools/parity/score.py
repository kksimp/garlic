#!/usr/bin/env python3
"""Scores Garlic's layout against Chromium's for one site.

  score.py --head                     prints the table head
  score.py NAME OUTDIR                reads OUTDIR/NAME.chromium.json and OUTDIR/NAME.garlic.txt
                                      (`garlic --pixels-dump --boxes-dump`), writes OUTDIR/NAME.score.json,
                                      prints one row. With OUTDIR/NAME.{chromium,garlic}.png it also
                                      scores the picture and writes OUTDIR/NAME.side.jpg.
  score.py NAME OUTDIR --as firefox   scores OUTDIR/NAME.firefox.{json,png} (another browser's capture) in
                                      Garlic's place: the calibration row, what a second real browser reaches.
  score.py --mean OUTDIR NAME...      the mean row over the named sites that have a valid reference
  score.py --runs OUTDIR...           per site, the median over runs of PARITY_OUT directories and half
                                      the range (how far a run strays): the baseline and stability table
  score.py --first-diff NAME OUTDIR [N]  the first N elements, in document order, whose box diverges from
                                      Chromium's (gap to the previous sibling, height, x or width)

The score, `parity`, is the mean of four parts, each 0-100 (over Chromium's visible words and boxes in the
top PARITY_MAX_Y px, 6000 by default):
  content  F1 of recall (Chromium's words Garlic draws) and precision (Garlic's words Chromium shows)
  words    % of Chromium's words at the same offset from the first word of their own block (the nearest
           ancestor that is not inline); a block of one word is measured from the first word of the
           nearest enclosing block with more. Blind to a shift that built up above, by design.
  blocks   % of Chromium's block-level boxes Garlic has with the same width and height, the same x offset
           in the parent, and the same gap to the previous sibling (or offset in the parent): one wrong
           height is charged to that block once, not to everything below it
  look     first-viewport pictures at 32 x 20 RGB (40 px cells), the best over shifts of Garlic's
           picture (LOOK_SHIFTS, 0.1 point per px): 100 * max(0, 1 - D(shift(garlic), chromium) /
           max(D(blank, chromium), D(blank, garlic))); 0 is no better than an empty page in Chromium's
           background colour. "-" without pictures (PARITY_SHOTS=0); `parity` is then the mean of the
           other three. `look0`, printed beside it and not in `parity`, is the round-3 score: no shift,
           D(blank, chromium) alone below. `--selftest` checks both on synthetic pages.
Strict secondaries, always printed: `fold` and `placed` (% of Chromium's words at the same absolute place,
in the first 800 px and on the whole page: the round-1 score), `p24` (`placed` at 24 px both ways, the
round-1 tolerance) and `flow` (neighbouring words keep their offset).
Tolerances: vertical half the font size (at least 4 px), horizontal one font size, box edges 8 px. Word x
and width are Garlic's own (`word` lines of the dump). Boxes are matched by aligning each element's
children by tag, id and class (a script-inserted element shifts nothing), then by unique id.
A reference is valid when its final status is 200, it has 20 words or more, and the site is not listed
in exclude.txt; an invalid row prints why and is left out of the mean.
"""
import difflib, json, os, re, sys

MAX_Y = float(os.environ.get("PARITY_MAX_Y", "6000"))
FOLD = 800.0
BOX_TOL = 8.0
HERE = os.path.dirname(os.path.abspath(__file__))
STR = re.compile(r"^str (-?[\d.]+),(-?[\d.]+) (\S+) ([\d.]+) #([0-9a-f]{6})( bold)? (.*)$")
WORD = re.compile(r"^word (-?[\d.]+),(-?[\d.]+) ([\d.]+)x([\d.]+) (.*)$")
PIC = re.compile(r"^pic (-?[\d.]+),(-?[\d.]+) ([\d.]+)x([\d.]+)")
CANVAS = re.compile(r"^canvas #([0-9a-f]{6}) height ([\d.]+)")
BOX = re.compile(r"^box (\d+) (\S+) (?:invalid|(-?[\d.]+),(-?[\d.]+) ([\d.]+)x([\d.]+)) (\S+)(?: #(\S+))?(?: \.(\S+))?$")
BLOCKISH = {"block", "flow-root", "list-item", "flex", "grid", "table"}
INLINE = {"inline", "contents"}


def norm(t):
    return t.replace(" ", " ").replace("’", "'").lower()


def norm_path(p):
    """A tag path without `tbody` levels, which Chromium's parser implies and Garlic's may not."""
    return re.sub(r"/tbody\[\d+\]", "", p)


def parent(p):
    return p.rsplit("/", 1)[0] if "/" in p else ""


# ---- Reading -------------------------------------------------------------------------------

def read_garlic(path):
    """Garlic's dump: words (from `word` lines), pictures, height, background, element boxes."""
    words, pics, boxes, height, bg = [], [], {}, 0.0, ""
    if not os.path.exists(path):
        return {"words": words, "pics": pics, "boxes": boxes, "height": height, "bg": bg}
    order = 0
    for line in open(path, encoding="utf-8", errors="replace"):
        line = line.rstrip("\n")
        if line.startswith("word "):
            if m := WORD.match(line):
                x, y = float(m.group(1)), float(m.group(2))
                # as chromium.js, which skips a word under 1 x 1 px (text of `font-size: 0`)
                if y <= MAX_Y and float(m.group(3)) >= 1 and float(m.group(4)) >= 1:
                    words.append({"t": m.group(5), "x": x, "y": y, "w": float(m.group(3))})
        elif line.startswith("str "):
            if m := STR.match(line):   # the font size of the run's words, which follow it
                words.append({"run_size": float(m.group(4))})
        elif line.startswith("box "):
            if m := BOX.match(line):
                p = norm_path(m.group(7))
                if p in boxes:
                    continue
                if m.group(3) is None:
                    boxes[p] = {"n": int(m.group(1)), "t": m.group(2), "bad": 1, "id": m.group(8) or "", "c": m.group(9) or ""}
                    continue
                if round(float(m.group(5))) == 0 and round(float(m.group(6))) == 0:
                    continue  # as chromium.js, which keeps only boxes with an area side
                boxes[p] = {"n": int(m.group(1)), "t": m.group(2), "x": float(m.group(3)), "y": float(m.group(4)),
                            "w": float(m.group(5)), "h": float(m.group(6)), "id": m.group(8) or "", "c": m.group(9) or ""}
        elif m := CANVAS.match(line):
            bg, height = m.group(1), float(m.group(2))
        elif m := PIC.match(line):
            x, y, w, h = (float(m.group(k)) for k in range(1, 5))
            if y <= MAX_Y and w >= 8 and h >= 8:
                pics.append((x, y, w, h))
    # give each word its run's font size
    out, size = [], 16.0
    for w in words:
        if "run_size" in w:
            size = w["run_size"]
        else:
            w["s"] = size
            out.append(w)
    return {"words": out, "pics": pics, "boxes": boxes, "height": height, "bg": bg}


def read_other(path):
    """Another browser's capture (chromium.js format) in Garlic's place."""
    o = json.load(open(path))
    boxes = {}
    for b in o.get("boxes", []):
        boxes.setdefault(norm_path(b["p"]), {"n": b.get("k", 0), "t": b["t"], "x": b["x"], "y": b["y"], "w": b["w"], "h": b["h"],
                                             "id": b.get("id", "") if b["d"] not in INLINE else "", "c": b.get("c", "") if b["d"] not in INLINE else "",
                                             "inline": b["d"] in INLINE})
    words = [{"t": w["t"], "x": w["x"], "y": w["y"], "w": w.get("w", 0), "s": w.get("s", 16)} for w in o["words"] if w["y"] <= MAX_Y]
    pics = [(m["x"], m["y"], m["w"], m["h"]) for m in o.get("imgs", [])]
    return {"words": words, "pics": pics, "boxes": boxes, "height": o.get("height", 0), "bg": o.get("bg", ""),
            "status": o.get("final_status", o.get("status"))}


def load_excludes():
    ex = {}
    path = os.path.join(HERE, "exclude.txt")
    if os.path.exists(path):
        for line in open(path):
            f = line.split("#")[0].split(None, 1)
            if len(f) == 2:
                ex[f[0]] = f[1].strip()
    return ex


def validity(name, c):
    """Why the reference is not the page, or "" when it is."""
    ex = load_excludes()
    if name in ex:
        return ex[name]
    if c.get("url", "").startswith("file:"):
        return ""
    st = c.get("final_status", c.get("status"))
    if st != 200:
        return f"status {st}"
    if len(c.get("words", [])) < 20:
        return "under 20 words"
    return ""


# ---- Word pairing --------------------------------------------------------------------------

def pairs(cw, gw):
    """Chromium word index -> subject word index: same order first, then the nearest same word."""
    ct, gt = [norm(w["t"]) for w in cw], [norm(w["t"]) for w in gw]
    pair, used = {}, set()
    sm = difflib.SequenceMatcher(None, ct, gt, autojunk=False)
    for a, b, n in sm.get_matching_blocks():
        for k in range(n):
            pair[a + k] = b + k
            used.add(b + k)
    where = {}
    for j, t in enumerate(gt):
        if j not in used:
            where.setdefault(t, []).append(j)
    for i, t in enumerate(ct):
        if i in pair or t not in where:
            continue
        best, bd = -1, 1e18
        for j in where[t]:
            if j in used:
                continue
            d = abs(gw[j]["x"] - cw[i]["x"]) + abs(gw[j]["y"] - cw[i]["y"])
            if d < bd:
                best, bd = j, d
        if best >= 0:
            pair[i] = best
            used.add(best)
    settle_repeats(cw, gw, ct, gt, pair)
    return pair, used


def settle_repeats(cw, gw, ct, gt, pair, near=300.0):
    """Repeated words ("Share", "days ago") re-paired by place, symmetrically.

    The order match pairs a repeated word with the wrong copy when the two engines list a part of the
    page in another order (a positioned layer drawn last). A pair of a word that occurs more than once
    on either side is out of place when its vertical offset is over 4 font sizes (the larger of the two words') from the offset of the
    words around it, on both sides: the median offset of the pairs of words that occur once on each side
    within `near` px down the page, around the Chromium word and around the subject's word. The
    out-of-place pairs of one word swap their subject words when the swap puts at least one of them in
    place and lowers their summed distance from those medians (vertical, plus a tenth of the
    horizontal). The step treats the two engines alike: every test reads both sides the same way.
    Pairs that are in place are never moved, so it can only undo a wrong copy, not invent one."""
    import statistics
    from collections import Counter
    cc, gc = Counter(ct), Counter(gt)
    uniq = [(i, j) for i, j in pair.items() if cc[ct[i]] == 1 and gc[gt[j]] == 1]
    if not uniq:
        return
    def offs(i, j):
        return gw[j]["x"] - cw[i]["x"], gw[j]["y"] - cw[i]["y"]
    def shift(side, y):
        ds = [offs(i, j) for i, j in uniq if abs((cw[i] if side == 0 else gw[j])["y"] - y) <= near]
        if not ds:
            ds = [offs(i, j) for i, j in uniq]
        return statistics.median(d[0] for d in ds), statistics.median(d[1] for d in ds)
    groups = {}
    for i, j in pair.items():
        if cc[ct[i]] > 1 or gc[gt[j]] > 1:
            groups.setdefault(ct[i], []).append((i, j))
    for ps0 in groups.values():
        if len(ps0) < 2:
            continue
        ci = {i: shift(0, cw[i]["y"]) for i, _ in ps0}
        gj = {j: shift(1, gw[j]["y"]) for _, j in ps0}
        # a pair within a few font sizes of the words around it stays as it is
        def off(i, j):
            dx, dy = offs(i, j)
            return sum(abs(dy - s[1]) + 0.1 * abs(dx - s[0]) for s in (ci[i], gj[j]))
        thr = lambda i, j: 8.0 * max(cw[i].get("s") or 16.0, gw[j].get("s") or 16.0)
        ps = [[i, j] for i, j in ps0 if off(i, j) > thr(i, j)]
        # swap two out-of-place pairs when that puts one in place and costs less in all
        for x in sorted(ps, key=lambda q: off(q[0], q[1]), reverse=True):
            best, bc = None, off(x[0], x[1])
            for y in ps:
                if y is x:
                    continue
                if off(x[0], y[1]) > thr(x[0], y[1]) and off(y[0], x[1]) > thr(y[0], x[1]):
                    continue
                c = off(x[0], y[1]) + off(y[0], x[1]) - off(y[0], y[1])
                if c < bc:
                    best, bc = y, c
            if best is not None:
                x[1], best[1] = best[1], x[1]
                pair[x[0]], pair[best[0]] = x[1], best[1]


def tol(w):
    s = w.get("s") or 16.0
    return s, max(4.0, 0.5 * s)


# ---- Box matching --------------------------------------------------------------------------

class Tree:
    """Element paths as a tree, real boxes and the tag-path levels between them, children in document order."""

    def __init__(self, boxes, order_key, token):
        self.boxes = boxes
        self.kids = {}
        self.key = {}
        for p, b in boxes.items():
            k = order_key(b)
            q = p
            while q:
                self.key[q] = min(self.key.get(q, k), k)
                par = parent(q)
                if par:
                    self.kids.setdefault(par, set()).add(q)
                q = par
        self.kids = {p: sorted(ks, key=lambda q: self.key[q]) for p, ks in self.kids.items()}
        self.token = token

    def tag(self, p):
        return re.sub(r"\[\d+\]$", "", p.rsplit("/", 1)[-1])


def match_boxes(cb, gb):
    """Chromium path -> Garlic path. Children of matched parents are aligned by tag#id.class, then what
    is left by tag[n], then by tag, so an element only one side has shifts nothing when its siblings carry
    an id or a class; then unmatched ids are matched."""
    def ctoken(p):
        b = cb.get(p)
        if not b or b.get("d") in INLINE:
            return ct.tag(p)
        return f"{ct.tag(p)}#{b.get('id', '')}.{b.get('c', '')}"

    def gtoken(p):
        b = gb.get(p)
        if not b or b.get("inline"):
            return gt.tag(p)
        return f"{gt.tag(p)}#{b.get('id', '')}.{b.get('c', '')}"

    ct = Tree(cb, lambda b: b.get("k", 0), ctoken)
    gt = Tree(gb, lambda b: b.get("n", 0), gtoken)
    m = {}
    stack = []
    if "html[1]" in ct.key and "html[1]" in gt.key:
        m["html[1]"] = "html[1]"
        stack.append(("html[1]", "html[1]"))

    seg = lambda p: p.rsplit("/", 1)[-1]
    # by tag, id and class; then what is left by tag and place among siblings of that tag; then by tag
    levels = [(ctoken, gtoken), (seg, seg), (ct.tag, gt.tag)]

    def align(cs, gs, level):
        keyc, keyg = levels[level]
        sm = difflib.SequenceMatcher(None, [keyc(p) for p in cs], [keyg(p) for p in gs], autojunk=False)
        for op, i1, i2, j1, j2 in sm.get_opcodes():
            if op == "equal":
                for a, b in zip(cs[i1:i2], gs[j1:j2]):
                    m[a] = b
                    stack.append((a, b))
            elif op == "replace" and level + 1 < len(levels):
                align(cs[i1:i2], gs[j1:j2], level + 1)

    while stack:
        a, b = stack.pop()
        align(ct.kids.get(a, []), gt.kids.get(b, []), 0)
    # ids: an element Chromium and Garlic both give one unique id is the same element
    gids = {}
    for p, b in gb.items():
        if b.get("id"):
            gids.setdefault(b["id"], []).append(p)
    taken = set(m.values())
    for p, b in cb.items():
        if p not in m and b.get("id") and len(gids.get(b["id"], [])) == 1:
            g = gids[b["id"]][0]
            if g not in taken and ct.tag(p) == gt.tag(g):
                m[p] = g
                taken.add(g)
                stack.append((p, g))
    while stack:
        a, b = stack.pop()
        align(ct.kids.get(a, []), gt.kids.get(b, []), 0)
    return {a: b for a, b in m.items() if a in cb and b in gb and not gb[b].get("bad")}


def blocks_score(c_boxes, cb, gb, match):
    blk = [b for b in c_boxes if b["d"] in BLOCKISH and b["y"] <= MAX_Y]
    if not blk:
        return None, {}
    kids = {}
    for b in blk:
        kids.setdefault(parent(norm_path(b["p"])), []).append(b)
    ok = found = size_ok = 0
    for par, ks in kids.items():
        pp = par
        while pp and pp not in match:
            pp = parent(pp)
        prev = None
        for b in ks:
            g = gb.get(match.get(norm_path(b["p"]), ""))
            if g is None:
                continue
            found += 1
            size = abs(g["w"] - b["w"]) <= BOX_TOL and abs(g["h"] - b["h"]) <= BOX_TOL
            size_ok += size
            if pp:
                gp, cp = gb[match[pp]], cb[pp]
                ddx = (g["x"] - gp["x"]) - (b["x"] - cp["x"])
                ddy = (g["y"] - gp["y"]) - (b["y"] - cp["y"])
            else:
                ddx, ddy = g["x"] - b["x"], g["y"] - b["y"]
            if prev is not None:   # the gap to the previous sibling both have, when that explains it
                pb, pg = prev
                gap = (g["y"] - (pg["y"] + pg["h"])) - (b["y"] - (pb["y"] + pb["h"]))
                if abs(gap) < abs(ddy):
                    ddy = gap
            if size and abs(ddx) <= BOX_TOL and abs(ddy) <= BOX_TOL:
                ok += 1
            prev = (b, g)
    n = len(blk)
    return round(100.0 * ok / n, 1), {"chromium_blocks": n, "blocks_found": round(100.0 * found / n, 1),
                                       "blocks_size": round(100.0 * size_ok / n, 1)}


# ---- Pictures ------------------------------------------------------------------------------

# Picture shifts `look` tries (dx, dy in px): a fine ring for a pixel or two of rounding, and the
# proposal's coarse grid (look-metric.md) for rows a little out. Each px of shift costs 0.1 point.
LOOK_SHIFTS = sorted({(dx, dy) for dx in (-4, -2, -1, 0, 1, 2, 4) for dy in (-4, -2, -1, 0, 1, 2, 4)}
                     | {(dx, dy) for dx in (-20, 0, 20) for dy in range(-40, 41, 10)})


def look_scores(ia, ib):
    """(look0, look) of picture `ib` against Chromium's `ia`, both RGB at the same size."""
    from PIL import Image
    small = lambda im: im.resize((32, 20), Image.BOX)
    dist = lambda x, y: sum(abs(p - q) for p, q in zip(x.tobytes(), y.tobytes()))
    ta, tb = small(ia), small(ib)
    bgc = max(ia.resize((320, 200)).getcolors(64000), key=lambda c: c[0])[1]
    blank = Image.new("RGB", (32, 20), bgc)
    dg, d0, dG = dist(tb, ta), dist(blank, ta), dist(blank, tb)
    look0 = (100.0 if dg == 0 else 0.0) if d0 == 0 else 100.0 * max(0.0, 1.0 - dg / d0)
    den = max(d0, dG)
    if den == 0:
        return round(look0, 1), 100.0
    best = 100.0 * max(0.0, 1.0 - dg / den)
    for dx, dy in LOOK_SHIFTS:
        if dx == 0 and dy == 0:
            continue
        moved = Image.new("RGB", ib.size, bgc)
        moved.paste(ib, (dx, dy))
        best = max(best, 100.0 * max(0.0, 1.0 - dist(small(moved), ta) / den) - (abs(dx) + abs(dy)) / 10.0)
    return round(look0, 1), round(max(best, 0.0), 1)


def look(name, out, subject):
    a, b = f"{out}/{name}.chromium.png", f"{out}/{name}.{subject}.png"
    if not (os.path.exists(a) and os.path.exists(b) and os.path.getsize(b) > 0):
        return None, None
    try:
        from PIL import Image, ImageDraw
    except ImportError:
        return None, None
    ia, ib = Image.open(a).convert("RGB"), Image.open(b).convert("RGB")
    if ib.size != ia.size:
        ib = ib.resize(ia.size)
    if subject == "garlic":
        w, h = ia.size
        side = Image.new("RGB", (w * 2 + 12, h + 22), (255, 255, 255))
        d = ImageDraw.Draw(side)
        d.text((6, 4), f"Chromium  {name}", fill=(0, 0, 0))
        d.text((w + 18, 4), "Garlic", fill=(0, 0, 0))
        side.paste(ia, (0, 22))
        side.paste(ib, (w + 12, 22))
        side.save(f"{out}/{name}.side.jpg", quality=72)
    return look_scores(ia, ib)


def selftest():
    """`look` forgives a shift of a pixel or two and `look0` does not; both stay low for a missing box,
    a wrong colour or a blank page."""
    from PIL import Image, ImageDraw
    def page(bar=(20, 20, 20), box=True, ink=(200, 40, 40), dx=0, dy=0):
        im = Image.new("RGB", (1280, 800), (255, 255, 255))
        d = ImageDraw.Draw(im)
        d.rectangle([0 + dx, 0 + dy, 1279 + dx, 59 + dy], fill=bar)
        for k in range(14):   # lines of text: thin dark strokes
            y = 120 + 22 * k + dy
            d.rectangle([60 + dx, y, 60 + dx + 300 + 23 * (k % 5), y + 2], fill=(30, 30, 30))
            d.rectangle([60 + dx, y + 6, 60 + dx + 240 + 31 * (k % 4), y + 7], fill=(30, 30, 30))
        if box:
            d.rectangle([700 + dx, 120 + dy, 1180 + dx, 460 + dy], fill=ink)
        return im
    ref = page()
    got = {k: look_scores(ref, im) for k, im in {
        "same": ref, "1px": page(dx=1, dy=1), "2px": page(dx=2, dy=2), "2px down": page(dy=2),
        "no box": page(box=False), "wrong colour": page(ink=(40, 90, 200)),
        "blank": Image.new("RGB", (1280, 800), (255, 255, 255))}.items()}
    for k, v in got.items():
        print(f"{k:<13} look0 {v[0]:>5.1f}  look {v[1]:>5.1f}")
    ok = (got["same"] == (100.0, 100.0)
          and all(got[k][1] >= 98.0 and got[k][0] < got[k][1] for k in ("1px", "2px", "2px down"))
          and got["2px"][0] <= got["2px"][1] - 3.0
          and all(max(got[k]) <= 70.0 for k in ("no box", "wrong colour"))
          and got["blank"] == (0.0, 0.0))
    print("look selftest " + ("ok" if ok else "FAILED"))
    return ok


def iou(a, b):
    ix = max(0.0, min(a[0] + a[2], b[0] + b[2]) - max(a[0], b[0]))
    iy = max(0.0, min(a[1] + a[3], b[1] + b[3]) - max(a[1], b[1]))
    inter = ix * iy
    union = a[2] * a[3] + b[2] * b[3] - inter
    return inter / union if union > 0 else 0.0


# ---- The score -----------------------------------------------------------------------------

def chromium_boxes(c):
    cb = {}
    for b in c.get("boxes", []):
        cb.setdefault(norm_path(b["p"]), b)
    return cb


def score(name, out, subject="garlic"):
    c = json.load(open(f"{out}/{name}.chromium.json"))
    if subject == "garlic":
        g = read_garlic(f"{out}/{name}.garlic.txt")
    else:
        g = read_other(f"{out}/{name}.{subject}.json")
    cw = [w for w in c["words"] if w["y"] <= MAX_Y]
    gw = g["words"]
    pair, used = pairs(cw, gw)
    n = len(cw)
    placed = p24 = fold = foldn = 0
    misplaced = []
    for i, w in enumerate(cw):
        infold = w["y"] < FOLD
        foldn += infold
        j = pair.get(i)
        if j is None:
            continue
        tx, ty = tol(w)
        dx, dy = gw[j]["x"] - w["x"], gw[j]["y"] - w["y"]
        ok = abs(dx) <= tx and abs(dy) <= ty
        placed += ok
        fold += ok and infold
        p24 += abs(dx) <= 24 and abs(dy) <= 24
        if not ok and len(misplaced) < 40:
            misplaced.append((w["t"], w["x"], w["y"], round(dx), round(dy)))
    # words: offsets from the first word of the same block
    groups, sub = {}, {}
    for i, w in enumerate(cw):
        if i not in pair:
            continue
        p = norm_path(w.get("bp") or "")
        groups.setdefault(p, []).append(i)
        while True:
            sub.setdefault(p, []).append(i)
            if not p:
                break
            p = parent(p)
    local = 0
    for bp, idx in groups.items():
        a = idx[0]
        if len(idx) == 1:
            p = bp
            while p and len(sub[p]) < 2:
                p = parent(p)
            a = sub[p][0]
        ja = pair[a]
        for i in idx:
            j = pair[i]
            tx, ty = tol(cw[i])
            ddx = (gw[j]["x"] - gw[ja]["x"]) - (cw[i]["x"] - cw[a]["x"])
            ddy = (gw[j]["y"] - gw[ja]["y"]) - (cw[i]["y"] - cw[a]["y"])
            local += abs(ddx) <= tx and abs(ddy) <= ty
    # flow: neighbouring words keep their offset from each other
    flow = 0
    order = sorted(pair)
    for a, b in zip(order, order[1:]):
        ja, jb = pair[a], pair[b]
        tx, ty = tol(cw[b])
        ddx = (gw[jb]["x"] - gw[ja]["x"]) - (cw[b]["x"] - cw[a]["x"])
        ddy = (gw[jb]["y"] - gw[ja]["y"]) - (cw[b]["y"] - cw[a]["y"])
        flow += abs(ddx) <= tx and abs(ddy) <= ty
    rec = 100.0 * len(pair) / n if n else 0.0
    prec = 100.0 * len(used) / len(gw) if gw else 0.0
    f1 = 2 * rec * prec / (rec + prec) if rec + prec > 0 else 0.0
    cb = chromium_boxes(c)
    match = match_boxes(cb, g["boxes"]) if g["boxes"] else {}
    blocks, bparts = blocks_score(c.get("boxes", []), cb, g["boxes"], match) if g["boxes"] else (0.0 if any(b["d"] in BLOCKISH for b in c.get("boxes", [])) else None, {})
    lk0, lk = look(name, out, subject)
    parts = [f1, 100.0 * local / n if n else 0.0] + ([blocks] if blocks is not None else []) + ([lk] if lk is not None else [])
    cimgs = [(m["x"], m["y"], m["w"], m["h"]) for m in c.get("imgs", [])]
    err = ""
    if subject == "garlic" and os.path.exists(f"{out}/{name}.garlic.err"):
        e = open(f"{out}/{name}.garlic.err", encoding="utf-8", errors="replace").read()
        if "trap[" in e:
            err = "trap"
    r1 = lambda v: round(v, 1)
    res = {
        "name": name, "subject": subject, "url": c.get("url", ""), "valid": validity(name, c),
        "chromium_status": c.get("final_status", c.get("status", 0)), "statuses": c.get("statuses", []),
        "engine": c.get("engine", ""), "captured_at": c.get("captured_at", ""),
        "chromium_words": n, "garlic_words": len(gw),
        "parity": r1(sum(parts) / len(parts)), "parity3": r1(sum(parts[:3 if blocks is not None else 2]) / (3 if blocks is not None else 2)), "content": r1(f1), "recall": r1(rec), "precision": r1(prec),
        "words": r1(100.0 * local / n) if n else 0.0, "blocks": blocks, "look": lk, "look0": lk0,
        "fold": r1(100.0 * fold / foldn) if foldn else None, "placed": r1(100.0 * placed / n) if n else 0.0,
        "p24": r1(100.0 * p24 / n) if n else 0.0, "flow": r1(100.0 * flow / max(n - 1, 1)),
        "img": r1(100.0 * sum(1 for a in cimgs if any(iou(a, b) >= 0.5 for b in g["pics"])) / len(cimgs)) if cimgs else None,
        "height_ratio": round(g["height"] / c["height"], 2) if c.get("height") else None,
        "chromium_height": c.get("height"), "garlic_height": g["height"],
        "garlic_boxes": len(g["boxes"]), "boxes_matched": len(match), "error": err,
        "use": c.get("use", {}), "webfonts": c.get("webfonts", []),
        "missing_sample": [(cw[i]["t"], cw[i]["x"], cw[i]["y"]) for i in range(n) if i not in pair][:40],
        "extra_sample": [(gw[j]["t"], round(gw[j]["x"]), round(gw[j]["y"])) for j in range(len(gw)) if j not in used][:40],
        "misplaced_sample": misplaced,
    }
    res.update(bparts)
    suffix = "" if subject == "garlic" else "." + subject
    json.dump(res, open(f"{out}/{name}{suffix}.score.json", "w"), indent=1)
    return res


# ---- First divergence ----------------------------------------------------------------------

def first_diff(name, out, limit=10, T=3.0):
    """Elements whose own box starts a divergence, in document order (in flow, visible, matched)."""
    c = json.load(open(f"{out}/{name}.chromium.json"))
    g = read_garlic(f"{out}/{name}.garlic.txt")
    cb = chromium_boxes(c)
    gb = g["boxes"]
    match = match_boxes(cb, gb)
    kids = {}
    for b in c.get("boxes", []):
        kids.setdefault(parent(norm_path(b["p"])), []).append(b)
    outflow = set()
    for b in c.get("boxes", []):   # document order: parents first
        p = norm_path(b["p"])
        if b["pos"] in ("absolute", "fixed") or b["hid"] or parent(p) in outflow:
            outflow.add(p)
    inflow = lambda b: norm_path(b["p"]) not in outflow and b["d"] not in INLINE and b.get("fl", "none") == "none"
    found = []
    have = 0
    for b in c.get("boxes", []):
        p = norm_path(b["p"])
        if p not in match:
            continue
        have += 1
        par = parent(p)
        if not inflow(b) or par not in match or "/svg[" in p or b["d"] in ("table-row-group", "table-row"):
            continue
        g0, cp, gp = gb[match[p]], cb[par], gb[match[par]]
        why = []
        sib = [k for k in kids.get(par, []) if inflow(k)]
        i = next((n for n, k in enumerate(sib) if k is b), -1)
        prev = next((k for k in reversed(sib[:i]) if norm_path(k["p"]) in match), None) if i > 0 else None
        if prev is not None:
            gprev = gb[match[norm_path(prev["p"])]]
            cgap = b["y"] - (prev["y"] + prev["h"])
            ggap = g0["y"] - (gprev["y"] + gprev["h"])
            if abs(b["y"] - prev["y"]) < 2:   # same row (flex, grid): compare tops
                cgap, ggap = 0, g0["y"] - gprev["y"]
            if abs(ggap - cgap) > T:
                why.append(f"gap after previous {ggap - cgap:+.0f}")
        else:
            d = (g0["y"] - gp["y"]) - (b["y"] - cp["y"])
            if abs(d) > T:
                why.append(f"top in parent {d:+.0f}")
        dh = g0["h"] - b["h"]
        if abs(dh) > T:
            ch = [k for k in kids.get(p, []) if norm_path(k["p"]) in match and inflow(k)]
            explained = sum(abs(gb[match[norm_path(k["p"])]]["h"] - k["h"]) for k in ch)
            if explained < abs(dh) / 2:
                why.append(f"height {dh:+.0f}" + ("" if ch else " (leaf)"))
        dx = (g0["x"] - gp["x"]) - (b["x"] - cp["x"])
        if abs(dx) > T:
            why.append(f"x in parent {dx:+.0f}")
        dw = g0["w"] - b["w"]
        if abs(dw) > T and abs(dw - (gp["w"] - cp["w"])) > T:
            why.append(f"width {dw:+.0f}")
        if why:
            found.append((b, g0, why))
    print(f"# {name}: {len(c.get('boxes', []))} Chromium boxes, {have} matched in Garlic; {len(found)} divergences")
    for b, g0, why in found[:limit]:
        tag = b["p"].rsplit("/", 1)[-1] + (f"#{b['id']}" if b.get("id") else "") + (f".{b['c']}" if b.get("c") else "")
        print(f"{tag[:48]:<48} {'; '.join(why):<40} chromium {b['x']},{b['y']} {b['w']}x{b['h']}  garlic {g0['x']:.0f},{g0['y']:.0f} {g0['w']:.0f}x{g0['h']:.0f}  {b['d']}  {b['p']}")


# ---- Rows ----------------------------------------------------------------------------------

COLS = ["parity", "content", "words", "blocks", "look", "look0", "fold", "placed", "p24", "flow"]
HEAD = f"{'site':<16}" + "".join(f"{k:>8}" for k in COLS) + "  words(c/g)  reference"


def row(r):
    f = lambda v: "-" if v is None else f"{v:.1f}"
    name = r["name"] + ("/" + r["subject"][:2] if r["subject"] != "garlic" else "")
    ref = (r["valid"] or "ok").split(":")[0]
    if r.get("error"):
        ref += " garlic-" + r["error"]
    return f"{name:<16}" + "".join(f"{f(r[k]):>8}" for k in COLS) + f"  {r['chromium_words']}/{r['garlic_words']}  {ref}"


def mean_row(out, names, suffix=""):
    rs, left = [], []
    for n in names:
        p = f"{out}/{n}{suffix}.score.json"
        if not os.path.exists(p):
            left.append(f"{n} (no score)")
            continue
        r = json.load(open(p))
        if r["valid"]:
            left.append(f"{n} ({r['valid'].split(':')[0]})")
        else:
            rs.append(r)
    line = f"{'MEAN':<16}"
    for k in COLS:
        vs = [r[k] for r in rs if r.get(k) is not None]
        line += f"{sum(vs) / len(vs):>8.1f}" if vs else f"{'-':>8}"
    passing = sum(1 for r in rs if r["parity"] >= 95 and all(r.get(k) is None or r[k] >= 90 for k in ("content", "words", "blocks", "look")))
    print(line + f"  ({len(rs)} of {len(names)} sites; {passing} pass: parity >= 95, no part under 90)")
    if left:
        print("  left out: " + ", ".join(left))


def runs(dirs):
    import statistics
    names = []
    for d in dirs:
        for f in sorted(os.listdir(d)):
            if f.endswith(".score.json") and f.count(".") == 2 and f[:-11] not in names:
                names.append(f[:-11])
    print(f"{'site':<16}" + "".join(f"{k:>13}" for k in COLS) + "  reference per run")
    meds = {k: [] for k in COLS}
    rngs = {k: [] for k in COLS}
    for n in names:
        rs = [json.load(open(f"{d}/{n}.score.json")) for d in dirs if os.path.exists(f"{d}/{n}.score.json")]
        ok = [r for r in rs if not r["valid"]]
        line = f"{n:<16}"
        for k in COLS:
            vs = [r[k] for r in (ok or rs) if r.get(k) is not None]
            if not vs:
                line += f"{'-':>13}"
                continue
            med, half = statistics.median(vs), (max(vs) - min(vs)) / 2
            line += f"{med:>7.1f} ±{half:<4.1f}"
            if ok:
                meds[k].append(med)
                if len(vs) > 1:
                    rngs[k].append(2 * half)
        print(line + "  " + ", ".join((r["valid"] or "ok").split(":")[0] for r in rs))
    print(f"{'MEAN':<16}" + "".join(f"{sum(v) / len(v):>7.1f} n={len(v):<3}" if v else f"{'-':>13}" for v in (meds[k] for k in COLS)))
    print(f"{'range: mean':<16}" + "".join(f"{sum(v) / len(v):>7.1f}      " if v else f"{'-':>13}" for v in (rngs[k] for k in COLS)))
    print(f"{'range: max':<16}" + "".join(f"{max(v):>7.1f}      " if v else f"{'-':>13}" for v in (rngs[k] for k in COLS)))


if __name__ == "__main__":
    a = sys.argv[1:]
    if a[0] == "--selftest":
        sys.exit(0 if selftest() else 1)
    elif a[0] == "--head":
        print(HEAD)
    elif a[0] == "--mean":
        suffix = ""
        if "--as" in a:
            k = a.index("--as")
            suffix = "." + a[k + 1]
            a = a[:k] + a[k + 2:]
        mean_row(a[1], a[2:], suffix)
    elif a[0] == "--runs":
        runs(a[1:])
    elif a[0] == "--first-diff":
        first_diff(a[1], a[2], int(a[3]) if len(a) > 3 else 10)
    else:
        subject = a[a.index("--as") + 1] if "--as" in a else "garlic"
        print(row(score(a[0], a[1], subject)))
