/* r348 host harness for profile-only `lume.perf.jsStats()`.
 *
 * Drives the real prelude via tests/lib/prelude_runner.js without modifying
 * prelude_runner.js semantics, extracts and executes the exact profile-only
 * `k_perf_js_tick_shim` from firmware/components/lume-engine/lume_engine.c,
 * installs the profile-only `lume.perf` host mirror (oomState, allocStats,
 * onFrame, jsStats) sharing one uint32 tick counter, and verifies every
 * contract clause plus the consumer app examples/perf_jsstats/app.js.
 *
 * Usage:
 *   node tests/r348_perf_jsstats.js
 */
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { runApp } = require('./lib/prelude_runner');

const ROOT = path.resolve(__dirname, '..');
const ENGINE_C_PATH = path.join(ROOT, 'firmware/components/lume-engine/lume_engine.c');
const ENGINE_C = fs.readFileSync(ENGINE_C_PATH, 'utf8');

let passed = 0;
function check(label, fn) {
  fn();
  passed++;
  console.log('PASS ' + label);
}

/* Extract the exact C string literal `k_perf_js_tick_shim` from lume_engine.c
 * so the host harness executes the identical __lume_tick counter shim that
 * profile firmware evaluates right after lume_prelude_js. */
function extractTickShim(source) {
  const m = source.match(/static const char k_perf_js_tick_shim\[\]\s*=\s*([\s\S]*?)"\s*;/);
  assert.ok(m, 'k_perf_js_tick_shim not found in lume_engine.c');
  const raw = m[1] + '"';
  const parts = [];
  for (const lit of raw.matchAll(/"((?:\\.|[^"\\])*)"/g)) {
    parts.push(JSON.parse('"' + lit[1] + '"'));
  }
  const code = parts.join('');
  assert.ok(code.includes('__perf_last_timers'), 'tick shim must record __perf_last_timers');
  return code;
}

const TICK_SHIM = extractTickShim(ENGINE_C);

/* Host profile mirror matching lume_engine.c under CONFIG_LUME_PERF_PROFILE=y:
 * - evaluates the exact firmware k_perf_js_tick_shim on top of prelude.js
 * - null-prototype lume.perf with oomState, allocStats, onFrame, jsStats
 * - single shared uint32 tick counter (`s_frame_tick` equivalent)
 * - jsStats reads __perf_last_timers, __timers, __animActive U __animSoft,
 *   and lume.apps.entries() lazily with zero side effects */
function createProfileHost(opts) {
  opts = opts || {};
  const app = runApp('', opts);
  vm.runInContext(TICK_SHIM, app.ctx, { filename: '<lume-perf-tick>' });

  let cb = null;
  let sample = null;
  let tick = (opts.initialTick || 0) >>> 0;
  let skipNext = false;
  let fakeNow = opts.initialNow == null ? 1000 : opts.initialNow;
  app.lume._nowMs = () => fakeNow;

  const perf = Object.create(null);
  perf.oomState = function oomState() {
    const out = Object.create(null);
    out.active = false;
    out.denials = 0;
    return out;
  };
  perf.allocStats = function allocStats() {
    const out = Object.create(null);
    out.net = 65536;
    out.live = 412;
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
  perf.jsStats = function jsStats() {
    const raw = vm.runInContext(`(function () {
      var timers = (typeof __perf_last_timers === 'number' && isFinite(__perf_last_timers) && __perf_last_timers >= 0)
        ? (__perf_last_timers >>> 0) : 0;
      var timersLive = (__timers && typeof __timers === 'object') ? Object.keys(__timers).length : 0;
      var anims = (__animActive && typeof __animActive === 'object') ? Object.keys(__animActive).length : 0;
      if (__animSoft && typeof __animSoft === 'object') {
        var sk = Object.keys(__animSoft);
        for (var i = 0; i < sk.length; i++) {
          if (!__animActive || !Object.prototype.hasOwnProperty.call(__animActive, sk[i])) anims++;
        }
      }
      var apps = 0;
      try {
        if (lume && lume.apps && typeof lume.apps.entries === 'function') {
          var list = lume.apps.entries();
          if (list && typeof list === 'object' && typeof list.length === 'number') {
            apps = list.length >>> 0;
          }
        }
      } catch (_e) { apps = 0; }
      return { timers: timers, timersLive: timersLive, anims: anims, apps: apps };
    })()`, app.ctx);
    const out = Object.create(null);
    out.tick = tick >>> 0;
    out.timers = raw.timers >>> 0;
    out.timersLive = raw.timersLive >>> 0;
    out.anims = raw.anims >>> 0;
    out.apps = raw.apps >>> 0;
    return out;
  };
  app.lume.perf = perf;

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
    sample.costUs = metrics.costUs == null ? 200 : Math.max(0, Math.trunc(metrics.costUs));
    sample.lateUs = metrics.lateUs == null ? 15 : Math.max(0, Math.trunc(metrics.lateUs));
    sample.heapFree = metrics.heapFree == null ? 7340032 : Math.max(0, Math.trunc(metrics.heapFree));
    sample.heapLargest = metrics.heapLargest == null ? 7208960 : Math.max(0, Math.trunc(metrics.heapLargest));
    sample.live = metrics.live == null ? 412 : Math.max(0, Math.trunc(metrics.live));
    try { cb(sample); } catch (_err) { /* cleared by firmware */ }
    return tick;
  }

  return {
    app,
    ctx: app.ctx,
    lume: app.lume,
    dispatchTick,
    now: () => fakeNow,
    setNow: ms => { fakeNow = ms; },
    advanceMs: dt => { fakeNow += dt; },
    currentTick: () => tick,
  };
}

// 1. lume.perf exists, has jsStats, returns null-prototype object with exact 5 integer fields.
check('lume.perf.jsStats exists and returns null-prototype snapshot with exact fields', () => {
  const h = createProfileHost();
  const res = vm.runInContext(`
    var s = lume.perf.jsStats();
    ({
      hasPerf: typeof lume.perf === 'object' && lume.perf !== null,
      perfNullProto: Object.getPrototypeOf(lume.perf) === null,
      hasJsStats: typeof lume.perf.jsStats === 'function',
      hasOnFrame: typeof lume.perf.onFrame === 'function',
      snapNullProto: Object.getPrototypeOf(s) === null,
      keys: Object.keys(s).sort(),
      vals: [s.tick, s.timers, s.timersLive, s.anims, s.apps]
    })
  `, h.ctx);
  assert.equal(res.hasPerf, true);
  assert.equal(res.perfNullProto, true);
  assert.equal(res.hasJsStats, true);
  assert.equal(res.hasOnFrame, true);
  assert.equal(res.snapNullProto, true);
  assert.deepEqual(Array.from(res.keys), ['anims', 'apps', 'tick', 'timers', 'timersLive']);
  for (const v of res.vals) {
    assert.equal(typeof v, 'number');
    assert.equal(Number.isInteger(v) && v >= 0, true);
  }
});

// 2. timersLive tracks setInterval (+2) and clearInterval (-1).
check('timersLive increases on setInterval (+2) and drops on clearInterval (-1)', () => {
  const h = createProfileHost();
  const base = vm.runInContext('lume.perf.jsStats().timersLive', h.ctx);
  const afterAdd = vm.runInContext(`
    var t1 = lume.system.setInterval(function () {}, 100);
    var t2 = lume.system.setInterval(function () {}, 200);
    lume.perf.jsStats().timersLive;
  `, h.ctx);
  assert.equal(afterAdd, base + 2);
  const afterClear = vm.runInContext(`
    lume.system.clearInterval(t1);
    lume.perf.jsStats().timersLive;
  `, h.ctx);
  assert.equal(afterClear, base + 1);
  const afterClear2 = vm.runInContext(`
    lume.system.clearInterval(t2);
    lume.perf.jsStats().timersLive;
  `, h.ctx);
  assert.equal(afterClear2, base);
});

// 3. timers reports due count on the latest __lume_tick (not table size, no stale repeat).
check('timers counts due timers dispatched per tick (0ms due -> 1, idle -> 0, 500ms due -> 1)', () => {
  const h = createProfileHost({ initialNow: 5000 });
  vm.runInContext(`
    var firedA = 0, firedB = 0;
    lume.system.setTimeout(function () { firedA++; }, 0);
    lume.system.setTimeout(function () { firedB++; }, 500);
  `, h.ctx);
  // Before any tick, timersLive is 2, timers is 0.
  const pre = vm.runInContext('lume.perf.jsStats()', h.ctx);
  assert.equal(pre.timersLive, 2);
  assert.equal(pre.timers, 0);

  // Tick at t=5000: only the 0ms timer is due.
  h.dispatchTick();
  const s1 = vm.runInContext('lume.perf.jsStats()', h.ctx);
  assert.equal(s1.timers, 1, '0ms timer fired');
  assert.equal(s1.timersLive, 1, 'one-shot 0ms timer removed, 500ms still live');
  assert.equal(vm.runInContext('firedA', h.ctx), 1);
  assert.equal(vm.runInContext('firedB', h.ctx), 0);

  // Tick at t=5100: 500ms timer not due yet -> timers resets to 0.
  h.advanceMs(100);
  h.dispatchTick();
  const s2 = vm.runInContext('lume.perf.jsStats()', h.ctx);
  assert.equal(s2.timers, 0, 'no timer due on idle tick');
  assert.equal(s2.timersLive, 1);

  // Tick at t=5500: 500ms timer becomes due -> timers === 1.
  h.advanceMs(400);
  h.dispatchTick();
  const s3 = vm.runInContext('lume.perf.jsStats()', h.ctx);
  assert.equal(s3.timers, 1, '500ms timer fired on due tick');
  assert.equal(s3.timersLive, 0, 'both one-shots completed');
  assert.equal(vm.runInContext('firedB', h.ctx), 1);
});

// 4. anims observes soft JS-paced anim.to (0 -> 1 -> 0 on completion) AND native anim without double count.
check('anims observes soft JS-paced anim.to (0 -> 1 -> 0) and native anim without double count', () => {
  const h = createProfileHost({ initialNow: 10000 });
  vm.runInContext(`
    var box = View({ style: { x: 0, y: 0, width: 40, height: 40 } });
    var softDone = 0, nativeDone = 0;
  `, h.ctx);
  assert.equal(vm.runInContext('lume.perf.jsStats().anims', h.ctx), 0);

  // Start JS-paced soft animation (ease-in-out-cubic forces __animSoft + __animActive + 16ms interval).
  vm.runInContext(`
    lume.anim.to(box, {
      attr: 'width', from: 40, to: 200, durationMs: 200,
      easing: 'ease-in-out-cubic',
      onComplete: function () { softDone++; }
    });
  `, h.ctx);
  const midSoft = vm.runInContext('lume.perf.jsStats()', h.ctx);
  assert.equal(midSoft.anims, 1, 'soft anim counted once (no __animActive/__animSoft double count)');
  assert.ok(midSoft.timersLive >= 1, 'soft anim 16ms interval is live in __timers');

  // Step halfway (t + 100ms): still active.
  h.advanceMs(100);
  h.dispatchTick();
  assert.equal(vm.runInContext('lume.perf.jsStats().anims', h.ctx), 1);
  assert.equal(vm.runInContext('softDone', h.ctx), 0);

  // Step past end (t + 120ms = 220ms >= 200ms): soft tick finishes and fires onComplete.
  h.advanceMs(120);
  h.dispatchTick();
  assert.equal(vm.runInContext('softDone', h.ctx), 1);
  assert.equal(vm.runInContext('lume.perf.jsStats().anims', h.ctx), 0, 'soft anim cleared on completion');

  // Also verify native anim path (linear, no delay/repeat -> __animActive only) + completion hook.
  vm.runInContext(`
    var natTok = lume.anim.to(box, {
      attr: 'x', from: 0, to: 80, durationMs: 150, easing: 'linear',
      onComplete: function () { nativeDone++; }
    });
  `, h.ctx);
  assert.equal(vm.runInContext('lume.perf.jsStats().anims', h.ctx), 1, 'native anim counted');
  vm.runInContext('__lume_dispatchAnimComplete(natTok)', h.ctx);
  assert.equal(vm.runInContext('nativeDone', h.ctx), 1);
  assert.equal(vm.runInContext('lume.perf.jsStats().anims', h.ctx), 0, 'native anim cleared on completion');
});

// 5. apps reads lume.apps.entries().length when available, else returns 0 without throwing.
check('apps returns lume.apps.entries().length when present and 0 without throwing when absent', () => {
  const h1 = createProfileHost({
    apps: {
      counter: { label: 'Counter' },
      clock: { label: 'Clock' },
      weather: { label: 'Weather' },
    },
  });
  assert.equal(vm.runInContext('lume.perf.jsStats().apps', h1.ctx), 3);

  // Missing entries() method -> 0, no throw.
  const h2 = createProfileHost();
  vm.runInContext('delete lume.apps.entries;', h2.ctx);
  assert.equal(vm.runInContext('lume.perf.jsStats().apps', h2.ctx), 0);

  // Missing lume.apps namespace altogether -> 0, no throw.
  vm.runInContext('delete lume.apps;', h2.ctx);
  assert.equal(vm.runInContext('lume.perf.jsStats().apps', h2.ctx), 0);
});

// 6. tick shares exact source with onFrame sample.tick (including uint32 wrap).
check('tick matches onFrame sample.tick within the same tick and wraps modulo 2^32', () => {
  const h = createProfileHost({ initialTick: 0xfffffffe });
  vm.runInContext(`
    var pairs = [];
    lume.perf.onFrame(function (sample) {
      var js = lume.perf.jsStats();
      pairs.push({ frameTick: sample.tick, jsTick: js.tick });
    });
  `, h.ctx);
  h.dispatchTick(); // 0xffffffff
  h.dispatchTick(); // 0 (uint32 wrap)
  h.dispatchTick(); // 1
  const pairs = vm.runInContext('pairs', h.ctx);
  assert.equal(pairs.length, 3);
  assert.deepEqual(
    Array.from(pairs, p => [p.frameTick, p.jsTick]),
    [[0xffffffff, 0xffffffff], [0, 0], [1, 1]],
    'jsStats().tick must equal onFrame sample.tick on every tick'
  );
});

// 7. Read-only and zero side effects across repeated calls.
check('jsStats() is read-only and has zero side effects across 3 consecutive calls', () => {
  const h = createProfileHost({ initialNow: 2000 });
  vm.runInContext(`
    var v = View({ style: { x: 0, y: 0, width: 20, height: 20 } });
    lume.system.setInterval(function () {}, 300);
    lume.anim.to(v, { attr: 'width', from: 20, to: 100, durationMs: 500, easing: 'ease-in-out-cubic' });
    var timersBefore = JSON.stringify(Object.keys(__timers));
    var softBefore = JSON.stringify(Object.keys(__animSoft));
    var activeBefore = JSON.stringify(Object.keys(__animActive));
    var a = lume.perf.jsStats();
    var b = lume.perf.jsStats();
    var c = lume.perf.jsStats();
    var timersAfter = JSON.stringify(Object.keys(__timers));
    var softAfter = JSON.stringify(Object.keys(__animSoft));
    var activeAfter = JSON.stringify(Object.keys(__animActive));
  `, h.ctx);
  const res = vm.runInContext(`({
    timersSame: timersBefore === timersAfter,
    softSame: softBefore === softAfter,
    activeSame: activeBefore === activeAfter,
    a: { tick: a.tick, timers: a.timers, timersLive: a.timersLive, anims: a.anims, apps: a.apps },
    b: { tick: b.tick, timers: b.timers, timersLive: b.timersLive, anims: b.anims, apps: b.apps },
    c: { tick: c.tick, timers: c.timers, timersLive: c.timersLive, anims: c.anims, apps: c.apps },
    distinctRefs: a !== b && b !== c
  })`, h.ctx);
  assert.equal(res.timersSame, true);
  assert.equal(res.softSame, true);
  assert.equal(res.activeSame, true);
  assert.equal(res.distinctRefs, true, 'each call returns a fresh snapshot');
  assert.deepEqual(res.a, res.b);
  assert.deepEqual(res.b, res.c);
});

// 8. Source contract audit: profile-only C gating, zero ESP_LOG, .d.ts JsStats, prelude untouched.
check('C profile-only gating, zero ESP_LOG, and lume.d.ts JsStats declaration intact', () => {
  const dts = fs.readFileSync(path.join(ROOT, 'runtime/types/lume.d.ts'), 'utf8');
  assert.match(dts, /interface JsStats\s*\{/);
  for (const field of ['tick:', 'timers:', 'timersLive:', 'anims:', 'apps:']) {
    assert.ok(dts.includes(field), 'lume.d.ts JsStats missing ' + field);
  }
  assert.match(dts, /function jsStats\(\):\s*JsStats;/);

  // Verify js_perf_js_stats lives inside CONFIG_LUME_PERF_PROFILE and uses s_frame_tick + null proto.
  const blockStart = ENGINE_C.indexOf('/* r327: profile-only per-tick frame-budget observer');
  const blockEnd = ENGINE_C.indexOf('#endif /* CONFIG_LUME_PERF_PROFILE */', blockStart);
  assert.ok(blockStart > 0 && blockEnd > blockStart);
  const block = ENGINE_C.slice(blockStart, blockEnd);
  assert.ok(block.includes('js_perf_js_stats'), 'js_perf_js_stats must be inside CONFIG_LUME_PERF_PROFILE');
  assert.ok(block.includes('JS_NewObjectProto(ctx, JS_NULL)'), 'jsStats must return null-prototype object');
  assert.ok(block.includes('JS_NewUint32(ctx, s_frame_tick)'), 'jsStats.tick must read s_frame_tick directly');
  assert.equal(/ESP_LOG/.test(block), false, 'profile perf block must not emit serial logs');
  assert.ok(ENGINE_C.includes('JS_NewCFunction(ctx, js_perf_js_stats, "jsStats", 0)'));
});

// 9. Consumer app examples/perf_jsstats/app.js: profile-off guard + profile-on controls & 1s JSSTATS log.
check('examples/perf_jsstats/app.js handles profile-off (perf n/a) and profile-on soft anim + timers', () => {
  const appSrc = fs.readFileSync(path.join(ROOT, 'examples/perf_jsstats/app.js'), 'utf8');
  assert.equal(/[^\x00-\x7F]/.test(appSrc), false, 'perf_jsstats/app.js must be pure ASCII');

  // Non-profile mode on 466x466 round screen: renders perf n/a without throwing.
  const noPerf = runApp(appSrc, { screen: { w: 466, h: 466 } });
  const texts = noPerf.messages
    .filter(m => m[0] === 'attr' && m[2] === 0 && typeof m[3] === 'string')
    .map(m => m[3]);
  assert.ok(texts.some(t => t.includes('perf n/a')), 'non-profile mode must show perf n/a');

  // Profile mode on 480x480: verify JSSTATS log, START SOFT ANIM 0->1->0, and +TIMER/-TIMER.
  const logs = [];
  const h = createProfileHost({
    initialNow: 1000,
    screen: { w: 480, h: 480 },
    apps: { counter: { label: 'Counter' }, clock: { label: 'Clock' } },
    onLog: msg => logs.push(String(msg)),
  });
  vm.runInContext(appSrc, h.ctx, { filename: 'examples/perf_jsstats/app.js' });

  // Find button node IDs by their text attribute messages.
  const btnId = title => {
    const msg = h.app.messages.find(m => m[0] === 'attr' && m[2] === 0 && m[3] === title);
    assert.ok(msg, 'button not found: ' + title);
    return msg[1];
  };
  const softBtn = btnId('START SOFT ANIM');
  const addBtn = btnId('+TIMER');
  const remBtn = btnId('-TIMER');

  // Advance 1000ms -> first JSSTATS log with anims=0, apps=2.
  for (let i = 0; i < 50; i++) { h.advanceMs(20); h.dispatchTick(); }
  assert.ok(logs.some(l => /^JSSTATS tick=\d+ timers=\d+\/\d+ anims=0 apps=2$/.test(l)),
    'expected baseline JSSTATS line with anims=0, got: ' + JSON.stringify(logs));

  // Press START SOFT ANIM -> anims=1 during 1200ms window, then anims=0 after completion.
  h.app.press(softBtn);
  assert.equal(vm.runInContext('lume.perf.jsStats().anims', h.ctx), 1);
  for (let i = 0; i < 50; i++) { h.advanceMs(20); h.dispatchTick(); } // +1000ms (< 1200ms)
  assert.ok(logs.some(l => /^JSSTATS tick=\d+ timers=\d+\/\d+ anims=1 apps=2$/.test(l)),
    'expected JSSTATS line with anims=1, got: ' + JSON.stringify(logs));
  for (let i = 0; i < 20; i++) { h.advanceMs(20); h.dispatchTick(); } // +400ms (> 1200ms)
  assert.equal(vm.runInContext('lume.perf.jsStats().anims', h.ctx), 0);

  // Press +TIMER twice, then -TIMER once -> timersLive rises by 2 then drops by 1.
  const beforeTimers = vm.runInContext('lume.perf.jsStats().timersLive', h.ctx);
  h.app.press(addBtn);
  h.app.press(addBtn);
  assert.equal(vm.runInContext('lume.perf.jsStats().timersLive', h.ctx), beforeTimers + 2);
  h.app.press(remBtn);
  assert.equal(vm.runInContext('lume.perf.jsStats().timersLive', h.ctx), beforeTimers + 1);
});

console.log('ALL r348_perf_jsstats CHECKS PASSED (' + passed + ')');
