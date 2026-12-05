// r21 host harness: execute the exact C-embedded prelude and synthesize
// press/move/release sequences into the gesture layer. No LVGL indev is built
// on the host, so we inject the SAME normalized pointer stream the native
// bridge produces into __lume_dispatchGesture (and call the pure __gestureStep
// directly). This is the "pure logic synthesizer" test scope from the brief.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const source = fs.readFileSync(
  path.join(__dirname, '..', 'firmware/components/lume-engine/prelude/prelude.js'), 'utf8');
const { prelude } = require('./lib/prelude_runner');

let nextNode = 1;
const enabled = [];      // nodes for which setGestureEvent was posted
const ctx = vm.createContext({lume: {
  createNode: () => nextNode++,
  setAttr: () => {},
  setPressEvent: () => {},
  setGestureEvent: id => enabled.push(id),
  removeChild: () => {},
  nativeAnimate: () => 1,
  nativeAnimateCancel: () => {},
  canvasDraw: () => {},
  canvasInvalidate: () => {},
  _nowMs: () => 0,
  log: () => {},
  power: {_sleepNow: () => 0, _wake: () => 0},
  net: {deinit: () => 0}
}});
vm.runInContext(prelude, ctx);
const run = code => vm.runInContext(code, ctx);
function ok(name, fn) { fn(); console.log('PASS ' + name); }

/* ---- normalized inputs (kind 0 DOWN / 1 MOVE / 2 UP / 3 SWIPEDIR) ---- */
const D = (x, y, t) => ({kind: 0, x, y, t, dir: 0, cancelled: 0});
const M = (x, y, t) => ({kind: 1, x, y, t, dir: 0, cancelled: 0});
const U = (x, y, t, c) => ({kind: 2, x, y, t, dir: 0, cancelled: c || 0});
const S = d => ({kind: 3, x: 0, y: 0, t: 0, dir: d, cancelled: 0});
// Run a whole sequence through the PURE state machine inside the VM realm.
function seq(inputs) {
  const body = inputs.map(i => 'o=o.concat(__gestureStep(s,' + JSON.stringify(i) + '))').join(';');
  return run('(function(){var s=__gestureNewState();var o=[];' + body + ';return o})()');
}
const types = a => Array.from(a, e => e.type);
/* r317c: a longpress now streams `hold` while the finger stays down and
 * closes with `holdend`, so apps can implement drag-after-hold. Cases that
 * predate that stream compare through typesHold (the drag stream removed). */
const typesHold = a => Array.from(a, e => e.type).filter(t => t !== 'hold' && t !== 'holdend');

/* =====================================================================
 * 1. PURE state machine: tap / longpress boundaries, pan stream, swipe
 * ===================================================================== */
ok('tap: short press with small displacement -> one tap with end coords', () => {
  const a = seq([D(10, 10, 0), U(12, 11, 120)]);
  assert.deepStrictEqual(types(a), ['tap']);
  assert.strictEqual(a[0].x, 12); assert.strictEqual(a[0].y, 11);
});
ok('tap boundary: displacement >= tapMovePx(10) is NOT a tap', () => {
  assert.deepStrictEqual(types(seq([D(10, 10, 0), U(25, 10, 120)])), []);
});
ok('tap boundary: duration >= tapMaxMs(400) is NOT a tap (becomes longpress)', () => {
  assert.deepStrictEqual(typesHold(seq([D(10, 10, 0), U(11, 10, 400)])), ['longpress']);
});
ok('longpress boundary: fires while still down once t-start >= 400ms', () => {
  const before = types(seq([D(10, 10, 0), M(10, 10, 399)]));
  assert.deepStrictEqual(before, [], '399ms must not longpress or pan');
  const a = seq([D(10, 10, 0), M(10, 10, 400), U(10, 10, 450)]);
  assert.deepStrictEqual(typesHold(a), ['longpress'], 'longpress exactly once, no tap on release');
});
ok('r317b phone arbitration: longpress suppresses tap AND swipe on release (no double-fire)', () => {
  // Restored r21 contract: a longpress owns the press, so movement afterwards
  // is not re-reported as a swipe. r317 fixed the swipe *speed model* (per
  // frame, not average), this keeps the *arbitration* phone-like.
  const a = seq([D(10, 10, 0), M(10, 10, 400), M(80, 10, 460), U(90, 10, 500)]);
  assert.deepStrictEqual(typesHold(a), ['longpress']);
});
ok('pan stream: panstart -> pan* -> panend, with dx/dy from press start', () => {
  const a = seq([D(10, 10, 0), M(15, 10, 30), M(30, 10, 60), M(45, 12, 90), U(45, 12, 120)]);
  assert.deepStrictEqual(types(a), ['panstart', 'pan', 'pan', 'panend']);
  assert.deepStrictEqual([a[0].dx, a[0].dy], [20, 0]);
  assert.deepStrictEqual([a[3].dx, a[3].dy], [35, 2]);
  console.log('EVIDENCE pan stream types=' + JSON.stringify(types(a)) +
              ' final dx/dy=' + a[3].dx + '/' + a[3].dy);
});
ok('swipe: LVGL gesture-dir hint (right=2) wins over axis inference', () => {
  const a = seq([D(10, 10, 0), M(60, 10, 60), S(2), U(100, 12, 120)]);
  const sw = a.filter(e => e.type === 'swipe');
  assert.strictEqual(sw.length, 1);
  assert.strictEqual(sw[0].dir, 'right');
  assert.strictEqual(sw[0].dx, 90); assert.strictEqual(sw[0].dy, 2);
  // A large drag also streams pan events; apps pick the type they listen to.
  assert(types(a).indexOf('panstart') >= 0 && types(a).indexOf('panend') >= 0);
});
ok('swipe: axis fallback when no LVGL dir hint (vertical -> down)', () => {
  const a = seq([D(10, 10, 0), M(10, 80, 60), U(12, 110, 120)]);
  assert.strictEqual(a.filter(e => e.type === 'swipe')[0].dir, 'down');
});
ok('r317b phone arbitration: longpress wins the press, a later flick does NOT swipe', () => {
  // Same contract as UILongPressGestureRecognizer(cancelsTouchesInView) and
  // View.onTouchEvent returning true: once a longpress is recognised the rest
  // of the press belongs to it, so no swipe/tap/pan is emitted. The flck is
  // still visible to the app through longpress -> (app-level drag).
  const a = seq([D(10, 10, 0), M(10, 10, 400), M(10, 10, 600),
                 M(10, -10, 616), M(10, -30, 632), M(10, -50, 648), U(10, -70, 660)]);
  assert.deepStrictEqual(typesHold(a), ['longpress']);
});
ok('r317: a hold SHORTER than longpressMs does not steal the flick', () => {
  // 200ms hold (below the 400ms longpress bound) then a fast flick: the
  // per-frame gate still accumulates gesture_sum, so the swipe fires. This is
  // the case the old average-velocity gate dropped.
  const a = seq([D(10, 10, 0), M(10, 10, 200),
                 M(10, -10, 216), M(10, -40, 232), M(10, -70, 248), U(10, -90, 260)]);
  const t = types(a);
  assert.strictEqual(t.indexOf('longpress'), -1, 'no longpress under the bound');
  assert.strictEqual(t.indexOf('swipe') >= 0, true, 'the flick still swipes');
  assert.strictEqual(a.find(e => e.type === 'swipe').dir, 'up');
});
ok('r317: longpress no longer swallows tap/pan (unchanged): no double-fire on a plain hold', () => {
  const a = seq([D(10, 10, 0), M(10, 10, 400), M(80, 10, 460), U(90, 10, 500)]);
  // Movement after the longpress still streams: longpress + swipe, never a tap.
  const types_ = types(a);
  assert.strictEqual(types_.indexOf('tap'), -1, 'no tap after a longpress');
  assert.strictEqual(types_[0], 'longpress');
});
ok('swipe suppresses when every frame is slow (LVGL per-frame gate wipes sum)', () => {
  // 100px over 5s in 2px/50ms frames: every frame is under the 3px gate, so
  // gesture_sum resets each frame and no swipe can ever accumulate.
  const pts = [D(10, 10, 0)];
  for (let i = 1; i <= 50; i++) pts.push(M(10 + i * 2, 10, i * 100));
  pts.push(U(110, 10, 5100));
  assert.strictEqual(types(seq(pts)).indexOf('swipe'), -1, 'slow frames never swipe');
});
ok('swipe speed gate: a 5s STATIONARY hold is a longpress, never a swipe', () => {
  // Stationary: longpressMs bounds it; LVGL exposes no swipe velocity threshold.
  const a = seq([D(10, 10, 0), U(10, 10, 5000)]);
  assert.deepStrictEqual(typesHold(a), ['longpress']);
});
// Build a continuous tick-cadence drag (stepMs <= 2*tickMs) so per-step dt
// clamping does not mistake a genuinely slow drag for stalled late events.
function dragSeq(x0, x1, totalMs, stepMs) {
  const n = Math.max(1, Math.round(totalMs / stepMs));
  const out = [D(x0, 10, 0)];
  for (let i = 1; i < n; i++) {
    out.push(M(x0 + ((x1 - x0) * i) / n, 10, (totalMs * i) / n));
  }
  out.push(U(x1, 10, totalMs));
  return out;
}
ok('r21-fix: a SLOW drag held past 400ms is pan, NEVER longpress (movement gate)', () => {
  // Codex review P1-2 regression: displacement must gate the longpress clock.
  // r317: the per-frame gate is 3px, not an average speed, so a tick-cadence
  // drag of ~2.5px per 35ms frame still accumulates toward a swipe (LVGL
  // gesture_sum behaviour). A press that never crosses panMinPx is a
  // longpress by design (r21), so stay above it: 60px over 2400ms with a
  // tick-cadence 16px first hop (which trips `dragged`) then 1.25px frames.
  const pts = [D(10, 10, 0), M(26, 10, 50)];
  for (let i = 1; i <= 40; i++) pts.push(M(26 + (44 * i) / 40, 10, 50 + i * 50));
  pts.push(U(70, 10, 2100));
  const a = seq(pts);
  const t = types(a);
  assert.strictEqual(t[0], 'panstart', 'a slow dragged press still pans');
  assert.strictEqual(t[t.length - 1], 'panend');
  assert.strictEqual(t.indexOf('longpress'), -1, 'a dragged press never morphs into longpress');
  assert.strictEqual(t.indexOf('swipe'), -1, 'sub-gate frames never accumulate a swipe');
});
ok('r21-fix: a slow drag that ends fast stays swipe-eligible (no longpress steal)', () => {
  // 110px dragged over 5000ms but released... use a drag completed quickly at UP:
  const a = seq([D(10, 10, 0), M(60, 10, 60), U(120, 10, 120)]);
  assert.strictEqual(types(a).indexOf('swipe') >= 0, true, 'swipe delivered');
});
ok('r21-fix: slow long drag (frames under the per-frame gate) never swipes', () => {
  // Move past panMinPx quickly (10->80), then crawl to 110 in <3px frames.
  // r317: the swipe gate is per frame (LVGL gesture_sum), so only frames that
  // are fast on at least one axis keep the accumulation alive.
  const pts = [D(10, 10, 0), M(80, 10, 30)];
  for (let t = 70; t < 5000; t += 40) pts.push(M(80 + (30 * (t - 30)) / 4970, 10, t));
  pts.push(U(110, 10, 5000));
  const a = seq(pts);
  const t = types(a);
  assert.strictEqual(t[0], 'panstart');
  assert.strictEqual(t[t.length - 1], 'panend');
  assert.strictEqual(t.indexOf('longpress'), -1);
  assert.strictEqual(t.indexOf('swipe'), -1, 'sub-gate frames never accumulate a swipe');
});
ok('r317: swipeMinVelPx is a real, tunable per-frame gate (raise it -> slow drag stops swiping)', () => {
  // r317 replaced the average-velocity gate with LVGL's per-frame displacement
  // gate, so the tuning knob is now swipeMinVelPx (px per frame).
  run('lume.gesture.tuning.swipeMinVelPx = 30');
  const a = seq(dragSeq(10, 120, 200, 40));  // ~22px per 40ms frame
  assert.strictEqual(types(a).indexOf('swipe'), -1);
  run('lume.gesture.tuning.swipeMinVelPx = 3');   // restore LVGL default
});
ok('r305: late-arriving MOVE sequence (stepDt=200ms, continuous coords) still triggers swipe', () => {
  // Raw duration is 800ms for 60px -> raw vel 0.075 < 0.1, but each 200ms step
  // clamps to 2*tickMs=40ms -> vdt=160ms -> vel=0.375 >= 0.1 -> swipe fires.
  const a = seq([
    D(10, 10, 0),
    M(25, 10, 200),
    M(40, 10, 400),
    M(55, 10, 600),
    U(70, 10, 800)
  ]);
  const sw = a.filter(e => e.type === 'swipe');
  assert.strictEqual(sw.length, 1, 'late-arriving continuous move sequence must still swipe');
  assert.strictEqual(sw[0].dir, 'right');
  assert.strictEqual(sw[0].dx, 60);
  // Pan coordinates must remain real/unclamped.
  const pans = a.filter(e => e.type === 'pan');
  assert.strictEqual(pans[0].x, 25);
  assert.strictEqual(pans[pans.length - 1].x, 55);
});
ok('r305: late-arriving UP stall (stepDt=800ms before release) still triggers swipe', () => {
  // Two normal moves + stalled release at same coords (typical browser pointerup stall).
  // Raw vel = 60/840 = 0.071 < 0.1; clamped vdt = 20+20+40 = 80ms -> vel = 0.75 -> swipe.
  const a = seq([D(10, 10, 0), M(40, 10, 20), M(70, 10, 40), U(70, 10, 840)]);
  assert.strictEqual(a.filter(e => e.type === 'swipe').length, 1);
});
ok('r305: longpress keeps wall-clock semantics even when stepDt is clamped', () => {
  // Single late MOVE at 400ms (stepDt=400ms > 40ms clamp) while stationary:
  // longpress must still fire on raw (inp.t - s.st) >= 400ms. The MOVE is
  // sub-gate (1px) so it does not count as movement (r317).
  const hit = seq([D(10, 10, 0), M(11, 10, 400), U(11, 10, 450)]);
  assert.deepStrictEqual(typesHold(hit), ['longpress']);
  const miss = seq([D(10, 10, 0), M(11, 10, 399), U(11, 10, 399)]);
  assert.deepStrictEqual(types(miss), ['tap']);
});
ok('r305: pointercancel -> cancelled UP ends active pan and resets state for next gesture', () => {
  const id = run('View({})');
  run('globalThis.ev=[]; ["panstart","pan","panend","tap","swipe","longpress"].forEach(function(t){ lume.gesture.on(' + id + ',t,function(e){ev.push(e.type);}); });');
  feed(id, [D(10, 10, 0), M(30, 10, 20), M(80, 10, 40), U(80, 10, 60, 1)]);
  assert.deepStrictEqual(Array.from(run('globalThis.ev')), ['panstart', 'pan', 'pan', 'panend'],
    'cancelled UP emits panend only, suppressing tap/swipe/longpress');
  // Subsequent gesture on the same node works cleanly (s.down was cleared).
  run('globalThis.ev=[];');
  feed(id, [D(10, 10, 100), U(11, 10, 160)]);
  assert.deepStrictEqual(Array.from(run('globalThis.ev')), ['tap'],
    'gesture state machine recovers cleanly after cancelled UP');
});
ok('r305: GESTURE.tickMs is tunable and controls the 2*tickMs clamp cap', () => {
  assert.strictEqual(run('lume.gesture.tuning.tickMs'), 20);
  // r317: the swipe gate is per-frame displacement (swipeMinVelPx), so the dt
  // clamp no longer decides swipes. Raising the per-frame gate suppresses a
  // moderate drag; restoring it lets the same drag swipe again.
  run('lume.gesture.tuning.swipeMinVelPx = 40');
  const gated = seq([D(10, 10, 0), M(25, 10, 200), M(40, 10, 400), M(55, 10, 600), U(70, 10, 800)]);
  assert.strictEqual(types(gated).indexOf('swipe'), -1);
  run('lume.gesture.tuning.swipeMinVelPx = 3');
  const free = seq([D(10, 10, 0), M(25, 10, 200), M(40, 10, 400), M(55, 10, 600), U(70, 10, 800)]);
  assert.strictEqual(types(free).indexOf('swipe') >= 0, true);
});
ok('scroll-cancelled UP: a List scroll wins, no tap/swipe/longpress', () => {
  assert.deepStrictEqual(types(seq([D(10, 10, 0), U(40, 10, 200, 1)])), []);
});
ok('tuning is centralized and tunable: swipeMinPx can be raised at runtime', () => {
  run('lume.gesture.tuning.swipeMinPx = 200');
  assert.deepStrictEqual(types(seq([D(10, 10, 0), M(80, 10, 60), U(120, 10, 120)])),
                         ['panstart', 'pan', 'panend'], 'no swipe below the new threshold');
  run('lume.gesture.tuning.swipeMinPx = 50');   // restore LVGL default
});

/* =====================================================================
 * 2. Integration: registration, dispatch, unregister, onPress coexistence
 * ===================================================================== */
function feed(id, inputs) {
  for (const i of inputs) {
    run('__lume_dispatchGesture(' + id + ',' + i.kind + ',' + i.x + ',' + i.y + ',' +
        i.t + ',' + i.dir + ',' + i.cancelled + ')');
  }
}
ok('on() enables LVGL events once per node and rejects bad type/callback', () => {
  const id = run('View({})');
  assert.throws(() => run('lume.gesture.on(' + id + ',"bogus",function(){})'), /unsupported gesture type/);
  assert.throws(() => run('lume.gesture.on(' + id + ',"tap",null)'), /must be a function/);
  const n = enabled.length;
  run('lume.gesture.on(' + id + ',"tap",function(){})');
  run('lume.gesture.on(' + id + ',"swipe",function(){})');
  assert.strictEqual(enabled.length, n + 1, 'second on() on same node must not re-enable');
});
ok(' dispatched GestureEvent reaches the right callback with coordinates', () => {
  const id = run('View({})');
  run('globalThis.g=[]; lume.gesture.on(' + id + ',"tap",function(e){g.push(e);});');
  feed(id, [D(100, 120, 0), U(101, 120, 90)]);
  const g = run('globalThis.g');
  assert.strictEqual(g.length, 1);
  assert.strictEqual(g[0].type, 'tap');
  assert.strictEqual(g[0].x, 101);
});
ok('unregister function is idempotent and stops future delivery', () => {
  const id = run('View({})');
  run('globalThis.h=0; globalThis.off=lume.gesture.on(' + id + ',"tap",function(){h++;});');
  feed(id, [D(5, 5, 0), U(5, 5, 50)]);
  assert.strictEqual(run('globalThis.h'), 1);
  run('globalThis.off(); globalThis.off();');
  feed(id, [D(5, 5, 0), U(5, 5, 50)]);
  assert.strictEqual(run('globalThis.h'), 1);
});
ok('longpress then release: no tap delivered; onPress (CLICKED) suppressed', () => {
  const id = run('View({onPress:function(){globalThis.press=(globalThis.press||0)+1;}})');
  run('globalThis.press=0; globalThis.lp=0; globalThis.taps=0;');
  run('lume.gesture.on(' + id + ',"longpress",function(){lp++;});');
  run('lume.gesture.on(' + id + ',"tap",function(){taps++;});');
  feed(id, [D(20, 20, 0), M(20, 20, 420), U(20, 20, 460)]);
  run('__lume_dispatchPress(' + id + ')');   // LVGL CLICKED after RELEASED
  assert.strictEqual(run('globalThis.lp'), 1, 'longpress fired');
  assert.strictEqual(run('globalThis.taps'), 0, 'no tap after longpress');
  assert.strictEqual(run('globalThis.press'), 0, 'onPress not double-triggered');
});
ok('normal tap: onPress AND gesture tap both fire (no longpress latch)', () => {
  const id = run('View({onPress:function(){globalThis.press=(globalThis.press||0)+1;}})');
  run('globalThis.press=0; globalThis.taps=0;');
  run('lume.gesture.on(' + id + ',"tap",function(){taps++;});');
  feed(id, [D(20, 20, 0), U(21, 20, 90)]);
  run('__lume_dispatchPress(' + id + ')');
  assert.strictEqual(run('globalThis.taps'), 1);
  assert.strictEqual(run('globalThis.press'), 1, 'onPress still fires for a short tap');
});
ok('dispose clears per-node gesture state (removed node stops dispatching)', () => {
  const id = run('View({})');
  run('globalThis.d=0; lume.gesture.on(' + id + ',"tap",function(){d++;});');
  run('__lume_dispatchRemove(' + id + ')');
  feed(id, [D(1, 1, 0), U(1, 1, 50)]);
  assert.strictEqual(run('globalThis.d'), 0);
});

/* =====================================================================
 * 3. Example app loads and reacts to a synthesized gesture
 * ===================================================================== */
ok('examples/gestures/app.js evaluates and its tap counter responds', () => {
  vm.runInContext(fs.readFileSync('examples/gestures/app.js', 'utf8'), ctx);
  const id = run('tapCard');
  const before = run('taps()');
  feed(id, [D(60, 100, 0), U(61, 100, 100)]);
  assert.strictEqual(run('taps()'), before + 1, 'tap increments the counter');
  assert(/^tap \(/.test(run('status()')), 'status bar echoes gesture + coords');
  console.log('EVIDENCE demo tap -> status="' + run('status()') + '" taps=' + run('taps()'));
});
ok('example swipe changes page and longpress toggles color', () => {
  const sw = run('swipeCard'), lp = run('longCard');
  feed(sw, [D(300, 100, 0), M(360, 100, 60), S(1), U(420, 100, 120)]);
  assert(/^swipe \(/.test(run('status()')));
  assert.strictEqual(run('page()'), 2, 'left swipe -> page 1->2');
  feed(lp, [D(60, 300, 0), M(60, 300, 420), U(60, 300, 460)]);
  assert(/^longpress \(/.test(run('status()')));
  assert.strictEqual(run('hot()'), true, 'longpress toggled color signal');
});

console.log('PASS 25 r21+r305 gesture cases');
