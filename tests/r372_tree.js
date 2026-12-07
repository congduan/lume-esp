/* r372 host harness for lume.ui.shell.Tree:
 * hierarchical expandable tree built purely from View + Text nodes (DFS
 * pre-order flattening, explicit/path keys, controlled expanded array +
 * onToggle callback, absolute row positioning with depth*indent chevron and
 * label slots, optional dimmed detail, maxRows truncation with trailing '...'
 * row, zero Canvas, zero timers, zero effects, zero extra onPause
 * subscriptions, zero C/prelude changes).
 * Standalone CommonJS, no node --test.
 *
 *   node tests/r372_tree.js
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
const ATTR_RADIUS = 12;
const ATTR_BORDER_COLOR = 14;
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
const DANGER = 0xFF6B79;
const SUCCESS = 0x40D8B0;
const SURFACE = 0x132435;
const SURFACE_ALT = 0x1C3449;

let cases = 0;
function check(name, fn) {
  fn();
  cases++;
  console.log('PASS r372_tree ' + name);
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

function inspectRow(tree, rowNode) {
  const kids = directChildren(tree, rowNode.id);
  let chevron = null;
  let labelSlot = null;
  let labelText = null;
  let detailText = null;
  if (kids.length === 2) {
    chevron = kids[0];
    labelSlot = kids[1];
  } else if (kids.length === 1) {
    labelSlot = kids[0];
  }
  if (labelSlot) {
    if (labelSlot.kind === NODE_TEXT) {
      labelText = labelSlot;
    } else if (labelSlot.kind === NODE_VIEW) {
      const sub = directChildren(tree, labelSlot.id);
      labelText = sub[0] || null;
      detailText = sub[1] || null;
    }
  }
  return { row: rowNode, chevron, labelSlot, labelText, detailText };
}

function inspectRows(tree, rootId) {
  return directChildren(tree, rootId).map(r => inspectRow(tree, r));
}

// 1. Export and zero-resource invariants.
check('1 exports shell.Tree with View root, 0 Canvas, 0 timers, 0 effects and 0 extra onPause', () => {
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
    globalThis._fnType = typeof lume.ui.shell.Tree;
    globalThis._isEnum = Object.prototype.propertyIsEnumerable.call(lume.ui.shell, 'Tree');
    globalThis._tr = lume.ui.shell.Tree({
      items: [
        { key: 'src', label: 'src/', detail: '2 items', children: [{ label: 'main.js' }] },
        { label: 'readme.md' }
      ],
      expanded: ['src'],
      onToggle: function () {}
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
  const root = t.nodes.get(s.ctx._tr);
  assert.equal(root.kind, NODE_VIEW);
  assert.equal(t.live.filter(n => n.kind === NODE_CANVAS).length, 0, 'zero Canvas nodes');
});

// 2. Default collapsed behavior: omitting expanded renders only root rows.
check('2 omitting expanded renders only root layer with default 40px rows, 16px indent and 15px font', () => {
  const s = boot(`
    globalThis._tr = lume.ui.shell.Tree({
      width: 400,
      items: [
        { key: 'a', label: 'alpha', children: [{ key: 'a1', label: 'alpha-1' }] },
        { key: 'b', label: 'beta' },
        { key: 'c', label: 'gamma', children: [{ key: 'c1', label: 'gamma-1' }] }
      ]
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._tr);
  assert.equal(root.attrs[ATTR_WIDTH], 400);
  assert.equal(root.attrs[ATTR_HEIGHT], 120);
  const rows = inspectRows(t, root.id);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map(r => r.labelText.attrs[ATTR_TEXT]), ['alpha', 'beta', 'gamma']);
  assert.equal(rows[0].chevron.attrs[ATTR_TEXT], '+');
  assert.equal(rows[0].chevron.attrs[ATTR_TEXT_COLOR], TEXT_DIM);
  assert.equal(rows[1].chevron, null, 'leaf has no chevron');
  assert.equal(rows[2].chevron.attrs[ATTR_TEXT], '+');
  for (let i = 0; i < rows.length; i++) {
    assert.equal(rows[i].row.attrs[ATTR_Y], i * 40);
    assert.equal(rows[i].row.attrs[ATTR_HEIGHT], 40);
    assert.equal(rows[i].labelText.attrs[ATTR_TEXT_FONT], 15);
  }
});

// 3. Depth-first pre-order expansion via explicit keys and path-derived keys.
check('3 expands nodes in DFS pre-order matching explicit keys and dot-separated path keys', () => {
  const s = boot(`
    var items = [
      {
        key: 'src',
        label: 'src',
        children: [
          {
            label: 'runtime',
            children: [
              { label: 'shell.js' },
              { label: 'theme.js' }
            ]
          },
          { key: 'main', label: 'main.js' }
        ]
      },
      {
        label: 'docs',
        children: [
          { label: 'guide.md' }
        ]
      },
      { label: 'pkg.json' }
    ];
    // Expand 'src' by explicit key, 'runtime' by path key '0.0', leave 'docs' ('1') collapsed.
    globalThis._t1 = lume.ui.shell.Tree({ width: 400, items: items, expanded: ['src', '0.0'] });
    // Expand 'src' by path key '0' and 'docs' by path key '1', leave '0.0' collapsed.
    globalThis._t2 = lume.ui.shell.Tree({ width: 400, items: items, expanded: ['0', '1'] });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);

  const r1 = inspectRows(t, s.ctx._t1);
  assert.deepEqual(
    r1.map(r => r.labelText.attrs[ATTR_TEXT]),
    ['src', 'runtime', 'shell.js', 'theme.js', 'main.js', 'docs', 'pkg.json']
  );
  assert.equal(r1[0].chevron.attrs[ATTR_TEXT], '-');
  assert.equal(r1[0].chevron.attrs[ATTR_TEXT_COLOR], ACCENT);
  assert.equal(r1[1].chevron.attrs[ATTR_TEXT], '-');
  assert.equal(r1[5].chevron.attrs[ATTR_TEXT], '+');

  const r2 = inspectRows(t, s.ctx._t2);
  assert.deepEqual(
    r2.map(r => r.labelText.attrs[ATTR_TEXT]),
    ['src', 'runtime', 'main.js', 'docs', 'guide.md', 'pkg.json']
  );
  assert.equal(r2[1].chevron.attrs[ATTR_TEXT], '+');
  assert.equal(r2[3].chevron.attrs[ATTR_TEXT], '-');
});

// 4. Exact geometry assertions (style.x / style.y / style.width / style.height) across 4 depths.
check('4 enforces exact row y/width/height and deep-indent chevron/label x/width across 4 depths', () => {
  const s = boot(`
    globalThis._tr = lume.ui.shell.Tree({
      width: 360,
      indent: 20,
      rowHeight: 36,
      items: [
        {
          key: 'd0', label: 'level0',
          children: [
            {
              key: 'd1', label: 'level1', detail: 'sub',
              children: [
                {
                  key: 'd2', label: 'level2',
                  children: [
                    { key: 'd3', label: 'level3', detail: 'leaf' }
                  ]
                }
              ]
            }
          ]
        }
      ],
      expanded: ['d0', 'd1', 'd2']
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._tr);
  assert.equal(root.attrs[ATTR_WIDTH], 360);
  assert.equal(root.attrs[ATTR_HEIGHT], 4 * 36);
  const rows = inspectRows(t, root.id);
  assert.equal(rows.length, 4);

  for (let depth = 0; depth < 4; depth++) {
    const r = rows[depth];
    assert.equal(r.row.attrs[ATTR_X], 0);
    assert.equal(r.row.attrs[ATTR_Y], depth * 36);
    assert.equal(r.row.attrs[ATTR_WIDTH], 360);
    assert.equal(r.row.attrs[ATTR_HEIGHT], 36);
    const expectedChevX = depth * 20;
    const expectedLabelX = depth * 20 + 20;
    const expectedLabelW = 360 - expectedLabelX;
    if (depth < 3) {
      assert.ok(r.chevron, 'expandable row depth ' + depth + ' has chevron');
      assert.equal(r.chevron.attrs[ATTR_X], expectedChevX);
      assert.equal(r.chevron.attrs[ATTR_WIDTH], 20);
    } else {
      assert.equal(r.chevron, null, 'leaf row depth 3 has no chevron');
    }
    assert.equal(r.labelSlot.attrs[ATTR_X], expectedLabelX);
    assert.equal(r.labelSlot.attrs[ATTR_WIDTH], expectedLabelW);
  }
});

// 5. Leaf rows (no children, empty children, non-array children, all-bad children) have 0 press handlers.
check('5 leaf rows render no chevron and register 0 press handlers', () => {
  const s = boot(`
    globalThis._hits = [];
    globalThis._tr = lume.ui.shell.Tree({
      width: 400,
      items: [
        { key: 'leaf1', label: 'no-children' },
        { key: 'leaf2', label: 'empty-children', children: [] },
        { key: 'leaf3', label: 'non-array-children', children: 'not-arr' },
        { key: 'leaf4', label: 'bad-only-children', children: [null, { label: 123 }, { label: '' }] },
        { key: 'branch', label: 'real-branch', children: [{ key: 'c', label: 'child' }] }
      ],
      onToggle: function (k, exp) { _hits.push([k, exp]); }
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const rows = inspectRows(t, s.ctx._tr);
  assert.equal(rows.length, 5);
  let leafHandlers = 0;
  for (let i = 0; i < 4; i++) {
    assert.equal(rows[i].chevron, null);
    if (t.pressSet.has(rows[i].row.id)) leafHandlers++;
    vm.runInContext(`__lume_dispatchPress(${rows[i].row.id});`, s.ctx);
  }
  assert.equal(leafHandlers, 0, 'zero press handlers on leaf rows');
  assert.equal(t.pressSet.size, 1, 'only the single real branch registers onPress');
  assert.equal(t.pressSet.has(rows[4].row.id), true);
  assert.deepEqual(Array.from(s.ctx._hits), []);
});

// 6. Controlled onToggle(key, nextExpanded) dispatch & non-mutation of expanded.
check('6 expandable rows call onToggle(key, !expanded) without mutating expanded array', () => {
  const s = boot(`
    globalThis._exp = ['openNode'];
    globalThis._events = [];
    globalThis._tr = lume.ui.shell.Tree({
      width: 400,
      items: [
        {
          key: 'openNode', label: 'Open',
          children: [
            { label: 'PathSub', children: [{ label: 'DeepLeaf' }] }
          ]
        },
        { key: 'closedNode', label: 'Closed', children: [{ label: 'Hidden' }] }
      ],
      expanded: _exp,
      onToggle: function (k, next) { _events.push(k + ':' + next); }
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const rows = inspectRows(t, s.ctx._tr);
  assert.equal(rows.length, 3); // Open, PathSub (key '0.0'), Closed
  vm.runInContext(
    `__lume_dispatchPress(${rows[0].row.id});` +
    `__lume_dispatchPress(${rows[1].row.id});` +
    `__lume_dispatchPress(${rows[2].row.id});`,
    s.ctx
  );
  assert.deepEqual(Array.from(s.ctx._events), ['openNode:false', '0.0:true', 'closedNode:true']);
  assert.deepEqual(Array.from(s.ctx._exp), ['openNode'], 'caller expanded array not mutated');
});

// 7. Missing or non-function onToggle registers 0 press handlers.
check('7 missing or non-function onToggle attaches 0 press handlers', () => {
  const s = boot(`
    var items = [{ key: 'a', label: 'A', children: [{ label: 'A1' }] }];
    globalThis._t1 = lume.ui.shell.Tree({ width: 400, items: items });
    globalThis._t2 = lume.ui.shell.Tree({ width: 400, items: items, onToggle: 'not-a-fn' });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  assert.equal(t.pressSet.size, 0, 'zero press handlers when onToggle absent/non-function');
  for (const id of [s.ctx._t1, s.ctx._t2]) {
    const r = inspectRows(t, id)[0];
    vm.runInContext(`__lume_dispatchPress(${r.row.id});`, s.ctx);
  }
});

// 8. Custom chevron glyphs & invalid chevron fallback to '+' / '-'.
check('8 honors custom chevronCollapsed/chevronExpanded glyphs and falls back on empty/non-string', () => {
  const s = boot(`
    var items = [
      { key: 'a', label: 'A', children: [{ label: 'A1' }] },
      { key: 'b', label: 'B', children: [{ label: 'B1' }] }
    ];
    globalThis._custom = lume.ui.shell.Tree({
      width: 400, items: items, expanded: ['a'],
      chevronCollapsed: '>', chevronExpanded: 'v'
    });
    globalThis._fallback = lume.ui.shell.Tree({
      width: 400, items: items, expanded: ['a'],
      chevronCollapsed: '', chevronExpanded: 99
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const cRows = inspectRows(t, s.ctx._custom);
  assert.equal(cRows[0].chevron.attrs[ATTR_TEXT], 'v');
  assert.equal(cRows[0].chevron.attrs[ATTR_TEXT_COLOR], ACCENT);
  assert.equal(cRows[2].chevron.attrs[ATTR_TEXT], '>');
  assert.equal(cRows[2].chevron.attrs[ATTR_TEXT_COLOR], TEXT_DIM);

  const fRows = inspectRows(t, s.ctx._fallback);
  assert.equal(fRows[0].chevron.attrs[ATTR_TEXT], '-');
  assert.equal(fRows[2].chevron.attrs[ATTR_TEXT], '+');
});

// 9. Tones, detail typography (fontSize - 2, floor 11px) and single-line longMode:'dots'.
check('9 maps row tones, renders detail in textDim with max(11, fontSize-2) and longMode:dots', () => {
  const s = boot(`
    globalThis._tr = lume.ui.shell.Tree({
      width: 400,
      fontSize: 15,
      items: [
        { label: 'def', detail: 'info' },
        { label: 'dim', tone: 'textDim', detail: 'meta' },
        { label: 'acc', tone: 'accent' },
        { label: 'dng', tone: 'danger' },
        { label: 'suc', tone: 'success' },
        { label: 'bad', tone: 'warning' }
      ]
    });
    globalThis._small = lume.ui.shell.Tree({
      width: 400,
      fontSize: 12,
      items: [{ label: 'tiny', detail: '11px-floor' }]
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const rows = inspectRows(t, s.ctx._tr);
  assert.equal(rows[0].labelText.attrs[ATTR_TEXT_COLOR], TEXT);
  assert.equal(rows[0].detailText.attrs[ATTR_TEXT], 'info');
  assert.equal(rows[0].detailText.attrs[ATTR_TEXT_COLOR], TEXT_DIM);
  assert.equal(rows[0].detailText.attrs[ATTR_TEXT_FONT], 13);
  assert.equal(rows[0].detailText.attrs[ATTR_TEXT_LONG_MODE], 1);
  assert.equal(rows[0].labelText.attrs[ATTR_TEXT_LONG_MODE], 1);
  assert.equal(rows[1].labelText.attrs[ATTR_TEXT_COLOR], TEXT_DIM);
  assert.equal(rows[2].labelText.attrs[ATTR_TEXT_COLOR], ACCENT);
  assert.equal(rows[3].labelText.attrs[ATTR_TEXT_COLOR], DANGER);
  assert.equal(rows[4].labelText.attrs[ATTR_TEXT_COLOR], SUCCESS);
  assert.equal(rows[5].labelText.attrs[ATTR_TEXT_COLOR], TEXT, 'invalid tone -> text');

  const sm = inspectRows(t, s.ctx._small);
  assert.equal(sm[0].labelText.attrs[ATTR_TEXT_FONT], 12);
  assert.equal(sm[0].detailText.attrs[ATTR_TEXT_FONT], 11, 'detail fontSize floors at 11px');
});

// 10. Custom theme colors and hex literalization of style keys (0 owned effects).
check('10 honors custom theme palette and literalizes style colors with 0 owned effects', () => {
  const s = boot(`
    lume.theme.set({
      colors: {
        bg: '#010203', primary: '#111111', surface: '#222222', surfaceAlt: '#333333',
        text: '#EEEEEE', textDim: '#666666', accent: '#1080E0', danger: '#E02040', success: '#20C060'
      },
      radius: 8, fontScale: 1
    });
    globalThis._before = __allEffects.length;
    globalThis._tr = lume.ui.shell.Tree({
      width: 400,
      items: [
        { key: 'a', label: 'A', tone: 'accent', detail: 'd', children: [{ label: 'A1', tone: 'success' }] },
        { key: 'b', label: 'B', tone: 'danger', children: [{ label: 'B1' }] }
      ],
      expanded: ['a'],
      style: { background: 'surfaceAlt', borderColor: 'accent', borderWidth: 1, borderRadius: 8 }
    });
    globalThis._after = __allEffects.length;
  `);
  assert.equal(s.ctx._err, undefined);
  assert.equal(s.ctx._after - s.ctx._before, 0, 'zero owned effects');
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._tr);
  assert.equal(root.attrs[ATTR_BG_COLOR], 0x333333);
  assert.equal(root.attrs[ATTR_BORDER_COLOR], 0x1080E0);
  const rows = inspectRows(t, root.id);
  assert.equal(rows[0].chevron.attrs[ATTR_TEXT_COLOR], 0x1080E0);
  assert.equal(rows[0].labelText.attrs[ATTR_TEXT_COLOR], 0x1080E0);
  assert.equal(rows[0].detailText.attrs[ATTR_TEXT_COLOR], 0x666666);
  assert.equal(rows[1].labelText.attrs[ATTR_TEXT_COLOR], 0x20C060);
  assert.equal(rows[2].chevron.attrs[ATTR_TEXT_COLOR], 0x666666);
  assert.equal(rows[2].labelText.attrs[ATTR_TEXT_COLOR], 0xE02040);
});

// 11. Width resolution chain: props.width > style.width > declared[parent].width > __lumeScreen.w > 448.
check('11 resolves width via props.width > style.width > declared[parent].width > __lumeScreen.w > 448', () => {
  const s = boot(`
    var items = [{ label: 'root' }];
    globalThis._p = View({ style: { width: 340, height: 120, borderRadius: 0 } });
    globalThis._wProp   = lume.ui.shell.Tree({ parent: _p, items: items, width: 280, style: { width: 300 } });
    globalThis._wStyle  = lume.ui.shell.Tree({ parent: _p, items: items, style: { width: 300 } });
    globalThis._wParent = lume.ui.shell.Tree({ parent: _p, items: items });
    globalThis._wScreen = lume.ui.shell.Tree({ items: items });
    var origScreen = globalThis.__lumeScreen;
    globalThis.__lumeScreen = undefined;
    globalThis._wFallback = lume.ui.shell.Tree({ items: items });
    globalThis.__lumeScreen = origScreen;
  `, { screen: { w: 466, h: 466 } });
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  assert.equal(t.nodes.get(s.ctx._wProp).attrs[ATTR_WIDTH], 280);
  assert.equal(t.nodes.get(s.ctx._wStyle).attrs[ATTR_WIDTH], 300);
  assert.equal(t.nodes.get(s.ctx._wParent).attrs[ATTR_WIDTH], 340);
  assert.equal(t.nodes.get(s.ctx._wScreen).attrs[ATTR_WIDTH], 466);
  assert.equal(t.nodes.get(s.ctx._wFallback).attrs[ATTR_WIDTH], 448);
});

// 12. maxRows truncation policy: first maxRows data rows + 1 trailing non-interactive '...' row outside maxRows.
check('12 maxRows caps data rows and appends non-interactive textDim ellipsis row outside maxRows', () => {
  const s = boot(`
    var items = [
      { key: '1', label: 'one', children: [{ label: 'one-a' }] },
      { key: '2', label: 'two' },
      { key: '3', label: 'three' },
      { key: '4', label: 'four' }
    ];
    globalThis._cap2 = lume.ui.shell.Tree({ width: 400, items: items, maxRows: 2, onToggle: function () {} });
    globalThis._cap1 = lume.ui.shell.Tree({ width: 400, items: items, maxRows: 1 });
    globalThis._exact = lume.ui.shell.Tree({ width: 400, items: items, maxRows: 4 });
    globalThis._zero = lume.ui.shell.Tree({ width: 400, items: items, maxRows: 0 });
    globalThis._neg = lume.ui.shell.Tree({ width: 400, items: items, maxRows: -3 });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);

  const c2 = inspectRows(t, s.ctx._cap2);
  assert.equal(c2.length, 3, '2 data rows + 1 ellipsis row');
  assert.equal(t.nodes.get(s.ctx._cap2).attrs[ATTR_HEIGHT], 3 * 40);
  assert.deepEqual(c2.map(r => r.labelText.attrs[ATTR_TEXT]), ['one', 'two', '...']);
  assert.equal(c2[2].row.attrs[ATTR_Y], 2 * 40);
  assert.equal(c2[2].labelText.attrs[ATTR_TEXT_COLOR], TEXT_DIM);
  assert.equal(t.pressSet.has(c2[2].row.id), false, 'ellipsis row has zero press handler');

  const c1 = inspectRows(t, s.ctx._cap1);
  assert.equal(c1.length, 2, '1 data row + 1 ellipsis row');
  assert.deepEqual(c1.map(r => r.labelText.attrs[ATTR_TEXT]), ['one', '...']);

  assert.equal(inspectRows(t, s.ctx._exact).length, 4, 'no ellipsis when flat.length === maxRows');
  assert.equal(inspectRows(t, s.ctx._zero).length, 4, 'maxRows=0 means no cap');
  assert.equal(inspectRows(t, s.ctx._neg).length, 4, 'negative maxRows means no cap');
});

// 13. Bad/missing props and empty items return legal empty View without throwing.
check('13 missing/non-object props and empty/bad items return legal empty View without throwing', () => {
  const s = boot(`
    globalThis._ids = [
      lume.ui.shell.Tree(),
      lume.ui.shell.Tree(null),
      lume.ui.shell.Tree(42),
      lume.ui.shell.Tree('tree'),
      lume.ui.shell.Tree([1, 2]),
      lume.ui.shell.Tree({}),
      lume.ui.shell.Tree({ items: [] }),
      lume.ui.shell.Tree({ items: 'bad' }),
      lume.ui.shell.Tree({ items: [null, 42, { label: 123 }, { label: '' }] })
    ];
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  assert.equal(t.pressSet.size, 0);
  for (const id of s.ctx._ids) {
    const n = t.nodes.get(id);
    assert.equal(n.kind, NODE_VIEW);
    assert.equal(n.attrs[ATTR_WIDTH], 0);
    assert.equal(n.attrs[ATTR_HEIGHT], 0);
    assert.equal(n.attrs[ATTR_RADIUS], 0);
    assert.equal(n.attrs[ATTR_SCROLL_DIR], 0);
    assert.equal(directChildren(t, id).length, 0);
  }
});

// 14. Malformed items skipped with subtrees, bad expanded/numeric props fall back, cycles guarded.
check('14 skips bad items and their subtrees, falls back non-positive metrics and guards cyclic items', () => {
  const s = boot(`
    var cyclic = { key: 'cyc', label: 'loop' };
    cyclic.children = [cyclic];
    globalThis._tr = lume.ui.shell.Tree({
      width: 400,
      indent: -5,
      rowHeight: 0,
      fontSize: NaN,
      expanded: 'not-an-array',
      items: [
        null,
        { label: 123, children: [{ label: 'orphan' }] },
        { label: '', children: [{ label: 'orphan2' }] },
        { key: 'ok', label: 'valid', children: [{ label: 'hidden-child' }] }
      ]
    });
    globalThis._cyc = lume.ui.shell.Tree({
      width: 400,
      items: [cyclic],
      expanded: ['cyc']
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const rows = inspectRows(t, s.ctx._tr);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].labelText.attrs[ATTR_TEXT], 'valid');
  assert.equal(rows[0].row.attrs[ATTR_HEIGHT], 40, 'rowHeight fallback 40');
  assert.equal(rows[0].chevron.attrs[ATTR_WIDTH], 16, 'indent fallback 16');
  assert.equal(rows[0].labelText.attrs[ATTR_TEXT_FONT], 15, 'fontSize fallback 15');

  const cRows = inspectRows(t, s.ctx._cyc);
  assert.equal(cRows.length, 1, 'self-referential cycle halted safely');
  assert.equal(cRows[0].labelText.attrs[ATTR_TEXT], 'loop');
});

// 15. Style invariants: scroll:none, explicit borderRadius, longMode:dots, parent & style overrides.
check('15 sets scroll:none, explicit borderRadius on all Views, longMode:dots on Texts and honors parent/style', () => {
  const s = boot(`
    globalThis._host = View({ style: { width: 380, height: 240, borderRadius: 0 } });
    globalThis._tr = lume.ui.shell.Tree({
      parent: _host,
      width: 340,
      items: [
        { key: 'a', label: 'Alpha', detail: '2 items', children: [{ label: 'Beta' }] }
      ],
      expanded: ['a'],
      style: { x: 10, y: 12, width: 200, height: 999, borderRadius: 10 }
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._tr);
  assert.equal(root.parent, s.ctx._host);
  assert.equal(root.attrs[ATTR_X], 10);
  assert.equal(root.attrs[ATTR_Y], 12);
  assert.equal(root.attrs[ATTR_WIDTH], 340, 'props.width beats style.width');
  assert.equal(root.attrs[ATTR_HEIGHT], 80, 'computed height ignores style.height');
  assert.equal(root.attrs[ATTR_RADIUS], 10);
  for (const n of subtreeNodes(t, root.id)) {
    assert.equal(n.attrs[ATTR_SCROLL_DIR], 0, 'every node has scroll:none');
    if (n.kind === NODE_VIEW) {
      assert.equal(typeof n.attrs[ATTR_RADIUS], 'number', 'every View has explicit borderRadius');
    }
    if (n.kind === NODE_TEXT) {
      assert.equal(n.attrs[ATTR_TEXT_LONG_MODE], 1, 'every Text uses longMode:dots');
    }
  }
});

// 16. shell.dispose(root) removes full subtree, blocks post-dispose presses, and is idempotent.
check('16 shell.dispose(root) removes full subtree, blocks post-dispose presses and is idempotent', () => {
  const s = boot(`
    globalThis._hits = [];
    globalThis._tr = lume.ui.shell.Tree({
      width: 400,
      items: [
        { key: 'src', label: 'src/', detail: '1 item', children: [{ label: 'main.js' }] },
        { key: 'docs', label: 'docs/', children: [{ label: 'readme.md' }] }
      ],
      expanded: ['src'],
      onToggle: function (k, next) { _hits.push(k + ':' + next); }
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const tBefore = buildTree(s.messages);
  const rows = inspectRows(tBefore, s.ctx._tr);
  const allIds = subtreeNodes(tBefore, s.ctx._tr).map(n => n.id);
  assert.ok(allIds.length >= 8, 'full subtree present');

  vm.runInContext(`__lume_dispatchPress(${rows[0].row.id});`, s.ctx);
  assert.deepEqual(Array.from(s.ctx._hits), ['src:false']);

  const msgBefore = s.messages.length;
  vm.runInContext('lume.ui.shell.dispose(_tr);', s.ctx);
  const tAfter = buildTree(s.messages);
  for (const id of allIds) {
    assert.equal(tAfter.isAlive(id), false, 'node ' + id + ' removed after dispose');
  }

  vm.runInContext(`__lume_dispatchPress(${rows[0].row.id});`, s.ctx);
  assert.deepEqual(Array.from(s.ctx._hits), ['src:false'], 'post-dispose press blocked');

  const msgAfterFirst = s.messages.length;
  assert.ok(msgAfterFirst > msgBefore);
  vm.runInContext('lume.ui.shell.dispose(_tr);', s.ctx);
  assert.equal(s.messages.length, msgAfterFirst, 'second dispose is idempotent');
});

// 17. Consumer demo examples/tree_demo/app.js smoke: toggle row, EXPAND all/collapse all, WIDE 448/360.
check('17 tree_demo toggles rows with status/log, EXPAND expands/collapses all and WIDE toggles 448/360', () => {
  const demoSrc = fs.readFileSync('examples/tree_demo/app.js', 'utf8')
    .replace(/^import\s+['"][^'"]+['"];\s*/m, '');
  const s = boot(
    'globalThis._logs = []; lume.log = function (m) { _logs.push(String(m)); };\n' + demoSrc,
    { screen: { w: 480, h: 480 } }
  );
  assert.equal(s.ctx._err, undefined, 'demo boot error: ' + s.ctx._err);
  assert.ok(s.ctx.treeDemo, 'treeDemo exported');

  // Count total nodes across 3 levels in FILE_TREE (must be 10..14).
  function countTree(list) {
    let n = 0;
    for (const it of list) n += 1 + (Array.isArray(it.children) ? countTree(it.children) : 0);
    return n;
  }
  const totalNodes = countTree(s.ctx.treeDemo.items);
  assert.ok(totalNodes >= 10 && totalNodes <= 14, 'expected 10..14 nodes, got ' + totalNodes);

  // Initial state: OPEN 2/4 | W=448, 5 data rows + '...' = 6 rows.
  assert.equal(s.ctx.treeDemo.treeWidth(), 448);
  assert.equal(s.ctx.treeDemo.statusLine(), 'toggle: none');
  let t = buildTree(s.messages);
  let curId = s.ctx.treeDemo.getCurrentId();
  assert.equal(t.nodes.get(curId).attrs[ATTR_WIDTH], 448);
  let rows = inspectRows(t, curId);
  assert.equal(rows.length, 6);
  assert.equal(rows[0].labelText.attrs[ATTR_TEXT], 'src/');
  assert.equal(rows[5].labelText.attrs[ATTR_TEXT], '...');

  // Press 'runtime/' row (index 1, currently expanded -> collapse it).
  vm.runInContext(`__lume_dispatchPress(${rows[1].row.id});`, s.ctx);
  assert.equal(s.ctx.treeDemo.statusLine(), 'toggle: src/runtime');
  assert.ok(Array.from(s.ctx._logs).some(m => m.includes('src/runtime')));
  assert.deepEqual(Array.from(s.ctx.treeDemo.expandedKeys()), ['src']);

  // Press EXPAND -> expands all 4 folders.
  vm.runInContext('__lume_dispatchPress(treeDemo.expandBtn);', s.ctx);
  assert.equal(s.ctx.treeDemo.expandedKeys().length, 4);

  // Press EXPAND again -> collapses all (only 3 root rows rendered, no ellipsis).
  vm.runInContext('__lume_dispatchPress(treeDemo.expandBtn);', s.ctx);
  assert.equal(s.ctx.treeDemo.expandedKeys().length, 0);
  t = buildTree(s.messages);
  curId = s.ctx.treeDemo.getCurrentId();
  rows = inspectRows(t, curId);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map(r => r.labelText.attrs[ATTR_TEXT]), ['src/', 'docs/', 'package.json']);

  // Press WIDE -> width switches 448 -> 360 -> 448.
  vm.runInContext('__lume_dispatchPress(treeDemo.wideBtn);', s.ctx);
  assert.equal(s.ctx.treeDemo.treeWidth(), 360);
  t = buildTree(s.messages);
  assert.equal(t.nodes.get(s.ctx.treeDemo.getCurrentId()).attrs[ATTR_WIDTH], 360);

  vm.runInContext('__lume_dispatchPress(treeDemo.wideBtn);', s.ctx);
  assert.equal(s.ctx.treeDemo.treeWidth(), 448);
  t = buildTree(s.messages);
  assert.equal(t.nodes.get(s.ctx.treeDemo.getCurrentId()).attrs[ATTR_WIDTH], 448);
});

// 18. Consumer demo fallback when shell.Tree is absent.
check('18 tree_demo renders and logs tree n/a without throwing when shell.Tree is absent', () => {
  const demoSrc = fs.readFileSync('examples/tree_demo/app.js', 'utf8')
    .replace(/^import\s+['"][^'"]+['"];\s*/m, '');
  const sFb = boot(
    'globalThis._logs = []; lume.log = function (m) { _logs.push(String(m)); };\n' +
    'delete lume.ui.shell.Tree;\n' +
    demoSrc,
    { screen: { w: 480, h: 480 } }
  );
  assert.equal(sFb.ctx._err, undefined, 'fallback error: ' + sFb.ctx._err);
  assert.ok(Array.from(sFb.ctx._logs).includes('tree n/a'));
  assert.equal(sFb.ctx.treeDemo.statusLine(), 'tree n/a');
  const tFb = buildTree(sFb.messages);
  const allTexts = Array.from(tFb.nodes.values())
    .filter(n => n.kind === NODE_TEXT)
    .map(n => n.attrs[ATTR_TEXT]);
  assert.ok(allTexts.includes('tree n/a'));
});

console.log('PASS r372_tree ' + cases + '/' + cases + ' cases');
