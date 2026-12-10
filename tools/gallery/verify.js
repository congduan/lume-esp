#!/usr/bin/env node
/**
 * r400: browser gate for the round-panel gallery cards.
 *
 * r399 re-captured the nine wrist reference thumbnails on the `round466` host
 * profile and marked them in `website/examples.html`; the circle clip and the
 * provenance pill were only ever checked by a one-off probe. This script serves
 * `website/` and locks the rendered result in a real browser:
 *
 *   1. exactly nine `.example-thumb[data-shot-device="round466"]` cards;
 *   2. each card image is a 460px-wide image that actually loaded (complete);
 *   3. each image is clipped to a circle by CSS (computed border-radius);
 *   4. each card pill reads `host sim 466 round` and the alt text names the
 *      466x466 round panel;
 *   5. a screenshot of the first card lands in artifacts/r400/.
 *
 * Playwright is optional: without it the script prints SKIP and exits 0, like
 * tests/round_corner_audit.js. A real browser failure always exits 1.
 *
 *   PLAYWRIGHT_MODULE=/path/to/playwright-core node tools/gallery/verify.js
 */
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '../..');
const WEBSITE = path.join(ROOT, 'website');
const OUT = path.join(ROOT, 'artifacts/r400');
const PORT = Number(process.env.LUME_GALLERY_PORT || 8791);
const EXPECTED = 9;
const TAG = 'host sim 466 round';
const ALT_FRAGMENT = '466x466 round panel';
const DEVICE = 'round466';

let playwright = null;
let skipReason = '';
try {
  playwright = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
} catch (e) {
  skipReason = 'Playwright unavailable (set PLAYWRIGHT_MODULE): ' + (e.code || e.message);
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

function startServer() {
  const child = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'],
    { cwd: WEBSITE, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  child.stdout.on('data', b => output += b);
  child.stderr.on('data', b => output += b);
  child.output = () => output;
  return child;
}

async function waitForServer(child) {
  for (let n = 0; n < 60; n++) {
    if (child.exitCode !== null) throw new Error('static server exited: ' + child.output());
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/examples.html`, { cache: 'no-store' });
      if (res.ok) return;
    } catch { /* not up yet */ }
    await sleep(150);
  }
  throw new Error('static server timeout: ' + child.output());
}

(async () => {
  if (!playwright) {
    console.log(`SKIP gallery round cards: ${skipReason}`);
    return;
  }
  fs.mkdirSync(OUT, { recursive: true });
  const child = startServer();
  const browser = await playwright.chromium.launch({ headless: true });
  try {
    await waitForServer(child);
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    const failures = [];
    const pageErrors = [];
    page.on('pageerror', e => pageErrors.push(String(e)));
    await page.goto(`http://127.0.0.1:${PORT}/examples.html`, { waitUntil: 'load' });

    const cards = page.locator(`.example-thumb[data-shot-device="${DEVICE}"]`);
    const count = await cards.count();
    try { assert.equal(count, EXPECTED, 'round card count'); } catch (e) { failures.push(e.message); }

    // Force the lazy images through the network so `complete` means what it says.
    await page.evaluate(async () => {
      const imgs = [...document.querySelectorAll('.example-thumb[data-shot-device="round466"] img')];
      for (const img of imgs) { img.loading = 'eager'; img.scrollIntoView({ block: 'center' }); }
      await Promise.all(imgs.map(img => (img.complete && img.naturalWidth)
        ? null
        : new Promise(resolve => { img.onload = resolve; img.onerror = resolve; })));
    });
    await page.waitForTimeout(250);

    const wall = await page.evaluate(() => [...document.querySelectorAll('.example-thumb[data-shot-device="round466"]')].map(card => {
      const img = card.querySelector('img');
      const cardStyle = getComputedStyle(card);
      const imgStyle = img ? getComputedStyle(img) : null;
      const pill = card.querySelector('.shot-tag');
      const caption = card.closest('.example-card') || card.parentElement;
      return {
        src: img ? img.getAttribute('src') : null,
        naturalWidth: img ? img.naturalWidth : 0,
        naturalHeight: img ? img.naturalHeight : 0,
        complete: img ? img.complete : false,
        imgRadius: imgStyle ? imgStyle.borderRadius : null,
        cardRadius: cardStyle.borderRadius,
        pill: pill ? pill.textContent.trim() : null,
        alt: img ? img.getAttribute('alt') : null,
        cardVisible: card.getBoundingClientRect().width > 0,
        heading: caption && caption.querySelector('h2') ? caption.querySelector('h2').textContent.trim() : null,
      };
    }));

    const rounded = value => {
      if (!value) return false;
      return value.split('/')[0].trim().split(/\s+/).every(v => v.trim().endsWith('%')
        ? parseFloat(v) >= 49.5
        : false);
    };

    for (const card of wall) {
      const label = card.src || card.heading || 'unknown card';
      const check = (okay, message) => { if (!okay) failures.push(`${label}: ${message}`); };
      check(card.complete, 'image did not finish loading');
      check(card.naturalWidth === 460 && card.naturalHeight === 460,
        `expected 460x460 pixels, got ${card.naturalWidth}x${card.naturalHeight}`);
      check(rounded(card.imgRadius), `image border-radius is not a circle (${card.imgRadius})`);
      check(card.cardVisible, 'card has no layout box');
      check(card.pill === TAG, `pill ${JSON.stringify(card.pill)} != ${JSON.stringify(TAG)}`);
      check(typeof card.alt === 'string' && card.alt.includes(ALT_FRAGMENT),
        `alt ${JSON.stringify(card.alt)} misses ${JSON.stringify(ALT_FRAGMENT)}`);
    }
    if (pageErrors.length) failures.push('page error: ' + pageErrors[0]);

    const first = cards.first();
    await first.scrollIntoViewIfNeeded();
    await first.screenshot({ path: path.join(OUT, 'gallery-round-card.png') });

    if (failures.length) {
      for (const failure of failures) console.error('FAIL ' + failure);
      process.exitCode = 1;
    } else {
      console.log(`PASS gallery round cards ${count}/${EXPECTED} device=${DEVICE} tag=${JSON.stringify(TAG)} alt~=${JSON.stringify(ALT_FRAGMENT)}`);
      console.log('PASS gallery round card screenshot=artifacts/r400/gallery-round-card.png');
      for (const card of wall) console.log(`  card ${card.src} ${card.naturalWidth}x${card.naturalHeight} radius=${card.imgRadius} pill=${JSON.stringify(card.pill)}`);
    }
  } finally {
    await browser.close();
    child.kill('SIGTERM');
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
