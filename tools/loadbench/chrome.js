// Chromium's load timings for tools/loadbench.sh: node chrome.js SITES_FILE ROUNDS
// SITES_FILE has "name url" lines. Prints one JSON line per site and round: first paint (fcp),
// load event (load), the document's status, or err. Fresh context per round, 960 x 800.
const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const sites = fs.readFileSync(process.argv[2], 'utf8').trim().split('\n').map(l => l.trim().split(/\s+/));
  const rounds = +(process.argv[3] || 3);
  const browser = await chromium.launch();
  for (const [name, url] of sites) {
    for (let r = 0; r < rounds; r++) {
      const ctx = await browser.newContext({ viewport: { width: 960, height: 800 } });
      const page = await ctx.newPage();
      const row = { name, r };
      try {
        const resp = await page.goto(url, { waitUntil: 'load', timeout: +(process.env.LOADBENCH_TIMEOUT || 25) * 1000 });
        row.status = resp ? resp.status() : 0;
        Object.assign(row, await page.evaluate(() => {
          const n = performance.getEntriesByType('navigation')[0];
          const p = {}; for (const e of performance.getEntriesByType('paint')) p[e.name] = Math.round(e.startTime);
          return { fcp: p['first-contentful-paint'] ?? p['first-paint'], load: Math.round(n.loadEventEnd || n.loadEventStart),
                   requests: performance.getEntriesByType('resource').length + 1 };
        }));
      } catch (e) { row.err = String(e).split('\n')[0].slice(0, 120); }
      console.log(JSON.stringify(row));
      await ctx.close();
    }
  }
  await browser.close();
})();
