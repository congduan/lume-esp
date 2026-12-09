/* r398: host simulator device profile contract.
 *
 * The browser simulator used to render every app at 480x480 square, so the
 * wrist layouts (which branch on `__lumeScreen.shape === 'round'` / w === 466)
 * were never exercised in the preview or in any screenshot. This harness locks
 * the profile plumbing end to end without a browser:
 *
 *   1. default: GET /device is the 480 square profile and the served HTML
 *      carries the same numbers in `window.__LUME_DEVICE`;
 *   2. LUME_SIM_DEVICE=round466: 466 round in both places;
 *   3. an unknown device id exits 2 and names the valid ids;
 *   4. the page contract (`#device`) survives the injected head script.
 *
 * Standalone CommonJS: node tests/sim_device_profile.js
 */
'use strict';

const assert = require('node:assert/strict');
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const APP = 'examples/app_manager/app.js';
const VALID = ['square480', 'round466'];

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function startSim(env) {
  const base = { ...process.env };
  delete base.LUME_SIM_DEVICE;
  delete base.LUME_SIM_APPS;
  const child = spawn(process.execPath, ['tools/simulator/sim.js', APP], {
    cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...base, ...env },
  });
  let output = '';
  child.stdout.on('data', b => output += b);
  child.stderr.on('data', b => output += b);
  return { child, output: () => output };
}

async function waitForServer(sim, port) {
  for (let n = 0; n < 150; n++) {
    if (sim.child.exitCode !== null) throw new Error(`simulator exited early\n${sim.output()}`);
    try {
      const response = await fetch(`http://127.0.0.1:${port}/device`);
      if (response.ok) return response;
    } catch { /* not listening yet */ }
    await sleep(100);
  }
  throw new Error(`simulator did not answer on port ${port}\n${sim.output()}`);
}

async function stop(sim) {
  if (sim.child.exitCode === null) {
    sim.child.kill('SIGKILL');
    await new Promise(resolve => sim.child.once('exit', resolve));
  }
}

(async () => {
  // 1. Default profile: 480 square, in the API and in the served page.
  let port = await freePort();
  let sim = startSim({ LUME_SIM_PORT: String(port) });
  try {
    const response = await waitForServer(sim, port);
    assert.deepEqual(await response.json(), { id: 'square480', w: 480, h: 480, shape: 'square' });
    assert.match(sim.output(), /host simulator device=square480 480x480 square/);
    const html = await (await fetch(`http://127.0.0.1:${port}/`)).text();
    assert.ok(html.includes('window.__LUME_DEVICE'), 'served page must carry window.__LUME_DEVICE');
    assert.ok(html.includes('"id":"square480"') && html.includes('"w":480') &&
      html.includes('"h":480') && html.includes('"shape":"square"'),
      `served page device payload is wrong:\n${html.slice(0, 400)}`);
    console.log('PASS default device is square480 480x480 in /device, page payload and startup line');
  } finally {
    await stop(sim);
  }

  // 2. Round profile: 466 round.
  port = await freePort();
  sim = startSim({ LUME_SIM_PORT: String(port), LUME_SIM_DEVICE: 'round466' });
  try {
    const response = await waitForServer(sim, port);
    assert.deepEqual(await response.json(), { id: 'round466', w: 466, h: 466, shape: 'round' });
    assert.match(sim.output(), /host simulator device=round466 466x466 round/);
    const html = await (await fetch(`http://127.0.0.1:${port}/`)).text();
    assert.ok(html.includes('"id":"round466"') && html.includes('"w":466') && html.includes('"shape":"round"'),
      'served page must carry the 466 round payload');
    console.log('PASS LUME_SIM_DEVICE=round466 yields 466x466 round in /device and page payload');
  } finally {
    await stop(sim);
  }

  // 3. Unknown ids are a hard error, never a silent 480 fallback.
  port = await freePort();
  sim = startSim({ LUME_SIM_PORT: String(port), LUME_SIM_DEVICE: 'bogus' });
  try {
    const code = await new Promise(resolve => sim.child.once('exit', resolve));
    assert.equal(code, 2, `unknown device must exit 2, got ${code}\n${sim.output()}`);
    assert.match(sim.output(), /unknown LUME_SIM_DEVICE 'bogus'/);
    for (const id of VALID) assert.ok(sim.output().includes(id), `error must name valid id ${id}`);
    console.log('PASS unknown LUME_SIM_DEVICE exits 2 and names both valid ids');
  } finally {
    await stop(sim);
  }

  // 4. The injected head script must not break the page contract.
  port = await freePort();
  sim = startSim({ LUME_SIM_PORT: String(port), LUME_SIM_DEVICE: 'round466' });
  try {
    await waitForServer(sim, port);
    const html = await (await fetch(`http://127.0.0.1:${port}/`)).text();
    assert.ok(html.includes('<div id="device"'), 'served page must keep #device');
    assert.ok(html.includes('src="/renderer.js"') && html.includes('src="/page.js"'),
      'served page must keep both script tags');
    assert.ok(/<script>window\.__LUME_DEVICE = \{[^<]*\};<\/script><title>/.test(html),
      'device payload must be injected before <title> as a head script');
    console.log('PASS served page keeps #device and both scripts around the injected profile');
  } finally {
    await stop(sim);
  }

  console.log('ALL SIM_DEVICE_PROFILE TESTS PASSED');
})().catch(e => {
  console.error(e.stack || String(e));
  process.exit(1);
});
