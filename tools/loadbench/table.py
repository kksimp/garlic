#!/usr/bin/env python3
"""The tools/loadbench.sh table: table.py CHROMIUM_JSONL GARLIC_TXT SITES_TXT.

GARLIC_TXT lines are `NAME ROUND KEY VALUE` (first.frame.ms, nav.total, first.picture.ms,
load.complete.ms, peak.rss.mb, fault, timeout). Medians per site; ratio = Garlic / Chromium."""
import json, math, sys
from collections import defaultdict

def med(xs):
    xs = sorted(x for x in xs if x is not None)
    if not xs:
        return None
    n = len(xs)
    return xs[n // 2] if n % 2 else (xs[n // 2 - 1] + xs[n // 2]) / 2

def main(cpath, gpath, spath):
    names = [l.split()[0] for l in open(spath) if l.strip()]
    c = defaultdict(list)
    for line in open(cpath):
        try:
            c[json.loads(line)["name"]].append(json.loads(line))
        except (ValueError, KeyError):
            pass
    g = defaultdict(lambda: defaultdict(list))
    notes = defaultdict(set)
    for line in open(gpath):
        f = line.split()
        if len(f) != 4:
            continue
        if f[2] in ("fault", "timeout"):
            notes[f[0]].add(f"{f[2]} {f[3]}")
        else:
            g[f[0]][f[2]].append(float(f[3]))
    head = f"{'site':<14}{'C paint':>8}{'G paint':>8}{'ratio':>7}{'C load':>8}{'G load':>8}{'ratio':>7}{'G pic1':>8}{'G RSS':>7}  note"
    print(head)
    rp, rl = [], []
    fmt = lambda v: "-" if v is None else f"{v:.0f}"
    for n in names:
        rows = [r for r in c[n] if "err" not in r]
        status = med([r.get("status", 0) for r in rows])
        cfcp, cload = med([r.get("fcp") for r in rows]), med([r.get("load") for r in rows])
        gp = med(g[n]["first.frame.ms"])
        gl = med(g[n]["load.complete.ms"]) if g[n]["load.complete.ms"] else med(g[n]["nav.total"])
        pic = med(g[n]["first.picture.ms"])
        rss = med(g[n]["peak.rss.mb"])
        ok = status is not None and status < 400
        note = sorted(notes[n])
        if not rows:
            note.append("chromium failed")
        elif not ok:
            note.append(f"ref? status {status:.0f}")
        if g[n]["nav.total"] and not g[n]["load.complete.ms"]:
            note.append("load = nav.total")
        ratio = lambda a, b: a / b if a and b else None
        p, l = ratio(gp, cfcp), ratio(gl, cload)
        if ok:
            if p:
                rp.append(p)
            if l:
                rl.append(l)
        fr = lambda v: "-" if v is None else f"{v:.1f}x"
        print(f"{n:<14}{fmt(cfcp):>8}{fmt(gp):>8}{fr(p):>7}{fmt(cload):>8}{fmt(gl):>8}{fr(l):>7}{fmt(pic):>8}{fmt(rss):>7}  {', '.join(note)}")
    gm = lambda xs: math.exp(sum(math.log(x) for x in xs) / len(xs)) if xs else None
    fr = lambda v: "-" if v is None else f"{v:.2f}x"
    print(f"{'GEOMEAN':<14}{'':>16}{fr(gm(rp)):>7}{'':>16}{fr(gm(rl)):>7}  ({len(rp)} / {len(rl)} sites with a valid reference)")

if __name__ == "__main__":
    main(*sys.argv[1:4])
