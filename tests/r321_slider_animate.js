/* r321 host harness for shell.Slider animateMs: a JS-paced, non-drag easing
 * of the Canvas self-draw thumb. Standalone CommonJS, no node --test.
 *
 *   node tests/r321_slider_animate.js
 *
 * The thumb is drawn inside Canvas.onDraw, so native anim attrs cannot touch
 * it. The component reads a `display` signal in onDraw (the prelude's owned
 * Canvas effect repaints on publish) and advances it from a 16ms interval.
 * Here we drive that interval with a fake lume._nowMs/_systemTime clock and
 * observe the shown value through the fillCircle (opcode 6) draw stream.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { runApp } = require('./lib/prelude_runner');
const shell = fs.readFileSync('runtime/shell.js', 'utf8');
let cases = 0;
function check(name, fn) { fn(); cases++; console.log('PASS r321_slider_animate ' + name); }

function launch(extra) {
  const app = 'globalThis.v=signal(50);globalThis.sl=lume.ui.shell.Slider({' +
    'width:320,height:48,min:0,max:100,step:5,value:v,' +
    'onChange:function(q){v.set(q);}' + (extra || '') + '});';
  const s = runApp(shell + '\n' + app);
  vm.runInContext('var __now=0; lume._nowMs=function(){return __now;};' +
    'lume._systemTime=function(){return __now;};' +
    'var __cleared=[];var __origClear=lume.system.clearInterval;' +
    'lume.system.clearInterval=function(id){__cleared.push(id);return __origClear(id);};', s.ctx);
  return s;
}
function tick(s, t) { vm.runInContext('__now=' + t + '; __lume_tick();', s.ctx); }
function setV(s, v) { vm.runInContext('v.set(' + v + ')', s.ctx); }
function thumb(s) {
  const d = s.messages.filter(m => m[0] === 'draw' && m[2] === 6);
  return d.length ? d[d.length - 1][3] : null;
}
function timerCount(s) { return vm.runInContext('Object.keys(__timers).length', s.ctx); }
function clearedCount(s) { return vm.runInContext('__cleared.length', s.ctx); }
function value(s) { return vm.runInContext('v()', s.ctx); }

/* Geometry for width=320, knobDiameter=36: r=18, span=320-36=284.
 * thumb x = round(frac*284) + 18. v=50 -> 160, v=100 -> 302, v=0 -> 18. */

check('animateMs:0 (and default) follow immediately with zero intervals', () => {
  for (const extra of ['', ',animateMs:0']) {
    const s = launch(extra);
    assert.equal(thumb(s), 160, 'initial shown value = 50');
    assert.equal(timerCount(s), 0, 'no interval at construction');
    setV(s, 100);
    assert.equal(thumb(s), 302, 'animateMs=0 jumps straight to target');
    assert.equal(timerCount(s), 0, 'animateMs=0 never creates an interval');
    assert.equal(clearedCount(s), 0, 'nothing to clear');
    setV(s, 0);
    assert.equal(thumb(s), 18, 'next change is immediate too');
    assert.equal(timerCount(s), 0, 'still no interval');
  }
});

check('animateMs>0 eases monotonically to the target and stops its interval', () => {
  const s = launch(',animateMs:90');
  assert.equal(thumb(s), 160, 'initial display = 50');
  setV(s, 100);
  assert.equal(thumb(s), 160, 'first frame still at old display (ease starts on next tick)');
  assert.equal(timerCount(s), 1, 'one 16ms driver interval');
  const seen = [];
  for (const t of [16, 32, 48, 64, 80, 96]) {
    tick(s, t);
    seen.push(thumb(s));
  }
  assert.ok(seen.every((x, i) => i === 0 || x >= seen[i - 1]), 'shown value never moves backwards: ' + seen);
  assert.ok(seen[0] > 160 && seen[0] < 302, 'first tick moves but does not jump: ' + seen[0]);
  assert.equal(seen[seen.length - 1], 302, 'target reached by t=96 (>=90ms)');
  assert.equal(timerCount(s), 0, 'driver interval cleared when finished');
  assert.ok(clearedCount(s) >= 1, 'clearInterval was actually called');
  for (const t of [112, 160, 240]) tick(s, t);
  assert.equal(thumb(s), 302, 'no further movement once idle');
  assert.equal(timerCount(s), 0, 'no idle interval');
});

check('pan phase ignores animateMs: thumb follows the finger immediately', () => {
  const s = launch(',animateMs:90');
  assert.equal(thumb(s), 160, 'start at 50');
  s.gesture(s.ctx.sl, 0, 200, 20, 0);      /* press start */
  s.gesture(s.ctx.sl, 1, 168, 20, 16);     /* dx=-32 -> v=40 */
  assert.equal(value(s), 40, 'controlled signal updated by onChange');
  assert.equal(thumb(s), 132, 'thumb at v=40 with NO easing');
  assert.equal(timerCount(s), 0, 'drag never creates an interval');
  s.gesture(s.ctx.sl, 1, 136, 20, 32);     /* dx=-64 -> v=30 */
  assert.equal(value(s), 30);
  assert.equal(thumb(s), 103, 'thumb at v=30 immediately');
  assert.equal(timerCount(s), 0, 'still no interval mid-drag');
  s.gesture(s.ctx.sl, 2, 136, 20, 48);     /* release */
  assert.equal(thumb(s), 103, 'release does not animate the final dragged value');
  assert.equal(timerCount(s), 0, 'no trailing interval after panend');
  for (const t of [64, 96, 160]) tick(s, t);
  assert.equal(thumb(s), 103, 'idle after drag');
});

check('panstart and dispose clear an in-flight easing interval', () => {
  const s = launch(',animateMs:200');
  setV(s, 100);
  tick(s, 16);
  assert.equal(timerCount(s), 1, 'easing in flight');
  const before = clearedCount(s);
  s.gesture(s.ctx.sl, 0, 200, 20, 32);     /* DOWN */
  s.gesture(s.ctx.sl, 1, 160, 20, 33);     /* MOVE dx=-40 crosses panMinPx -> panstart */
  assert.equal(timerCount(s), 0, 'panstart cleared the interval');
  assert.ok(clearedCount(s) > before, 'clearInterval invoked on panstart');
  s.gesture(s.ctx.sl, 2, 160, 20, 48);     /* release */

  setV(s, 0);
  tick(s, 64);
  assert.equal(timerCount(s), 1, 'new easing after release');
  const beforeDispose = clearedCount(s);
  vm.runInContext('lume.ui.shell.dispose(sl)', s.ctx);
  assert.equal(timerCount(s), 0, 'dispose cleared the interval');
  assert.ok(clearedCount(s) > beforeDispose, 'clearInterval invoked on dispose');
  /* Gesture unsubscribers are owned by shell.dispose (the host runner's
   * removeChild only emits a message, so the prelude effect stays subscribed
   * here -- that teardown is a firmware path, verified by controls_demo). */
  const vAfter = value(s);
  s.gesture(s.ctx.sl, 0, 200, 20, 80);
  s.gesture(s.ctx.sl, 1, 120, 20, 96);
  assert.equal(value(s), vAfter, 'disposed component no longer handles gestures');
  assert.equal(timerCount(s), 0, 'no interval scheduled after teardown');
});

check('animateMs rejects out-of-range and fractional values', () => {
  const isRange = e => e.name === 'RangeError' && /animateMs must be an integer 0\.\.2000/.test(e.message);
  for (const bad of [2001, -1]) {
    assert.throws(() => launch(',animateMs:' + bad), isRange, 'animateMs=' + bad + ' throws RangeError');
  }
  assert.throws(() => launch(',animateMs:1.5'), isRange, 'fractional animateMs throws');
  assert.throws(() => launch(',animateMs:"90"'), isRange, 'string animateMs throws');
  const ok = launch(',animateMs:2000');
  assert.equal(timerCount(ok), 0, 'boundary value 2000 accepted without an idle interval');
});

function launchProgress(extra) {
  const app = 'globalThis.f=signal(0.2);globalThis.pb=lume.ui.shell.Progress({' +
    'width:320,height:12,value:f' + (extra || '') + '});';
  return runApp(shell + '\n' + app);
}
function widths(s) { return s.messages.filter(m => m[0] === 'attr' && m[2] === 2).map(m => m[3]); }
function anims(s) { return s.messages.filter(m => m[0] === 'animate').map(m => m.slice(1)); }

check('Progress transitionMs:0 writes ATTR_WIDTH immediately', () => {
  const s = launchProgress();
  assert.deepEqual(widths(s), [320, 64], 'container + initial fill width');
  vm.runInContext('f.set(0.8)', s.ctx);
  assert.deepEqual(widths(s), [320, 64, 256], 'fill width jumps to 80% of 320');
  assert.deepEqual(anims(s), [], 'no animation at default 0');
});

check('Progress transitionMs animates the existing ATTR_WIDTH owner', () => {
  const s = launchProgress(',transitionMs:100');
  assert.deepEqual(anims(s), [], 'no animation at construction');
  vm.runInContext('f.set(0.8)', s.ctx);
  const a = anims(s);
  assert.equal(a.length, 1, 'exactly one ANIMATE message');
  assert.equal(a[0][1], 2, 'native target is ATTR_WIDTH');
  assert.equal(a[0][2], null, 'from omitted: bridge samples current width in flight');
  assert.equal(a[0][3], 256, 'to = round(0.8*320)');
  assert.equal(a[0][4], 100, 'durationMs passed through');
  assert.equal(a[0][5], 2, 'easing = LUME_EASE_OUT');
  assert.deepEqual(widths(s), [320, 64], 'no racing immediate width write from the component');
  const bad = e => e.name === 'RangeError' && /transitionMs/.test(e.message);
  assert.throws(() => launchProgress(',transitionMs:2001'), bad);
  assert.throws(() => launchProgress(',transitionMs:-1'), bad);
});

console.log('PASS ' + cases + ' r321 Slider animate cases');
