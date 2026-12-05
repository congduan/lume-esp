const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
// Load the exact firmware prelude through the shared host entry point.
const {prelude} = require('./lib/prelude_runner.js');

function run() {
  let now = 0, nativeToken = 0;
  const calls = [];
  const ctx = vm.createContext({lume: {
    _nowMs: () => now,
    nativeAnimate: (...a) => { const t = ++nativeToken; calls.push(['animate', t, ...a]); return t; },
    nativeAnimateCancel: (...a) => calls.push(['cancel', ...a]),
    setAttr: (...a) => calls.push(['set', ...a]),
    log: () => {}
  }});
  vm.runInContext(prelude, ctx);
  return {calls, ctx, setNow: v => { now = v; }};
}
function softTick(h, t) { h.setNow(t); vm.runInContext('__animSoftTick()', h.ctx); }
function engineTick(h, t) { h.setNow(t); vm.runInContext('__lume_tick()', h.ctx); }
function sets(h) { return h.calls.filter(x => x[0] === 'set'); }
function lastSet(h, node, attr) {
  const matching = sets(h).filter(c => c[1] === node && c[2] === attr);
  assert.ok(matching.length > 0, 'expected a setAttr for node ' + node + ' attr ' + attr);
  return matching[matching.length - 1][3];
}

// 1. Three frames on x: exact p evaluation, intermediate between frame 0 and 1,
//    final frame value at the end, and token tracked like to().
{
  const h = run();
  const r = vm.runInContext(`
    lume.anim.keyframes(1, 'x', [
      {offset: 0, value: 0}, {offset: 0.5, value: 100}, {offset: 1, value: 40}
    ], {durationMs: 100, easing: 'linear'});
  `, h.ctx);
  assert.equal(typeof r.token, 'number', 'token is numeric');
  assert.equal(vm.runInContext('__animActive["1:18"]', h.ctx), r.token, 'token tracked in __animActive');
  assert.equal(vm.runInContext('__animKey[' + r.token + ']', h.ctx), '1:18', 'token tracked in __animKey');
  assert.equal(vm.runInContext('Object.keys(__animSoft).length', h.ctx), 1, 'one soft entry');
  softTick(h, 25);   // p = 0.25 -> 50
  assert.equal(lastSet(h, 1, 18), 50, 'p=0.25 between frame 0 and 1');
  softTick(h, 60);   // p = 0.6 -> 100 + (40-100)*0.2 = 88
  assert.equal(lastSet(h, 1, 18), 88, 'p=0.6 between frame 1 and 2');
  softTick(h, 100);  // p = 1 -> last frame
  assert.equal(lastSet(h, 1, 18), 40, 'p=1 equals last frame value');
  console.log('PASS keyframes 3-frame x evaluates p=0.25/0.6/1 and exposes to()-style token');
}

// 2. Per-segment easing: ease-in is slow then fast inside each segment;
//    the boundary value is continuous across the two segments.
{
  const h = run();
  vm.runInContext(`
    lume.anim.keyframes(2, 'x', [
      {offset: 0, value: 0}, {offset: 0.5, value: 100}, {offset: 1, value: 200}
    ], {durationMs: 100, easing: 'ease-in'});
  `, h.ctx);
  softTick(h, 25);   // local 0.5, ease-in -> 0.125 -> 12.5
  assert.equal(lastSet(h, 2, 18), 13, 'first half of segment is slow (13 < 25 linear)');
  softTick(h, 45);   // local 0.9, ease-in -> 0.729 -> 72.9
  assert.equal(lastSet(h, 2, 18), 73, 'second half of segment is fast (73 > 50 linear)');
  softTick(h, 50);   // exact boundary
  assert.equal(lastSet(h, 2, 18), 100, 'segment boundary equals shared frame value');
  softTick(h, 50.01);
  assert.ok(Math.abs(lastSet(h, 2, 18) - 100) <= 1, 'no discontinuity just past boundary');
  softTick(h, 100);
  assert.equal(lastSet(h, 2, 18), 200, 'second segment reaches last frame');
  console.log('PASS keyframes easing is per-segment: slow-fast inside segment, continuous boundary');
}

// 3. Opacity keyframes clamp to 0..1 (0..255 internally) even for out-of-range frames.
{
  const h = run();
  vm.runInContext(`
    lume.anim.keyframes(3, 'opacity', [
      {offset: 0, value: 0}, {offset: 0.5, value: 1.4}, {offset: 1, value: -0.3}
    ], {durationMs: 100, easing: 'linear'});
  `, h.ctx);
  softTick(h, 50);
  assert.equal(lastSet(h, 3, 15), 255, 'opacity above 1 clamps to 255');
  softTick(h, 75);   // frames scaled to 357 and -76, lerp at 0.5 -> 140.5 -> 141
  assert.equal(lastSet(h, 3, 15), 141, 'opacity interpolation uses app-facing 0..1 scale');
  softTick(h, 100);
  assert.equal(lastSet(h, 3, 15), 0, 'opacity below 0 clamps to 0');
  for (const c of sets(h)) if (c[1] === 3) assert.ok(c[3] >= 0 && c[3] <= 255, 'opacity always in range');
  console.log('PASS keyframes opacity clamps 0..1 with out-of-range frame values');
}

// 4. bg keyframes interpolate R, G and B channels independently.
{
  const h = run();
  vm.runInContext(`
    lume.anim.keyframes(4, 'bg', [
      {offset: 0, value: 0x000000}, {offset: 0.5, value: 0xFF8000}, {offset: 1, value: 0x102030}
    ], {durationMs: 100, easing: 'linear'});
  `, h.ctx);
  softTick(h, 25);   // half of black -> 0xFF8000
  let v = lastSet(h, 4, 1);
  assert.equal((v >> 16) & 255, 128, 'R channel mid interpolation');
  assert.equal((v >> 8) & 255, 64, 'G channel mid interpolation');
  assert.equal(v & 255, 0, 'B channel mid interpolation');
  softTick(h, 75);   // half of 0xFF8000 -> 0x102030
  v = lastSet(h, 4, 1);
  assert.equal((v >> 16) & 255, 136, 'R channel second segment');
  assert.equal((v >> 8) & 255, 80, 'G channel second segment');
  assert.equal(v & 255, 24, 'B channel second segment');
  softTick(h, 100);
  assert.equal(lastSet(h, 4, 1), 0x102030, 'bg lands on last frame color');
  console.log('PASS keyframes bg interpolates R/G/B channels independently');
}

// 5. cancel mid-flight stops updates and suppresses onComplete.
{
  const h = run();
  const r = vm.runInContext(`
    var done5 = 0;
    var anim5 = lume.anim.keyframes(5, 'x', [
      {offset: 0, value: 0}, {offset: 1, value: 100}
    ], {durationMs: 100, onComplete: function () { done5++; }});
    anim5;
  `, h.ctx);
  softTick(h, 16);
  softTick(h, 32);
  const before = sets(h).filter(c => c[1] === 5).length;
  r.cancel();
  assert.equal(vm.runInContext('Object.keys(__animSoft).length', h.ctx), 0, 'cancel removes soft entry');
  assert.equal(vm.runInContext('__animTimer', h.ctx), 0, 'cancel clears idle interval');
  assert.equal(vm.runInContext('__animKey[' + r.token + ']', h.ctx), undefined, 'cancel forgets token');
  for (const t of [48, 64, 80, 100, 200]) softTick(h, t);
  assert.equal(vm.runInContext('done5', h.ctx), 0, 'onComplete suppressed by cancel');
  assert.equal(sets(h).filter(c => c[1] === 5).length, before, 'no setAttr after cancel');
  console.log('PASS keyframes cancel stops ticks and suppresses onComplete');
}

// 6. Invalid frames and attrs throw with lume: errors.
{
  const h = run();
  const bad = [
    ["lume.anim.keyframes(6, 'x', null, {durationMs: 100})", /keyframes needs an array/],
    ["lume.anim.keyframes(6, 'x', [{offset: 0, value: 0}], {durationMs: 100})", /at least 2 frames/],
    ["lume.anim.keyframes(6, 'x', [{offset: 0, value: 0}, {offset: 0.5, value: 1}, {offset: 0.5, value: 2}], {durationMs: 100})", /strictly increasing/],
    ["lume.anim.keyframes(6, 'x', [{offset: 0, value: 0}, {offset: 1.2, value: 2}], {durationMs: 100})", /offset 0\.\.1/],
    ["lume.anim.keyframes(6, 'nope', [{offset: 0, value: 0}, {offset: 1, value: 2}], {durationMs: 100})", /unsupported animation attr/]
  ];
  for (const [code, re] of bad) {
    assert.throws(() => vm.runInContext(code, h.ctx), re, code);
  }
  assert.equal(vm.runInContext('Object.keys(__animSoft).length', h.ctx), 0, 'bad calls leave no soft entries');
  console.log('PASS keyframes rejects non-array/<2 frames/non-monotonic/out-of-range offset/bad attr');
}

// 7. One shared interval only: keyframes reuse __animSoft/__animTimer like to().
{
  const h = run();
  vm.runInContext(`
    lume.anim.keyframes(7, 'x', [{offset: 0, value: 0}, {offset: 1, value: 50}], {durationMs: 32});
    lume.anim.keyframes(8, 'y', [{offset: 0, value: 0}, {offset: 1, value: 50}], {durationMs: 48});
    lume.anim.to(9, {attr: 'width', from: 0, to: 50, durationMs: 64, easing: 'ease-out-circ'});
  `, h.ctx);
  const timerBefore = vm.runInContext('__animTimer', h.ctx);
  const entriesBefore = vm.runInContext('Object.keys(__animSoft).length', h.ctx);
  const registryBefore = vm.runInContext('Object.keys(__timers).length', h.ctx);
  assert.ok(timerBefore !== 0, 'shared soft interval is running');
  assert.equal(entriesBefore, 3, 'three soft entries before tick');
  assert.equal(registryBefore, 1, 'exactly one timer (the shared interval)');
  engineTick(h, 16);
  assert.equal(vm.runInContext('__animTimer', h.ctx), timerBefore, 'same interval id after tick');
  assert.equal(vm.runInContext('Object.keys(__timers).length', h.ctx), 1, 'still one timer after tick');
  assert.equal(vm.runInContext('Object.keys(__animSoft).length', h.ctx), 3, 'all three entries alive at p=0.5 of first');
  engineTick(h, 32);
  assert.equal(vm.runInContext('Object.keys(__animSoft).length', h.ctx), 2, 'completed 32ms entry removed by tick');
  for (const t of [48, 64, 80, 96]) engineTick(h, t);
  assert.equal(vm.runInContext('Object.keys(__animSoft).length', h.ctx), 0, 'all soft entries drained');
  assert.equal(vm.runInContext('__animTimer', h.ctx), 0, 'shared interval cleared when idle');
  assert.equal(vm.runInContext('Object.keys(__timers).length', h.ctx), 0, 'no lingering timers');
  console.log('PASS keyframes share the single __animTimer with to(); no second interval');
}

console.log('ALL r318 keyframes checks passed');
