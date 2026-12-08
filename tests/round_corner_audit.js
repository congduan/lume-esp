/* r231: round-screen corner safety audit, reusable regression harness.
 *
 * Two layers:
 *   1. Host-only (always runs, no browser dependency): locks the six
 *      watchface corner labels to adaptive coordinates inside the native 466
 *      visible circle (centre 233,233 r=233), using the real prelude message
 *      stream at screen 466. This is the load-bearing guard in tests/*.js.
 *   2. Browser DOM audit (runs when Playwright resolves): loads all 39 round
 *      playground apps at native 466, reads real rendered bounding rects of
 *      leaf content nodes (Text / Button / Image; text ink via Range), and
 *      reports FULL_CLIP / PARTIAL_CLIP risks against the visible circle.
 *      The CORNER band uses the playground safe-circle radius 160.1875 px
 *      (inset 15.625%). Set PLAYWRIGHT_MODULE=/path/to/playwright to enable.
 *
 * Usage:
 *   node tests/round_corner_audit.js
 *   node tests/round_corner_audit.js --check
 *   node tests/round_corner_audit.js --json
 *   node tests/round_corner_audit.js --check --json
 *
 * Exits 1 when a guard fails. Since r232 ANY watchface clipping risk fails
 * the harness (the r231 accepted-exception set was removed); risks in other
 * round apps are still reported, not failed. When Playwright is unavailable,
 * layer 1 (host geometry) still gates exit code while layer 2 (browser DOM)
 * is explicitly reported as SKIP (partial verification, exit 0 if host ok).
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { runApp } = require('./lib/prelude_runner');

function getArgValue(flag) {
  const idx = process.argv.indexOf(flag);
  if (idx === -1) return null;
  if (idx + 1 >= process.argv.length || process.argv[idx + 1].startsWith('--')) {
    console.error(`Missing value for ${flag}`);
    process.exit(2);
  }
  return process.argv[idx + 1];
}

const ROOT_ARG = getArgValue('--root');
const ROOT = ROOT_ARG ? path.resolve(ROOT_ARG) : path.resolve(__dirname, '..');
const JSON_OUT = process.argv.includes('--json');
const CHECK = process.argv.includes('--check');
const CX = 233, CY = 233, VISIBLE = 233, SAFE = 160.1875;
let failures = 0;
let hostFailures = 0;
const hostChecks = [];
const hostLabels = [];

function log(msg) { if (!JSON_OUT) console.log(msg); }
function err(msg) { if (!JSON_OUT) console.error(msg); }
function check(label, fn, layer = 'host') {
  try {
    fn();
    if (layer === 'host') hostChecks.push({ label, ok: true, error: null });
    log('PASS ' + label);
  } catch (e) {
    const msg = e && e.message ? e.message : String(e);
    failures++;
    if (layer === 'host') {
      hostFailures++;
      hostChecks.push({ label, ok: false, error: msg });
    }
    err('FAIL ' + label + ': ' + msg);
  }
}
function assert(cond, message) { if (!cond) throw new Error(message); }
const dist = (box) => {
  const far = Math.max(...[[box.x, box.y], [box.x + box.w, box.y],
    [box.x, box.y + box.h], [box.x + box.w, box.y + box.h]]
    .map(([x, y]) => Math.hypot(x - CX, y - CY)));
  const dx = Math.max(box.x - CX, 0, CX - (box.x + box.w));
  const dy = Math.max(box.y - CY, 0, CY - (box.y + box.h));
  return { far, near: Math.hypot(dx, dy) };
};

// ---- catalog: 39 round apps, from the checked-in playground metadata ----
const pageSrc = fs.readFileSync(path.join(ROOT, 'website/playground/page.js'), 'utf8');
const block = pageSrc.match(/const examples = \[([\s\S]*?)\n  \];/);
assert(block, 'cannot parse playground examples catalog');
const roundApps = [];
for (const line of block[1].split('\n')) {
  const m = line.match(/^\s*\['([^']+)'.*'round'\],?$/);
  if (m) roundApps.push(m[1]);
}
if (!ROOT_ARG) {
  check('round catalog has 39 apps', () => assert(roundApps.length === 39, `got ${roundApps.length}`));
} else {
  check('round catalog has apps', () => assert(roundApps.length > 0, `got ${roundApps.length}`));
}

// ---- layer 1: host-only structural + geometry guard ----
const LABELS = [
  ['digital', 'LUME / DIGITAL', 80, 84],
  ['analog', 'LUME / ANALOG', 80, 72],
  ['rings', 'LUME / ACTIVITY', 80, 72],
  ['goals', 'LUME / GOALS', 80, 78],
  ['modular', 'LUME / MODULAR', 80, 78],
  ['astro', 'LUME / ASTRO', 80, 78],
];
const src = fs.readFileSync(path.join(ROOT, 'examples/watchface/app.js'), 'utf8');
check('watchface labels use explicit __A_SX/__A_SY once', () => {
  assert(src.includes('function __A_cornerLabel('), 'missing __A_cornerLabel helper');
  assert(src.includes('x: __A_SX(x)') && src.includes('y: __A_SY(y)'), 'helper does not scale');
  assert(!/__A_Text\(\{[^}]*LUME \/ /.test(src), 'label still routed through __A_Text (double scale)');
  for (const [face, text, x, y] of LABELS) {
    const needle = `__A_cornerLabel(${face}, '${text}', ${x}, ${y}`;
    assert(src.includes(needle), `missing ${needle}`);
  }
});
check('watchface labels inside native 466 visible circle (host geometry)', () => {
  const sandbox = { window: { LUME_APPS: {} } };
  const bundleDir = path.join(ROOT, 'website/playground/apps');
  for (const f of fs.readdirSync(bundleDir)) {
    if (f.endsWith('.js')) vm.runInNewContext(fs.readFileSync(path.join(bundleDir, f), 'utf8'), sandbox);
  }
  const h = runApp(sandbox.window.LUME_APPS.watchface, { screen: { w: 466, h: 466 } });
  const nodes = new Map();
  for (const m of h.messages) {
    if (m[0] === 'create') nodes.set(m[1], { attrs: {} });
    else if (m[0] === 'attr') { const n = nodes.get(m[1]); if (n) n.attrs[m[2]] = m[3]; }
  }
  const found = [];
  for (const n of nodes.values()) {
    const t = n.attrs[0];
    if (typeof t !== 'string' || !t.startsWith('LUME / ')) continue;
    const x = n.attrs[18], y = n.attrs[19];
    assert(typeof x === 'number' && typeof y === 'number', `${t}: no positioned attrs`);
    // 14px ASCII ink ~= 7.7px/char; height ~= 16px (measured on the 466 DOM).
    const ink = { x, y, w: t.length * 7.7, h: 16 };
    const { far, near } = dist(ink);
    assert(far <= VISIBLE - 2, `${t}: ink reaches r=${far.toFixed(1)} > ${VISIBLE - 2}`);
    assert(x >= CX - SAFE, `${t}: x=${x} outside the inscribed safe square`);
    hostLabels.push({ text: t, x, y, near: Number(near.toFixed(1)), far: Number(far.toFixed(1)) });
    found.push(`${t}@(${x},${y}) near=${near.toFixed(0)} far=${far.toFixed(0)}`);
  }
  assert(found.length === 6, `expected 6 labels, got ${found.length}`);
  log('  ' + found.join('\n  '));
});

function emitResult(browserResult) {
  const ok = failures === 0;
  const status = !ok ? 'fail' : (browserResult.skipped ? 'partial' : 'pass');
  if (JSON_OUT) {
    console.log(JSON.stringify({
      mode: CHECK ? 'check' : 'default',
      status,
      ok,
      round_apps: roundApps.length,
      host: {
        ok: hostFailures === 0,
        failures: hostFailures,
        checks: hostChecks,
        labels: hostLabels,
      },
      browser: browserResult,
    }, null, 2));
  } else if (CHECK) {
    if (ok && browserResult.skipped) {
      console.log(`PASS round-corner-audit --check (partial: host geometry ok, browser DOM audit SKIPPED: ${browserResult.skip_reason})`);
    } else if (ok) {
      console.log(`PASS round-corner-audit --check: host geometry and browser DOM audit ok (${roundApps.length} round apps, watchface_risks=${browserResult.watchface_risks})`);
    } else if (browserResult.skipped) {
      console.error(`FAIL round-corner-audit --check: ${hostFailures} host failure(s) (browser DOM audit SKIPPED: ${browserResult.skip_reason})`);
    } else {
      console.error(`FAIL round-corner-audit --check: ${failures} failure(s) (host=${hostFailures}, watchface_risks=${browserResult.watchface_risks})`);
    }
  }
  process.exitCode = ok ? 0 : 1;
}

// ---- layer 2: browser DOM audit (optional, needs Playwright) ----
let playwright = null;
try {
  if (process.env.PLAYWRIGHT_MODULE) playwright = require(process.env.PLAYWRIGHT_MODULE);
  else playwright = require('playwright');
} catch { playwright = null; }

(async () => {
  if (!playwright) {
    const skipReason = 'Playwright unavailable (set PLAYWRIGHT_MODULE)';
    log('SKIP browser round audit: ' + skipReason);
    emitResult({
      status: 'skipped',
      skipped: true,
      skip_reason: skipReason,
      visited: 0,
      risks: 0,
      watchface_risks: 0,
      findings: [],
    });
    return;
  }
  const { createServer } = require('node:http');
  const siteRoot = path.join(ROOT, 'website');
  const server = createServer(async (req, res) => {
    try {
      const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      const file = path.join(siteRoot, pathname);
      if (!file.startsWith(siteRoot + '/')) throw Error('invalid path');
      const ext = path.extname(file);
      res.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm' })[ext] || 'application/octet-stream');
      res.end(fs.readFileSync(file));
    } catch { res.statusCode = 404; res.end('Not found'); }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await playwright.chromium.launch({ headless: true });
  let totalRisks = 0, visited = 0;
  const watchfaceRisks = [];
  const browserFindings = [];
  const browserChecks = [];
  const collect = (page) => page.evaluate(() => {
    const CX = 233, CY = 233, VIS = 233, SAFE = 160.1875;
    const dev = document.querySelector('#device').getBoundingClientRect();
    const scale = dev.width / 466;
    const out = [];
    for (const el of document.querySelectorAll('#device .lume-node')) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
      if (el.querySelector('.lume-node')) continue; // container, not content
      const kind = [...el.classList].find(c => /^kind-\d+$/.test(c));
      if (!['kind-1', 'kind-2', 'kind-4'].includes(kind)) continue;
      let r;
      if (kind === 'kind-1' && el.firstChild) {
        const range = document.createRange(); range.selectNodeContents(el);
        r = range.getBoundingClientRect();
      } else r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const box = { x: (r.left - dev.left) / scale, y: (r.top - dev.top) / scale, w: r.width / scale, h: r.height / scale };
      const mx = box.x + box.w / 2, my = box.y + box.h / 2;
      if (mx > CX - 4 && mx < CX + 4 && my > CY - 4 && my < CY + 4) continue; // centre content
      const dx = Math.max(box.x - CX, 0, CX - (box.x + box.w));
      const dy = Math.max(box.y - CY, 0, CY - (box.y + box.h));
      const near = Math.hypot(dx, dy);
      const far = Math.max(...[[box.x, box.y], [box.x + box.w, box.y],
        [box.x, box.y + box.h], [box.x + box.w, box.y + box.h]]
        .map(([x, y]) => Math.hypot(x - CX, y - CY)));
      const level = near > VIS ? 'FULL_CLIP' : (far > VIS + 2 ? 'PARTIAL_CLIP' : '');
      if (!level) continue;
      const text = (el.textContent || '').trim().slice(0, 24);
      out.push({ level, band: near > SAFE ? 'CORNER' : 'EDGE', text,
        box: `${Math.round(box.x)},${Math.round(box.y)} ${Math.round(box.w)}x${Math.round(box.h)}`,
        near: Math.round(near), far: Math.round(far) });
    }
    return out;
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
    await page.goto(`http://127.0.0.1:${server.address().port}/playground/index.html`);
    // r240: use 'attached', not the default 'visible' -- an app may put a
    // hidden canvas first (device_monitor's invisible gauges), which must not
    // stall the audit before its own visibility filter runs.
    await page.locator('#device .lume-node').first().waitFor({ state: 'attached' });
    await page.locator('[data-screen-shape="round"]').click();
    const swipe = async () => {
      const b = await page.locator('#device').boundingBox();
      const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
      await page.mouse.move(cx + 120, cy); await page.mouse.down();
      for (let s = 1; s <= 6; s++) await page.mouse.move(cx + 120 - s * 40, cy);
      await page.mouse.up(); await page.waitForTimeout(200);
    };
    for (const name of roundApps.slice().sort()) {
      visited++;
      await page.locator(`[data-app="${name}"]`).click();
      // r240: same robustness fix as the initial wait above.
      await page.locator('#device .lume-node').first().waitFor({ state: 'attached' });
      await page.waitForTimeout(180);
      let risks = await collect(page);
      const groups = risks.length ? [['', risks]] : [];
      if (name === 'watchface') {
        for (let f = 1; f < 6; f++) {
          await swipe();
          const more = await collect(page);
          if (more.length) groups.push([`face${f}`, more]);
        }
      }
      for (const [prefix, rs] of groups) {
        for (const r of rs) {
          totalRisks++;
          const line = `${name}${prefix ? '/' + prefix : ''} ${r.level}/${r.band} "${r.text}" box=(${r.box}) near=${r.near} far=${r.far}`;
          log('RISK ' + line);
          browserFindings.push({ app: name, face: prefix || null, ...r });
          if (name === 'watchface') watchfaceRisks.push(r.text);
        }
      }
    }
    const browserCheck = (label, fn) => {
      try { fn(); browserChecks.push({ label, ok: true, error: null }); log('PASS ' + label); }
      catch (e) {
        const msg = e && e.message ? e.message : String(e);
        failures++;
        browserChecks.push({ label, ok: false, error: msg });
        err('FAIL ' + label + ': ' + msg);
      }
    };
    browserCheck('browser audit visited all 39 round apps', () => assert(visited === 39, `visited ${visited}`));
    // r232: zero exceptions. The r231 modular CALENDAR card clipping was fixed
    // by the compact 2x2 card grid; any watchface risk now fails this harness.
    browserCheck('watchface has zero round-corner clipping risks', () =>
      assert(watchfaceRisks.length === 0, `watchface risks: ${[...new Set(watchfaceRisks)].join(' | ')}`));
    log(`AUDIT round_apps=${roundApps.length} risks=${totalRisks} watchface=${watchfaceRisks.length}`);
  } finally { await browser.close(); server.close(); }
  const browserOk = browserChecks.every(c => c.ok);
  emitResult({
    status: browserOk ? 'pass' : 'fail',
    skipped: false,
    skip_reason: null,
    visited,
    risks: totalRisks,
    watchface_risks: watchfaceRisks.length,
    checks: browserChecks,
    findings: browserFindings,
  });
})().catch(e => {
  failures++;
  const msg = e && e.stack ? e.stack : String(e);
  if (JSON_OUT) {
    emitResult({
      status: 'fail',
      skipped: false,
      skip_reason: null,
      visited: 0,
      risks: 0,
      watchface_risks: 0,
      error: msg,
      findings: [],
    });
  } else {
    console.error('FAIL browser audit: ' + msg);
    process.exitCode = 1;
  }
});
