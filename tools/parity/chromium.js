// Reference capture: node chromium.js NAME URL OUTDIR [WIDTH HEIGHT]
// Writes OUTDIR/NAME.chromium.json (words, images, boxes in page coordinates) and
// OUTDIR/NAME.chromium.png (the first viewport). Dark colour scheme, as Garlic's is fixed to dark.
const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const [name, url, out, w = '1280', h = '800'] = process.argv.slice(2);
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: +w, height: +h }, colorScheme: process.env.PARITY_SCHEME || 'light', deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  let status = 0;
  try {
    const r = await page.goto(url, { waitUntil: 'load', timeout: 45000 });
    status = r ? r.status() : 0;
  } catch (e) { console.error(`chromium: ${name}: ${String(e).split('\n')[0]}`); }
  await page.waitForTimeout(2500);
  const grab = () => page.evaluate((maxY) => {
    const words = [], imgs = [], boxes = [];
    const vis = (el) => {
      for (let e = el; e && e.nodeType === 1; e = e.parentElement || (e.getRootNode() && e.getRootNode().host)) {
        const s = getComputedStyle(e);
        if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity === 0) return false;
      }
      return true;
    };
    // The rectangle an element's content can show in: the overflow clips of its ancestors.
    const clips = new Map();
    const clipOf = (el) => {
      if (!el || el === document.documentElement) return null;
      if (clips.has(el)) return clips.get(el);
      let c = clipOf(el.parentElement || (el.getRootNode() && el.getRootNode().host));
      const s = getComputedStyle(el);
      if (s.overflowX !== 'visible' || s.overflowY !== 'visible') {
        const r = el.getBoundingClientRect();
        const b = { l: r.left, t: r.top, r: r.right, b: r.bottom };
        c = c ? { l: Math.max(c.l, b.l), t: Math.max(c.t, b.t), r: Math.min(c.r, b.r), b: Math.min(c.b, b.b) } : b;
      }
      clips.set(el, c);
      return c;
    };
    const range = document.createRange();
    const seenVis = new Map();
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
          words.push({ t: m[0], x: Math.round(x), y: Math.round(y), w: Math.round(r.width), h: Math.round(r.height), s: size, f: first ? 1 : 0 });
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
      const bump = (k) => { use[k] = (use[k] || 0) + 1; };
      bump('display:' + s.display);
      if (s.position !== 'static') bump('position:' + s.position);
      if (s.float !== 'none') bump('float');
      if (s.overflow !== 'visible') bump('overflow:' + s.overflowX);
      if (s.transform !== 'none') bump('transform');
      if (s.zIndex !== 'auto') bump('z-index');
      if (s.borderRadius !== '0px') bump('border-radius');
      if (s.backgroundImage !== 'none') bump(s.backgroundImage.startsWith('url') ? 'background-image:url' : 'background-image:gradient');
      if (s.boxShadow !== 'none') bump('box-shadow');
      if (el.shadowRoot) bump('shadow-root');
      if (el.tagName.includes('-')) bump('custom-element');
    }
    // Element boxes by tag path (`html[1]/body[1]/div[2]`, as garlic --boxes-dump names them):
    // border boxes in page coordinates, with the display, for the `box` score.
    const walkBoxes = (el, path) => {
      const s = getComputedStyle(el);
      if (s.display === 'none') return;
      const r = el.getBoundingClientRect();
      const y = r.top + scrollY;
      if ((r.width > 0 || r.height > 0) && y <= maxY)
        boxes.push({ p: path, t: el.localName, d: s.display, x: Math.round(r.left + scrollX), y: Math.round(y), w: Math.round(r.width), h: Math.round(r.height) });
      const seen = {};
      for (const c of el.children) {
        seen[c.localName] = (seen[c.localName] || 0) + 1;
        walkBoxes(c, `${path}/${c.localName}[${seen[c.localName]}]`);
      }
    };
    walkBoxes(document.documentElement, `${document.documentElement.localName}[1]`);
    const fonts = [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family);
    return { words, imgs, boxes, use, elements: all.length, webfonts: [...new Set(fonts)], height: Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0), bg: getComputedStyle(document.documentElement).backgroundColor, title: document.title };
  }, +(process.env.PARITY_MAX_Y || 6000));
  let data;
  try { data = await grab(); } catch (e) {   // a challenge page navigated under us: settle, then once more
    await page.waitForTimeout(6000);
    data = await grab();
  }
  data.status = status; data.url = url; data.final_url = page.url();
  await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({ path: `${out}/${name}.chromium.png` });
  fs.writeFileSync(`${out}/${name}.chromium.json`, JSON.stringify(data));
  await browser.close();
})();
