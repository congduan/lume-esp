/* r375 host harness for lume.ui.shell.NumberInput:
 * controlled numeric stepper/input row built purely from View + Text nodes
 * (horizontal flex-row: left '-' button, flexGrow:1 center valueCol with
 * optional top label + main valueText + optional right dimmed unit, right '+'
 * button; width chain props.width > style.width > declared[parent].width >
 * __lumeScreen.w > 448; step > 0 finite else RangeError; min > max else
 * RangeError; clamping and modulo-normalized wrap; disabled and boundary-disabled
 * textDim buttons with 0 press handlers; decimals 0..3 toFixed with out-of-range
 * degradation; prefix/suffix/unit with suffix priority; custom format(v);
 * non-mutation of props; non-function onChange => 0 handlers; bad/missing props
 * => legal empty View; theme color literalization with 0 effects; idempotent
 * shell.dispose(root); zero Canvas, zero timers, zero effects, zero extra
 * onPause subscriptions, zero C/prelude changes).
 * Standalone CommonJS, no node --test.
 *
 *   node tests/r375_number_input.js
 *
 * Host logic and node-tree assertions only -- on-device AMOLED visuals,
 * 1px border fit, font metrics and CST9220 touch feel stay deferred to board
 * bring-up. */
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
const ATTR_FLEX_FLOW = 7;
const ATTR_FLEX_MAIN_ALIGN = 8;
const ATTR_FLEX_CROSS_ALIGN = 9;
const ATTR_RADIUS = 12;
const ATTR_BORDER_WIDTH = 13;
const ATTR_BORDER_COLOR = 14;
const ATTR_SCROLL_DIR = 20;
const ATTR_FLEX_GROW = 39;
const ATTR_TEXT_LONG_MODE = 54;
const ATTR_TEXT_FONT = 55;
const ATTR_TEXT_COLOR = 58;

const TEXT = 0xF2F7FB;
const TEXT_DIM = 0x9EB3C6;
const SURFACE = 0x132435;
const SURFACE_ALT = 0x1C3449;

let cases = 0;
function check(name, fn) {
  fn();
  cases++;
  console.log('PASS r375_number_input ' + name);
}

function boot(appJs, options) {
  return runApp(shell + '\n' + appJs, options);
}

function buildTree(messages) {
  const nodes = new Map();
  const removed = new Set();
  const pressSet = new Set();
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
    } else if (m[0] === 'press') {
      pressSet.add(m[1]);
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
  return { nodes, removed, pressSet, live, isAlive };
}

function directChildren(tree, parentId) {
  const p = tree.nodes.get(parentId);
  if (!p) return [];
  return p.children.map(id => tree.nodes.get(id)).filter(Boolean);
}

function subtreeNodes(tree, rootId) {
  const out = [];
  const stack = [rootId];
  while (stack.length) {
    const n = tree.nodes.get(stack.shift());
    if (!n) continue;
    out.push(n);
    stack.push(...n.children);
  }
  return out;
}

function inspectNumberInput(tree, rootId) {
  const root = tree.nodes.get(rootId);
  const kids = directChildren(tree, rootId);
  assert.equal(kids.length, 3, 'NumberInput root must have 3 direct children [-, valueCol, +]');
  const decBtn = kids[0];
  const valueCol = kids[1];
  const incBtn = kids[2];
  const decText = directChildren(tree, decBtn.id)[0] || null;
  const incText = directChildren(tree, incBtn.id)[0] || null;
  const colKids = directChildren(tree, valueCol.id);
  let labelNode = null;
  let valueRow = null;
  let valueNode = null;
  let unitNode = null;
  let valueSlot = null;
  if (colKids.length === 2) {
    labelNode = colKids[0];
    valueSlot = colKids[1];
  } else if (colKids.length === 1) {
    valueSlot = colKids[0];
  }
  if (valueSlot && valueSlot.kind === NODE_VIEW) {
    valueRow = valueSlot;
    const rowKids = directChildren(tree, valueRow.id);
    valueNode = rowKids[0] || null;
    unitNode = rowKids[1] || null;
  } else {
    valueNode = valueSlot;
  }
  return {
    root,
    decBtn,
    decText,
    valueCol,
    labelNode,
    valueRow,
    valueNode,
    unitNode,
    incBtn,
    incText
  };
}

// 1. Export existence, zero helper leakage, and zero-resource invariants.
check('1 exports shell.NumberInput with View root, no leaked helpers, 0 Canvas/timers/effects/onPause', () => {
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
    globalThis._fnType = typeof lume.ui.shell.NumberInput;
    globalThis._isEnum = Object.prototype.propertyIsEnumerable.call(lume.ui.shell, 'NumberInput');
    globalThis._keys = Object.keys(lume.ui.shell);
    globalThis._leaks = ['niCleanFloat', 'niClampToRange', 'niStepValue', 'clampToRange'].filter(function (k) {
      return k in lume.ui.shell;
    });
    globalThis._ni = lume.ui.shell.NumberInput({
      value: 5,
      min: 0,
      max: 10,
      label: 'COUNT',
      onChange: function () {}
    });
    globalThis._effectsAfter = __allEffects.length;
  `);
  assert.equal(s.ctx._err, undefined, 'unexpected error: ' + s.ctx._err);
  assert.equal(s.ctx._fnType, 'function');
  assert.equal(s.ctx._isEnum, true);
  assert.equal(s.ctx._keys.includes('NumberInput'), true);
  assert.deepEqual(Array.from(s.ctx._leaks), [], 'internal helpers must not leak onto shell');
  assert.equal(s.ctx._pauseAdds, 0, 'zero extra onPause subscriptions');
  assert.equal(s.ctx._timers, 0, 'zero timers');
  assert.equal(s.ctx._effectsAfter - s.ctx._effectsBefore, 0, 'zero owned effects');
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._ni);
  assert.equal(root.kind, NODE_VIEW);
  assert.equal(t.live.filter(n => n.kind === NODE_CANVAS).length, 0, 'zero Canvas nodes');
});

// 2. Defaults: step 1, buttonSize 40, decimals 0, fontSize 18, row layout, flexGrow:1, no label centered.
check('2 applies defaults (step 1, buttonSize 40, decimals 0, fontSize 18) and 3-segment flex-row layout', () => {
  const s = boot(`
    globalThis._got = [];
    globalThis._ni = lume.ui.shell.NumberInput({
      onChange: function (v) { _got.push(v); }
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const ni = inspectNumberInput(t, s.ctx._ni);

  assert.equal(ni.root.attrs[ATTR_FLEX_FLOW], 0, 'flexDirection: row');
  assert.equal(ni.root.attrs[ATTR_FLEX_CROSS_ALIGN], 2, 'alignItems: center');
  assert.equal(ni.root.attrs[ATTR_FLEX_MAIN_ALIGN], 3, 'justifyContent: space-between');
  assert.equal(ni.root.attrs[ATTR_BG_COLOR], SURFACE);
  assert.equal(ni.root.attrs[ATTR_BORDER_WIDTH], 1);
  assert.equal(ni.root.attrs[ATTR_BORDER_COLOR], TEXT_DIM);
  assert.equal(ni.root.attrs[ATTR_RADIUS], 8);
  assert.equal(ni.root.attrs[ATTR_SCROLL_DIR], 0);

  assert.equal(ni.decBtn.attrs[ATTR_WIDTH], 40, 'default buttonSize width 40');
  assert.equal(ni.decBtn.attrs[ATTR_HEIGHT], 40, 'default buttonSize height 40');
  assert.equal(ni.decText.attrs[ATTR_TEXT], '-');
  assert.equal(ni.decText.attrs[ATTR_TEXT_COLOR], TEXT);
  assert.equal(ni.incBtn.attrs[ATTR_WIDTH], 40);
  assert.equal(ni.incBtn.attrs[ATTR_HEIGHT], 40);
  assert.equal(ni.incText.attrs[ATTR_TEXT], '+');
  assert.equal(ni.incText.attrs[ATTR_TEXT_COLOR], TEXT);

  assert.equal(ni.valueCol.attrs[ATTR_FLEX_GROW], 1, 'valueCol flexGrow: 1');
  assert.equal(ni.valueCol.attrs[ATTR_FLEX_FLOW], 1, 'valueCol column');
  assert.equal(ni.valueCol.attrs[ATTR_FLEX_MAIN_ALIGN], 2, 'vertical center when no label');
  assert.equal(ni.labelNode, null, 'no label node when omitted');
  assert.equal(ni.unitNode, null, 'no unit node when omitted');
  assert.equal(ni.valueNode.attrs[ATTR_TEXT], '0', 'default value 0 with decimals 0');
  assert.equal(ni.valueNode.attrs[ATTR_TEXT_FONT], 18, 'default fontSize 18');
  assert.equal(ni.valueNode.attrs[ATTR_TEXT_COLOR], TEXT);

  vm.runInContext('__lume_dispatchPress(' + ni.incBtn.id + ');', s.ctx);
  vm.runInContext('__lume_dispatchPress(' + ni.decBtn.id + ');', s.ctx);
  assert.deepEqual(Array.from(s.ctx._got), [1, -1], 'default step 1 works both directions');
});

// 3. Width resolution chain: props.width > style.width > declared[parent].width > __lumeScreen.w > 448.
check('3 resolves width via props.width > style.width > declared[parent].width > __lumeScreen.w > 448', () => {
  const s = boot(`
    globalThis._p320 = View({ style: { width: 320, height: 120, borderRadius: 0 } });
    globalThis._wProp = lume.ui.shell.NumberInput({ parent: _p320, width: 260, style: { width: 300 }, value: 1 });
    globalThis._wStyle = lume.ui.shell.NumberInput({ parent: _p320, style: { width: 280 }, value: 1 });
    globalThis._wParent = lume.ui.shell.NumberInput({ parent: _p320, value: 1 });
    globalThis.__lumeScreen = { w: 466, h: 466 };
    globalThis._wScreen = lume.ui.shell.NumberInput({ value: 1 });
    globalThis.__lumeScreen = undefined;
    globalThis._wFallback = lume.ui.shell.NumberInput({ value: 1 });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  assert.equal(t.nodes.get(s.ctx._wProp).attrs[ATTR_WIDTH], 260, 'props.width wins over style and parent');
  assert.equal(t.nodes.get(s.ctx._wStyle).attrs[ATTR_WIDTH], 280, 'style.width wins over parent');
  assert.equal(t.nodes.get(s.ctx._wParent).attrs[ATTR_WIDTH], 320, 'declared[parent].width wins over screen');
  assert.equal(t.nodes.get(s.ctx._wScreen).attrs[ATTR_WIDTH], 466, '__lumeScreen.w wins over 448');
  assert.equal(t.nodes.get(s.ctx._wFallback).attrs[ATTR_WIDTH], 448, '448 final fallback');
});

// 4. Optional label above valueText with default 12px textDim longMode:dots and custom labelFontSize.
check('4 renders optional label above valueText in textDim 12px with longMode:dots and omits when empty', () => {
  const s = boot(`
    globalThis._withLabel = lume.ui.shell.NumberInput({
      value: 42,
      label: 'VOLUME',
      width: 300
    });
    globalThis._customLabel = lume.ui.shell.NumberInput({
      value: 7,
      label: 'BRIGHTNESS',
      labelFontSize: 14,
      fontSize: 22,
      width: 300
    });
    globalThis._emptyLabel = lume.ui.shell.NumberInput({
      value: 9,
      label: '',
      width: 300
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);

  const wl = inspectNumberInput(t, s.ctx._withLabel);
  assert.ok(wl.labelNode, 'label node present');
  assert.equal(wl.labelNode.attrs[ATTR_TEXT], 'VOLUME');
  assert.equal(wl.labelNode.attrs[ATTR_TEXT_FONT], 12, 'default label fontSize 12');
  assert.equal(wl.labelNode.attrs[ATTR_TEXT_COLOR], TEXT_DIM);
  assert.equal(wl.labelNode.attrs[ATTR_TEXT_LONG_MODE], 1, 'dots');
  assert.equal(wl.valueNode.attrs[ATTR_TEXT], '42');

  const cl = inspectNumberInput(t, s.ctx._customLabel);
  assert.equal(cl.labelNode.attrs[ATTR_TEXT_FONT], 14);
  assert.equal(cl.valueNode.attrs[ATTR_TEXT_FONT], 22);

  const el = inspectNumberInput(t, s.ctx._emptyLabel);
  assert.equal(el.labelNode, null, 'empty label creates no label node');
  assert.equal(el.valueNode.attrs[ATTR_TEXT], '9');
});

// 5. min/max clamping, non-finite value fallback (min ?? 0), and boundary button disable with 0 press handlers.
check('5 clamps to [min,max], falls back non-finite value to min??0 and disables boundary buttons with 0 handlers', () => {
  const s = boot(`
    globalThis._events = [];
    globalThis._atMin = lume.ui.shell.NumberInput({
      value: -20, min: -20, max: 60, step: 5,
      onChange: function (v) { _events.push(['min', v]); }
    });
    globalThis._atMax = lume.ui.shell.NumberInput({
      value: 60, min: -20, max: 60, step: 5,
      onChange: function (v) { _events.push(['max', v]); }
    });
    globalThis._nanMin = lume.ui.shell.NumberInput({
      value: NaN, min: 10, max: 20,
      onChange: function (v) { _events.push(['nanMin', v]); }
    });
    globalThis._infNoMin = lume.ui.shell.NumberInput({
      value: Infinity,
      onChange: function (v) { _events.push(['infNoMin', v]); }
    });
    globalThis._overMax = lume.ui.shell.NumberInput({
      value: 999, min: 0, max: 10,
      onChange: function (v) { _events.push(['overMax', v]); }
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);

  const atMin = inspectNumberInput(t, s.ctx._atMin);
  assert.equal(atMin.decText.attrs[ATTR_TEXT_COLOR], TEXT_DIM, '- dimmed at min');
  assert.equal(t.pressSet.has(atMin.decBtn.id), false, '- has 0 press handler at min');
  assert.equal(atMin.incText.attrs[ATTR_TEXT_COLOR], TEXT, '+ enabled at min');
  assert.equal(t.pressSet.has(atMin.incBtn.id), true, '+ has press handler at min');

  const atMax = inspectNumberInput(t, s.ctx._atMax);
  assert.equal(atMax.incText.attrs[ATTR_TEXT_COLOR], TEXT_DIM, '+ dimmed at max');
  assert.equal(t.pressSet.has(atMax.incBtn.id), false, '+ has 0 press handler at max');
  assert.equal(atMax.decText.attrs[ATTR_TEXT_COLOR], TEXT, '- enabled at max');
  assert.equal(t.pressSet.has(atMax.decBtn.id), true);

  const nanMin = inspectNumberInput(t, s.ctx._nanMin);
  assert.equal(nanMin.valueNode.attrs[ATTR_TEXT], '10', 'NaN falls back to min');
  assert.equal(t.pressSet.has(nanMin.decBtn.id), false, '- disabled at min fallback');

  const infNoMin = inspectNumberInput(t, s.ctx._infNoMin);
  assert.equal(infNoMin.valueNode.attrs[ATTR_TEXT], '0', 'Infinity without min falls back to 0');
  assert.equal(t.pressSet.has(infNoMin.decBtn.id), true, 'unbounded - enabled');
  assert.equal(t.pressSet.has(infNoMin.incBtn.id), true, 'unbounded + enabled');

  const overMax = inspectNumberInput(t, s.ctx._overMax);
  assert.equal(overMax.valueNode.attrs[ATTR_TEXT], '10', 'out-of-range value clamped to max');
  assert.equal(t.pressSet.has(overMax.incBtn.id), false, '+ disabled after clamping to max');

  vm.runInContext(
    '__lume_dispatchPress(' + atMin.decBtn.id + ');' +
    '__lume_dispatchPress(' + atMin.incBtn.id + ');' +
    '__lume_dispatchPress(' + atMax.incBtn.id + ');' +
    '__lume_dispatchPress(' + atMax.decBtn.id + ');',
    s.ctx
  );
  assert.deepEqual(JSON.parse(JSON.stringify(s.ctx._events)), [['min', -15], ['max', 55]]);
});

// 6. wrap:true wraps across min/max in both directions and normalizes step > range via modulo.
check('6 wrap:true wraps across boundaries both ways and modulo-normalizes oversized steps without looping', () => {
  const s = boot(`
    globalThis._out = [];
    globalThis._wMax = lume.ui.shell.NumberInput({
      value: 10, min: 0, max: 10, step: 1, wrap: true,
      onChange: function (v) { _out.push(['max+', v]); }
    });
    globalThis._wMin = lume.ui.shell.NumberInput({
      value: 0, min: 0, max: 10, step: 1, wrap: true,
      onChange: function (v) { _out.push(['min-', v]); }
    });
    globalThis._wOver = lume.ui.shell.NumberInput({
      value: 9, min: 0, max: 10, step: 3, wrap: true,
      onChange: function (v) { _out.push(['over+', v]); }
    });
    globalThis._wBig = lume.ui.shell.NumberInput({
      value: 3, min: 0, max: 10, step: 25, wrap: true,
      onChange: function (v) { _out.push(['big', v]); }
    });
    globalThis._wEq = lume.ui.shell.NumberInput({
      value: 5, min: 5, max: 5, step: 1, wrap: true,
      onChange: function (v) { _out.push(['eq', v]); }
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);

  const wMax = inspectNumberInput(t, s.ctx._wMax);
  const wMin = inspectNumberInput(t, s.ctx._wMin);
  const wOver = inspectNumberInput(t, s.ctx._wOver);
  const wBig = inspectNumberInput(t, s.ctx._wBig);
  const wEq = inspectNumberInput(t, s.ctx._wEq);

  assert.equal(t.pressSet.has(wMax.incBtn.id), true, 'wrap keeps + enabled at max');
  assert.equal(t.pressSet.has(wMin.decBtn.id), true, 'wrap keeps - enabled at min');
  assert.equal(t.pressSet.has(wEq.incBtn.id), false, 'min===max disables + even with wrap');
  assert.equal(t.pressSet.has(wEq.decBtn.id), false, 'min===max disables - even with wrap');

  vm.runInContext(
    '__lume_dispatchPress(' + wMax.incBtn.id + ');' +
    '__lume_dispatchPress(' + wMin.decBtn.id + ');' +
    '__lume_dispatchPress(' + wOver.incBtn.id + ');' +
    '__lume_dispatchPress(' + wBig.incBtn.id + ');' +
    '__lume_dispatchPress(' + wBig.decBtn.id + ');',
    s.ctx
  );
  assert.deepEqual(JSON.parse(JSON.stringify(s.ctx._out)), [
    ['max+', 0],
    ['min-', 10],
    ['over+', 2],
    ['big', 8],
    ['big', 8]
  ]);
});

// 7. RangeError on step <= 0 / non-finite and min > max.
check('7 throws RangeError on invalid step (<=0 or non-finite) and min > max', () => {
  const s = boot(`
    function catchKind(fn) {
      try { fn(); return 'OK'; }
      catch (e) { return e instanceof RangeError ? 'RangeError' : e.name; }
    }
    globalThis._rStep0 = catchKind(function () { lume.ui.shell.NumberInput({ step: 0 }); });
    globalThis._rStepNeg = catchKind(function () { lume.ui.shell.NumberInput({ step: -2 }); });
    globalThis._rStepNaN = catchKind(function () { lume.ui.shell.NumberInput({ step: NaN }); });
    globalThis._rStepInf = catchKind(function () { lume.ui.shell.NumberInput({ step: Infinity }); });
    globalThis._rStepStr = catchKind(function () { lume.ui.shell.NumberInput({ step: '1' }); });
    globalThis._rMinGtMax = catchKind(function () { lume.ui.shell.NumberInput({ min: 10, max: 5 }); });
    globalThis._rMinEqMax = catchKind(function () { lume.ui.shell.NumberInput({ min: 5, max: 5, value: 5 }); });
  `);
  assert.equal(s.ctx._err, undefined);
  assert.equal(s.ctx._rStep0, 'RangeError');
  assert.equal(s.ctx._rStepNeg, 'RangeError');
  assert.equal(s.ctx._rStepNaN, 'RangeError');
  assert.equal(s.ctx._rStepInf, 'RangeError');
  assert.equal(s.ctx._rStepStr, 'RangeError');
  assert.equal(s.ctx._rMinGtMax, 'RangeError');
  assert.equal(s.ctx._rMinEqMax, 'OK', 'min === max is legal');
});

// 8. decimals 0..3 with toFixed, out-of-range degradation, and -0 normalization.
check('8 formats decimals 0..3 via toFixed, clamps out-of-range decimals and normalizes -0', () => {
  const s = boot(`
    globalThis._d0 = lume.ui.shell.NumberInput({ value: 12.3456, decimals: 0 });
    globalThis._d1 = lume.ui.shell.NumberInput({ value: 12.3456, decimals: 1 });
    globalThis._d2 = lume.ui.shell.NumberInput({ value: 12.3456, decimals: 2 });
    globalThis._d3 = lume.ui.shell.NumberInput({ value: 12.3456, decimals: 3 });
    globalThis._dLow = lume.ui.shell.NumberInput({ value: 12.3456, decimals: -4 });
    globalThis._dHigh = lume.ui.shell.NumberInput({ value: 12.3456, decimals: 9 });
    globalThis._dFrac = lume.ui.shell.NumberInput({ value: 12.3456, decimals: 1.9 });
    globalThis._dBad = lume.ui.shell.NumberInput({ value: 12.3456, decimals: 'two' });
    globalThis._negZero = lume.ui.shell.NumberInput({ value: -0, decimals: 1 });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  assert.equal(inspectNumberInput(t, s.ctx._d0).valueNode.attrs[ATTR_TEXT], '12');
  assert.equal(inspectNumberInput(t, s.ctx._d1).valueNode.attrs[ATTR_TEXT], '12.3');
  assert.equal(inspectNumberInput(t, s.ctx._d2).valueNode.attrs[ATTR_TEXT], '12.35');
  assert.equal(inspectNumberInput(t, s.ctx._d3).valueNode.attrs[ATTR_TEXT], '12.346');
  assert.equal(inspectNumberInput(t, s.ctx._dLow).valueNode.attrs[ATTR_TEXT], '12', '<0 clamped to 0');
  assert.equal(inspectNumberInput(t, s.ctx._dHigh).valueNode.attrs[ATTR_TEXT], '12.346', '>3 clamped to 3');
  assert.equal(inspectNumberInput(t, s.ctx._dFrac).valueNode.attrs[ATTR_TEXT], '12.3', 'fractional floored to 1');
  assert.equal(inspectNumberInput(t, s.ctx._dBad).valueNode.attrs[ATTR_TEXT], '12', 'invalid falls back to 0');
  assert.equal(inspectNumberInput(t, s.ctx._negZero).valueNode.attrs[ATTR_TEXT], '0.0', '-0 normalized');
});

// 9. prefix / suffix / unit combinations, suffix priority over unit, and unit fontSize floor.
check('9 handles prefix/suffix/unit with suffix priority over unit and unit fontSize = max(11, fontSize - 4)', () => {
  const s = boot(`
    globalThis._pfx = lume.ui.shell.NumberInput({ value: 19.5, decimals: 1, prefix: '$' });
    globalThis._unitOnly = lume.ui.shell.NumberInput({ value: 24, unit: 'C', fontSize: 18 });
    globalThis._unitFloor = lume.ui.shell.NumberInput({ value: 5, unit: 'ms', fontSize: 12 });
    globalThis._sfxWins = lume.ui.shell.NumberInput({ value: 75, prefix: '~', suffix: '%', unit: 'pct' });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);

  const pfx = inspectNumberInput(t, s.ctx._pfx);
  assert.equal(pfx.valueNode.attrs[ATTR_TEXT], '$19.5');
  assert.equal(pfx.unitNode, null);

  const uo = inspectNumberInput(t, s.ctx._unitOnly);
  assert.equal(uo.valueNode.attrs[ATTR_TEXT], '24');
  assert.ok(uo.unitNode, 'unit Text created when suffix absent');
  assert.equal(uo.unitNode.attrs[ATTR_TEXT], 'C');
  assert.equal(uo.unitNode.attrs[ATTR_TEXT_COLOR], TEXT_DIM);
  assert.equal(uo.unitNode.attrs[ATTR_TEXT_FONT], 14, '18 - 4 = 14');
  assert.equal(uo.unitNode.attrs[ATTR_TEXT_LONG_MODE], 1, 'dots');

  const uf = inspectNumberInput(t, s.ctx._unitFloor);
  assert.equal(uf.unitNode.attrs[ATTR_TEXT_FONT], 11, 'max(11, 12 - 4) = 11 floor');

  const sw = inspectNumberInput(t, s.ctx._sfxWins);
  assert.equal(sw.valueNode.attrs[ATTR_TEXT], '~75%', 'prefix + value + suffix');
  assert.equal(sw.unitNode, null, 'suffix takes priority over unit');
});

// 10. Custom format(v) callback.
check('10 uses custom format(v) callback for display text', () => {
  const s = boot(`
    globalThis._fmt = lume.ui.shell.NumberInput({
      value: 3,
      min: 1,
      max: 99,
      format: function (v) { return 'QTY: ' + Math.round(v); }
    });
    globalThis._fmtPfx = lume.ui.shell.NumberInput({
      value: 5,
      prefix: '[',
      suffix: ']',
      format: function (v) { return '0' + v; }
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  assert.equal(inspectNumberInput(t, s.ctx._fmt).valueNode.attrs[ATTR_TEXT], 'QTY: 3');
  assert.equal(inspectNumberInput(t, s.ctx._fmtPfx).valueNode.attrs[ATTR_TEXT], '[05]');
});

// 11. disabled:true dims both buttons and attaches zero press handlers.
check('11 disabled:true dims both buttons to textDim and attaches 0 press handlers', () => {
  const s = boot(`
    globalThis._hits = 0;
    globalThis._ni = lume.ui.shell.NumberInput({
      value: 5,
      min: 0,
      max: 10,
      disabled: true,
      onChange: function () { _hits++; }
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const ni = inspectNumberInput(t, s.ctx._ni);
  assert.equal(ni.decText.attrs[ATTR_TEXT_COLOR], TEXT_DIM);
  assert.equal(ni.incText.attrs[ATTR_TEXT_COLOR], TEXT_DIM);
  for (const n of subtreeNodes(t, s.ctx._ni)) {
    assert.equal(t.pressSet.has(n.id), false, 'disabled subtree has 0 press handlers');
  }
  vm.runInContext(
    '__lume_dispatchPress(' + ni.decBtn.id + ');__lume_dispatchPress(' + ni.incBtn.id + ');',
    s.ctx
  );
  assert.equal(s.ctx._hits, 0);
});

// 12. onChange receives exact clamped/float-clean nextValue and never mutates caller props.
check('12 delivers exact clamped/float-clean nextValue to onChange without mutating caller props', () => {
  const s = boot(`
    globalThis._seen = [];
    globalThis._propsA = Object.freeze({
      value: 9.5, min: 0, max: 10, step: 1,
      onChange: function (v) { _seen.push(['clampHigh', v]); }
    });
    globalThis._propsB = Object.freeze({
      value: 0.2, min: 0, max: 10, step: 0.1, decimals: 1,
      onChange: function (v) { _seen.push(['floatClean', v]); }
    });
    globalThis._propsC = Object.freeze({
      value: 0.4, min: 0, max: 10, step: 1,
      onChange: function (v) { _seen.push(['clampLow', v]); }
    });
    globalThis._a = lume.ui.shell.NumberInput(_propsA);
    globalThis._b = lume.ui.shell.NumberInput(_propsB);
    globalThis._c = lume.ui.shell.NumberInput(_propsC);
  `);
  assert.equal(s.ctx._err, undefined, 'frozen props must not throw: ' + s.ctx._err);
  const t = buildTree(s.messages);
  const a = inspectNumberInput(t, s.ctx._a);
  const b = inspectNumberInput(t, s.ctx._b);
  const c = inspectNumberInput(t, s.ctx._c);

  vm.runInContext(
    '__lume_dispatchPress(' + a.incBtn.id + ');' +
    '__lume_dispatchPress(' + b.incBtn.id + ');' +
    '__lume_dispatchPress(' + b.decBtn.id + ');' +
    '__lume_dispatchPress(' + c.decBtn.id + ');',
    s.ctx
  );
  assert.deepEqual(JSON.parse(JSON.stringify(s.ctx._seen)), [
    ['clampHigh', 10],
    ['floatClean', 0.3],
    ['floatClean', 0.1],
    ['clampLow', 0]
  ]);
  assert.equal(s.ctx._propsA.value, 9.5, 'caller props.value untouched');
  assert.equal(s.ctx._propsB.value, 0.2, 'caller props.value untouched');
});

// 13. Non-function onChange renders buttons but attaches 0 press handlers.
check('13 missing or non-function onChange renders buttons with 0 press handlers', () => {
  const s = boot(`
    globalThis._noCb = lume.ui.shell.NumberInput({ value: 5, min: 0, max: 10 });
    globalThis._badCb = lume.ui.shell.NumberInput({ value: 5, min: 0, max: 10, onChange: 'nope' });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  for (const id of [s.ctx._noCb, s.ctx._badCb]) {
    const ni = inspectNumberInput(t, id);
    assert.equal(ni.decText.attrs[ATTR_TEXT], '-');
    assert.equal(ni.incText.attrs[ATTR_TEXT], '+');
    for (const n of subtreeNodes(t, id)) {
      assert.equal(t.pressSet.has(n.id), false, '0 press handlers without valid onChange');
    }
  }
});

// 14. Missing / non-object / array props return legal empty View without throwing.
check('14 missing or non-object props return legal empty View without throwing', () => {
  const s = boot(`
    globalThis._e0 = lume.ui.shell.NumberInput();
    globalThis._e1 = lume.ui.shell.NumberInput(null);
    globalThis._e2 = lume.ui.shell.NumberInput(42);
    globalThis._e3 = lume.ui.shell.NumberInput('bad');
    globalThis._e4 = lume.ui.shell.NumberInput([]);
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  for (const id of [s.ctx._e0, s.ctx._e1, s.ctx._e2, s.ctx._e3, s.ctx._e4]) {
    const n = t.nodes.get(id);
    assert.equal(n.kind, NODE_VIEW);
    assert.equal(n.attrs[ATTR_WIDTH], 0);
    assert.equal(n.attrs[ATTR_HEIGHT], 0);
    assert.equal(n.attrs[ATTR_RADIUS], 0);
    assert.equal(n.attrs[ATTR_SCROLL_DIR], 0);
    assert.equal(n.children.length, 0);
    assert.equal(t.pressSet.has(id), false);
  }
});

// 15. Theme literalization (style.background / style.borderColor -> #RRGGBB, 0 effects), scroll:none, explicit borderRadius, longMode:dots, buttonSize 52.
check('15 literalizes theme colors with 0 effects, sets scroll:none, explicit borderRadius and longMode:dots', () => {
  const s = boot(`
    lume.theme.set({
      colors: {
        bg: '#101010', primary: '#101010', surface: '#202830', surfaceAlt: '#303840',
        text: '#FAFAFA', textDim: '#8899AA', accent: '#22CC88', danger: '#EE4455', success: '#22CC88'
      },
      radius: 12,
      fontScale: 1
    });
    globalThis._effBefore = __allEffects.length;
    globalThis._ni = lume.ui.shell.NumberInput({
      value: 15,
      label: 'CUSTOM',
      unit: 'dB',
      buttonSize: 52,
      width: 340,
      style: {
        background: 'surfaceAlt',
        borderColor: 'accent',
        borderRadius: 10,
        flexDirection: 'column',
        alignItems: 'start',
        justifyContent: 'start'
      },
      onChange: function () {}
    });
    globalThis._effAfter = __allEffects.length;
  `);
  assert.equal(s.ctx._err, undefined);
  assert.equal(s.ctx._effAfter - s.ctx._effBefore, 0, '0 owned effects from literalized style');
  const t = buildTree(s.messages);
  const ni = inspectNumberInput(t, s.ctx._ni);
  assert.equal(ni.root.attrs[ATTR_BG_COLOR], 0x303840, 'surfaceAlt resolved to hex literal');
  assert.equal(ni.root.attrs[ATTR_BORDER_COLOR], 0x22CC88, 'accent resolved to hex literal');
  assert.equal(ni.root.attrs[ATTR_RADIUS], 10, 'borderRadius override respected');
  assert.equal(ni.root.attrs[ATTR_FLEX_FLOW], 0, 'row layout preserved against override');
  assert.equal(ni.root.attrs[ATTR_FLEX_CROSS_ALIGN], 2, 'alignItems:center preserved');
  assert.equal(ni.root.attrs[ATTR_FLEX_MAIN_ALIGN], 3, 'justifyContent:space-between preserved');
  assert.equal(ni.decBtn.attrs[ATTR_WIDTH], 52, 'custom buttonSize 52');
  assert.equal(ni.decBtn.attrs[ATTR_HEIGHT], 52);
  assert.equal(ni.incBtn.attrs[ATTR_WIDTH], 52);
  assert.equal(ni.incBtn.attrs[ATTR_HEIGHT], 52);

  for (const n of subtreeNodes(t, s.ctx._ni)) {
    assert.equal(n.attrs[ATTR_SCROLL_DIR], 0, 'scroll:none on node ' + n.id);
    if (n.kind === NODE_VIEW) {
      assert.equal(typeof n.attrs[ATTR_RADIUS], 'number', 'explicit borderRadius on View ' + n.id);
    }
    if (n.kind === NODE_TEXT) {
      assert.equal(n.attrs[ATTR_TEXT_LONG_MODE], 1, 'longMode:dots on Text ' + n.id);
    }
  }
});

// 16. shell.dispose(root) removes full subtree, blocks post-dispose presses, and is idempotent.
check('16 shell.dispose(root) cleans subtree, blocks post-dispose presses and is idempotent', () => {
  const s = boot(`
    globalThis._hits = 0;
    globalThis._ni = lume.ui.shell.NumberInput({
      value: 5,
      min: 0,
      max: 10,
      label: 'DISP',
      unit: 'kg',
      onChange: function () { _hits++; }
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t1 = buildTree(s.messages);
  const ni = inspectNumberInput(t1, s.ctx._ni);
  const ids = subtreeNodes(t1, s.ctx._ni).map(n => n.id);
  assert.ok(ids.length >= 6);

  vm.runInContext('__lume_dispatchPress(' + ni.incBtn.id + ');', s.ctx);
  assert.equal(s.ctx._hits, 1);

  vm.runInContext('lume.ui.shell.dispose(_ni);', s.ctx);
  const countAfterFirst = s.messages.length;
  vm.runInContext('lume.ui.shell.dispose(_ni);', s.ctx);
  assert.equal(s.messages.length, countAfterFirst, 'second dispose is a no-op');

  const t2 = buildTree(s.messages);
  for (const id of ids) {
    assert.equal(t2.isAlive(id), false, 'node ' + id + ' removed on dispose');
  }
  vm.runInContext(
    '__lume_dispatchPress(' + ni.incBtn.id + ');__lume_dispatchPress(' + ni.decBtn.id + ');',
    s.ctx
  );
  assert.equal(s.ctx._hits, 1, 'post-dispose press blocked');
});

// 17. Consumer demo smoke: QTY / PRICE / TEMP cycle, stepping, MIN disabled, SIZE 52<->40, RESET.
check('17 number_input_demo steps QTY/PRICE/TEMP, disables TEMP MIN, toggles SIZE 52<->40 and resets', () => {
  const demoSrc = fs.readFileSync('examples/number_input_demo/app.js', 'utf8')
    .replace(/^\s*import\s+['"][^'"]+['"];\s*$/m, '');
  const s = boot(
    'globalThis._logs = []; globalThis.console = { log: function (m) { _logs.push(String(m)); } };\n' +
    demoSrc,
    { screen: { w: 480, h: 480 } }
  );
  assert.equal(s.ctx._err, undefined, 'demo error: ' + s.ctx._err);
  assert.equal(s.ctx.numberInputDemo.statusLine(), 'val: QTY: 3');
  assert.equal(s.ctx.numberInputDemo.btnSize(), 52);

  // Step QTY +1 -> QTY: 4
  let t = buildTree(s.messages);
  let ni = inspectNumberInput(t, s.ctx.numberInputDemo.getCurrentId());
  assert.equal(ni.valueNode.attrs[ATTR_TEXT], 'QTY: 3');
  assert.equal(ni.incBtn.attrs[ATTR_WIDTH], 52);
  vm.runInContext('__lume_dispatchPress(' + ni.incBtn.id + ');', s.ctx);
  assert.equal(s.ctx.numberInputDemo.currentVal(), 4);
  assert.equal(s.ctx.numberInputDemo.statusLine(), 'val: QTY: 4');
  assert.equal(s.ctx._logs.includes('NUMBERINPUT QTY: 4'), true);

  // RESET restores QTY to 3
  vm.runInContext('__lume_dispatchPress(numberInputDemo.resetBtn);', s.ctx);
  assert.equal(s.ctx.numberInputDemo.currentVal(), 3);
  assert.equal(s.ctx.numberInputDemo.statusLine(), 'val: QTY: 3');

  // Toggle SIZE 52 -> 40 -> 52
  vm.runInContext('__lume_dispatchPress(numberInputDemo.sizeBtn);', s.ctx);
  assert.equal(s.ctx.numberInputDemo.btnSize(), 40);
  t = buildTree(s.messages);
  ni = inspectNumberInput(t, s.ctx.numberInputDemo.getCurrentId());
  assert.equal(ni.decBtn.attrs[ATTR_WIDTH], 40);
  vm.runInContext('__lume_dispatchPress(numberInputDemo.sizeBtn);', s.ctx);
  assert.equal(s.ctx.numberInputDemo.btnSize(), 52);

  // CYCLE to PRICE ($19.5), step +0.1 -> $19.6
  vm.runInContext('__lume_dispatchPress(numberInputDemo.cycleBtn);', s.ctx);
  assert.equal(s.ctx.numberInputDemo.sceneIdx(), 1);
  t = buildTree(s.messages);
  ni = inspectNumberInput(t, s.ctx.numberInputDemo.getCurrentId());
  assert.equal(ni.valueNode.attrs[ATTR_TEXT], '$19.5');
  vm.runInContext('__lume_dispatchPress(' + ni.incBtn.id + ');', s.ctx);
  assert.equal(s.ctx.numberInputDemo.currentVal(), 19.6);
  assert.equal(s.ctx.numberInputDemo.statusLine(), 'val: $19.6');
  assert.equal(s.ctx._logs.includes('NUMBERINPUT $19.6'), true);

  // CYCLE to TEMP (-20 C), verify MIN '-' disabled (0 press handler) and '+' steps to -15 C
  vm.runInContext('__lume_dispatchPress(numberInputDemo.cycleBtn);', s.ctx);
  assert.equal(s.ctx.numberInputDemo.sceneIdx(), 2);
  t = buildTree(s.messages);
  ni = inspectNumberInput(t, s.ctx.numberInputDemo.getCurrentId());
  assert.equal(ni.valueNode.attrs[ATTR_TEXT], '-20');
  assert.equal(ni.unitNode.attrs[ATTR_TEXT], 'C');
  assert.equal(ni.decText.attrs[ATTR_TEXT_COLOR], TEXT_DIM, 'TEMP MIN - dimmed');
  assert.equal(t.pressSet.has(ni.decBtn.id), false, 'TEMP MIN - has 0 press handler');
  vm.runInContext('__lume_dispatchPress(' + ni.incBtn.id + ');', s.ctx);
  assert.equal(s.ctx.numberInputDemo.currentVal(), -15);
  assert.equal(s.ctx.numberInputDemo.statusLine(), 'val: -15 C');
  assert.equal(s.ctx._logs.includes('NUMBERINPUT -15 C'), true);
});

// 18. Consumer demo fallback when shell.NumberInput is absent.
check('18 number_input_demo renders and logs numberinput n/a without throwing when shell.NumberInput is absent', () => {
  const demoSrc = fs.readFileSync('examples/number_input_demo/app.js', 'utf8')
    .replace(/^\s*import\s+['"][^'"]+['"];\s*$/m, '');
  const s = boot(
    'globalThis._logs = []; globalThis._consoleLogs = [];' +
    'lume.log = function (m) { _logs.push(String(m)); };' +
    'globalThis.console = { log: function (m) { _consoleLogs.push(String(m)); } };\n' +
    'delete lume.ui.shell.NumberInput;\n' +
    demoSrc,
    { screen: { w: 480, h: 480 } }
  );
  assert.equal(s.ctx._err, undefined, 'fallback must not throw: ' + s.ctx._err);
  assert.equal(s.ctx.numberInputDemo.statusLine(), 'numberinput n/a');
  assert.equal(Array.from(s.ctx._consoleLogs).includes('numberinput n/a'), true);
  assert.equal(Array.from(s.ctx._logs).includes('numberinput n/a'), true);
  const t = buildTree(s.messages);
  const texts = t.live.filter(n => n.kind === NODE_TEXT).map(n => n.attrs[ATTR_TEXT]);
  assert.equal(texts.includes('numberinput n/a'), true);
});

console.log('PASS r375_number_input ' + cases + '/' + cases + ' cases');
