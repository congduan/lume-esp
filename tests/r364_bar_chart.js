/* r364 host harness for lume.ui.shell.BarChart:
 * one Canvas for bars + 1px baseline, Text nodes for labels/values, no C or
 * prelude change. Covers export/defaults and the single Canvas-owned effect,
 * bar geometry with exact remainder absorption, auto/explicit value domains,
 * value/label/datum sanitising, solid/ghost styles and per-bar colour,
 * baseline, value and label Text nodes, onSelect hit layers, empty/bad input
 * without throwing, RangeErrors, zero-width empty View, radius clamping,
 * idempotent dispose, and examples/bar_chart_demo/app.js smoke + fallback.
 * Standalone CommonJS, no node --test.
 *
 *   node tests/r364_bar_chart.js
 *
 * Host logic and node-tree assertions only -- on-device AMOLED visuals and
 * CO5300 touch feel stay deferred to board bring-up. */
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
const ATTR_X = 18;
const ATTR_Y = 19;
const ATTR_SCROLL_DIR = 20;
const ATTR_TEXT_ALIGN = 53;
const ATTR_TEXT_LONG_MODE = 54;
const ATTR_TEXT_FONT = 55;
const ATTR_TEXT_COLOR = 58;

const ACCENT = 0x40D8B0;
const DANGER = 0xFF6B79;
const RED = 0xFF0000;
const SURFACE_ALT = 0x1C3449;
const TEXT_DIM = 0x9EB3C6;
const TEXT = 0xF2F7FB;

let cases = 0;
function check(name, fn) {
  fn();
  cases++;
  console.log('PASS r364_bar_chart ' + name);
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

function fillRects(s, fromIndex, toIndex) {
  return s.messages.slice(fromIndex || 0, toIndex).filter(m => m[0] === 'draw' && m[2] === 1);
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

function throwMessage(appJs) {
  const s = boot(appJs);
  return s.ctx._err;
}

// 1. Export, View root, defaults and exactly one owned Canvas effect.
check('1 exports shell.BarChart with View root, defaults, 1 Canvas effect, 0 timers and 0 onPause', () => {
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
    globalThis._fnType = typeof lume.ui.shell.BarChart;
    globalThis._t = lume.ui.shell.BarChart({
      data: [{ label: 'A', value: 10 }, { label: 'B', value: 20 }]
    });
    globalThis._effectsAfter = __allEffects.length;
  `);
  assert.equal(s.ctx._fnType, 'function');
  assert.equal(s.ctx._pauseAdds, 0, 'no app onPause subscription');
  assert.equal(s.ctx._timers, 0, 'no timers');
  assert.equal(s.ctx._effectsAfter - s.ctx._effectsBefore, 1, 'one owned Canvas onDraw effect');
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._t);
  assert.ok(root, 'root node created');
  assert.equal(root.kind, NODE_VIEW);
  assert.equal(root.attrs[ATTR_WIDTH], 480, 'default width = screen width');
  assert.equal(root.attrs[ATTR_HEIGHT], 140 + 1 + 12 + 4, 'plot 140 + baseline 1 + label area 16');
  assert.equal(t.live.filter(n => n.kind === NODE_CANVAS).length, 1, 'exactly one Canvas');
  assert.equal(textsOf(t, root.id).length, 2, 'two label Text nodes, no values by default');
  assert.equal(fillRects(s).length, 3, 'baseline + 2 bars');
});

// 2. Bar geometry: floor widths, last bar absorbs the remainder, no overlap.
check('2 bar geometry floors width and the last bar absorbs the remainder', () => {
  const s = boot(`
    globalThis._t = lume.ui.shell.BarChart({
      width: 101, height: 100, gap: 8,
      data: [
        { label: 'A', value: 1 }, { label: 'B', value: 2 },
        { label: 'C', value: 3 }, { label: 'D', value: 4 }
      ]
    });
  `);
  const rects = fillRects(s).slice(1); // drop baseline
  assert.deepEqual(rects.map(m => [m[3], m[4], m[5], m[6]]), [
    [0, 75, 19, 25], [27, 50, 19, 50], [54, 25, 19, 75], [81, 0, 20, 100]
  ], 'x/width/height of all four bars');
  let prevEnd = 0;
  rects.forEach(m => {
    assert.ok(m[3] >= prevEnd, 'bars never overlap');
    prevEnd = m[3] + m[5];
  });
  assert.equal(prevEnd, 101, 'last bar ends exactly at plot width');
});

// 3. Auto domain: largest value tops out; all-zero uses domain 1.
check('3 auto domain fits the largest value and all-zero data uses domain 1', () => {
  const s = boot(`
    globalThis._a = lume.ui.shell.BarChart({
      width: 300, height: 100, gap: 0,
      data: [{ label: 'A', value: 0 }, { label: 'B', value: 5 }, { label: 'C', value: 10 }]
    });
    globalThis._b = lume.ui.shell.BarChart({
      width: 300, height: 100, gap: 0,
      data: [{ label: 'A', value: 0 }, { label: 'B', value: 0 }]
    });
  `);
  const mark = s.messages.findIndex(m => m[0] === 'create' && m[1] === s.ctx._b);
  const a = fillRects(s, 0, mark).filter(m => m[4] !== 100 || m[6] !== 1);
  const b = fillRects(s, mark);
  assert.deepEqual(a.map(m => m[6]), [50, 100], 'auto heights 50/100; the zero bar draws nothing');
  assert.deepEqual(b.map(m => m[6]), [1], 'all-zero: only the baseline remains');
});

// 4. Explicit max: values at/above max clamp to plot height; max 0 = auto.
check('4 explicit max is honoured and values >= max clamp to plot height', () => {
  const s = boot(`
    globalThis._a = lume.ui.shell.BarChart({
      width: 300, height: 100, gap: 0, max: 100,
      data: [{ label: 'A', value: 50 }, { label: 'B', value: 100 }, { label: 'C', value: 200 }]
    });
    globalThis._b = lume.ui.shell.BarChart({
      width: 300, height: 100, gap: 0, max: 0,
      data: [{ label: 'A', value: 5 }, { label: 'B', value: 10 }]
    });
  `);
  const mark = s.messages.findIndex(m => m[0] === 'create' && m[1] === s.ctx._b);
  const a = fillRects(s, 0, mark).filter(m => m[4] !== 100 || m[6] !== 1).map(m => m[6]);
  const b = fillRects(s, mark).filter(m => m[6] !== 1).map(m => m[6]);
  assert.deepEqual(a, [50, 100, 100], '50/100 and clamped 200');
  assert.deepEqual(b, [50, 100], 'max 0 falls back to auto');
});

// 5. Sanitising: negative/non-finite values, non-string labels, bad datums.
check('5 negative/non-finite values clamp to 0, labels stringify and bad datums are skipped', () => {
  const s = boot(`
    globalThis._t = lume.ui.shell.BarChart({
      width: 400, height: 100, gap: 0,
      data: [
        { label: 1, value: -5 }, { label: 'N', value: NaN }, null,
        { label: 'S', value: '7' }, { label: 'B', value: 3 }
      ]
    });
  `);
  const t = buildTree(s.messages);
  const labels = textsOf(t, s.ctx._t);
  assert.equal(labels.length, 4, 'bad datum skipped: 4 bars left');
  assert.deepEqual(labels.map(n => n.attrs[ATTR_TEXT]), ['', 'N', 'S', 'B'], 'numeric label becomes empty, string labels survive');
  const heights = fillRects(s).slice(1).map(m => m[6]);
  assert.deepEqual(heights, [100], 'negative, NaN and string values clamp to 0 and draw nothing');
});

// 6. Solid style: theme accent default, per-datum colour and tone names win.
check('6 solid bars use theme accent by default and honour per-datum colours and tones', () => {
  const s = boot(`
    globalThis._a = lume.ui.shell.BarChart({
      width: 300, height: 100, gap: 0,
      data: [{ label: 'A', value: 1 }, { label: 'B', value: 1, color: '#FF0000' }]
    });
    globalThis._b = lume.ui.shell.BarChart({
      width: 300, height: 100, gap: 0, color: 'danger',
      data: [{ label: 'C', value: 1 }, { label: 'D', value: 1, color: '#FF0000' }]
    });
  `);
  const mark = s.messages.findIndex(m => m[0] === 'create' && m[1] === s.ctx._b);
  const a = fillRects(s, 0, mark).filter(m => m[4] !== 100 && m[6] !== 1).map(m => m[7]);
  const b = fillRects(s, mark).filter(m => m[4] !== 100 && m[6] !== 1).map(m => m[7]);
  assert.deepEqual(a, [ACCENT, RED], 'accent default, per-datum red wins');
  assert.deepEqual(b, [DANGER, RED], 'tone name resolves through theme, per-datum still wins');
});

// 7. Ghost style: full-height surfaceAlt slot plus a min(6, height) colour cap.
check('7 ghost style draws a full-height slot and a capped coloured top cap', () => {
  const s = boot(`
    globalThis._t = lume.ui.shell.BarChart({
      width: 300, height: 100, gap: 0, style: 'ghost', max: 10,
      data: [{ label: 'A', value: 10, color: '#FF0000' }, { label: 'B', value: 2 }]
    });
  `);
  const rects = fillRects(s).slice(1);
  assert.deepEqual(rects.map(m => [m[3], m[4], m[5], m[6], m[7]]), [
    [0, 0, 150, 100, SURFACE_ALT], [0, 0, 150, 6, RED],
    [150, 0, 150, 100, SURFACE_ALT], [150, 80, 150, 6, ACCENT]
  ], 'slot, red cap, slot, 6px accent cap at y=80');
});

// 8. Baseline toggle: exactly one 1px textDim rect under the plot.
check('8 baseline defaults on and can be disabled', () => {
  const on = boot(`
    globalThis._t = lume.ui.shell.BarChart({ width: 200, height: 50, gap: 0,
      data: [{ label: 'A', value: 1 }] });
  `);
  const off = boot(`
    globalThis._t = lume.ui.shell.BarChart({ width: 200, height: 50, gap: 0, baseline: false,
      data: [{ label: 'A', value: 1 }] });
  `);
  const onBase = fillRects(on).filter(m => m[6] === 1 && m[4] === 50);
  assert.equal(onBase.length, 1);
  assert.deepEqual([onBase[0][3], onBase[0][5], onBase[0][7]], [0, 200, TEXT_DIM]);
  assert.equal(fillRects(off).filter(m => m[6] === 1 && m[4] === 50).length, 0, 'no baseline rect');
});

// 9. showValues: 12px centred Text boxes placed above each bar.
check('9 showValues adds 12px centred numeric Text nodes above the bars', () => {
  const s = boot(`
    globalThis._t = lume.ui.shell.BarChart({
      width: 300, height: 100, gap: 0, showValues: true,
      data: [{ label: 'A', value: 10 }, { label: 'B', value: 20 }]
    });
  `);
  const t = buildTree(s.messages);
  const all = textsOf(t, s.ctx._t);
  assert.equal(all.length, 4, '2 values + 2 labels');
  const values = all.slice(0, 2);
  assert.deepEqual(values.map(n => n.attrs[ATTR_TEXT]), ['10', '20']);
  assert.deepEqual(values.map(n => n.attrs[ATTR_TEXT_FONT]), [12, 12]);
  assert.deepEqual(values.map(n => n.attrs[ATTR_TEXT_ALIGN]), [1, 1], 'centred');
  assert.deepEqual(values.map(n => n.attrs[ATTR_X]), [0, 150]);
  assert.deepEqual(values.map(n => n.attrs[ATTR_HEIGHT]), [16, 16]);
  assert.equal(values[1].attrs[ATTR_TEXT_COLOR], TEXT);
});

// 10. Label Text nodes are ellipsized and can be switched off.
check('10 labels are single-line ellipsized Text nodes and showLabels=false removes them', () => {
  const s = boot(`
    globalThis._a = lume.ui.shell.BarChart({
      width: 300, height: 100, gap: 0, labelFontSize: 14,
      data: [{ label: 'JANUARY', value: 1 }, { label: 'FEB', value: 2 }]
    });
    globalThis._b = lume.ui.shell.BarChart({
      width: 300, height: 100, gap: 0, showLabels: false,
      data: [{ label: 'JAN', value: 1 }]
    });
  `);
  const t = buildTree(s.messages);
  const labels = textsOf(t, s.ctx._a);
  assert.deepEqual(labels.map(n => n.attrs[ATTR_TEXT]), ['JANUARY', 'FEB']);
  assert.deepEqual(labels.map(n => n.attrs[ATTR_TEXT_LONG_MODE]), [1, 1], 'dots');
  assert.deepEqual(labels.map(n => n.attrs[ATTR_TEXT_FONT]), [14, 14]);
  assert.deepEqual(labels.map(n => n.attrs[ATTR_Y]), [103, 103], 'canvasH 101 + 2px gap');
  assert.equal(textsOf(t, s.ctx._b).length, 0, 'no Text nodes when both label and value are off');
});

// 11. onSelect hit layers: one View with onPress per bar, zero when omitted.
check('11 onSelect creates one pressable hit layer per bar and dispatch reports the index', () => {
  const s = boot(`
    globalThis._picked = [];
    globalThis._t = lume.ui.shell.BarChart({
      width: 300, height: 100, gap: 0,
      data: [{ label: 'A', value: 1 }, { label: 'B', value: 2 }, { label: 'C', value: 3 }],
      onSelect: function (i) { _picked.push(i); }
    });
  `);
  const pressIds = s.messages.filter(m => m[0] === 'press').map(m => m[1]);
  assert.equal(pressIds.length, 3, 'three onPress bindings');
  const t = buildTree(s.messages);
  pressIds.forEach(id => assert.equal(t.nodes.get(id).kind, NODE_VIEW, 'hit layer is a View'));
  s.press(pressIds[1]);
  assert.equal(s.ctx._picked.length, 1, 'one callback fired');
  assert.equal(s.ctx._picked[0], 1, 'second bar reports index 1');
  const quiet = boot(`
    globalThis._t = lume.ui.shell.BarChart({ width: 300, height: 100,
      data: [{ label: 'A', value: 1 }, { label: 'B', value: 2 }] });
  `);
  assert.equal(quiet.messages.filter(m => m[0] === 'press').length, 0, 'no onSelect -> zero bindings');
});

// 12. Empty and bad inputs return a legal empty View without throwing.
check('12 props/data missing, empty or malformed returns an empty View without throwing', () => {
  const s = boot(`
    globalThis._a = lume.ui.shell.BarChart();
    globalThis._b = lume.ui.shell.BarChart(null);
    globalThis._c = lume.ui.shell.BarChart([]);
    globalThis._d = lume.ui.shell.BarChart({ data: 'nope' });
    globalThis._e = lume.ui.shell.BarChart({ data: [] });
    globalThis._f = lume.ui.shell.BarChart({ data: [null, 3, 'x'] });
  `);
  const t = buildTree(s.messages);
  ['_a', '_b', '_c', '_d', '_e', '_f'].forEach(k => {
    const n = t.nodes.get(s.ctx[k]);
    assert.ok(n && n.kind === NODE_VIEW, k + ' is a View');
    assert.equal(n.attrs[ATTR_HEIGHT], 0, k + ' has zero height');
  });
  assert.equal(t.live.filter(n => n.kind === NODE_CANVAS).length, 0, 'no Canvas on empty input');
  assert.equal(t.live.filter(n => n.kind === NODE_TEXT).length, 0, 'no Text on empty input');
});

// 13. Hard validation failures name their field.
check('13 more than 12 bars and bad numeric props raise RangeError naming the field', () => {
  const many = Array.from({ length: 13 }, (_, i) => ({ label: 'B' + i, value: i }));
  const casesToTry = [
    ['data:13', 'data: ' + JSON.stringify(many), 'data'],
    ['width:-1', 'data: [{label:"A",value:1}], width: -1', 'width'],
    ['height:-3', 'data: [{label:"A",value:1}], height: -3', 'height'],
    ['gap:-2', 'data: [{label:"A",value:1}], gap: -2', 'gap'],
    ['width:NaN', 'data: [{label:"A",value:1}], width: NaN', 'width'],
    ['max:Infinity', 'data: [{label:"A",value:1}], max: Infinity', 'max']
  ];
  casesToTry.forEach(([name, args, field]) => {
    const msg = throwMessage('try { lume.ui.shell.BarChart({ ' + args + ' }); } catch (e) { globalThis._err = e.name + ": " + e.message; }');
    assert.match(String(msg), /^RangeError: /, name + ' throws RangeError');
    assert.ok(String(msg).indexOf(field) >= 0, name + ' names ' + field + ': ' + msg);
  });
});

// 14. width < bar count yields an empty View instead of a zero-width bar.
check('14 width smaller than the bar count returns an empty View', () => {
  const s = boot(`
    globalThis._t = lume.ui.shell.BarChart({
      width: 2, height: 100, gap: 8,
      data: [{ label: 'A', value: 1 }, { label: 'B', value: 2 }, { label: 'C', value: 3 }]
    });
  `);
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._t);
  assert.equal(root.kind, NODE_VIEW);
  assert.equal(root.attrs[ATTR_HEIGHT], 0);
  assert.equal(t.live.filter(n => n.kind === NODE_CANVAS).length, 0);
  assert.equal(fillRects(s).length, 0);
});

// 15. radius is clamped to [0, floor(barW/2)] and rendering stays square.
check('15 radius is clamped without throwing and square corners are rendered', () => {
  function make(radiusExpr) {
    return boot(`
      globalThis._t = lume.ui.shell.BarChart({
        width: 40, height: 60, gap: 0, radius: ${radiusExpr},
        data: [{ label: 'A', value: 1 }, { label: 'B', value: 2 }]
      });
    `);
  }
  const base = make('0');
  const huge = make('999');
  const negative = make('-8');
  const nan = make('NaN');
  const strip = s => fillRects(s).map(m => [m[3], m[4], m[5], m[6]]);
  assert.deepEqual(strip(huge), strip(base), 'radius > barW/2 clamps to the same square geometry');
  assert.deepEqual(strip(negative), strip(base), 'negative radius clamps to 0');
  assert.deepEqual(strip(nan), strip(base), 'non-finite radius clamps to 0');
});

// 16. Dispose removes the whole subtree, is idempotent and releases the effect.
check('16 shell.dispose removes the full subtree, is idempotent and drops the Canvas effect', () => {
  const s = boot(`
    globalThis._picked = [];
    globalThis._before = __allEffects.length;
    globalThis._t = lume.ui.shell.BarChart({
      width: 300, height: 100, gap: 0,
      data: [{ label: 'A', value: 1 }, { label: 'B', value: 2 }],
      onSelect: function (i) { _picked.push(i); }, showValues: true
    });
    lume.ui.shell.dispose(_t);
    lume.ui.shell.dispose(_t);
    globalThis._after = __allEffects.length;
  `);
  const pressId = s.messages.filter(m => m[0] === 'press')[0][1];
  const removed = s.messages.filter(m => m[0] === 'remove').map(m => m[1]);
  const t = buildTree(s.messages);
  assert.equal(s.ctx._after, s.ctx._before, 'owned Canvas effect released on dispose');
  assert.equal(removed.length, new Set(removed).size, 'idempotent: every node removed once');
  assert.ok(removed.indexOf(s.ctx._t) >= 0, 'root removed');
  assert.equal(t.isAlive(s.ctx._t), false, 'root no longer alive');
  assert.equal(t.isAlive(pressId), false, 'hit layer no longer alive with its subtree');
  const before = s.ctx._picked.length;
  s.press(pressId);
  assert.equal(s.ctx._picked.length, before, 'disposed hit layer no longer fires onSelect');
});

// 17. Consumer app smoke + fallback.
check('17 bar_chart_demo cycles 3 charts, toggles STYLE/VALUES/SELECT and handles missing BarChart', () => {
  const appSrc = fs.readFileSync('examples/bar_chart_demo/app.js', 'utf8');
  assert.equal(/[^\x00-\x7F]/.test(appSrc), false, 'bar_chart_demo must stay pure ASCII');
  const stripped = appSrc.replace(/^\s*import\s+['"][^'"]+['"];\s*$/m, '');
  const s = boot(stripped);
  const t0 = buildTree(s.messages);
  const demo = s.ctx.barChartDemo;
  assert.equal(demo.chartIdx(), 0);
  assert.equal(demo.fillStyle(), 'solid');
  assert.equal(demo.showValues(), false);
  assert.equal(demo.statusLine(), 'SALES BY MONTH | SOLID | VALUES: OFF | SEL: NONE');
  const firstId = demo.getCurrentId();
  assert.ok(firstId > 0);
  assert.equal(t0.live.filter(n => n.kind === NODE_CANVAS).length, 1, 'one live Canvas');
  assert.equal(fillRects(s).filter(m => m[6] === 1 && m[4] === 150).length, 1, 'one baseline');

  vm.runInContext('__lume_dispatchPress(barChartDemo.cycleBtn);', s.ctx);
  assert.equal(demo.chartIdx(), 1);
  assert.equal(demo.statusLine(), 'STATUS | SOLID | VALUES: OFF | SEL: NONE');
  const t1 = buildTree(s.messages);
  assert.equal(t1.isAlive(firstId), false, 'previous chart disposed on CYCLE');
  vm.runInContext('__lume_dispatchPress(barChartDemo.styleBtn);', s.ctx);
  assert.equal(demo.fillStyle(), 'ghost');
  vm.runInContext('__lume_dispatchPress(barChartDemo.valuesBtn);', s.ctx);
  assert.equal(demo.showValues(), true);
  vm.runInContext('__lume_dispatchPress(barChartDemo.selectBtn);', s.ctx);
  assert.equal(demo.selected(), 0);
  assert.equal(demo.statusLine(), 'STATUS | GHOST | VALUES: ON | SEL: 0');
  vm.runInContext('__lume_dispatchPress(barChartDemo.cycleBtn);', s.ctx);
  assert.equal(demo.chartIdx(), 2);
  assert.equal(demo.statusLine(), 'SCORES | GHOST | VALUES: ON | SEL: NONE');
  vm.runInContext('__lume_dispatchPress(barChartDemo.cycleBtn);', s.ctx);
  assert.equal(demo.chartIdx(), 0);

  const logs = [];
  const fb = runApp(shell + '\ndelete lume.ui.shell.BarChart;\n' + stripped, {
    onLog: (...args) => logs.push(args.join(' '))
  });
  assert.ok(logs.some(l => l.indexOf('bar chart n/a') >= 0), 'fallback logs bar chart n/a');
  const fbTree = buildTree(fb.messages);
  assert.ok(fbTree.live.some(n => n.kind === NODE_TEXT && n.attrs[ATTR_TEXT] === 'bar chart n/a'),
    'fallback renders bar chart n/a text');
});

console.log('ALL ' + cases + ' r364_bar_chart checks passed');
