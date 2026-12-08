/* r365 host harness for lume.ui.shell.LineChart:
 * one Canvas for all series, gridlines and area hatching; Text nodes for axis
 * labels and the legend; no firmware/prelude change. Covers export/defaults,
 * the single Canvas-owned effect, exact geometry via the internal pure helper,
 * nice Y domains, explicit domains, grid/label toggles, x labels, legend,
 * gap-broken polylines, dots, area hatching, palette/theme colours, empty and
 * bad input, RangeErrors, width resolution, maxPoints, idempotent dispose, and
 * examples/line_chart_demo/app.js smoke + fallback. Standalone CommonJS.
 *
 *   node tests/r365_line_chart.js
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
const ATTR_X = 18;
const ATTR_Y = 19;
const ATTR_TEXT_ALIGN = 53;
const ATTR_TEXT_FONT = 55;
const ATTR_TEXT_COLOR = 58;

const ACCENT = 0x40D8B0;
const DANGER = 0xFF6B79;
const RED = 0xFF0000;
const BLUE = 0x0000FF;
const TEXT_DIM = 0x9EB3C6;

let cases = 0;
function check(name, fn) {
  fn();
  cases++;
  console.log('PASS r365_line_chart ' + name);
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
      if (m[2] === 6) {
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

function childrenOf(tree, rootId, kind) {
  const out = [];
  const stack = tree.nodes.has(rootId) ? [rootId] : [];
  while (stack.length) {
    const n = tree.nodes.get(stack.shift());
    if (!n) continue;
    if (n.kind === kind) out.push(n);
    stack.push(...n.children);
  }
  return out;
}

function textsOf(tree, rootId) { return childrenOf(tree, rootId, NODE_TEXT); }

function batchSegments(s) {
  const out = [];
  for (const m of s.messages) {
    if (m[0] !== 'batch') continue;
    const a = m[2];
    for (let i = 0; i + 5 < a.length; i += 6) {
      out.push({ x1: a[i], y1: a[i + 1], x2: a[i + 2], y2: a[i + 3], color: a[i + 4], width: a[i + 5] });
    }
  }
  return out;
}

function quad(seg) { return [seg.x1, seg.y1, seg.x2, seg.y2]; }

function circles(s) {
  return s.messages.filter(m => m[0] === 'draw' && m[2] === 6)
    .map(m => ({ x: m[3], y: m[4], r: m[5], color: m[7] }));
}

function geo(expr) {
  const s = boot(`globalThis._g = lume.ui.shell.lineChartGeometry(${expr});`);
  assert.equal(s.ctx._err, undefined, 'geometry helper threw: ' + s.ctx._err);
  /* Clone out of the vm realm so deepStrictEqual compares plain host arrays. */
  return JSON.parse(JSON.stringify(s.ctx._g));
}

function throwMessage(appJs) {
  return boot(appJs).ctx._err;
}

// 1. Export, View root, defaults and exactly one owned Canvas effect.
check('1 exports shell.LineChart with View root, defaults, 1 effect, 0 timers and 0 onPause', () => {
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
    globalThis._fnType = typeof lume.ui.shell.LineChart;
    globalThis._geoType = typeof lume.ui.shell.lineChartGeometry;
    globalThis._enumerable = Object.keys(lume.ui.shell).indexOf('lineChartGeometry') >= 0;
    globalThis._t = lume.ui.shell.LineChart({
      series: [{ label: 'A', values: [1, 2] }, { label: 'B', values: [2, 1] }]
    });
    globalThis._effectsAfter = __allEffects.length;
  `);
  assert.equal(s.ctx._fnType, 'function');
  assert.equal(s.ctx._geoType, 'function');
  assert.equal(s.ctx._enumerable, false, 'internal geometry helper is not enumerable');
  assert.equal(s.ctx._pauseAdds, 0, 'no app onPause subscription');
  assert.equal(s.ctx._timers, 0, 'no timers');
  assert.equal(s.ctx._effectsAfter - s.ctx._effectsBefore, 1, 'one owned Canvas onDraw effect');
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._t);
  assert.ok(root, 'root node created');
  assert.equal(root.kind, NODE_VIEW);
  assert.equal(root.attrs[ATTR_WIDTH], 480, 'default width = screen width');
  assert.equal(root.attrs[ATTR_HEIGHT], 158, 'plot 140 + legend band 18');
  assert.equal(t.live.filter(n => n.kind === NODE_CANVAS).length, 1, 'exactly one Canvas');
  assert.equal(textsOf(t, root.id).length, 5, '3 y labels + 2 legend labels');
  assert.equal(batchSegments(s).filter(g => g.color === TEXT_DIM).length, 3, '3 gridlines');
});

// 2. Exact slot geometry and drawn segments match the exported pure helper.
check('2 geometry: equal slots, exact rounding, clamp and drawn coordinates', () => {
  const props = `{width:130,height:60,axis:{ySteps:0,yLabels:true},series:[
    {color:'#FF0000',values:[1.2,0,37]},{color:'#0000FF',values:[3,2,NaN]}]}`;
  const g = geo(props);
  assert.equal(g.plotLeft, 30);
  assert.equal(g.plotTop, 0);
  assert.equal(g.plotW, 100);
  assert.equal(g.plotH, 60);
  assert.equal(g.slotW, 50);
  assert.equal(g.slotCount, 3);
  assert.deepEqual(g.points, [[30, 58], [80, 60], [130, 4]]);
  assert.deepEqual(g.seriesPoints[1], [[30, 55], [80, 57], null]);
  const s = boot(`globalThis._t = lume.ui.shell.LineChart(${props});`);
  const segs = batchSegments(s);
  assert.deepEqual(segs.filter(g2 => g2.color === RED).map(quad),
    [[30, 58, 80, 60], [80, 60, 130, 4]], 'red series drawn exactly from geometry');
  assert.deepEqual(segs.filter(g2 => g2.color === BLUE).map(quad),
    [[30, 55, 80, 57]], 'blue series stops at its gap');
});

// 3. Nice-rounded auto domains and all-zero fallback.
check('3 auto domain uses nice 1/2/4/5*10^k ceilings; all-zero uses 1', () => {
  assert.equal(geo(`{series:[{values:[1.2]}]}`).domainMax, 2);
  assert.equal(geo(`{series:[{values:[37]}]}`).domainMax, 40);
  assert.equal(geo(`{series:[{values:[103]}]}`).domainMax, 200);
  assert.equal(geo(`{series:[{values:[0,0,0]}]}`).domainMax, 1);
  assert.equal(geo(`{series:[{values:[3,37]},{values:[103,2]}]}`).domainMax, 200,
    'auto domain spans every series');
});

// 4. Explicit max wins; negative min is allowed; points clamp to the plot.
check('4 explicit max/min map and clamp values to the plot box', () => {
  const a = geo(`{width:100,height:100,axis:{max:10,min:0,yLabels:false},series:[{values:[5,20]}]}`);
  assert.equal(a.domainMin, 0);
  assert.equal(a.domainMax, 10);
  assert.deepEqual(a.points, [[0, 50], [100, 0]], 'value above max clamps to plot top');
  const b = geo(`{width:100,height:100,axis:{min:-10,yLabels:false},series:[{values:[-5,0,10]}]}`);
  assert.equal(b.domainMin, -10);
  assert.equal(b.domainMax, 10);
  assert.deepEqual(b.points, [[0, 75], [50, 50], [100, 0]]);
  const c = geo(`{width:100,height:100,axis:{max:0,yLabels:false},series:[{values:[4]}]}`);
  assert.equal(c.domainMax, 4, 'max 0 means auto-fit');
});

// 5. Gridline count and y-label toggles are exact.
check('5 ySteps 0..6 controls gridlines; yLabels controls gutter and Text nodes', () => {
  const off = boot(`globalThis._t = lume.ui.shell.LineChart({
    width:100,height:60,axis:{ySteps:0},series:[{values:[1,2]}]});`);
  assert.equal(batchSegments(off).filter(g => g.color === TEXT_DIM).length, 0);
  assert.equal(textsOf(buildTree(off.messages), off.ctx._t).length, 0);

  const six = boot(`globalThis._t = lume.ui.shell.LineChart({
    width:100,height:60,axis:{ySteps:6},series:[{values:[1,2]}]});`);
  const lines = batchSegments(six).filter(g => g.color === TEXT_DIM && g.x1 === 30 && g.x2 === 100);
  assert.equal(lines.length, 6, 'six horizontal gridlines');
  const labels = textsOf(buildTree(six.messages), six.ctx._t);
  assert.equal(labels.length, 6);
  assert.deepEqual(labels.map(n => n.attrs[ATTR_TEXT_ALIGN]), [2, 2, 2, 2, 2, 2], 'right aligned');
  assert.deepEqual(labels.map(n => n.attrs[ATTR_TEXT_FONT]), Array(6).fill(11), 'font 11');
  assert.deepEqual(labels.map(n => n.attrs[ATTR_TEXT_COLOR]), Array(6).fill(TEXT_DIM));

  const noLabels = boot(`globalThis._t = lume.ui.shell.LineChart({
    width:100,height:60,axis:{ySteps:3,yLabels:false},series:[{values:[1,2]}]});`);
  assert.equal(batchSegments(noLabels).filter(g => g.color === TEXT_DIM).length, 3);
  assert.equal(textsOf(buildTree(noLabels.messages), noLabels.ctx._t).length, 0);
  assert.equal(geo(`{width:100,axis:{yLabels:false},series:[{values:[1]}]}`).plotLeft, 0);
});

// 6. X labels clamp edge labels inward so the last label never clips past width.
check('6 xLabels render 11px Text nodes with inward-clamped edge alignment and reserve a label band', () => {
  const s = boot(`globalThis._t = lume.ui.shell.LineChart({
    width:150,height:60,axis:{ySteps:0,xLabels:['A','B','C']},series:[{values:[1,2,3]}]});`);
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._t);
  assert.equal(root.attrs[ATTR_HEIGHT], 74, 'plot 60 + x label band 14');
  const texts = textsOf(t, root.id);
  assert.deepEqual(texts.map(n => n.attrs[ATTR_TEXT]), ['A', 'B', 'C']);
  assert.deepEqual(texts.map(n => n.attrs[ATTR_X]), [0, 38, 75]);
  assert.deepEqual(texts.map(n => n.attrs[ATTR_Y]), [61, 61, 61]);
  assert.deepEqual(texts.map(n => n.attrs[ATTR_TEXT_FONT]), [11, 11, 11]);
  assert.deepEqual(texts.map(n => n.attrs[ATTR_TEXT_ALIGN]), [0, 1, 2], 'left / center / right');
});

// 7. Legend: default on with labels, off via legend:false or unlabelled series.
check('7 legend draws 8x8 swatch Views and 12px label Text nodes', () => {
  const s = boot(`globalThis._t = lume.ui.shell.LineChart({
    width:120,height:60,axis:{ySteps:0},series:[
      {label:'A',values:[1]},{label:'B',values:[2]},{label:'C',values:[3]}]});`);
  const t = buildTree(s.messages);
  const swatches = childrenOf(t, s.ctx._t, NODE_VIEW).filter(n => n.attrs[ATTR_WIDTH] === 8);
  assert.equal(swatches.length, 3);
  assert.deepEqual(swatches.map(n => n.attrs[ATTR_HEIGHT]), [8, 8, 8]);
  assert.deepEqual(swatches.map(n => n.attrs[ATTR_BG_COLOR]), [ACCENT, DANGER, ACCENT]);
  const legend = textsOf(t, s.ctx._t);
  assert.deepEqual(legend.map(n => n.attrs[ATTR_TEXT]), ['A', 'B', 'C']);
  assert.deepEqual(legend.map(n => n.attrs[ATTR_TEXT_FONT]), [12, 12, 12]);
  assert.deepEqual(legend.map(n => n.attrs[ATTR_TEXT_ALIGN]), [0, 0, 0], 'left aligned');

  const off = boot(`globalThis._t = lume.ui.shell.LineChart({
    width:120,height:60,axis:{ySteps:0},legend:false,series:[{label:'A',values:[1]}]});`);
  assert.equal(textsOf(buildTree(off.messages), off.ctx._t).length, 0);
  const plain = boot(`globalThis._t = lume.ui.shell.LineChart({
    width:120,height:60,axis:{ySteps:0},series:[{values:[1]}]});`);
  assert.equal(textsOf(buildTree(plain.messages), plain.ctx._t).length, 0);
});

// 8. Non-finite and shorter arrays break the polyline without bridging gaps.
check('8 gaps break the polyline; isolated points keep their dot', () => {
  const props = `{width:100,height:60,axis:{ySteps:0,yLabels:false},
    series:[{color:'#FF0000',values:[10,20,NaN,40]}]}`;
  const g = geo(props);
  assert.deepEqual(g.points, [[0, 45], [33, 30], [100, 0]]);
  assert.deepEqual(g.seriesPoints[0], [[0, 45], [33, 30], null, [100, 0]]);
  const s = boot(`globalThis._t = lume.ui.shell.LineChart(${props});`);
  const red = batchSegments(s).filter(x => x.color === RED);
  assert.deepEqual(red.map(quad), [[0, 45, 33, 30]], 'no segment across the gap');
  const dots = circles(s).filter(x => x.color === RED);
  assert.deepEqual(dots.map(x => [x.x, x.y, x.r]), [[100, 0, 3]], 'isolated point drawn as a dot');

  const short = geo(`{width:100,height:60,axis:{ySteps:0,yLabels:false},
    series:[{values:[1,2]},{values:[3]}]}`);
  assert.deepEqual(short.seriesPoints[1], [[0, 15], null], 'short array pads with a gap');
});

// 9. Dots and single-slot charts.
check('9 dots mark every finite point; a single slot draws one point and no segment', () => {
  const dotted = boot(`globalThis._t = lume.ui.shell.LineChart({
    width:100,height:60,axis:{ySteps:0,yLabels:false},
    series:[{color:'#FF0000',values:[1,3,2],dots:true}]});`);
  const dc = circles(dotted).filter(x => x.color === RED);
  assert.deepEqual(dc.map(x => [x.x, x.y, x.r]), [[0, 45, 3], [50, 15, 3], [100, 30, 3]]);
  assert.equal(batchSegments(dotted).filter(x => x.color === RED).length, 2, 'three points = two segments');

  const single = boot(`globalThis._t = lume.ui.shell.LineChart({
    width:100,height:60,axis:{ySteps:0,yLabels:false},
    series:[{color:'#FF0000',values:[5]}]});`);
  assert.equal(batchSegments(single).filter(x => x.color === RED).length, 0, 'no segment');
  assert.deepEqual(circles(single).filter(x => x.color === RED).map(x => [x.x, x.y, x.r]),
    [[0, 0, 3]], 'single point drawn once');
  const empty = geo(`{series:[{values:[]}]}`);
  assert.deepEqual(empty.points, []);
  assert.equal(empty.slotCount, 0);
});

// 10. Area option adds 1px vertical strokes using the series colour.
check('10 area fills below the curve with 1px series-colour strokes', () => {
  const args = `{width:100,height:60,axis:{ySteps:0,yLabels:false},
    series:[{color:'#FF0000',values:[0,40]}]}`;
  const bare = boot(`globalThis._t = lume.ui.shell.LineChart(${args});`);
  const filled = boot(`globalThis._t = lume.ui.shell.LineChart(` +
    `{width:100,height:60,axis:{ySteps:0,yLabels:false},` +
    `series:[{color:'#FF0000',values:[0,40],area:true}]});`);
  const stripes = s => batchSegments(s).filter(g => g.color === RED && g.x1 === g.x2 && g.y2 === 60);
  assert.equal(stripes(bare).length, 0);
  assert.ok(stripes(filled).length > 0, 'area emits vertical strokes');
  assert.ok(stripes(filled).every(g => g.width === 1), '1px strokes');
});

// 11. Hex, theme-key and bad colours resolve against the four-tone palette.
check('11 series colour wins; theme keys resolve; bad values use palette by index', () => {
  const s = boot(`globalThis._t = lume.ui.shell.LineChart({
    width:100,height:60,axis:{ySteps:0},series:[
      {label:'A',values:[1]},
      {label:'B',values:[2],color:'#0000FF'},
      {label:'C',values:[3],color:'danger'},
      {label:'D',values:[4],color:'#ZZZZZZ'}]});`);
  const t = buildTree(s.messages);
  const swatches = childrenOf(t, s.ctx._t, NODE_VIEW).filter(n => n.attrs[ATTR_WIDTH] === 8);
  assert.deepEqual(swatches.map(n => n.attrs[ATTR_BG_COLOR]), [ACCENT, BLUE, DANGER, TEXT_DIM]);
});

// 12. Empty and malformed input returns a legal empty View without throwing.
check('12 missing/invalid props and series return an empty View, no nodes or effect', () => {
  const s = boot(`
    globalThis._before = __allEffects.length;
    globalThis._a = lume.ui.shell.LineChart();
    globalThis._b = lume.ui.shell.LineChart(null);
    globalThis._c = lume.ui.shell.LineChart([]);
    globalThis._d = lume.ui.shell.LineChart({series:'nope'});
    globalThis._e = lume.ui.shell.LineChart({series:[]});
    globalThis._f = lume.ui.shell.LineChart({series:[null,3,'x']});
    globalThis._after = __allEffects.length;
  `);
  const t = buildTree(s.messages);
  ['_a', '_b', '_c', '_d', '_e', '_f'].forEach(k => {
    const n = t.nodes.get(s.ctx[k]);
    assert.ok(n && n.kind === NODE_VIEW, k + ' is a View');
    assert.equal(n.attrs[ATTR_HEIGHT], 0, k + ' has zero height');
  });
  assert.equal(t.live.filter(n => n.kind === NODE_CANVAS).length, 0, 'no Canvas');
  assert.equal(t.live.filter(n => n.kind === NODE_TEXT).length, 0, 'no Text');
  assert.equal(s.ctx._after - s.ctx._before, 0, 'no Canvas effect');
});

// 13. Validation failures name their field and throw the required RangeError.
check('13 more than 4 series, bad caps and inverted domains throw RangeError', () => {
  const many = JSON.stringify(Array.from({ length: 5 }, (_, i) => ({ values: [i] })));
  let msg = throwMessage(`try { lume.ui.shell.LineChart({series:${many}}); } catch (e) { globalThis._err = e.name + ': ' + e.message; }`);
  assert.match(String(msg), /^RangeError: /);
  assert.match(String(msg), /4 series/);

  msg = throwMessage(`try { lume.ui.shell.LineChart({series:[{values:[1,2,3,4,5]}],maxPoints:4}); } catch (e) { globalThis._err = e.name + ': ' + e.message; }`);
  assert.match(String(msg), /^RangeError: /);
  assert.match(String(msg), /at most 4 points/);

  msg = throwMessage(`try { lume.ui.shell.LineChart({maxPoints:65,series:[{values:[1]}]}); } catch (e) { globalThis._err = e.name + ': ' + e.message; }`);
  assert.match(String(msg), /^RangeError: lume: LineChart maxPoints must be 1\.\.64$/);

  msg = throwMessage(`try { lume.ui.shell.LineChart({axis:{min:10,max:5},series:[{values:[1]}]}); } catch (e) { globalThis._err = e.name + ': ' + e.message; }`);
  assert.equal(msg, 'RangeError: LineChart axis min must be less than max');
});

// 14. Width falls back parent -> screen -> 448 and honours an explicit value.
check('14 width resolution uses parent, then screen, then 448', () => {
  assert.equal(geo(`{series:[{values:[1]}]}`).width, 480, 'screen width');
  assert.equal(geo(`{width:360,series:[{values:[1]}]}`).width, 360);
  const noScreen = boot(`globalThis.__lumeScreen = undefined;
    globalThis._g = lume.ui.shell.lineChartGeometry({series:[{values:[1]}]});`);
  assert.equal(noScreen.ctx._g.width, 448, 'no measurable parent/screen');
  const withParent = boot(`
    var parent = View({style:{width:333}}, []);
    globalThis._g = lume.ui.shell.lineChartGeometry({parent:parent,series:[{values:[1]}]});`);
  assert.equal(withParent.ctx._g.width, 333, 'declared parent width');
});

// 15. maxPoints boundary: 64 accepted, 65 rejected, custom caps enforced.
check('15 maxPoints cap is 64 by default and rejects any longer series', () => {
  const values = JSON.stringify(Array.from({ length: 64 }, (_, i) => i));
  assert.equal(geo(`{series:[{values:${values}}]}`).slotCount, 64);
  assert.equal(geo(`{maxPoints:4,series:[{values:[1,2,3,4]}]}`).slotCount, 4);
  const overCap = values.slice(0, -1) + ',65]';
  const msg = throwMessage(`try { lume.ui.shell.LineChart({series:[{values:${overCap}}]}); } catch (e) { globalThis._err = e.name + ': ' + e.message; }`);
  assert.match(String(msg), /^RangeError: /);
  assert.match(String(msg), /at most 64 points/);
});

// 16. Dispose removes the whole subtree, is idempotent and releases the effect.
check('16 shell.dispose removes the full subtree, is idempotent and drops the effect', () => {
  const s = boot(`
    globalThis._before = __allEffects.length;
    globalThis._t = lume.ui.shell.LineChart({
      width:100,height:60,series:[{label:'A',values:[1,2]}]});
    lume.ui.shell.dispose(_t);
    lume.ui.shell.dispose(_t);
    globalThis._after = __allEffects.length;
  `);
  const removed = s.messages.filter(m => m[0] === 'remove').map(m => m[1]);
  const t = buildTree(s.messages);
  assert.equal(s.ctx._after, s.ctx._before, 'owned Canvas effect released on dispose');
  assert.equal(removed.length, new Set(removed).size, 'idempotent: root removed once');
  assert.ok(removed.indexOf(s.ctx._t) >= 0, 'root removed');
  assert.equal(t.isAlive(s.ctx._t), false, 'root no longer alive');
  for (const n of t.live) {
    assert.notEqual(n.parent, s.ctx._t, 'no child survives under the disposed root');
  }
});

// 17. Consumer app smoke + fallback.
check('17 line_chart_demo cycles 3 charts, toggles DOTS/WIDTH and handles missing LineChart', () => {
  const appSrc = fs.readFileSync('examples/line_chart_demo/app.js', 'utf8');
  assert.equal(/[^\x00-\x7F]/.test(appSrc), false, 'line_chart_demo must stay pure ASCII');
  const stripped = appSrc.replace(/^\s*import\s+['"][^'"]+['"];\s*$/m, '');
  const s = boot(stripped);
  const demo = s.ctx.lineChartDemo;
  assert.equal(demo.chartIdx(), 0);
  assert.equal(demo.dots(), false);
  assert.equal(demo.narrow(), false);
  assert.equal(demo.statusLine(), 'LOAD TREND | DOTS: OFF | W: 448');
  const firstId = demo.getCurrentId();
  assert.ok(firstId > 0);
  assert.equal(buildTree(s.messages).live.filter(n => n.kind === NODE_CANVAS).length, 1, 'one live Canvas');

  vm.runInContext('__lume_dispatchPress(lineChartDemo.cycleBtn);', s.ctx);
  assert.equal(demo.chartIdx(), 1);
  assert.equal(demo.statusLine(), 'ALL METRICS | DOTS: OFF | W: 448');
  assert.equal(buildTree(s.messages).isAlive(firstId), false, 'previous chart disposed on CYCLE');
  vm.runInContext('__lume_dispatchPress(lineChartDemo.dotsBtn);', s.ctx);
  assert.equal(demo.dots(), true);
  vm.runInContext('__lume_dispatchPress(lineChartDemo.widthBtn);', s.ctx);
  assert.equal(demo.narrow(), true);
  assert.equal(demo.statusLine(), 'ALL METRICS | DOTS: ON | W: 360');
  vm.runInContext('__lume_dispatchPress(lineChartDemo.cycleBtn);', s.ctx);
  assert.equal(demo.chartIdx(), 2);
  assert.equal(demo.statusLine(), 'SPARSE HEARTBEAT | DOTS: ON | W: 360');
  vm.runInContext('__lume_dispatchPress(lineChartDemo.cycleBtn);', s.ctx);
  assert.equal(demo.chartIdx(), 0);

  const logs = [];
  const fb = runApp(shell + '\ndelete lume.ui.shell.LineChart;\n' + stripped, {
    onLog: (...args) => logs.push(args.join(' '))
  });
  assert.ok(logs.some(l => l.indexOf('line chart n/a') >= 0), 'fallback logs line chart n/a');
  const fbTree = buildTree(fb.messages);
  assert.ok(fbTree.live.some(n => n.kind === NODE_TEXT && n.attrs[ATTR_TEXT] === 'line chart n/a'),
    'fallback renders line chart n/a text');
});

console.log('ALL ' + cases + ' r365_line_chart checks passed');
