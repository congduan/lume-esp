'use strict';
// r328 host harness for lume.anim.easingCubicBezier() and function easing support.
// Skeleton modeled on tests/r318_anim_keyframes.js:9-29 (fake _nowMs + manual tick).
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { prelude } = require('./lib/prelude_runner.js');

function run() {
  let now = 0, nativeToken = 0, nextId = 0;
  const calls = [];
  const ctx = vm.createContext({ lume: {
    _nowMs: () => now,
    createNode: () => ++nextId,
    nativeAnimate: (...a) => { const t = ++nativeToken; calls.push(['animate', t, ...a]); return t; },
    nativeAnimateCancel: (...a) => calls.push(['cancel', ...a]),
    setAttr: (...a) => calls.push(['set', ...a]),
    setPressEvent: () => {},
    log: () => {}
  } });
  vm.runInContext(prelude, ctx);
  return { calls, ctx, setNow: v => { now = v; } };
}
function softTick(h, t) { h.setNow(t); vm.runInContext('__animSoftTick()', h.ctx); }
function engineTick(h, t) { h.setNow(t); vm.runInContext('__lume_tick()', h.ctx); }
function sets(h) { return h.calls.filter(x => x[0] === 'set'); }
function animates(h) { return h.calls.filter(x => x[0] === 'animate'); }
function lastSet(h, node, attr) {
  const matching = sets(h).filter(c => c[1] === node && c[2] === attr);
  assert.ok(matching.length > 0, 'expected a setAttr for node ' + node + ' attr ' + attr);
  return matching[matching.length - 1][3];
}

// Independent high-precision cubic-bezier reference via 60-step bisection on B_x(u)=t.
function refCubicBezier(x1, y1, x2, y2, t) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const bx = u => 3 * (1 - u) * (1 - u) * u * x1 + 3 * (1 - u) * u * u * x2 + u * u * u;
  const by = u => 3 * (1 - u) * (1 - u) * u * y1 + 3 * (1 - u) * u * u * y2 + u * u * u;
  let lo = 0, hi = 1;
  for (let i = 0; i < 60; i++) {
    const mid = 0.5 * (lo + hi);
    if (bx(mid) < t) lo = mid;
    else hi = mid;
  }
  return by(0.5 * (lo + hi));
}

// 1. Factory existence, CSS ease (0.25,0.1,0.25,1) accuracy, exact endpoints and safe non-finite handling.
{
  const h = run();
  const res = vm.runInContext(`
    var ease = lume.anim.easingCubicBezier(0.25, 0.1, 0.25, 1);
    var steep = lume.anim.easingCubicBezier(1, 0, 0, 1);
    ({
      isFn: typeof ease === 'function',
      t0: ease(0),
      t1: ease(1),
      tNeg: ease(-0.5),
      tOver: ease(1.5),
      tNaN: ease(NaN),
      tInf: ease(Infinity),
      tNegInf: ease(-Infinity),
      t25: ease(0.25),
      t50: ease(0.5),
      t75: ease(0.75),
      steep25: steep(0.25),
      steep50: steep(0.5),
      steep75: steep(0.75)
    });
  `, h.ctx);
  assert.equal(res.isFn, true, 'easingCubicBezier returns a function');
  assert.equal(res.t0, 0, 't=0 returns exact 0');
  assert.equal(res.t1, 1, 't=1 returns exact 1');
  assert.equal(res.tNeg, 0, 't<0 clamps to exact 0');
  assert.equal(res.tOver, 1, 't>1 clamps to exact 1');
  assert.equal(res.tNaN, 0, 'NaN returns 0 without throwing');
  assert.equal(res.tInf, 0, 'Infinity returns 0 without throwing');
  assert.equal(res.tNegInf, 0, '-Infinity returns 0 without throwing');
  for (const [label, t, actual] of [['0.25', 0.25, res.t25], ['0.5', 0.5, res.t50], ['0.75', 0.75, res.t75]]) {
    const expected = refCubicBezier(0.25, 0.1, 0.25, 1, t);
    assert.ok(Math.abs(actual - expected) < 1e-3,
      `CSS ease at t=${label}: got ${actual}, expected ${expected}`);
  }
  // Steep curve (1,0,0,1) exercises zero-slope bisection fallback near t=0.5.
  for (const [label, t, actual] of [['0.25', 0.25, res.steep25], ['0.5', 0.5, res.steep50], ['0.75', 0.75, res.steep75]]) {
    const expected = refCubicBezier(1, 0, 0, 1, t);
    assert.ok(Math.abs(actual - expected) < 1e-3,
      `steep (1,0,0,1) at t=${label}: got ${actual}, expected ${expected}`);
  }
  console.log('PASS factory returns function; CSS ease t=0.5=' + res.t50.toFixed(6) +
    ' (ref=' + refCubicBezier(0.25, 0.1, 0.25, 1, 0.5).toFixed(6) + '), exact endpoints, safe non-finite');
}

// 2. Linear equivalence: cubic-bezier(1/3, 1/3, 2/3, 2/3) matches t within 1e-2.
{
  const h = run();
  const samples = vm.runInContext(`
    var lin = lume.anim.easingCubicBezier(1 / 3, 1 / 3, 2 / 3, 2 / 3);
    [0.1, 0.25, 0.5, 0.75, 0.9].map(function (t) { return [t, lin(t)]; });
  `, h.ctx);
  let maxErr = 0;
  for (const [t, y] of samples) {
    const err = Math.abs(y - t);
    if (err > maxErr) maxErr = err;
    assert.ok(err < 1e-2, `linear bezier at t=${t}: got ${y}`);
  }
  console.log('PASS linear equivalence (1/3,1/3,2/3,2/3) maxErr=' + maxErr.toExponential(2));
}

// 3. Full-stack soft path in anim.to(): nativeAnimate not called, curve-shaped monotonic samples, exact endpoints, overshoot + opacity clamp.
{
  const h = run();
  vm.runInContext(`
    var fn = lume.anim.easingCubicBezier(0.25, 0.1, 0.25, 1);
    lume.anim.to(1, {attr: 'x', from: 0, to: 100, durationMs: 100, easing: fn});
  `, h.ctx);
  assert.equal(animates(h).length, 0, 'function easing must take JS soft path, never nativeAnimate');
  const times = [0, 20, 40, 60, 80, 100];
  const values = [];
  for (const t of times) {
    softTick(h, t);
    values.push(lastSet(h, 1, 18));
  }
  assert.equal(values[0], 0, 't=0 exact start 0');
  assert.equal(values[values.length - 1], 100, 't=100 exact end 100');
  for (let i = 1; i < values.length; i++) {
    assert.ok(values[i] > values[i - 1], `strictly increasing: ${values[i - 1]} -> ${values[i]}`);
  }
  // Verify intermediate values match rounded CSS ease curve (tolerance 1 px).
  for (let i = 1; i < times.length - 1; i++) {
    const expected = Math.round(100 * refCubicBezier(0.25, 0.1, 0.25, 1, times[i] / 100));
    assert.ok(Math.abs(values[i] - expected) <= 1,
      `t=${times[i]}: got ${values[i]}, expected ${expected}`);
  }
  // Overshoot curve: x may exceed 100; opacity clamps to 0..255.
  const h2 = run();
  vm.runInContext(`
    var back = lume.anim.easingCubicBezier(0.34, 1.56, 0.64, 1);
    lume.anim.to(2, {attr: 'x', from: 0, to: 100, durationMs: 100, easing: back});
    lume.anim.to(3, {attr: 'opacity', from: 0, to: 1, durationMs: 100, easing: back});
  `, h2.ctx);
  assert.equal(animates(h2).length, 0, 'overshoot curve uses soft path');
  softTick(h2, 60);
  assert.ok(lastSet(h2, 2, 18) > 100, 'overshoot curve exceeds target on x (' + lastSet(h2, 2, 18) + ')');
  assert.equal(lastSet(h2, 3, 15), 255, 'overshoot curve clamps opacity to 255');
  softTick(h2, 100);
  assert.equal(lastSet(h2, 2, 18), 100, 'overshoot x lands exactly on 100');
  assert.equal(lastSet(h2, 3, 15), 255, 'overshoot opacity lands exactly on 255');
  console.log('PASS anim.to() soft path (nativeAnimate=0), samples=' + JSON.stringify(values) + ', overshoot+clamp ok');
}

// 4. Invalid arguments throw lume: errors (never return silently).
{
  const h = run();
  const bad = [
    'lume.anim.easingCubicBezier(NaN, 0, 0.5, 1)',
    'lume.anim.easingCubicBezier(-0.1, 0, 0.5, 1)',
    'lume.anim.easingCubicBezier(0.5, 0, 1.1, 1)',
    'lume.anim.easingCubicBezier(Infinity, 0, 0.5, 1)',
    'lume.anim.easingCubicBezier(0.2, Infinity, 0.5, 1)',
    'lume.anim.easingCubicBezier(0.2, 0, 0.5, -Infinity)',
    'lume.anim.easingCubicBezier(0.2, NaN, 0.5, 1)',
    'lume.anim.easingCubicBezier("0.2", 0, 0.5, 1)',
    'lume.anim.easingCubicBezier()'
  ];
  for (const code of bad) {
    assert.throws(() => vm.runInContext(code, h.ctx), /lume: easingCubicBezier/, code);
  }
  console.log('PASS invalid arguments (' + bad.length + ' cases) throw lume: easingCubicBezier error');
}

// 5. Scheme A semantics: to() without from throws; with from succeeds; transition rejects function easing.
{
  const h = run();
  assert.throws(() => vm.runInContext(`
    var fn = lume.anim.easingCubicBezier(0.25, 0.1, 0.25, 1);
    lume.anim.to(1, {attr: 'x', to: 100, durationMs: 100, easing: fn});
  `, h.ctx), /from is required for JS-paced animation/, 'omitted from must throw for function easing');
  assert.equal(vm.runInContext('Object.keys(__animSoft).length', h.ctx), 0, 'failed call leaves no soft entry');
  const tok = vm.runInContext(`
    lume.anim.to(1, {attr: 'x', from: 0, to: 100, durationMs: 100, easing: fn});
  `, h.ctx);
  assert.equal(typeof tok, 'number', 'explicit from returns numeric token');
  assert.ok(tok < 0, 'soft token is negative');
  assert.throws(() => vm.runInContext(`
    var s = signal(0);
    View({style: {x: s, transition: {property: 'x', durationMs: 100, easing: fn}}});
  `, h.ctx), /transition requires a native easing/, 'style.transition must reject function easing');
  console.log('PASS Scheme A locked: omitted from throws, explicit from succeeds, transition rejects function easing');
}

// 6. keyframes() accepts function easing and applies per-segment curve bias.
{
  const h = run();
  vm.runInContext(`
    var ease = lume.anim.easingCubicBezier(0.25, 0.1, 0.25, 1);
    lume.anim.keyframes(4, 'x', [
      {offset: 0, value: 0}, {offset: 0.5, value: 100}, {offset: 1, value: 200}
    ], {durationMs: 100, easing: ease});
  `, h.ctx);
  assert.equal(animates(h).length, 0, 'keyframes with function easing uses soft path');
  softTick(h, 25); // local t = 0.5 in segment 0..0.5 -> ease(0.5) ~= 0.8024 -> 80
  const mid = lastSet(h, 4, 18);
  assert.ok(mid > 75 && mid < 85, `keyframes mid-segment biased by cubic-bezier (got ${mid}, linear would be 50)`);
  softTick(h, 50);
  assert.equal(lastSet(h, 4, 18), 100, 'keyframes hits middle frame exactly');
  softTick(h, 100);
  assert.equal(lastSet(h, 4, 18), 200, 'keyframes hits final frame exactly');
  console.log('PASS keyframes() accepts function easing (mid-segment=' + mid + ' vs 50 linear)');
}

// 7. repeat + direction:'alternate' with function easing: no crash, exact final endpoint, single onComplete.
{
  const h = run();
  vm.runInContext(`
    var done7 = 0;
    var ease7 = lume.anim.easingCubicBezier(0.42, 0, 0.58, 1);
    lume.anim.to(5, {
      attr: 'x', from: 10, to: 110, durationMs: 40, easing: ease7,
      repeat: 1, direction: 'alternate', onComplete: function () { done7++; }
    });
  `, h.ctx);
  softTick(h, 20);  // cycle 0, t=0.5 -> 60
  const forwardMid = lastSet(h, 5, 18);
  assert.ok(forwardMid >= 55 && forwardMid <= 65, `forward midpoint near 60 (got ${forwardMid})`);
  softTick(h, 40);  // cycle 1 start -> reversed t=1 -> 110
  assert.equal(lastSet(h, 5, 18), 110, 'alternate turnaround hits 110');
  softTick(h, 60);  // cycle 1, reversed t=0.5 -> 60
  const reverseMid = lastSet(h, 5, 18);
  assert.ok(reverseMid >= 55 && reverseMid <= 65, `reverse midpoint near 60 (got ${reverseMid})`);
  softTick(h, 80);  // done -> cycle=1, reversed t=0 -> 10
  assert.equal(lastSet(h, 5, 18), 10, 'alternate final tick lands exactly on from=10');
  assert.equal(vm.runInContext('done7', h.ctx), 1, 'onComplete fires exactly once');
  assert.equal(vm.runInContext('Object.keys(__animSoft).length', h.ctx), 0, 'soft table drained');
  assert.equal(vm.runInContext('__animTimer', h.ctx), 0, 'shared interval cleared when idle');
  console.log('PASS repeat + alternate lands on exact endpoint 10 with single onComplete');
}

// 8. Regression compatibility: cancel, sequence, stagger with function easing share one interval.
{
  const h = run();
  vm.runInContext(`
    var ease8 = lume.anim.easingCubicBezier(0.2, 0.8, 0.2, 1);
    // 8a. cancel suppresses onComplete
    var cancelledDone = 0;
    lume.anim.to(10, {attr: 'x', from: 0, to: 100, durationMs: 64, easing: ease8, onComplete: function () { cancelledDone++; }});
    lume.anim.cancel(10, 'x');
    // 8b. sequence of two steps using function easing
    var seqSteps = [], seqDone = 0;
    lume.anim.sequence([
      {node: 11, attr: 'x', from: 0, to: 50, durationMs: 32, easing: ease8},
      {node: 11, attr: 'y', from: 0, to: 80, durationMs: 32, easing: ease8}
    ], {
      onStep: function (i) { seqSteps.push(i); },
      onComplete: function () { seqDone++; }
    });
    // 8c. stagger of 3 nodes using function easing
    var stagDone = 0;
    lume.anim.stagger([12, 13, 14], function () {
      return {attr: 'x', from: 0, to: 100, durationMs: 32, easing: ease8};
    }, {eachMs: 16, onComplete: function () { stagDone++; }});
  `, h.ctx);
  // Active timers: 1 shared soft interval + 2 stagger delay timeouts for nodes 13 and 14.
  const timerId = vm.runInContext('__animTimer', h.ctx);
  assert.ok(timerId !== 0, 'shared soft timer active');
  for (let t = 16; t <= 160; t += 16) engineTick(h, t);
  assert.equal(vm.runInContext('cancelledDone', h.ctx), 0, 'cancel suppressed onComplete');
  assert.deepEqual(Array.from(vm.runInContext('seqSteps', h.ctx)), [0, 1], 'sequence ran both steps');
  assert.equal(vm.runInContext('seqDone', h.ctx), 1, 'sequence completed once');
  assert.equal(lastSet(h, 11, 18), 50, 'sequence step 0 landed on 50');
  assert.equal(lastSet(h, 11, 19), 80, 'sequence step 1 landed on 80');
  assert.equal(vm.runInContext('stagDone', h.ctx), 1, 'stagger completed once');
  assert.equal(lastSet(h, 12, 18), 100, 'stagger node 12 landed on 100');
  assert.equal(lastSet(h, 13, 18), 100, 'stagger node 13 landed on 100');
  assert.equal(lastSet(h, 14, 18), 100, 'stagger node 14 landed on 100');
  assert.equal(vm.runInContext('Object.keys(__animSoft).length', h.ctx), 0, 'all soft entries drained');
  assert.equal(vm.runInContext('Object.keys(__timers).length', h.ctx), 0, 'all timers cleared');
  assert.equal(vm.runInContext('__animTimer', h.ctx), 0, 'shared soft interval cleared');
  assert.equal(animates(h).length, 0, 'no nativeAnimate calls across cancel/sequence/stagger');
  console.log('PASS cancel / sequence / stagger work with function easing on single shared interval');
}

// 9. Pure arithmetic micro-benchmark: 1e5 evaluations, no throws, print host timing (informational).
{
  const h = run();
  const fn9 = vm.runInContext('lume.anim.easingCubicBezier(0.25, 0.1, 0.25, 1)', h.ctx);
  let warm = 0;
  for (let i = 0; i < 10000; i++) warm += fn9((i & 1023) / 1023);
  const t0 = process.hrtime.bigint();
  let acc = 0;
  for (let i = 0; i < 100000; i++) acc += fn9((i & 1023) / 1023);
  const elapsedMs = Number(process.hrtime.bigint() - t0) / 1e6;
  assert.ok(Number.isFinite(warm) && Number.isFinite(acc) && acc > 0, '1e5 evaluations produce finite sum');
  console.log('PASS 1e5 evaluations completed cleanly in ' + elapsedMs.toFixed(2) + ' ms (host Node.js reference only, sum=' + acc.toFixed(2) + ')');
}

console.log('ALL r328 easingCubicBezier checks passed');
