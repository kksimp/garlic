#!/usr/bin/env python3
# serve.py DIR: serves the frozen pages in DIR on 127.0.0.1 (a free port, or PARITY_PORT) and prints
# the port on its first line. In a page, __PARITY_ORIGIN__ becomes this server's origin: freeze.js
# points the page's webfonts there, so both browsers load them same-origin (from file:// Chromium
# refuses a cross-origin font without CORS headers and falls back to another face).
import functools, http.server, os, sys

ROOT = os.path.abspath(sys.argv[1])
TYPES = {".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".otf": "font/otf"}


class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def guess_type(self, path):
        return TYPES.get(os.path.splitext(path)[1].lower()) or super().guess_type(path)

    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_GET(self):
        path = self.translate_path(self.path)
        if not path.endswith(".html") or not os.path.isfile(path):
            return super().do_GET()
        host = self.headers.get("Host") or f"127.0.0.1:{self.server.server_address[1]}"
        body = open(path, "rb").read().replace(b"__PARITY_ORIGIN__", f"http://{host}".encode())
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


srv = http.server.ThreadingHTTPServer(("127.0.0.1", int(os.environ.get("PARITY_PORT", "0"))),
                                      functools.partial(Handler, directory=ROOT))
print(srv.server_address[1], flush=True)
srv.serve_forever()
