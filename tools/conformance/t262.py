#!/usr/bin/env python3
"""test262 against Garlic's JS engine (the standalone CLI, `js/main.ail` built: `gjs --run`).

  t262.py ROOT GJS [STRIDE] [WORKERS] > RESULTS   one line per test: `PATH PASS|FAIL<TAB>why`

ROOT has test/ and harness/. Every STRIDE-th test of the sorted list (4), test/staging left
out, run by WORKERS processes at once (3), 10 s and 20,000,000 steps each. A negative test
passes when it fails with the expected error name; an async one when it prints
Test262:AsyncTestComplete; the rest when the process exits 0."""
import concurrent.futures, os, re, subprocess, sys, tempfile

PRE = "var print = function(){ console.log.apply(console, arguments); };\n"

def main(root, gjs, stride=4, workers=3):
    stride, workers = int(stride), int(workers)
    hcache = {}
    def harness(n):
        if n not in hcache:
            hcache[n] = open(os.path.join(root, "harness", n), encoding="utf8").read()
        return hcache[n]
    tests = []
    for d, _, fs in os.walk(os.path.join(root, "test")):
        for f in fs:
            if f.endswith(".js") and "_FIXTURE" not in f:
                tests.append(os.path.join(d, f))
    tests.sort()
    tests = [t for t in tests if os.path.relpath(t, os.path.join(root, "test")).split(os.sep)[0] != "staging"][::stride]

    def run(p):
        src = open(p, encoding="utf8", errors="surrogateescape").read()
        m = re.search(r"/\*---(.*?)---\*/", src, re.S)
        meta = m.group(1) if m else ""
        flags = re.search(r"flags:\s*\[(.*?)\]", meta)
        flags = [x.strip() for x in flags.group(1).split(",")] if flags else []
        inc = re.search(r"includes:\s*\[(.*?)\]", meta, re.S)
        incs = [x.strip() for x in inc.group(1).split(",") if x.strip()] if inc else []
        if not inc:
            mi = re.search(r"includes:\s*\n((?:\s+-\s*\S+\n)+)", meta)
            if mi:
                incs = re.findall(r"-\s*(\S+)", mi.group(1))
        neg = re.search(r"negative:.*?type:\s*(\w+)", meta, re.S)
        rel = os.path.relpath(p, os.path.join(root, "test"))
        ext = ".mjs" if "module" in flags else ".js"
        if "raw" in flags:
            body = src
        else:
            try:
                hs = ["assert.js", "sta.js"] + (["doneprintHandle.js"] if "async" in flags else []) + incs
                body = PRE + "".join(harness(h) + "\n" for h in hs) + src
            except OSError as e:
                return rel, False, f"harness file missing: {e.filename}"
            if "onlyStrict" in flags:
                body = '"use strict";\n' + body
        with tempfile.NamedTemporaryFile("w", suffix=ext, delete=False, encoding="utf8", errors="surrogateescape") as t:
            t.write(body)
            tn = t.name
        try:
            r = subprocess.run([gjs, "--run", "--max-steps", "20000000", tn], capture_output=True, timeout=10)
            out, err, rc = r.stdout.decode("utf8", "replace"), r.stderr.decode("utf8", "replace"), r.returncode
        except subprocess.TimeoutExpired:
            out, err, rc = "", "TIMEOUT", -99
        finally:
            os.unlink(tn)
        if neg:
            ok = rc > 0 and neg.group(1) in (err + out)
        elif "async" in flags:
            ok = rc == 0 and "Test262:AsyncTestComplete" in out
        else:
            ok = rc == 0
        if rc < 0 and rc != -99:
            err = f"CRASH signal {-rc}"
        first = (err.strip().split("\n") or [""])[0][:160].replace("\t", " ")
        return rel, ok, first

    with concurrent.futures.ThreadPoolExecutor(workers) as ex:
        for rel, ok, first in ex.map(run, tests):
            print(f"{rel} {'PASS' if ok else 'FAIL'}\t{'' if ok else first}", flush=True)

if __name__ == "__main__":
    main(*sys.argv[1:5])
