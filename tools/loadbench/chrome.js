// Chromium's load timings for tools/loadbench.sh: node chrome.js SITES_FILE ROUNDS [DETAIL_DIR]
// SITES_FILE has "name url" lines. Prints one JSON line per site and round, all in ms from the
// moment the address was asked for:
//   fcp      first-contentful-paint (else first-paint)
//   dcl      DOMContentLoaded's end
//   load     the load event's end: the document's sheets, scripts (the ones scripts inserted
//            before it too), frames and pictures that are not `loading=lazy` and far away
//   quiet    the last request's end before the network was idle for 500 ms after `load` (at most
//            LOADBENCH_QUIET s, 10; absent when it never went idle): what Garlic's
//            `load.complete.ms` is nearest to, since that waits for what the scripts fetch
//   status   the last document's status; hops: main-frame documents past the first (a page that
//            navigates itself restarts Chromium's clocks, so every time has the offset of the
//            last document added and is still from the ask)
//   title, words (the page's visible words: a check page has few)
//   requests, bytes (transfer sizes, 0 where a cross-origin entry hides them), and what was
//   asked for before `load` by kind (before: {img, script, css, font, fetch, other})
// The browser is started for each round (a cold process, as Garlic's is; the clock starts at
// the navigation in both), or once for all with LOADBENCH_WARM=1 (a fresh context per round:
// Chromium at its best, against a cold Garlic), at Garlic's page area, 1000 x 626, and headful unless
// LOADBENCH_HEADLESS=1 (headless Chromium says "HeadlessChrome" and gets bot walls;
// loadbench.sh runs this under xvfb-run). The user agent is not changed.
// With DETAIL_DIR, NAME.ROUND.requests.json gets every request: start, end, kind, method, url;
// with LOADBENCH_TRACE=1 too, NAME.ROUND.trace.json is Chromium's trace of the run.
// Recorded network (tools/loadbench.sh --replay): with LOADBENCH_REPLAY=DIR every request is
// answered from DIR/NAME/net/ (Garlic's GARLIC_RECORD format, images/replay.ail: by the SHA-256
// of "METHOD URL\nBODY", else of "METHOD URL\n", else the first of the address's shape: `near`,
// below) after LOADBENCH_DELAY ms (0) plus its bytes at
// LOADBENCH_MBPS megabits a second (none when 0), as GARLIC_REPLAY_DELAY and GARLIC_REPLAY_MBPS
// do for Garlic; one never recorded fails as a refused connection, WebSockets and service
// workers are refused, and the page clock starts at DIR/NAME/clock.txt and Math.random is seeded
// (Garlic's replay does both), so the page asks for what it asked for when recorded. Each row
// gets replay: {hits, misses, near, missed: the first 40 misses}. With LOADBENCH_RECORD=DIR the answers DIR/NAME/net/ has already
// (Garlic's recording, made first) are given at once, and what it lacks goes to the network
// and is added (the first answer kept). Both run headless.
const { chromium } = require('playwright');
const fs = require('fs');
const crypto = require('crypto');
const zlib = require('zlib');
// A recorded body as sent (Garlic keeps the bytes before decoding), decoded here.
function decoded(body, enc) {
  const tries = { br: zlib.brotliDecompressSync, gzip: zlib.gunzipSync, 'x-gzip': zlib.gunzipSync, deflate: zlib.inflateSync, zstd: zlib.zstdDecompressSync };
  let out = body;
  for (const e of enc.split(',').map(s => s.trim().toLowerCase()).filter(e => e && e !== 'identity').reverse()) {
    const f = tries[e] || null;
    if (!f) return body;
    try { out = f(out); } catch (err) {
      if (e === 'deflate') { try { out = zlib.inflateRawSync(out); continue; } catch (err2) {} }
      return body;
    }
  }
  return out;
}
const keyOf = (method, url, body) => crypto.createHash('sha256').update(`${method} ${url}\n${body}`).digest('hex');
// The address with each run of ASCII letters and digits that holds a digit made '#' (beacons
// carry times, random numbers and fresh ids): images/replay.ail's url_shape, the same rule.
const urlShape = url => url.replace(/[A-Za-z0-9]+/g, run => /[0-9]/.test(run) ? '#' : run);
// The first recorded request (by file name) of the method and the address's shape, as
// images/replay.ail's near_key: only when nothing else matched. Per recording, read once.
const shapes = new Map();
function nearKey(dir, method, url) {
  if (!shapes.has(dir)) {
    const m = new Map();
    let names = [];
    try { names = fs.readdirSync(`${dir}/net`).filter(n => n.endsWith('.meta')).sort(); } catch (e) {}
    for (const n of names) {
      const head = fs.readFileSync(`${dir}/net/${n}`, 'utf8').split('\n')[0];
      const at = head.indexOf(' ');
      if (at < 0) continue;
      const k = `${head.slice(0, at)} ${urlShape(head.slice(at + 1))}`;
      if (!m.has(k)) m.set(k, n.slice(0, -5));
    }
    shapes.set(dir, m);
  }
  return shapes.get(dir).get(`${method} ${urlShape(url)}`) || null;
}
// The recorded answer to a request: {status, headers, body} or {error}, else null; by shape
// (`near`) only when replaying, so a recording still keeps what it lacks.
function recorded(dir, method, url, post, byShape) {
  // The site's own address may be recorded with or without the slash of an empty path.
  const alt = /^https?:\/\/[^/]+\/$/.test(url) ? url.slice(0, -1) : url;
  let key = keyOf(method, url, post || '');
  if (!fs.existsSync(`${dir}/net/${key}.meta`)) key = keyOf(method, url, '');
  if (!fs.existsSync(`${dir}/net/${key}.meta`)) key = keyOf(method, alt, '');
  let near = false;
  if (byShape && !fs.existsSync(`${dir}/net/${key}.meta`)) {
    const k = nearKey(dir, method, url);
    if (k) { key = k; near = true; }
  }
  let meta;
  try { meta = fs.readFileSync(`${dir}/net/${key}.meta`, 'utf8'); } catch (e) { return null; }
  const headers = {};
  let status = 0, enc = '';
  for (const line of meta.split('\n')) {
    if (line.startsWith('status ')) status = +line.slice(7);
    else if (line.startsWith('error ')) return { error: line.slice(6), near };
    else if (line.startsWith('h ')) {
      const at = line.indexOf(': ', 2);
      if (at < 0) continue;
      const name = line.slice(2, at).toLowerCase(), v = line.slice(at + 2);
      // The body is handed over decoded, and its length is the body's.
      if (name === 'content-encoding') { enc = v; continue; }
      if (name === 'content-length' || name === 'transfer-encoding') continue;
      // Repeated headers as one, Set-Cookie a line each (Playwright's form).
      headers[name] = name in headers ? `${headers[name]}${name === 'set-cookie' ? '\n' : ', '}${v}` : v;
    }
  }
  let body = Buffer.alloc(0);
  try { body = fs.readFileSync(`${dir}/net/${key}.body`); } catch (e) {}
  return { status, headers, body: enc ? decoded(body, enc) : body, sent: body.length, near };
}
// Keeps what Chromium got for a request the recording lacked, under both keys, unless kept.
async function keep(dir, req, resp) {
  const method = req.method(), url = req.url(), post = req.postData() || '';
  const meta = [`${method} ${url}`, `status ${resp.status()}`];
  // Chromium hands over the body decoded: kept without its encoding, as Garlic then reads it.
  for (const h of await resp.headersArray()) {
    const n = h.name.toLowerCase();
    if (n !== 'content-encoding' && n !== 'content-length' && n !== 'transfer-encoding') meta.push(`h ${n}: ${h.value}`);
  }
  let body = Buffer.alloc(0);
  try { body = await Promise.race([resp.body(), new Promise((_, no) => setTimeout(() => no(new Error('slow')), 8000))]); } catch (e) { return; }
  fs.mkdirSync(`${dir}/net`, { recursive: true });
  for (const key of [keyOf(method, url, post), keyOf(method, url, '')]) {
    if (fs.existsSync(`${dir}/net/${key}.meta`)) continue;
    fs.writeFileSync(`${dir}/net/${key}.body`, body);
    fs.writeFileSync(`${dir}/net/${key}.meta`, meta.join('\n'));
  }
}
// The page clock of a recording and a seeded Math.random, before any script of the page.
const fixedClock = t0 => `(() => {
  const R = Date, off = ${t0} - R.now();
  function D(...a) { if (!new.target) return new R(R.now() + off).toString(); return a.length ? new R(...a) : new R(R.now() + off); }
  D.prototype = R.prototype; D.now = () => R.now() + off; D.UTC = R.UTC; D.parse = R.parse;
  Object.defineProperty(R.prototype, 'constructor', { value: D, writable: true, configurable: true });
  globalThis.Date = D;
  let s = 0x2545f491;
  Math.random = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
})();`;
(async () => {
  const sites = fs.readFileSync(process.argv[2], 'utf8').trim().split('\n').map(l => l.trim().split(/\s+/));
  const rounds = +(process.argv[3] || 3);
  const detail = process.argv[4] || '';
  const replayDir = process.env.LOADBENCH_REPLAY || '';
  const recordDir = process.env.LOADBENCH_RECORD || '';
  const delay = +(process.env.LOADBENCH_DELAY || 0), mbps = +(process.env.LOADBENCH_MBPS || 0);
  const headless = process.env.LOADBENCH_HEADLESS === '1' || !!replayDir || !!recordDir;
  const cap = +(process.env.LOADBENCH_TIMEOUT || 25) * 1000;
  const quietCap = +(process.env.LOADBENCH_QUIET || 10) * 1000;
  const warm = process.env.LOADBENCH_WARM === '1';
  const launch = () => chromium.launch({ headless, args: headless ? [] : ['--hide-scrollbars'] });
  let shared = null;
  if (warm) {
    // One browser for every round, used once before the first: its processes and its path to
    // the network are up, and each round still has a fresh context (no cache, no connections).
    shared = await launch();
    const c = await shared.newContext();
    try { await (await c.newPage()).goto('https://example.com', { timeout: cap }); } catch (e) {}
    await c.close();
  }
  for (const [name, url] of sites) {
    for (let r = 0; r < rounds; r++) {
      const browser = shared || await launch();
      const recDir = replayDir ? `${replayDir}/${name}` : recordDir ? `${recordDir}/${name}` : '';
      const ctx = await browser.newContext({ viewport: { width: 1000, height: 626 }, serviceWorkers: recDir ? 'block' : 'allow' });
      // LOADBENCH_ROUND names a single round run on its own (tools/loadbench.sh).
      const row = { name, r, round: +(process.env.LOADBENCH_ROUND || r + 1) };
      const keeping = [];
      if (recDir) {
        const stats = { hits: 0, misses: 0, kept: 0 };
        row.replay = stats;
        let clock = 0;
        try { clock = +fs.readFileSync(`${recDir}/clock.txt`, 'utf8').trim(); } catch (e) {}
        if (clock > 0) await ctx.addInitScript(fixedClock(clock));
        await ctx.routeWebSocket(/.*/, ws => ws.close());
        await ctx.route('**/*', async route => {
          const q = route.request();
          const got = recorded(recDir, q.method(), q.url(), q.postData(), !!replayDir);
          if (!got) {
            stats.misses++;
            // The first misses by name, to see what the recording lacks.
            if ((stats.missed = stats.missed || []).length < 40) stats.missed.push(`${q.method()} ${q.url().slice(0, 200)}`);
            if (replayDir) return route.abort('connectionrefused');
            return route.continue();
          }
          stats.hits++;
          if (got.near) stats.near = (stats.near || 0) + 1;
          if (replayDir) {
            // The bytes as recorded, as Garlic's replay counts them.
            const wait = delay + (mbps > 0 && got.sent ? Math.floor(got.sent / (mbps * 125)) : 0);
            if (wait > 0) await new Promise(f => setTimeout(f, wait));
          }
          if (got.error) return route.abort('failed');
          try { await route.fulfill({ status: got.status, headers: got.headers, body: got.body }); } catch (e) {
            stats.bad = (stats.bad || 0) + 1;
            try { await route.abort('failed'); } catch (e2) {}
          }
        });
        if (recordDir) ctx.on('response', resp => {
          const q = resp.request();
          if (recorded(recDir, q.method(), q.url(), q.postData())) return;
          keeping.push(keep(recDir, q, resp).then(() => stats.kept++, () => {}));
        });
      }
      const page = await ctx.newPage();
      const reqs = new Map();
      let inflight = 0, last = 0, hops = -1, t0 = 0;
      const done = q => { const e = reqs.get(q); if (e && e.end === undefined) { e.end = Date.now() - t0; inflight--; last = Date.now(); } };
      page.on('request', q => {
        reqs.set(q, { start: Date.now() - t0, kind: q.resourceType(), method: q.method(), url: q.url().slice(0, 2000) }); inflight++; last = Date.now();
        // A document asked for by the page itself, not a redirect of the one before.
        if (q.isNavigationRequest() && q.frame() === page.mainFrame() && !q.redirectedFrom()) hops++;
      });
      page.on('requestfinished', done);
      page.on('requestfailed', q => { const e = reqs.get(q); if (e) e.failed = true; done(q); });
      // LOADBENCH_TRACE=1 (with DETAIL_DIR): Chromium's own trace of the run, for
      // tools/loadbench/timeline.py (it costs Chromium time: not for the table's numbers).
      const tracing = process.env.LOADBENCH_TRACE === '1' && detail;
      if (tracing) await browser.startTracing(page, { path: `${detail}/${name}.${row.round}.trace.json`,
        categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'v8', 'blink', 'loading', 'netlog', 'toplevel'] });
      try {
        t0 = Date.now();
        row.t0 = t0;
        const resp = await page.goto(url, { waitUntil: 'load', timeout: cap });
        row.status = resp ? resp.status() : 0;
        let idle = false;
        // Quiet after load; a page that navigated itself meanwhile (a check page) is waited
        // for again, so the times are the last document's.
        for (let seen = -1; seen !== hops;) {
          seen = hops;
          try { await page.waitForLoadState('load', { timeout: cap }); } catch (e) {}
          const tLoad = Date.now();
          while (Date.now() - tLoad < quietCap && !(inflight <= 0 && Date.now() - last >= 500)) await page.waitForTimeout(50);
          idle = inflight <= 0 && Date.now() - last >= 500;
        }
        const m = await page.evaluate(() => {
          const n = performance.getEntriesByType('navigation')[0];
          const p = {}; for (const e of performance.getEntriesByType('paint')) p[e.name] = e.startTime;
          const res = performance.getEntriesByType('resource');
          const loadAt = n.loadEventEnd || n.loadEventStart;
          const before = {};
          for (const e of res) if (e.startTime < loadAt) {
            const k = { img: 'img', image: 'img', script: 'script', link: 'css', css: 'font', fetch: 'fetch', xmlhttprequest: 'fetch' }[e.initiatorType] || 'other';
            before[k] = (before[k] || 0) + 1;
          }
          return { title: document.title.slice(0, 60), words: (document.body ? document.body.innerText : '').split(/\s+/).filter(Boolean).length,
                   origin: performance.timeOrigin, fcp: p['first-contentful-paint'] ?? p['first-paint'], dcl: n.domContentLoadedEventEnd,
                   load: loadAt, status: n.responseStatus, requests: res.length + 1, before,
                   bytes: res.reduce((a, e) => a + (e.transferSize || 0), n.transferSize || 0) };
        });
        // A page that navigated itself (a check page, a script redirect) has clocks that began
        // at its last document: count from the ask.
        row.hops = Math.max(hops, 0);
        const off = row.hops > 0 ? Math.max(0, m.origin - t0) : 0;
        for (const k of ['fcp', 'dcl', 'load']) if (m[k] != null) row[k] = Math.round(m[k] + off);
        if (m.status) row.status = m.status;
        row.title = m.title; row.words = m.words;
        row.requests = m.requests; row.bytes = m.bytes; row.before = m.before;
        if (idle) row.quiet = Math.max(Math.round(last - t0), row.load || 0);
      } catch (e) { row.err = String(e).split('\n')[0].slice(0, 120); }
      if (tracing) { try { await browser.stopTracing(); } catch (e) {} }
      // A body that never ends (a stream) is not kept.
      await Promise.race([Promise.all(keeping), new Promise(f => setTimeout(f, 10000))]);
      console.log(JSON.stringify(row));
      if (detail) fs.writeFileSync(`${detail}/${name}.${row.round}.requests.json`, JSON.stringify([...reqs.values()]));
      await ctx.close();
      if (!shared) await browser.close();
    }
  }
  if (shared) await shared.close();
})();
