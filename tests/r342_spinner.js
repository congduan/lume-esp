/* r342 host harness for lume.ui.shell.Spinner: one Canvas, one shared 16ms
 * interval, arc rotation, token/hex colours, visible-driven frame stopping,
 * signal label and the shell dispose/PAUS chain. Standalone CommonJS.
 *
 *   node tests/r342_spinner.js
 *
 * Uses the same prelude_runner + fake clock + draw stream style as
 * tests/r341_range_slider.js. The clock/timer instrumentation is prepended to
 * the app source (instead of injected after runApp) because Spinner starts its
 * interval during construction; the injected primitives are identical. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { runApp } = require('./lib/prelude_runner');

const shell = fs.readFileSync('runtime/shell.js', 'utf8');
let cases = 0;
function check(name, fn) { fn(); cases++; console.log('PASS r342_spinner ' + name); }

const CLOCK = 'var __now=0;lume._nowMs=function(){return __now;};' +
  'lume._systemTime=function(){return __now;};' +
  'var __starts=[];var __origSet=lume.system.setInterval;' +
  'lume.system.setInterval=function(cb,ms){var id=__origSet(cb,ms);__starts.push([id,ms]);return id;};' +
  'var __cleared=[];var __origClear=lume.system.clearInterval;' +
  'lume.system.clearInterval=function(id){__cleared.push(id);return __origClear(id);};';

function launch(opts) {
  opts = opts || {};
  return runApp(shell + '\n' + CLOCK +
    'globalThis.sp=lume.ui.shell.Spinner({' + (opts.props || '') + '});');
}
function timers(s) { return vm.runInContext('Object.keys(__timers).length', s.ctx); }
function starts(s) { return vm.runInContext('__starts.length', s.ctx); }
function clears(s) { return vm.runInContext('__cleared.length', s.ctx); }
function bytes(s) { return vm.runInContext('__canvasBytes', s.ctx); }
function tick(s, t) { vm.runInContext('__now=' + t + ';__lume_tick();', s.ctx); }
function spinArcs(s) {
  return s.messages.filter(m => m[0] === 'draw' && m[2] === 5 && m[10] - m[9] === 270);
}
function angle(s) { const a = spinArcs(s); return a.length ? a[a.length - 1][9] : null; }
function textAttrs(s) { return s.messages.filter(m => m[0] === 'attr' && m[2] === 0).map(m => m[3]); }
function removes(s) { return s.messages.filter(m => m[0] === 'remove').length; }
function throwsWith(fn, name, re) {
  assert.throws(fn, e => e.name === name && re.test(e.message), name + ' / ' + re);
}

check('exported; default props create one canvas node; shell.dispose is idempotent', () => {
  const s = launch();
  assert.equal(vm.runInContext('typeof lume.ui.shell.Spinner', s.ctx), 'function');
  assert.ok(s.ctx.sp > 0, 'returns a positive node id');
  assert.equal(timers(s), 1, 'one 16ms interval at construction');
  assert.equal(bytes(s), 48 * 48 * 4, 'one 48x48 double-buffered canvas');
  assert.equal(removes(s), 0, 'nothing removed before dispose');
  vm.runInContext('lume.ui.shell.dispose(sp)', s.ctx);
  vm.runInContext('lume.ui.shell.dispose(sp)', s.ctx);
  assert.equal(timers(s), 0, 'interval cleared');
  assert.equal(removes(s), 1, 'canvas removed exactly once on double dispose');
});

check('frame advance: arc angle increases, wraps at 360, one interval reused', () => {
  const s = launch();
  assert.equal(angle(s), 0, 'starts at 0 degrees');
  assert.equal(spinArcs(s).length, 1, 'one spinning arc per frame');
  assert.equal(starts(s), 1, 'single setInterval at construction');
  const seq = [angle(s)];
  for (let i = 1; i <= 10; i++) { tick(s, 16 * i); seq.push(angle(s)); }
  assert.ok(seq.every((v, i) => i === 0 || v >= seq[i - 1]), '10 ticks never move backwards: ' + seq);
  assert.equal(starts(s), 1, 'no new interval per tick');
  for (let i = 11; i <= 100; i++) { tick(s, 16 * i); seq.push(angle(s)); }
  assert.ok(seq.every(v => v >= 0 && v < 360), 'angle stays in [0,360)');
  assert.ok(seq.filter((v, i) => i > 0 && v < seq[i - 1]).length >= 1, 'wrapped at least once');
  assert.equal(starts(s), 1, 'still the same single interval after 100 ticks');
  assert.equal(clears(s), 0, 'no clearInterval during steady spinning');
  const track = s.messages.filter(m => m[0] === 'draw' && m[2] === 5 && m[10] - m[9] === 360);
  assert.ok(track.length >= 101, 'track is one 0..360 arc per frame, not 24 segments');
});

check('parameter validation: RangeError for size/thickness/speed, TypeError for colour', () => {
  throwsWith(() => launch({ props: 'size:20' }), 'RangeError', /Spinner size/);
  throwsWith(() => launch({ props: 'size:200' }), 'RangeError', /Spinner size/);
  throwsWith(() => launch({ props: 'thickness:1' }), 'RangeError', /Spinner thickness/);
  throwsWith(() => launch({ props: 'speed:100' }), 'RangeError', /Spinner speed/);
  throwsWith(() => launch({ props: 'color:123' }), 'TypeError', /Spinner color/);
  const ok = launch({ props: 'size:160,thickness:16,speed:3000,color:"#FF0000",track:"#102030"' });
  assert.equal(bytes(ok), 160 * 160 * 4, 'upper-bound size allocates its exact canvas');
  assert.equal(vm.runInContext('typeof sp', ok.ctx), 'number');
});

check('visible signal 0 stops the interval; back to 1 restarts it without per-tick churn', () => {
  const s = runApp(shell + '\n' + CLOCK +
    'globalThis.vis=signal(1);' +
    'globalThis.sp=lume.ui.shell.Spinner({visible:vis});');
  assert.equal(starts(s), 1, 'visible default non-zero starts one interval');
  vm.runInContext('vis.set(0)', s.ctx);
  assert.equal(timers(s), 0, 'visible=0 cleared the interval');
  assert.ok(clears(s) >= 1, 'clearInterval actually invoked');
  const c0 = clears(s), n0 = starts(s);
  tick(s, 16); tick(s, 32);
  assert.equal(clears(s), c0, 'no repeated clear while hidden');
  assert.equal(starts(s), n0, 'no restart while hidden');
  vm.runInContext('vis.set(1)', s.ctx);
  assert.equal(timers(s), 1, 'visible back to 1 restarted the interval');
  assert.equal(starts(s), n0 + 1, 'exactly one new setInterval');
  const c1 = clears(s), n1 = starts(s);
  tick(s, 48); tick(s, 64);
  assert.equal(starts(s), n1, 'no new interval every tick');
  assert.equal(clears(s), c1, 'no clearInterval every tick');
});

check('label signal getter updates the text node on the next frame', () => {
  const s = runApp(shell + '\n' + CLOCK +
    'globalThis.lbl=signal("Loading");' +
    'globalThis.sp=lume.ui.shell.Spinner({label:lbl});');
  assert.ok(textAttrs(s).includes('Loading'), 'initial label rendered');
  vm.runInContext('lbl.set("Ready")', s.ctx);
  tick(s, 16);
  assert.ok(textAttrs(s).includes('Ready'), 'label follows the getter');
  assert.ok(!textAttrs(s).includes('Loading') || textAttrs(s).at(-1) === 'Ready',
    'latest text attribute carries the new label');
});

check('dispose releases canvas budget; four default spinners stay under the PSRAM budget', () => {
  const s = launch();
  assert.equal(bytes(s), 9216, '48*48*4 = 9216 bytes');
  vm.runInContext('lume.ui.shell.dispose(sp)', s.ctx);
  /* The host runner's removeChild only emits a message; __lume_dispatchRemove
   * is the native callback that runs __dispose and credits __canvasBytes back
   * (prelude.js:1182, 2013). s.removed() is that callback. */
  s.removed(s.ctx.sp);
  assert.equal(bytes(s), 0, 'canvas budget returned to zero');

  const s4 = runApp(shell + '\n' + CLOCK +
    'for(var i=0;i<4;i++) lume.ui.shell.Spinner({});');
  const total = bytes(s4);
  assert.equal(total, 4 * 9216, 'four default spinners = 36864 bytes');
  assert.ok(total < 480 * 480 * 4, '36864 < 921600 (SW*SH*4)');
});

check('app pause disposes the spinner and stops the interval', () => {
  const s = launch();
  assert.equal(timers(s), 1, 'spinning before pause');
  vm.runInContext('__lume_pause()', s.ctx);
  assert.equal(timers(s), 0, 'PAUS cleared the interval');
  assert.equal(removes(s), 1, 'PAUS removed the canvas');
  assert.equal(timers(s), 0);
});

check('all pre-existing shell exports remain and Progress still behaves', () => {
  const s = launch();
  const names = ['StatusBar', 'Keyboard', 'Switch', 'SegmentedControl', 'Stepper',
    'SwipeRow', 'Checkbox', 'TextField', 'DatePicker', 'Tabs', 'ClickWheel',
    'ColorPicker', 'hsvToHex', 'hexToHsv', 'Slider', 'RangeSlider', 'Progress',
    'Sparkline', 'SafeArea', 'safeInsets', 'Card', 'IconButton', 'EdgeNavigation',
    'Launcher', 'ListView', 'Dialog', 'ActionSheet', 'Toast', 'dispose'];
  for (const name of names) {
    const type = vm.runInContext('typeof lume.ui.shell.' + name, s.ctx);
    assert.notEqual(type, 'undefined', 'lume.ui.shell.' + name + ' still exported');
    if (name !== 'Toast') assert.equal(type, 'function', 'lume.ui.shell.' + name + ' is a function');
  }
  assert.equal(vm.runInContext('typeof lume.ui.shell.Toast.show', s.ctx), 'function',
    'Toast remains the show() object');
  assert.equal(names.length, 29, '29 pre-existing exports (task text said 21; grep is authoritative)');
  const p = runApp(shell + '\n' +
    'globalThis.pb=lume.ui.shell.Progress({width:100,height:12,value:0.5});');
  const w = p.messages.filter(m => m[0] === 'attr' && m[2] === 2 && m[3] === 50);
  assert.ok(w.length > 0, 'Progress still writes ATTR_WIDTH=50 for value 0.5');
});

console.log('PASS ' + cases + ' r342 Spinner cases');
