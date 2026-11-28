// r240 screenshot evidence: device_monitor at native round 466 and square 480.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const playwright = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const siteRoot = join(root, 'website');
const shots = join(root, 'artifacts/r240/shots');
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
const url = `http://127.0.0.1:${server.address().port}/playground/index.html`;
const browser = await playwright.chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(url);
  await page.locator('#device .lume-node').first().waitFor({ state: 'attached' });
  await page.locator('[data-app="device_monitor"]').click();
  await page.locator('#device').getByText('Device', { exact: true }).waitFor();
  await page.waitForTimeout(600);
  const shape = await page.locator('.device-wrap').evaluate(el => el.classList.contains('round') ? 'round' : 'square');
  const size = await page.locator('#device').evaluate(el => `${el.style.width}x${el.style.height}`);
  const err = await page.locator('#error').isVisible() ? await page.locator('#error').textContent() : '';
  console.log(`shape=${shape} device=${size} errors=${JSON.stringify(errors)} errorBox=${JSON.stringify(err)}`);
  if (shape !== 'round' || err || errors.length) throw Error('unexpected round render state');
  await page.locator('#device').screenshot({ path: join(shots, 'device_monitor-round-466.png') });
  await page.locator('[data-screen-shape="square"]').click();
  await page.waitForTimeout(400);
  await page.locator('#device').screenshot({ path: join(shots, 'device_monitor-square-480.png') });
  console.log('wrote shots/device_monitor-round-466.png and shots/device_monitor-square-480.png');
} finally { await browser.close(); server.close(); }
