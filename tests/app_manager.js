/*
 * r271 host harness for examples/app_manager (same-name coverage gap).
 * Standalone CommonJS: node tests/app_manager.js
 *
 * Runs the real shell.js + app against the firmware prelude host runner and
 * exercises the two-tap UNINSTALL state machine through generated buttons.
 * No board here: real app switching / LittleFS uninstall stays deferred.
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { runApp } = require('./lib/prelude_runner');

const shell = fs.readFileSync('runtime/shell.js', 'utf8');
const source = fs.readFileSync('examples/app_manager/app.js', 'utf8')
  .replace(/^\s*import\s+[^;]+;\s*$/gm, '');
const STORE = { clock: { label: 'Clock', icon: 'C' }, calc: {} };
let cases = 0;
function check(name, fn) { fn(); cases++; console.log('PASS app_manager ' + name); }
function app(options) { return runApp(shell + '\n' + source, { apps: STORE, ...options }); }
function textIds(s, text) {
  return s.messages.filter(m => m[0] === 'attr' && m[3] === text).map(m => m[1]);
}
function uninstall(s) { return textIds(s, 'UNINSTALL'); }
function rows(s) { return JSON.parse(JSON.stringify(s.ctx.rows())); }

check('rows mirror lume.apps.entries() with a live count', () => {
  const s = app();
  assert.deepEqual(rows(s), [{ id: 'clock', label: 'Clock' }, { id: 'calc', label: 'calc' }]);
  assert.equal(s.ctx.status(), '2 apps installed');
  assert.ok(s.messages.some(m => m[0] === 'attr' && m[3] === '2 apps installed'));
  assert.equal(uninstall(s).length, 2, 'one UNINSTALL button per row');
});

check('first tap only arms the confirmation, nothing is removed', () => {
  const s = app();
  const before = s.messages.length;
  s.press(uninstall(s)[0]);
  assert.equal(s.ctx.pendingRemove(), 'clock');
  assert.equal(s.ctx.status(), 'tap UNINSTALL again to remove clock');
  assert.deepEqual(s.lume.apps.list(), ['clock', 'calc'], 'store untouched');
  assert.ok(s.messages.slice(before).some(m => m[0] === 'attr' && m[3] === 'SURE'),
    'the armed button relabels to SURE');
});

check('second tap removes, clears the arm and rebuilds the list', () => {
  const s = app();
  const [id] = uninstall(s);
  s.press(id);
  s.press(textIds(s, 'SURE')[0]);
  assert.deepEqual(s.lume.apps.list(), ['calc']);
  assert.deepEqual(rows(s), [{ id: 'calc', label: 'calc' }]);
  assert.equal(s.ctx.pendingRemove(), '');
  assert.equal(s.ctx.status(), '1 apps installed');
});

check('a failed remove is reported and the row stays', () => {
  const s = app();
  s.lume.apps.remove = () => -7;
  const [id] = uninstall(s);
  s.press(id);
  s.press(textIds(s, 'SURE')[0]);
  assert.equal(s.ctx.status(), 'remove failed -7');
  assert.deepEqual(rows(s), [{ id: 'clock', label: 'Clock' }, { id: 'calc', label: 'calc' }]);
});

check('HEADER home button and BACK both route to the shell', () => {
  const s = app();
  s.press(textIds(s, '< HOME')[0]);
  assert.deepEqual(s.messages.filter(m => m[0] === 'home'), [['home']]);
  assert.equal(vm.runInContext('__lume_back()', s.ctx), true,
    'BACK is swallowed by the app');
});

console.log('ALL APP_MANAGER CASES PASSED (' + cases + ')');
