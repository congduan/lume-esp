#!/usr/bin/env node
/**
 * Capture gallery thumbnails for the wrist-native reference apps.
 *
 * These are HOST renders (tools/simulator + the shared prelude, DOM/CSS
 * renderer), not esp32sim firmware frames. The provenance is recorded in
 * website/assets/shots/manifest.json so nothing in the gallery can claim a
 * board capture. Older esp32sim shots are left untouched and stay out of the
 * manifest.
 *
 * Usage:
 *   PLAYWRIGHT_MODULE=/path/to/playwright-core node scripts/capture_shots.js            # all
 *   PLAYWRIGHT_MODULE=/path/to/playwright-core node scripts/capture_shots.js wordle     # subset
 *   node scripts/capture_shots.js --check                                               # no browser
 *
 * --device=<id> selects the host simulator profile for the capture run
 * (square480 default, see tools/simulator/devices.js) and is recorded in each
 * new manifest entry as `device`; older entries without the field stay valid.
 *
 * --check recomputes the recorded source hashes and exits 1 when an app (or the
 * runtime module it imports) changed after the shot was taken.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const { deviceIds, resolveDevice, DEFAULT_DEVICE } = require('../tools/simulator/devices');
const SHOTS = path.join(ROOT, 'website', 'assets', 'shots');
const MANIFEST = path.join(SHOTS, 'manifest.json');
const TMP = '/tmp/lume-shots';
const SIZE = 460;
const QUALITY = 88;
const MAX_BYTES = 64 * 1024;
const MIN_COLORS = 16;

// marker = text that must be on screen before the shot, so a blank or
// wrong-app frame can never be committed.
// canvas = marker replacement for pure-canvas apps that render no DOM text:
//          the frame must contain a canvas node inside #device, and the usual
//          colour-count floor still rejects a blank frame.
// seed   = host stand-in for lume.apps.entries() (app_manager reads installed apps).
const CAPTURE = [
  { id: 'app_manager', marker: 'apps installed',
    seed: { counter: { label: 'Counter' }, clock: { label: 'Clock' }, settings: { label: 'Settings' } } },
  { id: 'contacts_list', marker: 'Alice Chen' },
  { id: 'contacts_card', marker: 'Alice Chen' },
  { id: 'files', marker: 'demo.txt' },
  { id: 'inbox_swipe', marker: 'Build green' },
  { id: 'wordle', marker: 'DAY #' },
  { id: 'wordring', marker: 'STREAK' },
  { id: 'crypto_check', marker: 'Crypto Check' },
  { id: 'settings', marker: 'Settings' },
  // r401 coverage wave 1 - square480 default profile.
  { id: 'luna', canvas: true },
  { id: 'minesweeper', marker: 'MINESWEEPER' },
  { id: 'fishtank', canvas: true },
  { id: 'particles', marker: 'FLUID PARTICLES' },
  { id: 'spectrum', marker: 'LIVE SPECTRUM' },
  { id: 'plasma', canvas: true },
  { id: 'skyfire', marker: 'SKYFIRE' },
  { id: 'aurora_clock', canvas: true },
  { id: 'adc_meter', marker: 'ADC Voltmeter' },
  { id: 'img_view', marker: 'Image Scale' },
  { id: 'hr_monitor', marker: 'HR MONITOR' },
  { id: 'keyboard_demo', marker: 'ASCII QWERTY' },
  { id: 'timer_kit', canvas: true },
  { id: 'control_center', marker: 'Control Center' },
  { id: 'launcher_grid', marker: 'Clock' },
  { id: 'minigolf', marker: 'MINI GOLF' },
  { id: 'ipod_music', marker: 'LUME MUSIC' },
  { id: 'color_demo', marker: 'COLOR STUDIO' },
  { id: 'fitness', canvas: true },
  { id: 'simon', marker: 'SIMON' },
  { id: 'ai_chat', marker: 'Lume AI' },
  { id: 'fluid_sph', marker: 'SPH FLUID' },
  { id: 'sparkline_demo', marker: 'SPARKLINE DEMO' },
  { id: 'storybook', marker: 'STORYBOOK' },
  // r402 coverage wave 2 - square480 default profile.
  { id: 'clock_round', marker: '12' },
  { id: 'dashboard_round', canvas: true },
  { id: 'memory', marker: 'MEMORY' },
  { id: 'golf', marker: 'GOLF' },
  { id: 'voice_assistant', marker: 'LUME VOICE' },
  { id: 'spectrum_music', marker: 'GAIN' },
  { id: 'skycombat', canvas: true },
  { id: 'flapdot', marker: 'FLAPDOT' },
  { id: 'archive_view', marker: 'Archive Viewer' },
  { id: 'vec_demo', marker: 'Vector Physics' },
  { id: 'controls_demo', marker: 'CONTROLS DEMO' },
  { id: 'device_monitor', marker: 'Device' },
  { id: 'web_config', marker: 'Card settings' },
  { id: 'ws_echo', marker: 'WebSocket echo' },
  { id: 'list_reorder', marker: 'Grocery list' },
  { id: 'list_swipe', marker: 'Grocery list' },
  { id: 'frame_budget', marker: 'FRAME BUDGET' },
  { id: 'bezier_picker', marker: 'CUBIC-BEZIER' },
  { id: 'spring_tuner', marker: 'SPRING' },
  { id: 'compress_roundtrip', marker: 'DEFLATE ROUNDTRIP' },
  { id: 'actionsheet_demo', marker: 'ACTIONSHEET' },
  { id: 'text_field_demo', marker: 'TEXT FIELD DEMO' },
  { id: 'date_picker_demo', marker: 'DATE PICKER DEMO' },
  { id: 'tabs_demo', marker: 'TABS DEMO' },
];

const sha256 = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const sleep = ms => new Promise(r => setTimeout(r, ms));

function readManifest() {
  try { return JSON.parse(fs.readFileSync(MANIFEST, 'utf8')); } catch { return {}; }
}

function sourceHashes(entry) {
  const appFile = path.join(ROOT, 'examples', entry.id, 'app.js');
  if (!fs.existsSync(appFile)) throw new Error(`missing ${appFile}`);
  const out = { source_sha256: sha256(appFile) };
  const src = fs.readFileSync(appFile, 'utf8');
  for (const [spec, file] of [['runtime/wrist.js', 'wrist.js'], ['runtime/shell.js', 'shell.js']]) {
    if (src.includes(spec)) {
      out.runtime_sha256 = sha256(path.join(ROOT, 'runtime', file));
      out.runtime_module = spec;
    }
  }
  return out;
}

function check() {
  const manifest = readManifest();
  let stale = 0;
  for (const entry of CAPTURE) {
    const rec = manifest[entry.id];
    if (!rec) { console.log(`${entry.id}: missing from manifest`); stale++; continue; }
    const now = sourceHashes(entry);
    if (now.source_sha256 !== rec.source_sha256) { console.log(`${entry.id}: stale (app.js changed)`); stale++; continue; }
    if (now.runtime_sha256 !== rec.runtime_sha256) { console.log(`${entry.id}: stale (runtime module changed)`); stale++; continue; }
    const shot = path.join(SHOTS, `${entry.id}.webp`);
    if (!fs.existsSync(shot)) { console.log(`${entry.id}: stale (thumbnail deleted)`); stale++; continue; }
    if (sha256(shot) !== rec.webp_sha256) { console.log(`${entry.id}: stale (thumbnail replaced)`); stale++; continue; }
    console.log(`${entry.id}: ok ${rec.w} x ${rec.h}, ${rec.bytes} B, colors=${rec.colors}`);
  }
  console.log(stale ? `STALE ${stale}` : `OK ${CAPTURE.length} thumbnails`);
  return stale ? 1 : 0;
}

async function startServer(id, port, seed, deviceId) {
  const child = spawn(process.execPath, ['tools/simulator/sim.js', `examples/${id}/app.js`],
    { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, LUME_SIM_PORT: String(port), LUME_SIM_DEVICE: deviceId,
        ...(seed ? { LUME_SIM_APPS: JSON.stringify(seed) } : {}) } });
  let out = '';
  child.stdout.on('data', b => out += b);
  child.stderr.on('data', b => out += b);
  for (let n = 0; n < 80; n++) {
    if (out.includes('Host Simulator http://')) return child;
    if (child.exitCode !== null) throw new Error(`${id}: simulator exited\n${out}`);
    await sleep(100);
  }
  child.kill('SIGKILL');
  throw new Error(`${id}: simulator timeout\n${out}`);
}

function pngInfo(file) {
  const [w, h, colors] = execFileSync('identify', ['-format', '%w %h %k', file], { encoding: 'utf8' }).trim().split(/\s+/);
  return { w: Number(w), h: Number(h), colors: Number(colors) };
}

async function capture(entries, chromium, deviceId) {
  fs.mkdirSync(TMP, { recursive: true });
  fs.mkdirSync(SHOTS, { recursive: true });
  const manifest = readManifest();
  const browser = await chromium.launch({ headless: true });
  let port = 9300;
  try {
    for (const entry of entries) {
      port++;
      const child = await startServer(entry.id, port, entry.seed, deviceId);
      const page = await browser.newPage({ viewport: { width: 700, height: 760 }, deviceScaleFactor: 2 });
      try {
        await page.goto(`http://localhost:${port}/`);
        await page.locator('#device [data-node-id]').first().waitFor({ state: 'attached', timeout: 10000 });
        if (entry.canvas) {
          // Pure-canvas apps expose no DOM text; require a real canvas node and
          // rely on the colour-count floor below to reject a blank frame.
          await page.locator('#device canvas').first().waitFor({ state: 'attached', timeout: 8000 });
        } else {
          await page.getByText(entry.marker, { exact: false }).first().waitFor({ timeout: 8000 });
        }
        await sleep(700); // let entry animation / first measurement settle
        const png = path.join(TMP, `${entry.id}.png`);
        await page.locator('#device').screenshot({ path: png });
        const raw = pngInfo(png);
        if (raw.colors < MIN_COLORS) throw new Error(`${entry.id}: blank frame (${raw.colors} colors)`);
        const webp = path.join(SHOTS, `${entry.id}.webp`);
        execFileSync('convert', [png, '-resize', `${SIZE}x${SIZE}!`, '-quality', String(QUALITY), webp]);
        const shot = { w: SIZE, h: SIZE, colors: Number(execFileSync('identify', ['-format', '%k', webp], { encoding: 'utf8' }).trim()),
                       bytes: fs.statSync(webp).size, webp_sha256: sha256(webp), ...sourceHashes(entry),
                       captured_with: 'tools/simulator', captured_size: `${raw.w}x${raw.h}`, device: deviceId,
                       captured_at: new Date().toISOString() };
        if (shot.bytes > MAX_BYTES) throw new Error(`${entry.id}: ${shot.bytes} B over budget`);
        manifest[entry.id] = shot;
        console.log(`captured ${entry.id}: ${shot.captured_size} -> ${SIZE}x${SIZE}, ${shot.bytes} B, colors=${shot.colors}`);
      } finally {
        await page.close().catch(() => {});
        child.kill('SIGKILL');
        await sleep(150);
      }
    }
  } finally {
    await browser.close();
  }
  const sorted = {};
  for (const id of Object.keys(manifest).sort()) sorted[id] = manifest[id];
  fs.writeFileSync(MANIFEST, JSON.stringify(sorted, null, 2) + '\n');
  console.log(`manifest ${Object.keys(sorted).length} entries -> ${path.relative(ROOT, MANIFEST)}`);
}

(async () => {
  if (process.argv.includes('--check')) process.exit(check());
  const want = process.argv.slice(2).filter(a => !a.startsWith('-'));
  const entries = want.length ? CAPTURE.filter(e => want.includes(e.id)) : CAPTURE;
  const unknown = want.filter(id => !CAPTURE.some(e => e.id === id));
  if (unknown.length) { console.error(`unknown app(s): ${unknown.join(', ')}`); process.exit(2); }
  const deviceFlag = process.argv.slice(2).find(a => a.startsWith('--device='));
  const deviceId = deviceFlag ? deviceFlag.slice('--device='.length) : DEFAULT_DEVICE;
  if (!resolveDevice(deviceId)) {
    console.error(`unknown device '${deviceId}'; valid: ${deviceIds().join(', ')}`);
    process.exit(2);
  }
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
  await capture(entries, chromium, deviceId);
})().catch(e => { console.error(e.stack || String(e)); process.exit(1); });
