/*
 * r271 host harness for examples/sparkline_demo (app-level wiring gap).
 * Standalone CommonJS: node tests/sparkline_demo.js
 *
 * tests/shell_sparkline.js covers the component; this harness runs the real
 * demo app and asserts the wiring: three charts, 3-series precedence, a
 * fixed-width 300 ms timer window and PAUSE/RESUME button state. Host only.
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { runApp } = require('./lib/prelude_runner');

const shell = fs.readFileSync('runtime/shell.js', 'utf8');
const source = fs.readFileSync('examples/sparkline_demo/app.js', 'utf8')
  .replace(/^\s*import\s+[^;]+;\s*$/gm, '');
let cases = 0;
function check(name, fn) { fn(); cases++; console.log('PASS sparkline_demo ' + name); }
function app() { return runApp(shell + '\n' + source); }
function segs(s, id) {
  return s.messages.filter(m => m[0] === 'batch' && m[1] === id)
    .reduce((n, m) => n + m[2].length / 6, 0);
}
function text(s, name) {
  const hit = s.messages.filter(m => m[0] === 'attr' && m[3] === name).at(-1);
  assert.ok(hit, 'missing button label ' + name);
  return hit[1];
}

check('the real app mounts three distinct sparkline canvases', () => {
  const s = app();
  const d = s.ctx.sparklineDemo;
  assert.equal(s.messages.filter(m => m[0] === 'create' && m[2] === 3).length, 3);
  assert.ok(new Set([d.staticSpark, d.liveSpark, d.filledSpark]).size === 3);
  assert.ok(segs(s, d.staticSpark) >= 12, 'three six-point series draw 15 segments');
  assert.ok(segs(s, d.liveSpark) > 0 && segs(s, d.filledSpark) > 0);
  assert.ok(s.messages.some(m => m[0] === 'draw' && m[1] === d.liveSpark && m[2] === 6),
    'live chart marks the last sample');
});

check('the 300 ms timer keeps a fixed-width window and updates the N label', () => {
  const s = app();
  const d = s.ctx.sparklineDemo;
  const base = Date.now();
  const before = d.liveData().slice();
  vm.runInContext('lume._nowMs = () => ' + (base + 1000) + '; __lume_tick();', s.ctx);
  const after = d.liveData().slice();
  assert.notDeepEqual(after, before, 'a timer tick pushed a new sample');
  assert.equal(after.length, 8, 'window width stays 8');
  assert.deepEqual(after.slice(0, 7), before.slice(1), 'oldest sample dropped');
  assert.equal(s.ctx.tick, 1);
  const nLabel = s.messages.filter(m => m[0] === 'attr' && /^N=\d+$/.test(String(m[3]))).at(-1);
  assert.equal(nLabel[3], 'N=8');
  assert.ok(segs(s, d.liveSpark) > 0, 'the live chart repainted');
});

check('PAUSE stops the stream and the button becomes RESUME', () => {
  const s = app();
  const d = s.ctx.sparklineDemo;
  const base = Date.now();
  s.press(text(s, 'PAUSE'));
  assert.equal(d.paused(), true);
  const frozen = d.liveData().slice();
  vm.runInContext('lume._nowMs = () => ' + (base + 2000) + '; __lume_tick();', s.ctx);
  assert.deepEqual(d.liveData().slice(), frozen, 'paused app did not push');
  assert.ok(s.messages.some(m => m[0] === 'attr' && m[3] === 'RESUME'));
  s.press(text(s, 'RESUME'));
  assert.equal(d.paused(), false);
  vm.runInContext('lume._nowMs = () => ' + (base + 3000) + '; __lume_tick();', s.ctx);
  assert.notDeepEqual(d.liveData().slice(), frozen, 'resume restarts the stream');
});

check('the three charts use their declared geometry inside the safe square', () => {
  const s = app();
  const creates = s.messages.filter(m => m[0] === 'create' && m[2] === 3);
  assert.deepEqual(creates.map(m => [m[4], m[5]]), [[392, 60], [392, 60], [392, 60]],
    'all three charts are 392x60');
  assert.ok(s.messages.some(m => m[0] === 'attr' && m[3] === 'FILLED / MIN 0 MAX 100'));
  assert.ok(!s.messages.some(m => JSON.stringify(m).includes('NaN')));
});

console.log('ALL SPARKLINE_DEMO CASES PASSED (' + cases + ')');
