/*
 * r271 host harness for examples/speedometer (dirty-rect / trip coverage gap).
 * Standalone CommonJS: node tests/speedometer.js
 *
 * Runs the real app through the firmware prelude host runner. Asserts the
 * dial geometry, the one-off-vs-two-rect redraw strategy, smoothing/trip
 * accumulation and the lifecycle timers. No board: real IMU / display deferred.
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { runApp } = require('./lib/prelude_runner');

const source = fs.readFileSync('examples/speedometer/app.js', 'utf8');
let cases = 0;
function check(name, fn) { fn(); cases++; console.log('PASS speedometer ' + name); }
function app(options) { return runApp(source, options); }
function val(s, expression) { return vm.runInContext(expression, s.ctx); }
function plain(s, expression) { return JSON.parse(JSON.stringify(val(s, expression))); }
function probe(s) {
  const calls = [];
  s.ctx.__probe = {
    fillColor: () => {},
    fillRect: (...a) => calls.push(a.slice()),
    line: () => {},
    circle: () => {},
  };
  return calls;
}

check('speed clamp, angle domain and polar mapping', () => {
  const s = app();
  assert.equal(val(s, 'speedClamp(-5)'), 0);
  assert.equal(val(s, 'speedClamp(999)'), 260);
  assert.equal(val(s, 'speedClamp("42")'), 42);
  assert.equal(val(s, 'speedAngle(0)'), 135);
  assert.equal(val(s, 'speedAngle(260)'), 405);
  assert.equal(val(s, 'speedAngle(130)'), 270);
  assert.deepEqual(plain(s, 'speedPolar(128,135)'), [125, 269]);
});

check('needle boxes stay inside the dial and away from the ticks', () => {
  const s = app();
  for (const kmh of [0, 65, 130, 195, 260]) {
    const b = plain(s, `speedNeedleBox(${kmh})`);
    assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= 432 && b.y + b.h <= 344,
      'box for ' + kmh + ' km/h stays inside 432x344');
    assert.ok(b.w > 0 && b.h > 0);
    assert.ok(b.x + b.w / 2 > 100 && b.x + b.w / 2 < 332, 'centred near the hub');
  }
});

check('first frame paints the dial; later frames use two bounded rects', () => {
  const s = app();
  const calls = probe(s);
  assert.equal(val(s, 'speedDialDrawn'), true, 'the mount effect painted the first frame');
  assert.equal(val(s, 'speedDialDrawn=false;speedDraw(__probe)'), undefined, 'first frame returns no rects');
  assert.ok(calls.length > 0, 'dial layer painted once');
  calls.length = 0;
  vm.runInContext('dialValue.set(100)', s.ctx);
  const rects = plain(s, 'speedDialDrawn=true;speedLastBox=speedNeedleBox(0);speedDraw(__probe)');
  assert.equal(rects.length, 2, 'old and new needle boxes, not their union');
  assert.deepEqual(rects[0], plain(s, 'speedNeedleBox(0)'));
  assert.deepEqual(rects[1], plain(s, 'speedNeedleBox(100)'));
  assert.deepEqual(calls, rects.map(r => [r.x, r.y, r.w, r.h]), 'exact fillRect payloads');
  calls.length = 0;
  const still = plain(s, 'speedDialDrawn=true;speedLastBox=speedNeedleBox(100);speedDraw(__probe)');
  assert.equal(still.length, 1, 'a stationary needle repaints one box');
  assert.ok(!JSON.stringify(s.messages).includes('NaN'));
});

check('demo tick smooths speed, accumulates trip and persists every 10 s', () => {
  const saved = [];
  const s = app({ kv: { get: () => 1234, set: (k, v) => { saved.push([k, v]); return 0; } } });
  assert.equal(val(s, 'tripKm()'), 1.234, 'trip restored from drive.trip in km');
  const before = val(s, 'tripKm()');
  vm.runInContext('speedLast=Date.now()-100;speedDialLast=0;speedTick();', s.ctx);
  assert.ok(val(s, 'speedShown()') > 0, 'smoothed shown speed moves toward target');
  assert.ok(val(s, 'dialValue()') > 0, 'needle value updated at its 100 ms cadence');
  assert.ok(val(s, 'tripKm()') > before, 'trip increased even for a sub-second dt');
  vm.runInContext('speedSave=Date.now()-20000;speedLast=Date.now()-100;speedTick();', s.ctx);
  assert.deepEqual(saved, [['drive.trip', Math.round(val(s, 'tripKm()') * 1000)]]);
});

check('start/pause/resume own the 20 ms timer and persist the trip', () => {
  const saved = [];
  const s = app({ kv: { get: () => null, set: (k, v) => { saved.push([k, v]); return 0; } } });
  assert.equal(s.messages.filter(m => m[0] === 'create' && m[2] === 5).length, 3,
    'three native Arc bands');
  assert.equal(val(s, 'speedTimer'), null);
  vm.runInContext('__lume_start()', s.ctx);
  assert.notEqual(val(s, 'speedTimer'), null, 'onStart arms the tick');
  vm.runInContext('__lume_pause()', s.ctx);
  assert.equal(val(s, 'speedTimer'), null, 'onPause clears the tick');
  assert.equal(saved.length, 1, 'onPause saves the trip');
  vm.runInContext('__lume_resume()', s.ctx);
  assert.notEqual(val(s, 'speedTimer'), null, 'onResume rearms the tick');
});

console.log('ALL SPEEDOMETER CASES PASSED (' + cases + ')');
