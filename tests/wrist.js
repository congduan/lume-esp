/*
 * r392 host harness for runtime/wrist.js (the optional wrist component library).
 * Standalone CommonJS: node tests/wrist.js
 *
 * Runs the real prelude + wrist.js in the same vm as the other app harnesses.
 * Geometry, dot windows, swipe mapping and thumb-bar metrics are checked at the
 * node/message level; no pixels and no board are involved.
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { runApp } = require('./lib/prelude_runner');

const wrist = fs.readFileSync('runtime/wrist.js', 'utf8');
const ATTR_TEXT = 0, ATTR_BG = 1, ATTR_W = 2, ATTR_H = 3, ATTR_PARENT = 6;
const ATTR_GAP = 11, ATTR_RADIUS = 12, ATTR_FONT = 55;
const ACTIVE = 0xFF0000, IDLE = 0x00FF00;
let cases = 0;
function check(name, fn) { fn(); cases++; console.log('PASS wrist ' + name); }
function app(code, options) { return runApp(wrist + '\n' + code, options || {}); }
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
    n.kind === 2 && typeof n.attrs[ATTR_TEXT] === 'string');
}
const dotColors = ds => ds.map(n => n.attrs[ATTR_BG]);

check('geometry adapts to a 466 round panel with the inscribed safe square', () => {
  const s = app('globalThis.g = lume.ui.wrist.geometry();',
    { screen: { w: 466, h: 466, shape: 'round' } });
  const pad = Math.round((466 - 466 / Math.SQRT2) / 2);
  assert.deepEqual(JSON.parse(JSON.stringify(s.ctx.g)),
    { w: 466, h: 466, round: true, pad: pad, contentW: 466 - 2 * pad });
  assert.equal(pad, 68);
  assert.equal(s.ctx.g.contentW, 330);
});

check('geometry treats bare 466x466 as round for legacy compatibility', () => {
  const s = app('globalThis.g = lume.ui.wrist.geometry();',
    { screen: { w: 466, h: 466 } });
  assert.equal(s.ctx.g.round, true);
  assert.equal(s.ctx.g.pad, 68);
});

check('geometry uses a 44px square margin on a 480 panel', () => {
  const s = app('globalThis.g = lume.ui.wrist.geometry();',
    { screen: { w: 480, h: 480 } });
  assert.deepEqual(JSON.parse(JSON.stringify(s.ctx.g)),
    { w: 480, h: 480, round: false, pad: 44, contentW: 392 });
});

check('geometry falls back to 480x480 without __lumeScreen', () => {
  const s = app('delete globalThis.__lumeScreen; globalThis.g = lume.ui.wrist.geometry();');
  assert.deepEqual(JSON.parse(JSON.stringify(s.ctx.g)),
    { w: 480, h: 480, round: false, pad: 44, contentW: 392 });
});

check('dots renders one per page when count fits the window', () => {
  const s = app(`globalThis.row = lume.ui.wrist.dots({
    count: 6, index: 0, activeColor: '#FF0000', idleColor: '#00FF00'
  });`);
  const ds = dots(s);
  assert.equal(ds.length, 6, 'six dots, not the max window size');
  assert.deepEqual(dotColors(ds), [ACTIVE, IDLE, IDLE, IDLE, IDLE, IDLE]);
  assert.equal(nodes(s)[s.ctx.row].attrs[ATTR_W], 392, 'row fills the content square');
});

check('dots at index 0 of 20 starts the window at 0 with nine dots', () => {
  const s = app(`globalThis.start = lume.ui.wrist.dotStart(0, 20, 9);
    globalThis.row = lume.ui.wrist.dots({
      count: 20, index: 0, activeColor: '#FF0000', idleColor: '#00FF00'
    });`);
  assert.equal(s.ctx.start, 0);
  const ds = dots(s);
  assert.equal(ds.length, 9);
  assert.deepEqual(dotColors(ds), [ACTIVE, IDLE, IDLE, IDLE, IDLE, IDLE, IDLE, IDLE, IDLE]);
});

check('dots at index 19 of 20 clamps the window start to 11', () => {
  const s = app(`globalThis.start = lume.ui.wrist.dotStart(19, 20, 9);
    globalThis.row = lume.ui.wrist.dots({
      count: 20, index: 19, activeColor: '#FF0000', idleColor: '#00FF00'
    });`);
  assert.equal(s.ctx.start, 11);
  const ds = dots(s);
  assert.equal(ds.length, 9);
  assert.deepEqual(dotColors(ds), [IDLE, IDLE, IDLE, IDLE, IDLE, IDLE, IDLE, IDLE, ACTIVE]);
});

check('dots accept a signal reader and the active dot follows it', () => {
  const s = app(`globalThis.i = signal(0);
    globalThis.row = lume.ui.wrist.dots({
      count: 6, index: function () { return i(); },
      activeColor: '#FF0000', idleColor: '#00FF00'
    });`);
  assert.equal(dotColors(dots(s))[0], ACTIVE);
  s.ctx.i.set(3);
  assert.deepEqual(dotColors(dots(s)), [IDLE, IDLE, IDLE, ACTIVE, IDLE, IDLE]);
});

check('dots are graphical only: no onPress, pressing one changes nothing', () => {
  const s = app(`globalThis.hits = 0;
    globalThis.row = lume.ui.wrist.dots({ count: 6, index: 0 });`);
  const ds = dots(s);
  assert.equal(s.messages.filter(m => m[0] === 'press').length, 0, 'no press events registered');
  ds.forEach(n => s.press(n.id));
  assert.equal(s.ctx.hits, 0);
  assert.equal(dots(s).length, 6, 'dot tree is unchanged');
});

check('pager maps dir 1 and "right" to onPrev', () => {
  const s = app(`globalThis.hits = []; globalThis.cap = [];
    lume.gesture.on = function (target, type, cb) { cap.push([target, type, cb]); return function () {}; };
    lume.ui.wrist.pager({
      onPrev: function () { hits.push('prev'); },
      onNext: function () { hits.push('next'); }
    }).attach(42);`);
  assert.equal(s.ctx.cap.length, 1);
  assert.deepEqual(Array.from(s.ctx.cap[0].slice(0, 2)), [42, 'swipe'], 'attached as a swipe listener');
  s.ctx.cap[0][2]({ dir: 1 });
  s.ctx.cap[0][2]({ dir: 'right' });
  assert.deepEqual([...s.ctx.hits], ['prev', 'prev']);
});

check('pager maps -1, "left" and missing dir to onNext', () => {
  const s = app(`globalThis.hits = []; globalThis.cap = [];
    lume.gesture.on = function (target, type, cb) { cap.push([target, type, cb]); return function () {}; };
    lume.ui.wrist.pager({
      onPrev: function () { hits.push('prev'); },
      onNext: function () { hits.push('next'); }
    }).attach(7);`);
  const cb = s.ctx.cap[0][2];
  cb({ dir: -1 });
  cb({ dir: 'left' });
  cb({});
  assert.deepEqual([...s.ctx.hits], ['next', 'next', 'next']);
});

check('pager degrades safely without callbacks or a root', () => {
  const s = app(`globalThis.ok = true;
    lume.ui.wrist.pager().attach(null);
    lume.ui.wrist.pager({}).attach(9);`);
  assert.equal(s.ctx.ok, true);
});

check('thumbBar sizes three 72px buttons with default 12px gap', () => {
  const s = app(`lume.theme.set({ colors: { accent: '#40D8B0', surfaceAlt: '#1C3449', danger: '#FF6B79' } });
    globalThis.bar = lume.ui.wrist.thumbBar({ contentW: 392, gap: 12, buttons: [
      { title: 'A', bg: 'accent' }, { title: 'B', bg: 'surfaceAlt' }, { title: 'D', bg: 'danger' }
    ] });`);
  const bs = buttons(s);
  assert.equal(bs.length, 3);
  const expected = Math.floor((392 - 24) / 3);
  assert.ok(bs.every(n => n.attrs[ATTR_W] === expected), 'width = floor((contentW-24)/3)');
  assert.ok(bs.every(n => n.attrs[ATTR_H] === 72), '72px thumb target');
  assert.ok(bs.every(n => n.attrs[ATTR_FONT] === 20), '20px button copy');
  assert.ok(bs.every(n => n.attrs[ATTR_RADIUS] === 12), '12px card radius');
  assert.deepEqual(bs.map(n => n.attrs[ATTR_TEXT]), ['A', 'B', 'D']);
  const row = nodes(s)[s.ctx.bar];
  assert.equal(row.attrs[ATTR_W], 392);
  assert.equal(row.attrs[ATTR_H], 72);
  assert.equal(row.attrs[ATTR_GAP], 12);
});

check('thumbBar with one button gives it the whole content width', () => {
  const s = app(`globalThis.bar = lume.ui.wrist.thumbBar({
    contentW: 300, buttons: [{ title: 'ONE' }]
  });`);
  const bs = buttons(s);
  assert.equal(bs.length, 1);
  assert.equal(bs[0].attrs[ATTR_W], 300);
  assert.equal(bs[0].attrs[ATTR_H], 72);
});

check('thumbBar with no buttons returns an empty 72px row', () => {
  const s = app(`globalThis.bar = lume.ui.wrist.thumbBar({ contentW: 392, buttons: [] });`);
  assert.equal(buttons(s).length, 0);
  const row = nodes(s)[s.ctx.bar];
  assert.equal(row.attrs[ATTR_W], 392);
  assert.equal(row.attrs[ATTR_H], 72);
});

check('thumbBar caps at three buttons and each onPress fires', () => {
  const s = app(`globalThis.hits = [];
    globalThis.bar = lume.ui.wrist.thumbBar({ contentW: 392, buttons: [
      { title: 'ONE', onPress: function () { hits.push(1); } },
      { title: 'TWO', onPress: function () { hits.push(2); } },
      { title: 'THR', onPress: function () { hits.push(3); } },
      { title: 'FOUR', onPress: function () { hits.push(4); } }
    ] });`);
  const bs = buttons(s);
  assert.equal(bs.length, 3, 'the fourth button is ignored');
  bs.forEach(n => s.press(n.id));
  assert.deepEqual([...s.ctx.hits], [1, 2, 3]);
});

check('thumbBar binds function title/bg getters for reactive danger styling', () => {
  const s = app(`lume.theme.set({ colors: { accent: '#40D8B0', danger: '#FF6B79' } });
    globalThis.armed = signal(false);
    globalThis.bar = lume.ui.wrist.thumbBar({ contentW: 392, buttons: [
      { title: function () { return armed() ? 'SURE' : 'UNINSTALL'; },
        bg: function () { return armed() ? 'danger' : 'accent'; } }
    ] });`);
  const bs = buttons(s);
  assert.equal(bs.length, 1);
  assert.equal(bs[0].attrs[ATTR_TEXT], 'UNINSTALL');
  assert.equal(bs[0].attrs[ATTR_BG], 0x40D8B0, 'accent before arming');
  s.ctx.armed.set(true);
  const after = buttons(s);
  assert.equal(after[0].attrs[ATTR_TEXT], 'SURE', 'title getter is bound');
  assert.equal(after[0].attrs[ATTR_BG], 0xFF6B79, 'bg getter is bound to danger');
});

check('buttonRow sizes 1..4 buttons with the default 8px-gap formula', () => {
  const s = app(`globalThis.rows = {};
    [1, 2, 3, 4].forEach(function (n) {
      var bb = [];
      for (var i = 0; i < n; i++) bb.push({ title: 'B' + i });
      var r = lume.ui.wrist.buttonRow({ contentW: 330, buttons: bb });
      rows['n' + n] = { row: r.row, ids: r.buttons };
    });`);
  const n = nodes(s);
  for (const count of [1, 2, 3, 4]) {
    const slot = s.ctx.rows['n' + count];
    const expected = Math.floor((330 - 8 * (count - 1)) / count);
    assert.equal(slot.ids.length, count, 'one handle per rendered button');
    assert.ok(slot.ids.every(id => n[id].attrs[ATTR_W] === expected),
      'width floor((contentW - 8*(n-1))/n) = ' + expected + ' for n=' + count);
    assert.ok(slot.ids.every(id => n[id].attrs[ATTR_H] === 72), '72px target');
    assert.equal(n[slot.row].attrs[ATTR_W], 330, 'row fills the content width');
    assert.equal(n[slot.row].attrs[ATTR_GAP], 8, 'default 8px gap');
  }
});

check('buttonRow honours a per-button width and caps at four by default', () => {
  const s = app(`globalThis.r = lume.ui.wrist.buttonRow({ contentW: 330, buttons: [
      { title: 'WIDE', width: 200 }, { title: 'B' }, { title: 'C' }, { title: 'D' }, { title: 'DROPPED' }
    ] });`);
  const bs = buttons(s);
  assert.equal(bs.length, 4, 'default cap is four buttons');
  assert.equal(bs[0].attrs[ATTR_W], 200, 'explicit width wins over the formula');
  const rest = Math.floor((330 - 8 * 3) / 4);
  assert.ok(bs.slice(1).every(n => n.attrs[ATTR_W] === rest), 'the rest share the four-column width');
  assert.deepEqual(bs.map(n => n.attrs[ATTR_TEXT]), ['WIDE', 'B', 'C', 'D']);
});

check('buttonRow registers a longpress only when one is supplied', () => {
  const s = app(`globalThis.regs = [];
    globalThis.hits = [];
    var orig = lume.gesture.on;
    lume.gesture.on = function (target, type, cb) { regs.push(type); return orig(target, type, cb); };
    globalThis.plain = lume.ui.wrist.buttonRow({ contentW: 330, buttons: [{ title: 'P' }] });
    globalThis.held = lume.ui.wrist.buttonRow({ contentW: 330, buttons: [
      { title: 'H', onLongPress: function () { hits.push('hold'); } },
      { title: 'Q' }
    ] });`);
  assert.deepEqual([...s.ctx.regs], ['longpress'], 'exactly one longpress registration');
  const id = s.ctx.held.buttons[0];
  s.gesture(id, 0, 10, 10, 0);
  s.gesture(id, 1, 10, 10, 500);
  assert.deepEqual([...s.ctx.hits], ['hold'], 'the hold reaches its callback');
});

check('buttonRow degrades on empty input and non-function handlers', () => {
  const s = app(`globalThis.empty = lume.ui.wrist.buttonRow({ contentW: 330, buttons: [] });
    globalThis.odd = lume.ui.wrist.buttonRow({ contentW: 330, buttons: [{ onPress: 'nope' }] });`);
  const n = nodes(s);
  assert.equal(n[s.ctx.empty.row].attrs[ATTR_W], 330, 'empty row keeps the width');
  assert.equal(s.ctx.empty.buttons.length, 0, 'no handles when empty');
  assert.equal(s.ctx.odd.buttons.length, 1);
  assert.equal(n[s.ctx.odd.buttons[0]].attrs[ATTR_TEXT], '', 'missing title degrades to empty');
  s.press(s.ctx.odd.buttons[0]);
});

check('counter formats a number or signal reader and degrades safely', () => {
  const s = app(`globalThis.i = signal(2);
    globalThis.a = lume.ui.wrist.counter(2, 5);
    globalThis.b = lume.ui.wrist.counter(function () { return i(); }, 5);
    globalThis.c = lume.ui.wrist.counter(99, 5);
    globalThis.d = lume.ui.wrist.counter(0, 0);`);
  assert.equal(s.ctx.a, '3 / 5');
  assert.equal(s.ctx.b, '3 / 5');
  assert.equal(s.ctx.c, '5 / 5', 'out-of-range index clamps to the last page');
  assert.equal(s.ctx.d, '0 / 0', 'count<=0 does not throw');
  s.ctx.i.set(4);
  assert.equal(s.ctx.b, '3 / 5', 'counter returned a string snapshot, not a binding');
});

console.log('ALL WRIST CASES PASSED (' + cases + ')');
