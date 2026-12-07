/* r363 host harness for lume.ui.shell.DescriptionList:
 * pure View/Text key-value list (zero Canvas, zero timers, zero effects,
 * zero extra onPause subscriptions, zero firmware/prelude changes). Covers
 * export & defaults, width resolution priority (explicit / style / parent /
 * screen / 448 fallback), 40% floored label column with remainder absorbed by
 * the value column, exact style.x/style.width alignment across rows, text
 * typography / alignment / numeric stringification / empty-string values,
 * per-row tone overrides incl. hex and bad-tone fallback, zebra striping,
 * 1px textDim dividers and total height, empty & malformed inputs without
 * throwing, 32-item cap and >32 RangeError, maxHeight vertical scroll wrapper
 * vs plain View, idempotent shell.dispose(root) cleanup, parent & style
 * overrides, and examples/description_list_demo/app.js consumer smoke +
 * fallback. Standalone CommonJS, no node --test.
 *
 *   node tests/r363_description_list.js
 *
 * Host logic and node-tree assertions only -- on-device AMOLED visuals and
 * CO5300 contrast stay deferred to board bring-up. */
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
const ATTR_RADIUS = 12;
const ATTR_X = 18;
const ATTR_SCROLL_DIR = 20;
const ATTR_SCROLLBAR_MODE = 21;
const ATTR_TEXT_ALIGN = 53;
const ATTR_TEXT_FONT = 55;
const ATTR_TEXT_COLOR = 58;

let cases = 0;
function check(name, fn) {
  fn();
  cases++;
  console.log('PASS r363_description_list ' + name);
}

function boot(appJs, options) {
  return runApp(shell + '\n' + appJs, options);
}

function hexVal(hex) {
  return parseInt(hex.slice(1), 16);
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
  function descendants(rootId) {
    const out = [];
    const stack = [...(nodes.get(rootId)?.children || [])];
    while (stack.length) {
      const cid = stack.shift();
      out.push(cid);
      const cn = nodes.get(cid);
      if (cn) stack.push(...cn.children);
    }
    return out;
  }
  const live = [];
  for (const n of nodes.values()) if (isAlive(n.id)) live.push(n);
  return { nodes, removed, live, isAlive, descendants };
}

function flowContainer(tree, rootId) {
  const root = tree.nodes.get(rootId);
  if (root.attrs[ATTR_SCROLL_DIR] === 1) {
    const kids = root.children.map(id => tree.nodes.get(id))
      .filter(n => n && n.kind === NODE_VIEW);
    assert.equal(kids.length, 1, 'scroll root wraps exactly one content View');
    return kids[0];
  }
  return root;
}

function rowsOf(tree, rootId) {
  const c = flowContainer(tree, rootId);
  return c.children.map(id => tree.nodes.get(id))
    .filter(n => n && n.kind === NODE_VIEW && n.children.length === 2 &&
      n.children.every(cid => tree.nodes.get(cid).kind === NODE_TEXT));
}

function dividerNodesOf(tree, rootId) {
  const c = flowContainer(tree, rootId);
  return c.children.map(id => tree.nodes.get(id))
    .filter(n => n && n.kind === NODE_VIEW && n.attrs[ATTR_HEIGHT] === 1 &&
      n.children.length === 0);
}

function textNodesIn(tree, rootId) {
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

// 1. Export, View root, defaults, 0 Canvas, 0 timers, 0 effects, 0 extra onPause.
check('1 exports shell.DescriptionList with View root, defaults, 0 Canvas, 0 timers, 0 effects and 0 extra onPause', () => {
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
    globalThis._fnType = typeof lume.ui.shell.DescriptionList;
    globalThis._t = lume.ui.shell.DescriptionList({
      width: 400,
      items: [{ label: 'Board', value: 'ESP32-S3' }, { label: 'Flash', value: '16 MB' }]
    });
    globalThis._effectsAfter = __allEffects.length;
  `);
  assert.equal(s.ctx._fnType, 'function');
  assert.equal(s.ctx._pauseAdds, 0, 'DescriptionList must not register onPause hooks');
  assert.equal(s.ctx._timers, 0, 'DescriptionList must not allocate timers');
  assert.equal(s.ctx._effectsAfter, s.ctx._effectsBefore, 'DescriptionList must allocate 0 effects');
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._t);
  assert.ok(root, 'root node created');
  assert.equal(root.kind, NODE_VIEW);
  assert.equal(root.attrs[ATTR_FLEX_FLOW], 1, 'flexDirection column');
  assert.equal(root.attrs[ATTR_SCROLL_DIR], 0, 'no scroll by default');
  assert.equal(root.attrs[ATTR_WIDTH], 400);
  assert.equal(root.attrs[ATTR_HEIGHT], 2 * 36 + 1, '2 rows * 36 + 1 divider');
  assert.equal(t.live.filter(n => n.kind === NODE_CANVAS).length, 0, '0 Canvas nodes');
  assert.equal(rowsOf(t, root.id).length, 2);
  assert.equal(dividerNodesOf(t, root.id).length, 1);
});

// 2. Width resolution priority: explicit > style.width > parent > screen > 448.
check('2 width resolves explicit > style.width > parent width > screen width > 448 fallback', () => {
  const s = boot(`
    var p = View({ style: { width: 320, height: 200, padding: 0, gap: 0, borderRadius: 0 } });
    globalThis._explicit = lume.ui.shell.DescriptionList({ parent: p, width: 300, items: [{ label: 'A', value: 'B' }] });
    globalThis._fromStyle = lume.ui.shell.DescriptionList({ parent: p, style: { width: 280 }, items: [{ label: 'A', value: 'B' }] });
    globalThis._fromParent = lume.ui.shell.DescriptionList({ parent: p, items: [{ label: 'A', value: 'B' }] });
    globalThis._fromScreen = lume.ui.shell.DescriptionList({ items: [{ label: 'A', value: 'B' }] });
    var savedScreen = __lumeScreen;
    __lumeScreen = { w: 0, h: 0 };
    globalThis._fallback = lume.ui.shell.DescriptionList({ items: [{ label: 'A', value: 'B' }] });
    __lumeScreen = savedScreen;
  `);
  const t = buildTree(s.messages);
  assert.equal(t.nodes.get(s.ctx._explicit).attrs[ATTR_WIDTH], 300);
  assert.equal(t.nodes.get(s.ctx._fromStyle).attrs[ATTR_WIDTH], 280);
  assert.equal(t.nodes.get(s.ctx._fromParent).attrs[ATTR_WIDTH], 320);
  assert.equal(t.nodes.get(s.ctx._fromScreen).attrs[ATTR_WIDTH], 480);
  assert.equal(t.nodes.get(s.ctx._fallback).attrs[ATTR_WIDTH], 448);
});

// 3. Auto 40% floored label column; odd remainder goes to value column; explicit cap.
check('3 label width defaults to floor(40% of content), explicit labelWidth is floored and clamped', () => {
  const s = boot(`
    globalThis._auto = lume.ui.shell.DescriptionList({ width: 449, items: [{ label: 'A', value: 'B' }] });
    globalThis._fixed = lume.ui.shell.DescriptionList({ width: 400, labelWidth: 100, items: [{ label: 'A', value: 'B' }] });
    globalThis._huge = lume.ui.shell.DescriptionList({ width: 400, labelWidth: 999, items: [{ label: 'A', value: 'B' }] });
    globalThis._tiny = lume.ui.shell.DescriptionList({ width: 1, items: [{ label: 'A', value: 'B' }] });
  `);
  const t = buildTree(s.messages);
  function pair(rootId) {
    const row = rowsOf(t, rootId)[0];
    const kids = row.children.map(id => t.nodes.get(id));
    return {
      xs: kids.map(n => n.attrs[ATTR_X]),
      widths: kids.map(n => n.attrs[ATTR_WIDTH]),
      total: t.nodes.get(rootId).attrs[ATTR_WIDTH]
    };
  }
  const auto = pair(s.ctx._auto);
  assert.deepEqual(auto.xs, [0, 179], 'floor(449 * 0.4) = 179');
  assert.deepEqual(auto.widths, [179, 270], 'value column absorbs remainder');
  assert.equal(auto.widths[0] + auto.widths[1], auto.total, 'columns fill content exactly');
  const fixed = pair(s.ctx._fixed);
  assert.deepEqual(fixed.xs, [0, 100]);
  assert.deepEqual(fixed.widths, [100, 300]);
  const huge = pair(s.ctx._huge);
  assert.deepEqual(huge.xs, [0, 400]);
  assert.deepEqual(huge.widths, [400, 0], 'labelWidth clamped to content width');
  const tiny = pair(s.ctx._tiny);
  assert.deepEqual(tiny.widths, [1, 0], 'minimum label width 1');
});

// 4. Exact style.x / style.width equality across every row.
check('4 every row uses identical label and value style.x / style.width', () => {
  const s = boot(`
    globalThis._t = lume.ui.shell.DescriptionList({
      width: 400,
      labelWidth: 137,
      items: [
        { label: 'R1', value: '1' },
        { label: 'R2', value: '2' },
        { label: 'R3', value: '3' }
      ]
    });
  `);
  const t = buildTree(s.messages);
  const rows = rowsOf(t, s.ctx._t);
  assert.equal(rows.length, 3);
  for (const row of rows) {
    const kids = row.children.map(id => t.nodes.get(id));
    assert.deepEqual(kids.map(n => n.kind), [NODE_TEXT, NODE_TEXT], 'row = View + two Text');
    assert.deepEqual(kids.map(n => n.attrs[ATTR_X]), [0, 137], 'x identical on every row');
    assert.deepEqual(kids.map(n => n.attrs[ATTR_WIDTH]), [137, 263], 'width identical on every row');
    assert.equal(kids[0].attrs[ATTR_WIDTH] + kids[1].attrs[ATTR_WIDTH], 400, 'no gap / overflow');
    assert.equal(row.attrs[ATTR_FLEX_FLOW], 0, 'row flexDirection row');
    assert.equal(row.attrs[ATTR_FLEX_CROSS_ALIGN], 2, 'row alignItems center');
  }
});

// 5. Text typography, numeric stringification and empty-string values.
check('5 label uses textDim/14px/left, value uses text/14px, numbers stringify and empty strings stay visible', () => {
  const s = boot(`
    globalThis._t = lume.ui.shell.DescriptionList({
      width: 400,
      items: [
        { label: 'RSSI', value: -52 },
        { label: 'Uptime', value: 3725 },
        { label: 'Blank', value: '' }
      ]
    });
  `);
  const t = buildTree(s.messages);
  const rows = rowsOf(t, s.ctx._t);
  assert.equal(rows.length, 3);
  const expected = [
    ['RSSI', '-52'],
    ['Uptime', '3725'],
    ['Blank', '']
  ];
  for (let i = 0; i < rows.length; i++) {
    const kids = rows[i].children.map(id => t.nodes.get(id));
    assert.equal(kids[0].attrs[ATTR_TEXT], expected[i][0]);
    assert.equal(kids[1].attrs[ATTR_TEXT], expected[i][1], 'value text stringified');
    assert.equal(kids[0].attrs[ATTR_TEXT_FONT], 14);
    assert.equal(kids[1].attrs[ATTR_TEXT_FONT], 14);
    assert.equal(kids[0].attrs[ATTR_TEXT_COLOR], hexVal('#9EB3C6'));
    assert.equal(kids[1].attrs[ATTR_TEXT_COLOR], hexVal('#F2F7FB'));
    assert.equal(kids[0].attrs[ATTR_TEXT_ALIGN], 0, 'label always left');
    assert.equal(kids[1].attrs[ATTR_TEXT_ALIGN], 2, 'value right by default');
  }
});

// 6. valueAlign right / left and invalid fallback; label always left.
check('6 valueAlign switches right/left while label stays left and invalid falls back to right', () => {
  const s = boot(`
    globalThis._right = lume.ui.shell.DescriptionList({ width: 400, valueAlign: 'right', items: [{ label: 'A', value: '1' }] });
    globalThis._left = lume.ui.shell.DescriptionList({ width: 400, valueAlign: 'left', items: [{ label: 'A', value: '1' }] });
    globalThis._bad = lume.ui.shell.DescriptionList({ width: 400, valueAlign: 'center', items: [{ label: 'A', value: '1' }] });
  `);
  const t = buildTree(s.messages);
  for (const [id, expected] of [[s.ctx._right, 2], [s.ctx._left, 0], [s.ctx._bad, 2]]) {
    const kids = rowsOf(t, id)[0].children.map(cid => t.nodes.get(cid));
    assert.equal(kids[0].attrs[ATTR_TEXT_ALIGN], 0);
    assert.equal(kids[1].attrs[ATTR_TEXT_ALIGN], expected);
  }
});

// 7. All label tones, hex override, bad-tone fallback and theme repaint.
check('7 tone maps whitelist, #RRGGBB and bad values to resolved theme colors', () => {
  const s = boot(`
    globalThis._t = lume.ui.shell.DescriptionList({
      width: 400,
      items: [
        { label: 'Default', value: '1' },
        { label: 'Text', value: '2', tone: 'text' },
        { label: 'Accent', value: '3', tone: 'accent' },
        { label: 'Danger', value: '4', tone: 'danger' },
        { label: 'Success', value: '5', tone: 'success' },
        { label: 'Hex', value: '6', tone: '#aabbcc' },
        { label: 'Bad', value: '7', tone: 'warning' },
        { label: 'BadType', value: '8', tone: 42 }
      ]
    });
    lume.theme.set({
      colors: {
        bg: '#081018', primary: '#081018', surface: '#122030', surfaceAlt: '#203040',
        text: '#445566', textDim: '#112233', accent: '#778899', danger: '#AABBCC', success: '#DDEEFF'
      }
    });
    globalThis._custom = lume.ui.shell.DescriptionList({
      width: 400,
      items: [
        { label: 'D', value: '1' },
        { label: 'A', value: '2', tone: 'accent' },
        { label: 'X', value: '3', tone: '#010203' }
      ]
    });
  `);
  const t = buildTree(s.messages);
  const defaultColors = rowsOf(t, s.ctx._t).map(r => t.nodes.get(r.children[0]).attrs[ATTR_TEXT_COLOR]);
  assert.deepEqual(defaultColors, [
    hexVal('#9EB3C6'), hexVal('#F2F7FB'), hexVal('#40D8B0'), hexVal('#FF6B79'),
    hexVal('#40D8B0'), hexVal('#AABBCC'), hexVal('#9EB3C6'), hexVal('#9EB3C6')
  ]);
  const customColors = rowsOf(t, s.ctx._custom).map(r => t.nodes.get(r.children[0]).attrs[ATTR_TEXT_COLOR]);
  assert.deepEqual(customColors, [hexVal('#112233'), hexVal('#778899'), hexVal('#010203')]);
});

// 8. Zebra striping on odd rows with center-aligned row content.
check('8 striped paints odd rows surfaceAlt and leaves even rows unainted', () => {
  const s = boot(`
    globalThis._t = lume.ui.shell.DescriptionList({
      width: 400,
      striped: true,
      items: [
        { label: 'R0', value: '0' }, { label: 'R1', value: '1' },
        { label: 'R2', value: '2' }, { label: 'R3', value: '3' }
      ]
    });
  `);
  const t = buildTree(s.messages);
  const rows = rowsOf(t, s.ctx._t);
  assert.equal(rows.length, 4);
  assert.deepEqual(rows.map(r => r.attrs[ATTR_BG_COLOR]), [
    undefined, hexVal('#1C3449'), undefined, hexVal('#1C3449')
  ]);
  for (const r of rows) {
    assert.equal(r.attrs[ATTR_HEIGHT], 36);
    assert.equal(r.attrs[ATTR_FLEX_CROSS_ALIGN], 2);
  }
});

// 9. Dividers: 1px textDim between rows, counted in total height but not rowHeight.
check('9 dividers insert 1px textDim lines between rows and add to total height', () => {
  const s = boot(`
    globalThis._with = lume.ui.shell.DescriptionList({
      width: 400,
      items: [{ label: 'A', value: '1' }, { label: 'B', value: '2' }, { label: 'C', value: '3' }]
    });
    globalThis._without = lume.ui.shell.DescriptionList({
      width: 400,
      dividers: false,
      items: [{ label: 'A', value: '1' }, { label: 'B', value: '2' }, { label: 'C', value: '3' }]
    });
  `);
  const t = buildTree(s.messages);
  const divs = dividerNodesOf(t, s.ctx._with);
  assert.equal(divs.length, 2);
  for (const d of divs) {
    assert.equal(d.attrs[ATTR_WIDTH], 400);
    assert.equal(d.attrs[ATTR_HEIGHT], 1);
    assert.equal(d.attrs[ATTR_BG_COLOR], hexVal('#9EB3C6'));
  }
  assert.equal(t.nodes.get(s.ctx._with).attrs[ATTR_HEIGHT], 3 * 36 + 2);
  assert.equal(dividerNodesOf(t, s.ctx._without).length, 0);
  assert.equal(t.nodes.get(s.ctx._without).attrs[ATTR_HEIGHT], 3 * 36);
});

// 10. Missing / non-array / empty / all-bad items render a single dim 'No items' line.
check('10 missing, non-array, empty and all-bad items render a dim 13px No items line without throwing', () => {
  const s = boot(`
    globalThis._cases = [
      lume.ui.shell.DescriptionList(),
      lume.ui.shell.DescriptionList(null),
      lume.ui.shell.DescriptionList({ items: null }),
      lume.ui.shell.DescriptionList({ items: 'not-an-array' }),
      lume.ui.shell.DescriptionList({ items: [] }),
      lume.ui.shell.DescriptionList({ items: [null, 7, 'x', {}, { label: '  ' }] })
    ];
  `);
  const t = buildTree(s.messages);
  for (const rootId of s.ctx._cases) {
    const root = t.nodes.get(rootId);
    assert.ok(root && root.kind === NODE_VIEW, 'returns a valid View root');
    const texts = textNodesIn(t, rootId);
    assert.equal(texts.length, 1, 'exactly one text line');
    assert.equal(texts[0].attrs[ATTR_TEXT], 'No items');
    assert.equal(texts[0].attrs[ATTR_TEXT_FONT], 13);
    assert.equal(texts[0].attrs[ATTR_TEXT_COLOR], hexVal('#9EB3C6'));
    assert.equal(root.attrs[ATTR_HEIGHT], 36);
    assert.equal(dividerNodesOf(t, rootId).length, 0);
  }
});

// 11. 32-item cap and RangeError beyond.
check('11 accepts 32 items and throws RangeError on the 33rd item', () => {
  const s = boot(`
    var items = [];
    for (var i = 0; i < 32; i++) items.push({ label: 'K' + i, value: i });
    globalThis._ok = lume.ui.shell.DescriptionList({ width: 400, items: items });
    items.push({ label: 'K32', value: 32 });
    globalThis._err = '';
    try { lume.ui.shell.DescriptionList({ width: 400, items: items }); }
    catch (e) { globalThis._err = e.name + ': ' + e.message; }
  `);
  assert.ok(s.ctx._err.startsWith('RangeError:'), 'RangeError thrown: ' + s.ctx._err);
  const t = buildTree(s.messages);
  assert.equal(rowsOf(t, s.ctx._ok).length, 32);
});

// 12. Malformed items are skipped without throwing.
check('12 non-object items, blank/non-string labels are skipped while valid rows remain', () => {
  const s = boot(`
    globalThis._t = lume.ui.shell.DescriptionList({
      width: 400,
      items: [
        null, 7, 'bad', [], {},
        { label: '   ', value: 'x' },
        { label: 5, value: 'x' },
        { label: 'Good', value: 0 },
        { label: ' OK ', value: '' }
      ]
    });
  `);
  const t = buildTree(s.messages);
  const rows = rowsOf(t, s.ctx._t);
  assert.equal(rows.length, 2, 'only two valid rows');
  assert.deepEqual(rows.map(r => t.nodes.get(r.children[0]).attrs[ATTR_TEXT]), ['Good', ' OK ']);
  assert.deepEqual(rows.map(r => t.nodes.get(r.children[1]).attrs[ATTR_TEXT]), ['0', '']);
  assert.equal(t.nodes.get(s.ctx._t).attrs[ATTR_HEIGHT], 2 * 36 + 1);
});

// 13. maxHeight wrapping with the existing scroll contract vs plain View.
check('13 maxHeight wraps overlong content in a vertical auto-scroll container else returns plain View', () => {
  const s = boot(`
    function makeItems() {
      var out = [];
      for (var i = 0; i < 5; i++) out.push({ label: 'K' + i, value: i });
      return out;
    }
    globalThis._scrolled = lume.ui.shell.DescriptionList({ width: 400, rowHeight: 20, maxHeight: 60, items: makeItems() });
    globalThis._plain = lume.ui.shell.DescriptionList({ width: 400, rowHeight: 20, maxHeight: 200, items: makeItems() });
    globalThis._none = lume.ui.shell.DescriptionList({ width: 400, rowHeight: 20, maxHeight: 0, items: makeItems() });
  `);
  const t = buildTree(s.messages);
  const scrolledRoot = t.nodes.get(s.ctx._scrolled);
  assert.equal(scrolledRoot.attrs[ATTR_SCROLL_DIR], 1, 'scroll vertical');
  assert.equal(scrolledRoot.attrs[ATTR_SCROLLBAR_MODE], 1, 'scrollbar auto');
  assert.equal(scrolledRoot.attrs[ATTR_HEIGHT], 60);
  assert.equal(scrolledRoot.attrs[ATTR_WIDTH], 400);
  const content = flowContainer(t, scrolledRoot.id);
  assert.equal(content.attrs[ATTR_HEIGHT], 5 * 20 + 4, '5 rows + 4 dividers');
  assert.equal(rowsOf(t, scrolledRoot.id).length, 5);
  for (const rootId of [s.ctx._plain, s.ctx._none]) {
    const root = t.nodes.get(rootId);
    assert.equal(root.attrs[ATTR_SCROLL_DIR], 0, 'plain View, no scrolling');
    assert.equal(root.attrs[ATTR_HEIGHT], 5 * 20 + 4);
    assert.equal(rowsOf(t, rootId).length, 5);
  }
});

// 14. shell.dispose removes the whole subtree and is idempotent.
check('14 shell.dispose removes every node of plain, scroll and empty roots and is idempotent', () => {
  const s = boot(`
    function makeItems() {
      var out = [];
      for (var i = 0; i < 4; i++) out.push({ label: 'K' + i, value: i });
      return out;
    }
    globalThis._plain = lume.ui.shell.DescriptionList({ width: 400, items: makeItems() });
    globalThis._scroll = lume.ui.shell.DescriptionList({ width: 400, rowHeight: 20, maxHeight: 50, items: makeItems() });
    globalThis._empty = lume.ui.shell.DescriptionList();
  `);
  const before = buildTree(s.messages);
  const ids = [s.ctx._plain, s.ctx._scroll, s.ctx._empty];
  const desc = ids.map(id => before.descendants(id));
  assert.ok(desc.every(d => d.length > 0));
  vm.runInContext(
    'lume.ui.shell.dispose(_plain); lume.ui.shell.dispose(_scroll); lume.ui.shell.dispose(_empty);', s.ctx);
  const after = buildTree(s.messages);
  for (let i = 0; i < ids.length; i++) {
    assert.equal(after.isAlive(ids[i]), false, 'root removed ' + ids[i]);
    for (const cid of desc[i]) assert.equal(after.isAlive(cid), false, 'descendant removed ' + cid);
  }
  const countBefore = s.messages.length;
  vm.runInContext(
    'lume.ui.shell.dispose(_plain); lume.ui.shell.dispose(_scroll); lume.ui.shell.dispose(_empty);', s.ctx);
  assert.equal(s.messages.length, countBefore, 'second dispose is idempotent');
});

// 15. parent mounting and props.style override work cleanly.
check('15 parent mounting and props.style override apply with highest priority', () => {
  const s = boot(`
    globalThis._host = View({ style: { width: 320, height: 200, padding: 0, gap: 0, borderRadius: 0 } });
    globalThis._t = lume.ui.shell.DescriptionList({
      parent: _host,
      items: [{ label: 'K', value: 'V' }],
      style: { background: '#112233', borderRadius: 8 }
    });
  `);
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._t);
  assert.equal(root.parent, s.ctx._host);
  assert.equal(root.attrs[ATTR_WIDTH], 320, 'inherits host parent width');
  assert.equal(root.attrs[ATTR_BG_COLOR], hexVal('#112233'));
  assert.equal(root.attrs[ATTR_RADIUS], 8);
});

// 16. rowHeight / labelFontSize / valueFontSize overrides.
check('16 rowHeight and per-column font sizes are honored', () => {
  const s = boot(`
    globalThis._t = lume.ui.shell.DescriptionList({
      width: 400,
      rowHeight: 24,
      labelFontSize: 11,
      valueFontSize: 17,
      items: [{ label: 'A', value: 'B' }, { label: 'C', value: 'D' }]
    });
  `);
  const t = buildTree(s.messages);
  assert.equal(t.nodes.get(s.ctx._t).attrs[ATTR_HEIGHT], 2 * 24 + 1);
  const rows = rowsOf(t, s.ctx._t);
  assert.equal(rows[0].attrs[ATTR_HEIGHT], 24);
  const kids = rows[0].children.map(cid => t.nodes.get(cid));
  assert.equal(kids[0].attrs[ATTR_TEXT_FONT], 11);
  assert.equal(kids[1].attrs[ATTR_TEXT_FONT], 17);
});

// 17. Numeric coercion covers zero, negative and fractional values.
check('17 zero, negative and fractional numeric values stringify verbatim', () => {
  const s = boot(`
    globalThis._t = lume.ui.shell.DescriptionList({
      width: 400,
      items: [
        { label: 'Z', value: 0 }, { label: 'N', value: -5 },
        { label: 'F', value: 3.5 }, { label: 'E', value: 1e3 }
      ]
    });
  `);
  const t = buildTree(s.messages);
  const values = rowsOf(t, s.ctx._t).map(r => t.nodes.get(r.children[1]).attrs[ATTR_TEXT]);
  assert.deepEqual(values, ['0', '-5', '3.5', '1000']);
});

// 18. Consumer app examples/description_list_demo/app.js smoke + fallback.
check('18 description_list_demo cycles 3 lists, toggles ALIGN/STRIPED and handles missing DescriptionList', () => {
  const appSrc = fs.readFileSync('examples/description_list_demo/app.js', 'utf8');
  assert.equal(/[^\x00-\x7F]/.test(appSrc), false, 'description_list_demo must stay pure ASCII');
  const stripped = appSrc.replace(/^\s*import\s+['"][^'"]+['"];\s*$/m, '');
  const s = boot(stripped);
  const t0 = buildTree(s.messages);
  assert.equal(t0.live.filter(n => n.kind === NODE_CANVAS).length, 0, 'demo uses 0 Canvas');
  assert.equal(s.ctx.descriptionListDemo.listIdx(), 0);
  assert.equal(s.ctx.descriptionListDemo.valueAlign(), 'right');
  assert.equal(s.ctx.descriptionListDemo.striped(), false);
  assert.equal(s.ctx.descriptionListDemo.statusLine(), 'DEVICE | ALIGN: RIGHT | STRIPED: OFF');

  const firstId = s.ctx.descriptionListDemo.getCurrentId();
  assert.ok(firstId > 0);
  assert.equal(rowsOf(t0, firstId).length, 8, 'Device info has 8 rows');
  assert.equal(t0.nodes.get(firstId).attrs[ATTR_WIDTH], 424);

  vm.runInContext('__lume_dispatchPress(descriptionListDemo.cycleBtn);', s.ctx);
  assert.equal(s.ctx.descriptionListDemo.listIdx(), 1);
  assert.equal(s.ctx.descriptionListDemo.statusLine(), 'NETWORK | ALIGN: RIGHT | STRIPED: OFF');
  const secondId = s.ctx.descriptionListDemo.getCurrentId();
  const t1 = buildTree(s.messages);
  assert.equal(t1.isAlive(firstId), false, 'previous list disposed on CYCLE');
  assert.equal(rowsOf(t1, secondId).length, 5, 'Network has 5 rows');
  const netValues = rowsOf(t1, secondId).map(r => t1.nodes.get(r.children[1]).attrs[ATTR_TEXT]);
  assert.deepEqual(netValues, ['lume-lab', '192.168.1.44', '-52', '3725', '0.9.4']);

  vm.runInContext('__lume_dispatchPress(descriptionListDemo.cycleBtn);', s.ctx);
  const thirdId = s.ctx.descriptionListDemo.getCurrentId();
  const t2 = buildTree(s.messages);
  assert.equal(rowsOf(t2, thirdId).length, 6, 'About has 6 rows');
  vm.runInContext('__lume_dispatchPress(descriptionListDemo.cycleBtn);', s.ctx);
  assert.equal(s.ctx.descriptionListDemo.listIdx(), 0);

  vm.runInContext('__lume_dispatchPress(descriptionListDemo.alignBtn);', s.ctx);
  assert.equal(s.ctx.descriptionListDemo.valueAlign(), 'left');
  const alignedId = s.ctx.descriptionListDemo.getCurrentId();
  const t3 = buildTree(s.messages);
  assert.equal(t3.nodes.get(rowsOf(t3, alignedId)[0].children[1]).attrs[ATTR_TEXT_ALIGN], 0);
  assert.equal(s.ctx.descriptionListDemo.statusLine(), 'DEVICE | ALIGN: LEFT | STRIPED: OFF');

  vm.runInContext('__lume_dispatchPress(descriptionListDemo.stripedBtn);', s.ctx);
  assert.equal(s.ctx.descriptionListDemo.striped(), true);
  const stripedId = s.ctx.descriptionListDemo.getCurrentId();
  const t4 = buildTree(s.messages);
  const stripedRows = rowsOf(t4, stripedId);
  assert.equal(t4.nodes.get(stripedRows[1].children[0]).attrs[ATTR_BG_COLOR], undefined);
  assert.equal(stripedRows[1].attrs[ATTR_BG_COLOR], hexVal('#1C3449'), 'odd row is striped');
  assert.equal(s.ctx.descriptionListDemo.statusLine(), 'DEVICE | ALIGN: LEFT | STRIPED: ON');

  const fbLogs = [];
  const fb = runApp(shell + '\ndelete lume.ui.shell.DescriptionList;\n' + stripped, {
    onLog: (...args) => fbLogs.push(args.join(' '))
  });
  assert.ok(fbLogs.some(l => l.indexOf('list n/a') >= 0), 'fallback logs list n/a');
  const fbTree = buildTree(fb.messages);
  assert.ok(
    fbTree.live.some(n => n.kind === NODE_TEXT && n.attrs[ATTR_TEXT] === 'list n/a'),
    'fallback renders list n/a text'
  );
});

console.log('ALL ' + cases + ' r363_description_list checks passed');
