/* r341 host harness for lume.ui.shell.RangeSlider: one Canvas, two round
 * thumbs, pan arm picking, step quantisation, onChange/onCommit split and a
 * single shared 16ms ease interval. Standalone CommonJS, no node --test.
 *
 *   node tests/r341_range_slider.js
 *
 * Uses the same prelude_runner + fake clock + draw/gesture stream style as
 * tests/shell_slider.js and tests/r321_slider_animate.js. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { runApp } = require('./lib/prelude_runner');
const shell = fs.readFileSync('runtime/shell.js', 'utf8');
let cases = 0;
function check(name, fn) { fn(); cases++; console.log('PASS r341_range_slider ' + name); }

/* Geometry for width=320, knobDiameter=36: r=18, span=320-36=284, mid=24.
 * thumb centre x = round(frac*284) + 18. v=20 -> 75, v=30 -> 103,
 * v=40 -> 132, v=50 -> 160, v=60 -> 188, v=65 -> 203, v=70 -> 217. */
const SPAN = 284, R = 18;
function expectX(v) { return Math.round((v / 100) * SPAN) + R; }

function instrument(s) {
  vm.runInContext('var __now=0;lume._nowMs=function(){return __now;};' +
    'lume._systemTime=function(){return __now;};' +
    'var __cleared=[];var __origClear=lume.system.clearInterval;' +
    'lume.system.clearInterval=function(id){__cleared.push(id);return __origClear(id);};', s.ctx);
  return s;
}
function launch(opts) {
  opts = opts || {};
  const dims = opts.dims || 'width:320,height:48,min:0,max:100,step:5,';
  const value = opts.value || '[20,70]';
  const app = 'globalThis.seen=[];globalThis.cmt=[];' +
    'globalThis.rs=lume.ui.shell.RangeSlider({' + dims + 'value:' + value + ',' +
    'onChange:function(lo,hi){seen.push([lo,hi]);},' +
    'onCommit:function(lo,hi){cmt.push([lo,hi]);}' + (opts.extra || '') + '});';
  return instrument(runApp(shell + '\n' + app));
}
function launchControlled(extra) {
  const app = 'globalThis.v=signal(20);globalThis.w=signal(70);' +
    'globalThis.seen=[];globalThis.cmt=[];' +
    'globalThis.rs=lume.ui.shell.RangeSlider({' +
    'width:320,height:48,min:0,max:100,step:5,' +
    'value:function(){return [v(),w()];},' +
    'onChange:function(lo,hi){v.set(lo);w.set(hi);},' +
    'onCommit:function(lo,hi){cmt.push([lo,hi]);}' + (extra || '') + '});';
  return instrument(runApp(shell + '\n' + app));
}
function draws(s) { return s.messages.filter(m => m[0] === 'draw'); }
function thumbs(s) {
  const d = s.messages.filter(m => m[0] === 'draw' && m[2] === 6);
  return d.length >= 2 ? [d[d.length - 2][3], d[d.length - 1][3]] : null;
}
function seen(s) { return JSON.parse(vm.runInContext('JSON.stringify(seen)', s.ctx)); }
function cmt(s) { return JSON.parse(vm.runInContext('JSON.stringify(cmt)', s.ctx)); }
function timers(s) { return vm.runInContext('Object.keys(__timers).length', s.ctx); }
function cleared(s) { return vm.runInContext('__cleared.length', s.ctx); }
function tick(s, t) { vm.runInContext('__now=' + t + ';__lume_tick();', s.ctx); }
function removeCount(s) { return s.messages.filter(m => m[0] === 'remove').length; }

check('component is exported, creates one node, shell.dispose is idempotent', () => {
  const s = launch();
  assert.equal(vm.runInContext('typeof lume.ui.shell.RangeSlider', s.ctx), 'function');
  assert.ok(s.ctx.rs > 0, 'returns a positive node id');
  assert.equal(removeCount(s), 0, 'no removal before dispose');
  vm.runInContext('lume.ui.shell.dispose(rs)', s.ctx);
  vm.runInContext('lume.ui.shell.dispose(rs)', s.ctx);
  assert.equal(removeCount(s), 1, 'removeChild emitted exactly once');
  s.gesture(s.ctx.rs, 0, 75, 24, 0);
  s.gesture(s.ctx.rs, 1, 107, 24, 16);
  assert.deepEqual(seen(s), [], 'gesture listeners unsubscribed on dispose');
});

check('initial [20,70] draws one track, a lo..hi fill and two round thumbs', () => {
  const s = launch();
  assert.deepEqual(draws(s), [
    ['draw', 1, 0, 0, 0, 0, 0, 0, 1],
    ['draw', 1, 1, 0, 22, 320, 4, 1848393, 1],
    ['draw', 1, 1, 75, 22, 142, 4, 4249776, 1],
    ['draw', 1, 6, 75, 24, 18, 0, 15923195, 1],
    ['draw', 1, 6, 217, 24, 18, 0, 15923195, 1],
  ]);
  const d = draws(s);
  assert.equal(d[3][3], Math.round(0.20 * SPAN) + R, 'lo thumb = round(fracLo*(width-2r)) + r');
  assert.equal(d[4][3], Math.round(0.70 * SPAN) + R, 'hi thumb = round(fracHi*(width-2r)) + r');
  assert.equal(d[3][2], 6, 'lo uses Canvas.fillCircle');
  assert.equal(d[4][2], 6, 'hi uses Canvas.fillCircle');
  assert.equal(d[3][5], 18, 'integer radius = floor(36/2)');
  assert.equal(d[2][5], d[4][3] - d[3][3], 'fill segment spans exactly lo..hi');
  assert.equal(d.length, 5, 'clear + track + fill + two thumbs');
});

check('press near lo moves only lo and clamps at hi-minSpan', () => {
  const s = launch();
  s.gesture(s.ctx.rs, 0, 75, 24, 0);
  s.gesture(s.ctx.rs, 1, 107, 24, 16);      /* dx=+32 -> 30 */
  assert.deepEqual(seen(s), [[30, 70]], 'live onChange during drag');
  assert.deepEqual(thumbs(s), [expectX(30), expectX(70)], 'lo moved, hi fixed');
  s.gesture(s.ctx.rs, 1, 275, 24, 32);      /* dx=+200 -> 85, clamp to 65 */
  assert.deepEqual(seen(s), [[30, 70], [65, 70]]);
  assert.deepEqual(thumbs(s), [expectX(65), expectX(70)], 'lo clamped to hi-minSpan');
  s.gesture(s.ctx.rs, 2, 275, 24, 48);
  assert.deepEqual(cmt(s), [[65, 70]], 'commit fires once with final pair');
});

check('press near hi moves only hi and clamps at lo+minSpan', () => {
  const s = launch();
  s.gesture(s.ctx.rs, 0, 217, 24, 0);
  s.gesture(s.ctx.rs, 1, 185, 24, 16);      /* dx=-32 -> 60 */
  assert.deepEqual(seen(s), [[20, 60]]);
  assert.deepEqual(thumbs(s), [expectX(20), expectX(60)], 'hi moved, lo fixed');
  s.gesture(s.ctx.rs, 1, 17, 24, 32);       /* dx=-200 -> 10, clamp to 25 */
  assert.deepEqual(seen(s), [[20, 60], [20, 25]]);
  assert.deepEqual(thumbs(s), [expectX(20), expectX(25)], 'hi clamped to lo+minSpan');
  s.gesture(s.ctx.rs, 2, 17, 24, 48);
  assert.deepEqual(cmt(s), [[20, 25]]);
});

check('overlapping thumbs start as lo; right drag latches hi, left drag keeps lo', () => {
  const right = launch({ value: '[50,50]' });
  assert.deepEqual(thumbs(right), [expectX(50), expectX(50)], 'thumbs coincide');
  right.gesture(right.ctx.rs, 0, 160, 24, 0);
  right.gesture(right.ctx.rs, 1, 192, 24, 16);   /* pressX=160, dx=+32 */
  assert.deepEqual(seen(right), [[50, 60]], 'right split grabs hi');
  assert.deepEqual(thumbs(right), [expectX(50), expectX(60)]);
  right.gesture(right.ctx.rs, 2, 192, 24, 32);
  assert.deepEqual(cmt(right), [[50, 60]]);

  const left = launch({ value: '[50,50]' });
  left.gesture(left.ctx.rs, 0, 160, 24, 0);
  left.gesture(left.ctx.rs, 1, 128, 24, 16);     /* dx=-32 */
  assert.deepEqual(seen(left), [[40, 50]], 'left drag keeps lo');
  assert.deepEqual(thumbs(left), [expectX(40), expectX(50)]);
  left.gesture(left.ctx.rs, 2, 128, 24, 32);
  assert.deepEqual(cmt(left), [[40, 50]]);
});

check('onChange fires only on quantised change; onCommit once on changed panend', () => {
  const s = launch();
  s.gesture(s.ctx.rs, 0, 75, 24, 0);
  s.gesture(s.ctx.rs, 1, 76, 24, 16);       /* dx=1 -> 20, unchanged */
  assert.deepEqual(seen(s), [], 'sub-step move emits nothing');
  s.gesture(s.ctx.rs, 1, 107, 24, 32);      /* dx=32 -> 30 */
  assert.deepEqual(seen(s), [[30, 70]]);
  s.gesture(s.ctx.rs, 1, 107, 24, 48);      /* same absolute point */
  s.gesture(s.ctx.rs, 1, 108, 24, 64);      /* dx=33 still quantises to 30 */
  assert.deepEqual(seen(s), [[30, 70]], 'repeated position never re-emits');
  s.gesture(s.ctx.rs, 2, 108, 24, 80);
  assert.deepEqual(cmt(s), [[30, 70]], 'one commit on release');
  s.gesture(s.ctx.rs, 2, 108, 24, 96);      /* no active pan -> no commit */
  assert.deepEqual(cmt(s), [[30, 70]]);

  const still = launch();
  still.gesture(still.ctx.rs, 0, 75, 24, 0);
  still.gesture(still.ctx.rs, 1, 80, 24, 16);    /* dx=5 < panMinPx=12 */
  still.gesture(still.ctx.rs, 2, 80, 24, 32);
  assert.deepEqual(seen(still), [], 'stationary press emits no change');
  assert.deepEqual(cmt(still), [], 'stationary press emits no commit');
});

check('animateMs:80 eases both arms monotonically; animateMs:0 creates no interval', () => {
  const s = launchControlled(',animateMs:80');
  assert.equal(timers(s), 0, 'no interval at construction');
  vm.runInContext('v.set(40);w.set(90);', s.ctx);
  assert.equal(timers(s), 1, 'one 16ms driver interval');
  assert.deepEqual(thumbs(s), [expectX(20), expectX(70)], 'first frame still at old arms');
  const seq = [];
  for (const t of [16, 32, 48, 64, 80, 96]) { tick(s, t); seq.push(thumbs(s)); }
  assert.ok(seq.every((p, i) => i === 0 || (p[0] >= seq[i - 1][0] && p[1] >= seq[i - 1][1])),
    'both shown arms never move backwards: ' + JSON.stringify(seq));
  assert.ok(seq[0][0] > expectX(20) && seq[0][0] < expectX(40), 'first tick moves but does not jump');
  assert.deepEqual(seq[seq.length - 1], [expectX(40), expectX(90)], 'target reached at t>=80ms');
  assert.equal(timers(s), 0, 'driver interval cleared at the target');
  assert.ok(cleared(s) >= 1, 'clearInterval actually invoked');
  tick(s, 160);
  assert.deepEqual(thumbs(s), [expectX(40), expectX(90)], 'no movement once idle');

  const z = launchControlled();
  assert.equal(timers(z), 0, 'default animateMs=0 creates no interval');
  vm.runInContext('v.set(30);w.set(80);', z.ctx);
  assert.deepEqual(thumbs(z), [expectX(30), expectX(80)], 'immediate follow');
  assert.equal(timers(z), 0, 'still no interval after an external update');
  assert.equal(cleared(z), 0, 'nothing to clear');
});

check('step 0.1 quantises without float drift and still de-bounces', () => {
  const s = launch({ dims: 'width:320,height:48,min:0,max:1,step:0.1,', value: '[0.2,0.7]' });
  s.gesture(s.ctx.rs, 0, 75, 24, 0);
  s.gesture(s.ctx.rs, 1, 107, 24, 16);
  assert.deepEqual(seen(s), [[0.3, 0.7]], '0.2 + 0.1 is exactly 0.3');
  s.gesture(s.ctx.rs, 1, 107, 24, 32);
  assert.deepEqual(seen(s), [[0.3, 0.7]], 'no float jitters on a repeat');
  s.gesture(s.ctx.rs, 2, 107, 24, 48);
  assert.deepEqual(cmt(s), [[0.3, 0.7]]);
});

check('dispose and app pause stop the interval and unsubscribe gestures', () => {
  const s = launchControlled(',animateMs:200');
  vm.runInContext('v.set(40);', s.ctx);
  tick(s, 16);
  assert.equal(timers(s), 1, 'ease in flight');
  const before = cleared(s);
  vm.runInContext('lume.ui.shell.dispose(rs)', s.ctx);
  assert.equal(timers(s), 0, 'dispose cleared the interval');
  assert.ok(cleared(s) > before, 'clearInterval invoked on dispose');
  const vAfter = vm.runInContext('v()', s.ctx);
  s.gesture(s.ctx.rs, 0, 75, 24, 80);
  s.gesture(s.ctx.rs, 1, 107, 24, 96);
  assert.equal(vm.runInContext('v()', s.ctx), vAfter, 'no gesture handling after dispose');

  const p = launchControlled(',animateMs:200');
  vm.runInContext('w.set(90);', p.ctx);
  tick(p, 16);
  assert.equal(timers(p), 1, 'second ease in flight');
  const removes = removeCount(p);
  vm.runInContext('__lume_pause()', p.ctx);
  assert.equal(timers(p), 0, 'app pause cleared the interval');
  assert.equal(removeCount(p), removes + 1, 'app pause removed the canvas');
  const wAfter = vm.runInContext('w()', p.ctx);
  p.gesture(p.ctx.rs, 0, 217, 24, 80);
  p.gesture(p.ctx.rs, 1, 185, 24, 96);
  assert.equal(vm.runInContext('w()', p.ctx), wAfter, 'no gesture handling after pause');
});

check('controlled pair is clamped and ordered; value without onChange still drags', () => {
  const ordered = instrument(runApp(shell +
    '\nlume.ui.shell.RangeSlider({width:320,height:48,value:[80,10]});'));
  assert.deepEqual(thumbs(ordered), [expectX(10), expectX(80)], 'lo/hi swapped into order');
  const clamped = instrument(runApp(shell +
    '\nlume.ui.shell.RangeSlider({width:320,height:48,value:[-20,140]});'));
  assert.deepEqual(thumbs(clamped), [expectX(0), expectX(100)], 'arms clamped to [min,max]');

  const s = instrument(runApp(shell +
    '\nglobalThis.rs=lume.ui.shell.RangeSlider({width:320,height:48,min:0,max:100,step:5,value:[20,70]});'));
  s.gesture(s.ctx.rs, 0, 75, 24, 0);
  s.gesture(s.ctx.rs, 1, 107, 24, 16);
  assert.deepEqual(thumbs(s), [expectX(30), expectX(70)], 'internal arms follow the finger with no onChange');
  s.gesture(s.ctx.rs, 2, 107, 24, 32);
  assert.deepEqual(thumbs(s), [expectX(30), expectX(70)], 'dragged pair survives release');
  /* A later external signal update realigns the pair. */
  vm.runInContext('globalThis.ext=signal([55,85]);lume.ui.shell.dispose(rs);' +
    'globalThis.rs=lume.ui.shell.RangeSlider({width:320,height:48,min:0,max:100,step:5,value:ext});' +
    'ext.set([10,60]);', s.ctx);
  assert.deepEqual(thumbs(s), [expectX(10), expectX(60)], 'external update realigns controlled arms');
});

console.log('PASS ' + cases + ' r341 RangeSlider cases');
