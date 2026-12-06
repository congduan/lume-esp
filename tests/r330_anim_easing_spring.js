'use strict';
// r330 host harness for lume.anim.easingSpring() spring physics easing factory.
// Skeleton copied from tests/r328_anim_easing_bezier.js:8-31 (fake _nowMs + manual tick).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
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

// Independent RK4 ODE integrator for m*x'' + c*x' + k*(x - 1) = 0, x(0) = 0, x'(0) = v0.
function rk4Spring(k, c, m, v0, tSec, steps = 4000) {
  const dt = tSec / steps;
  let x = 0, v = v0;
  const acc = (xx, vv) => (-k * (xx - 1) - c * vv) / m;
  for (let i = 0; i < steps; i++) {
    const k1x = v, k1v = acc(x, v);
    const k2x = v + 0.5 * dt * k1v, k2v = acc(x + 0.5 * dt * k1x, v + 0.5 * dt * k1v);
    const k3x = v + 0.5 * dt * k2v, k3v = acc(x + 0.5 * dt * k2x, v + 0.5 * dt * k2v);
    const k4x = v + dt * k3v, k4v = acc(x + dt * k3x, v + dt * k3v);
    x += (dt / 6) * (k1x + 2 * k2x + 2 * k3x + k4x);
    v += (dt / 6) * (k1v + 2 * k2v + 2 * k3v + k4v);
  }
  return x;
}

// 1. Factory return shape: { fn, durationMs } with default opts and explicit overrides.
{
  const h = run();
  const res = vm.runInContext(`
    var sp = lume.anim.easingSpring();
    var spExplicit = lume.anim.easingSpring({ stiffness: 180, damping: 18, mass: 1, durationMs: 1200 });
    var spUndamped = lume.anim.easingSpring({ stiffness: 170, damping: 0, mass: 1 });
    ({
      isObj: typeof sp === 'object' && sp !== null,
      isFn: typeof sp.fn === 'function',
      dur: sp.durationMs,
      isInt: Number.isInteger(sp.durationMs),
      explicitDur: spExplicit.durationMs,
      undampedDur: spUndamped.durationMs
    });
  `, h.ctx);
  assert.equal(res.isObj, true, 'easingSpring returns an object');
  assert.equal(res.isFn, true, 'sp.fn is a function');
  assert.equal(res.isInt, true, 'sp.durationMs is an integer');
  assert.ok(res.dur > 0 && res.dur <= 10000, `default durationMs in 1..10000 (got ${res.dur})`);
  assert.equal(res.explicitDur, 1200, 'explicit durationMs override honored');
  assert.equal(res.undampedDur, 10000, 'damping=0 hits 10000 ms cap');
  console.log('PASS factory shape {fn, durationMs=' + res.dur + '}, override=1200, undamped cap=10000');
}

// 2. Exact endpoints and safe non-finite handling (including velocity != 0).
{
  const h = run();
  const res = vm.runInContext(`
    var sp0 = lume.anim.easingSpring({ stiffness: 170, damping: 14, mass: 1 });
    var spV = lume.anim.easingSpring({ stiffness: 170, damping: 14, mass: 1, velocity: 8 });
    var spNegV = lume.anim.easingSpring({ stiffness: 170, damping: 14, mass: 1, velocity: -5 });
    ({
      a0: sp0.fn(0), a1: sp0.fn(1), aNeg: sp0.fn(-0.5), aOver: sp0.fn(1.5),
      aNaN: sp0.fn(NaN), aInf: sp0.fn(Infinity), aNInf: sp0.fn(-Infinity),
      v0: spV.fn(0), v1: spV.fn(1), vNeg: spV.fn(-0.5), vOver: spV.fn(1.5),
      nv0: spNegV.fn(0), nv1: spNegV.fn(1),
      vBoost: spV.fn(0.05) > sp0.fn(0.05),
      nvDrag: spNegV.fn(0.05) < sp0.fn(0.05)
    });
  `, h.ctx);
  assert.equal(res.a0, 0, 'fn(0) === 0');
  assert.equal(res.a1, 1, 'fn(1) === 1');
  assert.equal(res.aNeg, 0, 'fn(-0.5) === 0');
  assert.equal(res.aOver, 1, 'fn(1.5) === 1');
  assert.equal(res.aNaN, 0, 'fn(NaN) === 0');
  assert.equal(res.aInf, 0, 'fn(Infinity) === 0');
  assert.equal(res.aNInf, 0, 'fn(-Infinity) === 0');
  assert.equal(res.v0, 0, 'velocity != 0 still returns exact 0 at t=0');
  assert.equal(res.v1, 1, 'velocity != 0 still returns exact 1 at t=1');
  assert.equal(res.vNeg, 0, 'velocity != 0 returns 0 for t<0');
  assert.equal(res.vOver, 1, 'velocity != 0 returns 1 for t>1');
  assert.equal(res.nv0, 0, 'negative velocity returns 0 at t=0');
  assert.equal(res.nv1, 1, 'negative velocity returns 1 at t=1');
  assert.equal(res.vBoost, true, 'positive initial velocity advances early displacement');
  assert.equal(res.nvDrag, true, 'negative initial velocity reduces early displacement');
  console.log('PASS endpoints (0/1/clamp/non-finite) exact with zero and non-zero initial velocity');
}

// 3. Three branches (underdamped, critically damped, overdamped) + RK4 numerical cross-check (< 1e-6).
{
  const h = run();
  const critDamping = 2 * Math.sqrt(170);
  const res = vm.runInContext(`
    var spU = lume.anim.easingSpring({ stiffness: 170, damping: 10, mass: 1 });
    var spC = lume.anim.easingSpring({ stiffness: 170, damping: ${critDamping}, mass: 1 });
    var spO = lume.anim.easingSpring({ stiffness: 170, damping: 60, mass: 1 });
    var spUV = lume.anim.easingSpring({ stiffness: 170, damping: 10, mass: 1, velocity: 5 });
    var spCV = lume.anim.easingSpring({ stiffness: 170, damping: ${critDamping}, mass: 1, velocity: 4 });
    var spOV = lume.anim.easingSpring({ stiffness: 170, damping: 60, mass: 1, velocity: 6 });
    function sample(sp, n) {
      var arr = [];
      for (var i = 1; i < n; i++) arr.push(sp.fn(i / n));
      return arr;
    }
    ({
      uDur: spU.durationMs, cDur: spC.durationMs, oDur: spO.durationMs,
      uPts: sample(spU, 100), cPts: sample(spC, 100), oPts: sample(spO, 100),
      rkU: [0.1, 0.3, 0.6].map(function (t) { return [t, spU.fn(t), t * spU.durationMs / 1000]; }),
      rkC: [0.1, 0.3, 0.6].map(function (t) { return [t, spC.fn(t), t * spC.durationMs / 1000]; }),
      rkO: [0.1, 0.3, 0.6].map(function (t) { return [t, spO.fn(t), t * spO.durationMs / 1000]; }),
      rkUV: [0.1, 0.3, 0.6].map(function (t) { return [t, spUV.fn(t), t * spUV.durationMs / 1000]; }),
      rkCV: [0.1, 0.3, 0.6].map(function (t) { return [t, spCV.fn(t), t * spCV.durationMs / 1000]; }),
      rkOV: [0.1, 0.3, 0.6].map(function (t) { return [t, spOV.fn(t), t * spOV.durationMs / 1000]; })
    });
  `, h.ctx);

  const uMax = Math.max(...res.uPts);
  const cMax = Math.max(...res.cPts);
  const oMax = Math.max(...res.oPts);
  assert.ok(uMax > 1.2, `underdamped must overshoot significantly (max=${uMax})`);
  assert.ok(cMax <= 1 + 1e-12, `critically damped (v0=0) must not overshoot (max=${cMax})`);
  assert.ok(oMax <= 1 + 1e-12, `overdamped (v0=0) must never exceed 1 (max=${oMax})`);

  // Overdamped and critically damped (v0=0) are strictly monotonically approaching 1.
  for (let i = 1; i < res.oPts.length; i++) {
    assert.ok(res.oPts[i] >= res.oPts[i - 1], `overdamped monotonic at i=${i}`);
  }
  for (let i = 1; i < res.cPts.length; i++) {
    assert.ok(res.cPts[i] >= res.cPts[i - 1], `critically damped monotonic at i=${i}`);
  }
  // Underdamped envelope decays: error near end is far smaller than early peak overshoot.
  const uEarlyErr = Math.abs(uMax - 1);
  const uLateErr = Math.abs(res.uPts[res.uPts.length - 1] - 1);
  assert.ok(uLateErr < uEarlyErr * 0.05, `underdamped envelope decays (early=${uEarlyErr}, late=${uLateErr})`);

  // RK4 cross-check across all 3 branches (with and without velocity).
  let maxRkErr = 0;
  const rkGroups = [
    ['under v0=0', 170, 10, 1, 0, res.rkU],
    ['crit  v0=0', 170, critDamping, 1, 0, res.rkC],
    ['over  v0=0', 170, 60, 1, 0, res.rkO],
    ['under v0=5', 170, 10, 1, 5, res.rkUV],
    ['crit  v0=4', 170, critDamping, 1, 4, res.rkCV],
    ['over  v0=6', 170, 60, 1, 6, res.rkOV]
  ];
  for (const [label, k, c, m, v0, pts] of rkGroups) {
    for (const [tNorm, actual, tSec] of pts) {
      const ref = rk4Spring(k, c, m, v0, tSec);
      const err = Math.abs(actual - ref);
      if (err > maxRkErr) maxRkErr = err;
      assert.ok(err < 1e-6, `${label} at t=${tNorm} (${tSec}s): analytic=${actual}, rk4=${ref}, err=${err}`);
    }
  }
  console.log('PASS 3 branches (under max=' + uMax.toFixed(4) + ' dur=' + res.uDur + 'ms, crit max=' +
    cMax.toFixed(4) + ' dur=' + res.cDur + 'ms, over max=' + oMax.toFixed(4) + ' dur=' + res.oDur +
    'ms); RK4 maxErr=' + maxRkErr.toExponential(2));
}

// 4. Convergence: underdamped group settles within precision before t=1 (5 sampled t points).
{
  const h = run();
  const prec = 0.005;
  const pts = vm.runInContext(`
    var sp = lume.anim.easingSpring({ stiffness: 170, damping: 10, mass: 1, precision: ${prec} });
    [0.985, 0.990, 0.994, 0.997, 0.999].map(function (t) { return [t, sp.fn(t)]; });
  `, h.ctx);
  for (const [t, y] of pts) {
    assert.ok(Math.abs(y - 1) < prec, `converged at t=${t}: |${y} - 1| = ${Math.abs(y - 1)} < ${prec}`);
  }
  console.log('PASS convergence before t=1 across 5 samples: maxTailErr=' +
    Math.max(...pts.map(([, y]) => Math.abs(y - 1))).toExponential(2) + ' < ' + prec);
}

// 5. Precision monotonicity: smaller precision => durationMs >= larger precision.
{
  const h = run();
  const durs = vm.runInContext(`
    [
      lume.anim.easingSpring({ stiffness: 170, damping: 10, mass: 1, precision: 0.05 }).durationMs,
      lume.anim.easingSpring({ stiffness: 170, damping: 10, mass: 1, precision: 0.005 }).durationMs,
      lume.anim.easingSpring({ stiffness: 170, damping: 10, mass: 1, precision: 0.001 }).durationMs
    ];
  `, h.ctx);
  assert.ok(durs[0] <= durs[1] && durs[1] <= durs[2], `precision monotonicity failed: ${JSON.stringify(durs)}`);
  assert.ok(durs[0] < durs[2], `tighter precision should extend settling time: ${JSON.stringify(durs)}`);
  console.log('PASS precision monotonicity (0.05 -> ' + durs[0] + 'ms, 0.005 -> ' + durs[1] + 'ms, 0.001 -> ' + durs[2] + 'ms)');
}

// 6. Invalid arguments throw Error matching /lume: easingSpring/.
{
  const h = run();
  const bad = [
    'lume.anim.easingSpring(null)',
    'lume.anim.easingSpring("bad")',
    'lume.anim.easingSpring([])',
    'lume.anim.easingSpring({ stiffness: 0 })',
    'lume.anim.easingSpring({ stiffness: -1 })',
    'lume.anim.easingSpring({ stiffness: NaN })',
    'lume.anim.easingSpring({ stiffness: "x" })',
    'lume.anim.easingSpring({ damping: -1 })',
    'lume.anim.easingSpring({ damping: Infinity })',
    'lume.anim.easingSpring({ mass: 0 })',
    'lume.anim.easingSpring({ mass: -2 })',
    'lume.anim.easingSpring({ velocity: NaN })',
    'lume.anim.easingSpring({ precision: 0 })',
    'lume.anim.easingSpring({ precision: 1 })',
    'lume.anim.easingSpring({ precision: 2 })',
    'lume.anim.easingSpring({ durationMs: 0 })',
    'lume.anim.easingSpring({ durationMs: 60001 })',
    'lume.anim.easingSpring({ durationMs: 12.5 })'
  ];
  for (const code of bad) {
    assert.throws(() => vm.runInContext(code, h.ctx), /lume: easingSpring/, code);
  }
  console.log('PASS invalid arguments (' + bad.length + ' cases) throw lume: easingSpring error');
}

// 7. Full-stack anim.to() track: overshoot reaches x, opacity clamps, exact final 100, single onComplete, wrapper rejection, keyframes/sequence/stagger/transition.
{
  const h = run();
  const dur = vm.runInContext(`
    var doneCount = 0;
    var sp = lume.anim.easingSpring({ stiffness: 170, damping: 10, mass: 1 });
    lume.anim.to(1, {
      attr: 'x', from: 0, to: 100, durationMs: sp.durationMs, easing: sp.fn,
      onComplete: function () { doneCount++; }
    });
    lume.anim.to(2, {
      attr: 'opacity', from: 0, to: 1, durationMs: sp.durationMs, easing: sp.fn
    });
    sp.durationMs;
  `, h.ctx);
  assert.equal(animates(h).length, 0, 'spring easing must use soft path, never nativeAnimate');

  let maxX = -Infinity, maxOpacity = -Infinity;
  for (let t = 0; t <= dur + 16; t += 16) {
    softTick(h, t);
    const x = lastSet(h, 1, 18);
    const op = lastSet(h, 2, 15);
    if (x > maxX) maxX = x;
    if (op > maxOpacity) maxOpacity = op;
  }
  assert.ok(maxX > 100, `overshoot must reach attribute x (maxX=${maxX})`);
  assert.equal(maxOpacity, 255, `opacity must clamp overshoot to 255 (maxOpacity=${maxOpacity})`);
  assert.equal(lastSet(h, 1, 18), 100, 'final tick lands on exact 100');
  assert.equal(vm.runInContext('doneCount', h.ctx), 1, 'onComplete fires exactly once');
  assert.equal(vm.runInContext('Object.keys(__animSoft).length', h.ctx), 0, 'soft table drained');
  assert.equal(vm.runInContext('__animTimer', h.ctx), 0, 'shared soft interval cleared');

  // Passing the { fn, durationMs } object directly (instead of sp.fn) must throw cleanly.
  assert.throws(() => vm.runInContext(`
    lume.anim.to(1, { attr: 'x', from: 0, to: 100, durationMs: sp.durationMs, easing: sp });
  `, h.ctx), /unsupported easing/, 'wrapper object must not be accepted directly as easing');

  // transition still rejects function easing; keyframes/sequence/stagger accept sp.fn on shared timer.
  assert.throws(() => vm.runInContext(`
    var s = signal(0);
    View({ style: { x: s, transition: { property: 'x', durationMs: 100, easing: sp.fn } } });
  `, h.ctx), /transition requires a native easing/, 'transition rejects spring fn');

  const h2 = run();
  vm.runInContext(`
    var sp2 = lume.anim.easingSpring({ stiffness: 260, damping: 18, mass: 1, durationMs: 64 });
    var seqDone = 0, stagDone = 0;
    lume.anim.keyframes(3, 'x', [{ offset: 0, value: 0 }, { offset: 1, value: 120 }], { durationMs: 64, easing: sp2.fn });
    lume.anim.sequence([
      { node: 4, attr: 'x', from: 0, to: 50, durationMs: 32, easing: sp2.fn },
      { node: 4, attr: 'y', from: 0, to: 80, durationMs: 32, easing: sp2.fn }
    ], { onComplete: function () { seqDone++; } });
    lume.anim.stagger([5, 6], function () {
      return { attr: 'x', from: 0, to: 90, durationMs: 32, easing: sp2.fn };
    }, { eachMs: 16, onComplete: function () { stagDone++; } });
  `, h2.ctx);
  for (let t = 16; t <= 160; t += 16) engineTick(h2, t);
  assert.equal(lastSet(h2, 3, 18), 120, 'keyframes landed on 120');
  assert.equal(lastSet(h2, 4, 18), 50, 'sequence step 0 landed on 50');
  assert.equal(lastSet(h2, 4, 19), 80, 'sequence step 1 landed on 80');
  assert.equal(vm.runInContext('seqDone', h2.ctx), 1, 'sequence completed once');
  assert.equal(vm.runInContext('stagDone', h2.ctx), 1, 'stagger completed once');
  assert.equal(lastSet(h2, 5, 18), 90, 'stagger node 5 landed on 90');
  assert.equal(lastSet(h2, 6, 18), 90, 'stagger node 6 landed on 90');
  assert.equal(vm.runInContext('__animTimer', h2.ctx), 0, 'shared interval cleared');
  assert.equal(animates(h2).length, 0, 'no nativeAnimate calls across keyframes/sequence/stagger');
  console.log('PASS anim.to() soft path (maxX=' + maxX + ' overshoot, opacity=255 clamp, end=100, onComplete=1) + keyframes/sequence/stagger/transition ok');
}

// 8. Determinism & zero-state purity across 10,000 repeated calls.
{
  const h = run();
  const ok = vm.runInContext(`
    var sp = lume.anim.easingSpring({ stiffness: 180, damping: 16, mass: 1 });
    var ref = [];
    for (var i = 0; i < 100; i++) ref.push(sp.fn(i / 100));
    var match = true;
    for (var k = 0; k < 10000; k++) {
      var idx = k % 100;
      if (sp.fn(idx / 100) !== ref[idx]) { match = false; break; }
    }
    match;
  `, h.ctx);
  assert.equal(ok, true, '10,000 repeated calls produce bit-identical results without side effects');
  console.log('PASS 10000 repeated fn(t) calls bit-identical (stateless closure; host cannot measure QuickJS heap)');
}

// 9. Pure arithmetic micro-benchmark: 1e5 evaluations (host Node.js reference only).
{
  const h = run();
  const fn9 = vm.runInContext('lume.anim.easingSpring({ stiffness: 180, damping: 18, mass: 1 }).fn', h.ctx);
  let warm = 0;
  for (let i = 0; i < 10000; i++) warm += fn9((i & 1023) / 1023);
  const t0 = process.hrtime.bigint();
  let acc = 0;
  for (let i = 0; i < 100000; i++) acc += fn9((i & 1023) / 1023);
  const elapsedMs = Number(process.hrtime.bigint() - t0) / 1e6;
  assert.ok(Number.isFinite(warm) && Number.isFinite(acc) && acc > 0, '1e5 evaluations produce finite sum');
  console.log('PASS 1e5 evaluations completed cleanly in ' + elapsedMs.toFixed(2) + ' ms (host Node.js reference only, sum=' + acc.toFixed(2) + ')');
}

// 10. Non-regression: easingCubicBezier still present in prelude and runtime/types/lume.d.ts alongside easingSpring.
{
  const h = run();
  const bezMid = vm.runInContext('lume.anim.easingCubicBezier(0.25, 0.1, 0.25, 1)(0.5)', h.ctx);
  assert.ok(Math.abs(bezMid - 0.802403) < 1e-3, 'easingCubicBezier regression check');
  const dts = fs.readFileSync(path.join(__dirname, '../runtime/types/lume.d.ts'), 'utf8');
  assert.ok(dts.includes('type Easing = NativeEasing'), 'Easing union type intact in lume.d.ts');
  assert.ok(dts.includes('function easingCubicBezier('), 'easingCubicBezier intact in lume.d.ts');
  assert.ok(dts.includes('interface SpringOptions'), 'SpringOptions declared in lume.d.ts');
  assert.ok(dts.includes('interface SpringEasing'), 'SpringEasing declared in lume.d.ts');
  assert.ok(dts.includes('function easingSpring(opts?: SpringOptions): SpringEasing;'), 'easingSpring declared in lume.d.ts');
  console.log('PASS non-regression: easingCubicBezier + Easing union + SpringOptions/SpringEasing/easingSpring intact');
}

console.log('ALL r330 easingSpring checks passed');
