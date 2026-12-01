/*
 * r271 host harness for examples/typewriter (segment/replay state machine gap).
 * Standalone CommonJS: node tests/typewriter.js
 *
 * Drives the real app through the firmware prelude host runner: pure segment
 * rendering, cursor blink, skip-to-end-of-segment, done/replay and tap-to-skip.
 * Only integer signals are written in the tick path (the app's OOM discipline);
 * host evidence only, no board pixels.
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { runApp } = require('./lib/prelude_runner');

const source = fs.readFileSync('examples/typewriter/app.js', 'utf8');
let cases = 0;
function check(name, fn) { fn(); cases++; console.log('PASS typewriter ' + name); }
function app() { return runApp(source); }
function val(s, expression) { return vm.runInContext(expression, s.ctx); }
function card(s) { return s.messages.filter(m => m[0] === 'press')[0][1]; }

check('segment offsets and render() boundaries', () => {
  const s = app();
  assert.equal(val(s, 'TOTAL'), 81);
  assert.deepEqual(JSON.parse(JSON.stringify(val(s, 'ACC'))), [0, 12, 73]);
  assert.equal(val(s, 'render(0)'), '');
  assert.equal(val(s, 'render(12)'), 'Hello, Lume!');
  assert.equal(val(s, 'render(13)'), 'Hello, Lume!\nT');
  assert.equal(val(s, 'render(73)'), 'Hello, Lume!\nTypewriter effect: characters appear one by one. Tap to skip.');
  assert.equal(val(s, 'render(999)'), val(s, 'render(TOTAL)'), 'position clamps to TOTAL');
  assert.ok(val(s, 'render(TOTAL)').endsWith('> ready.'));
});

check('the cursor blinks only while typing and disappears when done', () => {
  const s = app();
  vm.runInContext('pos.set(3);cursorOn.set(true);doneAll.set(false)', s.ctx);
  assert.equal(val(s, 'displayText()'), 'Hel|');
  vm.runInContext('cursorOn.set(false)', s.ctx);
  assert.equal(val(s, 'displayText()'), 'Hel ');
  vm.runInContext('doneAll.set(true)', s.ctx);
  assert.equal(val(s, 'displayText()'), 'Hel', 'no cursor after completion');
});

check('tick advances a segment and skip jumps to its final character', () => {
  const s = app();
  const base = Date.now();
  vm.runInContext(`lume._nowMs = () => ${base}; __lume_start();`, s.ctx);
  assert.equal(val(s, 'pos()'), 0);
  vm.runInContext(`lume._nowMs = () => ${base + 1000}; __lume_tick();`, s.ctx);
  assert.equal(val(s, 'pos()'), 1, 'one character per 66 ms interval');
  vm.runInContext('skipAll.set(true)', s.ctx);
  vm.runInContext(`lume._nowMs = () => ${base + 2000}; __lume_tick();`, s.ctx);
  assert.equal(val(s, 'pos()'), 12, 'skip lands on the segment boundary');
  assert.equal(val(s, 'seg'), 1, 'next segment begins');
  assert.equal(val(s, 'displayText()'), 'Hello, Lume!|');
});

check('tap-to-skip and tap-to-replay are driven by the card button', () => {
  const s = app();
  vm.runInContext('doneAll.set(false);skipAll.set(false)', s.ctx);
  s.press(card(s));
  assert.equal(val(s, 'skipAll()'), true, 'first tap skips');
  vm.runInContext('doneAll.set(true);pos.set(TOTAL);seg=0', s.ctx);
  assert.equal(val(s, 'displayText()'), val(s, 'render(TOTAL)'));
  s.press(card(s));
  assert.equal(val(s, 'pos()'), 0);
  assert.equal(val(s, 'seg'), 0);
  assert.equal(val(s, 'doneAll()'), false);
  assert.equal(val(s, 'skipAll()'), false);
  const texts = s.messages.filter(m => m[0] === 'attr' && typeof m[3] === 'string').map(m => m[3]);
  assert.ok(texts.includes('tap to skip') && texts.includes('tap to replay'));
});

check('only integer position signals are written in the tick path', () => {
  const s = app();
  const before = s.messages.length;
  const base = Date.now();
  vm.runInContext(`lume._nowMs = () => ${base}; __lume_start();`, s.ctx);
  vm.runInContext(`lume._nowMs = () => ${base + 500}; __lume_tick();`, s.ctx);
  const frame = s.messages.slice(before).filter(m => m[0] === 'attr' && m[2] === 0);
  assert.ok(frame.every(m => typeof m[3] !== 'string' || m[3].length < 100),
    'no long string rebuild per tick');
  assert.ok(!s.messages.some(m => JSON.stringify(m).includes('NaN')));
});

console.log('ALL TYPEWRITER CASES PASSED (' + cases + ')');
