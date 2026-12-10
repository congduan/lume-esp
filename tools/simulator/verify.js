#!/usr/bin/env node
// Browser verification. Set PLAYWRIGHT_MODULE to an installed Playwright path.
//
// --device=<id> selects the host simulator profile (see tools/simulator/devices.js)
// and is passed to every `sim.js` child as LUME_SIM_DEVICE, so a cron/dispatch
// environment that lacks the variable still gets the requested profile.
// The default (square480) group is the historical baseline; the round466 group
// drives the nine wrist-native reference apps on the 1.75" round panel.
//
// node tools/simulator/verify.js --device=bogus        -> exit 2, no browser
// node tools/simulator/verify.js --device=round466 --dry-run -> print the plan
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const root = path.resolve(__dirname, '../..');
const { deviceIds, resolveDevice, DEFAULT_DEVICE } = require('./devices');

// ---------------------------------------------------------------- arguments
function parseDevice(argv) {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--device') return { id: argv[++i], explicit: true };
    if (arg.startsWith('--device=')) return { id: arg.slice('--device='.length), explicit: true };
  }
  return { id: process.env.LUME_SIM_DEVICE || DEFAULT_DEVICE, explicit: false };
}
const requested = parseDevice(process.argv.slice(2));
const deviceId = requested.id;
const profile = resolveDevice(deviceId);
if (!profile) {
  console.error(`unknown device '${deviceId}'; valid: ${deviceIds().join(', ')}`);
  process.exit(2);
}

// Square baseline: the four apps the r398 run asserted.
const SQUARE_APPS = [
  ['counter', 8766, 'TOTAL TAPS'], ['files', 8767, 'demo.txt'],
  ['device_monitor', 8768, 'LIVE / 2 Hz'], ['shell_demo', 8769, 'Shell demo'],
];
// Round group: the wrist-native reference set. Markers are copied verbatim from
// scripts/capture_shots.js CAPTURE so a blank frame can never pass here either.
const ROUND_APPS = [
  ['app_manager', 'apps installed'], ['contacts_card', 'Alice Chen'],
  ['contacts_list', 'Alice Chen'], ['crypto_check', 'Crypto Check'],
  ['files', 'demo.txt'], ['inbox_swipe', 'Build green'],
  ['settings', 'Settings'], ['wordle', 'DAY #'], ['wordring', 'STREAK'],
];
const ROUND_PORT_BASE = 8780;
const apps = profile.shape === 'round'
  ? ROUND_APPS.map(([app, marker], i) => [app, ROUND_PORT_BASE + i, marker])
  : SQUARE_APPS;

if (process.argv.includes('--dry-run')) {
  console.log(`device=${deviceId} ${profile.w}x${profile.h} ${profile.shape}`);
  console.log(`group=${profile.shape === 'round' ? 'round' : 'square'}`);
  for (const [app, port, marker] of apps) console.log(`app=${app} port=${port} marker=${JSON.stringify(marker)}`);
  process.exit(0);
}

const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const shots = path.join(root, 'artifacts/simulator');
const roundShots = path.join(shots, 'round');
fs.mkdirSync(shots, { recursive: true });
if (profile.shape === 'round') fs.mkdirSync(roundShots, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function server(app, port) {
  const child = spawn(process.execPath, ['tools/simulator/sim.js', `examples/${app}/app.js`],
    { cwd: root, env: { ...process.env, LUME_SIM_DEVICE: deviceId, LUME_SIM_PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  child.stdout.on('data', b => output += b);
  child.stderr.on('data', b => output += b);
  for (let n = 0; n < 50; n++) {
    if (output.includes('Host Simulator http://')) return child;
    if (child.exitCode !== null) throw Error(output);
    await sleep(100);
  }
  throw Error('server timeout: ' + output);
}
(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 600, height: 640 }, deviceScaleFactor: 1 });
    // Unit cases use the real DOM and canvas, independent of any example app.
    await page.goto('about:blank');
    await page.addScriptTag({ path: path.join(__dirname, 'renderer.js') });
    const unit = await page.evaluate(() => {
      const host = document.createElement('div'); document.body.append(host);
      const r = new LumeRenderer(host);
      r.replay([['create',1,0,0,0,0],['create',2,1,1,0,0],['attr',2,0,'hello']]);
      const create = host.querySelector('[data-node-id="1"] [data-node-id="2"]').textContent === 'hello';
      r.replay([['attr',1,7,1],['attr',1,8,3],['attr',1,9,2],['attr',1,10,8],['attr',1,16,100],['attr',1,14,0xabcdef]]);
      const style = r.nodes.get(1).style;
      const attr = style.flexDirection === 'column' && style.justifyContent === 'space-between' && style.alignItems === 'center' && style.padding === '8px' && style.width === '100%' && style.borderColor === 'rgb(171, 205, 239)';
      r.apply(['animate',1,15,255,128,300,2]);
      const animate = Math.abs(Number(style.opacity) - 128/255) < .001 && style.transition.includes('300ms ease-out');
      r.apply(['create',3,3,1,8,8]); r.apply(['draw',3,1,0,0,8,8,0xff0000,1]);
      const canvas = [...r.nodes.get(3).getContext('2d').getImageData(2,2,1,1).data].join(',') === '255,0,0,255';
      r.apply(['remove',1]);
      const remove = host.children.length === 0 && r.nodes.size === 0;
      return { create, attr, remove, animate, canvas };
    });
    for (const [name, okay] of Object.entries(unit)) { assert.ok(okay, name); console.log('PASS renderer ' + name); }

    if (profile.shape === 'round') {
      // ---- round466 group: geometry comes from /device + the live DOM.
      for (const [app, port, marker] of apps) {
        const child = await server(app, port);
        try {
          const info = await (await fetch(`http://localhost:${port}/device`)).json();
          assert.equal(info.id, deviceId, app + ' device id');
          assert.deepEqual([info.w, info.h, info.shape], [profile.w, profile.h, 'round'], app + ' /device payload');
          await page.goto(`http://localhost:${port}/`);
          await page.locator('#device [data-node-id]').first().waitFor({ state: 'attached' });
          await page.getByText(marker, { exact: false }).first().waitFor({ timeout: 8000 });
          const geo = await page.evaluate(() => {
            const el = document.getElementById('device');
            const box = el.getBoundingClientRect();
            return {
              shape: el.dataset.shape, device: el.dataset.device, w: box.width, h: box.height,
              radius: getComputedStyle(el).borderRadius,
            };
          });
          assert.equal(geo.shape, 'round', app + ' dataset.shape');
          assert.equal(geo.device, deviceId, app + ' dataset.device');
          assert.ok(Math.abs(geo.w - profile.w) <= 4 && Math.abs(geo.h - profile.h) <= 4, app + ` box ${geo.w}x${geo.h}`);
          const radii = geo.radius.split('/')[0].trim().split(/\s+/);
          // Chromium reports a percentage radius verbatim ("50%") and pixels otherwise.
          const roundClip = radii.every(v => v.trim().endsWith('%')
            ? parseFloat(v) >= 49.5
            : Math.abs(parseFloat(v) - geo.w / 2) <= 4);
          assert.ok(roundClip, app + ' round clip ' + geo.radius);
          const count = await page.locator('#device [data-node-id]').count();
          assert.ok(count >= 4, app + ' nodes=' + count);
          await page.locator('#device').screenshot({ path: path.join(roundShots, app + '.png') });
          console.log(`PASS ${app} device=${deviceId} box=${Math.round(geo.w)}x${Math.round(geo.h)} radius=${geo.radius} nodes=${count} marker=${JSON.stringify(marker)} screenshot=artifacts/simulator/round/${app}.png`);
        } finally { child.kill('SIGTERM'); }
      }
    } else {
      for (const [app, port, expected] of SQUARE_APPS) {
        const child = await server(app, port);
        try {
          await page.goto(`http://localhost:${port}/`);
          await page.locator('#device [data-node-id]').first().waitFor({ state: 'attached' });
          await page.getByText(expected, { exact: false }).first().waitFor({ timeout: 5000 });
          const count = await page.locator('#device [data-node-id]').count();
          assert.ok(count >= 6, app + ' nodes');
          if (app === 'counter') {
            await page.getByText('Add one', { exact: true }).click();
            await page.getByText('1', { exact: true }).waitFor();
          }
          if (app === 'device_monitor') {
            assert.ok(await page.locator('#device canvas').count() >= 2, 'monitor gauges');
            assert.ok(await page.getByText('Device', { exact: true }).count(), 'monitor title');
          }
          if (app === 'shell_demo') {
            assert.ok(await page.getByText('page 1 / 3', { exact: true }).count(), 'StatusBar and page rendered');
            const edges = await (await fetch(`http://localhost:${port}/messages`)).json();
            const gids = edges.messages.filter(m => m[0] === 'gesture').map(m => m[1]);
            const edge = gids[gids.length - 1]; // right-edge strip (registered last by EdgeNavigation)
            const inject = input => fetch(`http://localhost:${port}/input`, {
              method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input),
            });
            const swipeLeft = async () => {
              await inject({ type: 'gesture', id: edge, kind: 0, x: 470, y: 200, t: 0 });
              await inject({ type: 'gesture', id: edge, kind: 1, x: 380, y: 200, t: 50 });
              await inject({ type: 'gesture', id: edge, kind: 2, x: 380, y: 200, t: 100 });
            };
            await swipeLeft();
            await page.waitForTimeout(250);
            assert.ok(await page.locator('#device canvas').count() >= 2, 'EdgeNavigation indicator canvas');
            await page.locator('#device').screenshot({ path: path.join(shots, 'EdgeNavigation.png') });
            await swipeLeft();
            await page.getByText('page 3 / 3', { exact: true }).waitFor();
            console.log('PASS shell_demo injected edge swipe advances page screenshot=artifacts/simulator/EdgeNavigation.png');
          }
          await page.locator('#device').screenshot({ path: path.join(shots, app + '.png') });
          if (app === 'shell_demo') await page.locator('#device').screenshot({ path: path.join(shots, 'StatusBar.png') });
          console.log(`PASS ${app} DOM nodes=${count} expected=${JSON.stringify(expected)} screenshot=artifacts/simulator/${app}.png`);
        } finally { child.kill('SIGTERM'); }
      }
    }
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
