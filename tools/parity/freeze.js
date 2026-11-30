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
  let status = 0;
  try { const r = await page.goto(url, { waitUntil: 'load', timeout: 45000 }); status = r ? r.status() : 0; } catch (e) { console.error(`freeze: ${name}: ${String(e).split('\n')[0]}`); }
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
    return `<!DOCTYPE html>\n<html${attrs}>${inner}</html>`;
  }, css);
  fs.writeFileSync(`${out}/${name}.html`, html);
  console.error(`freeze: ${name} status ${status}, ${html.length} bytes, ${Object.keys(css).length} stylesheets`);
  await browser.close();
})();
