#!/usr/bin/env python3
"""html5lib tree-construction tests against Garlic's parser, through DOMParser in a page.

  h5.py DAT_DIR GARLIC OUT_DIR > RESULTS     one line per test: `FILE.dat#N PASS|FAIL`

Document tests with scripting off only (no fragments, no #script-on): each .dat file becomes
one page that parses every test with DOMParser and prints the trees (`garlic --print`).
A test passes when the tree matches #document exactly, doctype line included."""
import glob, json, os, subprocess, sys

def parse_dat(p):
    tests, cur, key = [], None, None
    for line in open(p, encoding="utf8").read().split("\n"):
        if line == "#data":
            cur = {"data": [], "document": [], "frag": None, "script": None}
            tests.append(cur)
            key = "data"
        elif cur is not None and line in ("#errors", "#document", "#document-fragment", "#script-on", "#script-off", "#new-errors"):
            key = line[1:]
            if key in ("script-on", "script-off"):
                cur["script"] = key[7:]
        elif cur is not None:
            if key == "document-fragment":
                cur["frag"] = line
            elif key in ("data", "document"):
                cur[key].append(line)
    out = []
    for t in tests:
        doc = t["document"]
        while doc and doc[-1] == "":
            doc.pop()
        out.append({"data": "\n".join(t["data"]), "doc": "\n".join(doc), "frag": t["frag"], "script": t["script"]})
    return out

JS = r'''
function ser(doc){ var out=[];
 function walk(n,ind){ var c=n.childNodes; for (var i=0;i<c.length;i++){ var k=c[i]; var pad='| '+ind;
  if(k.nodeType===1){ var nm=k.localName||k.nodeName.toLowerCase(); var ns=k.namespaceURI||''; if(ns.indexOf('svg')>=0) nm='svg '+nm; else if(ns.indexOf('Math')>=0) nm='math '+nm; out.push(pad+'<'+nm+'>');
    var as=[]; var at=k.attributes; for(var j=0;j<at.length;j++) as.push(at[j].name+'="'+at[j].value+'"'); as.sort(); for(var j=0;j<as.length;j++) out.push(pad+'  '+as[j]);
    if(nm==='template' && k.content){ out.push(pad+'  content'); walk(k.content,ind+'    '); } else walk(k,ind+'  '); }
  else if(k.nodeType===3) out.push(pad+'"'+k.nodeValue+'"');
  else if(k.nodeType===8) out.push(pad+'<!-- '+k.nodeValue+' -->');
  else if(k.nodeType===10) out.push(pad+'<!DOCTYPE '+k.name+'>');
 } }
 walk(doc,''); return out.join('\n'); }
var res=[]; var p=new DOMParser();
for (var i=0;i<T.length;i++){ var r; try{ r=ser(p.parseFromString(T[i].data,'text/html')); }catch(e){ r='THREW '+e; } res.push(r); }
document.getElementById('o').textContent=JSON.stringify(res);
'''

def main(td, garlic, outdir):
    os.makedirs(outdir, exist_ok=True)
    fails = []
    total = nodoc_ok = 0
    nodoc = lambda t: "\n".join(l for l in (t or "").split("\n") if not l.startswith("| <!DOCTYPE"))
    for f in sorted(glob.glob(os.path.join(td, "*.dat"))):
        name = os.path.basename(f)
        ts = [t for t in parse_dat(f) if t["frag"] is None and t["script"] != "on"]
        if not ts:
            continue
        page = os.path.join(outdir, name + ".html")
        cases = json.dumps([{"data": t["data"]} for t in ts]).replace("</", "<\\/")
        open(page, "w", encoding="utf8").write("<!DOCTYPE html><pre id=o>NORESULT</pre><script>var T=" + cases + ";" + JS + "</script>")
        try:
            r = subprocess.run([garlic, "--print", "--width", "100000", page], capture_output=True, timeout=120)
            txt = r.stdout.decode("utf8", "replace").strip()
        except subprocess.TimeoutExpired:
            txt = ""
        try:
            got = json.loads(txt)
        except ValueError:
            got = None
        if got is None or len(got) != len(ts):
            print(f"h5: {name}: the page gave no result", file=sys.stderr)
            got = [None] * len(ts)
        for n, (t, g) in enumerate(zip(ts, got)):
            ok = g == t["doc"]
            total += 1
            nodoc_ok += g is not None and nodoc(g) == nodoc(t["doc"])
            print(f"{name}#{n} {'PASS' if ok else 'FAIL'}")
            if not ok:
                fails.append({"test": f"{name}#{n}", "data": t["data"], "want": t["doc"], "got": g})
    if total:
        print(f"h5: ignoring the doctype line {nodoc_ok}/{total} ({100.0 * nodoc_ok / total:.1f}%)", file=sys.stderr)
    json.dump(fails, open(os.path.join(outdir, "h5-fails.json"), "w"), indent=1)

if __name__ == "__main__":
    main(*sys.argv[1:4])
