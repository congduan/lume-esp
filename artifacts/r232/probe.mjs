// r232: dump real DOM bboxes for every leaf content node on the watchface
// modular face at native 466 round, plus card View rects. Geometry only.
// Usage: PLAYWRIGHT_MODULE=/path/to/playwright node artifacts/r232/probe.mjs
import { createRequire } from 'node:module';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
const require = createRequire(import.meta.url);
const playwright = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const siteRoot = join(root, 'website');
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
  await page.waitForTimeout(200);
  const rows = await page.evaluate(() => {
    const CX = 233, CY = 233, VIS = 233;
    const dev = document.querySelector('#device').getBoundingClientRect();
    const scale = dev.width / 466;
    const boxOf = (r) => ({ x: +((r.left - dev.left) / scale).toFixed(1),
      y: +((r.top - dev.top) / scale).toFixed(1),
      w: +(r.width / scale).toFixed(1), h: +(r.height / scale).toFixed(1) });
    const stat = (b) => {
      const dx = Math.max(b.x - CX, 0, CX - (b.x + b.w));
      const dy = Math.max(b.y - CY, 0, CY - (b.y + b.h));
      const near = Math.round(Math.hypot(dx, dy));
      const far = Math.round(Math.max(...[[b.x, b.y], [b.x + b.w, b.y],
        [b.x, b.y + b.h], [b.x + b.w, b.y + b.h]]
        .map(([x, y]) => Math.hypot(x - CX, y - CY))));
      return { near, far, ok: far <= VIS + 2 ? 'IN' : 'OUT' };
    };
    const out = [];
    for (const el of document.querySelectorAll('#device .lume-node')) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
      const kind = [...el.classList].find(c => /^kind-\d+$/.test(c)) || '-';
      const text = (el.textContent || '').trim().slice(0, 24);
      const leaf = !el.querySelector('.lume-node');
      let r = el.getBoundingClientRect();
      if (leaf && kind === 'kind-1' && el.firstChild) {
        const range = document.createRange(); range.selectNodeContents(el);
        r = range.getBoundingClientRect();
      }
      if (!r.width || !r.height) continue;
      const b = boxOf(r);
      const s = stat(b);
      out.push(`${leaf ? 'LEAF' : 'CONT'} #${el.dataset.nodeId} ${kind} "${text}" box=(${b.x},${b.y} ${b.w}x${b.h}) near=${s.near} far=${s.far} ${s.ok}`);
    }
    return out;
  });
  console.log(rows.join('\n'));
} finally { await browser.close(); server.close(); }
