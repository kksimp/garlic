#!/usr/bin/env python3
"""The tools/loadbench.sh table: table.py CHROMIUM_JSONL GARLIC_TXT SITES_TXT [HEADFUL_JSONL [EXCLUDE_TXT]].

GARLIC_TXT lines are `NAME ROUND KEY VALUE` (first.frame.ms, first.drawn.ms, nav.total,
scripts.in.ms, pictures.in.ms, load.complete.ms, peak.rss.mb, hops, js.stopped, fault, timeout).
Medians per site; ratio = Garlic / Chromium. Three pairs (tools/loadbench.sh says what each is):
paint (fcp against first.drawn.ms), load (the load event against the later of scripts.in.ms and
pictures.in.ms, the last picture batch, per round) and done (quiet against load.complete.ms); `d/Cl` is done over
Chromium's load event. A site whose headless rows are 400 or more takes its HEADFUL_JSONL rows.
A site in EXCLUDE_TXT (tools/parity/exclude.txt), or whose Chromium page is a check page (by its
title, or under 10 words), is printed and left out of the means."""
import json, math, os, re, sys
from collections import defaultdict

def med(xs):
    xs = sorted(x for x in xs if x is not None)
    if not xs:
        return None
    n = len(xs)
    return xs[n // 2] if n % 2 else (xs[n // 2 - 1] + xs[n // 2]) / 2

def rows_of(path):
    c = defaultdict(list)
    try:
        lines = open(path).read().splitlines()
    except OSError:
        return c
    for line in lines:
        try:
            c[json.loads(line)["name"]].append(json.loads(line))
        except (ValueError, KeyError):
            pass
    return c

WALL = re.compile(r"prove your humanity|just a moment|are you a robot|robot check|access denied|attention required|captcha", re.I)

def main(cpath, gpath, spath, hpath="", xpath=""):
    names = [l.split()[0] for l in open(spath) if l.strip()]
    excluded = set()
    if xpath and os.path.exists(xpath):
        excluded = {l.split()[0] for l in open(xpath) if l.strip() and not l.startswith("#")}
    c, hf = rows_of(cpath), rows_of(hpath) if hpath else {}
    g = defaultdict(lambda: defaultdict(dict))
    notes = defaultdict(set)
    for line in open(gpath):
        f = line.split()
        if len(f) != 4:
            continue
        if f[2] in ("fault", "timeout"):
            notes[f[0]].add(f"{f[2]} {f[3]}")
        else:
            g[f[0]][f[2]][f[1]] = float(f[3])
    print(f"{'site':<14}{'C paint':>8}{'G paint':>8}{'ratio':>7}{'C load':>8}{'G load':>8}{'ratio':>7}"
          f"{'C quiet':>8}{'G done':>8}{'ratio':>7}{'d/Cl':>7}{'G RSS':>7}  note")
    means = {"paint": [], "load": [], "done": [], "strict": []}
    fmt = lambda v: "-" if v is None else f"{v:.0f}"
    fr = lambda v: "-" if v is None else f"{v:.2f}x"
    ratio = lambda a, b: a / b if a and b else None
    for n in names:
        note = sorted(notes[n])
        rows = [r for r in c[n] if "err" not in r]
        status = med([r.get("status", 0) for r in rows])
        if (status is None or status >= 400) and hf and [r for r in hf[n] if "err" not in r]:
            rows = [r for r in hf[n] if "err" not in r]
            status = med([r.get("status", 0) for r in rows])
            note.append("headful")
        cfcp, cload, cquiet = (med([r.get(k) for r in rows]) for k in ("fcp", "load", "quiet"))
        ok = status is not None and status < 400
        # A check page in place of the site (parity's exclude.txt has the standing ones).
        walled = [r for r in rows if WALL.search(r.get("title", "")) or r.get("words", 99) < 10]
        if not rows:
            note.append("chromium failed")
        elif not ok:
            note.append(f"ref? status {status:.0f}")
        elif n in excluded or 2 * len(walled) > len(rows):
            ok = False
            note.append("ref? check page" if n not in excluded else "ref? excluded")
        if any(r.get("hops") for r in rows):
            note.append("C hops")
        gs = g[n]
        gp = med(gs["first.drawn.ms"].values()) or med(gs["first.frame.ms"].values())
        if gs["first.frame.ms"] and not gs["first.drawn.ms"]:
            note.append("paint = first.frame")
        # The load pair per round; a page with no picture near the window has no pictures.in.ms.
        loads = [max(v, gs["pictures.in.ms"].get(r, 0)) for r, v in gs["scripts.in.ms"].items()]
        gl = med(loads)
        gd = med(gs["load.complete.ms"].values())
        if gd is None and gs["nav.total"]:
            gd = med(gs["nav.total"].values())
            note.append("done = nav.total")
        if gs["hops"]:
            note.append("G hops")
        if gs["js.stopped"]:
            note.append("G scripts stopped")
        rss = med(gs["peak.rss.mb"].values())
        rs = {"paint": ratio(gp, cfcp), "load": ratio(gl, cload), "done": ratio(gd, cquiet), "strict": ratio(gd, cload)}
        if ok:
            for k, v in rs.items():
                if v:
                    means[k].append(v)
        print(f"{n:<14}{fmt(cfcp):>8}{fmt(gp):>8}{fr(rs['paint']):>7}{fmt(cload):>8}{fmt(gl):>8}{fr(rs['load']):>7}"
              f"{fmt(cquiet):>8}{fmt(gd):>8}{fr(rs['done']):>7}{fr(rs['strict']):>7}{fmt(rss):>7}  {', '.join(note)}")
    gm = lambda xs: math.exp(sum(math.log(x) for x in xs) / len(xs)) if xs else None
    print(f"{'GEOMEAN':<14}{'':>16}{fr(gm(means['paint'])):>7}{'':>16}{fr(gm(means['load'])):>7}{'':>16}{fr(gm(means['done'])):>7}"
          f"{fr(gm(means['strict'])):>7}  ({' / '.join(str(len(means[k])) for k in ('paint', 'load', 'done', 'strict'))} sites with a valid reference)")

if __name__ == "__main__":
    main(*sys.argv[1:6])
