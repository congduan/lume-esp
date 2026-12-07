/* r367 host harness for lume.ui.shell.Stat:
 * pure View/Text KPI metric grid (zero Canvas, zero timers, zero effects, zero
 * extra onPause subscriptions, zero firmware/prelude changes). Covers export &
 * defaults, width resolution chain, floor + last-slot remainder column
 * alignment, clamp/coercion of columns, placeholder slots, cell composition,
 * tone ink mapping, border/radius, gap and font size overrides, empty/bad
 * input, >8 RangeError, bad item coercion, no-scroll invariant, idempotent
 * shell.dispose(root) cleanup, parent/style overrides, custom theme colors,
 * and the stat_demo consumer smoke + fallback. Standalone CommonJS.
 *
 *   node tests/r367_stat.js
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
const ATTR_FLEX_MAIN_ALIGN = 8;
const ATTR_FLEX_CROSS_ALIGN = 9;
const ATTR_GAP = 11;
const ATTR_RADIUS = 12;
const ATTR_BORDER_WIDTH = 13;
const ATTR_BORDER_COLOR = 14;
const ATTR_OPACITY = 15;
const ATTR_WIDTH_PCT = 16;
const ATTR_SCROLL_DIR = 20;
const ATTR_TEXT_ALIGN = 53;
const ATTR_TEXT_FONT = 55;
const ATTR_TEXT_COLOR = 58;

const INK = {
  text: 0xF2F7FB,
  textDim: 0x9EB3C6,
  accent: 0x40D8B0,
  danger: 0xFF6B79,
  success: 0x40D8B0,
  surface: 0x132435
};

let cases = 0;
function check(name, fn) {
  fn();
  cases++;
  console.log('PASS r367_stat ' + name);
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
      } else n.attrs[m[2]] = m[3];
    } else if (m[0] === 'remove') removed.add(m[1]);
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

function directChildren(tree, id) {
  return ((tree.nodes.get(id) || {}).children || []).map(c => tree.nodes.get(c)).filter(Boolean);
}
function childrenOf(tree, rootId, kind) {
  const out = [];
  const stack = tree.nodes.has(rootId) ? [rootId] : [];
  while (stack.length) {
    const n = tree.nodes.get(stack.shift());
    if (!n) continue;
    if (kind === undefined || n.kind === kind) out.push(n);
    stack.push(...n.children);
  }
  return out;
}
function textsOf(tree, rootId) { return childrenOf(tree, rootId, NODE_TEXT); }
function textsNamed(tree, rootId, name) {
  return textsOf(tree, rootId).filter(n => n.attrs[ATTR_TEXT] === name);
}
function rowsOf(tree, rootId) {
  return directChildren(tree, rootId).filter(n => n.kind === NODE_VIEW && n.attrs[ATTR_HEIGHT] === 96);
}
function cellsOf(tree, row) {
  return directChildren(tree, row.id).filter(n => n.kind === NODE_VIEW && n.attrs[ATTR_HEIGHT] === 96);
}
function throwName(appJs) { return boot(appJs).ctx._err; }

// 1. Export, View root, defaults, 0 Canvas, 0 timers, 0 effects, 0 onPause.
check('1 exports shell.Stat with View root and zero Canvas/timers/effects/onPause', () => {
  const s = boot(`
    var origOnPause = lume.app.onPause;
    var origSetInterval = lume.system.setInterval;
    var origSetTimeout = lume.system.setTimeout;
    globalThis._pauseAdds = 0; globalThis._timers = 0;
    globalThis._effectsBefore = __allEffects.length;
    lume.app.onPause = function (cb) { _pauseAdds++; return origOnPause(cb); };
    lume.system.setInterval = function () { _timers++; return origSetInterval.apply(this, arguments); };
    lume.system.setTimeout = function () { _timers++; return origSetTimeout.apply(this, arguments); };
    globalThis._fnType = typeof lume.ui.shell.Stat;
    globalThis._t = lume.ui.shell.Stat({items:[
      {label:'HEART',value:'72 bpm'},{label:'STEPS',value:'8421'},
      {label:'SPO2',value:'98%'},{label:'SLEEP',value:'7h 12m'}]});
    globalThis._effectsAfter = __allEffects.length;
  `);
  assert.equal(s.ctx._err, undefined, 'boot error: ' + s.ctx._err);
  assert.equal(s.ctx._fnType, 'function');
  assert.equal(s.ctx._pauseAdds, 0, 'no new onPause subscriptions');
  assert.equal(s.ctx._timers, 0, 'no timers');
  assert.equal(s.ctx._effectsAfter, s.ctx._effectsBefore, 'zero effects');
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._t);
  assert.equal(root.kind, NODE_VIEW, 'root is a View');
  assert.equal(root.attrs[ATTR_WIDTH], 480, 'default width = screen width');
  assert.equal(root.attrs[ATTR_FLEX_FLOW], 1, 'root flexDirection column');
  assert.equal(root.attrs[ATTR_FLEX_CROSS_ALIGN], 3, 'root alignItems stretch');
  assert.equal(root.attrs[ATTR_GAP], 10, 'default gap 10');
  assert.equal(rowsOf(t, root.id).length, 2, '4 items at 2 columns -> 2 rows');
  assert.equal(t.live.filter(n => n.kind === NODE_CANVAS).length, 0, 'zero Canvas nodes');
});

// 2. Width resolution: explicit > style.width > parent > screen > 448.
check('2 width resolves explicit > style.width > parent declared > screen > 448', () => {
  const s = boot(`
    globalThis._explicit = lume.ui.shell.Stat({width:300,items:[{label:'A',value:'1'}]});
    globalThis._fromStyle = lume.ui.shell.Stat({style:{width:280},items:[{label:'A',value:'1'}]});
    var parent = View({style:{width:333}}, []);
    globalThis._fromParent = lume.ui.shell.Stat({parent:parent,items:[{label:'A',value:'1'}]});
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  assert.equal(t.nodes.get(s.ctx._explicit).attrs[ATTR_WIDTH], 300);
  assert.equal(t.nodes.get(s.ctx._fromStyle).attrs[ATTR_WIDTH], 280);
  assert.equal(t.nodes.get(s.ctx._fromParent).attrs[ATTR_WIDTH], 333);
  const noScreen = boot(`globalThis.__lumeScreen = undefined;
    globalThis._t = lume.ui.shell.Stat({items:[{label:'A',value:'1'}]});`);
  assert.equal(buildTree(noScreen.messages).nodes.get(noScreen.ctx._t).attrs[ATTR_WIDTH], 448);
});

// 3. Exact column widths: floor + last-slot remainder, identical per column.
check('3 column widths floor with last-slot remainder and align across rows', () => {
  [449, 448, 360].forEach(width => {
    const s = boot(`globalThis._t = lume.ui.shell.Stat({width:${width},items:[
      {label:'A',value:'1'},{label:'B',value:'2'},{label:'C',value:'3'},{label:'D',value:'4'}]});`);
    assert.equal(s.ctx._err, undefined);
    const t = buildTree(s.messages);
    const root = t.nodes.get(s.ctx._t);
    const rows = rowsOf(t, root.id);
    assert.equal(rows.length, 2);
    const cells = rows.map(row => cellsOf(t, row));
    assert.deepEqual(cells.map(r => r.length), [2, 2]);
    const base = Math.floor((width - 10) / 2);
    const last = width - 10 - base;
    assert.equal(cells[0][0].attrs[ATTR_WIDTH], base);
    assert.equal(cells[0][1].attrs[ATTR_WIDTH], last, 'last slot absorbs remainder');
    assert.equal(cells[1][0].attrs[ATTR_WIDTH], base, 'column 0 aligned');
    assert.equal(cells[1][1].attrs[ATTR_WIDTH], last, 'column 1 aligned');
    assert.equal(base + last + 10, width, 'slots plus gap fill the row');
  });
});

// 4. Columns clamp to [1,4], bad columns default to 2, short row uses placeholders.
check('4 columns clamp/bad fallback and placeholder slots keep column widths', () => {
  const s = boot(`
    globalThis._one = lume.ui.shell.Stat({width:400,columns:0,items:[{label:'A',value:'1'},{label:'B',value:'2'}]});
    globalThis._four = lume.ui.shell.Stat({width:400,columns:9,items:[
      {label:'A',value:'1'},{label:'B',value:'2'},{label:'C',value:'3'},{label:'D',value:'4'}]});
    globalThis._bad = lume.ui.shell.Stat({width:400,columns:'2',items:[{label:'A',value:'1'}]});
    globalThis._short = lume.ui.shell.Stat({width:449,columns:2,items:[
      {label:'A',value:'1'},{label:'B',value:'2'},{label:'C',value:'3'}]});
    globalThis._eight = lume.ui.shell.Stat({width:400,columns:4,items:[
      {label:'A',value:'1'},{label:'B',value:'2'},{label:'C',value:'3'},{label:'D',value:'4'},
      {label:'E',value:'5'},{label:'F',value:'6'},{label:'G',value:'7'},{label:'H',value:'8'}]});
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  assert.equal(rowsOf(t, s.ctx._one).length, 2, 'columns 0 clamped to 1');
  assert.equal(rowsOf(t, s.ctx._four).length, 1, 'columns 9 clamped to 4');
  assert.equal(cellsOf(t, rowsOf(t, s.ctx._four)[0]).length, 4);
  assert.equal(rowsOf(t, s.ctx._bad).length, 1, 'string columns falls back to 2');
  const badSlots = cellsOf(t, rowsOf(t, s.ctx._bad)[0]);
  assert.equal(badSlots.length, 2, 'one cell plus one placeholder at 2 columns');
  assert.equal(badSlots.filter(n => n.attrs[ATTR_BG_COLOR] === INK.surface).length, 1);
  const shortRows = rowsOf(t, s.ctx._short);
  assert.equal(shortRows.length, 2);
  const shortCells = shortRows.map(r => cellsOf(t, r));
  assert.deepEqual(shortCells.map(r => r.length), [2, 2]);
  const hole = shortCells[1][1];
  assert.equal(hole.attrs[ATTR_WIDTH], 220, 'placeholder absorbs the remainder');
  assert.equal(hole.attrs[ATTR_BORDER_WIDTH], undefined, 'placeholder has no border');
  assert.equal(hole.attrs[ATTR_BG_COLOR], undefined, 'placeholder is transparent');
  assert.equal(hole.children.length, 0, 'placeholder has no text children');
  assert.equal(shortCells[0][0].attrs[ATTR_WIDTH], shortCells[1][0].attrs[ATTR_WIDTH]);
  assert.equal(shortCells[0][1].attrs[ATTR_WIDTH], hole.attrs[ATTR_WIDTH]);
  assert.equal(rowsOf(t, s.ctx._eight).length, 2, '8 items accepted');
});

// 5. Cell composition: label -> value -> optional caption, typography and ink.
check('5 cell children are label/value/caption with real fonts, colors and align', () => {
  const s = boot(`
    globalThis._t = lume.ui.shell.Stat({items:[{label:'HR',value:'72 bpm',caption:'RESTING'}]});
  `);
  const t = buildTree(s.messages);
  const cell = cellsOf(t, rowsOf(t, s.ctx._t)[0])[0];
  assert.equal(cell.attrs[ATTR_FLEX_FLOW], 1, 'cell flexDirection column');
  assert.equal(cell.attrs[ATTR_FLEX_CROSS_ALIGN], 2, 'cell alignItems center');
  assert.equal(cell.attrs[ATTR_FLEX_MAIN_ALIGN], 2, 'cell justifyContent center');
  assert.equal(cell.attrs[ATTR_BG_COLOR], INK.surface, 'cell uses themed surface fill');
  const texts = directChildren(t, cell.id);
  assert.deepEqual(texts.map(n => n.kind), [NODE_TEXT, NODE_TEXT, NODE_TEXT]);
  assert.deepEqual(texts.map(n => n.attrs[ATTR_TEXT]), ['HR', '72 bpm', 'RESTING']);
  assert.deepEqual(texts.map(n => n.attrs[ATTR_TEXT_FONT]), [12, 26, 12]);
  assert.deepEqual(texts.map(n => n.attrs[ATTR_TEXT_COLOR]), [INK.textDim, INK.text, INK.textDim]);
  texts.forEach(n => assert.equal(n.attrs[ATTR_TEXT_ALIGN], 1, 'textAlign center'));
});

// 6. Tone ink mapping, including invalid tone fallback.
check('6 tones map value ink to neutral/accent/success/danger', () => {
  const s = boot(`
    globalThis._t = lume.ui.shell.Stat({items:[
      {label:'N',value:'1',tone:'neutral'},{label:'A',value:'2',tone:'accent'},
      {label:'S',value:'3',tone:'success'},{label:'D',value:'4',tone:'danger'},
      {label:'B',value:'5',tone:'bogus'},{label:'P',value:'6',tone:'__proto__'}]});
  `);
  const t = buildTree(s.messages);
  const rows = rowsOf(t, s.ctx._t);
  const valueInks = [];
  rows.forEach(row => cellsOf(t, row).forEach(cell => {
    valueInks.push(directChildren(t, cell.id)[1].attrs[ATTR_TEXT_COLOR]);
  }));
  assert.deepEqual(valueInks, [INK.text, INK.accent, INK.success, INK.danger, INK.text, INK.text]);
});

// 7. Missing caption leaves no gap and no empty Text node.
check('7 absent or empty caption creates exactly two Text children', () => {
  const s = boot(`
    globalThis._t = lume.ui.shell.Stat({items:[
      {label:'A',value:'1'},{label:'B',value:'2',caption:''},{label:'C',value:'3',caption:5}]});
  `);
  const t = buildTree(s.messages);
  const cell = cellsOf(t, rowsOf(t, s.ctx._t)[0])[0];
  cellsOf(t, rowsOf(t, s.ctx._t)[0]).forEach(c => {
    assert.equal(directChildren(t, c.id).length, 2, 'no caption Text for empty/non-string caption');
  });
  assert.equal(cell.attrs[ATTR_GAP], 4, 'fixed internal gap, no spacer nodes');
  assert.equal(textsNamed(t, s.ctx._t, '').length, 0,
    'empty/non-string captions are omitted rather than emitted as blank Text');
});

// 8. Border and radius: default 1px textDim / radius 12, toggles and override.
check('8 bordered default and radius override with no shadow or opacity attrs', () => {
  const s = boot(`
    globalThis._d = lume.ui.shell.Stat({items:[{label:'A',value:'1'}]});
    globalThis._plain = lume.ui.shell.Stat({bordered:false,radius:0,items:[{label:'A',value:'1'}]});
  `);
  const t = buildTree(s.messages);
  const dc = cellsOf(t, rowsOf(t, s.ctx._d)[0])[0];
  assert.equal(dc.attrs[ATTR_BORDER_WIDTH], 1);
  assert.equal(dc.attrs[ATTR_BORDER_COLOR], INK.textDim);
  assert.equal(dc.attrs[ATTR_RADIUS], 12);
  assert.equal(dc.attrs[ATTR_OPACITY], undefined, 'no shadow/opacity');
  const pc = cellsOf(t, rowsOf(t, s.ctx._plain)[0])[0];
  assert.equal(pc.attrs[ATTR_BORDER_WIDTH], undefined);
  assert.equal(pc.attrs[ATTR_BORDER_COLOR], undefined);
  assert.equal(pc.attrs[ATTR_RADIUS], 0);
});

// 9. Gap override flows to root and row; bad values fall back to 10.
check('9 gap override reaches root and rows and bad values fall back', () => {
  const s = boot(`
    globalThis._o = lume.ui.shell.Stat({width:400,gap:4,items:[
      {label:'A',value:'1'},{label:'B',value:'2'}]});
    globalThis._z = lume.ui.shell.Stat({width:400,gap:0,items:[
      {label:'A',value:'1'},{label:'B',value:'2'}]});
    globalThis._b = lume.ui.shell.Stat({width:400,gap:'x',items:[
      {label:'A',value:'1'},{label:'B',value:'2'}]});
  `);
  const t = buildTree(s.messages);
  const rootO = t.nodes.get(s.ctx._o);
  assert.equal(rootO.attrs[ATTR_GAP], 4);
  assert.equal(rowsOf(t, rootO.id)[0].attrs[ATTR_GAP], 4);
  assert.equal(cellsOf(t, rowsOf(t, rootO.id)[0])[0].attrs[ATTR_WIDTH], 198);
  const rootZ = t.nodes.get(s.ctx._z);
  assert.equal(rootZ.attrs[ATTR_GAP], 0);
  assert.equal(cellsOf(t, rowsOf(t, rootZ.id)[0])[0].attrs[ATTR_WIDTH], 200);
  assert.equal(t.nodes.get(s.ctx._b).attrs[ATTR_GAP], 10);
});

// 10. Font size overrides and bad-value fallback.
check('10 valueFontSize/labelFontSize overrides and bad-value fallback', () => {
  const s = boot(`
    globalThis._o = lume.ui.shell.Stat({valueFontSize:32,labelFontSize:14,
      items:[{label:'A',value:'1',caption:'C'}]});
    globalThis._b = lume.ui.shell.Stat({valueFontSize:'big',labelFontSize:0,
      items:[{label:'A',value:'1',caption:'C'}]});
  `);
  const t = buildTree(s.messages);
  assert.deepEqual(directChildren(t, cellsOf(t, rowsOf(t, s.ctx._o)[0])[0].id).map(n => n.attrs[ATTR_TEXT_FONT]), [14, 32, 14]);
  assert.deepEqual(directChildren(t, cellsOf(t, rowsOf(t, s.ctx._b)[0])[0].id).map(n => n.attrs[ATTR_TEXT_FONT]), [12, 26, 12]);
});

// 11. Empty and bad input return a legal empty View without throwing.
check('11 missing props / non-array / empty items return an empty View', () => {
  const s = boot(`
    globalThis._a = lume.ui.shell.Stat();
    globalThis._b = lume.ui.shell.Stat(null);
    globalThis._c = lume.ui.shell.Stat([]);
    globalThis._d = lume.ui.shell.Stat({items:'nope'});
    globalThis._e = lume.ui.shell.Stat({items:[]});
    globalThis._f = lume.ui.shell.Stat({items:null});
  `);
  assert.equal(s.ctx._err, undefined, 'no throw on empty/bad input: ' + s.ctx._err);
  const t = buildTree(s.messages);
  ['_a', '_b', '_c', '_d', '_e', '_f'].forEach(key => {
    const root = t.nodes.get(s.ctx[key]);
    assert.ok(root, key + ' root exists');
    assert.equal(root.kind, NODE_VIEW, key + ' is a View');
    assert.equal(root.attrs[ATTR_HEIGHT], 0, key + ' zero height');
    assert.equal(root.children.length, 0, key + ' has no children');
  });
});

// 12. Over 8 items throws RangeError.
check('12 more than 8 items throws RangeError', () => {
  const items = [];
  for (let i = 0; i < 9; i++) items.push({ label: 'L' + i, value: String(i) });
  const msg = throwName(`try { lume.ui.shell.Stat({items:${JSON.stringify(items)}}); }
    catch (e) { globalThis._err = e.name + ': ' + e.message; }`);
  assert.ok(/^RangeError: /.test(msg), 'got ' + msg);
  assert.ok(/at most 8/.test(msg), 'message mentions the cap: ' + msg);
});

// 13. Malformed items coerce field-by-field to empty strings.
check('13 bad item shapes coerce label/value/caption to empty strings', () => {
  const s = boot(`
    globalThis._t = lume.ui.shell.Stat({items:[
      null, 'x', 7, {label:12,value:null,caption:true}, {label:'OK',value:8,caption:5}]});
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const texts = textsOf(t, s.ctx._t);
  assert.equal(texts.length, 10);
  assert.deepEqual(texts.slice(0, 8).map(n => n.attrs[ATTR_TEXT]), Array(8).fill(''));
  assert.equal(texts[8].attrs[ATTR_TEXT], 'OK');
  assert.equal(texts[9].attrs[ATTR_TEXT], '');
});

// 14. No scroll container anywhere in the tree.
check('14 all nodes use scroll none and no percentage-height scroll wrapper', () => {
  const s = boot(`globalThis._t = lume.ui.shell.Stat({items:[
    {label:'A',value:'1'},{label:'B',value:'2'},{label:'C',value:'3'}]});`);
  const t = buildTree(s.messages);
  const views = childrenOf(t, s.ctx._t);
  assert.ok(views.length > 0);
  views.forEach(n => assert.equal(n.attrs[ATTR_SCROLL_DIR], 0, 'scroll none on every node'));
  assert.equal(t.live.filter(n => n.attrs[ATTR_WIDTH_PCT] === 100 && n.attrs[ATTR_HEIGHT] === 0).length, 0);
});

// 15. Idempotent dispose removes the whole subtree.
check('15 shell.dispose(root) removes the whole subtree and is idempotent', () => {
  const s = boot(`globalThis._t = lume.ui.shell.Stat({items:[
    {label:'A',value:'1'},{label:'B',value:'2'},{label:'C',value:'3'},{label:'D',value:'4'}]});`);
  const t = buildTree(s.messages);
  const subtree = childrenOf(t, s.ctx._t);
  assert.ok(subtree.length >= 14, 'root + rows + cells + texts created');
  const removedBefore = t.removed.size;
  const ctx = s.ctx;
  ctx.statRoot = s.ctx._t;
  vm.runInContext('lume.ui.shell.dispose(statRoot);', ctx);
  const afterFirst = buildTree(s.messages);
  assert.ok(afterFirst.removed.size > removedBefore, 'root emitted a remove message');
  assert.ok(!afterFirst.isAlive(s.ctx._t), 'root no longer alive');
  subtree.forEach(n => assert.ok(!afterFirst.isAlive(n.id), 'descendant ' + n.id + ' no longer alive'));
  vm.runInContext('lume.ui.shell.dispose(statRoot);', ctx);
  assert.equal(buildTree(s.messages).removed.size, afterFirst.removed.size, 'second dispose is a no-op');
});

// 16. Parent mounting and p.style override precedence.
check('16 parent mounting and style override precedence', () => {
  const s = boot(`
    var parent = View({style:{width:400}}, []);
    globalThis._parent = parent;
    globalThis._t = lume.ui.shell.Stat({parent:parent,style:{height:999,width:222},
      items:[{label:'A',value:'1'}]});
  `);
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._t);
  assert.equal(root.parent, s.ctx._parent, 'mounted under supplied parent');
  assert.equal(root.attrs[ATTR_WIDTH], 222, 'style.width wins over parent width');
  assert.equal(root.attrs[ATTR_HEIGHT], 999, 'style.height override applied');
});

// 17. Custom theme colours are resolved to hex at construction (0 effects).
check('17 custom theme colors flow into cell ink and border', () => {
  const s = boot(`
    lume.theme.set({colors:{bg:'#07111D',primary:'#07111D',surface:'#010203',surfaceAlt:'#1C3449',
      text:'#AABBCC',textDim:'#DDEEFF',accent:'#112233',danger:'#445566',success:'#778899'}});
    globalThis._before = __allEffects.length;
    globalThis._t = lume.ui.shell.Stat({items:[
      {label:'A',value:'1',tone:'accent'},{label:'B',value:'2',tone:'danger'}]});
    globalThis._after = __allEffects.length;
  `);
  assert.equal(s.ctx._err, undefined);
  assert.equal(s.ctx._after, s.ctx._before, 'hex colors allocate no effects');
  const t = buildTree(s.messages);
  const cells = cellsOf(t, rowsOf(t, s.ctx._t)[0]);
  assert.equal(cells[0].attrs[ATTR_BG_COLOR], 0x010203);
  assert.equal(cells[0].attrs[ATTR_BORDER_COLOR], 0xDDEEFF);
  assert.equal(directChildren(t, cells[0].id)[0].attrs[ATTR_TEXT_COLOR], 0xDDEEFF);
  assert.equal(directChildren(t, cells[0].id)[1].attrs[ATTR_TEXT_COLOR], 0x112233);
  assert.equal(directChildren(t, cells[1].id)[1].attrs[ATTR_TEXT_COLOR], 0x445566);
});

// 18. Consumer app smoke: three KPI panels, CYCLE/COLS buttons, fallback.
check('18 stat_demo cycles 3 panels and toggles COLS with fallback', () => {
  const appSrc = fs.readFileSync('examples/stat_demo/app.js', 'utf8');
  assert.equal(/[^\x00-\x7F]/.test(appSrc), false, 'stat_demo must stay pure ASCII');
  const stripped = appSrc.replace(/^\s*import\s+['"][^'"]+['"];\s*$/m, '');
  const s = boot(stripped);
  assert.equal(s.ctx._err, undefined, 'demo boot error: ' + s.ctx._err);
  const demo = s.ctx.statDemo;
  assert.equal(demo.sceneIdx(), 0);
  assert.equal(demo.columns(), 2);
  assert.ok(/HEALTH/.test(demo.statusLine()), 'first panel is health: ' + demo.statusLine());
  let t = buildTree(s.messages);
  const first = demo.getCurrentId();
  assert.ok(first > 0);
  assert.equal(rowsOf(t, first).length, 2, '4 metrics at 2 columns');
  vm.runInContext('__lume_dispatchPress(statDemo.cycleBtn);', s.ctx);
  assert.equal(demo.sceneIdx(), 1);
  assert.ok(/SYSTEM/.test(demo.statusLine()), 'second panel is system');
  vm.runInContext('__lume_dispatchPress(statDemo.cycleBtn);', s.ctx);
  assert.equal(demo.sceneIdx(), 2);
  assert.ok(/FINANCE/.test(demo.statusLine()), 'third panel is finance');
  vm.runInContext('__lume_dispatchPress(statDemo.cycleBtn);', s.ctx);
  assert.equal(demo.sceneIdx(), 0);
  vm.runInContext('__lume_dispatchPress(statDemo.colsBtn);', s.ctx);
  assert.equal(demo.columns(), 4);
  t = buildTree(s.messages);
  assert.equal(rowsOf(t, demo.getCurrentId()).length, 1, '4 metrics at 4 columns');
  vm.runInContext('__lume_dispatchPress(statDemo.colsBtn);', s.ctx);
  assert.equal(demo.columns(), 2);
  const fallback = boot('delete lume.ui.shell.Stat;\n' + stripped);
  assert.equal(fallback.ctx._err, undefined, 'fallback boot error: ' + fallback.ctx._err);
  const fallbackNodes = [...buildTree(fallback.messages).nodes.values()];
  assert.equal(fallbackNodes.some(n => n.kind === NODE_TEXT && n.attrs[ATTR_TEXT] === 'stat n/a'), true,
    'fallback renders stat n/a');
});

console.log('PASS r367_stat ' + cases + '/' + cases + ' cases');
