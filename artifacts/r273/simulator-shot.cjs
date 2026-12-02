'use strict';
// Spawn the host simulator, capture a Playwright screenshot of the live
// fluid_sph canvas, then shut the simulator down. Run with NODE_PATH pointing
// at the npx playwright install (see docs/r273-report.md).
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');

const root = '/home/ubuntu/lume';
const out = path.join(root, 'artifacts/r273');
const port = 8876;
const child = spawn(process.execPath,
  [path.join(root, 'tools/simulator/sim.js'), 'examples/fluid_sph/app.js'],
  { cwd: root, env: { ...process.env, LUME_SIM_PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });
let ready = false;
child.stdout.on('data', chunk => {
  process.stdout.write('[sim] ' + chunk);
  if (String(chunk).includes('Lume Host Simulator')) ready = true;
});
child.stderr.on('data', chunk => process.stderr.write('[sim:err] ' + chunk));

async function waitReady() {
  for (let i = 0; i < 100 && !ready; i++) await new Promise(r => setTimeout(r, 100));
  if (!ready) throw new Error('simulator did not start');
}

(async () => {
  await waitReady();
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 760 } });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded' });
    await page.locator('#device canvas').first().waitFor();
    await page.waitForTimeout(2500);
    const probe = await page.locator('#device canvas').first().evaluate(canvas => {
      const ctx = canvas.getContext('2d');
      const bits = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const colors = new Set();
      for (let i = 0; i < bits.length; i += 4 * 97) {
        colors.add(bits[i] + ',' + bits[i + 1] + ',' + bits[i + 2]);
      }
      return { w: canvas.width, h: canvas.height, distinctColors: colors.size };
    });
    await page.locator('#device').screenshot({ path: path.join(out, 'simulator-fluid-sph.png') });
    console.log('PASS simulator canvas', JSON.stringify(probe));
    if (probe.distinctColors < 3) throw new Error('canvas has no particle colour variation');
    if (errors.length) throw new Error('page errors: ' + errors.join('; '));
    fs.writeFileSync(path.join(out, 'simulator-probe.json'), JSON.stringify(probe, null, 2) + '\n');
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e); process.exitCode = 1; })
  .finally(() => { child.kill('SIGTERM'); });
