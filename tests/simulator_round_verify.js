/* r400: interface guard for the device-matrix browser verification.
 *
 * The real browser work lives in tools/simulator/verify.js (--device) and
 * tools/gallery/verify.js. CI may not have Playwright, so this harness locks the
 * parts that must stay true without a browser:
 *
 *   1. the three scripts exist;
 *   2. verify.js rejects an unknown --device with exit 2 (before importing
 *      Playwright, so the check works on a bare host);
 *   3. every device in tools/simulator/devices.js has a plan, and the round plan
 *      is exactly the nine reference apps on distinct ports;
 *   4. LUME_SIM_DEVICE is honoured when --device is not passed;
 *   5. the round plan's markers still match scripts/capture_shots.js CAPTURE;
 *   6. website/examples.html marks exactly those nine cards with the round
 *      device, the pill and the alt fragment the browser gate asserts;
 *   7. tools/gallery/verify.js prints SKIP and exits 0 when Playwright is absent.
 *
 * Standalone CommonJS: node tests/simulator_round_verify.js
 */
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const NODE = process.execPath;
const { DEVICES, deviceIds } = require('../tools/simulator/devices');
const REFERENCE = [
  'app_manager', 'contacts_card', 'contacts_list', 'crypto_check', 'files',
  'inbox_swipe', 'settings', 'wordle', 'wordring',
];
const SQUARE_BASELINE = ['counter', 'files', 'device_monitor', 'shell_demo'];
let failures = 0;

function run(args, env = {}) {
  return spawnSync(NODE, args, {
    cwd: ROOT, encoding: 'utf8', timeout: 60000,
    env: { ...process.env, ...env },
  });
}
function case_(name, fn) {
  try { fn(); console.log('PASS ' + name); }
  catch (e) { failures++; console.error('FAIL ' + name + ': ' + e.message); }
}
const parsePlan = out => {
  const plan = { device: null, group: null, apps: [] };
  for (const line of out.split('\n')) {
    const device = line.match(/^device=(\S+) (\d+)x(\d+) (\w+)$/);
    if (device) { plan.device = device[1]; plan.w = Number(device[2]); plan.h = Number(device[3]); plan.shape = device[4]; }
    const group = line.match(/^group=(\w+)$/);
    if (group) plan.group = group[1];
    const app = line.match(/^app=(\S+) port=(\d+) marker="(.*)"$/);
    if (app) plan.apps.push({ id: app[1], port: Number(app[2]), marker: app[3] });
  }
  return plan;
};

// 1. scripts exist
case_('scripts exist', () => {
  for (const rel of ['tools/simulator/verify.js', 'tools/gallery/verify.js', 'tools/simulator/devices.js']) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), rel + ' missing');
    assert.ok(fs.statSync(path.join(ROOT, rel)).size > 500, rel + ' looks empty');
  }
});

// 2. unknown device exits 2 without touching Playwright
case_('unknown device exits 2', () => {
  const result = run(['tools/simulator/verify.js', '--device=bogus'], { PLAYWRIGHT_MODULE: '/nonexistent/pw' });
  assert.equal(result.status, 2, 'status=' + result.status + ' stderr=' + result.stderr.trim());
  assert.match(result.stderr, /unknown device 'bogus'/);
  for (const id of deviceIds()) assert.ok(result.stderr.includes(id), 'valid id ' + id + ' not listed');
  assert.doesNotMatch(result.stdout + result.stderr, /MODULE_NOT_FOUND/, 'arg parsing ran after the Playwright import');
});

// 3. every device has a plan; round is the reference set
case_('device plans', () => {
  for (const id of deviceIds()) {
    const plan = parsePlan(run(['tools/simulator/verify.js', `--device=${id}`, '--dry-run']).stdout);
    assert.equal(plan.device, id, 'device line for ' + id);
    assert.equal(plan.w, DEVICES[id].w);
    assert.equal(plan.h, DEVICES[id].h);
    assert.equal(plan.shape, DEVICES[id].shape);
    assert.equal(plan.group, DEVICES[id].shape === 'round' ? 'round' : 'square');
    const ids = plan.apps.map(a => a.id);
    if (DEVICES[id].shape === 'round') {
      assert.deepEqual(ids, REFERENCE, 'round group apps');
      for (const app of plan.apps) assert.ok(app.marker.length > 0, app.id + ' has no marker');
    } else {
      assert.deepEqual(ids, SQUARE_BASELINE, 'square baseline apps');
    }
    const ports = plan.apps.map(a => a.port);
    assert.equal(new Set(ports).size, ports.length, 'duplicate ports in ' + id + ' plan');
  }
});

// 4. LUME_SIM_DEVICE is the fallback when --device is absent
case_('env fallback', () => {
  const plan = parsePlan(run(['tools/simulator/verify.js', '--dry-run'], { LUME_SIM_DEVICE: 'round466' }).stdout);
  assert.equal(plan.device, 'round466');
  assert.equal(plan.group, 'round');
});

// 5. round markers still match the capture table
case_('markers match capture_shots', () => {
  const source = fs.readFileSync(path.join(ROOT, 'scripts/capture_shots.js'), 'utf8');
  const plan = parsePlan(run(['tools/simulator/verify.js', '--device=round466', '--dry-run']).stdout);
  for (const app of plan.apps) {
    assert.ok(source.includes(`id: '${app.id}'`), app.id + ' missing from capture_shots CAPTURE');
    assert.ok(source.includes(`marker: '${app.marker}'`), app.id + ' marker drifted from capture_shots CAPTURE');
  }
});

// 6. the gallery HTML carries the same contract the browser gate asserts
case_('gallery HTML contract', () => {
  const html = fs.readFileSync(path.join(ROOT, 'website/examples.html'), 'utf8');
  const cards = [...html.matchAll(/<div class="example-thumb" data-shot-device="([^"]+)">([\s\S]*?)<\/div>/g)];
  assert.ok(cards.length >= REFERENCE.length, 'device cards in examples.html');
  const seen = new Set();
  let squareCards = 0;
  for (const [, device, body] of cards) {
    assert.ok(deviceIds().includes(device), 'unknown data-shot-device ' + device);
    const alt = body.match(/alt="([^"]*)"/);
    const pill = body.match(/<span class="shot-tag">([^<]*)<\/span>/);
    const src = body.match(/src="assets\/shots\/([^"]+)\.webp"/);
    assert.ok(alt, 'alt missing on a ' + device + ' card');
    assert.ok(src, 'shot src missing');
    if (device === 'round466') {
      assert.ok(alt[1].includes('466x466 round panel'), 'alt fragment missing: ' + alt[1]);
      assert.ok(pill && pill[1].trim() === 'host sim 466 round', 'pill: ' + (pill && pill[1]));
      seen.add(src[1]);
    } else {
      assert.ok(alt[1].includes('480x480 square panel'), 'alt fragment missing: ' + alt[1]);
      assert.ok(pill && pill[1].trim() === 'host sim 480 square', 'pill: ' + (pill && pill[1]));
      squareCards++;
    }
  }
  assert.deepEqual([...seen].sort(), [...REFERENCE].sort(), 'round cards must be the reference set');
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'website/assets/shots/manifest.json'), 'utf8'));
  const squareManifest = Object.keys(manifest).filter(id => manifest[id].device === 'square480').length;
  assert.equal(squareCards, squareManifest, 'square cards must match the square manifest entries');
  const otherDevices = [...html.matchAll(/data-shot-device="([^"]+)"/g)].map(m => m[1]).filter(id => !deviceIds().includes(id));
  assert.deepEqual(otherDevices, [], 'unknown data-shot-device values: ' + otherDevices.join(', '));
});

// 7. the gallery gate degrades to SKIP without Playwright
case_('gallery gate skips cleanly', () => {
  const result = run(['tools/gallery/verify.js'], { PLAYWRIGHT_MODULE: '/nonexistent/pw' });
  assert.equal(result.status, 0, 'status=' + result.status + ' stderr=' + result.stderr.trim());
  assert.match(result.stdout, /^SKIP gallery round cards/m);
});

if (failures) {
  console.error(`${failures} failure(s)`);
  process.exitCode = 1;
} else {
  console.log('simulator round verify: all cases PASS');
}
