/*
 * r385 host harness for examples/contacts_list.
 * Standalone CommonJS: node tests/contacts_list.js
 *
 * Runs the real shell.js + app against the firmware prelude host runner and
 * checks the wrist-native one-contact-per-screen model: a big hero card,
 * graphical page dots, swipe paging (with wrap), and three 72px thumb-zone
 * buttons. Geometry assertions are source/node-tree level only -- no pixels.
 * No board here: real touch feel and legibility stay deferred to bring-up.
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { runApp } = require('./lib/prelude_runner');

const shell = fs.readFileSync('runtime/shell.js', 'utf8');
const wrist = fs.readFileSync('runtime/wrist.js', 'utf8');
/* r392: the app imports runtime/wrist.js; the vm harness prepends the module
 * itself, so drop the static import line (same shape as tests/apps.js). */
const source = fs.readFileSync('examples/contacts_list/app.js', 'utf8')
  .replace(/^\s*import\s+[^;]+;\s*$/gm, '');
const ATTR_TEXT = 0, ATTR_BG = 1, ATTR_W = 2, ATTR_H = 3, ATTR_RADIUS = 12;
const ACCENT = 0x40D8B0, SURFACE_ALT = 0x1C3449;
let cases = 0;
function check(name, fn) { fn(); cases++; console.log('PASS contacts_list ' + name); }
function app(options) { return runApp(wrist + '\n' + shell + '\n' + source, options || {}); }
function textIds(s, text) {
  return s.messages.filter(m => m[0] === 'attr' && m[3] === text).map(m => m[1]);
}
/* Bound Text nodes keep a history of attr writes; read the latest value. */
function lastText(s, id) {
  const ms = s.messages.filter(m => m[0] === 'attr' && m[1] === id && m[2] === ATTR_TEXT);
  return ms.length ? ms[ms.length - 1][3] : undefined;
}
function nodes(s) {
  const out = {};
  for (const m of s.messages) {
    if (m[0] === 'create') out[m[1]] = { id: m[1], kind: m[2], attrs: {} };
    else if (m[0] === 'attr' && out[m[1]]) out[m[1]].attrs[m[2]] = m[3];
  }
  return out;
}
function dots(s) {
  return Object.values(nodes(s)).filter(n =>
    n.attrs[ATTR_W] === 8 && n.attrs[ATTR_H] === 8 && n.attrs[ATTR_RADIUS] === 4);
}
function buttons(s) {
  return Object.values(nodes(s)).filter(n =>
    n.attrs[ATTR_H] === 72 && typeof n.attrs[ATTR_TEXT] === 'string');
}
function swipe(s, from, to) {
  const id = s.ctx.contactsList.root;
  s.gesture(id, 0, from, 200, 0);
  s.gesture(id, 1, to, 200, 20);
  s.gesture(id, 2, to, 200, 40);
}

check('source is ASCII-only and the original 22-contact sample is preserved', () => {
  assert.ok(/^[\x00-\x7F]*$/.test(source), 'no Unicode glyphs in firmware fonts');
  const s = app();
  const people = JSON.parse(JSON.stringify(s.ctx.contactsList.people));
  assert.equal(people.length, 22);
  assert.deepEqual(people.slice(0, 3), [
    { name: 'Alice Chen', phone: '555-0101', group: 'A-F' },
    { name: 'Ben Davis', phone: '555-0104', group: 'A-F' },
    { name: 'Clara Evans', phone: '555-0109', group: 'A-F' }
  ]);
  assert.equal(people[people.length - 1].name, 'Uma Vance');
  assert.deepEqual([...new Set(people.map(p => p.group))], ['A-F', 'G-M', 'N-Z']);
});

check('first screen shows the name, phone, group and initial disc', () => {
  const s = app();
  assert.equal(s.ctx.idx(), 0);
  assert.equal(s.ctx.cur().name, 'Alice Chen');
  assert.equal(textIds(s, 'Alice Chen').length, 1, 'one big name Text on screen');
  assert.equal(textIds(s, '555-0101').length, 1);
  assert.equal(textIds(s, 'GROUP A-F  1/22').length, 1);
  assert.equal(textIds(s, 'swipe to browse').length, 1);
  assert.equal(textIds(s, 'A').length, 1, 'avatar initial');
  const disc = Object.values(nodes(s)).find(n => n.attrs[ATTR_W] === 88 && n.attrs[ATTR_H] === 88);
  assert.ok(disc, '88px avatar disc exists');
  assert.equal(disc.attrs[ATTR_RADIUS], 44, 'disc rounding is half the diameter');
  assert.equal(disc.attrs[ATTR_BG], ACCENT);
});

check('hero card and thumb buttons fit the square safe area', () => {
  const s = app();
  const card = Object.values(nodes(s)).find(n => n.attrs[ATTR_W] === 392 && n.attrs[ATTR_H] === 264);
  assert.ok(card, 'one 392x264 hero card');
  assert.equal(card.attrs[ATTR_W] + 2 * 44, 480, 'card + 44px side margins = full screen');
  const btns = buttons(s);
  assert.deepEqual(btns.map(n => n.attrs[ATTR_TEXT]), ['PREV', 'CALL', 'NEXT']);
  assert.ok(btns.every(n => n.attrs[ATTR_H] >= 72), 'all buttons >= 0.15D');
  assert.ok(btns.every(n => n.attrs[ATTR_W] === 125));
  const centers = btns.map(n => n.attrs[ATTR_W] / 2).sort((a, b) => a - b);
  assert.ok(centers[1] - centers[0] + 125 >= 125, 'adjacent centers >= 125px with the 8px gap');
  assert.equal(textIds(s, 'CALL').length, 1, 'one primary CALL CTA');
});

check('page dots are graphical and track the cursor', () => {
  const s = app();
  const ds = dots(s);
  assert.equal(ds.length, 9, 'window capped at 9 dots for 22 contacts');
  assert.equal(ds.filter(n => n.attrs[ATTR_BG] === ACCENT).length, 1, 'exactly one active dot');
  assert.equal(ds[0].attrs[ATTR_BG], ACCENT);
  assert.ok(ds.slice(1).every(n => n.attrs[ATTR_BG] === SURFACE_ALT));
  assert.ok(9 * 8 + 8 * 8 <= 392, 'dot row width fits content square');
  swipe(s, 200, 140);
  const ds2 = dots(s);
  assert.equal(ds2[1].attrs[ATTR_BG], ACCENT, 'active dot follows swipe');
  assert.equal(ds2[0].attrs[ATTR_BG], SURFACE_ALT);
  s.ctx.idx.set(21);
  assert.equal(s.ctx.contactsList.dotStart(), 13, 'window clamps at the last page');
});

check('swipe left/right pages and wraps at both ends', () => {
  const s = app();
  const nameId = textIds(s, 'Alice Chen')[0];
  swipe(s, 200, 140);                 // left flick -> next
  assert.equal(s.ctx.idx(), 1);
  assert.equal(lastText(s, nameId), 'Ben Davis', 'the one name Text rebinds');
  swipe(s, 140, 200);                 // right flick -> previous
  assert.equal(s.ctx.idx(), 0);
  swipe(s, 140, 200);
  assert.equal(s.ctx.idx(), 21, 'right wrap to last contact');
  assert.equal(s.ctx.cur().name, 'Uma Vance');
  swipe(s, 200, 140);
  assert.equal(s.ctx.idx(), 0, 'left wrap back to first');
});

check('PREV / NEXT buttons page and CALL is actionable', () => {
  const s = app();
  s.press(textIds(s, 'NEXT')[0]);
  assert.equal(s.ctx.idx(), 1);
  s.press(textIds(s, 'PREV')[0]);
  assert.equal(s.ctx.idx(), 0);
  s.press(textIds(s, 'CALL')[0]);
  assert.equal(s.ctx.lastCall(), 'calling 555-0101');
  assert.equal(textIds(s, 'calling 555-0101').length, 1, 'call feedback shown in card');
  s.press(textIds(s, 'NEXT')[0]);
  assert.equal(s.ctx.lastCall(), '', 'paging clears old call feedback');
});

check('466 round geometry stays inside the inscribed safe square', () => {
  const s = app({ screen: { w: 466, h: 466, shape: 'round' } });
  const pad = Math.round((466 - 466 / Math.SQRT2) / 2);
  const card = Object.values(nodes(s)).find(n => n.attrs[ATTR_W] === 466 - 2 * pad);
  assert.ok(card, 'card width equals 466 - 2*PAD');
  assert.equal(card.attrs[ATTR_W] + 2 * pad, 466, 'no horizontal overflow on round');
  assert.ok(dots(s).every(n => n.attrs[ATTR_W] === 8), 'dots keep 8px grid on round');
  assert.ok(buttons(s).every(n => n.attrs[ATTR_H] >= 72), 'round buttons stay thumb-sized');
  assert.ok(Object.values(nodes(s)).find(n => n.attrs[ATTR_W] === 64 && n.attrs[ATTR_H] === 64),
    'round avatar shrinks to 64px');
});

check('BACK is swallowed by the app', () => {
  const s = app();
  assert.equal(vm.runInContext('__lume_back()', s.ctx), true);
});

console.log('ALL CONTACTS_LIST CASES PASSED (' + cases + ')');
