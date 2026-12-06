/* r327 host harness for profile-only `lume.perf.onFrame(cb)`.
 *
 * Exercises the frame-budget observer contract on top of tests/lib/prelude_runner.js
 * without altering prelude_runner.js semantics (the profile stub is installed on
 * app.lume.perf per run, mirroring CONFIG_LUME_PERF_PROFILE=y builds), and checks
 * that existing r140 lume.perf bindings and .d.ts declarations do not regress.
 *
 * Usage:
 *   node tests/r327_perf_onframe.js
 */
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { runApp } = require('./lib/prelude_runner');

const ROOT = path.resolve(__dirname, '..');

let passed = 0;
function check(label, fn) {
  fn();
  passed++;
  console.log('PASS ' + label);
}

/* Host profile stub mirroring firmware/components/lume-engine/lume_engine.c:
 * - null-prototype lume.perf namespace with oomState, allocStats, onFrame
 * - single reused null-prototype sample object created on registration
 * - monotonic uint32 tick counter (wraps modulo 2^32)
 * - non-negative integer clamping on costUs / lateUs / heap / live
 * - exception isolation (swallows throw, ticks continue)
 * - >200 ms callback backpressure cooldown (skips one observer tick) */
function createProfileHost(opts) {
  opts = opts || {};
  const app = runApp('', opts);
  let cb = null;
  let sample = null;
  let tick = (opts.initialTick || 0) >>> 0;
  let skipNext = false;
  let allocLive = opts.live == null ? 412 : opts.live;
  let allocNet = opts.net == null ? 65536 : opts.net;
  let heapFree = opts.heapFree == null ? 7340032 : opts.heapFree;
  let heapLargest = opts.heapLargest == null ? 7208960 : opts.heapLargest;

  const perf = Object.create(null);
  perf.oomState = function oomState() {
    const out = Object.create(null);
    out.active = false;
    out.denials = 0;
    return out;
  };
  perf.allocStats = function allocStats() {
    const out = Object.create(null);
    out.net = allocNet;
    out.live = allocLive;
    return out;
  };
  perf.onFrame = function onFrame(fn) {
    if (arguments.length < 1) return -1;
    if (fn === null) {
      cb = null;
      sample = null;
      skipNext = false;
      return 0;
    }
    if (typeof fn !== 'function') return -1;
    if (sample === null) {
      sample = Object.create(null);
      sample.tick = 0;
      sample.costUs = 0;
      sample.lateUs = 0;
      sample.heapFree = 0;
      sample.heapLargest = 0;
      sample.live = 0;
    }
    cb = fn;
    skipNext = false;
    return 0;
  };
  app.lume.perf = perf;

  function clampNonNegInt(v) {
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return 0;
    return Math.trunc(v);
  }

  function dispatchTick(metrics) {
    metrics = metrics || {};
    vm.runInContext('__lume_tick()', app.ctx);
    tick = (tick + 1) >>> 0;
    if (cb === null || sample === null) return tick;
    if (skipNext) {
      skipNext = false;
      return tick;
    }
    sample.tick = tick;
    sample.costUs = clampNonNegInt(metrics.costUs == null ? 320 : metrics.costUs);
    sample.lateUs = clampNonNegInt(metrics.lateUs == null ? 45 : metrics.lateUs);
    sample.heapFree = clampNonNegInt(metrics.heapFree == null ? heapFree : metrics.heapFree);
    sample.heapLargest = clampNonNegInt(metrics.heapLargest == null ? heapLargest : metrics.heapLargest);
    sample.live = clampNonNegInt(metrics.live == null ? allocLive : metrics.live);

    const activeCb = cb;
    const activeSample = sample;
    try {
      activeCb(activeSample);
    } catch (_err) {
      /* Firmware clears the pending QuickJS exception without logging or crashing. */
    }
    if (metrics.cbElapsedUs != null && metrics.cbElapsedUs > 200000) {
      skipNext = true;
    }
    return tick;
  }

  return {
    app,
    ctx: app.ctx,
    lume: app.lume,
    dispatchTick,
    hasCallback: () => cb !== null,
    currentTick: () => tick,
  };
}

// 1. lume.perf exists, has onFrame, onFrame(cb) returns 0, invalid args return -1.
check('lume.perf exists with onFrame; valid cb returns 0, bad args return -1', () => {
  const h = createProfileHost();
  const res = vm.runInContext(`
    ({
      hasPerf: typeof lume.perf === 'object' && lume.perf !== null,
      nullProto: Object.getPrototypeOf(lume.perf) === null,
      hasOnFrame: typeof lume.perf.onFrame === 'function',
      hasOomState: typeof lume.perf.oomState === 'function',
      hasAllocStats: typeof lume.perf.allocStats === 'function',
      rcOk: lume.perf.onFrame(function () {}),
      rcNoArg: lume.perf.onFrame(),
      rcUndef: lume.perf.onFrame(undefined),
      rcNum: lume.perf.onFrame(42),
      rcStr: lume.perf.onFrame('cb'),
      rcObj: lume.perf.onFrame({})
    })
  `, h.ctx);
  assert.equal(res.hasPerf, true);
  assert.equal(res.nullProto, true);
  assert.equal(res.hasOnFrame, true);
  assert.equal(res.hasOomState, true);
  assert.equal(res.hasAllocStats, true);
  assert.equal(res.rcOk, 0);
  assert.equal(res.rcNoArg, -1);
  assert.equal(res.rcUndef, -1);
  assert.equal(res.rcNum, -1);
  assert.equal(res.rcStr, -1);
  assert.equal(res.rcObj, -1);
});

// 2. Fake tick dispatch delivers strictly monotonic tick +1 (5 samples) and null-proto reused sample.
check('fake tick dispatch delivers monotonic tick +1 and null-prototype reused sample', () => {
  const h = createProfileHost();
  vm.runInContext(`
    var seenTicks = [];
    var refs = [];
    var protoNull = true;
    var rc = lume.perf.onFrame(function (s) {
      seenTicks.push(s.tick);
      refs.push(s);
      if (Object.getPrototypeOf(s) !== null) protoNull = false;
    });
  `, h.ctx);
  for (let i = 0; i < 5; i++) {
    h.dispatchTick({ costUs: 100 + i * 50, lateUs: i * 10 });
  }
  const out = vm.runInContext('({ rc: rc, seenTicks: seenTicks, sameRef: refs[0] === refs[4], protoNull: protoNull })', h.ctx);
  assert.equal(out.rc, 0);
  assert.deepEqual(Array.from(out.seenTicks), [1, 2, 3, 4, 5]);
  assert.equal(out.sameRef, true, 'sample object is reused across ticks');
  assert.equal(out.protoNull, true, 'sample object has null prototype');
});

// 3. onFrame(null) unregisters; 3 subsequent ticks deliver 0 callbacks; repeated null is idempotent.
check('onFrame(null) unregisters and repeated null is idempotent', () => {
  const h = createProfileHost();
  vm.runInContext(`
    var count = 0;
    lume.perf.onFrame(function () { count++; });
  `, h.ctx);
  h.dispatchTick();
  h.dispatchTick();
  const rc1 = vm.runInContext('lume.perf.onFrame(null)', h.ctx);
  assert.equal(rc1, 0);
  assert.equal(h.hasCallback(), false);
  h.dispatchTick();
  h.dispatchTick();
  h.dispatchTick();
  const rc2 = vm.runInContext('lume.perf.onFrame(null)', h.ctx);
  assert.equal(rc2, 0);
  assert.equal(vm.runInContext('count', h.ctx), 2);
});

// 4. Re-registration: A then B -> only B receives; A stops receiving immediately.
check('re-registration replaces A with B cleanly without firing A again', () => {
  const h = createProfileHost();
  vm.runInContext(`
    var hitsA = 0, hitsB = 0, ticksB = [];
    var rcA = lume.perf.onFrame(function () { hitsA++; });
  `, h.ctx);
  h.dispatchTick();
  h.dispatchTick();
  const rcB = vm.runInContext(`
    lume.perf.onFrame(function (s) { hitsB++; ticksB.push(s.tick); });
  `, h.ctx);
  assert.equal(rcB, 0);
  h.dispatchTick();
  h.dispatchTick();
  h.dispatchTick();
  const res = vm.runInContext('({ rcA: rcA, hitsA: hitsA, hitsB: hitsB, ticksB: ticksB })', h.ctx);
  assert.equal(res.rcA, 0);
  assert.equal(res.hitsA, 2);
  assert.equal(res.hitsB, 3);
  assert.deepEqual(Array.from(res.ticksB), [3, 4, 5]);
});

// 5. Callback throws exception: runner does not crash and subsequent ticks keep incrementing.
check('throwing callback does not crash engine and ticks keep advancing', () => {
  const h = createProfileHost();
  vm.runInContext(`
    var attempts = 0;
    var throwTicks = [];
    lume.perf.onFrame(function (s) {
      attempts++;
      throwTicks.push(s.tick);
      throw new Error('observer boom ' + s.tick);
    });
  `, h.ctx);
  h.dispatchTick();
  h.dispatchTick();
  h.dispatchTick();
  const mid = vm.runInContext('({ attempts: attempts, throwTicks: throwTicks })', h.ctx);
  assert.equal(mid.attempts, 3);
  assert.deepEqual(Array.from(mid.throwTicks), [1, 2, 3]);

  // Recover with a healthy callback on the next tick.
  vm.runInContext(`
    var recoveredTick = 0;
    lume.perf.onFrame(function (s) { recoveredTick = s.tick; });
  `, h.ctx);
  h.dispatchTick();
  assert.equal(vm.runInContext('recoveredTick', h.ctx), 4);
});

// 6. Field types, non-negative integer clamping, uint32 wrap, and >200 ms cooldown.
check('sample fields are non-negative integers, negative deltas clamp to 0, uint32 wraps, cooldown skips 1 tick', () => {
  const h = createProfileHost({ initialTick: 0xfffffffe });
  vm.runInContext(`
    var copies = [];
    lume.perf.onFrame(function (s) {
      copies.push({
        tick: s.tick,
        costUs: s.costUs,
        lateUs: s.lateUs,
        heapFree: s.heapFree,
        heapLargest: s.heapLargest,
        live: s.live
      });
    });
  `, h.ctx);
  // Tick 0xFFFFFFFF with negative deltas -> clamped to 0.
  h.dispatchTick({ costUs: -15, lateUs: -99, heapFree: 7000000, heapLargest: 6900000, live: 500 });
  // Tick 0 (uint32 wrap) with an over-budget (>200 ms) callback elapsed time.
  h.dispatchTick({ costUs: 1234.9, lateUs: 56.7, heapFree: 6999000, heapLargest: 6890000, live: 501, cbElapsedUs: 250000 });
  // Tick 1: skipped by backpressure cooldown.
  h.dispatchTick({ costUs: 200, lateUs: 10 });
  // Tick 2: delivered normally again.
  h.dispatchTick({ costUs: 250, lateUs: 12 });

  const copies = vm.runInContext('copies', h.ctx);
  assert.equal(copies.length, 3, '3 delivered samples (1 skipped by >200 ms cooldown)');
  assert.equal(copies[0].tick, 0xffffffff);
  assert.equal(copies[0].costUs, 0, 'negative costUs clamped to 0');
  assert.equal(copies[0].lateUs, 0, 'negative lateUs clamped to 0');
  assert.equal(copies[1].tick, 0, 'uint32 wrap 0xFFFFFFFF -> 0');
  assert.equal(copies[1].costUs, 1234);
  assert.equal(copies[1].lateUs, 56);
  assert.equal(copies[2].tick, 2, 'tick 1 skipped by cooldown, tick 2 delivered');
  for (const s of copies) {
    for (const k of ['tick', 'costUs', 'lateUs', 'heapFree', 'heapLargest', 'live']) {
      assert.equal(typeof s[k], 'number', k + ' is number');
      assert.equal(Number.isInteger(s[k]) && s[k] >= 0, true, k + ' is non-negative integer: ' + s[k]);
    }
  }
});

// 7. Existing r140 lume.perf members and profile-only C gating do not regress.
check('r140 lume.perf members and CONFIG_LUME_PERF_PROFILE gating intact across .d.ts, header, and engine C', () => {
  const dts = fs.readFileSync(path.join(ROOT, 'runtime/types/lume.d.ts'), 'utf8');
  const bindingH = fs.readFileSync(path.join(ROOT, 'firmware/components/lume-engine/include/lume_perf_binding.h'), 'utf8');
  const engineC = fs.readFileSync(path.join(ROOT, 'firmware/components/lume-engine/lume_engine.c'), 'utf8');

  assert.match(dts, /declare namespace lume\.perf\s*\{/);
  assert.match(dts, /interface FrameSample\s*\{/);
  for (const field of ['tick:', 'costUs:', 'lateUs:', 'heapFree:', 'heapLargest:', 'live:']) {
    assert.ok(dts.includes(field), 'lume.d.ts FrameSample missing ' + field);
  }
  assert.match(dts, /function oomState\(\)/);
  assert.match(dts, /function allocStats\(\)/);
  assert.match(dts, /function onFrame\(/);

  assert.ok(bindingH.includes('#define LUME_PERF_OOM_STATE_NAME    "oomState"'));
  assert.ok(bindingH.includes('#define LUME_PERF_ALLOC_STATS_NAME  "allocStats"'));

  assert.ok(engineC.includes('js_perf_oom_state'));
  assert.ok(engineC.includes('js_perf_alloc_stats'));
  assert.ok(engineC.includes('js_perf_on_frame'));
  assert.ok(engineC.includes('JS_NewCFunction(ctx, js_perf_on_frame, "onFrame", 1)'));
  // Verify teardown releases the callback in both failed-eval and normal recycle paths.
  const releaseCalls = (engineC.match(/perf_frame_release\(ctx\);/g) || []).length;
  assert.equal(releaseCalls, 2, 'perf_frame_release(ctx) must be called in both teardown paths');
  // Verify the onFrame C block contains zero ESP_LOG calls.
  const onFrameStart = engineC.indexOf('/* r327: profile-only per-tick frame-budget observer');
  const onFrameEnd = engineC.indexOf('#endif /* CONFIG_LUME_PERF_PROFILE */', onFrameStart);
  assert.ok(onFrameStart > 0 && onFrameEnd > onFrameStart, 'r327 C block bounded by CONFIG_LUME_PERF_PROFILE');
  const onFrameBlock = engineC.slice(onFrameStart, onFrameEnd);
  assert.equal(/ESP_LOG/.test(onFrameBlock), false, 'onFrame C implementation must not emit serial logs');
});

// 8. Consumer app examples/frame_budget/app.js: profile-off guard + profile-on telemetry + 466x466 round adapt.
check('examples/frame_budget/app.js renders perf n/a without lume.perf and reports FRAME summary with lume.perf', () => {
  const appSrc = fs.readFileSync(path.join(ROOT, 'examples/frame_budget/app.js'), 'utf8');
  assert.equal(/[^\x00-\x7F]/.test(appSrc), false, 'frame_budget/app.js must be pure ASCII');

  // Non-profile (no lume.perf) on 466x466 round screen: must render "perf n/a" without throwing.
  const noPerf = runApp(appSrc, { screen: { w: 466, h: 466 } });
  const textWrites = noPerf.messages
    .filter(m => m[0] === 'attr' && m[2] === 0 && typeof m[3] === 'string')
    .map(m => m[3]);
  assert.ok(textWrites.some(t => t.includes('perf n/a')), 'non-profile mode must show perf n/a');

  // Profile mode on 480x480: receives samples, updates telemetry, and emits 1s FRAME summary log.
  let fakeNow = 1000;
  const logs = [];
  const h = createProfileHost({
    screen: { w: 480, h: 480 },
    onLog: msg => logs.push(String(msg)),
  });
  h.lume._nowMs = () => fakeNow;
  vm.runInContext(appSrc, h.ctx, { filename: 'examples/frame_budget/app.js' });
  assert.equal(h.hasCallback(), true, 'frame_budget must register lume.perf.onFrame when present');
  for (let i = 1; i <= 60; i++) {
    fakeNow += 20;
    h.dispatchTick({ costUs: 400 + (i % 10) * 100, lateUs: 80 + (i % 5) * 20, heapFree: 7340032, heapLargest: 7208960, live: 450 });
  }
  assert.ok(logs.some(line => /^FRAME avgCost=\d+ p99=\d+ maxLate=\d+ tick=49 heapFree=7340032 live=450 load=0$/.test(line)),
    'expected 1s FRAME summary log, got: ' + JSON.stringify(logs));
  assert.equal(h.currentTick(), 60, '60 ticks dispatched');
});

console.log('ALL r327_perf_onframe CHECKS PASSED (' + passed + ')');
