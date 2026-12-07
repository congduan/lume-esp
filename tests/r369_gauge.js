/* r369 host harness for lume.ui.shell.Gauge:
 * radial semicircle meter drawn on ONE Canvas (track + optional segments +
 * value arc + optional radial ticks) with optional firmware-font Text nodes
 * for centre label and caption. Zero C or prelude changes.
 * Covers export/hidden geometry anchor, 1 Canvas-owned effect / 0 timers /
 * 0 user effects / 0 onPause, exact circle/angle/t-clamp geometry, value arc
 * at t=0/0.5/1 and >16px concentric banding, colour/theme resolution,
 * multi-segment clamping and colour precedence, radial ticks and RangeError
 * bounds, centre label/caption Text nodes (zero Canvas.text), size/width
 * chain, sweep>180 height expansion, empty/bad input and RangeErrors,
 * parent/style precedence, idempotent dispose + canvas budget release, and
 * examples/gauge_demo/app.js smoke + fallback.
 * Standalone CommonJS, no node --test.
 *
 *   node tests/r369_gauge.js
 *
 * Host logic and node-tree assertions only -- on-device AMOLED visuals and
 * CO5300 anti-aliased arc appearance stay deferred to board bring-up. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { runApp } = require('./lib/prelude_runner');

const shell = fs.readFileSync('runtime/shell.js', 'utf8');

const NODE_VIEW = 0;
const NODE_TEXT = 1;
const NODE_CANVAS = 3;

const ATTR_TEXT = 0;
const ATTR_BG_COLOR = 1;
const ATTR_WIDTH = 2;
const ATTR_HEIGHT = 3;
const ATTR_PARENT = 6;
const ATTR_RADIUS = 12;
const ATTR_X = 18;
const ATTR_Y = 19;
const ATTR_SCROLL_DIR = 20;
const ATTR_TEXT_ALIGN = 53;
const ATTR_TEXT_LONG_MODE = 54;
const ATTR_TEXT_FONT = 55;
const ATTR_TEXT_COLOR = 58;

const DRAW_CLEAR = 0;
const DRAW_FILL_RECT = 1;
const DRAW_TEXT = 4;
const DRAW_ARC = 5;

const ACCENT = 0x40D8B0;
const SUCCESS = 0x40D8B0;
const DANGER = 0xFF6B79;
const SURFACE = 0x132435;
const SURFACE_ALT = 0x1C3449;
const TEXT = 0xF2F7FB;
const TEXT_DIM = 0x9EB3C6;

let cases = 0;
function check(name, fn) {
  fn();
  cases++;
  console.log('PASS r369_gauge ' + name);
}

function closeTo(actual, expected, eps, msg) {
  const tol = eps === undefined ? 0.001 : eps;
  assert.ok(
    typeof actual === 'number' && Number.isFinite(actual) && Math.abs(actual - expected) <= tol,
    (msg || 'closeTo') + ': expected ' + expected + ' +/- ' + tol + ', got ' + actual
  );
}

function boot(appJs, options) {
  return runApp(shell + '\n' + appJs, options);
}

function buildTree(messages) {
  const nodes = new Map();
  const removed = new Set();
  for (const m of messages) {
    if (m[0] === 'create') {
      nodes.set(m[1], { id: m[1], kind: m[2], parent: m[3], attrs: {}, children: [] });
      if (nodes.has(m[3])) nodes.get(m[3]).children.push(m[1]);
    } else if (m[0] === 'attr') {
      const n = nodes.get(m[1]);
      if (!n) continue;
      if (m[2] === ATTR_PARENT) {
        const oldP = nodes.get(n.parent);
        if (oldP) oldP.children = oldP.children.filter(c => c !== m[1]);
        n.parent = m[3];
        if (nodes.has(m[3])) nodes.get(m[3]).children.push(m[1]);
      } else {
        n.attrs[m[2]] = m[3];
      }
    } else if (m[0] === 'remove') {
      removed.add(m[1]);
    }
  }
  function isAlive(id) {
    let cur = nodes.get(id);
    while (cur) {
      if (removed.has(cur.id)) return false;
      cur = nodes.get(cur.parent);
    }
    return true;
  }
  const live = [];
  for (const n of nodes.values()) if (isAlive(n.id)) live.push(n);
  return { nodes, removed, live, isAlive };
}

function directChildren(tree, parentId) {
  const p = tree.nodes.get(parentId);
  if (!p) return [];
  return p.children.map(id => tree.nodes.get(id)).filter(Boolean);
}

function textsOf(tree, rootId) {
  const out = [];
  const stack = [rootId];
  while (stack.length) {
    const n = tree.nodes.get(stack.shift());
    if (!n) continue;
    if (n.kind === NODE_TEXT) out.push(n);
    stack.push(...n.children);
  }
  return out;
}

function arcDraws(messages, canvasId) {
  return messages.filter(m =>
    m[0] === 'draw' && m[2] === DRAW_ARC && (canvasId === undefined || m[1] === canvasId)
  );
}

function canvasTextDraws(messages, canvasId) {
  return messages.filter(m =>
    m[0] === 'draw' && m[2] === DRAW_TEXT && (canvasId === undefined || m[1] === canvasId)
  );
}

function batchLines(messages, canvasId) {
  const lines = [];
  for (const m of messages) {
    if (m[0] === 'batch' && (canvasId === undefined || m[1] === canvasId)) {
      const flat = m[2];
      for (let i = 0; i < flat.length; i += 6) {
        lines.push({
          x1: flat[i], y1: flat[i + 1],
          x2: flat[i + 2], y2: flat[i + 3],
          color: flat[i + 4], width: flat[i + 5]
        });
      }
    }
  }
  return lines;
}

// 1. Export, non-enumerable gaugeGeometry, View root, single Canvas, 1 effect, 0 timers, 0 onPause.
check('1 exports shell.Gauge and hidden gaugeGeometry with 1 Canvas effect, 0 timers and 0 onPause', () => {
  const s = boot(`
    var origOnPause = lume.app.onPause;
    var origSetInterval = lume.system.setInterval;
    var origSetTimeout = lume.system.setTimeout;
    globalThis._pauseAdds = 0;
    globalThis._timers = 0;
    globalThis._effectsBefore = __allEffects.length;
    lume.app.onPause = function (cb) { _pauseAdds++; return origOnPause(cb); };
    lume.system.setInterval = function () { _timers++; return origSetInterval.apply(this, arguments); };
    lume.system.setTimeout = function () { _timers++; return origSetTimeout.apply(this, arguments); };
    globalThis._fnType = typeof lume.ui.shell.Gauge;
    globalThis._geoType = typeof lume.ui.shell.gaugeGeometry;
    globalThis._geoEnum = Object.prototype.propertyIsEnumerable.call(lume.ui.shell, 'gaugeGeometry');
    globalThis._gaugeEnum = Object.prototype.propertyIsEnumerable.call(lume.ui.shell, 'Gauge');
    globalThis._g = lume.ui.shell.Gauge({ value: 60, size: 240, label: '60%', caption: 'LOAD' });
    globalThis._effectsAfter = __allEffects.length;
  `);
  assert.equal(s.ctx._err, undefined, 'unexpected error: ' + s.ctx._err);
  assert.equal(s.ctx._fnType, 'function');
  assert.equal(s.ctx._geoType, 'function');
  assert.equal(s.ctx._gaugeEnum, true, 'Gauge is enumerable');
  assert.equal(s.ctx._geoEnum, false, 'gaugeGeometry is non-enumerable');
  assert.equal(s.ctx._pauseAdds, 0, 'zero extra onPause subscriptions');
  assert.equal(s.ctx._timers, 0, 'zero timers');
  assert.equal(s.ctx._effectsAfter - s.ctx._effectsBefore, 1, 'exactly 1 Canvas-owned draw effect');
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._g);
  assert.equal(root.kind, NODE_VIEW);
  assert.equal(root.attrs[ATTR_WIDTH], 240);
  assert.equal(root.attrs[ATTR_HEIGHT], Math.ceil(240 * 0.62));
  assert.equal(t.live.filter(n => n.kind === NODE_CANVAS).length, 1, 'exactly one Canvas');
  assert.equal(canvasTextDraws(s.messages).length, 0, 'never uses Canvas.text');
  assert.equal(textsOf(t, root.id).length, 2, 'label + caption Text nodes');
});

// 2. gaugeGeometry exact circle centre, radius, startDeg/endDeg and valueSweep across sweeps.
check('2 gaugeGeometry computes exact cx/cy/r/startDeg/endDeg/valueSweep with closeTo +-0.001', () => {
  const s = boot(`
    globalThis._g180 = lume.ui.shell.gaugeGeometry({ value: 50, size: 300, thickness: 18 });
    globalThis._g240 = lume.ui.shell.gaugeGeometry({ value: 25, size: 260, thickness: 14, sweep: 240 });
    globalThis._g270 = lume.ui.shell.gaugeGeometry({ value: 100, size: 200, thickness: 20, sweep: 270 });
    globalThis._g90  = lume.ui.shell.gaugeGeometry({ value: 75, size: 200, thickness: 10, sweep: 90 });
  `);
  assert.equal(s.ctx._err, undefined);
  const g180 = s.ctx._g180;
  assert.equal(g180.cx, 150);
  assert.equal(g180.cy, 150);
  closeTo(g180.r, (300 - 18) / 2, 0.001, 'r for 300/18');
  closeTo(g180.startDeg, 180, 0.001, '180 startDeg');
  closeTo(g180.endDeg, 360, 0.001, '180 endDeg');
  closeTo(g180.valueSweep, 90, 0.001, '180 half valueSweep');
  closeTo(g180.valueEndDeg, 270, 0.001, '180 half valueEndDeg');

  const g240 = s.ctx._g240;
  assert.equal(g240.cx, 130);
  assert.equal(g240.cy, 130);
  closeTo(g240.r, (260 - 14) / 2, 0.001, 'r for 260/14');
  closeTo(g240.startDeg, 150, 0.001, '240 startDeg');
  closeTo(g240.endDeg, 390, 0.001, '240 endDeg');
  closeTo(g240.valueSweep, 60, 0.001, '240 quarter valueSweep');
  closeTo(g240.valueEndDeg, 210, 0.001, '240 quarter valueEndDeg');

  const g270 = s.ctx._g270;
  closeTo(g270.r, 90, 0.001, 'r for 200/20');
  closeTo(g270.startDeg, 135, 0.001, '270 startDeg');
  closeTo(g270.endDeg, 405, 0.001, '270 endDeg');
  closeTo(g270.valueSweep, 270, 0.001, '270 full valueSweep');
  closeTo(g270.valueEndDeg, 405, 0.001, '270 full valueEndDeg');

  const g90 = s.ctx._g90;
  closeTo(g90.startDeg, 225, 0.001, '90 startDeg');
  closeTo(g90.endDeg, 315, 0.001, '90 endDeg');
  closeTo(g90.valueSweep, 67.5, 0.001, '90 3/4 valueSweep');
  closeTo(g90.valueEndDeg, 292.5, 0.001, '90 3/4 valueEndDeg');
});

// 3. t normalization and boundary clamping (0, 1, -1, 2, NaN, Infinity, custom min/max).
check('3 gaugeGeometry normalises t and clamps 0/1/-1/2 and non-finite values', () => {
  const s = boot(`
    globalThis._t0   = lume.ui.shell.gaugeGeometry({ value: 0, min: 0, max: 1 });
    globalThis._t1   = lume.ui.shell.gaugeGeometry({ value: 1, min: 0, max: 1 });
    globalThis._tNeg = lume.ui.shell.gaugeGeometry({ value: -1, min: 0, max: 1 });
    globalThis._tHi  = lume.ui.shell.gaugeGeometry({ value: 2, min: 0, max: 1 });
    globalThis._tNaN = lume.ui.shell.gaugeGeometry({ value: NaN, min: 10, max: 50 });
    globalThis._tInf = lume.ui.shell.gaugeGeometry({ value: Infinity, min: 10, max: 50 });
    globalThis._tUnd = lume.ui.shell.gaugeGeometry({ min: 10, max: 50 });
    globalThis._tCst = lume.ui.shell.gaugeGeometry({ value: 0, min: -50, max: 50, sweep: 200 });
  `);
  assert.equal(s.ctx._err, undefined);
  closeTo(s.ctx._t0.t, 0, 0.001);
  closeTo(s.ctx._t1.t, 1, 0.001);
  closeTo(s.ctx._tNeg.t, 0, 0.001, 'value < min clamps to 0');
  closeTo(s.ctx._tHi.t, 1, 0.001, 'value > max clamps to 1');
  closeTo(s.ctx._tNaN.t, 0, 0.001, 'NaN -> min');
  assert.equal(s.ctx._tNaN.value, 10);
  closeTo(s.ctx._tInf.t, 0, 0.001, 'Infinity -> min');
  assert.equal(s.ctx._tInf.value, 10);
  closeTo(s.ctx._tUnd.t, 0, 0.001, 'undefined -> min');
  closeTo(s.ctx._tCst.t, 0.5, 0.001, '0 in [-50, 50] -> 0.5');
  closeTo(s.ctx._tCst.valueEndDeg, 270, 0.001, 'halfway lands at top 270 deg');
});

// 4. Value arc drawing: t=0 skips value arc, t=1 draws full sweep, track beneath value, >16px banding.
check('4 value arc skips t=0, fills full sweep at t=1, sits above track and bands thickness > 16', () => {
  const s = boot(`
    globalThis._g0 = lume.ui.shell.Gauge({ value: 0, size: 200, thickness: 12 });
    globalThis._gHalf = lume.ui.shell.Gauge({ value: 50, size: 200, thickness: 12 });
    globalThis._gFull = lume.ui.shell.Gauge({ value: 100, size: 200, thickness: 12 });
    globalThis._gThick = lume.ui.shell.Gauge({ value: 50, size: 240, thickness: 18 });
  `);
  assert.equal(s.ctx._err, undefined, 'unexpected error: ' + s.ctx._err);
  const t = buildTree(s.messages);
  const c0 = directChildren(t, s.ctx._g0).find(n => n.kind === NODE_CANVAS);
  const cHalf = directChildren(t, s.ctx._gHalf).find(n => n.kind === NODE_CANVAS);
  const cFull = directChildren(t, s.ctx._gFull).find(n => n.kind === NODE_CANVAS);
  const cThick = directChildren(t, s.ctx._gThick).find(n => n.kind === NODE_CANVAS);

  const a0 = arcDraws(s.messages, c0.id);
  assert.equal(a0.length, 1, 't=0 draws track only, no value arc');
  assert.equal(a0[0][7], SURFACE_ALT);
  assert.equal(a0[0][8], 12);
  assert.equal(a0[0][9], 180);
  assert.equal(a0[0][10], 360);

  const aHalf = arcDraws(s.messages, cHalf.id);
  assert.equal(aHalf.length, 2, 'track + value arc');
  assert.equal(aHalf[0][7], SURFACE_ALT, 'track drawn first');
  assert.equal(aHalf[1][7], ACCENT, 'value arc drawn on top');
  assert.equal(aHalf[1][9], 180);
  assert.equal(aHalf[1][10], 270);

  const aFull = arcDraws(s.messages, cFull.id);
  assert.equal(aFull.length, 2);
  assert.equal(aFull[1][9], 180);
  assert.equal(aFull[1][10], 360);

  const aThick = arcDraws(s.messages, cThick.id);
  assert.equal(aThick.length, 4, 'thickness=18 splits track + value into 2 concentric w=16 bands each');
  for (const m of aThick) {
    assert.ok(m[8] >= 1 && m[8] <= 16, 'every native c.arc width stays within prelude 1..16');
  }
  assert.deepEqual(aThick.slice(0, 2).map(m => m[5]), [110, 112], 'track bands span [102, 120] = 18px around r=111');
  assert.deepEqual(aThick.slice(2, 4).map(m => m[7]), [ACCENT, ACCENT], 'value bands sit above track');
});

// 5. Colour resolution: hex literals, theme keys, custom lume.theme.set colours.
check('5 resolves hex literals, theme keys and custom theme palettes', () => {
  const s = boot(`
    lume.theme.set({ colors: {
      bg: '#101010', primary: '#101010', surface: '#202020', surfaceAlt: '#303030',
      text: '#EEEEEE', textDim: '#888888', accent: '#123456', danger: '#AA1122', success: '#22AA44'
    } });
    globalThis._a = lume.ui.shell.Gauge({ value: 50, size: 200, thickness: 10 });
    globalThis._b = lume.ui.shell.Gauge({
      value: 50, size: 200, thickness: 10,
      trackColor: '#112233', color: 'danger'
    });
    globalThis._c = lume.ui.shell.Gauge({
      value: 50, size: 200, thickness: 10,
      trackColor: 'surface', color: '#ff00aa'
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const ca = directChildren(t, s.ctx._a).find(n => n.kind === NODE_CANVAS);
  const cb = directChildren(t, s.ctx._b).find(n => n.kind === NODE_CANVAS);
  const cc = directChildren(t, s.ctx._c).find(n => n.kind === NODE_CANVAS);

  assert.deepEqual(arcDraws(s.messages, ca.id).map(m => m[7]), [0x303030, 0x123456]);
  assert.deepEqual(arcDraws(s.messages, cb.id).map(m => m[7]), [0x112233, 0xAA1122]);
  assert.deepEqual(arcDraws(s.messages, cc.id).map(m => m[7]), [0x202020, 0xFF00AA]);
});

// 6. Multi-segment track: end-to-end arcs, share clamping > 1, bad items skipped, value arc on top.
check('6 multi-segment track connects end-to-end, clamps overflow > 1 and skips bad items', () => {
  const s = boot(`
    globalThis._geo = lume.ui.shell.gaugeGeometry({
      value: 50, size: 200, thickness: 10, sweep: 180,
      segments: [
        null,
        { share: -0.2, tone: 'danger' },
        { share: 0, tone: 'success' },
        { share: NaN, tone: 'accent' },
        { share: 0.4, tone: 'success' },
        { share: 0.8, tone: 'danger' },
        { share: 0.2, tone: 'accent' }
      ]
    });
    globalThis._g = lume.ui.shell.Gauge({
      value: 50, size: 200, thickness: 10, sweep: 180,
      segments: [
        null,
        { share: -0.2, tone: 'danger' },
        { share: 0.4, tone: 'success' },
        { share: 0.8, tone: 'danger' },
        { share: 0.2, tone: 'accent' }
      ]
    });
    globalThis._gEmpty = lume.ui.shell.Gauge({ value: 50, size: 200, thickness: 10, segments: 'bad' });
  `);
  assert.equal(s.ctx._err, undefined);
  const segs = s.ctx._geo.segments;
  assert.equal(segs.length, 2, 'only 2 segments fit before share reaches 1');
  closeTo(segs[0].share, 0.4, 0.001);
  closeTo(segs[0].fromDeg, 180, 0.001);
  closeTo(segs[0].toDeg, 252, 0.001);
  closeTo(segs[1].share, 0.6, 0.001, 'second segment clamped to remaining 0.6');
  closeTo(segs[1].fromDeg, 252, 0.001, 'starts where first ended');
  closeTo(segs[1].toDeg, 360, 0.001, 'never exceeds endDeg');

  const t = buildTree(s.messages);
  const cg = directChildren(t, s.ctx._g).find(n => n.kind === NODE_CANVAS);
  const arcs = arcDraws(s.messages, cg.id);
  assert.equal(arcs.length, 4, 'track + 2 segments + 1 value arc');
  assert.equal(arcs[0][7], SURFACE_ALT, 'track first');
  assert.equal(arcs[1][7], SUCCESS, 'segment 0');
  assert.equal(arcs[1][9], 180);
  assert.equal(arcs[1][10], 252);
  assert.equal(arcs[2][7], DANGER, 'segment 1');
  assert.equal(arcs[2][9], 252);
  assert.equal(arcs[2][10], 360);
  assert.equal(arcs[3][7], ACCENT, 'value arc on top of segments');
  assert.equal(arcs[3][9], 180);
  assert.equal(arcs[3][10], 270);

  const ce = directChildren(t, s.ctx._gEmpty).find(n => n.kind === NODE_CANVAS);
  assert.equal(arcDraws(s.messages, ce.id).length, 2, 'non-array segments draws track + value only');
});

// 7. Segment colour precedence: color > tone > trackColor.
check('7 segment colour prefers color over tone over trackColor', () => {
  const s = boot(`
    globalThis._g = lume.ui.shell.Gauge({
      value: 0, size: 200, thickness: 10, trackColor: '#111111',
      segments: [
        { share: 0.25, color: '#ABCDEF', tone: 'danger' },
        { share: 0.25, tone: 'neutral' },
        { share: 0.25, tone: 'danger' },
        { share: 0.25 }
      ]
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const c = directChildren(t, s.ctx._g).find(n => n.kind === NODE_CANVAS);
  const arcs = arcDraws(s.messages, c.id);
  assert.equal(arcs.length, 5, 'track + 4 segments (t=0 no value arc)');
  assert.deepEqual(
    arcs.map(m => m[7]),
    [0x111111, 0xABCDEF, TEXT_DIM, DANGER, 0x111111],
    'color beats tone, neutral -> textDim, missing -> trackColor'
  );
});

// 8. Radial ticks: 0 draws none, ticks > 0 draws ticks+1 radial lines in textDim, max 24.
check('8 ticks draws ticks+1 equal-angle radial lines from r-t/2 to r+t/2 in textDim', () => {
  const s = boot(`
    globalThis._geo0 = lume.ui.shell.gaugeGeometry({ value: 50, size: 200, thickness: 16, ticks: 0 });
    globalThis._geo4 = lume.ui.shell.gaugeGeometry({ value: 50, size: 200, thickness: 16, ticks: 4 });
    globalThis._geo24 = lume.ui.shell.gaugeGeometry({ value: 50, size: 200, thickness: 16, ticks: 24 });
    globalThis._g0 = lume.ui.shell.Gauge({ value: 50, size: 200, thickness: 16, ticks: 0 });
    globalThis._g4 = lume.ui.shell.Gauge({ value: 50, size: 200, thickness: 16, ticks: 4 });
  `);
  assert.equal(s.ctx._err, undefined);
  assert.equal(s.ctx._geo0.tickMarks.length, 0);
  assert.equal(s.ctx._geo4.tickMarks.length, 5, 'ticks+1 = 5');
  assert.equal(s.ctx._geo24.tickMarks.length, 25, 'max 24 -> 25 tick marks');

  // Verify angles and endpoints at 180, 225, 270, 315, 360 deg (cx=100, cy=100, rIn=84, rOut=100).
  const marks = s.ctx._geo4.tickMarks;
  closeTo(marks[0].deg, 180, 0.001);
  assert.deepEqual([marks[0].x1, marks[0].y1, marks[0].x2, marks[0].y2], [16, 100, 0, 100]);
  closeTo(marks[2].deg, 270, 0.001);
  assert.deepEqual([marks[2].x1, marks[2].y1, marks[2].x2, marks[2].y2], [100, 16, 100, 0]);
  closeTo(marks[4].deg, 360, 0.001);
  assert.deepEqual([marks[4].x1, marks[4].y1, marks[4].x2, marks[4].y2], [184, 100, 200, 100]);

  const t = buildTree(s.messages);
  const c0 = directChildren(t, s.ctx._g0).find(n => n.kind === NODE_CANVAS);
  const c4 = directChildren(t, s.ctx._g4).find(n => n.kind === NODE_CANVAS);
  assert.equal(batchLines(s.messages, c0.id).length, 0, 'ticks=0 draws zero lines');
  const lines4 = batchLines(s.messages, c4.id);
  assert.equal(lines4.length, 5, 'ticks=4 emits 5 batched radial lines');
  for (const l of lines4) {
    assert.equal(l.color, TEXT_DIM, 'ticks drawn in textDim');
    assert.equal(l.width, 1);
  }
});

// 9. Centre Text nodes: label, caption, omission, fontSize override, longMode dots, center align.
check('9 centre label/caption use firmware Text nodes (never Canvas.text) and omit when empty', () => {
  const s = boot(`
    globalThis._none = lume.ui.shell.Gauge({ value: 40, size: 240 });
    globalThis._empty = lume.ui.shell.Gauge({ value: 40, size: 240, label: '', caption: '' });
    globalThis._lblOnly = lume.ui.shell.Gauge({ value: 40, size: 240, label: '40%' });
    globalThis._both = lume.ui.shell.Gauge({
      value: 40, size: 300, label: '72 C', caption: 'CPU TEMP',
      style: { fontSize: 26 }
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  assert.equal(textsOf(t, s.ctx._none).length, 0, 'omitted label/caption -> 0 Text nodes');
  assert.equal(textsOf(t, s.ctx._empty).length, 0, 'empty label/caption -> 0 Text nodes');

  const lblTexts = textsOf(t, s.ctx._lblOnly);
  assert.equal(lblTexts.length, 1);
  assert.equal(lblTexts[0].attrs[ATTR_TEXT], '40%');
  assert.equal(lblTexts[0].attrs[ATTR_TEXT_FONT], 20, 'default label fontSize 20');
  assert.equal(lblTexts[0].attrs[ATTR_TEXT_COLOR], TEXT);
  assert.equal(lblTexts[0].attrs[ATTR_TEXT_ALIGN], 1, 'center align');
  assert.equal(lblTexts[0].attrs[ATTR_TEXT_LONG_MODE], 1, 'longMode dots');

  const bothTexts = textsOf(t, s.ctx._both);
  assert.equal(bothTexts.length, 2);
  assert.equal(bothTexts[0].attrs[ATTR_TEXT], '72 C');
  assert.equal(bothTexts[0].attrs[ATTR_TEXT_FONT], 26, 'style.fontSize overrides label size');
  assert.equal(bothTexts[1].attrs[ATTR_TEXT], 'CPU TEMP');
  assert.equal(bothTexts[1].attrs[ATTR_TEXT_FONT], 13, 'caption default 13px');
  assert.equal(bothTexts[1].attrs[ATTR_TEXT_COLOR], TEXT_DIM);
  assert.ok(bothTexts[1].attrs[ATTR_Y] > bothTexts[0].attrs[ATTR_Y], 'caption sits below label');
  assert.equal(canvasTextDraws(s.messages).length, 0, 'zero Canvas.text across all gauges');
});

// 10. Size resolution chain: props.size > style.width > declared[parent].width > __lumeScreen.w > 448.
check('10 size resolves props.size > style.width > declared[parent].width > screen.w > 448', () => {
  const s = boot(`
    var parentBox = View({ style: { width: 320, height: 320, borderRadius: 0 } }, []);
    globalThis._a = lume.ui.shell.Gauge({ value: 50, size: 220, parent: parentBox, style: { width: 280 } });
    lume.ui.shell.dispose(_a);
    globalThis._b = lume.ui.shell.Gauge({ value: 50, parent: parentBox, style: { width: 280 } });
    lume.ui.shell.dispose(_b);
    globalThis._c = lume.ui.shell.Gauge({ value: 50, parent: parentBox });
    lume.ui.shell.dispose(_c);
    globalThis._d = lume.ui.shell.Gauge({ value: 50 });
    lume.ui.shell.dispose(_d);
    var savedScreen = globalThis.__lumeScreen;
    globalThis.__lumeScreen = { w: 0, h: 0 };
    globalThis._geoFallback = lume.ui.shell.gaugeGeometry({ value: 50 });
    globalThis.__lumeScreen = savedScreen;
  `);
  assert.equal(s.ctx._err, undefined, 'err: ' + s.ctx._err);
  const t = buildTree(s.messages);
  assert.equal(t.nodes.get(s.ctx._a).attrs[ATTR_WIDTH], 220, 'props.size wins over style.width and parent');
  assert.equal(t.nodes.get(s.ctx._b).attrs[ATTR_WIDTH], 280, 'style.width wins over parent');
  assert.equal(t.nodes.get(s.ctx._c).attrs[ATTR_WIDTH], 320, 'declared[parent].width wins over screen');
  assert.equal(t.nodes.get(s.ctx._d).attrs[ATTR_WIDTH], 480, '__lumeScreen.w used when no size/parent');
  assert.equal(s.ctx._geoFallback.size, 448, '448 fallback when __lumeScreen.w is not positive');
});

// 11. Height calculation: sweep <= 180 uses ceil(size * 0.62); sweep > 180 expands by angle.
check('11 height is ceil(size*0.62) for sweep<=180 and recomputed by angle for sweep>180', () => {
  const s = boot(`
    globalThis._h90  = lume.ui.shell.gaugeGeometry({ value: 50, size: 300, sweep: 90 });
    globalThis._h180 = lume.ui.shell.gaugeGeometry({ value: 50, size: 300, sweep: 180 });
    globalThis._h240 = lume.ui.shell.gaugeGeometry({ value: 50, size: 300, sweep: 240 });
    globalThis._h270 = lume.ui.shell.gaugeGeometry({ value: 50, size: 300, sweep: 270 });
    globalThis._g240 = lume.ui.shell.Gauge({ value: 50, size: 300, sweep: 240 });
  `);
  assert.equal(s.ctx._err, undefined);
  assert.equal(s.ctx._h90.height, Math.ceil(300 * 0.62));
  assert.equal(s.ctx._h180.height, Math.ceil(300 * 0.62));
  assert.ok(s.ctx._h240.height > s.ctx._h180.height, '240 deg needs taller box than 180 deg');
  assert.ok(s.ctx._h270.height > s.ctx._h240.height, '270 deg taller than 240 deg');
  assert.ok(s.ctx._h270.height <= 300, 'never exceeds diameter');
  const t = buildTree(s.messages);
  assert.equal(t.nodes.get(s.ctx._g240).attrs[ATTR_HEIGHT], s.ctx._h240.height, 'root height matches gaugeGeometry');
});

// 12. Missing/non-object props returns legal empty View without throwing; {} renders default gauge.
check('12 missing or non-object props returns empty View without throwing; {} renders default gauge', () => {
  const s = boot(`
    globalThis._effBefore = __allEffects.length;
    globalThis._u = lume.ui.shell.Gauge();
    globalThis._n = lume.ui.shell.Gauge(null);
    globalThis._s = lume.ui.shell.Gauge('nope');
    globalThis._a = lume.ui.shell.Gauge([1, 2]);
    globalThis._effEmpty = __allEffects.length;
    globalThis._obj = lume.ui.shell.Gauge({});
  `);
  assert.equal(s.ctx._err, undefined);
  assert.equal(s.ctx._effEmpty - s.ctx._effBefore, 0, 'empty Views create 0 effects');
  const t = buildTree(s.messages);
  for (const key of ['_u', '_n', '_s', '_a']) {
    const node = t.nodes.get(s.ctx[key]);
    assert.equal(node.kind, NODE_VIEW);
    assert.equal(node.attrs[ATTR_HEIGHT], 0);
    assert.equal(directChildren(t, node.id).length, 0);
  }
  const objNode = t.nodes.get(s.ctx._obj);
  assert.equal(objNode.kind, NODE_VIEW);
  assert.ok(objNode.attrs[ATTR_HEIGHT] > 0);
  assert.equal(directChildren(t, objNode.id).filter(n => n.kind === NODE_CANVAS).length, 1);
  // Idempotent dispose on empty View.
  vm.runInContext('lume.ui.shell.dispose(_u); lume.ui.shell.dispose(_u);', s.ctx);
  assert.equal(buildTree(s.messages).isAlive(s.ctx._u), false);
});

// 13. RangeError guards: max<=min, sweep out of 30..270, thickness<=0 or >size/2, ticks>24 or <0.
check('13 throws RangeError on invalid min/max, sweep, thickness and ticks', () => {
  const casesToThrow = [
    '{ value: 0, min: 100, max: 100 }',
    '{ value: 0, min: 100, max: 50 }',
    '{ value: 0, min: NaN, max: 100 }',
    '{ value: 0, min: 0, max: Infinity }',
    '{ value: 0, sweep: 29 }',
    '{ value: 0, sweep: 271 }',
    '{ value: 0, sweep: NaN }',
    '{ value: 0, sweep: Infinity }',
    '{ value: 0, size: 200, thickness: 0 }',
    '{ value: 0, size: 200, thickness: -4 }',
    '{ value: 0, size: 200, thickness: 101 }',
    '{ value: 0, size: 200, thickness: NaN }',
    '{ value: 0, size: 200, ticks: 25 }',
    '{ value: 0, size: 200, ticks: -1 }',
    '{ value: 0, size: 200, ticks: 2.5 }',
    '{ value: 0, size: 200, ticks: NaN }'
  ];
  for (const expr of casesToThrow) {
    const s = boot(`
      globalThis._caught = null;
      try { lume.ui.shell.Gauge(${expr}); }
      catch (e) { globalThis._caught = e.name + ':' + e.message; }
    `);
    assert.ok(
      typeof s.ctx._caught === 'string' && s.ctx._caught.startsWith('RangeError:'),
      'expected RangeError for ' + expr + ', got ' + s.ctx._caught
    );
  }
});

// 14. Zero non-Canvas effects even with theme background token in style; explicit borderRadius & scroll none.
check('14 resolves style.background to hex literal, keeping 1 Canvas effect and explicit borderRadius', () => {
  const s = boot(`
    globalThis._effBefore = __allEffects.length;
    globalThis._g = lume.ui.shell.Gauge({
      value: 75, size: 240, label: '75%', caption: 'OK',
      style: { background: 'surface', x: 20, y: 30 }
    });
    globalThis._effAfter = __allEffects.length;
  `);
  assert.equal(s.ctx._err, undefined);
  assert.equal(s.ctx._effAfter - s.ctx._effBefore, 1, 'still exactly 1 Canvas-owned effect');
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._g);
  assert.equal(root.attrs[ATTR_BG_COLOR], SURFACE);
  assert.equal(root.attrs[ATTR_RADIUS], 0);
  assert.equal(root.attrs[ATTR_SCROLL_DIR], 0, 'scroll none');
  assert.equal(root.attrs[ATTR_X], 20);
  assert.equal(root.attrs[ATTR_Y], 30);
  const canvas = directChildren(t, root.id).find(n => n.kind === NODE_CANVAS);
  const bgFills = s.messages.filter(m => m[0] === 'draw' && m[1] === canvas.id && m[2] === DRAW_FILL_RECT);
  assert.equal(bgFills.length, 1, 'canvas paints matching background fillRect when style.background given');
  assert.equal(bgFills[0][7], SURFACE);
});

// 15. Parent mounting and style overrides (borderRadius, x, y) without clobbering explicit size.
check('15 parent mounting and style overrides preserve explicit size precedence', () => {
  const s = boot(`
    globalThis._p = View({ style: { width: 400, height: 300, borderRadius: 0 } }, []);
    globalThis._g = lume.ui.shell.Gauge({
      parent: _p, value: 30, size: 220,
      style: { width: 350, x: 15, y: 25, borderRadius: 8 }
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._g);
  assert.equal(root.parent, s.ctx._p);
  assert.equal(root.attrs[ATTR_WIDTH], 220, 'explicit size is not clobbered by style.width');
  assert.equal(root.attrs[ATTR_X], 15);
  assert.equal(root.attrs[ATTR_Y], 25);
  assert.equal(root.attrs[ATTR_RADIUS], 8);
});

// 16. Idempotent shell.dispose(root) removes entire subtree and releases canvas PSRAM budget.
check('16 shell.dispose(root) removes subtree, releases Canvas budget and is idempotent', () => {
  const s = boot(`
    globalThis._bytesBefore = __canvasBytes;
    globalThis._g = lume.ui.shell.Gauge({ value: 80, size: 260, label: '80%', caption: 'MEM' });
    globalThis._bytesDuring = __canvasBytes;
  `);
  assert.equal(s.ctx._err, undefined);
  assert.ok(s.ctx._bytesDuring > s.ctx._bytesBefore, 'canvas allocated PSRAM budget');
  let t = buildTree(s.messages);
  const children = directChildren(t, s.ctx._g);
  assert.equal(children.length, 3, 'canvas + label + caption');
  assert.ok(t.isAlive(s.ctx._g));

  vm.runInContext('lume.ui.shell.dispose(_g); lume.ui.shell.dispose(_g);', s.ctx);
  t = buildTree(s.messages);
  assert.equal(t.isAlive(s.ctx._g), false, 'root removed');
  for (const ch of children) assert.equal(t.isAlive(ch.id), false, 'child removed');
  assert.equal(s.ctx.__canvasBytes, s.ctx._bytesBefore, 'canvas PSRAM budget released');
});

// 17. Consumer app examples/gauge_demo/app.js smoke: CYCLE, SWEEP 180<->240, VALUE +10 wrap.
check('17 gauge_demo cycles BATTERY/SPEED/STORAGE, toggles SWEEP 180/240 and wraps VALUE +10', () => {
  const demoSrc = fs.readFileSync('examples/gauge_demo/app.js', 'utf8')
    .replace(/^\s*import\s+['"][^'"]+['"];\s*$/gm, '');
  const s = boot(demoSrc);
  assert.equal(s.ctx._err, undefined, 'demo boot error: ' + s.ctx._err);
  assert.ok(s.ctx.gaugeDemo, 'exports gaugeDemo');
  assert.equal(vm.runInContext('gaugeDemo.gaugeIdx()', s.ctx), 0);
  assert.equal(vm.runInContext('gaugeDemo.sweep()', s.ctx), 180);
  assert.equal(vm.runInContext('gaugeDemo.pct()', s.ctx), 70);

  let t = buildTree(s.messages);
  const initialId = vm.runInContext('gaugeDemo.getCurrentId()', s.ctx);
  const h180 = t.nodes.get(initialId).attrs[ATTR_HEIGHT];

  // SWEEP 180 -> 240 expands gauge height.
  vm.runInContext('__lume_dispatchPress(gaugeDemo.sweepBtn);', s.ctx);
  assert.equal(vm.runInContext('gaugeDemo.sweep()', s.ctx), 240);
  t = buildTree(s.messages);
  const id240 = vm.runInContext('gaugeDemo.getCurrentId()', s.ctx);
  const h240 = t.nodes.get(id240).attrs[ATTR_HEIGHT];
  assert.ok(h240 > h180, '240 deg sweep increases rendered gauge height');
  assert.equal(t.isAlive(initialId), false, 'previous gauge disposed on remount');

  // SWEEP 240 -> 180 restores height.
  vm.runInContext('__lume_dispatchPress(gaugeDemo.sweepBtn);', s.ctx);
  assert.equal(vm.runInContext('gaugeDemo.sweep()', s.ctx), 180);

  // CYCLE: BATTERY -> SPEED (8 ticks) -> STORAGE (segments + 4 ticks) -> BATTERY.
  vm.runInContext('__lume_dispatchPress(gaugeDemo.cycleBtn);', s.ctx);
  assert.equal(vm.runInContext('gaugeDemo.gaugeIdx()', s.ctx), 1);
  assert.ok(vm.runInContext('gaugeDemo.statusLine()', s.ctx).includes('SPEED'));
  t = buildTree(s.messages);
  const speedId = vm.runInContext('gaugeDemo.getCurrentId()', s.ctx);
  const speedCanvas = directChildren(t, speedId).find(n => n.kind === NODE_CANVAS);
  assert.equal(batchLines(s.messages, speedCanvas.id).length, 9, 'SPEED has 8 ticks -> 9 lines');

  vm.runInContext('__lume_dispatchPress(gaugeDemo.cycleBtn);', s.ctx);
  assert.equal(vm.runInContext('gaugeDemo.gaugeIdx()', s.ctx), 2);
  assert.ok(vm.runInContext('gaugeDemo.statusLine()', s.ctx).includes('STORAGE'));

  vm.runInContext('__lume_dispatchPress(gaugeDemo.cycleBtn);', s.ctx);
  assert.equal(vm.runInContext('gaugeDemo.gaugeIdx()', s.ctx), 0);

  // VALUE steps +10 and wraps 100 -> 0 (from 70: 80, 90, 100, 0).
  const expected = [80, 90, 100, 0, 10];
  for (const exp of expected) {
    vm.runInContext('__lume_dispatchPress(gaugeDemo.valueBtn);', s.ctx);
    assert.equal(vm.runInContext('gaugeDemo.pct()', s.ctx), exp);
  }
  // Ensure only one live Canvas remains (no PSRAM leak across repeated remounts).
  t = buildTree(s.messages);
  assert.equal(t.live.filter(n => n.kind === NODE_CANVAS).length, 1, 'exactly 1 live Canvas after remounts');
});

// 18. Consumer app fallback when shell.Gauge is absent.
check('18 gauge_demo renders and logs gauge n/a when shell.Gauge is absent', () => {
  const demoSrc = fs.readFileSync('examples/gauge_demo/app.js', 'utf8')
    .replace(/^\s*import\s+['"][^'"]+['"];\s*$/gm, '');
  const fb = boot(`
    globalThis._logs = [];
    lume.log = function (msg) { _logs.push(String(msg)); };
    delete lume.ui.shell.Gauge;
  ` + '\n' + demoSrc);
  assert.equal(fb.ctx._err, undefined, 'fallback boot error: ' + fb.ctx._err);
  const fbt = buildTree(fb.messages);
  const allTexts = Array.from(fbt.nodes.values())
    .filter(n => n.kind === NODE_TEXT)
    .map(n => n.attrs[ATTR_TEXT]);
  assert.ok(allTexts.includes('gauge n/a'), 'fallback renders gauge n/a');
  assert.ok(fb.ctx._logs.includes('gauge n/a'), 'fallback logs gauge n/a');
});

console.log('PASS r369_gauge ' + cases + '/' + cases + ' cases');
