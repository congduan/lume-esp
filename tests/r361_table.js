/* r361 host harness for lume.ui.shell.Table:
 * pure View/Text static data table (zero Canvas, zero timers, zero effects,
 * zero extra onPause subscriptions, zero firmware/prelude changes). Covers
 * export & defaults, width resolution priority (explicit / style / parent /
 * screen / 448 fallback), fixed + auto column width allocation with floor +
 * last-auto remainder and exact style.x alignment across header and body rows,
 * textAlign & no numeric type guessing, header vs body typography and
 * headerless tables, short-row padding / long-row truncation / malformed row
 * coercion, empty rows 'No data' placeholder, zebra striping, all 4 row tones
 * with r360 EmptyState contrast ink rule, 1px textDim dividers & total height,
 * maxHeight vertical scroll wrapper vs plain View, empty/bad props & >6 column
 * RangeError, idempotent shell.dispose(root) cleanup, parent & style overrides,
 * and examples/table_demo/app.js consumer smoke + fallback.
 * Standalone CommonJS, no node --test.
 *
 *   node tests/r361_table.js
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
const ATTR_RADIUS = 12;
const ATTR_X = 18;
const ATTR_Y = 19;
const ATTR_SCROLL_DIR = 20;
const ATTR_SCROLLBAR_MODE = 21;
const ATTR_TEXT_ALIGN = 53;
const ATTR_TEXT_FONT = 55;
const ATTR_TEXT_COLOR = 58;

let cases = 0;
function check(name, fn) {
  fn();
  cases++;
  console.log('PASS r361_table ' + name);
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

function rowNodesOf(tree, containerId) {
  const container = tree.nodes.get(containerId);
  return container.children
    .map(id => tree.nodes.get(id))
    .filter(n => n && n.kind === NODE_VIEW && n.attrs[ATTR_HEIGHT] > 1);
}

function dividerNodesOf(tree, containerId) {
  const container = tree.nodes.get(containerId);
  return container.children
    .map(id => tree.nodes.get(id))
    .filter(n => n && n.kind === NODE_VIEW && n.attrs[ATTR_HEIGHT] === 1);
}

// 1. Export, View root, defaults, 0 Canvas, 0 timers, 0 effects, 0 extra onPause.
check('1 exports shell.Table with View root, defaults, 0 Canvas, 0 timers, 0 effects and 0 extra onPause', () => {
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
    globalThis._fnType = typeof lume.ui.shell.Table;
    globalThis._t = lume.ui.shell.Table({
      columns: [
        { label: 'KEY' },
        { label: 'VAL', align: 'right' }
      ],
      rows: [
        { cells: ['CPU', '240MHz'] },
        { cells: ['RAM', '8MB'] }
      ]
    });
    globalThis._effectsAfter = __allEffects.length;
  `);
  assert.equal(s.ctx._fnType, 'function');
  assert.equal(s.ctx._pauseAdds, 0, 'Table must not register onPause hooks');
  assert.equal(s.ctx._timers, 0, 'Table must not allocate timers');
  assert.equal(s.ctx._effectsAfter, s.ctx._effectsBefore, 'Table must allocate 0 effects');
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._t);
  assert.ok(root, 'root node created');
  assert.equal(root.kind, NODE_VIEW);
  assert.equal(root.attrs[ATTR_FLEX_FLOW], 1, 'flexDirection column');
  assert.equal(root.attrs[ATTR_SCROLL_DIR], 0, 'no scroll by default');
  assert.equal(root.attrs[ATTR_HEIGHT], 3 * 44 + 2, '3 rows * 44 + 2 dividers');
  assert.equal(t.live.filter(n => n.kind === NODE_CANVAS).length, 0, '0 Canvas nodes');
  const rows = rowNodesOf(t, root.id);
  const divs = dividerNodesOf(t, root.id);
  assert.equal(rows.length, 3, '1 header + 2 body rows');
  assert.equal(divs.length, 2, '2 dividers by default');
  const headerCell0Text = t.nodes.get(t.nodes.get(rows[0].children[0]).children[0]);
  const bodyCell0Text = t.nodes.get(t.nodes.get(rows[1].children[0]).children[0]);
  assert.equal(headerCell0Text.attrs[ATTR_TEXT_FONT], 13, 'default headerFontSize 13');
  assert.equal(headerCell0Text.attrs[ATTR_TEXT_COLOR], hexVal('#9EB3C6'), 'header uses textDim');
  assert.equal(bodyCell0Text.attrs[ATTR_TEXT_FONT], 15, 'default bodyFontSize 15');
  assert.equal(bodyCell0Text.attrs[ATTR_TEXT_COLOR], hexVal('#F2F7FB'), 'body uses text');
});

// 2. Width resolution priority: explicit width > style.width > parent width > screen width > 448 fallback.
check('2 width resolves explicit > style.width > parent width > screen width > 448 fallback', () => {
  const s = boot(`
    var p = View({ style: { width: 320, height: 200, padding: 0, gap: 0, borderRadius: 0 } });
    globalThis._explicit = lume.ui.shell.Table({ parent: p, width: 300, columns: [{ label: 'A' }] });
    globalThis._fromStyle = lume.ui.shell.Table({ parent: p, style: { width: 280 }, columns: [{ label: 'A' }] });
    globalThis._fromParent = lume.ui.shell.Table({ parent: p, columns: [{ label: 'A' }] });
    globalThis._fromScreen = lume.ui.shell.Table({ columns: [{ label: 'A' }] });
    var savedScreen = __lumeScreen;
    __lumeScreen = { w: 0, h: 0 };
    globalThis._fallback = lume.ui.shell.Table({ columns: [{ label: 'A' }] });
    __lumeScreen = savedScreen;
  `);
  const t = buildTree(s.messages);
  assert.equal(t.nodes.get(s.ctx._explicit).attrs[ATTR_WIDTH], 300);
  assert.equal(t.nodes.get(s.ctx._fromStyle).attrs[ATTR_WIDTH], 280);
  assert.equal(t.nodes.get(s.ctx._fromParent).attrs[ATTR_WIDTH], 320);
  assert.equal(t.nodes.get(s.ctx._fromScreen).attrs[ATTR_WIDTH], 480);
  assert.equal(t.nodes.get(s.ctx._fallback).attrs[ATTR_WIDTH], 448);
});

// 3. Column width allocation (fixed + auto + Math.floor + remainder) and exact x alignment across rows.
check('3 fixed/auto widths floor remainder into last auto col and align style.x identically across rows', () => {
  const s = boot(`
    globalThis._allAuto = lume.ui.shell.Table({
      width: 448,
      columns: [{ label: 'C0' }, { label: 'C1' }, { label: 'C2' }],
      rows: [
        { cells: ['A', 'B', 'C'] },
        { cells: ['D', 'E', 'F'] }
      ]
    });
    globalThis._mixed = lume.ui.shell.Table({
      width: 360,
      columns: [
        { label: 'ID', width: 70 },
        { label: 'NAME' },
        { label: 'TAG' },
        { label: 'VAL' }
      ],
      rows: [
        { cells: ['1', 'ALPHA', 'OK', '100'] },
        { cells: ['2', 'BETA', 'WARN', '200'] }
      ]
    });
    globalThis._autoThenFixed = lume.ui.shell.Table({
      width: 449,
      columns: [
        { label: 'A' },
        { label: 'B' },
        { label: 'FIX', width: 100 }
      ],
      rows: [{ cells: ['x', 'y', 'z'] }]
    });
  `);
  const t = buildTree(s.messages);

  // All auto: 448 / 3 = 149 rem 1 -> [149, 149, 150], x = [0, 149, 298].
  const autoRows = rowNodesOf(t, s.ctx._allAuto);
  assert.equal(autoRows.length, 3);
  const expectedAutoW = [149, 149, 150];
  const expectedAutoX = [0, 149, 298];
  for (const r of autoRows) {
    assert.equal(r.children.length, 3);
    for (let c = 0; c < 3; c++) {
      const cell = t.nodes.get(r.children[c]);
      assert.equal(cell.attrs[ATTR_WIDTH], expectedAutoW[c], 'allAuto width col ' + c);
      assert.equal(cell.attrs[ATTR_X], expectedAutoX[c], 'allAuto x col ' + c);
    }
  }

  // Fixed + 3 auto: 360 - 70 = 290; 290 / 3 = 96 rem 2 -> [70, 96, 96, 98], x = [0, 70, 166, 262].
  const mixedRows = rowNodesOf(t, s.ctx._mixed);
  assert.equal(mixedRows.length, 3);
  const expectedMixW = [70, 96, 96, 98];
  const expectedMixX = [0, 70, 166, 262];
  for (let ri = 0; ri < mixedRows.length; ri++) {
    const r = mixedRows[ri];
    for (let c = 0; c < 4; c++) {
      const cell = t.nodes.get(r.children[c]);
      assert.equal(cell.attrs[ATTR_WIDTH], expectedMixW[c], 'mixed width row ' + ri + ' col ' + c);
      assert.equal(cell.attrs[ATTR_X], expectedMixX[c], 'mixed x row ' + ri + ' col ' + c);
      // Assert every body row matches header x strictly.
      const headerCell = t.nodes.get(mixedRows[0].children[c]);
      assert.equal(cell.attrs[ATTR_X], headerCell.attrs[ATTR_X]);
    }
  }

  // Auto + auto + fixed(100) in 449: remaining 349 -> [174, 175, 100], x = [0, 174, 349].
  const afRows = rowNodesOf(t, s.ctx._autoThenFixed);
  const afW = afRows[0].children.map(cid => t.nodes.get(cid).attrs[ATTR_WIDTH]);
  const afX = afRows[0].children.map(cid => t.nodes.get(cid).attrs[ATTR_X]);
  assert.deepEqual(afW, [174, 175, 100]);
  assert.deepEqual(afX, [0, 174, 349]);
});

// 4. Cell textAlign matches column align; no type guessing on numeric strings.
check('4 align maps to textAlign and numeric cells stay left unless align is right', () => {
  const s = boot(`
    globalThis._t = lume.ui.shell.Table({
      width: 360,
      columns: [
        { label: 'NUM_DEFAULT' },
        { label: 'MID', align: 'center' },
        { label: 'NUM_RIGHT', align: 'right' }
      ],
      rows: [
        { cells: ['12345', 'OK', '98.6'] }
      ]
    });
  `);
  const t = buildTree(s.messages);
  const rows = rowNodesOf(t, s.ctx._t);
  for (const r of rows) {
    const aligns = r.children.map(cid => t.nodes.get(t.nodes.get(cid).children[0]).attrs[ATTR_TEXT_ALIGN]);
    assert.deepEqual(aligns, [0, 1, 2], '0=left, 1=center, 2=right');
  }
});

// 5. Headerless table omits header row; partially headerless keeps aligned empty header cell.
check('5 headerless columns omit header row while partial labels keep aligned header cells', () => {
  const s = boot(`
    globalThis._headless = lume.ui.shell.Table({
      width: 300,
      columns: [{ align: 'left' }, { label: '', align: 'right' }],
      rows: [
        { cells: ['A', '1'] },
        { cells: ['B', '2'] }
      ]
    });
    globalThis._partial = lume.ui.shell.Table({
      width: 300,
      columns: [{ label: '' }, { label: 'VALUE', align: 'right' }],
      rows: [{ cells: ['K', 'V'] }]
    });
  `);
  const t = buildTree(s.messages);
  const hRows = rowNodesOf(t, s.ctx._headless);
  assert.equal(hRows.length, 2, 'headerless renders only body rows');
  const firstText = t.nodes.get(t.nodes.get(hRows[0].children[0]).children[0]);
  assert.equal(firstText.attrs[ATTR_TEXT], 'A');
  assert.equal(firstText.attrs[ATTR_TEXT_FONT], 15, 'body fontSize');
  assert.equal(firstText.attrs[ATTR_TEXT_COLOR], hexVal('#F2F7FB'));

  const pRows = rowNodesOf(t, s.ctx._partial);
  assert.equal(pRows.length, 2, 'header + 1 body row');
  const pHeaderTexts = pRows[0].children.map(cid => t.nodes.get(t.nodes.get(cid).children[0]).attrs[ATTR_TEXT]);
  assert.deepEqual(pHeaderTexts, ['', 'VALUE']);
  assert.equal(t.nodes.get(pRows[0].children[1]).attrs[ATTR_X], t.nodes.get(pRows[1].children[1]).attrs[ATTR_X]);
});

// 6. Short rows padded with '', long rows truncated, bad rows/non-strings coerced safely.
check('6 short rows pad, long rows truncate, and malformed rows/non-string cells coerce to empty strings', () => {
  const s = boot(`
    globalThis._t = lume.ui.shell.Table({
      width: 300,
      columns: [{ label: 'A' }, { label: 'B' }, { label: 'C' }],
      rows: [
        { cells: ['ONLY_ONE'] },
        { cells: ['1', '2', '3', 'EXTRA_4', 'EXTRA_5'] },
        { cells: [42, null, { bad: true }] },
        { cells: 'not-an-array' },
        null,
        'bad-row'
      ]
    });
  `);
  const t = buildTree(s.messages);
  const rows = rowNodesOf(t, s.ctx._t);
  assert.equal(rows.length, 7, '1 header + 6 body rows');
  const getCells = (r) => r.children.map(cid => t.nodes.get(t.nodes.get(cid).children[0]).attrs[ATTR_TEXT]);
  assert.deepEqual(getCells(rows[1]), ['ONLY_ONE', '', '']);
  assert.deepEqual(getCells(rows[2]), ['1', '2', '3']);
  assert.deepEqual(getCells(rows[3]), ['', '', '']);
  assert.deepEqual(getCells(rows[4]), ['', '', '']);
  assert.deepEqual(getCells(rows[5]), ['', '', '']);
  assert.deepEqual(getCells(rows[6]), ['', '', '']);
});

// 7. Missing / empty / non-array rows render header (if any) + single dim 'No data' line.
check('7 empty or non-array rows render header if any plus dim No data line', () => {
  const s = boot(`
    globalThis._empty = lume.ui.shell.Table({
      width: 360,
      columns: [{ label: 'NAME' }, { label: 'VAL' }],
      rows: []
    });
    globalThis._missing = lume.ui.shell.Table({
      width: 360,
      columns: [{ label: 'NAME' }]
    });
    globalThis._badRows = lume.ui.shell.Table({
      width: 360,
      columns: [{ align: 'left' }],
      rows: 'invalid'
    });
  `);
  const t = buildTree(s.messages);
  for (const key of ['_empty', '_missing']) {
    const rows = rowNodesOf(t, s.ctx[key]);
    assert.equal(rows.length, 2, key + ' renders header + No data');
    const noDataText = t.nodes.get(rows[1].children[0]);
    assert.equal(noDataText.kind, NODE_TEXT);
    assert.equal(noDataText.attrs[ATTR_TEXT], 'No data');
    assert.equal(noDataText.attrs[ATTR_TEXT_COLOR], hexVal('#9EB3C6'), 'No data uses textDim');
  }
  const badRows = rowNodesOf(t, s.ctx._badRows);
  assert.equal(badRows.length, 1, 'headerless empty renders only No data');
  assert.equal(t.nodes.get(badRows[0].children[0]).attrs[ATTR_TEXT], 'No data');
});

// 8. Striped alternates surfaceAlt on odd body rows and leaves even rows transparent.
check('8 striped applies surfaceAlt to odd body rows only', () => {
  const s = boot(`
    globalThis._t = lume.ui.shell.Table({
      width: 360,
      striped: true,
      columns: [{ label: 'ITEM' }],
      rows: [
        { cells: ['R0'] },
        { cells: ['R1'] },
        { cells: ['R2'] },
        { cells: ['R3'] }
      ]
    });
  `);
  const t = buildTree(s.messages);
  const rows = rowNodesOf(t, s.ctx._t);
  assert.equal(rows[0].attrs[ATTR_BG_COLOR], undefined, 'header transparent');
  assert.equal(rows[1].attrs[ATTR_BG_COLOR], undefined, 'body row 0 transparent');
  assert.equal(rows[2].attrs[ATTR_BG_COLOR], hexVal('#1C3449'), 'body row 1 surfaceAlt');
  assert.equal(rows[3].attrs[ATTR_BG_COLOR], undefined, 'body row 2 transparent');
  assert.equal(rows[4].attrs[ATTR_BG_COLOR], hexVal('#1C3449'), 'body row 3 surfaceAlt');
});

// 9. All 4 row tones map to theme colors with r360 EmptyState contrast ink rule and override striped.
check('9 row tones map surface/accent/danger/success with luminance contrast ink and override striped', () => {
  const s = boot(`
    globalThis._def = lume.ui.shell.Table({
      width: 360,
      striped: true,
      columns: [{ label: 'TONE' }],
      rows: [
        { cells: ['SURF'], tone: 'surface' },
        { cells: ['ACC'], tone: 'accent' },
        { cells: ['DANG'], tone: 'danger' },
        { cells: ['SUCC'], tone: 'success' }
      ]
    });
    lume.theme.set({
      colors: {
        bg: '#081018',
        primary: '#081018',
        surface: '#122030',
        surfaceAlt: '#E8F0F8',
        text: '#FFFFFF',
        textDim: '#90A0B0',
        accent: '#102030',
        danger: '#FF5566',
        success: '#22CC88'
      }
    });
    globalThis._custom = lume.ui.shell.Table({
      width: 360,
      columns: [{ label: 'CUSTOM' }],
      rows: [
        { cells: ['BRIGHT_SURF'], tone: 'surface' },
        { cells: ['DARK_ACC'], tone: 'accent' },
        { cells: ['BRIGHT_SUCC'], tone: 'success' }
      ]
    });
  `);
  const t = buildTree(s.messages);
  const defRows = rowNodesOf(t, s.ctx._def);
  const expectDef = [
    ['#1C3449', '#F2F7FB'], // surface -> surfaceAlt (dark -> light text)
    ['#40D8B0', '#07111D'], // accent  -> accent (bright -> dark bg ink)
    ['#FF6B79', '#07111D'], // danger  -> danger (bright -> dark bg ink)
    ['#40D8B0', '#07111D']  // success -> success (bright -> dark bg ink)
  ];
  for (let i = 0; i < expectDef.length; i++) {
    const row = defRows[i + 1];
    const txt = t.nodes.get(t.nodes.get(row.children[0]).children[0]);
    assert.equal(row.attrs[ATTR_BG_COLOR], hexVal(expectDef[i][0]), 'def tone bg ' + i);
    assert.equal(txt.attrs[ATTR_TEXT_COLOR], hexVal(expectDef[i][1]), 'def tone ink ' + i);
  }

  const custRows = rowNodesOf(t, s.ctx._custom);
  // Custom surfaceAlt #E8F0F8 is bright -> dark bg ink #081018.
  assert.equal(custRows[1].attrs[ATTR_BG_COLOR], hexVal('#E8F0F8'));
  assert.equal(t.nodes.get(t.nodes.get(custRows[1].children[0]).children[0]).attrs[ATTR_TEXT_COLOR], hexVal('#081018'));
  // Custom accent #102030 is dark -> light text ink #FFFFFF.
  assert.equal(custRows[2].attrs[ATTR_BG_COLOR], hexVal('#102030'));
  assert.equal(t.nodes.get(t.nodes.get(custRows[2].children[0]).children[0]).attrs[ATTR_TEXT_COLOR], hexVal('#FFFFFF'));
  // Custom success #22CC88 -> lum = (34*299+204*587+136*114)/1000 = 145.418 >= 128 -> dark bg ink #081018.
  assert.equal(custRows[3].attrs[ATTR_BG_COLOR], hexVal('#22CC88'));
  assert.equal(t.nodes.get(t.nodes.get(custRows[3].children[0]).children[0]).attrs[ATTR_TEXT_COLOR], hexVal('#081018'));
});

// 10. Dividers (1px textDim between rows, counted in total height) vs dividers: false.
check('10 dividers insert 1px textDim lines between rows without consuming rowHeight', () => {
  const s = boot(`
    globalThis._withDiv = lume.ui.shell.Table({
      width: 360,
      rowHeight: 40,
      dividers: true,
      columns: [{ label: 'K' }],
      rows: [{ cells: ['1'] }, { cells: ['2'] }, { cells: ['3'] }]
    });
    globalThis._noDiv = lume.ui.shell.Table({
      width: 360,
      rowHeight: 40,
      dividers: false,
      columns: [{ label: 'K' }],
      rows: [{ cells: ['1'] }, { cells: ['2'] }, { cells: ['3'] }]
    });
  `);
  const t = buildTree(s.messages);
  const withRoot = t.nodes.get(s.ctx._withDiv);
  const withRows = rowNodesOf(t, withRoot.id);
  const withDivs = dividerNodesOf(t, withRoot.id);
  assert.equal(withRows.length, 4);
  assert.equal(withDivs.length, 3);
  for (const r of withRows) assert.equal(r.attrs[ATTR_HEIGHT], 40, 'rowHeight preserved');
  for (const d of withDivs) {
    assert.equal(d.attrs[ATTR_HEIGHT], 1);
    assert.equal(d.attrs[ATTR_WIDTH], 360);
    assert.equal(d.attrs[ATTR_BG_COLOR], hexVal('#9EB3C6'));
  }
  assert.equal(withRoot.attrs[ATTR_HEIGHT], 4 * 40 + 3, 'dividers counted in total height');

  const noRoot = t.nodes.get(s.ctx._noDiv);
  assert.equal(dividerNodesOf(t, noRoot.id).length, 0);
  assert.equal(noRoot.attrs[ATTR_HEIGHT], 4 * 40);
});

// 11. maxHeight scroll wrapper when content exceeds maxHeight, plain View otherwise.
check('11 maxHeight wraps in vertical scroll View only when content exceeds maxHeight', () => {
  const s = boot(`
    var rows = [];
    for (var i = 0; i < 6; i++) rows.push({ cells: ['ROW ' + i, String(i * 10)] });
    globalThis._scrolled = lume.ui.shell.Table({
      width: 360,
      rowHeight: 44,
      maxHeight: 160,
      columns: [{ label: 'NAME' }, { label: 'VAL', align: 'right' }],
      rows: rows
    });
    globalThis._fits = lume.ui.shell.Table({
      width: 360,
      rowHeight: 44,
      maxHeight: 400,
      columns: [{ label: 'NAME' }, { label: 'VAL', align: 'right' }],
      rows: [{ cells: ['A', '1'] }, { cells: ['B', '2'] }]
    });
    globalThis._noCap = lume.ui.shell.Table({
      width: 360,
      rowHeight: 44,
      maxHeight: 0,
      columns: [{ label: 'NAME' }, { label: 'VAL', align: 'right' }],
      rows: rows
    });
  `);
  const t = buildTree(s.messages);
  const scrolledRoot = t.nodes.get(s.ctx._scrolled);
  assert.equal(scrolledRoot.kind, NODE_VIEW);
  assert.equal(scrolledRoot.attrs[ATTR_SCROLL_DIR], 1, 'scroll vertical');
  assert.equal(scrolledRoot.attrs[ATTR_SCROLLBAR_MODE], 1, 'scrollbar auto');
  assert.equal(scrolledRoot.attrs[ATTR_HEIGHT], 160);
  assert.equal(scrolledRoot.children.length, 1, 'wraps single content View');
  const inner = t.nodes.get(scrolledRoot.children[0]);
  assert.equal(inner.kind, NODE_VIEW);
  assert.equal(inner.attrs[ATTR_SCROLL_DIR], 0);
  assert.equal(inner.attrs[ATTR_HEIGHT], 7 * 44 + 6, 'full content height inside scroll wrapper');
  assert.equal(rowNodesOf(t, inner.id).length, 7);

  const fitsRoot = t.nodes.get(s.ctx._fits);
  assert.equal(fitsRoot.attrs[ATTR_SCROLL_DIR], 0, 'fits within maxHeight -> plain View');
  assert.equal(fitsRoot.attrs[ATTR_HEIGHT], 3 * 44 + 2);
  assert.equal(rowNodesOf(t, fitsRoot.id).length, 3);

  const noCapRoot = t.nodes.get(s.ctx._noCap);
  assert.equal(noCapRoot.attrs[ATTR_SCROLL_DIR], 0, 'maxHeight 0 -> plain View');
  assert.equal(noCapRoot.attrs[ATTR_HEIGHT], 7 * 44 + 6);
});

// 12. Empty/bad props return valid empty View without throwing; >6 columns throws RangeError.
check('12 missing/bad props or empty columns return empty View and >6 columns throws RangeError', () => {
  const s = boot(`
    globalThis._undef = lume.ui.shell.Table();
    globalThis._null = lume.ui.shell.Table(null);
    globalThis._arr = lume.ui.shell.Table([]);
    globalThis._badCols = lume.ui.shell.Table({ columns: 'oops' });
    globalThis._emptyCols = lume.ui.shell.Table({ columns: [] });
    globalThis._sixCols = lume.ui.shell.Table({
      width: 360,
      rowHeight: NaN,
      headerFontSize: -4,
      bodyFontSize: Infinity,
      columns: [
        { label: '1' }, { label: '2' }, { label: '3' },
        { label: '4' }, { label: '5' }, { label: '6' }
      ],
      rows: [{ cells: ['a', 'b', 'c', 'd', 'e', 'f'] }]
    });
    globalThis._errName = '';
    try {
      lume.ui.shell.Table({
        columns: [
          { label: '1' }, { label: '2' }, { label: '3' },
          { label: '4' }, { label: '5' }, { label: '6' }, { label: '7' }
        ]
      });
    } catch (e) {
      globalThis._errName = e && e.name ? e.name : String(e);
    }
  `);
  const t = buildTree(s.messages);
  for (const key of ['_undef', '_null', '_arr', '_badCols', '_emptyCols']) {
    const n = t.nodes.get(s.ctx[key]);
    assert.ok(n, key + ' returns valid node');
    assert.equal(n.kind, NODE_VIEW);
    assert.equal(n.children.length, 0);
  }
  const sixRoot = t.nodes.get(s.ctx._sixCols);
  assert.equal(sixRoot.kind, NODE_VIEW);
  assert.equal(sixRoot.attrs[ATTR_HEIGHT], 2 * 44 + 1, 'bad rowHeight falls back to 44');
  const sixRows = rowNodesOf(t, sixRoot.id);
  assert.equal(sixRows[0].children.length, 6);
  assert.equal(t.nodes.get(t.nodes.get(sixRows[0].children[0]).children[0]).attrs[ATTR_TEXT_FONT], 13);
  assert.equal(t.nodes.get(t.nodes.get(sixRows[1].children[0]).children[0]).attrs[ATTR_TEXT_FONT], 15);
  assert.equal(s.ctx._errName, 'RangeError', '>6 columns must throw RangeError');
});

// 13. shell.dispose(root) removes full subtree for plain, scrolled, and empty roots and is idempotent.
check('13 shell.dispose(root) removes full subtree cleanly and is idempotent', () => {
  const s = boot(`
    globalThis._plain = lume.ui.shell.Table({
      width: 360,
      columns: [{ label: 'A' }, { label: 'B' }],
      rows: [{ cells: ['1', '2'] }]
    });
    globalThis._scrolled = lume.ui.shell.Table({
      width: 360,
      rowHeight: 44,
      maxHeight: 80,
      columns: [{ label: 'A' }],
      rows: [{ cells: ['1'] }, { cells: ['2'] }, { cells: ['3'] }]
    });
    globalThis._empty = lume.ui.shell.Table();
  `);
  const before = buildTree(s.messages);
  const plainDesc = before.descendants(s.ctx._plain);
  const scrolledDesc = before.descendants(s.ctx._scrolled);
  assert.ok(plainDesc.length > 0);
  assert.ok(scrolledDesc.length > 0);

  vm.runInContext('lume.ui.shell.dispose(_plain); lume.ui.shell.dispose(_scrolled); lume.ui.shell.dispose(_empty);', s.ctx);
  const after = buildTree(s.messages);
  assert.equal(after.isAlive(s.ctx._plain), false);
  for (const id of plainDesc) assert.equal(after.isAlive(id), false, 'plain descendant removed ' + id);
  assert.equal(after.isAlive(s.ctx._scrolled), false);
  for (const id of scrolledDesc) assert.equal(after.isAlive(id), false, 'scrolled descendant removed ' + id);
  assert.equal(after.isAlive(s.ctx._empty), false);

  const countBefore = s.messages.length;
  vm.runInContext('lume.ui.shell.dispose(_plain); lume.ui.shell.dispose(_scrolled); lume.ui.shell.dispose(_empty);', s.ctx);
  assert.equal(s.messages.length, countBefore, 'second dispose is idempotent');
});

// 14. parent mounting and props.style override work cleanly.
check('14 parent mounting and style overrides apply with highest priority', () => {
  const s = boot(`
    globalThis._host = View({ style: { width: 400, height: 300, padding: 0, gap: 0, borderRadius: 0 } });
    globalThis._t = lume.ui.shell.Table({
      parent: _host,
      columns: [{ label: 'K' }, { label: 'V', align: 'right' }],
      rows: [{ cells: ['X', 'Y'] }],
      style: { background: '#112233', borderRadius: 8 }
    });
  `);
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._t);
  assert.equal(root.parent, s.ctx._host);
  assert.equal(root.attrs[ATTR_WIDTH], 400, 'inherits host parent width');
  assert.equal(root.attrs[ATTR_BG_COLOR], hexVal('#112233'));
  assert.equal(root.attrs[ATTR_RADIUS], 8);
});

// 15. Consumer app examples/table_demo/app.js smoke + CYCLE / STRIPED / WIDTH + fallback.
check('15 table_demo cycles 3 tables, toggles striped and width 448/360, and handles missing Table', () => {
  const appSrc = fs.readFileSync('examples/table_demo/app.js', 'utf8');
  assert.equal(/[^\x00-\x7F]/.test(appSrc), false, 'table_demo must stay pure ASCII');
  const stripped = appSrc.replace(/^\s*import\s+['"][^'"]+['"];\s*$/m, '');
  const s = boot(stripped);
  const t0 = buildTree(s.messages);
  assert.equal(t0.live.filter(n => n.kind === NODE_CANVAS).length, 0, 'table_demo uses 0 Canvas');
  assert.equal(s.ctx.tableDemo.tableIdx(), 0);
  assert.equal(s.ctx.tableDemo.striped(), false);
  assert.equal(s.ctx.tableDemo.tableWidth(), 448);
  assert.equal(s.ctx.tableDemo.statusLine(), 'RECEIPT | STRIPED: OFF | W: 448');

  const firstId = s.ctx.tableDemo.getCurrentId();
  assert.ok(firstId > 0);
  assert.equal(t0.nodes.get(firstId).attrs[ATTR_WIDTH], 448);

  // Toggle WIDTH 448 -> 360 and verify column width reallocation + old table disposal.
  vm.runInContext('__lume_dispatchPress(tableDemo.widthBtn);', s.ctx);
  assert.equal(s.ctx.tableDemo.tableWidth(), 360);
  assert.equal(s.ctx.tableDemo.statusLine(), 'RECEIPT | STRIPED: OFF | W: 360');
  const w360Id = s.ctx.tableDemo.getCurrentId();
  const tW = buildTree(s.messages);
  assert.equal(tW.isAlive(firstId), false, 'previous table disposed on width toggle');
  assert.equal(tW.nodes.get(w360Id).attrs[ATTR_WIDTH], 360);
  // RECEIPT cols: [auto, fixed 64, fixed 96] -> at 360: auto = 200, x = [0, 200, 264].
  const r360 = rowNodesOf(tW, w360Id);
  assert.deepEqual(
    r360[0].children.map(cid => tW.nodes.get(cid).attrs[ATTR_WIDTH]),
    [200, 64, 96]
  );

  // Toggle WIDTH back 360 -> 448.
  vm.runInContext('__lume_dispatchPress(tableDemo.widthBtn);', s.ctx);
  assert.equal(s.ctx.tableDemo.tableWidth(), 448);
  const w448Id = s.ctx.tableDemo.getCurrentId();
  const tW2 = buildTree(s.messages);
  assert.deepEqual(
    rowNodesOf(tW2, w448Id)[0].children.map(cid => tW2.nodes.get(cid).attrs[ATTR_WIDTH]),
    [288, 64, 96]
  );

  // Toggle STRIPED ON.
  vm.runInContext('__lume_dispatchPress(tableDemo.stripedBtn);', s.ctx);
  assert.equal(s.ctx.tableDemo.striped(), true);
  assert.equal(s.ctx.tableDemo.statusLine(), 'RECEIPT | STRIPED: ON | W: 448');

  // Cycle through LEADERBOARD -> SETTINGS -> RECEIPT.
  vm.runInContext('__lume_dispatchPress(tableDemo.cycleBtn);', s.ctx);
  assert.equal(s.ctx.tableDemo.tableIdx(), 1);
  assert.equal(s.ctx.tableDemo.statusLine(), 'LEADERBOARD | STRIPED: ON | W: 448');

  vm.runInContext('__lume_dispatchPress(tableDemo.cycleBtn);', s.ctx);
  assert.equal(s.ctx.tableDemo.tableIdx(), 2);
  assert.equal(s.ctx.tableDemo.statusLine(), 'SETTINGS | STRIPED: ON | W: 448');

  vm.runInContext('__lume_dispatchPress(tableDemo.cycleBtn);', s.ctx);
  assert.equal(s.ctx.tableDemo.tableIdx(), 0);
  assert.equal(s.ctx.tableDemo.statusLine(), 'RECEIPT | STRIPED: ON | W: 448');

  // Fallback when shell.Table is absent.
  const fbLogs = [];
  const fb = runApp(shell + '\ndelete lume.ui.shell.Table;\n' + stripped, {
    onLog: (...args) => fbLogs.push(args.join(' '))
  });
  assert.ok(fbLogs.some(l => l.indexOf('table n/a') >= 0), 'fallback logs table n/a');
  const fbTree = buildTree(fb.messages);
  assert.ok(
    fbTree.live.some(n => n.kind === NODE_TEXT && n.attrs[ATTR_TEXT] === 'table n/a'),
    'fallback renders table n/a text'
  );
});

console.log('ALL ' + cases + ' r361_table checks passed');
