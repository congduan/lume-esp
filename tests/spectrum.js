/* r244: native lume.fft path (spectrum_music precedent). Synthetic PCM stands
 * in for the emu's ES7210 register stub; call args and the no-downgrade branch
 * are asserted, but no ESP32-S3 millisecond number is claimed. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { buildSync } = require('../tools/lume/node_modules/esbuild');
const { runApp } = require('./lib/prelude_runner');
const vm = require('node:vm');
function pcm(n, tones) {
  const b = new ArrayBuffer(n * 4), v = new DataView(b);
  for (let i = 0; i < n; i++) {
    const x = tones.reduce((a, t) => a + t[1] * Math.sin(2 * Math.PI * t[0] * i / n), 0);
    const s = Math.round(Math.max(-1, Math.min(1, x)) * 32767);
    v.setInt16(i * 4, s, true); v.setInt16(i * 4 + 2, s, true);
  }
  return b;
}
function dcPcm(n, value) {
  const b = new ArrayBuffer(n * 4), v = new DataView(b);
  const s = Math.round(Math.max(-1, Math.min(1, value)) * 32767);
  for (let i = 0; i < n; i++) {
    v.setInt16(i * 4, s, true); v.setInt16(i * 4 + 2, s, true);
  }
  return b;
}
let checks = 0;
function check(name, fn) { fn(); checks++; console.log('PASS spectrum ' + name); }
const APP = fs.readFileSync('examples/spectrum/app.js', 'utf8');
let active = false, sampleCount = 0, stopped = 0, drop = 0;
const logs = [];
const ui = runApp(APP, { onLog: s => logs.push(s), audio: {
  _recordStream: n => { active = true; sampleCount = n; return 0; },
  _stopStream: () => { active = false; stopped++; return 0; },
  recordStreamDropped: () => drop,
} });
/* Inject/spy the native fft stub the app now calls (prelude_runner's fftStub). */
const realfftCalls = [], magnitudeCalls = [];
const nativeRealfft = ui.lume.fft.realfft, nativeMagnitude = ui.lume.fft.magnitude;
ui.lume.fft.realfft = function (re, out) {
  realfftCalls.push([re.length, out === undefined ? null : out.length]);
  return nativeRealfft(re, out);
};
ui.lume.fft.magnitude = function (out, re, im) {
  magnitudeCalls.push([out.length, re.length, im === undefined ? null : im.length]);
  return nativeMagnitude(out, re, im);
};
const rootId = ui.messages.findLast(m => m[0] === 'gesture')[1];
function tap() { ui.gesture(rootId, 0, 100, 200, 0); ui.gesture(rootId, 2, 100, 200, 100); }

check('tap starts one 1024-frame stream', () => { tap(); assert.equal(active, true); assert.equal(sampleCount, 1024); });
check('native FFT keeps 512; no JS auto-downgrade', () => {
  ui.ctx.__lume_dispatchAudioChunk(pcm(512, [[16, .8]]), 512);
  assert.equal(ui.ctx.specN, 512, 'specN must stay 512');
  assert.deepEqual(realfftCalls[realfftCalls.length - 1], [512, null]);
  assert.deepEqual(magnitudeCalls[magnitudeCalls.length - 1], [256, 512, null]);
  assert.ok(ui.ctx.specHud().indexOf('512') >= 0, ui.ctx.specHud());
});
check('single sine peak, VU and coherent-gain bar level', () => {
  assert.ok(Math.abs(ui.ctx.specPeakHz - 500) <= 31.25, String(ui.ctx.specPeakHz));
  assert.ok(ui.ctx.specVu() > 0.5 && ui.ctx.specVu() < 0.62, String(ui.ctx.specVu()));
  assert.equal(ui.ctx.specLevels.length, 32);
  assert.ok(Math.max(...ui.ctx.specLevels) > 0.8, String(Math.max(...ui.ctx.specLevels)));
});
check('two tones produce two separated hot bars', () => {
  ui.ctx.__lume_dispatchAudioChunk(pcm(512, [[12, .5], [60, .35]]), 512);
  const hot = ui.ctx.specLevels.map((v, i) => [v, i]).filter(x => x[0] > 0.6);
  assert.ok(hot.length >= 2, JSON.stringify(hot));
  assert.ok(hot[hot.length - 1][1] - hot[0][1] >= 5, JSON.stringify(hot));
});
check('log groups strictly advance', () => {
  const g = ui.ctx.specGroupBounds(512, 32);
  assert.equal(g.length, 32);
  assert.equal(g[0][0], 1); assert.equal(g[31][1], 256);
  assert.ok(g.every((v, i) => v[1] > v[0] && (!i || v[0] === g[i - 1][1])));
});
check('callback does not redraw canvas', () => {
  const before = ui.messages.filter(m => m[0] === 'invalidate').length;
  ui.ctx.__lume_dispatchAudioChunk(pcm(1024, [[32, .8]]), 1024);
  const after = ui.messages.filter(m => m[0] === 'invalidate').length;
  assert.equal(after, before);
});
check('timer signal drives 400x200 dirty rect', () => {
  vm.runInContext('__lume_tick()', ui.ctx);
  const a = ui.messages.filter(m => m[0] === 'invalidate');
  assert.ok(a.some(m => m.length === 6 && m[2] === 0 && m[3] === 0 && m[4] === 400 && m[5] === 200));
});
check('drop count and SPEC serial event', () => {
  drop = 3;
  ui.lume._nowMs = () => Date.now() + 1100;
  vm.runInContext('__lume_tick()', ui.ctx);
  assert.ok(logs.some(s => /^SPEC fps=\d+ drop=3 peak=\d+$/.test(s)));
});
check('stopStream clears callback and capture', () => {
  tap(); assert.equal(active, false); assert.equal(stopped, 1);
  const count = ui.messages.length;
  ui.ctx.__lume_dispatchAudioChunk(pcm(1024, [[32, .8]]), 1024);
  assert.equal(ui.messages.length, count);
});
check('native FFT error leaves last frame intact', () => {
  ui.lume.fft.realfft = () => -1;
  const before = ui.ctx.specLevels.slice();
  ui.ctx.__lume_dispatchAudioChunk(pcm(512, [[24, .8]]), 512);
  assert.deepEqual(ui.ctx.specLevels, before);
  assert.equal(ui.ctx.specN, 512);
  ui.lume.fft.realfft = nativeRealfft;
});
check('bundles with no local fft.js dependency', () => {
  const out = buildSync({ entryPoints: ['examples/spectrum/app.js'], bundle: true,
    format: 'iife', platform: 'neutral', write: false }).outputFiles[0].text;
  assert.ok(out.length > 0 && !out.includes("require('./fft.js')"));
});
check('stateful DC blocker converges across chunks', () => {
  if (!active) tap();
  assert.equal(active, true);
  /* Fresh state: the gold sequence assumes iirInit at the first DC chunk. */
  vm.runInContext('lume.dsp.iirInit(specDcState, specDcCoef)', ui.ctx);
  const gold = [0.000601, -0.000668, 0.000072, -0.000006, 0];
  const means = [];
  for (let k = 0; k < gold.length; k++) {
    ui.ctx.__lume_dispatchAudioChunk(dcPcm(512, 0.1), 512);
    const filtered = ui.ctx.specMono.subarray(0, 512);
    let sum = 0;
    for (let i = 0; i < 512; i++) sum += filtered[i];
    means.push(sum / 512);
  }
  /* 5e-6 covers the Float32-coefficient rounding delta vs the double-coefficient
   * r245 gold plus int16 PCM quantisation of the 0.1 DC input. */
  for (let k = 0; k < gold.length; k++)
    assert.ok(Math.abs(means[k] - gold[k]) < 5e-6,
              'chunk ' + k + ' mean ' + means[k] + ' vs gold ' + gold[k]);
  assert.ok(Math.abs(means[means.length - 1]) < 5e-6, 'residual DC converges to zero');
});
assert.equal(checks, 12);
