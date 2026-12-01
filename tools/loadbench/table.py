#!/usr/bin/env python3
"""The tools/loadbench.sh table: table.py CHROMIUM_JSONL GARLIC_TXT SITES_TXT [HEADFUL_JSONL [EXCLUDE_TXT [OUT]]].

GARLIC_TXT lines are `NAME ROUND KEY VALUE` (first.frame.ms, first.contentful.ms, first.drawn.ms, nav.total,
scripts.in.ms, pictures.in.ms, load.complete.ms, peak.rss.mb, cpu.ms, hops, js.stopped, replay.miss,
replay.near, fault, timeout). Medians per site; ratio = Garlic / Chromium. Three pairs (tools/loadbench.sh
says what each is): paint (fcp against first.drawn.ms), load and done (quiet against
load.complete.ms); `strict` is done over Chromium's load event. A site whose headless rows are
400 or more takes its HEADFUL_JSONL rows. A site in EXCLUDE_TXT (tools/parity/exclude.txt), or
whose Chromium page is a check page (by its title, or under 10 words), is printed and left out
of the means.

`load` like for like, both ways, when OUT (LOADBENCH_OUT) has the request logs: Chromium's
OUT/chromium/NAME.ROUND.requests.json and Garlic's OUT/runs/NAME.ROUND.txt (`replay:` answer
lines of a replayed run, `timings: picture.in MS URL` per picture batch the window took).
- Chromium's load event also waits for what Garlic never asks for: pictures far below the
  window that are not `loading=lazy`, frames, fonts (`C-only`, counted per kind; `far` is the
  pictures). When there are any, C load is the end of the last request Garlic made too that
  the load event waits for (document, sheet, script, picture, font, media; not fetch or XHR),
  or DOMContentLoaded when later, and never past the load event.
- Garlic's `pictures.in.ms` also waits for pictures Chromium did not ask for before its load
  event (lazy ones near the window, another srcset choice: `G-only`). When there are any, G
  load is the later of `scripts.in.ms` and the last batch with a picture Chromium asked for too.
`C load raw` and `G load raw` keep the uncorrected pair. Without the logs (an older build, or a
live run with no request log for Garlic) the raw pair stands and the row says so.

`G cpu` is the CPU time of Garlic's process (user and system, all threads, from its start) at
the load's end: other jobs on the box move it much less than the wall times.

The table is also written to OUT/summary.json for tools/loadbench/spread.py."""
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
# What Chromium's load event waits for, by Playwright's resource type.
LOAD_KINDS = {"document", "stylesheet", "script", "image", "font", "media"}
KIND_SHORT = {"image": "img", "stylesheet": "css", "script": "js", "font": "font", "document": "frame", "media": "media"}

REPLAY = re.compile(r"replay: (\d{10,}) (miss \S+|\S+ \d+ \d+) (https?://[^\s]+?)(?=replay:|timings:|net:|\s|$)")
PICTURE = re.compile(r"timings: picture\.in (\d+) ((?:https?|data):[^\s]+?)(?=replay:|timings:|net:|\s|$)")

def norm(u):
    """An address as both browsers' logs compare it: no fragment, an empty path as `/`."""
    u = u.split("#")[0]
    if re.match(r"^https?://[^/]+$", u):
        u += "/"
    return u

def garlic_logs(out, name, r):
    """Garlic's requests (address -> ms since its load began; None when unknown) and its
    picture batches (address -> ms), from its run's output."""
    reqs, pics = {}, {}
    try:
        text = open(os.path.join(out, "runs", f"{name}.{r}.txt"), errors="replace").read().splitlines()
    except OSError:
        return None, None
    start = None
    for line in text:
        if line.startswith("timings: start.epoch.ms "):
            start = int(line.split()[2])
    seen_replay = False
    # Lines from the fetch lanes can come out interleaved: each record is found where it is.
    for line in text:
        for m in REPLAY.finditer(line):
            seen_replay = True
            if m.group(2) != "miss":
                reqs[norm(m.group(3))] = int(m.group(1)) - start if start else None
        for m in PICTURE.finditer(line):
            pics.setdefault(norm(m.group(2)), float(m.group(1)))
            reqs.setdefault(norm(m.group(2)), None)
    if not seen_replay and not pics:
        return None, None
    return reqs, pics

def chrome_log(out, name, r):
    try:
        return json.load(open(os.path.join(out, "chromium", f"{name}.{r}.requests.json")))
    except (OSError, ValueError):
        return None

def like_for_like(out, name, crows, gs):
    """Per site: corrected Chromium loads (per row), corrected Garlic loads (per round) and the
    counts of what only one browser waited for; None when the logs are missing."""
    if not out:
        return None
    rounds = sorted(gs["scripts.in.ms"].keys(), key=lambda k: int(k) if k.isdigit() else 0)
    g_logs = {r: garlic_logs(out, name, r) for r in rounds}
    g_logs = {r: v for r, v in g_logs.items() if v[0] is not None}
    c_logs = []
    for row in crows:
        c_logs.append((row, chrome_log(out, name, row.get("round", row.get("r", 0) + 1))))
    if not g_logs or not any(log for _, log in c_logs):
        return None
    g_urls = set()
    for reqs, _ in g_logs.values():
        g_urls |= set(reqs)
    c_before = set()
    c_loads, c_only = [], defaultdict(list)
    for row, log in c_logs:
        if not log or row.get("load") is None:
            continue
        load, dcl = row["load"], row.get("dcl") or 0
        waited = [e for e in log if e.get("start") is not None and e["start"] < load and e.get("kind") in LOAD_KINDS]
        c_before |= {norm(e["url"]) for e in waited}
        only = [e for e in waited if norm(e["url"]) not in g_urls]
        kinds = defaultdict(int)
        for e in only:
            kinds[KIND_SHORT.get(e["kind"], e["kind"])] += 1
        for k in ("img", "css", "js", "font", "frame", "media"):
            c_only[k].append(kinds.get(k, 0))
        if only:
            shared_end = max([e["end"] for e in waited if norm(e["url"]) in g_urls and e.get("end") is not None] + [dcl])
            c_loads.append(min(load, shared_end))
        else:
            c_loads.append(load)
    g_loads, g_only = [], []
    for r, (reqs, pics) in g_logs.items():
        s_in = gs["scripts.in.ms"].get(r)
        if s_in is None:
            continue
        raw = max(s_in, gs["pictures.in.ms"].get(r, 0))
        # A `data:` picture is no request in Chromium's log: it is waited for as the load event
        # would wait for it only when it was in by scripts.in.ms; one a script put in after that
        # (x.com's landing pictures) is Garlic's only, as a picture Chromium never asked for is.
        shared = {u for u in pics if u in c_before or (u.startswith("data:") and pics[u] <= s_in)}
        mine = [u for u in pics if u not in shared]
        g_only.append(len(mine))
        if mine:
            g_loads.append(max([s_in] + [t for u, t in pics.items() if u in shared]))
        else:
            g_loads.append(raw)
    return {"c_load": med(c_loads), "g_load": med(g_loads), "far": med(c_only["img"]),
            "c_only": {k: med(v) for k, v in c_only.items()}, "g_only": med(g_only)}

def main(cpath, gpath, spath, hpath="", xpath="", out=""):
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
            try:
                g[f[0]][f[2]][f[1]] = float(f[3])
            except ValueError:
                pass
    print(f"{'site':<14}{'C paint':>8}{'G paint':>8}{'ratio':>7}{'C load':>8}{'G load':>8}{'ratio':>7}"
          f"{'C quiet':>8}{'G done':>8}{'ratio':>7}{'strict':>7}  {'raw C/G load':>13}{'far':>5}{'C-only':>8}{'G-only':>7}{'miss C/G':>9}{'G cpu':>7}{'G RSS':>7}  note")
    means = {"paint": [], "load": [], "done": [], "strict": []}
    g_ms = {"paint": [], "load": [], "done": [], "cpu": []}
    fmt = lambda v: "-" if v is None else f"{v:.0f}"
    fr = lambda v: "-" if v is None else f"{v:.2f}x"
    ratio = lambda a, b: a / b if a and b else None
    summary = {"sites": {}}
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
        gp = med(gs["first.drawn.ms"].values()) or med(gs["first.contentful.ms"].values()) or med(gs["first.frame.ms"].values())
        if gs["first.frame.ms"] and not gs["first.drawn.ms"]:
            note.append("paint = first.frame")
        # The load pair per round; a page with no picture near the window has no pictures.in.ms.
        loads = [max(v, gs["pictures.in.ms"].get(r, 0)) for r, v in gs["scripts.in.ms"].items()]
        gl_raw = gl = med(loads)
        cl = cload
        lfl = like_for_like(out, n, rows, gs)
        far = c_only = g_only = None
        if lfl:
            cl = lfl["c_load"] if lfl["c_load"] is not None else cload
            gl = lfl["g_load"] if lfl["g_load"] is not None else gl_raw
            far, g_only = lfl["far"], lfl["g_only"]
            c_only = sum(v or 0 for v in lfl["c_only"].values())
        elif rows and loads:
            note.append("load raw")
        gd = med(gs["load.complete.ms"].values())
        if gd is None and gs["nav.total"]:
            gd = med(gs["nav.total"].values())
            note.append("done = nav.total")
        if gs["hops"]:
            note.append("G hops")
        if gs["js.stopped"]:
            note.append("G scripts stopped")
        rss = med(gs["peak.rss.mb"].values())
        cpu = med(gs["cpu.ms"].values())
        c_miss = med([(r.get("replay") or {}).get("misses") for r in rows if "replay" in r])
        g_miss = med(gs["replay.miss"].values())
        miss = "-" if c_miss is None and g_miss is None else f"{fmt(c_miss)}/{fmt(g_miss)}"
        c_near = med([(r.get("replay") or {}).get("near", 0) for r in rows if "replay" in r])
        g_near = med(gs["replay.near"].values())
        if c_near or g_near:
            note.append(f"near C/G {fmt(c_near)}/{fmt(g_near)}")
        rs = {"paint": ratio(gp, cfcp), "load": ratio(gl, cl), "done": ratio(gd, cquiet), "strict": ratio(gd, cload)}
        if ok:
            for k, v in rs.items():
                if v:
                    means[k].append(v)
        for k, v in (("paint", gp), ("load", gl), ("done", gd), ("cpu", cpu)):
            if v and ok:
                g_ms[k].append(v)
        raw = f"{fmt(cload)}/{fmt(gl_raw)}"
        print(f"{n:<14}{fmt(cfcp):>8}{fmt(gp):>8}{fr(rs['paint']):>7}{fmt(cl):>8}{fmt(gl):>8}{fr(rs['load']):>7}"
              f"{fmt(cquiet):>8}{fmt(gd):>8}{fr(rs['done']):>7}{fr(rs['strict']):>7}  {raw:>13}{fmt(far):>5}{fmt(c_only):>8}{fmt(g_only):>7}{miss:>9}{fmt(cpu):>7}{fmt(rss):>7}  {', '.join(note)}")
        summary["sites"][n] = {"ok": ok, "c_paint": cfcp, "g_paint": gp, "c_load": cl, "g_load": gl,
                               "c_load_raw": cload, "g_load_raw": gl_raw, "c_quiet": cquiet, "g_done": gd,
                               "far": far, "c_only": c_only, "g_only": g_only, "c_miss": c_miss, "g_miss": g_miss,
                               "c_near": c_near, "g_near": g_near,
                               "g_rss": rss, "g_cpu": cpu, "ratios": rs,
                               "g_script_run": med(gs["script.run"].values()), "g_script_parse": med(gs["script.parse"].values()),
                               "g_script_compile": med(gs["script.compile"].values()), "g_js_steps": med(gs["js.steps"].values())}
    gm = lambda xs: math.exp(sum(math.log(x) for x in xs) / len(xs)) if xs else None
    print(f"{'GEOMEAN':<14}{'':>16}{fr(gm(means['paint'])):>7}{'':>16}{fr(gm(means['load'])):>7}{'':>16}{fr(gm(means['done'])):>7}"
          f"{fr(gm(means['strict'])):>7}  ({' / '.join(str(len(means[k])) for k in ('paint', 'load', 'done', 'strict'))} sites with a valid reference)")
    # One line per run for a commit's log: the ratios, and Garlic's own geomean ms over the same
    # sites, which moves with Garlic alone.
    line = (f"loadbench: paint {fr(gm(means['paint']))} load {fr(gm(means['load']))} done {fr(gm(means['done']))} strict {fr(gm(means['strict']))}"
            f"; Garlic geomean ms paint {fmt(gm(g_ms['paint']))} load {fmt(gm(g_ms['load']))} done {fmt(gm(g_ms['done']))} cpu {fmt(gm(g_ms['cpu']))} ({len(g_ms['load'])} sites)")
    print(line)
    summary["geomean"] = {k: gm(v) for k, v in means.items()}
    summary["garlic_ms"] = {k: gm(v) for k, v in g_ms.items()}
    summary["line"] = line
    if out:
        with open(os.path.join(out, "summary.json"), "w") as f:
            json.dump(summary, f, indent=1)

if __name__ == "__main__":
    main(*sys.argv[1:7])
