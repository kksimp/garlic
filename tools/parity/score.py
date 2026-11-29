#!/usr/bin/env python3
"""Scores Garlic's layout against Chromium's for one site.

  score.py NAME OUTDIR            reads OUTDIR/NAME.chromium.json and OUTDIR/NAME.garlic.txt
                                  (`garlic --pixels-dump`), writes OUTDIR/NAME.score.json and
                                  prints one table row. With OUTDIR/NAME.{chromium,garlic}.png it
                                  also writes OUTDIR/NAME.side.jpg and a coarse picture score.

Scores (all of Chromium's visible words in the top PARITY_MAX_Y px, 6000 by default):
  text    % of Chromium's words Garlic draws anywhere
  placed  % of Chromium's words Garlic draws within TOL px of the same place (the layout score)
  y-ok    % within TOL vertically only (line and block flow right, horizontal placement not)
  flow    % of Chromium's neighbouring word pairs whose offset from each other Garlic keeps
          (local layout: blind to a shift that built up above, so it separates "one early
          block is the wrong height" from "this part is laid out wrong")
  extra   % of Garlic's words Chromium does not show (content that should be hidden)
  img     % of Chromium's pictures (img, svg, video, canvas) with a Garlic picture overlapping (IoU >= 0.5)
  h       Garlic's page height over Chromium's
  look    100 * (1 - mean absolute difference) of the two first-viewport pictures at 64 x 40 grey
  box     % of Chromium's block-level element boxes (block, list-item, flex, grid, table, flow-root)
          whose border box Garlic's `--boxes-dump` gives within TOL px on every edge, matched by
          tag path (html[1]/body[1]/div[2]); blind to fonts inside a line. "-" without box lines.
Fonts differ between the two, so word positions inside a line drift: TOL grows along a run.
"""
import difflib, json, os, re, sys

TOL = float(os.environ.get("PARITY_TOL", "24"))
MAX_Y = float(os.environ.get("PARITY_MAX_Y", "6000"))
STR = re.compile(r"^str (-?[\d.]+),(-?[\d.]+) (\S+) ([\d.]+) #([0-9a-f]{6})( bold)? (.*)$")
PIC = re.compile(r"^pic (-?[\d.]+),(-?[\d.]+) ([\d.]+)x([\d.]+)")
CANVAS = re.compile(r"^canvas #([0-9a-f]{6}) height ([\d.]+)")
BOX = re.compile(r"^box (\d+) (\S+) (-?[\d.]+),(-?[\d.]+) ([\d.]+)x([\d.]+) (\S+)$")
BLOCKISH = {"block", "flow-root", "list-item", "flex", "grid", "table"}

def garlic_boxes(path):
    """Garlic's element boxes by tag path (the first box of each element)."""
    out = {}
    for line in open(path, encoding="utf-8", errors="replace"):
        if m := BOX.match(line.rstrip("\n")):
            out.setdefault(norm_path(m.group(7)), tuple(float(m.group(k)) for k in range(3, 7)))
    return out

def norm_path(p):
    """A tag path without the first `tbody`, which Chromium's parser implies and Garlic's may not."""
    return p.replace("/tbody[1]/", "/")

def box_score(c, gb):
    """The `box` score and its parts: Chromium's block-level boxes Garlic has, and within TOL."""
    cb = [b for b in c.get("boxes", []) if b["d"] in BLOCKISH and b["y"] <= MAX_Y]
    if not gb or not cb:
        return None, {}
    found = ok = xw = yh = 0
    off = []
    for b in cb:
        g = gb.get(norm_path(b["p"]))
        if g is None:
            continue
        found += 1
        dx, dy, dw, dh = g[0] - b["x"], g[1] - b["y"], g[2] - b["w"], g[3] - b["h"]
        hx = abs(dx) <= TOL and abs(dw) <= TOL
        vy = abs(dy) <= TOL and abs(dh) <= TOL
        xw += hx
        yh += vy
        if hx and vy:
            ok += 1
        elif len(off) < 40:
            off.append((b["p"], b["x"], b["y"], b["w"], b["h"], round(dx), round(dy), round(dw), round(dh)))
    n = len(cb)
    return round(100.0 * ok / n, 1), {
        "chromium_boxes": n, "box_found": round(100.0 * found / n, 1),
        "box_x_w": round(100.0 * xw / n, 1), "box_y_h": round(100.0 * yh / n, 1),
        "box_off_sample": off,
    }

def norm(t):
    return t.replace(" ", " ").replace("’", "'").lower()

def garlic_words(path):
    words, pics, height, bg = [], [], 0.0, ""
    for line in open(path, encoding="utf-8", errors="replace"):
        line = line.rstrip("\n")
        if m := CANVAS.match(line):
            bg, height = m.group(1), float(m.group(2))
        elif m := STR.match(line):
            x, y, size = float(m.group(1)), float(m.group(2)), float(m.group(4))
            if y > MAX_Y:
                continue
            for w in re.finditer(r"\S+", m.group(7)):
                # No width in the dump: a word inside a run sits about 0.52 em per character along.
                off = w.start() * 0.52 * size
                words.append({"t": w.group(0), "x": x + off, "y": y, "s": size, "off": off})
        elif m := PIC.match(line):
            x, y, w, h = (float(m.group(k)) for k in range(1, 5))
            if y <= MAX_Y and w >= 8 and h >= 8:
                pics.append((x, y, w, h))
    return words, pics, height, bg

def iou(a, b):
    ix = max(0.0, min(a[0] + a[2], b[0] + b[2]) - max(a[0], b[0]))
    iy = max(0.0, min(a[1] + a[3], b[1] + b[3]) - max(a[1], b[1]))
    inter = ix * iy
    union = a[2] * a[3] + b[2] * b[3] - inter
    return inter / union if union > 0 else 0.0

def score(name, out):
    c = json.load(open(f"{out}/{name}.chromium.json"))
    gw, gp, gh, gbg = garlic_words(f"{out}/{name}.garlic.txt")
    cw = c["words"]
    ct, gt = [norm(w["t"]) for w in cw], [norm(w["t"]) for w in gw]
    pair = {}          # chromium index -> garlic index
    used = set()
    # 1. words in the same order (both lists are close to document order)
    sm = difflib.SequenceMatcher(None, ct, gt, autojunk=False)
    for a, b, n in sm.get_matching_blocks():
        for k in range(n):
            pair[a + k] = b + k
            used.add(b + k)
    # 2. the rest by nearest same word (order differs for flex `order`, absolutes, tables)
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
    placed = y_ok = 0
    dys = []
    misplaced = []
    for i, j in sorted(pair.items()):
        dx, dy = gw[j]["x"] - cw[i]["x"], gw[j]["y"] - cw[i]["y"]
        dys.append(dy)
        tx = TOL + 0.25 * gw[j]["off"]
        if abs(dy) <= TOL:
            y_ok += 1
            if abs(dx) <= tx:
                placed += 1
                continue
        misplaced.append((cw[i]["t"], cw[i]["x"], cw[i]["y"], round(dx), round(dy)))
    # flow: neighbouring words keep their offset from each other (blind to an accumulated shift)
    flow = 0
    order = sorted(pair)
    for a, b in zip(order, order[1:]):
        ja, jb = pair[a], pair[b]
        ddx = (gw[jb]["x"] - gw[ja]["x"]) - (cw[b]["x"] - cw[a]["x"])
        ddy = (gw[jb]["y"] - gw[ja]["y"]) - (cw[b]["y"] - cw[a]["y"])
        if abs(ddy) <= TOL / 2 and abs(ddx) <= TOL + 0.25 * max(gw[jb]["off"], gw[ja]["off"]):
            flow += 1
    missing = [(cw[i]["t"], cw[i]["x"], cw[i]["y"]) for i in range(len(cw)) if i not in pair]
    extra = [(gw[j]["t"], round(gw[j]["x"]), round(gw[j]["y"])) for j in range(len(gw)) if j not in used]
    cimgs = [(m["x"], m["y"], m["w"], m["h"]) for m in c["imgs"]]
    img_ok = sum(1 for a in cimgs if any(iou(a, b) >= 0.5 for b in gp))
    dys.sort()
    n = max(len(cw), 1)
    res = {
        "name": name, "url": c["url"], "chromium_status": c.get("status", 0),
        "chromium_words": len(cw), "garlic_words": len(gw),
        "text": round(100.0 * len(pair) / n, 1), "placed": round(100.0 * placed / n, 1),
        "y_ok": round(100.0 * y_ok / n, 1), "flow": round(100.0 * flow / max(n - 1, 1), 1),
        "extra": round(100.0 * len(extra) / max(len(gw), 1), 1),
        "img": round(100.0 * img_ok / len(cimgs), 1) if cimgs else None,
        "chromium_imgs": len(cimgs), "garlic_pics": len(gp),
        "median_dy": dys[len(dys) // 2] if dys else None,
        "height_ratio": round(gh / c["height"], 2) if c["height"] else None,
        "chromium_height": c["height"], "garlic_height": gh,
        "chromium_bg": c.get("bg", ""), "garlic_bg": gbg,
        "use": c.get("use", {}), "elements": c.get("elements", 0), "webfonts": c.get("webfonts", []),
        "missing_sample": missing[:40], "misplaced_sample": misplaced[:40], "extra_sample": extra[:40],
    }
    res["look"] = look(name, out)
    res["box"], parts = box_score(c, garlic_boxes(f"{out}/{name}.garlic.txt"))
    res.update(parts)
    json.dump(res, open(f"{out}/{name}.score.json", "w"), indent=1)
    return res

def look(name, out):
    a, b = f"{out}/{name}.chromium.png", f"{out}/{name}.garlic.png"
    if not (os.path.exists(a) and os.path.exists(b) and os.path.getsize(b) > 0):
        return None
    try:
        from PIL import Image, ImageDraw
    except ImportError:
        return None
    ia, ib = Image.open(a).convert("RGB"), Image.open(b).convert("RGB")
    sa, sb = ia.convert("L").resize((64, 40), Image.BOX), ib.convert("L").resize((64, 40), Image.BOX)
    diff = sum(abs(p - q) for p, q in zip(sa.tobytes(), sb.tobytes())) / (64 * 40 * 255.0)
    w, h = ia.size
    side = Image.new("RGB", (w * 2 + 12, h + 22), (255, 255, 255))
    d = ImageDraw.Draw(side)
    d.text((6, 4), f"Chromium  {name}", fill=(0, 0, 0))
    d.text((w + 18, 4), "Garlic", fill=(0, 0, 0))
    side.paste(ia, (0, 22))
    side.paste(ib.resize((w, h)) if ib.size != (w, h) else ib, (w + 12, 22))
    side.save(f"{out}/{name}.side.jpg", quality=72)
    return round(100.0 * (1.0 - diff), 1)

HEAD = f"{'site':<14}{'placed':>7}{'y-ok':>6}{'flow':>6}{'text':>6}{'extra':>6}{'img':>5}{'h':>6}{'look':>6}{'box':>6}  words(c/g)"

def row(r):
    f = lambda v: "-" if v is None else f"{v:g}"
    return f"{r['name']:<14}{r['placed']:>7}{r['y_ok']:>6}{r['flow']:>6}{r['text']:>6}{r['extra']:>6}{f(r['img']):>5}{f(r['height_ratio']):>6}{f(r['look']):>6}{f(r.get('box')):>6}  {r['chromium_words']}/{r['garlic_words']}"

if __name__ == "__main__":
    if sys.argv[1] == "--head":
        print(HEAD)
    else:
        print(row(score(sys.argv[1], sys.argv[2])))
