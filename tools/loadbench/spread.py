#!/usr/bin/env python3
"""Run-to-run spread of several tools/loadbench.sh runs: spread.py OUT1 OUT2 ... (each a
LOADBENCH_OUT with summary.json). Per site and for the geomeans, each column's spread is
(max - min) / median over the runs, in %: under 5% on a column means a change of 5% there is
outside what repeating the run moves it by."""
import json, math, os, sys

def med(xs):
    xs = sorted(xs)
    n = len(xs)
    return xs[n // 2] if n % 2 else (xs[n // 2 - 1] + xs[n // 2]) / 2

def spread(xs):
    xs = [x for x in xs if x]
    if len(xs) < 2:
        return None
    return 100.0 * (max(xs) - min(xs)) / med(xs)

COLS = [("G cpu", lambda s: s.get("g_cpu")), ("G paint", lambda s: s["g_paint"]), ("G load", lambda s: s["g_load"]), ("G done", lambda s: s["g_done"]),
        ("C paint", lambda s: s["c_paint"]), ("C load", lambda s: s["c_load"]),
        ("paint x", lambda s: s["ratios"]["paint"]), ("load x", lambda s: s["ratios"]["load"]),
        ("strict x", lambda s: s["ratios"]["strict"])]

def main(outs):
    runs = [json.load(open(os.path.join(o, "summary.json"))) for o in outs]
    names = list(runs[0]["sites"])
    print(f"spread over {len(runs)} runs, (max - min) / median, %")
    print(f"{'site':<14}" + "".join(f"{c:>10}" for c, _ in COLS))
    fmt = lambda v: "-" if v is None else f"{v:.1f}"
    for n in names:
        vals = []
        for _, get in COLS:
            xs = []
            for r in runs:
                s = r["sites"].get(n)
                try:
                    xs.append(get(s) if s else None)
                except (KeyError, TypeError):
                    xs.append(None)
            vals.append(spread(xs))
        print(f"{n:<14}" + "".join(f"{fmt(v):>10}" for v in vals))
    # The geomeans again over the sites with a valid reference in every run, so a site that
    # changes status between runs does not move them.
    common = [n for n in names if all(r["sites"].get(n, {}).get("ok") for r in runs)]
    gm = lambda xs: math.exp(sum(math.log(x) for x in xs if x) / len([x for x in xs if x])) if any(xs) else None
    print(f"geomeans over the {len(common)} sites valid in every run:")
    for k in ("paint", "load", "done", "strict"):
        xs = [gm([r["sites"][n]["ratios"][k] for n in common]) for r in runs]
        print(f"  ratio {k:<7} {' '.join('-' if x is None else f'{x:.3f}' for x in xs)}  spread {fmt(spread(xs))}%")
    for k, key in (("paint", "g_paint"), ("load", "g_load"), ("done", "g_done"), ("cpu", "g_cpu")):
        xs = [gm([r["sites"][n].get(key) for n in common]) for r in runs]
        print(f"  Garlic ms {k:<5} {' '.join('-' if x is None else f'{x:.0f}' for x in xs)}  spread {fmt(spread(xs))}%")

if __name__ == "__main__":
    main(sys.argv[1:])
