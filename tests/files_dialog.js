/*
 * r386 host harness for examples/files (wrist-native icon-grid redesign).
 * Standalone CommonJS: node tests/files_dialog.js
 *
 * Old (r206/r37) assertions migrated to the new paradigm:
 *   1) askDelete two-stage status + Fs.list removal  -> kept verbatim (case 4),
 *      now driven through __r386AskDelete on the new app.
 *   2) Dialog "Delete" button text + press           -> replaced by inline
 *      status line: "press DEL again to delete <name>" then "Deleted <name>"
 *      (case 4). Reason: shell.Dialog was removed with the shell import.
 *   3) Toast "Deleted demo.txt" message               -> replaced by the bound
 *      status Text carrying the same string (case 4). Reason: no shell.Toast.
 *   4) 1000-entry / <=240 draw-call frame budget      -> kept (case 11); the
 *      fixed 4-cell grid makes it cheaper, not less enforced.
 * New paradigm invariants: ASCII/no-shell, 3 font tiers, 8px grid, 4x>=96px
 * cells, 9-dot window, 3x72px thumb buttons, swipe + long-press paging,
 * selection highlight, two-stage DEL, NEW via longpress, preview tiers.
 * No board here: real touch feel / legibility stay deferred to bring-up.
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { runApp } = require('./lib/prelude_runner');

const source = fs.readFileSync('examples/files/app.js', 'utf8');
/* r394: the app imports runtime/wrist.js; the vm harness prepends the module
 * itself (no module resolution in runInContext), so strip the import line. */
const wrist = fs.readFileSync('runtime/wrist.js', 'utf8');
const runnable = wrist + '\n' + source.replace(/^\s*import\s+[^;]+;\s*$/gm, '');
const ATTR_TEXT = 0, ATTR_BG = 1, ATTR_W = 2, ATTR_H = 3, ATTR_VISIBLE = 5, ATTR_RADIUS = 12, ATTR_BORDER_COLOR = 14;
const ACCENT = 0x40D8B0, SURFACE_ALT = 0x1C3449;
let cases = 0;
function check(name, fn) { fn(); cases++; console.log('PASS files ' + name); }

function app(options) {
  const store = (options && options.files) || { '/': ['demo.txt', 'photos'], '/photos': ['image.raw'], '/photos/': ['image.raw'] };
  const s = runApp(runnable, Object.assign({ files: store }, options || {}));
  /* Host Fs.mkdir/read stubs are no-ops; make them stateful for the semantic
   * cases so mkdir-after and preview-after assertions are meaningful. */
  s.ctx.Fs.mkdir = function (p) {
    const dir = p.slice(0, p.lastIndexOf('/') + 1);
    store[dir] = store[dir] || [];
    const name = p.slice(dir.length);
    if (store[dir].indexOf(name) < 0) store[dir].push(name);
    store[p + '/'] = [];
    return 0;
  };
  s.ctx.Fs.read = function () { return 'hello\nworld'; };
  return s;
}
function nodes(s) {
  const out = {};
  for (const m of s.messages) {
    if (m[0] === 'create') out[m[1]] = { id: m[1], attrs: {} };
    else if (m[0] === 'attr' && out[m[1]]) out[m[1]].attrs[m[2]] = m[3];
  }
  return out;
}
function textIds(s, text) {
  return s.messages.filter(m => m[0] === 'attr' && m[2] === ATTR_TEXT && m[3] === text).map(m => m[1]);
}
function lastAttr(s, id, attr) {
  const ms = s.messages.filter(m => m[0] === 'attr' && m[1] === id && m[2] === attr);
  return ms.length ? ms[ms.length - 1][3] : undefined;
}
function buttonId(s, title) {
  return Object.keys(nodes(s)).map(Number).find(id => nodes(s)[id].attrs[ATTR_TEXT] === title);
}
function dots(s) {
  return Object.values(nodes(s)).filter(n =>
    n.attrs[ATTR_W] === 8 && n.attrs[ATTR_H] === 8 && n.attrs[ATTR_RADIUS] === 4);
}
function buttons(s) {
  return Object.values(nodes(s)).filter(n =>
    n.attrs[ATTR_H] === 72 && typeof n.attrs[ATTR_TEXT] === 'string');
}
function hold(s, id) {
  s.gesture(id, 0, 10, 10, 0);
  s.gesture(id, 1, 10, 10, 500);
}
function swipe(s, from, to) {
  const id = s.ctx.__r386Files.root;
  s.gesture(id, 0, from, 200, 0);
  s.gesture(id, 1, to, 200, 20);
  s.gesture(id, 2, to, 200, 40);
}

check('source is ASCII-only, shell-free, 3 font tiers and 8px padding grid', () => {
  assert.ok(/^[\x00-\x7F]*$/.test(source), 'no Unicode glyphs in firmware fonts');
  const imports = [...source.matchAll(/^\s*import\s+([^;]+);\s*$/gm)].map(m => m[1].trim());
  assert.deepEqual(imports, ["'../../runtime/wrist.js'"], 'wrist is the only module import');
  assert.ok(!/lume\.ui\.shell\./.test(source), 'no shell component dependency');
  const fonts = [...new Set([...source.matchAll(/fontSize\s*:\s*(\d+)/g)].map(m => Number(m[1])))].sort((a, b) => a - b);
  assert.deepEqual(fonts, [20, 28, 44], 'three tiers, min >= 12');
  const pads = [...source.matchAll(/padding\s*:\s*(\d+)/g)].map(m => Number(m[1]));
  assert.ok(pads.every(p => p === 0 || p >= 8), 'thin pads: ' + pads.filter(p => p > 0 && p < 8));
});

check('r394/r395 wrist helpers are wired, thumb row keeps its longpress affordances', () => {
  assert.ok(source.includes("import '../../runtime/wrist.js';"), 'wrist module imported');
  assert.ok(source.includes('var G = lume.ui.wrist.geometry();'), 'geometry from wrist');
  assert.ok(source.includes('lume.ui.wrist.dots({'), 'dots from wrist');
  assert.ok(source.includes('lume.ui.wrist.pager({'), 'pager from wrist');
  /* r395: the three-button row now comes from wrist.buttonRow, which carries
   * per-button hold callbacks instead of three inline gesture bindings. */
  assert.ok(source.includes('lume.ui.wrist.buttonRow({'), 'button row from wrist');
  assert.equal((source.match(/onLongPress:/g) || []).length, 3,
    'three hold affordances retained');
  const s = app();
  const thumbs = buttons(s);
  assert.equal(thumbs.length, 3, 'three 72px thumb buttons');
  const CW = s.ctx.CW;
  const expected = Math.floor((CW - 8 * 2) / 3);
  for (const n of thumbs) {
    assert.equal(n.attrs[ATTR_W], expected, 'thumb width floor((CW-16)/3) = ' + expected);
    assert.equal(n.attrs[ATTR_H], 72, '72px thumb height');
  }
});

check('first screen shows current directory, one-line status and four >=96px cells', () => {
  const s = app();
  const F = s.ctx.__r386Files;
  assert.equal(F.cwd(), '/');
  assert.equal(F.page(), 0);
  assert.equal(F.cells.length, 4);
  const cellNodes = F.cells.map(id => nodes(s)[id]);
  assert.ok(cellNodes.every(n => n.attrs[ATTR_W] >= 96 && n.attrs[ATTR_H] >= 96), '4 large icon cells');
  assert.equal(textIds(s, '/').length, 1, 'current directory line');
  assert.equal(textIds(s, '2 items').length, 1, 'single-line storage status');
  assert.equal(textIds(s, 'photos').length, 1);
  assert.equal(textIds(s, 'demo.txt').length, 1);
  assert.equal(textIds(s, 'PH').length, 1, 'ASCII folder glyph');
  assert.equal(textIds(s, 'DE').length, 1, 'ASCII file glyph');
});

check('cell tap selects with an accent border and OPEN enters the directory', () => {
  const s = app();
  const F = s.ctx.__r386Files;
  s.press(F.cells[0]);                 // dirs sort first: photos
  assert.equal(F.selected(), 'photos');
  assert.equal(F.isSelected(0), true);
  assert.equal(lastAttr(s, F.cells[0], ATTR_BORDER_COLOR), ACCENT, 'selected cell is highlighted');
  assert.equal(lastAttr(s, F.cells[1], ATTR_BORDER_COLOR), SURFACE_ALT, 'other cells stay dim');
  s.press(buttonId(s, 'OPEN'));
  assert.equal(F.cwd(), '/photos/');
  assert.equal(F.selected(), null);
  assert.equal(textIds(s, 'image.raw').length, 1);
});

check('two-stage DEL keeps r206 semantics: status confirm then remove (old assertions 1-3)', () => {
  const s = app();
  const F = s.ctx.__r386Files;
  assert.equal(s.ctx.Fs.list('/').includes('demo.txt'), true);
  s.ctx.__r386AskDelete('demo.txt');
  assert.equal(F.status(), 'press DEL again to delete demo.txt', 'first press only arms');
  assert.equal(s.ctx.Fs.list('/').includes('demo.txt'), true, 'still present after first press');
  assert.equal(textIds(s, 'press DEL again to delete demo.txt').length, 1, 'inline status replaced Dialog');
  s.ctx.__r386AskDelete('demo.txt');
  assert.equal(s.ctx.Fs.list('/').includes('demo.txt'), false, 'second press removes');
  assert.equal(F.status(), 'Deleted demo.txt', 'inline status replaced Toast');
  assert.equal(textIds(s, 'Deleted demo.txt').length, 1, 'feedback is a bound status Text');
});

check('DEL button uses the cursor selection and removes on second press', () => {
  const s = app();
  const F = s.ctx.__r386Files;
  s.press(F.cells[1]);                 // demo.txt
  assert.equal(F.selected(), 'demo.txt');
  s.press(buttonId(s, 'DEL'));
  assert.equal(F.status(), 'press DEL again to delete demo.txt');
  s.press(buttonId(s, 'DEL'));
  assert.equal(s.ctx.Fs.list('/').includes('demo.txt'), false);
  assert.equal(F.status(), 'Deleted demo.txt');
});

check('NEW directory via longpress OPEN creates folder-1 and shows it on screen', () => {
  const s = app();
  const F = s.ctx.__r386Files;
  hold(s, buttonId(s, 'OPEN'));
  assert.equal(s.ctx.Fs.list('/').includes('folder-1'), true);
  assert.equal(F.status(), 'Created folder-1');
  assert.equal(textIds(s, 'folder-1').length, 1, 'new entry reloaded into the grid');
});

check('file preview opens/closes with only 28px title and 20px body text', () => {
  const s = app();
  const F = s.ctx.__r386Files;
  s.press(F.cells[1]);
  F.previewSelected();
  assert.deepEqual(JSON.parse(JSON.stringify(F.preview())), { name: 'demo.txt', lines: ['hello', 'world'] });
  assert.equal(lastAttr(s, F.previewPanel, ATTR_VISIBLE), 1);
  assert.equal(textIds(s, 'demo.txt').length >= 1, true);
  assert.equal(textIds(s, 'TAP TO CLOSE').length, 1);
  F.closePreview();
  assert.equal(F.preview(), null);
  assert.equal(lastAttr(s, F.previewPanel, ATTR_VISIBLE), 0);
});

check('1000 entries give a 9-dot window that follows and clamps the page', () => {
  const s = app();
  const F = s.ctx.__r386Files;
  F.seedTestEntries();
  assert.equal(F.pageCount(), 250);
  const ds = dots(s);
  assert.equal(ds.length, 9, 'window capped at 9 dots');
  assert.equal(ds.filter(n => n.attrs[ATTR_BG] === ACCENT).length, 1, 'one active dot');
  assert.equal(ds[0].attrs[ATTR_BG], ACCENT);
  F.gotoPage(1);
  assert.equal(F.page(), 1);
  assert.equal(F.pageStart(), 4);
  assert.equal(dots(s)[1].attrs[ATTR_BG], ACCENT, 'active dot follows the page');
  F.cursor.set(249 * 4);           // jump to last of 250 pages
  assert.equal(F.page(), 249);
  assert.equal(F.dotStart(), 241, 'window clamps at the last page');
});

check('swipe and longpress on the thumb buttons both page, with wrap', () => {
  const s = app();
  const F = s.ctx.__r386Files;
  F.seedTestEntries();
  swipe(s, 200, 140);                  // left flick -> next
  assert.equal(F.page(), 1);
  swipe(s, 140, 200);                  // right flick -> previous
  assert.equal(F.page(), 0);
  swipe(s, 140, 200);
  assert.equal(F.page(), 249, 'right wrap');
  swipe(s, 200, 140);
  assert.equal(F.page(), 0, 'left wrap');
  hold(s, buttonId(s, 'DEL'));         // DEL hold -> next
  assert.equal(F.page(), 1);
  hold(s, buttonId(s, 'UP'));          // UP hold -> previous
  assert.equal(F.page(), 0);
});

check('thumb zone has three 72px buttons and UP still goes to the parent', () => {
  const s = app();
  const F = s.ctx.__r386Files;
  const bs = buttons(s);
  assert.deepEqual(bs.map(n => n.attrs[ATTR_TEXT]), ['UP', 'OPEN', 'DEL']);
  assert.ok(bs.every(n => n.attrs[ATTR_H] >= 72), 'all buttons >= 0.15D');
  assert.ok(bs.every(n => n.attrs[ATTR_W] >= 72));
  s.press(buttonId(s, 'UP'));
  assert.equal(F.status(), 'Already at root', 'UP tap keeps its goUp semantics');
  s.press(F.cells[0]);
  s.press(buttonId(s, 'OPEN'));
  assert.equal(F.cwd(), '/photos/');
  s.press(buttonId(s, 'UP'));
  assert.equal(F.cwd(), '/', 'UP returns to parent');
});

check('466 round geometry keeps the 2x2 grid and 72px buttons inside the safe square', () => {
  const s = app({ screen: { w: 466, h: 466, shape: 'round' } });
  const F = s.ctx.__r386Files;
  const pad = Math.round((466 - 466 / Math.SQRT2) / 2);
  const cw = 466 - 2 * pad;
  const cellNodes = F.cells.map(id => nodes(s)[id]);
  assert.equal(cellNodes[0].attrs[ATTR_W] * 2 + 8, cw, 'two cells + gap = content width');
  assert.ok(cellNodes.every(n => n.attrs[ATTR_W] >= 96 && n.attrs[ATTR_H] >= 96), 'cells stay >=96px');
  assert.ok(buttons(s).every(n => n.attrs[ATTR_H] >= 72), 'round buttons stay thumb-sized');
  assert.ok(dots(s).every(n => n.attrs[ATTR_W] === 8), 'dots keep the 8px grid');
  assert.ok(56 + 8 + 192 + 72 <= cw, 'header + dots + grid + buttons fit 330px content square');
});

check('1000-entry grid stays within the r206 frame budget (old assertion 4)', () => {
  const s = app();
  const F = s.ctx.__r386Files;
  const before = s.messages.length;
  F.seedTestEntries();
  if (typeof s.ctx.__lume_tick === 'function') s.ctx.__lume_tick();
  const drawCalls = s.messages.slice(before).filter(m => m[0] === 'draw').length;
  assert.ok(drawCalls <= 240, 'grid draw calls exceeded 240: ' + drawCalls);
  console.log('       draw calls=' + drawCalls);
});

check('BACK closes preview or goes up, and is swallowed at root', () => {
  const s = app();
  const F = s.ctx.__r386Files;
  assert.equal(vm.runInContext('__lume_back()', s.ctx), false, 'root BACK leaves the app');
  s.press(F.cells[0]);
  s.press(buttonId(s, 'OPEN'));
  assert.equal(F.cwd(), '/photos/');
  assert.equal(vm.runInContext('__lume_back()', s.ctx), true);
  assert.equal(F.cwd(), '/');
});

console.log('ALL FILES CASES PASSED (' + cases + ')');
