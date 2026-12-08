/* r374 host harness for lume.ui.shell.Menu:
 * dropdown / context menu panel built purely from View + Text nodes
 * (vertical flex-column layout, alignItems:stretch, surface background,
 * borderRadius:8 default, 1px textDim border, width clamped to
 * [120, containerWidth] with default 220, rowHeight clamped to [32, 64]
 * with default 40, optional 28px non-interactive title row, optional 1px
 * textDim dividerBefore ignored on first valid item, left label + optional
 * right hint capped at 16 chars with longMode:dots and omitted when absent,
 * highlight surfaceAlt + accent with 0 press handler, disabled textDim with
 * 0 press handler, onSelect(item, originalIndex), RangeError above 10 items,
 * zero Canvas, zero timers, zero effects, zero extra onPause subscriptions,
 * zero C/prelude changes).
 * Standalone CommonJS, no node --test.
 *
 *   node tests/r374_menu.js
 *
 * Host logic and node-tree assertions only -- on-device AMOLED visuals and
 * CST9220 touch feel stay deferred to board bring-up. */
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
const ATTR_FLEX_CROSS_ALIGN = 9;
const ATTR_GAP = 11;
const ATTR_RADIUS = 12;
const ATTR_BORDER_WIDTH = 13;
const ATTR_BORDER_COLOR = 14;
const ATTR_WIDTH_PCT = 16;
const ATTR_X = 18;
const ATTR_Y = 19;
const ATTR_SCROLL_DIR = 20;
const ATTR_TEXT_ALIGN = 53;
const ATTR_TEXT_LONG_MODE = 54;
const ATTR_TEXT_FONT = 55;
const ATTR_TEXT_COLOR = 58;

const TEXT = 0xF2F7FB;
const TEXT_DIM = 0x9EB3C6;
const ACCENT = 0x40D8B0;
const SURFACE = 0x132435;
const SURFACE_ALT = 0x1C3449;

let cases = 0;
function check(name, fn) {
  fn();
  cases++;
  console.log('PASS r374_menu ' + name);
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

function inspectMenu(tree, rootId) {
  const kids = directChildren(tree, rootId);
  let titleRow = null;
  const rows = [];
  const dividers = [];
  for (let i = 0; i < kids.length; i++) {
    const k = kids[i];
    const sub = directChildren(tree, k.id);
    if (k.kind === NODE_VIEW && k.attrs[ATTR_HEIGHT] === 1 && sub.length === 0) {
      dividers.push({ view: k, childIndex: i });
    } else if (i === 0 && k.kind === NODE_VIEW && k.attrs[ATTR_HEIGHT] === 28 && sub.length === 1) {
      titleRow = { view: k, text: sub[0], childIndex: i };
    } else if (k.kind === NODE_VIEW) {
      rows.push({
        view: k,
        texts: sub,
        label: sub[0] || null,
        hint: sub[1] || null,
        childIndex: i
      });
    }
  }
  return { kids, titleRow, rows, dividers };
}

// 1. Export and zero-resource invariants.
check('1 exports shell.Menu with View root, 0 Canvas, 0 timers, 0 effects and 0 extra onPause', () => {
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
    globalThis._fnType = typeof lume.ui.shell.Menu;
    globalThis._isEnum = Object.prototype.propertyIsEnumerable.call(lume.ui.shell, 'Menu');
    globalThis._menu = lume.ui.shell.Menu({
      title: 'ACTIONS',
      items: [
        { key: 'new', label: 'New', hint: 'Ctrl+N' },
        { key: 'open', label: 'Open', hint: 'Ctrl+O', dividerBefore: true }
      ],
      onSelect: function () {}
    });
    globalThis._effectsAfter = __allEffects.length;
  `);
  assert.equal(s.ctx._err, undefined, 'unexpected error: ' + s.ctx._err);
  assert.equal(s.ctx._fnType, 'function');
  assert.equal(s.ctx._isEnum, true);
  assert.equal(s.ctx._pauseAdds, 0, 'zero extra onPause subscriptions');
  assert.equal(s.ctx._timers, 0, 'zero timers');
  assert.equal(s.ctx._effectsAfter - s.ctx._effectsBefore, 0, 'zero owned effects');
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._menu);
  assert.equal(root.kind, NODE_VIEW);
  assert.equal(t.live.filter(n => n.kind === NODE_CANVAS).length, 0, 'zero Canvas nodes');
});

// 2. Vertical flex-column layout, alignItems:stretch, surface bg, borderRadius:8, 1px textDim border, defaults.
check('2 lays out flexDirection:column, alignItems:stretch, surface bg, borderRadius:8, 1px textDim border and defaults', () => {
  const s = boot(`
    globalThis._menu = lume.ui.shell.Menu({
      items: [
        { label: 'Cut' },
        { label: 'Copy' },
        { label: 'Paste' }
      ]
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._menu);
  assert.equal(root.attrs[ATTR_WIDTH], 220, 'default width 220');
  assert.equal(root.attrs[ATTR_FLEX_FLOW], 1, 'flexDirection: column');
  assert.equal(root.attrs[ATTR_FLEX_CROSS_ALIGN], 3, 'alignItems: stretch');
  assert.equal(root.attrs[ATTR_BG_COLOR], SURFACE);
  assert.equal(root.attrs[ATTR_RADIUS], 8, 'default borderRadius 8');
  assert.equal(root.attrs[ATTR_BORDER_WIDTH], 1, '1px border');
  assert.equal(root.attrs[ATTR_BORDER_COLOR], TEXT_DIM);
  assert.equal(root.attrs[ATTR_SCROLL_DIR], 0, 'scroll: none');

  const m = inspectMenu(t, root.id);
  assert.equal(m.titleRow, null);
  assert.equal(m.dividers.length, 0);
  assert.equal(m.rows.length, 3);
  for (const r of m.rows) {
    assert.equal(r.view.attrs[ATTR_HEIGHT], 40, 'default rowHeight 40');
    assert.equal(r.view.attrs[ATTR_BG_COLOR], SURFACE);
    assert.equal(r.label.attrs[ATTR_TEXT_FONT], 14, 'default fontSize 14');
    assert.equal(r.label.attrs[ATTR_TEXT_COLOR], TEXT);
    assert.equal(r.label.attrs[ATTR_TEXT_LONG_MODE], 1, 'dots');
    assert.equal(r.label.attrs[ATTR_TEXT_ALIGN], 0, 'left');
    assert.equal(r.hint, null, 'no hint node created when hint omitted');
  }
});

// 3. Width resolution chain and clamping [120, containerWidth].
check('3 resolves width via props.width > style.width > default 220 clamped to [120, containerWidth]', () => {
  const s = boot(`
    var items = [{ label: 'One' }, { label: 'Two' }];
    globalThis._p300 = View({ style: { width: 300, height: 200, borderRadius: 0 } });
    globalThis._p180 = View({ style: { width: 180, height: 200, borderRadius: 0 } });
    globalThis._mLow = lume.ui.shell.Menu({ parent: _p300, width: 60, items: items });
    globalThis._mHighParent = lume.ui.shell.Menu({ parent: _p300, width: 420, items: items });
    globalThis._mNarrowDef = lume.ui.shell.Menu({ parent: _p180, items: items });
    globalThis._mStyleW = lume.ui.shell.Menu({ parent: _p300, style: { width: 260 }, items: items });
    globalThis._mPropWins = lume.ui.shell.Menu({ parent: _p300, width: 240, style: { width: 280 }, items: items });
    globalThis.__lumeScreen = { w: 466, h: 466 };
    globalThis._mHighScreen = lume.ui.shell.Menu({ width: 600, items: items });
    globalThis.__lumeScreen = undefined;
    globalThis._mHighFallback = lume.ui.shell.Menu({ width: 600, items: items });
    globalThis._mDefault = lume.ui.shell.Menu({ items: items });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  assert.equal(t.nodes.get(s.ctx._mLow).attrs[ATTR_WIDTH], 120, 'clamped to min 120');
  assert.equal(t.nodes.get(s.ctx._mHighParent).attrs[ATTR_WIDTH], 300, 'clamped to parent width 300');
  assert.equal(t.nodes.get(s.ctx._mNarrowDef).attrs[ATTR_WIDTH], 180, 'default 220 clamped to narrow parent 180');
  assert.equal(t.nodes.get(s.ctx._mStyleW).attrs[ATTR_WIDTH], 260, 'style.width respected');
  assert.equal(t.nodes.get(s.ctx._mPropWins).attrs[ATTR_WIDTH], 240, 'props.width overrides style.width');
  assert.equal(t.nodes.get(s.ctx._mHighScreen).attrs[ATTR_WIDTH], 466, 'clamped to __lumeScreen.w');
  assert.equal(t.nodes.get(s.ctx._mHighFallback).attrs[ATTR_WIDTH], 448, 'clamped to 448 fallback');
  assert.equal(t.nodes.get(s.ctx._mDefault).attrs[ATTR_WIDTH], 220, 'natural width 220');
});

// 4. rowHeight clamping [32, 64] and custom fontSize / hintFontSize.
check('4 clamps rowHeight to [32, 64] and computes hint fontSize = max(11, fontSize - 2)', () => {
  const s = boot(`
    var items = [{ label: 'Save', hint: 'Ctrl+S' }];
    globalThis._rhLow = lume.ui.shell.Menu({ rowHeight: 16, items: items });
    globalThis._rhMid = lume.ui.shell.Menu({ rowHeight: 48, fontSize: 16, items: items });
    globalThis._rhHigh = lume.ui.shell.Menu({ rowHeight: 99, items: items });
    globalThis._rhBad = lume.ui.shell.Menu({ rowHeight: 'bad', fontSize: 12, items: items });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  assert.equal(inspectMenu(t, s.ctx._rhLow).rows[0].view.attrs[ATTR_HEIGHT], 32);
  const midRow = inspectMenu(t, s.ctx._rhMid).rows[0];
  assert.equal(midRow.view.attrs[ATTR_HEIGHT], 48);
  assert.equal(midRow.label.attrs[ATTR_TEXT_FONT], 16);
  assert.equal(midRow.hint.attrs[ATTR_TEXT_FONT], 14, '16 - 2 = 14');
  assert.equal(inspectMenu(t, s.ctx._rhHigh).rows[0].view.attrs[ATTR_HEIGHT], 64);
  const badRow = inspectMenu(t, s.ctx._rhBad).rows[0];
  assert.equal(badRow.view.attrs[ATTR_HEIGHT], 40, 'fallback rowHeight 40');
  assert.equal(badRow.label.attrs[ATTR_TEXT_FONT], 12);
  assert.equal(badRow.hint.attrs[ATTR_TEXT_FONT], 11, 'hint floor 11');
});

// 5. Optional title row: top position, 28px height, textDim, longMode:dots, 0 press handler.
check('5 renders optional 28px non-interactive textDim title row above items and omits when empty', () => {
  const s = boot(`
    globalThis._withTitle = lume.ui.shell.Menu({
      title: 'FILE MENU',
      items: [{ label: 'New' }, { label: 'Open' }],
      onSelect: function () {}
    });
    globalThis._emptyTitle = lume.ui.shell.Menu({
      title: '',
      items: [{ label: 'New' }],
      onSelect: function () {}
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const wt = inspectMenu(t, s.ctx._withTitle);
  assert.ok(wt.titleRow, 'title row present');
  assert.equal(wt.titleRow.childIndex, 0, 'title is first child');
  assert.equal(wt.titleRow.view.attrs[ATTR_HEIGHT], 28);
  assert.equal(wt.titleRow.text.attrs[ATTR_TEXT], 'FILE MENU');
  assert.equal(wt.titleRow.text.attrs[ATTR_TEXT_COLOR], TEXT_DIM);
  assert.equal(wt.titleRow.text.attrs[ATTR_TEXT_LONG_MODE], 1, 'dots');
  assert.equal(t.pressSet.has(wt.titleRow.view.id), false, 'title row has 0 press handler');
  assert.equal(t.pressSet.has(wt.titleRow.text.id), false);

  const et = inspectMenu(t, s.ctx._emptyTitle);
  assert.equal(et.titleRow, null, 'empty title omitted');
  assert.equal(et.kids.length, 1);
});

// 6. Row layout with and without hint: omit hint Text completely when absent/empty/non-string.
check('6 renders right-aligned hint Text when provided and creates no hint node when omitted', () => {
  const s = boot(`
    globalThis._menu = lume.ui.shell.Menu({
      width: 240,
      items: [
        { label: 'Save', hint: 'Ctrl+S' },
        { label: 'Revert' },
        { label: 'Blank', hint: '' },
        { label: 'BadHint', hint: 42 }
      ]
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const m = inspectMenu(t, s.ctx._menu);
  assert.equal(m.rows.length, 4);

  assert.equal(m.rows[0].texts.length, 2, 'label + hint');
  assert.equal(m.rows[0].label.attrs[ATTR_TEXT], 'Save');
  assert.equal(m.rows[0].label.attrs[ATTR_TEXT_ALIGN], 0, 'left');
  assert.equal(m.rows[0].hint.attrs[ATTR_TEXT], 'Ctrl+S');
  assert.equal(m.rows[0].hint.attrs[ATTR_TEXT_ALIGN], 2, 'right');
  assert.equal(m.rows[0].hint.attrs[ATTR_TEXT_COLOR], TEXT_DIM);
  assert.equal(m.rows[0].hint.attrs[ATTR_TEXT_FONT], 12, '14 - 2');
  assert.equal(m.rows[0].hint.attrs[ATTR_TEXT_LONG_MODE], 1, 'dots');
  const innerW = m.rows[0].view.attrs[ATTR_WIDTH];
  assert.ok(m.rows[0].label.attrs[ATTR_WIDTH] + m.rows[0].hint.attrs[ATTR_WIDTH] <= innerW, 'fits row width');

  for (const idx of [1, 2, 3]) {
    assert.equal(m.rows[idx].texts.length, 1, 'no hint node for row ' + idx);
    assert.equal(m.rows[idx].hint, null);
  }
});

// 7. Hint max 16 chars dots-truncation without mutating caller input.
check('7 truncates hint beyond 16 chars with dots while keeping <=16 verbatim and input unmutated', () => {
  const s = boot(`
    globalThis._raw = [
      { label: 'Exact16', hint: '1234567890123456' },
      { label: 'Over16', hint: 'Ctrl+Shift+Alt+Delete' }
    ];
    globalThis._seen = [];
    globalThis._menu = lume.ui.shell.Menu({
      items: _raw,
      onSelect: function (it, idx) { _seen.push([it.hint, idx]); }
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const m = inspectMenu(t, s.ctx._menu);
  assert.equal(m.rows[0].hint.attrs[ATTR_TEXT], '1234567890123456');
  assert.equal(m.rows[1].hint.attrs[ATTR_TEXT], 'Ctrl+Shift+Al...');
  assert.equal(m.rows[1].hint.attrs[ATTR_TEXT].length, 16);
  vm.runInContext('__lume_dispatchPress(' + m.rows[1].view.id + ');', s.ctx);
  assert.deepEqual(JSON.parse(JSON.stringify(s.ctx._seen)), [['Ctrl+Shift+Alt+Delete', 1]]);
  assert.equal(s.ctx._raw[1].hint, 'Ctrl+Shift+Alt+Delete', 'caller item not mutated');
});

// 8. dividerBefore draws 1px textDim View (width 100%, height 1) above item and ignores first valid item.
check('8 draws 1px textDim dividerBefore above non-first items and ignores it on first valid item', () => {
  const s = boot(`
    globalThis._menu = lume.ui.shell.Menu({
      title: 'EDIT',
      items: [
        null,
        { label: 'First', dividerBefore: true },
        { label: 'Second' },
        { label: 'Third', dividerBefore: true },
        { label: 'Fourth', dividerBefore: true }
      ]
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const m = inspectMenu(t, s.ctx._menu);
  assert.ok(m.titleRow);
  assert.equal(m.rows.length, 4);
  assert.equal(m.dividers.length, 2, 'leading dividerBefore on First ignored');
  // Child order: [title, First, Second, div1, Third, div2, Fourth]
  assert.equal(m.dividers[0].childIndex, 3);
  assert.equal(m.rows[2].childIndex, 4);
  assert.equal(m.dividers[1].childIndex, 5);
  assert.equal(m.rows[3].childIndex, 6);
  for (const d of m.dividers) {
    assert.equal(d.view.attrs[ATTR_WIDTH_PCT], 100, 'width 100%');
    assert.equal(d.view.attrs[ATTR_HEIGHT], 1, 'height 1');
    assert.equal(d.view.attrs[ATTR_BG_COLOR], TEXT_DIM);
    assert.equal(d.view.attrs[ATTR_RADIUS], 0);
    assert.equal(t.pressSet.has(d.view.id), false, 'divider has 0 press handler');
  }
});

// 9. highlight renders surfaceAlt + accent with 0 press handler; -1 or out-of-range => no highlight.
check('9 renders highlighted row with surfaceAlt + accent and 0 press handler, ignoring out-of-range', () => {
  const s = boot(`
    globalThis._hits = [];
    var items = [{ label: 'Alpha' }, { label: 'Beta' }, { label: 'Gamma' }];
    globalThis._mHi = lume.ui.shell.Menu({
      items: items, highlight: 1,
      onSelect: function (it, idx) { _hits.push([it.label, idx]); }
    });
    globalThis._mNeg = lume.ui.shell.Menu({ items: items, highlight: -1, onSelect: function () {} });
    globalThis._mOob = lume.ui.shell.Menu({ items: items, highlight: 9, onSelect: function () {} });
    globalThis._mFloat = lume.ui.shell.Menu({ items: items, highlight: 1.5, onSelect: function () {} });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const hi = inspectMenu(t, s.ctx._mHi);
  assert.equal(hi.rows[0].view.attrs[ATTR_BG_COLOR], SURFACE);
  assert.equal(hi.rows[0].label.attrs[ATTR_TEXT_COLOR], TEXT);
  assert.equal(t.pressSet.has(hi.rows[0].view.id), true);

  assert.equal(hi.rows[1].view.attrs[ATTR_BG_COLOR], SURFACE_ALT);
  assert.equal(hi.rows[1].label.attrs[ATTR_TEXT_COLOR], ACCENT);
  assert.equal(t.pressSet.has(hi.rows[1].view.id), false, 'highlighted row has 0 press handler');

  assert.equal(hi.rows[2].view.attrs[ATTR_BG_COLOR], SURFACE);
  assert.equal(hi.rows[2].label.attrs[ATTR_TEXT_COLOR], TEXT);
  assert.equal(t.pressSet.has(hi.rows[2].view.id), true);

  vm.runInContext(
    '__lume_dispatchPress(' + hi.rows[0].view.id + ');' +
    '__lume_dispatchPress(' + hi.rows[1].view.id + ');' +
    '__lume_dispatchPress(' + hi.rows[2].view.id + ');',
    s.ctx
  );
  assert.deepEqual(JSON.parse(JSON.stringify(s.ctx._hits)), [['Alpha', 0], ['Gamma', 2]]);

  for (const id of [s.ctx._mNeg, s.ctx._mOob, s.ctx._mFloat]) {
    const m = inspectMenu(t, id);
    for (const r of m.rows) {
      assert.equal(r.view.attrs[ATTR_BG_COLOR], SURFACE);
      assert.equal(r.label.attrs[ATTR_TEXT_COLOR], TEXT);
      assert.equal(t.pressSet.has(r.view.id), true);
    }
  }
});

// 10. disabled renders textDim with 0 press handler.
check('10 renders disabled items in textDim with 0 press handler', () => {
  const s = boot(`
    globalThis._hits = [];
    globalThis._menu = lume.ui.shell.Menu({
      items: [
        { label: 'Copy' },
        { label: 'Paste', disabled: true, hint: 'Ctrl+V' },
        { label: 'Delete' }
      ],
      onSelect: function (it, idx) { _hits.push([it.label, idx]); }
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const m = inspectMenu(t, s.ctx._menu);
  assert.equal(m.rows[0].label.attrs[ATTR_TEXT_COLOR], TEXT);
  assert.equal(m.rows[1].label.attrs[ATTR_TEXT_COLOR], TEXT_DIM);
  assert.equal(m.rows[1].view.attrs[ATTR_BG_COLOR], SURFACE);
  assert.equal(t.pressSet.has(m.rows[1].view.id), false, 'disabled row has 0 press handler');
  assert.equal(m.rows[2].label.attrs[ATTR_TEXT_COLOR], TEXT);

  vm.runInContext(
    '__lume_dispatchPress(' + m.rows[1].view.id + ');' +
    '__lume_dispatchPress(' + m.rows[2].view.id + ');',
    s.ctx
  );
  assert.deepEqual(JSON.parse(JSON.stringify(s.ctx._hits)), [['Delete', 2]]);
});

// 11. onSelect preserves original items[] index after bad items are skipped; missing/bad onSelect => 0 handlers.
check('11 onSelect preserves original items index after skipping bad items and attaches 0 handlers without onSelect', () => {
  const s = boot(`
    globalThis._raw = [
      null,
      { key: 'open-k', label: 'Open' },
      { label: '' },
      { label: 123 },
      { label: 'Save', hint: 'Ctrl+S', dividerBefore: true }
    ];
    globalThis._events = [];
    globalThis._menu = lume.ui.shell.Menu({
      items: _raw,
      onSelect: function (item, idx) {
        _events.push({ label: item.label, key: item.key, hint: item.hint, dividerBefore: item.dividerBefore, idx: idx });
      }
    });
    globalThis._noCb = lume.ui.shell.Menu({ items: [{ label: 'A' }, { label: 'B' }] });
    globalThis._badCb = lume.ui.shell.Menu({ items: [{ label: 'A' }, { label: 'B' }], onSelect: 'nope' });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const m = inspectMenu(t, s.ctx._menu);
  assert.equal(m.rows.length, 2);

  vm.runInContext(
    '__lume_dispatchPress(' + m.rows[0].view.id + ');' +
    '__lume_dispatchPress(' + m.rows[1].view.id + ');',
    s.ctx
  );
  assert.deepEqual(JSON.parse(JSON.stringify(s.ctx._events)), [
    { label: 'Open', key: 'open-k', idx: 1 },
    { label: 'Save', key: '4', hint: 'Ctrl+S', dividerBefore: true, idx: 4 }
  ]);
  assert.equal(s.ctx._raw[4].key, undefined, 'caller item not mutated');

  for (const id of [s.ctx._noCb, s.ctx._badCb]) {
    const handlers = subtreeNodes(t, id).filter(n => t.pressSet.has(n.id));
    assert.equal(handlers.length, 0, '0 press handlers when onSelect missing/non-function');
  }
});

// 12. Max 10 items boundary: 10 succeeds, 11 throws RangeError.
check('12 accepts 10 items and throws RangeError when items.length > 10', () => {
  const s = boot(`
    var ten = [];
    for (var i = 0; i < 10; i++) ten.push({ label: 'Item ' + i });
    globalThis._ok10 = lume.ui.shell.Menu({ items: ten });
    var eleven = ten.concat([{ label: 'Item 10' }]);
    try {
      lume.ui.shell.Menu({ items: eleven });
      globalThis._threw = 'none';
    } catch (e) {
      globalThis._threw = e.name;
    }
    var elevenBad = [];
    for (var j = 0; j < 11; j++) elevenBad.push({ label: '' });
    try {
      lume.ui.shell.Menu({ items: elevenBad });
      globalThis._threwBad = 'none';
    } catch (e) {
      globalThis._threwBad = e.name;
    }
  `);
  assert.equal(s.ctx._err, undefined);
  assert.equal(s.ctx._threw, 'RangeError');
  assert.equal(s.ctx._threwBad, 'RangeError');
  const t = buildTree(s.messages);
  assert.equal(inspectMenu(t, s.ctx._ok10).rows.length, 10);
});

// 13. Empty / bad props and all-bad items return legal empty View without throwing.
check('13 returns legal empty View on missing/bad props or empty/all-bad items without throwing', () => {
  const s = boot(`
    globalThis._empties = [
      lume.ui.shell.Menu(),
      lume.ui.shell.Menu(null),
      lume.ui.shell.Menu([]),
      lume.ui.shell.Menu({ items: 'bad' }),
      lume.ui.shell.Menu({ items: [] }),
      lume.ui.shell.Menu({ items: [null, 42, {}, { label: '' }, { label: 99 }, ['arr']] })
    ];
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  for (const id of s.ctx._empties) {
    const n = t.nodes.get(id);
    assert.equal(n.kind, NODE_VIEW);
    assert.equal(n.attrs[ATTR_WIDTH], 0);
    assert.equal(n.attrs[ATTR_HEIGHT], 0);
    assert.equal(n.attrs[ATTR_RADIUS], 0);
    assert.equal(directChildren(t, id).length, 0);
    assert.equal(t.pressSet.has(id), false);
  }
});

// 14. Custom theme palette and hex literalization with 0 owned effects.
check('14 honors custom theme palette and literalizes style colors with 0 owned effects', () => {
  const s = boot(`
    lume.theme.set({
      colors: {
        bg: '#101010', primary: '#101010', surface: '#202030', surfaceAlt: '#283040',
        text: '#EEEEEE', textDim: '#778899', accent: '#FF8800', danger: '#FF2233', success: '#22CC66'
      },
      radius: 12,
      fontScale: 1
    });
    globalThis._effectsBefore = __allEffects.length;
    globalThis._m1 = lume.ui.shell.Menu({
      title: 'CUSTOM',
      highlight: 1,
      items: [
        { label: 'Normal', hint: 'N' },
        { label: 'Active', dividerBefore: true },
        { label: 'Locked', disabled: true }
      ],
      style: { background: 'surfaceAlt', borderColor: 'accent', borderRadius: 12 }
    });
    globalThis._m2 = lume.ui.shell.Menu({
      items: [{ label: 'Only' }],
      style: { backgroundColor: '#112233' }
    });
    globalThis._effectsAfter = __allEffects.length;
  `);
  assert.equal(s.ctx._err, undefined);
  assert.equal(s.ctx._effectsAfter - s.ctx._effectsBefore, 0, 'zero owned effects');
  const t = buildTree(s.messages);
  const r1 = t.nodes.get(s.ctx._m1);
  assert.equal(r1.attrs[ATTR_BG_COLOR], 0x283040);
  assert.equal(r1.attrs[ATTR_BORDER_COLOR], 0xFF8800);
  assert.equal(r1.attrs[ATTR_RADIUS], 12);
  const m1 = inspectMenu(t, r1.id);
  assert.equal(m1.titleRow.text.attrs[ATTR_TEXT_COLOR], 0x778899);
  assert.equal(m1.dividers[0].view.attrs[ATTR_BG_COLOR], 0x778899);
  assert.equal(m1.rows[0].view.attrs[ATTR_BG_COLOR], 0x202030);
  assert.equal(m1.rows[0].label.attrs[ATTR_TEXT_COLOR], 0xEEEEEE);
  assert.equal(m1.rows[0].hint.attrs[ATTR_TEXT_COLOR], 0x778899);
  assert.equal(m1.rows[1].view.attrs[ATTR_BG_COLOR], 0x283040);
  assert.equal(m1.rows[1].label.attrs[ATTR_TEXT_COLOR], 0xFF8800);
  assert.equal(m1.rows[2].label.attrs[ATTR_TEXT_COLOR], 0x778899);
  assert.equal(t.nodes.get(s.ctx._m2).attrs[ATTR_BG_COLOR], 0x112233);
});

// 15. Structural invariants: scroll:none, explicit borderRadius on all Views, longMode:dots on Texts, style/parent.
check('15 sets scroll:none, explicit borderRadius on all Views, longMode:dots on Texts and preserves column layout', () => {
  const s = boot(`
    globalThis._host = View({ style: { width: 448, height: 320, borderRadius: 0 } });
    globalThis._menu = lume.ui.shell.Menu({
      parent: _host,
      title: 'OPS',
      width: 240,
      items: [
        { label: 'First', hint: 'F1' },
        { label: 'Second', dividerBefore: true }
      ],
      style: { x: 24, y: 18, borderRadius: 4, flexDirection: 'row', alignItems: 'start', gap: 10 }
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._menu);
  assert.equal(root.parent, s.ctx._host);
  assert.equal(root.attrs[ATTR_X], 24);
  assert.equal(root.attrs[ATTR_Y], 18);
  assert.equal(root.attrs[ATTR_RADIUS], 4);
  assert.equal(root.attrs[ATTR_FLEX_FLOW], 1, 'flexDirection stays column');
  assert.equal(root.attrs[ATTR_FLEX_CROSS_ALIGN], 3, 'alignItems stays stretch');
  assert.equal(root.attrs[ATTR_GAP], 0, 'gap stays 0');

  const sub = subtreeNodes(t, root.id);
  for (const n of sub) {
    assert.equal(n.attrs[ATTR_SCROLL_DIR], 0, 'scroll:none on node ' + n.id);
    if (n.kind === NODE_VIEW) {
      assert.equal(typeof n.attrs[ATTR_RADIUS], 'number', 'explicit borderRadius on View ' + n.id);
    } else if (n.kind === NODE_TEXT) {
      assert.equal(n.attrs[ATTR_TEXT_LONG_MODE], 1, 'longMode:dots on Text ' + n.id);
    }
  }
});

// 16. shell.dispose(root) removes full subtree, blocks post-dispose presses, and is idempotent.
check('16 shell.dispose(root) removes full subtree, blocks post-dispose presses and is idempotent', () => {
  const s = boot(`
    globalThis._hits = 0;
    globalThis._menu = lume.ui.shell.Menu({
      title: 'FILE',
      items: [
        { label: 'New', hint: 'Ctrl+N' },
        { label: 'Quit', dividerBefore: true }
      ],
      onSelect: function () { _hits++; }
    });
    globalThis._empty = lume.ui.shell.Menu();
  `);
  assert.equal(s.ctx._err, undefined);
  const tBefore = buildTree(s.messages);
  const m = inspectMenu(tBefore, s.ctx._menu);
  const firstRowId = m.rows[0].view.id;
  const subIds = subtreeNodes(tBefore, s.ctx._menu).map(n => n.id);

  vm.runInContext('lume.ui.shell.dispose(_menu);', s.ctx);
  const msgCountAfterFirst = s.messages.length;
  vm.runInContext('lume.ui.shell.dispose(_menu); lume.ui.shell.dispose(_empty); lume.ui.shell.dispose(_empty);', s.ctx);
  const msgCountAfterEmpty = s.messages.length;

  const tAfter = buildTree(s.messages);
  for (const id of subIds) {
    assert.equal(tAfter.isAlive(id), false, 'node ' + id + ' removed');
  }
  assert.equal(tAfter.isAlive(s.ctx._empty), false, 'empty View removed');

  vm.runInContext('lume.ui.shell.dispose(_menu);', s.ctx);
  assert.equal(s.messages.length, msgCountAfterEmpty, 'idempotent dispose emits 0 messages');

  vm.runInContext('__lume_dispatchPress(' + firstRowId + ');', s.ctx);
  assert.equal(s.ctx._hits, 0, 'post-dispose press blocked');
  assert.ok(msgCountAfterFirst > 0);
});

// 17. Consumer demo smoke test: FILE mode, selection + highlight update, CYCLE to CONTEXT, disabled item, CLEAR.
check('17 menu_demo selects items with highlight/log, cycles FILE<->CONTEXT, blocks disabled Paste and clears', () => {
  const demoSrc = fs.readFileSync('examples/menu_demo/app.js', 'utf8')
    .replace(/^\s*import\s+['"][^'"]+['"];\s*$/m, '');
  const s = boot(`
    globalThis._logs = [];
    globalThis._consoleLogs = [];
    lume.log = function (m) { _logs.push(String(m)); };
    globalThis.console = { log: function (m) { _consoleLogs.push(String(m)); } };
    ` + demoSrc);
  assert.equal(s.ctx._err, undefined, 'demo error: ' + s.ctx._err);
  const demo = s.ctx.menuDemo;
  assert.equal(demo.modeIdx(), 0);
  assert.equal(demo.highlightIdx(), 0);
  assert.equal(demo.statusLine(), 'sel: none');

  // Initial FILE menu: title 'FILE', 5 rows, 1 divider before Export, row 0 highlighted.
  let t = buildTree(s.messages);
  let active = inspectMenu(t, demo.getCurrentId());
  assert.ok(active.titleRow);
  assert.equal(active.titleRow.text.attrs[ATTR_TEXT], 'FILE');
  assert.equal(active.rows.length, 5);
  assert.equal(active.dividers.length, 1);
  assert.equal(active.rows[0].view.attrs[ATTR_BG_COLOR], SURFACE_ALT);
  assert.equal(active.rows[0].label.attrs[ATTR_TEXT_COLOR], ACCENT);
  assert.equal(t.pressSet.has(active.rows[0].view.id), false, 'highlighted row 0 has 0 handler');
  assert.equal(active.rows[1].hint.attrs[ATTR_TEXT], 'Ctrl+O');

  // Press 'Open...' (row 1) -> highlight moves to 1, statusLine 'sel: Open...', console.log 'MENU Open...'.
  vm.runInContext('__lume_dispatchPress(' + active.rows[1].view.id + ');', s.ctx);
  assert.equal(demo.highlightIdx(), 1);
  assert.equal(demo.statusLine(), 'sel: Open...');
  assert.ok(Array.from(s.ctx._consoleLogs).includes('MENU Open...'));
  assert.ok(Array.from(s.ctx._logs).includes('MENU Open...'));

  t = buildTree(s.messages);
  active = inspectMenu(t, demo.getCurrentId());
  assert.equal(active.rows[1].view.attrs[ATTR_BG_COLOR], SURFACE_ALT);
  assert.equal(active.rows[1].label.attrs[ATTR_TEXT_COLOR], ACCENT);
  assert.equal(t.pressSet.has(active.rows[1].view.id), false);

  // Press CYCLE -> CONTEXT mode: no title, 3 items, Paste disabled (0 handler), divider before Delete.
  vm.runInContext('__lume_dispatchPress(' + demo.cycleBtn + ');', s.ctx);
  assert.equal(demo.modeIdx(), 1);
  assert.equal(demo.highlightIdx(), -1);
  t = buildTree(s.messages);
  active = inspectMenu(t, demo.getCurrentId());
  assert.equal(active.titleRow, null, 'CONTEXT has no title');
  assert.equal(active.rows.length, 3);
  assert.equal(active.dividers.length, 1);
  assert.equal(active.rows[1].label.attrs[ATTR_TEXT], 'Paste');
  assert.equal(active.rows[1].label.attrs[ATTR_TEXT_COLOR], TEXT_DIM);
  assert.equal(t.pressSet.has(active.rows[1].view.id), false, 'disabled Paste has 0 handler');

  // Press disabled Paste (ignored), then Delete -> 'sel: Delete' & 'MENU Delete'.
  vm.runInContext(
    '__lume_dispatchPress(' + active.rows[1].view.id + ');' +
    '__lume_dispatchPress(' + active.rows[2].view.id + ');',
    s.ctx
  );
  assert.equal(demo.statusLine(), 'sel: Delete');
  assert.equal(demo.highlightIdx(), 2);
  assert.ok(Array.from(s.ctx._consoleLogs).includes('MENU Delete'));

  // Press CLEAR -> highlight -1, statusLine 'sel: none'.
  vm.runInContext('__lume_dispatchPress(' + demo.clearBtn + ');', s.ctx);
  assert.equal(demo.highlightIdx(), -1);
  assert.equal(demo.statusLine(), 'sel: none');
});

// 18. Consumer demo fallback when shell.Menu is absent.
check('18 menu_demo renders and logs menu n/a without throwing when shell.Menu is absent', () => {
  const demoSrc = fs.readFileSync('examples/menu_demo/app.js', 'utf8')
    .replace(/^\s*import\s+['"][^'"]+['"];\s*$/m, '');
  const s = boot(
    'globalThis._logs = []; globalThis._consoleLogs = [];' +
    'lume.log = function (m) { _logs.push(String(m)); };' +
    'globalThis.console = { log: function (m) { _consoleLogs.push(String(m)); } };\n' +
    'delete lume.ui.shell.Menu;\n' +
    demoSrc,
    { screen: { w: 480, h: 480 } }
  );
  assert.equal(s.ctx._err, undefined, 'fallback threw: ' + s.ctx._err);
  assert.equal(s.ctx.menuDemo.statusLine(), 'menu n/a');
  assert.ok(Array.from(s.ctx._consoleLogs).includes('menu n/a'), 'console.logged menu n/a');
  assert.ok(Array.from(s.ctx._logs).includes('menu n/a'), 'lume.logged menu n/a');
  const t = buildTree(s.messages);
  assert.ok(t.live.some(n => n.kind === NODE_TEXT && n.attrs[ATTR_TEXT] === 'menu n/a'));
});

console.log('PASS r374_menu ' + cases + '/' + cases + ' cases');
