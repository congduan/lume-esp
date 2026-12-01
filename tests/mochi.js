/*
 * r271 host harness for examples/mochi (pose math / rasterizer coverage gap).
 * Standalone CommonJS: node tests/mochi.js
 *
 * Exercises the real app's deterministic pose math, colour/polygon samplers,
 * state machine and draw pipeline against the firmware prelude host runner.
 * No board: CO5300 antialiasing/contrast and touch feel stay deferred.
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { runApp } = require('./lib/prelude_runner');

const source = fs.readFileSync('examples/mochi/app.js', 'utf8');
let cases = 0;
function check(name, fn) { fn(); cases++; console.log('PASS mochi ' + name); }
function app() { return runApp(source); }
function val(s, expression) { return vm.runInContext(expression, s.ctx); }
function plain(s, expression) { return JSON.parse(JSON.stringify(val(s, expression))); }

check('blinkAt is a clamped triangular window', () => {
  const s = app();
  assert.equal(val(s, 'blinkAt(0.14,0.14)'), 1);
  assert.equal(val(s, 'blinkAt(0,0.14)'), 0);
  assert.equal(val(s, 'blinkAt(0.3,0.14)'), 0);
  assert.ok(val(s, 'blinkAt(0.03,0.14)') > 0 && val(s, 'blinkAt(0.03,0.14)') < 1);
});

check('samplePose encodes distinct expressions and natural blinks', () => {
  const s = app();
  const idle = plain(s, "samplePose('idle',0,0)");
  const naturalBlink = plain(s, "samplePose('idle',4.4,0)");
  assert.ok(naturalBlink.eyeL < idle.eyeL * 0.1, 'natural blink nearly closes the eye');
  assert.equal(plain(s, "samplePose('sleeping',1,1)").eyeL, 0.025);
  assert.ok(plain(s, "samplePose('sleeping',1,1)").sy < 1);
  const surprised = plain(s, "samplePose('surprised',0,0)");
  assert.equal(surprised.round, 1);
  assert.equal(surprised.open, 0.88);
  const sad = plain(s, "samplePose('sad',1,0)");
  assert.equal(sad.smile, -0.75);
  assert.equal(sad.browSad, 1);
  assert.equal(plain(s, "samplePose('happy',1,0)").happyEyes, 1);
  assert.ok(plain(s, "samplePose('wave',1,0)").leftY < 0, 'waving hand raised');
});

check('software rasterizer samplers are deterministic and bounded', () => {
  const s = app();
  assert.equal(val(s, "mixColor('#000000','#ffffff',0.5)"), '#808080');
  assert.equal(val(s, "mixColor('#ff0000','#0000ff',1)"), '#ff0000');
  assert.deepEqual(plain(s, 'cubicPts(0,0,0,10,10,10,10,0,2)'),
    [[0, 0], [5, 7.5], [10, 0]]);
  assert.deepEqual(plain(s, 'quadPts(0,0,5,10,10,0,2)'),
    [[0, 0], [5, 5], [10, 0]]);
  assert.equal(plain(s, 'ellipsePoly(10,5,0,4)').length, 4);
  assert.equal(plain(s, 'stadiumPoly(10)').length, 14, 'small eye degenerates to ellipse');
  assert.equal(plain(s, 'stadiumPoly(40)').length, 22, 'tall eye uses cap+sides');
  assert.deepEqual(plain(s, 'translatePts([[1,2]],3,4)'), [[4, 6]]);
});

check('state cycling wraps and tick exponentially smooths toward the pose', () => {
  const s = app();
  assert.equal(val(s, 'STATES.length'), 10);
  vm.runInContext('step(1);step(1);step(-1);step(-1)', s.ctx);
  assert.equal(val(s, 'stateIdx()'), 0, 'cycles back to idle');
  vm.runInContext('setState(100)', s.ctx);
  assert.equal(val(s, 'stateIdx()'), 0, 'setState wraps modulo state count');
  vm.runInContext('setState(6);tick();', s.ctx);
  assert.equal(val(s, 'frame()'), 1);
  assert.ok(val(s, 'pose.eyeL') > 0 && val(s, 'pose.eyeL') < 1, 'smoothed toward sleeping eyes');
  assert.ok(val(s, 'time') > 0);
  vm.runInContext('paused=true;tick();', s.ctx);
  assert.equal(val(s, 'frame()'), 1, 'paused app does not advance');
});

check('draw pipeline emits bounded fillRect/line calls with no NaN', () => {
  const s = app();
  const calls = [];
  s.ctx.__probe = {
    fillColor: c => calls.push(['color', c]),
    fillRect: (x, y, w, h) => calls.push(['rect', x, y, w, h]),
    line: (x1, y1, x2, y2, c, w) => calls.push(['line', x1, y1, x2, y2, c, w]),
  };
  vm.runInContext('drawMochi(__probe)', s.ctx);
  assert.ok(calls.filter(c => c[0] === 'rect').length > 20, 'scanline fill bands');
  assert.ok(calls.filter(c => c[0] === 'line').length > 5, 'sampled strokes');
  assert.ok(!calls.some(c => c.some(v => typeof v === 'number' && !Number.isFinite(v))));
  assert.equal(s.messages.filter(m => m[0] === 'create' && m[2] === 3).length, 1,
    'one 480x400 canvas');
});

console.log('ALL MOCHI CASES PASSED (' + cases + ')');
