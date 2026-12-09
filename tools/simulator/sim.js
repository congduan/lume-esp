#!/usr/bin/env node
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { runApp } = require('../../tests/lib/prelude_runner');
const { buildSync } = require('../lume/node_modules/esbuild');
const { deviceIds, resolveDevice, DEFAULT_DEVICE } = require('./devices');

const appPath = path.resolve(process.argv[2] || '');
if (!process.argv[2] || !fs.existsSync(appPath)) {
  console.error('usage: node tools/simulator/sim.js <app.js>'); process.exit(1);
}
// LUME_SIM_DEVICE selects the host preview profile (geometry + panel shape).
// Unknown ids are a hard error: silently falling back to 480 square would make
// a wrist layout look correct while never being exercised.
const deviceId = process.env.LUME_SIM_DEVICE || DEFAULT_DEVICE;
const device = resolveDevice(deviceId);
if (!device) {
  console.error(`unknown LUME_SIM_DEVICE '${deviceId}'; valid: ${deviceIds().join(', ')}`);
  process.exit(2);
}
const screen = { w: device.w, h: device.h, shape: device.shape };
const port = Number(process.env.LUME_SIM_PORT || 8765);
let generation = 0, messages = [], session, error = null;
let micActive = false, micSamples = 1024, micPhase = 0, micDropped = 0;
function syntheticPcm(samples) {
  const pcm = new ArrayBuffer(samples * 4), v = new DataView(pcm);
  for (let i = 0; i < samples; i++) {
    const s = Math.round(15000 * Math.sin(micPhase));
    micPhase += 2 * Math.PI * 440 / 16000;
    v.setInt16(i * 4, s, true); v.setInt16(i * 4 + 2, s, true);
  }
  return pcm;
}
// Opt-in host app store seed: LUME_SIM_APPS='{"counter":{"label":"Counter"}}'.
// Used by scripts/capture_shots.js so apps that read lume.apps.entries() (e.g.
// app_manager) render real rows instead of the empty store. Unset in normal
// use, so every existing harness keeps the empty store.
let seedApps;
if (process.env.LUME_SIM_APPS) {
  try { seedApps = JSON.parse(process.env.LUME_SIM_APPS); }
  catch { console.error('LUME_SIM_APPS is not valid JSON; ignoring'); }
}
function reload() {
  generation++;
  micActive = false; micDropped = 0;
  messages = []; error = null; session = undefined;
  try {
    const bundled = buildSync({ entryPoints: [appPath], bundle: true, format: 'iife',
      platform: 'neutral', target: 'es2020', write: false, charset: 'utf8' }).outputFiles[0].text;
    session = runApp(bundled, {
      filename: appPath,
      apps: seedApps,
      screen,
      audio: {
        _recordStream: n => { micSamples = n; micActive = true; return 0; },
        _stopStream: () => { micActive = false; return 0; },
        recordStreamDropped: () => micDropped,
      },
      onMessage: m => {
        messages.push(m);
        if (m[0] === 'remove') queueMicrotask(() => session?.removed(m[1]));
      },
      onLog: (...args) => console.log('[app]', ...args),
    });
    console.log(`sim loaded ${appPath}: ${messages.length} messages`);
  } catch (e) { error = e.stack || String(e); console.error(error); }
}
reload();
fs.watchFile(appPath, { interval: 300 }, (now, before) => { if (now.mtimeMs !== before.mtimeMs) reload(); });
const assets = { '/': ['index.html', 'text/html'], '/renderer.js': ['renderer.js', 'text/javascript'], '/page.js': ['page.js', 'text/javascript'] };
const deviceInfo = { id: deviceId, w: device.w, h: device.h, shape: device.shape };
// The profile must be known before the first frame, so inject it as a head
// script instead of asking the page to fetch it. index.html keeps its 480px
// CSS defaults as the no-JS fallback and is never rewritten on disk.
const indexHtml = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8').replace(
  '<title>',
  `<script>window.__LUME_DEVICE = ${JSON.stringify(deviceInfo)};</script><title>`);
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  if (req.method === 'GET' && url.pathname === '/device') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(deviceInfo)); return;
  }
  if (req.method === 'GET' && url.pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(indexHtml); return;
  }
  if (req.method === 'GET' && assets[url.pathname]) {
    const [file, type] = assets[url.pathname];
    res.writeHead(200, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(fs.readFileSync(path.join(__dirname, file))); return;
  }
  if (req.method === 'GET' && url.pathname === '/messages') {
    const since = Math.max(0, Number(url.searchParams.get('since') || 0));
    const same = Number(url.searchParams.get('generation')) === generation;
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ generation, reset: !same, messages: messages.slice(same ? since : 0), next: messages.length, error })); return;
  }
  if (req.method === 'POST' && url.pathname === '/input') {
    let body = '';
    for await (const chunk of req) { body += chunk; if (body.length > 4096) { res.writeHead(413); res.end(); return; } }
    try {
      const input = JSON.parse(body);
      if (!session || !Number.isInteger(input.id) || input.id < 0) throw Error('invalid node');
      if (input.type === 'press') session.press(input.id);
      else if (input.type === 'scroll') session.scroll(input.id, Math.max(0, Number(input.y) || 0));
      else if (input.type === 'gesture') session.gesture(input.id, input.kind, input.x, input.y, input.t, input.dir, input.cancelled);
      else throw Error('invalid input type');
      res.writeHead(204); res.end();
    } catch (e) { console.error(e); res.writeHead(400); res.end(String(e)); }
    return;
  }
  res.writeHead(404); res.end('Not found');
});
/* Dual-stack bind ('::' with IPv4-mapped addresses): 'localhost' resolves to
 * ::1 first on many systems, so an IPv4-only bind looks "unreachable". */
server.on('error', e => {
  if (e.code === 'EADDRINUSE')
    console.error(`port ${port} in use — start with LUME_SIM_PORT=<other> (conflict: ${e})`);
  else console.error(e);
  process.exit(1);
});
server.listen(port, '::', () => console.log(
  `host simulator device=${deviceId} ${device.w}x${device.h} ${device.shape}\n` +
  `Lume Host Simulator http://localhost:${port} (${appPath})`));
const ticker = setInterval(() => { if (session) try { vm.runInContext('__lume_tick()', session.ctx); } catch (e) { console.error(e); } }, 50);
const micTicker = setInterval(() => {
  if (micActive && session) try {
    session.ctx.__lume_dispatchAudioChunk(syntheticPcm(micSamples), micSamples);
  } catch (e) { console.error(e); micActive = false; }
}, 64);
process.on('SIGTERM', () => { clearInterval(ticker); clearInterval(micTicker); fs.unwatchFile(appPath); server.close(); });
