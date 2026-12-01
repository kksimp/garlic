// Reference capture: node chromium.js NAME URL OUTDIR [WIDTH HEIGHT]
// Writes OUTDIR/NAME.chromium.json (words, images, boxes in page coordinates, statuses) and
// OUTDIR/NAME.chromium.png (the first viewport).
// Environment:
//   PARITY_ENGINE=firefox   capture with Playwright's Firefox instead (the calibration row); writes
//                           NAME.firefox.{json,png}; PARITY_FF_PROFILE is a profile that trusts the proxy CA
//   PARITY_HEADLESS=1       headless (by default the browser runs headful: run.sh starts it under xvfb-run;
//                           headless Chromium says "HeadlessChrome" and gets bot walls on several sites)
//   PARITY_SO_WAIT          when the first answer is not 200 and the page navigates by itself (a JS check
//                           such as stackoverflow's), wait up to 20 s for the page's own redirect to a 200.
//                           On by default (approved by the designer, 2026-11-30); PARITY_SO_WAIT=0 records
//                           the first answer and stops. No interaction and no UA change either way.
//   PARITY_SCHEME           light (default) or dark; PARITY_MAX_Y (6000) the deepest word or box kept.
// No user-agent change and no flag that hides automation (navigator.webdriver stays true).
const pw = require('playwright');
const fs = require('fs');
const [name, url, out, w = '1280', h = '800'] = process.argv.slice(2);
// xvfb-run swallows this process's standard error: failures go to OUTDIR/errors.log.
const fail = (e) => { try { fs.appendFileSync(`${out}/errors.log`, `capture: ${name}: ${String(e).split('\n')[0]}\n`); } catch (e2) {} process.exit(1); };
process.on('unhandledRejection', fail);
process.on('uncaughtException', fail);
(async () => {
  const eng = process.env.PARITY_ENGINE || 'chromium';
  const headful = process.env.PARITY_HEADLESS !== '1' && !!process.env.DISPLAY;
  const opts = { viewport: { width: +w, height: +h }, colorScheme: process.env.PARITY_SCHEME || 'light', deviceScaleFactor: 1, locale: 'en-US', timezoneId: 'UTC' };
  let browser = null, ctx;
  if (eng === 'firefox') ctx = await pw.firefox.launchPersistentContext(process.env.PARITY_FF_PROFILE, { ...opts, headless: !headful });
  else {
    // --hide-scrollbars: a headful window otherwise lays out 1265 px wide (the scrollbar's 15 px).
    browser = await pw.chromium.launch({ headless: !headful, args: headful ? ['--hide-scrollbars'] : [] });
    ctx = await browser.newContext(opts);
  }
  const page = await ctx.newPage();
  let status = 0; const statuses = [];
  page.on('response', (r) => { try { if (r.frame() === page.mainFrame() && r.request().isNavigationRequest()) statuses.push(r.status()); } catch (e) {} });
  try {
    const r = await page.goto(url, { waitUntil: 'load', timeout: 45000 });
    status = r ? r.status() : 0;
  } catch (e) {
    // xvfb-run swallows this process's standard error: the log goes to OUTDIR/errors.log.
    fs.appendFileSync(`${out}/errors.log`, `${eng}: ${name}: ${String(e).split('\n')[0]}\n`);
    // a load that timed out still answered: its status is the last navigation's
    if (statuses.length) status = statuses[statuses.length - 1];
  }
  const wall = status !== 200 && status !== 304 && !/^file:/.test(url);
  if (wall && process.env.PARITY_SO_WAIT === '0') {
    // Not the page (a bot check or an error): record the answer and stop here, before the page's
    // own script can pass the check; the row prints "status N" and is left out of the mean.
    fs.writeFileSync(`${out}/${name}.${eng === 'firefox' ? 'firefox' : 'chromium'}.json`, JSON.stringify({
      words: [], imgs: [], boxes: [], height: 0, status, statuses: statuses.slice(), final_status: status, url,
      final_url: page.url(), engine: eng + (headful ? '-headful' : '-headless'), captured_at: new Date().toISOString(),
      note: 'first answer not 200; PARITY_SO_WAIT=0 stopped before for the page\'s own redirect' }));
    if (browser) await browser.close(); else await ctx.close();
    return;
  }
  if (wall) {
    for (let k = 0; k < 20; k++) {
      await page.waitForTimeout(1000);
      if (statuses.length && statuses[statuses.length - 1] === 200) break;
    }
  }
  // Settle: network idle (at most 8 s), web fonts ready, then 1 s.
  try { await page.waitForLoadState('networkidle', { timeout: 8000 }); } catch (e) {}
  try { await page.evaluate(() => document.fonts.ready.then(() => 1)); } catch (e) {}
  // Then the animations that end (at most 5 s): apple's ribbon turns from blue to grey 1.6 to
  // 2.4 s after it starts, so a load served from 127.0.0.1 was taken blue and a live one grey.
  try {
    await page.evaluate(() => Promise.race([
      Promise.all(document.getAnimations().filter(a => isFinite(a.effect?.getComputedTiming().endTime))
        .map(a => a.finished.catch(() => 0))),
      new Promise(r => setTimeout(r, 5000))]));
  } catch (e) {}
  await page.waitForTimeout(1000);
  const grab = () => page.evaluate((maxY) => {
    const words = [], imgs = [], boxes = [];
    const pathOf = new Map();
    const up = (e) => e.parentElement || (e.parentNode && e.parentNode.host) || null;
    // checkVisibility(): false under a content-visibility: hidden ancestor too (a closed
    // <details>' content), which Chromium lays out and gives a rectangle but never paints;
    // also false for display: contents, which has no box of its own and is not hidden.
    const skipped = (el, s) => s.display !== 'contents' && el.checkVisibility && !el.checkVisibility();
    const vis = (el) => {
      if (skipped(el, getComputedStyle(el))) return false;
      for (let e = el; e && e.nodeType === 1; e = up(e)) {
        const s = getComputedStyle(e);
        if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity === 0) return false;
      }
      return true;
    };
    // The rectangle an element's content can show in: the overflow clips of the ancestors that
    // contain it. Overflow on <body> belongs to the viewport when <html> has none (CSS Overflow 3
    // §3.3), and a fixed box escapes every clip, an absolute one the static ancestors' clips.
    const clips = new Map();
    const htmlS = getComputedStyle(document.documentElement);
    const bodyToViewport = htmlS.overflowX === 'visible' && htmlS.overflowY === 'visible';
    const clipOf = (el) => {
      if (!el || el === document.documentElement) return null;
      if (clips.has(el)) return clips.get(el);
      const s = getComputedStyle(el);
      let c = null;
      if (s.position === 'fixed') c = null;
      else if (s.position === 'absolute') {
        let a = up(el);
        while (a && a !== document.documentElement && getComputedStyle(a).position === 'static') a = up(a);
        c = a && a !== document.documentElement ? clipOf(a) : null;
      } else c = clipOf(up(el));
      if ((s.overflowX !== 'visible' || s.overflowY !== 'visible') && !(el === document.body && bodyToViewport)) {
        const r = el.getBoundingClientRect();
        const b = { l: r.left, t: r.top, r: r.right, b: r.bottom };
        c = c ? { l: Math.max(c.l, b.l), t: Math.max(c.t, b.t), r: Math.min(c.r, b.r), b: Math.min(c.b, b.b) } : b;
      }
      clips.set(el, c);
      return c;
    };
    // Element boxes by tag path (`html[1]/body[1]/div[2]`, as garlic --boxes-dump names them; a
    // shadow tree is `HOST/#shadow-root[1]/...`): border boxes in page coordinates, in document
    // order (`k`), with what the matcher and `--first-diff` need.
    let k = 0;
    const walkBoxes = (el, path, hidden) => {
      const s = getComputedStyle(el);
      if (s.display === 'none' || skipped(el, s)) return;
      const hid = hidden || s.visibility === 'hidden' || +s.opacity === 0;
      const r = el.getBoundingClientRect();
      const y = r.top + scrollY;
      pathOf.set(el, path);
      if ((r.width > 0 || r.height > 0) && y <= maxY) {
        const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/)[0] : '';
        boxes.push({ k: k++, p: path, t: el.localName, d: s.display, pos: s.position, fl: s.float, hid: hid ? 1 : 0, id: el.id || '', c: cls || '',
          x: Math.round(r.left + scrollX), y: Math.round(y), w: Math.round(r.width), h: Math.round(r.height), fs: parseFloat(s.fontSize) || 0 });
      }
      const kids = (root, base) => {
        const seen = {};
        for (const c of root.children) {
          seen[c.localName] = (seen[c.localName] || 0) + 1;
          walkBoxes(c, `${base}/${c.localName}[${seen[c.localName]}]`, hid);
        }
      };
      if (el.shadowRoot) kids(el.shadowRoot, `${path}/#shadow-root[1]`);
      kids(el, path);
    };
    walkBoxes(document.documentElement, `${document.documentElement.localName}[1]`, false);
    // Words: per word its place, exact x and width, font size, and the tag path of its block
    // (the nearest ancestor that is not inline), for the `words` part of the score.
    const range = document.createRange();
    const seenVis = new Map();
    const blockOf = new Map();
    const blockPath = (p) => {
      if (blockOf.has(p)) return blockOf.get(p);
      let be = p;
      while (be && up(be) && /^(inline|contents)$/.test(getComputedStyle(be).display)) be = up(be);
      while (be && !pathOf.has(be)) be = up(be);
      const bp = be ? pathOf.get(be) : '';
      blockOf.set(p, bp);
      return bp;
    };
    const walk = (root) => {
      const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
      let n;
      while ((n = tw.nextNode())) {
        if (n.nodeType === 1) { if (n.shadowRoot) walk(n.shadowRoot); continue; }
        const p = n.parentElement;
        if (!p || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|OPTION)$/.test(p.tagName)) continue;
        if (!/\S/.test(n.data)) continue;
        if (!seenVis.has(p)) seenVis.set(p, vis(p));
        if (!seenVis.get(p)) continue;
        const size = parseFloat(getComputedStyle(p).fontSize) || 0;
        const bp = blockPath(p);
        const clip = clipOf(p);
        const re = /\S+/g; let m, first = true;
        while ((m = re.exec(n.data))) {
          range.setStart(n, m.index); range.setEnd(n, m.index + m[0].length);
          const r = range.getBoundingClientRect();
          if (r.width < 1 || r.height < 1) continue;
          const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
          if (clip && (cx < clip.l || cx > clip.r || cy < clip.t || cy > clip.b)) continue; // cut by overflow
          const x = r.left + scrollX, y = r.top + scrollY;
          if (y > maxY) continue;
          if (x + r.width < 0 || y + r.height < 0 || x > innerWidth) continue; // parked off screen
          words.push({ t: m[0], x: Math.round(x * 10) / 10, y: Math.round(y), w: Math.round(r.width * 10) / 10, h: Math.round(r.height), s: size, f: first ? 1 : 0, bp });
          first = false;
        }
      }
    };
    walk(document.body || document.documentElement);
    for (const el of document.querySelectorAll('img, svg, picture > img, video, canvas, iframe')) {
      if (el.closest('svg') && el.tagName !== 'svg') continue;
      const r = el.getBoundingClientRect();
      if (r.width < 8 || r.height < 8 || !vis(el)) continue;
      const y = r.top + scrollY; if (y > maxY) continue;
      imgs.push({ tag: el.tagName.toLowerCase(), src: (el.currentSrc || el.src || '').slice(0, 300), x: Math.round(r.left + scrollX), y: Math.round(y), w: Math.round(r.width), h: Math.round(r.height) });
    }
    // Layout facts for the diagnosis: which display/position values the page really uses.
    const use = {};
    const all = document.querySelectorAll('*');
    for (const el of all) {
      const s = getComputedStyle(el);
      if (s.display === 'none') continue;
      const bump = (key) => { use[key] = (use[key] || 0) + 1; };
      bump('display:' + s.display);
      if (s.position !== 'static') bump('position:' + s.position);
      if (s.float !== 'none') bump('float');
      if (s.overflow !== 'visible') bump('overflow:' + s.overflowX);
      if (s.transform !== 'none') bump('transform');
      if (el.shadowRoot) bump('shadow-root');
      if (el.tagName.includes('-')) bump('custom-element');
    }
    const fonts = [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family);
    return { words, imgs, boxes, use, elements: all.length, webfonts: [...new Set(fonts)],
      height: Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0),
      bg: getComputedStyle(document.documentElement).backgroundColor, title: document.title,
      client_width: document.documentElement.clientWidth };
  }, +(process.env.PARITY_MAX_Y || 6000));
  let data;
  try { data = await grab(); } catch (e) {   // the page navigated under us: settle, then once more
    await page.waitForTimeout(6000);
    try { data = await grab(); } catch (e2) { data = { words: [], imgs: [], boxes: [], height: 0, error: String(e2).split('\n')[0] }; }
  }
  data.status = status; data.statuses = statuses;
  data.final_status = statuses.length ? statuses[statuses.length - 1] : status;
  data.url = url; data.final_url = page.url();
  data.engine = eng + (headful ? '-headful' : '-headless');
  try { data.ua = await page.evaluate(() => navigator.userAgent); } catch (e) {}
  data.captured_at = new Date().toISOString();
  try { await page.evaluate(() => scrollTo(0, 0)); } catch (e) {}
  const tag = eng === 'firefox' ? 'firefox' : 'chromium';
  try { await page.screenshot({ path: `${out}/${name}.${tag}.png` }); } catch (e) {}
  fs.writeFileSync(`${out}/${name}.${tag}.json`, JSON.stringify(data));
  if (browser) await browser.close(); else await ctx.close();
})();
