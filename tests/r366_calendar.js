/* r366 host harness for lume.ui.shell.Calendar:
 * static 6x7 month grid, pure View/Text layout, no Canvas/timers/effects/onPause,
 * leap-year date math via the non-enumerable pure helper, exact column x/width
 * alignment, selected/today/marks rendering, empty and bad input, weekday
 * headers, title, grid lines, width resolution, idempotent dispose and the
 * calendar_demo consumer smoke + fallback. Standalone CommonJS.
 *
 *   node tests/r366_calendar.js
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
const ATTR_RADIUS = 12;
const ATTR_BORDER_WIDTH = 13;
const ATTR_BORDER_COLOR = 14;
const ATTR_X = 18;
const ATTR_Y = 19;
const ATTR_TEXT_FONT = 55;
const ATTR_TEXT_COLOR = 58;

const ACCENT = 0x40D8B0;
const DANGER = 0xFF6B79;
const SUCCESS = 0x40D8B0;
const BG = 0x07111D;
const TEXT = 0xF2F7FB;
const TEXT_DIM = 0x9EB3C6;

let cases = 0;
function check(name, fn) {
  fn();
  cases++;
  console.log('PASS r366_calendar ' + name);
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
function directChildren(tree, id) {
  return ((tree.nodes.get(id) || {}).children || []).map(c => tree.nodes.get(c)).filter(Boolean);
}
function geo(expr) {
  const s = boot(`globalThis._g = lume.ui.shell.calendarMonthGrid(${expr});`);
  assert.equal(s.ctx._err, undefined, 'geometry helper threw: ' + s.ctx._err);
  return JSON.parse(JSON.stringify(s.ctx._g));
}
function throwMessage(appJs) { return boot(appJs).ctx._err; }
function gridRows(tree, rootId, cellHeight) {
  return directChildren(tree, rootId).filter(n =>
    n.kind === NODE_VIEW && n.attrs[ATTR_HEIGHT] === cellHeight && n.children.length === 7);
}

// 1. Export, View root, zero Canvas/timers/effects/onPause, internal helper hidden.
check('1 exports shell.Calendar with View root, 0 Canvas, 0 timers, 0 effects, 0 onPause', () => {
  const s = boot(`
    var origOnPause = lume.app.onPause;
    var origSetInterval = lume.system.setInterval;
    var origSetTimeout = lume.system.setTimeout;
    globalThis._pauseAdds = 0; globalThis._timers = 0;
    globalThis._effectsBefore = __allEffects.length;
    lume.app.onPause = function (cb) { _pauseAdds++; return origOnPause(cb); };
    lume.system.setInterval = function () { _timers++; return origSetInterval.apply(this, arguments); };
    lume.system.setTimeout = function () { _timers++; return origSetTimeout.apply(this, arguments); };
    globalThis._fnType = typeof lume.ui.shell.Calendar;
    globalThis._geoType = typeof lume.ui.shell.calendarMonthGrid;
    globalThis._enumerable = Object.keys(lume.ui.shell).indexOf('calendarMonthGrid') >= 0;
    globalThis._t = lume.ui.shell.Calendar({year:2026, month:12});
    globalThis._effectsAfter = __allEffects.length;
  `);
  assert.equal(s.ctx._fnType, 'function');
  assert.equal(s.ctx._geoType, 'function');
  assert.equal(s.ctx._enumerable, false, 'internal geometry helper is not enumerable');
  assert.equal(s.ctx._pauseAdds, 0, 'no app onPause subscription');
  assert.equal(s.ctx._timers, 0, 'no timers');
  assert.equal(s.ctx._effectsAfter, s.ctx._effectsBefore, 'zero effects');
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._t);
  assert.ok(root, 'root node created');
  assert.equal(root.kind, NODE_VIEW);
  assert.equal(root.attrs[ATTR_WIDTH], 480, 'default width = screen width');
  assert.equal(t.live.filter(n => n.kind === NODE_CANVAS).length, 0, 'zero Canvas nodes');
});

// 2. Pure date math: leap rules, month lengths and known first-weekday offsets.
check('2 date math: leap rules, month lengths and weekStart offsets', () => {
  assert.equal(geo(`{year:2024,month:2}`).daysInMonth, 29, '2024-02 leap');
  assert.equal(geo(`{year:2023,month:2}`).daysInMonth, 28, '2023-02 common');
  assert.equal(geo(`{year:1900,month:2}`).daysInMonth, 28, '1900 not leap');
  assert.equal(geo(`{year:2000,month:2}`).daysInMonth, 29, '2000 leap');
  assert.equal(geo(`{year:2100,month:2}`).daysInMonth, 28, '2100 not leap');
  assert.equal(geo(`{year:2026,month:4}`).daysInMonth, 30);
  assert.equal(geo(`{year:2026,month:6}`).daysInMonth, 30);
  assert.equal(geo(`{year:2026,month:9}`).daysInMonth, 30);
  assert.equal(geo(`{year:2026,month:11}`).daysInMonth, 30);
  assert.equal(geo(`{year:2026,month:1}`).daysInMonth, 31);
  assert.equal(geo(`{year:2026,month:12}`).daysInMonth, 31);
  const feb24 = geo(`{year:2024,month:2}`);
  assert.equal(feb24.firstWeekday, 4, '2024-02-01 is Thursday');
  assert.equal(feb24.offset, 4, 'Sunday start offset');
  assert.equal(geo(`{year:2024,month:2,weekStart:1}`).offset, 3, 'Monday start offset');
  const dec26 = geo(`{year:2026,month:12}`);
  assert.equal(dec26.firstWeekday, 2, '2026-12-01 is Tuesday');
  assert.equal(dec26.offset, 2);
  assert.equal(geo(`{year:2026,month:12,weekStart:1}`).offset, 1);
  assert.equal(geo(`{year:2027,month:1}`).firstWeekday, 5, '2027-01-01 is Friday');
  assert.deepEqual(geo(`{year:2026,month:12}`).weekdays, ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']);
  assert.deepEqual(geo(`{year:2026,month:12,weekStart:1}`).weekdays, ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']);
  assert.equal(geo(`{year:2026,month:12}`).title, 'DECEMBER 2026');
  assert.equal(geo(`{year:2026,month:1}`).prevDays, 31, 'previous month length');
});

// 3. Fixed 6x7 shape with 42 cells for both short and long months.
check('3 fixed 6x7 grid shape regardless of month length or offset', () => {
  const casesIn = [
    { year: 2024, month: 2, weekStart: 0 },
    { year: 2026, month: 4, weekStart: 1 },
    { year: 2026, month: 12, weekStart: 0 }
  ];
  casesIn.forEach((props, i) => {
    const s = boot(`globalThis._t = lume.ui.shell.Calendar(${JSON.stringify(props)});`);
    assert.equal(s.ctx._err, undefined);
    const t = buildTree(s.messages);
    const rows = gridRows(t, s.ctx._t, 40);
    assert.equal(rows.length, 6, 'case ' + i + ': 6 date rows');
    rows.forEach(row => assert.equal(row.children.length, 7, 'case ' + i + ': 7 cells per row'));
    assert.equal(textsOf(t, s.ctx._t).length, 7 + 42 + 1, '7 weekdays + 42 numbers + 1 title');
  });
});

// 4. Column widths: floor, last column absorbs remainder, exact x across all rows.
check('4 exact x/width alignment across header and all six date rows', () => {
  [448, 360, 449].forEach(width => {
    const s = boot(`globalThis._t = lume.ui.shell.Calendar({year:2026,month:12,width:${width}});`);
    const t = buildTree(s.messages);
    const root = t.nodes.get(s.ctx._t);
    const base = Math.floor(width / 7);
    const expectW = [0, 1, 2, 3, 4, 5, 6].map(c => c === 6 ? width - base * 6 : base);
    const expectX = [];
    let acc = 0;
    expectW.forEach(w => { expectX.push(acc); acc += w; });
    assert.equal(expectW.reduce((a, b) => a + b, 0), width, 'widths sum exactly');
    const headerTexts = directChildren(t, directChildren(t, s.ctx._t).find(n => n.kind === NODE_VIEW && n.attrs[ATTR_HEIGHT] === 20).id);
    headerTexts.forEach((n, c) => {
      assert.equal(n.attrs[ATTR_X], expectX[c], 'header x col ' + c);
      assert.equal(n.attrs[ATTR_WIDTH], expectW[c], 'header width col ' + c);
    });
    const rows = gridRows(t, s.ctx._t, 40);
    rows.forEach((row, r) => {
      row.children.forEach((cid, c) => {
        const cell = t.nodes.get(cid);
        assert.equal(cell.attrs[ATTR_X], expectX[c], 'row ' + r + ' col ' + c + ' x');
        assert.equal(cell.attrs[ATTR_WIDTH], expectW[c], 'row ' + r + ' col ' + c + ' width');
        assert.equal(cell.attrs[ATTR_X], headerTexts[c].attrs[ATTR_X], 'x matches header');
      });
    });
    assert.equal(root.attrs[ATTR_WIDTH], width);
  });
});

// 5. Day numbers, out-of-month blanks and showAdjacent leading/trailing days.
check('5 day numbers, blanks and dim adjacent-month days', () => {
  const s = boot(`
    globalThis._plain = lume.ui.shell.Calendar({year:2024, month:2, title:false, weekHeader:false});
    globalThis._adj = lume.ui.shell.Calendar({year:2024, month:2, title:false, weekHeader:false, showAdjacent:true});
  `);
  const t = buildTree(s.messages);
  const plainRows = gridRows(t, s.ctx._plain, 40);
  const adjRows = gridRows(t, s.ctx._adj, 40);
  const numbers = rows => rows.map(r => r.children.map(cid =>
    (t.nodes.get(cid).children.map(k => t.nodes.get(k)).find(n => n.kind === NODE_TEXT) || {}).attrs[ATTR_TEXT] || '')).flat();
  const pn = numbers(plainRows), an = numbers(adjRows);
  assert.equal(pn.slice(0, 4).every(x => x === ''), true, 'leading blanks');
  assert.equal(pn[4], '1', 'Feb 1 sits at offset 4');
  assert.equal(pn[32], '29', 'Feb 29 present');
  assert.equal(pn.slice(33).every(x => x === ''), true, 'trailing blanks');
  assert.equal(an[0], '28', 'leading adjacent day from January');
  assert.equal(an[3], '31', 'leading adjacent day 31');
  assert.equal(an[33], '1', 'trailing adjacent day from March');
  const dimTexts = childrenOf(t, s.ctx._adj, NODE_TEXT).filter(n => n.attrs[ATTR_TEXT_COLOR] === TEXT_DIM);
  assert.equal(dimTexts.length, 4 + 9, '4 leading + 9 trailing dim adjacent numbers');
});

// 6. Selected contrast fill, today 1px accent ring, and both at once.
check('6 selected contrast ink and today border use verified border attrs', () => {
  const s = boot(`
    globalThis._t = lume.ui.shell.Calendar({year:2026,month:12,width:448,
      selected:8, today:8, marks:[{day:8},{day:15,tone:'danger'},{day:28,tone:'success'}]});
  `);
  const t = buildTree(s.messages);
  const rows = gridRows(t, s.ctx._t, 40);
  const cellAt = day => {
    const g = geo(`{year:2026,month:12}`);
    const idx = g.offset + day - 1;
    return t.nodes.get(rows[Math.floor(idx / 7)].children[idx % 7]);
  };
  const d8 = cellAt(8);
  assert.equal(d8.attrs[ATTR_BG_COLOR], ACCENT, 'selected cell background accent');
  assert.equal(d8.attrs[ATTR_BORDER_WIDTH], 1, 'today border width');
  assert.equal(d8.attrs[ATTR_BORDER_COLOR], ACCENT, 'today border color accent');
  const num8 = t.nodes.get(d8.children[0]);
  assert.equal(num8.attrs[ATTR_TEXT_COLOR], BG, 'contrast ink is dark bg over bright accent');
  const d15 = cellAt(15);
  assert.equal(d15.attrs[ATTR_BG_COLOR], undefined, 'unselected cell has no fill');
  assert.equal(d15.attrs[ATTR_BORDER_WIDTH], undefined, 'non-today cell has no border');
  const dots = childrenOf(t, s.ctx._t, NODE_VIEW).filter(n => n.attrs[ATTR_WIDTH] === 4 && n.attrs[ATTR_HEIGHT] === 4);
  assert.equal(dots.length, 3, 'three mark dots');
  assert.deepEqual(dots.map(d => d.attrs[ATTR_BG_COLOR]), [ACCENT, DANGER, SUCCESS]);
  dots.forEach(d => assert.equal(d.attrs[ATTR_RADIUS], 2, '4px dot is round'));
});

// 7. Mark validation: duplicates ignored, bad entries skipped, non-array empty.
check('7 marks ignore duplicates and bad entries, non-array treated as empty', () => {
  const s = boot(`
    globalThis._t = lume.ui.shell.Calendar({year:2026,month:12,
      marks:[{day:8},{day:8,tone:'danger'},{day:'9'},{day:0},{day:32},{tone:'accent'},null,'x',{day:10,tone:'bogus'}]});
    globalThis._bad = lume.ui.shell.Calendar({year:2026,month:12,marks:'nope'});
  `);
  const t = buildTree(s.messages);
  const dotsOf = root => childrenOf(t, root, NODE_VIEW).filter(n => n.attrs[ATTR_WIDTH] === 4 && n.attrs[ATTR_HEIGHT] === 4);
  assert.equal(dotsOf(s.ctx._t).length, 2, 'day 8 first wins + day 10 with default tone');
  assert.deepEqual(dotsOf(s.ctx._t).map(d => d.attrs[ATTR_BG_COLOR]), [ACCENT, ACCENT]);
  assert.equal(dotsOf(s.ctx._bad).length, 0, 'non-array marks -> no dots');
});

// 8. More than 32 marks throws RangeError.
check('8 marks longer than 32 throws RangeError', () => {
  const marks = JSON.stringify(Array.from({ length: 33 }, (_, i) => ({ day: (i % 31) + 1 })));
  const msg = throwMessage(`try { lume.ui.shell.Calendar({year:2026,month:12,marks:${marks}}); } catch (e) { globalThis._err = e.name + ': ' + e.message; }`);
  assert.match(String(msg), /^RangeError: /);
  assert.match(String(msg), /at most 32 marks/);
  const marks32 = JSON.stringify(Array.from({ length: 32 }, (_, i) => ({ day: (i % 31) + 1 })));
  const ok = throwMessage(`try { lume.ui.shell.Calendar({year:2026,month:12,marks:${marks32}}); } catch (e) { globalThis._err = e.name; }`);
  assert.equal(ok, undefined, '32 marks accepted');
});

// 9. Default props use the current year/month and exactly one Date construction.
check('9 missing props render current month with one clock read', () => {
  const s = boot(`
    var RD = Date;
    globalThis._dateCalls = 0;
    globalThis.Date = function () { globalThis._dateCalls++; return new RD(2026, 11, 8); };
    globalThis._t = lume.ui.shell.Calendar();
    globalThis.Date = RD;
  `);
  assert.equal(s.ctx._err, undefined);
  assert.equal(s.ctx._dateCalls, 1, 'new Date() called once');
  const t = buildTree(s.messages);
  assert.ok(textsNamed(t, s.ctx._t, 'DECEMBER 2026').length === 1, 'title uses current year/month');
});

// 10. Explicit year+month never reads the clock; weekStart default is Sunday.
check('10 explicit year and month read no clock on later constructions', () => {
  const s = boot(`
    var RD = Date;
    globalThis._dateCalls = 0;
    globalThis.Date = function () { globalThis._dateCalls++; return new RD(2026, 11, 8); };
    globalThis._a = lume.ui.shell.Calendar({year:2024,month:2});
    globalThis._b = lume.ui.shell.Calendar({year:2027,month:1,weekStart:1});
    globalThis.Date = RD;
  `);
  assert.equal(s.ctx._dateCalls, 0, 'zero clock reads');
  const t = buildTree(s.messages);
  assert.equal(textsNamed(t, s.ctx._a, 'FEBRUARY 2024').length, 1);
  assert.equal(textsNamed(t, s.ctx._b, 'JANUARY 2027').length, 1);
  assert.equal(textsNamed(t, s.ctx._b, 'MON').length, 1, 'Monday-start header');
});

// 11. RangeError on bad year, month or weekStart.
check('11 invalid year/month/weekStart throw RangeError', () => {
  const bad = ['{year:1899,month:1}', '{year:3000,month:1}', '{year:2026.5,month:1}',
    '{year:2026,month:0}', '{year:2026,month:13}', '{year:2026,month:2.5}',
    '{year:2026,month:2,weekStart:2}', '{year:2026,month:2,weekStart:0.5}'];
  bad.forEach((props, i) => {
    const msg = throwMessage(`try { lume.ui.shell.Calendar(${props}); } catch (e) { globalThis._err = e.name; }`);
    assert.equal(String(msg), 'RangeError', 'case ' + i + ': ' + props);
  });
  const monthOnly = throwMessage(`try { lume.ui.shell.Calendar({month:2}); } catch (e) { globalThis._err = e.name; }`);
  assert.equal(String(monthOnly), 'RangeError', 'month alone needs a valid year');
});

// 12. Out-of-range selected/today are ignored without throwing.
check('12 out-of-range selected and today are ignored', () => {
  const s = boot(`
    globalThis._t = lume.ui.shell.Calendar({year:2026,month:12,selected:32,today:-1,width:448});
    globalThis._u = lume.ui.shell.Calendar({year:2026,month:12,selected:'8',today:3.5,width:448});
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const filled = root => childrenOf(t, root, NODE_VIEW).filter(n => n.attrs[ATTR_BG_COLOR] === ACCENT).length;
  const ringed = root => childrenOf(t, root, NODE_VIEW).filter(n => n.attrs[ATTR_BORDER_WIDTH] === 1).length;
  assert.equal(filled(s.ctx._t), 0, 'no selected cell');
  assert.equal(ringed(s.ctx._t), 0, 'no today cell');
  assert.equal(filled(s.ctx._u), 0, 'string selected ignored');
  assert.equal(ringed(s.ctx._u), 0, 'fractional today ignored');
});

// 13. weekHeader/title/grid toggles and 1px textDim grid lines.
check('13 weekHeader/title/grid toggles and grid line geometry', () => {
  const s = boot(`
    globalThis._bare = lume.ui.shell.Calendar({year:2026,month:12,title:false,weekHeader:false,width:448});
    globalThis._grid = lume.ui.shell.Calendar({year:2026,month:12,grid:true,width:448});
  `);
  const t = buildTree(s.messages);
  assert.equal(textsOf(t, s.ctx._bare).length, 42, 'no header/title text nodes');
  const bareRows = gridRows(t, s.ctx._bare, 40);
  assert.equal(bareRows.length, 6, 'grid still 6 rows');
  const gridViews = childrenOf(t, s.ctx._grid, NODE_VIEW).filter(n =>
    n.attrs[ATTR_BG_COLOR] === TEXT_DIM && (n.attrs[ATTR_WIDTH] === 1 || n.attrs[ATTR_HEIGHT] === 1));
  assert.equal(gridViews.length, 11, '6 vertical + 5 horizontal separators');
  assert.equal(gridViews.filter(n => n.attrs[ATTR_WIDTH] === 1).length, 6);
  assert.equal(gridViews.filter(n => n.attrs[ATTR_HEIGHT] === 1).length, 5);
  gridViews.forEach(n => assert.equal(n.attrs[ATTR_BG_COLOR], TEXT_DIM));
  const plainViews = childrenOf(t, s.ctx._bare, NODE_VIEW).filter(n =>
    n.attrs[ATTR_BG_COLOR] === TEXT_DIM && (n.attrs[ATTR_WIDTH] === 1 || n.attrs[ATTR_HEIGHT] === 1));
  assert.equal(plainViews.length, 0, 'no grid lines by default');
});

// 14. Width resolution: explicit > style > parent > screen > 448.
check('14 width resolves explicit > style.width > parent > screen > 448', () => {
  const s = boot(`
    globalThis._explicit = lume.ui.shell.Calendar({year:2026,month:12,width:300});
    globalThis._fromStyle = lume.ui.shell.Calendar({year:2026,month:12,style:{width:280}});
    var parent = View({style:{width:333}}, []);
    globalThis._fromParent = lume.ui.shell.Calendar({year:2026,month:12,parent:parent});
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  assert.equal(t.nodes.get(s.ctx._explicit).attrs[ATTR_WIDTH], 300);
  assert.equal(t.nodes.get(s.ctx._fromStyle).attrs[ATTR_WIDTH], 280);
  assert.equal(t.nodes.get(s.ctx._fromParent).attrs[ATTR_WIDTH], 333);
  const noScreen = boot(`globalThis.__lumeScreen = undefined;
    globalThis._t = lume.ui.shell.Calendar({year:2026,month:12});`);
  assert.equal(buildTree(noScreen.messages).nodes.get(noScreen.ctx._t).attrs[ATTR_WIDTH], 448);
});

// 15. Cell/font sizes and defaults; bad numeric values fall back safely.
check('15 cellHeight/fontSize/headerFontSize defaults and overrides', () => {
  const s = boot(`
    globalThis._d = lume.ui.shell.Calendar({year:2026,month:12});
    globalThis._o = lume.ui.shell.Calendar({year:2026,month:12,cellHeight:52,fontSize:19,headerFontSize:13});
    globalThis._b = lume.ui.shell.Calendar({year:2026,month:12,cellHeight:'x',fontSize:0,headerFontSize:-2});
  `);
  const t = buildTree(s.messages);
  assert.equal(gridRows(t, s.ctx._d, 40).length, 6, 'default cell height 40');
  assert.equal(gridRows(t, s.ctx._o, 52).length, 6, 'cellHeight override');
  assert.equal(gridRows(t, s.ctx._b, 40).length, 6, 'bad cellHeight falls back');
  const dayFont = (root, size) => textsOf(t, root).filter(n => n.attrs[ATTR_TEXT_FONT] === size).length;
  assert.ok(dayFont(s.ctx._d, 15) >= 42, 'default day font 15');
  assert.ok(dayFont(s.ctx._o, 19) >= 42, 'day font override');
  assert.ok(dayFont(s.ctx._b, 15) >= 42, 'bad day font falls back');
  const headerTexts = textsOf(t, s.ctx._d).filter(n => ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'].indexOf(n.attrs[ATTR_TEXT]) >= 0);
  assert.equal(headerTexts.length, 7);
  headerTexts.forEach(n => assert.equal(n.attrs[ATTR_TEXT_FONT], 11, 'default header font 11'));
});

// 16. dispose removes the entire subtree and is idempotent.
check('16 shell.dispose removes the whole subtree and is idempotent', () => {
  const s = boot(`
    globalThis._b = __allEffects.length;
    globalThis._t = lume.ui.shell.Calendar({year:2026,month:12,marks:[{day:1}]});
    lume.ui.shell.dispose(_t);
    lume.ui.shell.dispose(_t);
    globalThis._a = __allEffects.length;
  `);
  const removed = s.messages.filter(m => m[0] === 'remove').map(m => m[1]);
  const t = buildTree(s.messages);
  assert.equal(s.ctx._a, s.ctx._b, 'no effects to release');
  assert.equal(removed.length, new Set(removed).size, 'idempotent: root removed once');
  assert.ok(removed.indexOf(s.ctx._t) >= 0, 'root removed');
  assert.equal(t.isAlive(s.ctx._t), false, 'root no longer alive');
  for (const n of t.live) assert.notEqual(n.parent, s.ctx._t, 'no child survives under disposed root');
});

// 17. Parent mounting and highest-priority style overrides.
check('17 parent mounting and style overrides apply', () => {
  const s = boot(`
    var parent = View({style:{width:400,height:400}}, []);
    globalThis._parent = parent;
    globalThis._t = lume.ui.shell.Calendar({year:2026,month:12,parent:parent,style:{height:999}});
  `);
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._t);
  assert.equal(t.nodes.get(root.parent).id, s.ctx._parent, 'mounted under supplied parent');
  assert.equal(root.attrs[ATTR_WIDTH], 400, 'parent width used');
  assert.equal(root.attrs[ATTR_HEIGHT], 999, 'root style override wins');
});

// 18. Consumer app smoke: three calendars, CYCLE/TODAY/WIDTH/GRID, fallback.
check('18 calendar_demo cycles 3 months and toggles TODAY/WIDTH/GRID with fallback', () => {
  const appSrc = fs.readFileSync('examples/calendar_demo/app.js', 'utf8');
  assert.equal(/[^\x00-\x7F]/.test(appSrc), false, 'calendar_demo must stay pure ASCII');
  const stripped = appSrc.replace(/^\s*import\s+['"][^'"]+['"];\s*$/m, '');
  const s = boot(stripped);
  assert.equal(s.ctx._err, undefined, 'demo boot error: ' + s.ctx._err);
  const demo = s.ctx.calendarDemo;
  assert.equal(demo.sceneIdx(), 0);
  assert.equal(demo.selectedDay(), 8);
  assert.equal(demo.narrow(), false);
  assert.equal(demo.gridOn(), false);
  assert.equal(demo.statusLine(), 'DECEMBER 2026 | DAY: 08 | W: 448 | GRID: OFF');
  const firstId = demo.getCurrentId();
  assert.ok(firstId > 0);
  let t = buildTree(s.messages);
  assert.equal(textsNamed(t, firstId, 'DECEMBER 2026').length, 1, 'first calendar title');
  vm.runInContext('__lume_dispatchPress(calendarDemo.todayBtn);', s.ctx);
  assert.equal(demo.selectedDay(), 15);
  vm.runInContext('__lume_dispatchPress(calendarDemo.todayBtn);', s.ctx);
  assert.equal(demo.selectedDay(), 28);
  vm.runInContext('__lume_dispatchPress(calendarDemo.todayBtn);', s.ctx);
  assert.equal(demo.selectedDay(), 8);
  vm.runInContext('__lume_dispatchPress(calendarDemo.widthBtn);', s.ctx);
  assert.equal(demo.narrow(), true);
  t = buildTree(s.messages);
  assert.equal(t.nodes.get(demo.getCurrentId()).attrs[ATTR_WIDTH], 360, 'WIDTH rebuild at 360');
  vm.runInContext('__lume_dispatchPress(calendarDemo.gridBtn);', s.ctx);
  assert.equal(demo.gridOn(), true);
  assert.equal(demo.statusLine(), 'DECEMBER 2026 | DAY: 08 | W: 360 | GRID: ON');
  vm.runInContext('__lume_dispatchPress(calendarDemo.cycleBtn);', s.ctx);
  assert.equal(demo.sceneIdx(), 1);
  t = buildTree(s.messages);
  assert.equal(buildTree(s.messages).isAlive(firstId), false, 'previous calendar disposed on CYCLE');
  assert.equal(t.live.filter(n => n.kind === NODE_TEXT).some(n => n.attrs[ATTR_TEXT] === 'FEBRUARY 2024'), true);
  vm.runInContext('__lume_dispatchPress(calendarDemo.cycleBtn);', s.ctx);
  assert.equal(demo.sceneIdx(), 2);
  t = buildTree(s.messages);
  assert.equal(t.live.filter(n => n.kind === NODE_TEXT).some(n => n.attrs[ATTR_TEXT] === 'JANUARY 2027'), true);
  vm.runInContext('__lume_dispatchPress(calendarDemo.cycleBtn);', s.ctx);
  assert.equal(demo.sceneIdx(), 0);

  const logs = [];
  const fb = runApp(shell + '\ndelete lume.ui.shell.Calendar;\n' + stripped, {
    onLog: (...args) => logs.push(args.join(' '))
  });
  assert.equal(fb.ctx._err, undefined, 'fallback boot error: ' + fb.ctx._err);
  assert.ok(logs.some(l => l.indexOf('calendar n/a') >= 0), 'fallback logs calendar n/a');
  const fbTree = buildTree(fb.messages);
  assert.ok(fbTree.live.some(n => n.kind === NODE_TEXT && n.attrs[ATTR_TEXT] === 'calendar n/a'),
    'fallback renders calendar n/a text');
});

console.log('ALL ' + cases + ' r366_calendar checks passed');
