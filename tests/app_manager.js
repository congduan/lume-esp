/*
 * r384 host harness for examples/app_manager.
 * Standalone CommonJS: node tests/app_manager.js
 *
 * Runs the real shell.js + app against the firmware prelude host runner and
 * exercises the wrist-native one-app-per-screen model: page dots, swipe
 * paging, and the two-tap UNINSTALL confirmation on the *current* card.
 * No board here: real app switching / LittleFS uninstall stays deferred.
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { runApp } = require('./lib/prelude_runner');

const shell = fs.readFileSync('runtime/shell.js', 'utf8');
const wrist = fs.readFileSync('runtime/wrist.js', 'utf8');
/* r393: the app imports runtime/wrist.js; the vm harness prepends the module
 * itself, so drop the static import line (same shape as tests/contacts_list.js). */
const source = fs.readFileSync('examples/app_manager/app.js', 'utf8')
  .replace(/^\s*import\s+[^;]+;\s*$/gm, '');
const STORE = { clock: { label: 'Clock', icon: 'C' }, calc: {} };
const ATTR_BG = 1, ACCENT = 0x40D8B0, DANGER = 0xFF6B79;
let cases = 0;
function check(name, fn) { fn(); cases++; console.log('PASS app_manager ' + name); }
function app(options) { return runApp(wrist + '\n' + shell + '\n' + source, { apps: STORE, ...options }); }
function textIds(s, text) {
  return s.messages.filter(m => m[0] === 'attr' && m[3] === text).map(m => m[1]);
}
function uninstall(s) { return textIds(s, 'UNINSTALL'); }
function lastBg(s, id) {
  const ms = s.messages.filter(m => m[0] === 'attr' && m[1] === id && m[2] === ATTR_BG);
  return ms.length ? ms[ms.length - 1][3] : undefined;
}
function rows(s) { return JSON.parse(JSON.stringify(s.ctx.rows())); }
function swipe(s, from, to) {
  const id = s.ctx.appManager.root;
  s.gesture(id, 0, from, 200, 0);
  s.gesture(id, 1, to, 200, 20);
  s.gesture(id, 2, to, 200, 40);
}

check('rows mirror lume.apps.entries() with a live count', () => {
  const s = app();
  assert.deepEqual(rows(s), [{ id: 'clock', label: 'Clock' }, { id: 'calc', label: 'calc' }]);
  assert.equal(s.ctx.status(), '2 apps installed');
  assert.ok(s.messages.some(m => m[0] === 'attr' && m[3] === '2 apps installed'));
  assert.equal(uninstall(s).length, 1, 'one big UNINSTALL on the visible card');
  assert.equal(s.ctx.idx(), 0);
});

check('swipe pages between installed apps and wraps', () => {
  const s = app();
  swipe(s, 200, 140);                 // left flick -> next
  assert.equal(s.ctx.idx(), 1, 'NEXT wraps to the second app');
  assert.equal(s.ctx.cur().id, 'calc');
  swipe(s, 140, 200);                 // right flick -> previous
  assert.equal(s.ctx.idx(), 0);
  swipe(s, 200, 140);
  assert.equal(s.ctx.pendingRemove(), '', 'paging clears a pending removal');
});

check('NEXT button pages without a swipe', () => {
  const s = app();
  s.press(textIds(s, 'NEXT')[0]);
  assert.equal(s.ctx.idx(), 1);
  assert.equal(s.ctx.cur().label, 'calc');
});

check('first tap only arms the confirmation, nothing is removed', () => {
  const s = app();
  const [btn] = uninstall(s);
  assert.equal(lastBg(s, btn), ACCENT, 'UNINSTALL starts with the accent colour');
  const before = s.messages.length;
  s.press(btn);
  assert.equal(s.ctx.pendingRemove(), 'clock');
  assert.equal(s.ctx.status(), 'tap UNINSTALL again to remove clock');
  assert.deepEqual(s.lume.apps.list(), ['clock', 'calc'], 'store untouched');
  assert.ok(s.messages.slice(before).some(m => m[0] === 'attr' && m[3] === 'SURE'),
    'the armed button relabels to SURE');
  assert.equal(lastBg(s, btn), DANGER, 'the armed button turns danger via thumbBar bg getter');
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

check('HOME button and BACK both route to the shell', () => {
  const s = app();
  s.press(textIds(s, '< HOME')[0]);
  assert.deepEqual(s.messages.filter(m => m[0] === 'home'), [['home']]);
  assert.equal(vm.runInContext('__lume_back()', s.ctx), true,
    'BACK is swallowed by the app');
});

console.log('ALL APP_MANAGER CASES PASSED (' + cases + ')');
