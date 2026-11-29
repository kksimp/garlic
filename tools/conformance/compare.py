#!/usr/bin/env python3
"""Compares a conformance run with its recorded baseline and prints only what changed.

  compare.py SUITE RESULTS BASELINE [--update]

RESULTS lines are `ID PASS|FAIL[<TAB>detail]`. For h5 and t262 the baseline lists the IDs that
fail (the expected failures); for wpt it lists `PATH PASSED_SUBTESTS` per file. Prints the
suite's rate, then each regression (a test that passed and fails, or a WPT file with fewer
passing subtests) and each new pass; exits 1 when there is a regression. --update rewrites
the baseline from RESULTS instead."""
import re, sys

def read_results(path):
    out = {}
    for line in open(path, encoding="utf8", errors="replace"):
        line = line.rstrip("\n")
        if not line or line.startswith("#"):
            continue
        head, _, detail = line.partition("\t")
        f = head.rsplit(" ", 1)
        if len(f) == 2 and f[1] in ("PASS", "FAIL"):
            out[f[0]] = (f[1] == "PASS", detail)
    return out

def subtests(detail):
    m = re.search(r"pass=(\d+)", detail)
    return int(m.group(1)) if m else 0

def main(suite, rpath, bpath, update=False):
    res = read_results(rpath)
    if not res:
        print(f"{suite}: no results in {rpath}")
        return 1
    if suite == "wpt":
        now = {k: subtests(d) for k, (_, d) in res.items()}
        total = sum(now.values()) + sum(int(m.group(1)) for _, d in res.values() for m in [re.search(r"fail=(\d+)", d)] if m)
        files_ok = sum(1 for ok, _ in res.values() if ok)
        print(f"wpt: {files_ok}/{len(res)} files fully pass, subtests {sum(now.values())}/{total}")
        if update:
            with open(bpath, "w") as o:
                o.write("# WPT files (tools/conformance/wpt.txt) and how many of their subtests pass.\n")
                for k in sorted(now):
                    o.write(f"{k} {now[k]}\n")
            return 0
        base = {}
        for line in open(bpath):
            f = line.split()
            if len(f) == 2 and not line.startswith("#"):
                base[f[0]] = int(f[1])
        bad = 0
        for k in sorted(now):
            was = base.get(k)
            if was is None:
                print(f"  new file   {k}: {now[k]} subtests pass")
            elif now[k] < was:
                print(f"  REGRESSION {k}: {was} -> {now[k]} subtests pass ({res[k][1]})")
                bad += 1
            elif now[k] > was:
                print(f"  better     {k}: {was} -> {now[k]} subtests pass")
        return 1 if bad else 0
    passed = sum(1 for ok, _ in res.values() if ok)
    print(f"{suite}: {passed}/{len(res)} pass ({100.0 * passed / len(res):.1f}%)")
    if update:
        with open(bpath, "w") as o:
            o.write(f"# {suite}: the tests that fail (expected failures), one per line.\n")
            for k in sorted(k for k, (ok, _) in res.items() if not ok):
                o.write(k + "\n")
        return 0
    expected = {l.strip() for l in open(bpath) if l.strip() and not l.startswith("#")}
    bad = 0
    for k in sorted(res):
        ok, detail = res[k]
        if not ok and k not in expected:
            print(f"  REGRESSION {k}  {detail}".rstrip())
            bad += 1
        elif ok and k in expected:
            print(f"  new pass   {k}")
    gone = len([k for k in expected if k not in res])
    if gone:
        print(f"  ({gone} expected failures were not run)")
    return 1 if bad else 0

if __name__ == "__main__":
    a = [x for x in sys.argv[1:] if x != "--update"]
    sys.exit(main(a[0], a[1], a[2], "--update" in sys.argv))
