#!/usr/bin/env python3
"""timeline.py OUT NAME... : where each browser's load time goes, per site, from a
tools/loadbench.sh --replay run with LOADBENCH_THREADS=1 and LOADBENCH_TRACE=1 (the Garlic runs'
RUN.threads and output, Chromium's chromium/NAME.ROUND.trace.json and its rows). Medians of the
rounds. Both tracers cost their browser time, so these runs are for the breakdown, not the table.

Garlic: the load's end (the table's like-for-like load from summary.json, else the later of
scripts.in.ms and pictures.in.ms), when the answers of each
kind came (replay lines), the busiest thread's CPU before the load's end (the page's thread:
scripts, layout) and the other threads' (fetch lanes, decoding, GC), the gaps where the page's
thread did nothing, and the phase totals of --timings (whole run).
Chromium: its load (like for like, as the table), and the renderer main thread's own time before it by kind (script run,
compile, HTML parse, style, layout, paint, decode, GC, other), the rest of the load idle; and
off-main-thread compile and decode."""
import json, os, re, statistics, sys
from collections import defaultdict

PHASES = ["fetch.document", "html.parse", "fetch.sheets", "css.parse", "sheet.build", "fonts.ms", "fetch.modules",
          "fetch.ahead", "fetch.replies", "script.parse", "script.compile", "script.run", "layout.cells", "layout.pixels",
          "script.slices", "script.slice.max.ms"]
KIND = [("css", (".css",)), ("js", (".js", ".mjs")), ("img", (".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".avif", ".ico")),
        ("font", (".woff2", ".woff", ".ttf", ".otf"))]
C_KIND = {"EvaluateScript": "script", "FunctionCall": "script", "TimerFire": "script", "EventDispatch": "script",
          "v8.evaluateModule": "script", "RunMicrotasks": "script", "v8.run": "script", "FireAnimationFrame": "script",
          "v8.callFunction": "script", "XHRReadyStateChange": "script", "XHRLoad": "script",
          "v8.compile": "compile", "v8.compileModule": "compile", "V8.CompileCode": "compile", "v8.compileLazy": "compile",
          "V8.CompileLazy": "compile", "v8.produceCache": "compile", "v8.produceModuleCache": "compile", "v8.parseOnBackground": "compile",
          "V8.ParseFunction": "compile", "V8.ParseProgram": "compile",
          "ParseHTML": "html", "ParseAuthorStyleSheet": "style", "UpdateLayoutTree": "style", "RecalculateStyles": "style",
          "Layout": "layout", "UpdateLayerTree": "paint", "PrePaint": "paint", "Paint": "paint", "Layerize": "paint",
          "Commit": "paint", "CompositeLayers": "paint", "Decode Image": "decode", "ImageDecodeTask": "decode",
          "Decode LazyPixelRef": "decode", "MajorGC": "gc", "MinorGC": "gc", "V8.GCScavenger": "gc", "V8.GCFinalizeMC": "gc",
          "BlinkGC.AtomicPhase": "gc", "ThreadState::performIdleLazySweep": "gc"}
C_ORDER = ["script", "compile", "html", "style", "layout", "paint", "decode", "gc", "other"]

def med(xs):
    xs = [x for x in xs if x is not None]
    return statistics.median(xs) if xs else None

def kind(u):
    u = u.split("?")[0].lower()
    for k, ex in KIND:
        if u.endswith(ex):
            return k
    return "other"

def garlic(out, name, r, cut=None):
    try:
        text = open(f"{out}/runs/{name}.{r}.txt", errors="replace").read()
    except OSError:
        return None
    t = {}
    for m in re.finditer(r"^timings: (\S+) (\d+)", text, re.M):
        t[m.group(1)] = int(m.group(2))
    if "start.epoch.ms" not in t or "scripts.in.ms" not in t:
        return None
    s0 = t["start.epoch.ms"]
    raw = max(t["scripts.in.ms"], t.get("pictures.in.ms", 0))
    load = round(cut) if cut else raw
    arr = defaultdict(list)
    for m in re.finditer(r"replay: (\d{13}) \S+ \d+ \d+ (https?://\S+?)(?=replay:|timings:|\s|$)", text):
        if int(m.group(1)) - s0 <= load:
            arr[kind(m.group(2))].append(int(m.group(1)) - s0)
    busy, other, gaps = 0, 0, []
    try:
        rows = [tuple(map(int, l.split())) for l in open(f"{out}/runs/{name}.{r}.txt.threads") if len(l.split()) == 3]
    except OSError:
        rows = []
    if rows:
        per = defaultdict(list)
        for ms, tid, cpu in rows:
            per[tid].append((ms - s0, cpu))
        def before(series, at):
            first = series[0][1]
            got = [c for ms, c in series if ms <= at]
            return (got[-1] if got else first) - first
        main = max(per, key=lambda tid: before(per[tid], load))
        busy = before(per[main], load)
        other = sum(before(v, load) for tid, v in per.items() if tid != main)
        # Gaps of 100 ms or more before the load's end in which the page's thread gained no CPU.
        prev = 0
        for ms, cpu in per[main]:
            if ms > load:
                break
            if ms - prev >= 100:
                gaps.append((prev, ms))
            prev = ms
        if load - prev >= 100:
            gaps.append((prev, load))
    return {"t": t, "load": load, "raw": raw, "arr": arr, "busy": busy, "other": other, "gaps": gaps}

def chrome(out, name, row, cut=None):
    path = f"{out}/chromium/{name}.{row.get('round', 1)}.trace.json"
    try:
        tr = json.load(open(path))
    except (OSError, ValueError):
        return None
    ev = tr["traceEvents"] if isinstance(tr, dict) else tr
    names = {(e["pid"], e["tid"]): e["args"]["name"] for e in ev if e.get("ph") == "M" and e.get("name") == "thread_name"}
    t0 = min((e["ts"] for e in ev if e.get("name") == "ResourceSendRequest"), default=None)
    if t0 is None or row.get("load") is None:
        return None
    end = t0 + (cut or row["load"]) * 1000
    per = defaultdict(list)
    for e in ev:
        if e.get("ph") == "X" and "dur" in e and e["ts"] < end:
            per[(e["pid"], e["tid"])].append(e)
    main_k = defaultdict(float)
    off_k = defaultdict(float)
    for key, es in per.items():
        is_main = names.get(key, "") == "CrRendererMain"
        es.sort(key=lambda e: (e["ts"], -e["dur"]))
        stack = []
        selfs = []
        for e in es:
            s, d = e["ts"], min(e["dur"], end - e["ts"])
            while stack and stack[-1][0] + stack[-1][1] <= s:
                stack.pop()
            if stack:
                selfs[stack[-1][2]][1] -= min(d, stack[-1][0] + stack[-1][1] - s)
            # The kind of the nearest named ancestor when this event names none.
            k = C_KIND.get(e["name"]) or (selfs[stack[-1][2]][2] if stack else "other")
            selfs.append([e, d, k])
            stack.append((s, d, len(selfs) - 1))
        for e, d, k in selfs:
            if is_main:
                main_k[k] += max(d, 0) / 1000
            elif k in ("compile", "decode", "script"):
                off_k[k] += max(d, 0) / 1000
    return {"load": cut or row["load"], "main": main_k, "off": off_k}

def main():
    out, names = sys.argv[1], sys.argv[2:]
    rows = defaultdict(list)
    for l in open(f"{out}/chromium.jsonl"):
        try:
            r = json.loads(l)
            rows[r["name"]].append(r)
        except (ValueError, KeyError):
            pass
    try:
        summary = json.load(open(f"{out}/summary.json"))["sites"]
    except (OSError, ValueError, KeyError):
        summary = {}
    for n in names:
        print(f"== {n}")
        # The table's like-for-like loads (summary.json) when there: what each load event waits for.
        site = summary.get(n, {})
        gs = [g for g in (garlic(out, n, r, site.get("g_load")) for r in (1, 2, 3, 4, 5)) if g]
        if gs:
            load = med([g["load"] for g in gs])
            busy, other = med([g["busy"] for g in gs]), med([g["other"] for g in gs])
            print(f"  Garlic load {load:.0f} ms (raw {med([g['raw'] for g in gs]):.0f}): page thread CPU {busy:.0f}, idle {load - busy:.0f}; other threads {other:.0f}"
                  f" (scripts.in {med([g['t']['scripts.in.ms'] for g in gs]):.0f}, pictures.in {med([g['t'].get('pictures.in.ms') for g in gs]) or 0:.0f},"
                  f" first.frame {med([g['t'].get('first.frame.ms') for g in gs]) or 0:.0f})")
            ks = sorted({k for g in gs for k in g["arr"]})
            print("  answers before the load's end (count, last ms):  " + "  ".join(
                f"{k} {med([len(g['arr'].get(k, [])) for g in gs]):.0f}/{med([max(g['arr'][k]) for g in gs if g['arr'].get(k)]):.0f}" for k in ks))
            g = sorted(gs, key=lambda g: g["load"])[len(gs) // 2]
            print("  page thread idle gaps >= 100 ms (median round): " + ", ".join(f"{a}-{b}" for a, b in g["gaps"]))
            print("  phases (whole run): " + "  ".join(f"{p} {med([g['t'].get(p) for g in gs]):.0f}" for p in PHASES if med([g['t'].get(p) for g in gs]) is not None))
        cs = [c for c in (chrome(out, n, r, site.get("c_load")) for r in rows.get(n, [])) if c]
        if cs:
            load = med([c["load"] for c in cs])
            main_k = {k: med([c["main"].get(k, 0) for c in cs]) for k in C_ORDER}
            busy = sum(main_k.values())
            print(f"  Chromium load {load:.0f} ms: main thread {busy:.0f}, idle {load - busy:.0f}: " +
                  "  ".join(f"{k} {v:.0f}" for k, v in main_k.items()))
            print("  Chromium off main thread before load: " + "  ".join(f"{k} {med([c['off'].get(k, 0) for c in cs]):.0f}" for k in ("compile", "decode", "script")))

if __name__ == "__main__":
    main()
