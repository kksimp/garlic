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
// With DETAIL_DIR, NAME.ROUND.requests.json gets every request: start, end, kind, bytes, url.
const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const sites = fs.readFileSync(process.argv[2], 'utf8').trim().split('\n').map(l => l.trim().split(/\s+/));
  const rounds = +(process.argv[3] || 3);
  const detail = process.argv[4] || '';
  const headless = process.env.LOADBENCH_HEADLESS === '1';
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
      const ctx = await browser.newContext({ viewport: { width: 1000, height: 626 } });
      const page = await ctx.newPage();
      const row = { name, r };
      const reqs = new Map();
      let inflight = 0, last = 0, hops = -1, t0 = 0;
      const done = q => { const e = reqs.get(q); if (e && e.end === undefined) { e.end = Date.now() - t0; inflight--; last = Date.now(); } };
      page.on('request', q => {
        reqs.set(q, { start: Date.now() - t0, kind: q.resourceType(), url: q.url().slice(0, 300) }); inflight++; last = Date.now();
        // A document asked for by the page itself, not a redirect of the one before.
        if (q.isNavigationRequest() && q.frame() === page.mainFrame() && !q.redirectedFrom()) hops++;
      });
      page.on('requestfinished', done);
      page.on('requestfailed', q => { const e = reqs.get(q); if (e) e.failed = true; done(q); });
      try {
        t0 = Date.now();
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
      console.log(JSON.stringify(row));
      if (detail) fs.writeFileSync(`${detail}/${name}.${r + 1}.requests.json`, JSON.stringify([...reqs.values()]));
      await ctx.close();
      if (!shared) await browser.close();
    }
  }
  if (shared) await shared.close();
})();
