// r232: one-off DOM inspection of coordinate transforms on the modular face.
import { createRequire } from 'node:module';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
const require = createRequire(import.meta.url);
const playwright = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const here = dirname(fileURLToPath(import.meta.url));
const siteRoot = join(resolve(here, '../..'), 'website');
const server = createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const file = join(siteRoot, pathname);
    if (!file.startsWith(siteRoot + '/')) throw Error('invalid path');
    res.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm' })[extname(file)] || 'application/octet-stream');
    res.end(await readFile(file));
  } catch { res.statusCode = 404; res.end('Not found'); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const browser = await playwright.chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  await page.goto(`http://127.0.0.1:${server.address().port}/playground/index.html`);
  await page.locator('#device .lume-node').first().waitFor();
  await page.locator('[data-screen-shape="round"]').click();
  await page.locator('[data-app="watchface"]').click();
  await page.locator('#device .lume-node').first().waitFor();
  const box = await page.locator('#device').boundingBox();
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  for (let i = 0; i < 4; i++) {
    await page.mouse.move(cx + 120, cy); await page.mouse.down();
    for (let s = 1; s <= 6; s++) await page.mouse.move(cx + 120 - s * 40, cy);
    await page.mouse.up(); await page.waitForTimeout(220);
  }
  const info = await page.evaluate(() => {
    const d = document.querySelector('#device');
    const dr = d.getBoundingClientRect();
    const pick = (id) => {
      const el = [...document.querySelectorAll('#device .lume-node')].find(e => e.dataset.nodeId === String(id));
      if (!el) return { id, missing: true };
      const r = el.getBoundingClientRect();
      const chain = [];
      let p = el;
      while (p && p !== d) {
        const cs = getComputedStyle(p);
        chain.push({ id: p.dataset.nodeId, cls: p.className, left: cs.left, top: cs.top,
          width: cs.width, height: cs.height, transform: cs.transform, zoom: cs.zoom,
          display: cs.display, opacity: cs.opacity, rect: [Math.round(p.getBoundingClientRect().left - dr.left), Math.round(p.getBoundingClientRect().top - dr.top), Math.round(p.getBoundingClientRect().width), Math.round(p.getBoundingClientRect().height)] });
        p = p.parentElement;
      }
      return { id, text: el.textContent.slice(0, 20), rect: [r.left - dr.left, r.top - dr.top, r.width, r.height], chain };
    };
    return { device: { css: getComputedStyle(d).width, rect: [dr.width, dr.height], transform: getComputedStyle(d).transform },
      wrap: document.querySelector('.device-wrap').className,
      screen: window.__lumeScreen || null,
      nodes: [pick(24), pick(25), pick(28), pick(29), pick(36), pick(37)] };
  });
  console.log(JSON.stringify(info, null, 2));
} finally { await browser.close(); server.close(); }
