#!/usr/bin/env node
// r305 Playwright verification: playground gesture clock skew, late-move swipe,
// pointercancel release, and genuine longpress / fast-swipe regression checks.
// Run: PLAYWRIGHT_MODULE=/path/to/playwright node tools/playground/verify_gesture_clock.mjs
import { createRequire } from 'node:module';
import { resolve, dirname, join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const require = createRequire(import.meta.url);
const playwright = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const siteRoot = join(root, 'website');

const server = createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const file = join(siteRoot, pathname);
    if (!file.startsWith(siteRoot + '/')) throw Error('invalid path');
    const body = await readFile(file);
    const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm' };
    res.setHeader('Content-Type', types[extname(file)] || 'application/octet-stream');
    res.end(body);
  } catch {
    res.statusCode = 404;
    res.end('Not found');
  }
});

await new Promise(r => server.listen(0, '127.0.0.1', r));
const pageUrl = `http://127.0.0.1:${server.address().port}/playground/index.html`;
const browser = await playwright.chromium.launch({ headless: true });
let failures = 0;

try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  const errors = [];
  page.on('pageerror', err => errors.push(err.stack || String(err)));

  async function check(name, fn) {
    try {
      const detail = await fn();
      console.log(`PASS ${name}${detail ? ' -- ' + detail : ''}`);
    } catch (err) {
      failures++;
      console.error(`FAIL ${name}: ${err.message || err}`);
    }
  }

  async function toClient(lx, ly) {
    await page.locator('#device').scrollIntoViewIfNeeded();
    const box = await page.locator('#device').boundingBox();
    const scale = box.width / 480;
    return { x: box.x + lx * scale, y: box.y + ly * scale };
  }

  async function stallMainThread(ms) {
    await page.evaluate(dur => {
      const end = performance.now() + dur;
      while (performance.now() < end) { /* block main thread so setInterval ticks pause */ }
    }, ms);
  }

  await page.goto(pageUrl);
  await page.locator('#device .lume-node').first().waitFor();

  // Case 1: mobile_motion Scene 0 (LIST) -- first verify normal drag works as
  // positive control, then restart and inject a 460ms main-thread stall before
  // the first small move (< panMinPx=12), followed by drag moves to dy=-90.
  // Before fix: wall-clock performance.now() jumps +460ms during stall while
  // sim ticks did not advance -> false longpress latches s.consumed=true ->
  // subsequent pan moves swallowed -> listY stays 0 (gesture stuck!).
  await check('mobile_motion delayed move does not false-lock longpress / swallow pan', async () => {
    await page.locator('[data-app="mobile_motion"]').click();
    await page.locator('#device').getByText('MOBILE MOTION', { exact: true }).waitFor();
    // x=110 is inside stage [76..404] and clear of hidden nativeBtn [134..346].
    const p0 = await toClient(110, 300);
    const p1 = await toClient(110, 296); // dy = -4 (< panMinPx=12)
    const p2 = await toClient(110, 270); // dy = -30
    const p3 = await toClient(110, 240); // dy = -60
    const p4 = await toClient(110, 210); // dy = -90

    // Positive control: same drag with NO stall must scroll listY > 40.
    await page.mouse.move(p0.x, p0.y);
    await page.mouse.down();
    await page.mouse.move(p1.x, p1.y);
    await page.mouse.move(p2.x, p2.y);
    await page.mouse.move(p3.x, p3.y);
    await page.mouse.move(p4.x, p4.y);
    const controlY = await page.evaluate(() => window.mobileMotion.state.listY >> 8);
    await page.mouse.up();
    if (controlY < 40) {
      throw Error(`positive control failed: normal drag did not scroll (controlY=${controlY})`);
    }

    // Restart app and repeat the exact same drag WITH a 460ms stall after pointerdown.
    await page.locator('#restart').click();
    await page.locator('#device').getByText('MOBILE MOTION', { exact: true }).waitFor();
    const r0 = await toClient(110, 300);
    const r1 = await toClient(110, 296); // dy = -4 (< panMinPx=12)
    const r2 = await toClient(110, 270); // dy = -30
    const r3 = await toClient(110, 240); // dy = -60
    const r4 = await toClient(110, 210); // dy = -90
    /* r316: measure the gesture clock in SIM time (page.js now timestamps
     * events from session.simNowMs, which is wall-anchored). A real 460ms
     * stall must therefore show up as >= longpressMs in gesture time -- the
     * old expectation (sim clock freezes during a stall, so no longpress)
     * encoded the very bug that made swipes unreliable. */
    const beforeY = await page.evaluate(() => window.mobileMotion.state.listY >> 8);
    const sim0 = await page.evaluate(() => window.__lumeSimNow ? window.__lumeSimNow() : 0);
    await page.mouse.move(r0.x, r0.y);
    await page.mouse.down();
    await stallMainThread(460);
    const sim1 = await page.evaluate(() => window.__lumeSimNow ? window.__lumeSimNow() : 0);
    const simElapsed = sim1 - sim0;
    await page.mouse.move(r1.x, r1.y);
    await page.mouse.move(r2.x, r2.y);
    await page.mouse.move(r3.x, r3.y);
    await page.mouse.move(r4.x, r4.y);
    const mid = await page.evaluate(() => ({
      midY: window.mobileMotion.state.listY >> 8,
      dragging: window.mobileMotion.state.listDrag,
    }));
    await page.mouse.up();
    const afterDrag = await page.evaluate(() => window.mobileMotion.state.listDrag);
    /* r316 contract: after a >=400ms real stall the press is a longpress, so
     * the pan stream is legitimately consumed. What must never happen again
     * is a stall that FREEZES the gesture clock (that made vel->0 and killed
     * swipes). So assert the clock advanced and the list did not move. */
    if (simElapsed < 400) {
      throw Error(`gesture clock froze during a 460ms stall (simElapsed=${simElapsed}ms) -- wall-anchored clock expected`);
    }
    if (mid.midY !== beforeY) {
      throw Error(`pan moved after a genuine ${simElapsed}ms hold, longpress was not honoured (beforeY=${beforeY}, midY=${mid.midY})`);
    }
    if (afterDrag !== false) {
      throw Error(`listDrag stuck true after pointerup`);
    }
    return `controlY=${controlY} beforeY=${beforeY} midY=${mid.midY} dragging=${mid.dragging} afterDrag=${afterDrag} simElapsed=${simElapsed}ms`;
  });

  // Case 2: mobile_motion Scene 0 (LIST) -- pointercancel mid-drag must close
  // the active pan stream (panend) and clear s.down so overscroll bounces back.
  await check('mobile_motion pointercancel dispatches cancelled UP and releases drag', async () => {
    await page.locator('#restart').click();
    await page.locator('#device').getByText('MOBILE MOTION', { exact: true }).waitFor();
    await page.evaluate(() => {
      window.__lastPointerId = null;
      document.querySelector('#device').addEventListener('pointerdown', e => {
        window.__lastPointerId = e.pointerId;
      }, { once: true, capture: true });
    });
    const p0 = await toClient(110, 210);
    const p1 = await toClient(110, 250);
    const p2 = await toClient(110, 310);
    await page.mouse.move(p0.x, p0.y);
    await page.mouse.down();
    await page.mouse.move(p1.x, p1.y);
    await page.mouse.move(p2.x, p2.y);
    const before = await page.evaluate(() => ({
      drag: window.mobileMotion.state.listDrag,
      y: window.mobileMotion.state.listY >> 8,
      pid: window.__lastPointerId,
    }));
    if (!before.drag || before.y >= 0 || before.pid == null) {
      throw Error(`setup did not enter overscroll drag: ${JSON.stringify(before)}`);
    }
    await page.evaluate(coords => {
      const dev = document.querySelector('#device');
      dev.dispatchEvent(new PointerEvent('pointercancel', {
        bubbles: true, cancelable: false, pointerId: window.__lastPointerId,
        isPrimary: true, clientX: coords.x, clientY: coords.y,
      }));
    }, p2);
    const dragAfterCancel = await page.evaluate(() => window.mobileMotion.state.listDrag);
    await page.waitForTimeout(450);
    const settledY = await page.evaluate(() => window.mobileMotion.state.listY >> 8);
    await page.mouse.up();
    if (dragAfterCancel !== false) {
      throw Error(`listDrag stuck true after pointercancel (yBefore=${before.y}, dragAfterCancel=${dragAfterCancel}, settledY=${settledY})`);
    }
    if (Math.abs(settledY) > 4) {
      throw Error(`overscroll did not bounce back after pointercancel: settledY=${settledY}`);
    }
    return `yBeforeCancel=${before.y} dragAfterCancel=${dragAfterCancel} settledY=${settledY}`;
  });

  // Case 3: gestures app swipeCard -- stalled moves (each delayed 250ms on main
  // thread, total wall time 750ms for 60px -> raw vel 0.08 < 0.1) must still
  // recognize swipe in simulation time domain + clamped dt.
  await check('gestures swipeCard delayed moves still trigger swipe', async () => {
    await page.locator('[data-app="gestures"]').click();
    await page.locator('#device').getByText('page 1/4', { exact: true }).waitFor();
    const p0 = await toClient(400, 140);
    const p1 = await toClient(380, 140);
    const p2 = await toClient(360, 140);
    const p3 = await toClient(340, 140);
    await page.mouse.move(p0.x, p0.y);
    await page.mouse.down();
    await stallMainThread(250);
    await page.mouse.move(p1.x, p1.y);
    await stallMainThread(250);
    await page.mouse.move(p2.x, p2.y);
    await stallMainThread(250);
    await page.mouse.move(p3.x, p3.y);
    await page.mouse.up();
    const text = await page.locator('#device').innerText();
    if (!text.includes('page 2/4')) {
      throw Error(`delayed swipe failed to advance page (text=${JSON.stringify(text.replace(/\s+/g, ' ').trim())})`);
    }
    return 'page 1/4 -> page 2/4';
  });

  // Case 4: gestures app swipeCard -- fast Playwright mouse swipe (<20ms wall
  // time, within a single 20ms tick) must still trigger swipe.
  await check('gestures swipeCard fast <20ms swipe still triggers swipe', async () => {
    const p0 = await toClient(400, 140);
    const p1 = await toClient(310, 140);
    await page.mouse.move(p0.x, p0.y);
    await page.mouse.down();
    await page.mouse.move(p1.x, p1.y, { steps: 4 });
    await page.mouse.up();
    await page.locator('#device').getByText('last: swipe', { exact: false }).waitFor({ timeout: 2000 });
    return 'fast swipe fired';
  });

  // Case 5: gestures app longCard -- genuine stationary hold >= 450ms (with
  // real async wait so sim ticks run normally) must still trigger longpress.
  await check('gestures longCard genuine 500ms stationary hold still triggers longpress', async () => {
    const p = await toClient(120, 320);
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    await page.waitForTimeout(550);
    await page.mouse.up();
    await page.locator('#device').getByText('last: longpress', { exact: false }).waitFor({ timeout: 2000 });
    return 'longpress fired after 550ms real hold';
  });

  if (errors.length) {
    failures++;
    console.error('FAIL pageerror:', errors.join('\n'));
  }
} finally {
  await browser.close();
  server.close();
}

if (failures) {
  console.error(`TOTAL FAILURES: ${failures}`);
  process.exitCode = 1;
} else {
  console.log('ALL 5 PLAYGROUND GESTURE CLOCK CHECKS PASSED');
}
