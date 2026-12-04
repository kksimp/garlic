// Frozen page: node freeze.js NAME URL OUTDIR writes OUTDIR/NAME.html, the page as Chromium has it
// after load, as one static file: scripts and event attributes removed, stylesheets inlined (url()
// made absolute), open shadow roots kept as declarative ones, pictures pinned to the source Chromium
// chose, <base> set. Both browsers then lay out the same DOM and CSS, so a frozen score measures
// layout alone, and is stable from run to run. Same launch and settle rules as chromium.js.
const pw = require('playwright');
const fs = require('fs');
(async () => {
  const [name, url, out] = process.argv.slice(2);
  const headful = process.env.PARITY_HEADLESS !== '1' && !!process.env.DISPLAY;
  const browser = await pw.chromium.launch({ headless: !headful, args: headful ? ['--hide-scrollbars'] : [] });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: process.env.PARITY_SCHEME || 'light', deviceScaleFactor: 1, locale: 'en-US', timezoneId: 'UTC' });
  const page = await ctx.newPage();
  const css = {};
  page.on('response', async (r) => { try { if ((r.headers()['content-type'] || '').includes('css')) css[r.url()] = await r.text(); } catch (e) {} });
  // The webfonts Chromium loaded, kept beside the page and served by serve.py from the page's own
  // origin (__PARITY_ORIGIN__), so neither browser needs the font's server or its CORS headers.
  const fonts = {};
  page.on('response', async (r) => { try { if (r.request().resourceType() === 'font' && r.status() === 200) fonts[r.url()] = await r.body(); } catch (e) {} });
  let status = 0; const statuses = [];
  page.on('response', (r) => { try { if (r.frame() === page.mainFrame() && r.request().isNavigationRequest()) statuses.push(r.status()); } catch (e) {} });
  try { const r = await page.goto(url, { waitUntil: 'load', timeout: 45000 }); status = r ? r.status() : 0; } catch (e) { console.error(`freeze: ${name}: ${String(e).split('\n')[0]}`); if (statuses.length) status = statuses[statuses.length - 1]; }
  // A first answer that is not 200 (a JS check such as stackoverflow's) gets up to 20 s for the
  // page's own redirect to a 200, as in chromium.js (PARITY_SO_WAIT=0 turns it off); freezing
  // during that navigation fails with "Execution context was destroyed".
  if (status !== 200 && status !== 304 && !/^file:/.test(url) && process.env.PARITY_SO_WAIT !== '0') {
    for (let k = 0; k < 20; k++) {
      await page.waitForTimeout(1000);
      if (statuses.length && statuses[statuses.length - 1] === 200) break;
    }
    if (statuses.length) status = statuses[statuses.length - 1];
  }
  try { await page.waitForLoadState('networkidle', { timeout: 8000 }); } catch (e) {}
  try { await page.evaluate(() => document.fonts.ready.then(() => 1)); } catch (e) {}
  await page.waitForTimeout(1000);
  const html = await page.evaluate((css) => {
    const abs = (text, base) => text.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (m, q, u) => {
      if (/^(data:|#)/.test(u)) return m;
      try { return `url("${new URL(u, base).href}")`; } catch (e) { return m; }
    });
    const rules = (sheet) => { try { return [...sheet.cssRules].map(r => r.cssText).join('\n'); } catch (e) { return ''; } };
    for (const l of [...document.querySelectorAll('link[rel~="stylesheet"]')]) {
      if (l.disabled) { l.remove(); continue; }
      const href = l.href;
      const text = css[href] !== undefined ? css[href] : (l.sheet ? rules(l.sheet) : '');
      const s = document.createElement('style');
      if (l.media) s.media = l.media;
      s.textContent = abs(text, href);
      l.replaceWith(s);
    }
    // Rules added through CSSOM (insertRule) are not in the element's text.
    for (const s of document.querySelectorAll('style')) {
      const live = s.sheet ? rules(s.sheet) : '';
      if (live && live.length > s.textContent.length) s.textContent = live;
      s.textContent = abs(s.textContent, document.baseURI);
    }
    const roots = [];
    const collect = (root) => { for (const el of root.querySelectorAll('*')) if (el.shadowRoot) { roots.push(el.shadowRoot); collect(el.shadowRoot); } };
    collect(document);
    for (const root of [document, ...roots]) {
      for (const s of [...root.querySelectorAll('script, link[rel="preload"], link[rel="modulepreload"], link[rel="prefetch"], iframe')]) s.remove();
      for (const el of root.querySelectorAll('*')) for (const a of [...el.attributes]) if (/^on/i.test(a.name)) el.removeAttribute(a.name);
      for (const i of root.querySelectorAll('img')) if (i.currentSrc) { i.setAttribute('src', i.currentSrc); i.removeAttribute('srcset'); i.removeAttribute('loading'); }
      // Constructed stylesheets of a shadow tree become a <style> in it.
      if (root !== document && root.adoptedStyleSheets && root.adoptedStyleSheets.length) {
        const s = document.createElement('style');
        s.textContent = root.adoptedStyleSheets.map(rules).join('\n');
        root.prepend(s);
      }
    }
    for (const b of [...document.querySelectorAll('base')]) b.remove();
    const b = document.createElement('base'); b.href = document.baseURI; document.head.prepend(b);
    const m = document.createElement('meta'); m.setAttribute('charset', 'utf-8'); document.head.prepend(m);
    const h = document.documentElement;
    const attrs = [...h.attributes].map(a => ` ${a.name}="${a.value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`).join('');
    const inner = h.getHTML ? h.getHTML({ serializableShadowRoots: true, shadowRoots: roots }) : h.innerHTML;
    // The page's own doctype keeps its rendering mode (quirks, limited quirks).
    const dt = document.doctype;
    const doctype = !dt ? '' : `<!DOCTYPE ${dt.name}${dt.publicId ? ` PUBLIC "${dt.publicId}"` : (dt.systemId ? ' SYSTEM' : '')}${dt.systemId ? ` "${dt.systemId}"` : ''}>\n`;
    return `${doctype}<html${attrs}>${inner}</html>`;
  }, css);
  let page_html = html;
  const kept = Object.keys(fonts);
  if (kept.length) fs.mkdirSync(`${out}/${name}.files`, { recursive: true });
  kept.forEach((u, k) => {
    const ext = (new URL(u).pathname.match(/\.(woff2|woff|ttf|otf)$/i) || ['', 'woff2'])[1].toLowerCase();
    fs.writeFileSync(`${out}/${name}.files/${k}.${ext}`, fonts[u]);
    page_html = page_html.split(`url("${u}")`).join(`url("__PARITY_ORIGIN__/${name}.files/${k}.${ext}")`);
  });
  fs.writeFileSync(`${out}/${name}.html`, page_html);
  console.error(`freeze: ${name} status ${status}, ${page_html.length} bytes, ${Object.keys(css).length} stylesheets, ${kept.length} fonts`);
  await browser.close();
})();
