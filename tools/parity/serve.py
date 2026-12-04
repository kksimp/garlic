#!/usr/bin/env python3
# serve.py DIR: serves the frozen pages in DIR on 127.0.0.1 (a free port, or PARITY_PORT) and prints
# the port on its first line. In a page, __PARITY_ORIGIN__ becomes this server's origin: freeze.js
# points the page's webfonts there, so both browsers load them same-origin (from file:// Chromium
# refuses a cross-origin font without CORS headers and falls back to another face).
#
# The pictures and fonts a frozen page still names on the live site (the `src`, `poster` and
# `srcset` of picture elements and CSS `url()`, absolute or against the page's `<base>`) are served
# from DIR/ext/, fetched once: through the network they came seconds late or not at all
# (duckduckgo.com stalled 10 s on about a third of the fetches here), and the frozen rows changed
# from run to run with them (ddg's `look` 93 or 53). An HTTP error is kept as the answer; a
# network error, 429 or 5xx is asked again. PARITY_EXT=0 leaves the pages alone.
#
# serve.py --warm DIR fetches every one that DIR/ext/ lacks, 8 at a time, in at most three
# passes, and prints how many it has; run.sh --frozen runs it before serving.
import concurrent.futures, functools, hashlib, html, http.server, os, re, sys, time, urllib.error, urllib.parse, urllib.request

warm = len(sys.argv) > 2 and sys.argv[1] == "--warm"
ROOT = os.path.abspath(sys.argv[2] if warm else sys.argv[1])
EXT = os.path.join(ROOT, "ext")
ON = os.environ.get("PARITY_EXT", "1") != "0"
# An honest name for the fetcher (Wikimedia refuses Python's own with 403).
AGENT = "garlic-parity-cache/1 (frozen page assets; tools/parity/serve.py)"
TYPES = {".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".otf": "font/otf"}

TAG = re.compile(rb"""<(?:img|source|video|audio|input|image)\b[^>]*>""", re.I)
ATTR = re.compile(rb"""(\s(?:src|poster)=)(["'])([^"']+)\2""", re.I)
SRCSET = re.compile(rb"""(\ssrcset=)(["'])([^"']*)\2""", re.I)
CSSURL = re.compile(rb"""url\(\s*(&quot;|["']?)((?:(?!&quot;)[^"')\s])+)\1\s*\)""")
BASE = re.compile(rb"""<base\s[^>]*href=["']([^"']+)["']""", re.I)


def key(url):
    return hashlib.sha1(url.encode()).hexdigest()[:20]


def local(url, base, seen):
    """The address under /__ext__/ that stands for `url` (bytes, as the page has it), or `url`
    itself when it is not on the live site (data:, a fragment, this server's own files)."""
    u = html.unescape(url.decode("utf-8", "replace")).strip()
    if u.startswith(("data:", "blob:", "about:", "#", "__PARITY_ORIGIN__", "javascript:")):
        return url
    u = urllib.parse.urljoin(base, u) if base else u
    if not u.startswith(("http://", "https://")):
        return url
    k = key(u)
    seen[k] = u
    return b"__PARITY_ORIGIN__/__ext__/" + k.encode()


def srcset(value, one):
    """`value` (a `srcset`) with each candidate's URL through `one`: a URL runs to the next
    white space and loses trailing commas, as HTML's srcset parser reads it (a data: URL keeps
    its own commas); the descriptors run to a comma outside parentheses."""
    out, i, n = b"", 0, len(value)
    while i < n:
        j = i
        while j < n and (value[j:j + 1].isspace() or value[j:j + 1] == b","):
            j += 1
        out += value[i:j]
        k = j
        while k < n and not value[k:k + 1].isspace():
            k += 1
        url, tail = value[j:k], b""
        while url.endswith(b","):
            url, tail = url[:-1], tail + b","
        if url:
            out += one(url)
        out += tail
        i = k
        if tail:
            continue
        depth = 0
        while i < n and (value[i:i + 1] != b"," or depth > 0):
            depth += {b"(": 1, b")": -1}.get(value[i:i + 1], 0)
            out += value[i:i + 1]
            i += 1
    return out


def rewrite(body, seen):
    m = BASE.search(body)
    base = html.unescape(m.group(1).decode("utf-8", "replace")) if m else ""
    one = lambda u: local(u, base, seen)

    def tag(t):
        t = ATTR.sub(lambda m: m.group(1) + m.group(2) + one(m.group(3)) + m.group(2), t)
        return SRCSET.sub(lambda m: m.group(1) + m.group(2) + srcset(m.group(3), one) + m.group(2), t)

    body = TAG.sub(lambda m: tag(m.group(0)), body)
    return CSSURL.sub(lambda m: b"url(" + m.group(1) + one(m.group(2)) + m.group(1) + b")", body)


def note(seen):
    os.makedirs(EXT, exist_ok=True)
    for k, u in seen.items():
        p = os.path.join(EXT, k + ".url")
        if not os.path.exists(p):
            with open(p, "w") as f:
                f.write(u)


def fetch(k, tries=4):
    """DIR/ext/K's answer from the address in K.url; True once it is there. An HTTP error is an
    answer too (kept with its status, as a 404 font is a 404 every time); a network error, 429 or
    5xx is not."""
    body_p = os.path.join(EXT, k + ".body")
    if os.path.exists(body_p):
        return True
    try:
        url = open(os.path.join(EXT, k + ".url")).read()
    except OSError:
        return False
    for _ in range(tries):
        req = urllib.request.Request(url, headers={"User-Agent": AGENT, "Accept": "image/avif,image/webp,image/*,font/*,*/*;q=0.8"})
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                status, ctype, data = r.status, r.headers.get("Content-Type", ""), r.read()
        except urllib.error.HTTPError as e:
            status, ctype, data = e.code, e.headers.get("Content-Type", ""), e.read()
        except Exception:
            continue
        if status == 429 or status >= 500:
            time.sleep(2)   # busy, not an answer: wait and ask again
            continue
        with open(os.path.join(EXT, k + ".type"), "w") as f:
            f.write(f"{status} {ctype or 'application/octet-stream'}")
        with open(body_p + ".part", "wb") as f:
            f.write(data)
        os.replace(body_p + ".part", body_p)
        return True
    return False


if warm:
    seen = {}
    for name in sorted(os.listdir(ROOT)):
        if name.endswith(".html"):
            rewrite(open(os.path.join(ROOT, name), "rb").read(), seen)
    note(seen)
    ok = []
    for _ in range(3):   # a live site stalls now and then: ask again for what did not come
        with concurrent.futures.ThreadPoolExecutor(8) as pool:
            ok = list(pool.map(fetch, sorted(seen)))
        if all(ok):
            break
    bad = sum(1 for k in seen if os.path.exists(os.path.join(EXT, k + ".type")) and not open(os.path.join(EXT, k + ".type")).read().startswith("200"))
    print(f"serve.py: {sum(ok)} of {len(ok)} outside pictures and fonts kept in {EXT} ({bad} of them HTTP errors), {len(ok) - sum(ok)} unreachable")
    sys.exit(0)


class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def guess_type(self, path):
        return TYPES.get(os.path.splitext(path)[1].lower()) or super().guess_type(path)

    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def reply(self, status, ctype, body):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path.startswith("/__ext__/"):
            k = self.path[len("/__ext__/"):].split("?")[0]
            if not re.fullmatch(r"[0-9a-f]{20}", k) or not fetch(k, 1):
                return self.reply(404, "text/plain", b"not kept\n")
            status, ctype = open(os.path.join(EXT, k + ".type")).read().split(" ", 1)
            return self.reply(int(status), ctype, open(os.path.join(EXT, k + ".body"), "rb").read())
        path = self.translate_path(self.path)
        if not path.endswith(".html") or not os.path.isfile(path):
            return super().do_GET()
        host = self.headers.get("Host") or f"127.0.0.1:{self.server.server_address[1]}"
        body = open(path, "rb").read()
        if ON:
            seen = {}
            body = rewrite(body, seen)
            note(seen)
        body = body.replace(b"__PARITY_ORIGIN__", f"http://{host}".encode())
        self.reply(200, "text/html; charset=utf-8", body)


srv = http.server.ThreadingHTTPServer(("127.0.0.1", int(os.environ.get("PARITY_PORT", "0"))),
                                      functools.partial(Handler, directory=ROOT))
print(srv.server_address[1], flush=True)
srv.serve_forever()
