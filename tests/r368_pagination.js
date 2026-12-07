/* r368 host harness for lume.ui.shell.Pagination:
 * pure View/Text static pagination bar (zero Canvas, zero timers, zero
 * effects, zero extra onPause subscriptions, zero firmware/prelude changes).
 * Covers export & defaults, hidden paginationWindow helper, full-range and
 * head/middle/tail ellipsis folding, showEdges false, maxButtons clamping,
 * rendered View/Text structure & non-interactive ellipsis, active pill
 * accent + contrast ink, disabled/enabled arrow states & callbacks, page
 * click callbacks (no-op on active page), arrows/showEdges toggles, explicit
 * pages filtering & fallback, input validation & RangeError, width
 * resolution chain, floor + remainder slot x/width alignment, size/theme/
 * parent/style overrides, idempotent shell.dispose(root) cleanup, and
 * examples/pagination_demo/app.js consumer smoke + fallback.
 * Standalone CommonJS.
 *
 *   node tests/r368_pagination.js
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
const ATTR_RADIUS = 12;
const ATTR_X = 18;
const ATTR_SCROLL_DIR = 20;
const ATTR_TEXT_ALIGN = 53;
const ATTR_TEXT_FONT = 55;
const ATTR_TEXT_COLOR = 58;

const INK = {
  bg: 0x07111D,
  surface: 0x132435,
  text: 0xF2F7FB,
  textDim: 0x9EB3C6,
  accent: 0x40D8B0
};

let cases = 0;
function check(name, fn) {
  fn();
  cases++;
  console.log('PASS r368_pagination ' + name);
}

function boot(appJs, options) {
  return runApp(shell + '\n' + appJs, options);
}

function buildTree(messages) {
  const nodes = new Map();
  const removed = new Set();
  const press = new Set();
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
    } else if (m[0] === 'press') press.add(m[1]);
    else if (m[0] === 'remove') removed.add(m[1]);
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
  return { nodes, removed, press, live, isAlive };
}

function directChildren(tree, id) {
  return ((tree.nodes.get(id) || {}).children || []).map(c => tree.nodes.get(c)).filter(Boolean);
}

function slotLabel(tree, slot) {
  const kids = directChildren(tree, slot.id);
  const txt = kids.find(k => k.kind === NODE_TEXT);
  return txt ? txt.attrs[ATTR_TEXT] : '';
}

function slotTextNode(tree, slot) {
  return directChildren(tree, slot.id).find(k => k.kind === NODE_TEXT);
}

function assertMonotonicWindow(seq, pageCount, page, showEdges) {
  const nums = seq.filter(x => typeof x === 'number');
  assert.ok(nums.length >= 1, 'at least one page number');
  for (let i = 1; i < nums.length; i++) {
    assert.ok(nums[i] > nums[i - 1], 'strictly increasing: ' + JSON.stringify(seq));
  }
  assert.ok(nums.includes(page), 'window must include current page ' + page + ': ' + JSON.stringify(seq));
  for (let i = 1; i < seq.length; i++) {
    assert.ok(!(seq[i] === '...' && seq[i - 1] === '...'), 'no adjacent ellipses');
  }
  if (showEdges) {
    assert.equal(seq[0], 0, 'first item is 0');
    assert.equal(seq[seq.length - 1], pageCount - 1, 'last item is pageCount - 1');
  }
}

// 1. Export, non-enumerable helper, View root, 0 Canvas/timers/effects/onPause.
check('1 exports shell.Pagination with View root, hidden helper, 0 Canvas/timers/effects/onPause', () => {
  const s = boot(`
    var origOnPause = lume.app.onPause;
    var origSetInterval = lume.system.setInterval;
    var origSetTimeout = lume.system.setTimeout;
    globalThis._pauseAdds = 0; globalThis._timers = 0;
    globalThis._effectsBefore = __allEffects.length;
    lume.app.onPause = function (cb) { _pauseAdds++; return origOnPause(cb); };
    lume.system.setInterval = function () { _timers++; return origSetInterval.apply(this, arguments); };
    lume.system.setTimeout = function () { _timers++; return origSetTimeout.apply(this, arguments); };
    globalThis._fnType = typeof lume.ui.shell.Pagination;
    globalThis._helperType = typeof lume.ui.shell.paginationWindow;
    globalThis._helperEnum = Object.keys(lume.ui.shell).indexOf('paginationWindow') >= 0;
    globalThis._publicEnum = Object.keys(lume.ui.shell).indexOf('Pagination') >= 0;
    globalThis._p = lume.ui.shell.Pagination({ pageCount: 12, page: 5 });
    globalThis._effectsAfter = __allEffects.length;
  `);
  assert.equal(s.ctx._err, undefined, 'boot error: ' + s.ctx._err);
  assert.equal(s.ctx._fnType, 'function');
  assert.equal(s.ctx._helperType, 'function');
  assert.equal(s.ctx._publicEnum, true, 'Pagination is enumerable');
  assert.equal(s.ctx._helperEnum, false, 'paginationWindow is non-enumerable');
  assert.equal(s.ctx._pauseAdds, 0, 'no new onPause subscriptions');
  assert.equal(s.ctx._timers, 0, 'no timers');
  assert.equal(s.ctx._effectsAfter, s.ctx._effectsBefore, 'zero effects');
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._p);
  assert.equal(root.kind, NODE_VIEW, 'root is a View');
  assert.equal(root.attrs[ATTR_WIDTH], 480, 'default width = screen width');
  assert.equal(root.attrs[ATTR_HEIGHT], 36, 'default height = 36');
  assert.equal(root.attrs[ATTR_FLEX_FLOW], 0, 'root flexDirection row');
  assert.equal(t.live.filter(n => n.kind === NODE_CANVAS).length, 0, 'zero Canvas nodes');
});

// 2. Windowing algorithm: pageCount <= maxButtons renders full range without ellipsis.
check('2 paginationWindow renders full 0..pageCount-1 when pageCount <= maxButtons', () => {
  const s = boot(`
    var w = lume.ui.shell.paginationWindow;
    globalThis._r1 = w(1, 0, 5, true);
    globalThis._r3 = w(3, 1, 5, true);
    globalThis._r5 = w(5, 4, 5, true);
    globalThis._r7 = w(7, 3, 7, true);
  `);
  assert.equal(s.ctx._err, undefined);
  assert.deepEqual(Array.from(s.ctx._r1), [0]);
  assert.deepEqual(Array.from(s.ctx._r3), [0, 1, 2]);
  assert.deepEqual(Array.from(s.ctx._r5), [0, 1, 2, 3, 4]);
  assert.deepEqual(Array.from(s.ctx._r7), [0, 1, 2, 3, 4, 5, 6]);
});

// 3. Windowing algorithm: head / middle / tail folding with showEdges=true.
check('3 paginationWindow folds head, middle and tail strictly monotonically with edges', () => {
  const s = boot(`
    var w = lume.ui.shell.paginationWindow;
    globalThis._head0 = w(12, 0, 5, true);
    globalThis._head2 = w(12, 2, 5, true);
    globalThis._mid5 = w(12, 5, 5, true);
    globalThis._tail9 = w(12, 9, 5, true);
    globalThis._tail11 = w(12, 11, 5, true);
    globalThis._big5 = w(50, 24, 5, true);
    globalThis._big7 = w(50, 24, 7, true);
    globalThis._all12 = [];
    for (var i = 0; i < 12; i++) globalThis._all12.push(w(12, i, 5, true));
  `);
  assert.equal(s.ctx._err, undefined);
  assert.deepEqual(Array.from(s.ctx._head0), [0, 1, 2, 3, '...', 11]);
  assert.deepEqual(Array.from(s.ctx._head2), [0, 1, 2, 3, '...', 11]);
  assert.deepEqual(Array.from(s.ctx._mid5), [0, '...', 4, 5, 6, '...', 11]);
  assert.deepEqual(Array.from(s.ctx._tail9), [0, '...', 8, 9, 10, 11]);
  assert.deepEqual(Array.from(s.ctx._tail11), [0, '...', 8, 9, 10, 11]);
  assert.deepEqual(Array.from(s.ctx._big5), [0, '...', 23, 24, 25, '...', 49]);
  assert.deepEqual(Array.from(s.ctx._big7), [0, '...', 22, 23, 24, 25, 26, '...', 49]);
  for (let p = 0; p < 12; p++) {
    const seq = Array.from(s.ctx._all12[p]);
    assertMonotonicWindow(seq, 12, p, true);
    assert.equal(seq.filter(x => typeof x === 'number').length, 5, '5 page buttons at page ' + p);
  }
});

// 4. Windowing with showEdges=false: contiguous sliding window without ellipses.
check('4 paginationWindow with showEdges=false emits contiguous window without ellipsis', () => {
  const s = boot(`
    var w = lume.ui.shell.paginationWindow;
    globalThis._h = w(12, 0, 5, false);
    globalThis._m = w(12, 6, 5, false);
    globalThis._t = w(12, 11, 5, false);
  `);
  assert.equal(s.ctx._err, undefined);
  assert.deepEqual(Array.from(s.ctx._h), [0, 1, 2, 3, 4]);
  assert.deepEqual(Array.from(s.ctx._m), [4, 5, 6, 7, 8]);
  assert.deepEqual(Array.from(s.ctx._t), [7, 8, 9, 10, 11]);
});

// 5. maxButtons clamps to [3, 9] and non-finite falls back to 5.
check('5 maxButtons clamps to 3..9 and bad values fall back to 5', () => {
  const s = boot(`
    var w = lume.ui.shell.paginationWindow;
    globalThis._lo = w(12, 5, 1, true);
    globalThis._hi = w(20, 10, 99, true);
    globalThis._bad = w(12, 5, 'bad', true);
    globalThis._nan = w(12, 5, NaN, true);
  `);
  assert.equal(s.ctx._err, undefined);
  assert.deepEqual(Array.from(s.ctx._lo), [0, '...', 5, '...', 11]);
  assert.equal(Array.from(s.ctx._hi).filter(x => typeof x === 'number').length, 9);
  assert.deepEqual(Array.from(s.ctx._bad), [0, '...', 4, 5, 6, '...', 11]);
  assert.deepEqual(Array.from(s.ctx._nan), [0, '...', 4, 5, 6, '...', 11]);
});

// 6. Rendered DOM: pure View+Text, 1-based labels, non-interactive ellipsis.
check('6 rendered slots are pure View+Text with 1-based labels and non-interactive ellipsis', () => {
  const s = boot(`
    globalThis._hits = [];
    globalThis._p = lume.ui.shell.Pagination({
      pageCount: 12, page: 5, maxButtons: 5, width: 450,
      onPageChange: function (idx) { _hits.push(idx); }
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const slots = directChildren(t, s.ctx._p);
  assert.deepEqual(slots.map(n => n.kind), new Array(9).fill(NODE_VIEW));
  assert.deepEqual(slots.map(n => slotLabel(t, n)), ['<', '1', '...', '5', '6', '7', '...', '12', '>']);
  // Ellipsis slots (index 2 and 6) must be non-interactive, single View + Text, no bg, no press.
  for (const idx of [2, 6]) {
    const el = slots[idx];
    assert.equal(t.press.has(el.id), false, 'ellipsis has no press handler');
    assert.equal(el.attrs[ATTR_BG_COLOR], undefined, 'ellipsis has no background');
    assert.equal(el.children.length, 1, 'ellipsis has single Text child');
    assert.equal(slotTextNode(t, el).attrs[ATTR_TEXT_COLOR], INK.textDim);
    vm.runInContext('__lume_dispatchPress(' + el.id + ');', s.ctx);
  }
  assert.deepEqual(Array.from(s.ctx._hits), [], 'pressing ellipsis triggers no callback');
});

// 7. Active page pill highlight & contrast ink (default, dark accent, light accent).
check('7 active pill uses accent fill with luminance contrast ink; inactive uses text on surface', () => {
  const s = boot(`
    globalThis._def = lume.ui.shell.Pagination({ pageCount: 3, page: 1 });
    globalThis._dark = lume.ui.shell.Pagination({ pageCount: 3, page: 0, accent: '#0B1020' });
    globalThis._light = lume.ui.shell.Pagination({ pageCount: 3, page: 2, accent: '#F5E663' });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);

  const defSlots = directChildren(t, s.ctx._def);
  // slots: <, 1, 2(active), 3, >
  assert.equal(defSlots[2].attrs[ATTR_BG_COLOR], INK.accent, 'active bg = theme accent');
  assert.equal(slotTextNode(t, defSlots[2]).attrs[ATTR_TEXT_COLOR], INK.bg, 'bright #40D8B0 gets dark bg ink');
  assert.equal(defSlots[1].attrs[ATTR_BG_COLOR], INK.surface, 'inactive bg = surface');
  assert.equal(slotTextNode(t, defSlots[1]).attrs[ATTR_TEXT_COLOR], INK.text, 'inactive ink = text');

  const darkSlots = directChildren(t, s.ctx._dark);
  assert.equal(darkSlots[1].attrs[ATTR_BG_COLOR], 0x0B1020, 'dark custom accent');
  assert.equal(slotTextNode(t, darkSlots[1]).attrs[ATTR_TEXT_COLOR], INK.text, 'dark accent gets light ink');

  const lightSlots = directChildren(t, s.ctx._light);
  assert.equal(lightSlots[3].attrs[ATTR_BG_COLOR], 0xF5E663, 'light custom accent');
  assert.equal(slotTextNode(t, lightSlots[3]).attrs[ATTR_TEXT_COLOR], INK.bg, 'light accent gets dark ink');
});

// 8. Arrow disabled states at first/last/single page.
check('8 prev disabled at page 0, next disabled at pageCount-1, both disabled for single page', () => {
  const s = boot(`
    globalThis._calls = [];
    var cb = function (p) { _calls.push(p); };
    globalThis._first = lume.ui.shell.Pagination({ pageCount: 4, page: 0, onPageChange: cb });
    globalThis._last = lume.ui.shell.Pagination({ pageCount: 4, page: 3, onPageChange: cb });
    globalThis._one = lume.ui.shell.Pagination({ pageCount: 1, page: 0, onPageChange: cb });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);

  const fSlots = directChildren(t, s.ctx._first);
  const fPrev = fSlots[0], fNext = fSlots[fSlots.length - 1];
  assert.equal(slotTextNode(t, fPrev).attrs[ATTR_TEXT_COLOR], INK.textDim, 'prev dimmed at page 0');
  assert.equal(t.press.has(fPrev.id), false, 'prev has no press handler at page 0');
  assert.equal(slotTextNode(t, fNext).attrs[ATTR_TEXT_COLOR], INK.text, 'next active at page 0');
  assert.equal(t.press.has(fNext.id), true, 'next is pressable at page 0');

  const lSlots = directChildren(t, s.ctx._last);
  const lPrev = lSlots[0], lNext = lSlots[lSlots.length - 1];
  assert.equal(slotTextNode(t, lPrev).attrs[ATTR_TEXT_COLOR], INK.text, 'prev active at last page');
  assert.equal(slotTextNode(t, lNext).attrs[ATTR_TEXT_COLOR], INK.textDim, 'next dimmed at last page');
  assert.equal(t.press.has(lNext.id), false, 'next has no press handler at last page');

  const oSlots = directChildren(t, s.ctx._one);
  assert.equal(slotTextNode(t, oSlots[0]).attrs[ATTR_TEXT_COLOR], INK.textDim);
  assert.equal(slotTextNode(t, oSlots[2]).attrs[ATTR_TEXT_COLOR], INK.textDim);

  // Dispatch presses on all disabled arrows -> 0 callbacks.
  vm.runInContext(
    '__lume_dispatchPress(' + fPrev.id + ');' +
    '__lume_dispatchPress(' + lNext.id + ');' +
    '__lume_dispatchPress(' + oSlots[0].id + ');' +
    '__lume_dispatchPress(' + oSlots[2].id + ');',
    s.ctx
  );
  assert.deepEqual(Array.from(s.ctx._calls), [], 'disabled arrows never fire onPageChange');
});

// 9. Enabled arrows fire onPageChange(page - 1) and onPageChange(page + 1).
check('9 pressing enabled prev/next arrows invokes onPageChange with page-1 / page+1', () => {
  const s = boot(`
    globalThis._calls = [];
    globalThis._p = lume.ui.shell.Pagination({
      pageCount: 10, page: 4,
      onPageChange: function (p) { _calls.push(p); }
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const slots = directChildren(t, s.ctx._p);
  const prev = slots[0], next = slots[slots.length - 1];
  vm.runInContext('__lume_dispatchPress(' + prev.id + ');__lume_dispatchPress(' + next.id + ');', s.ctx);
  assert.deepEqual(Array.from(s.ctx._calls), [3, 5]);
});

// 10. Clicking page buttons fires target 0-based page; clicking active page is a no-op.
check('10 clicking inactive page fires 0-based target; clicking active page is a no-op', () => {
  const s = boot(`
    globalThis._calls = [];
    globalThis._p = lume.ui.shell.Pagination({
      pageCount: 12, page: 5, maxButtons: 5,
      onPageChange: function (p) { _calls.push(p); }
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const slots = directChildren(t, s.ctx._p);
  // ['<', '1', '...', '5', '6', '7', '...', '12', '>']
  // indices: 1->page 0, 3->page 4, 4->page 5 (active), 5->page 6, 7->page 11
  vm.runInContext(
    '__lume_dispatchPress(' + slots[1].id + ');' +
    '__lume_dispatchPress(' + slots[4].id + ');' +
    '__lume_dispatchPress(' + slots[5].id + ');' +
    '__lume_dispatchPress(' + slots[7].id + ');',
    s.ctx
  );
  assert.deepEqual(Array.from(s.ctx._calls), [0, 6, 11], 'active page 5 produces no callback');
});

// 11. arrows=false omits arrow buttons; showEdges=false renders sliding window.
check('11 arrows=false omits arrows and showEdges=false renders sliding window', () => {
  const s = boot(`
    globalThis._noArrows = lume.ui.shell.Pagination({ pageCount: 3, page: 1, arrows: false });
    globalThis._noEdges = lume.ui.shell.Pagination({ pageCount: 12, page: 5, maxButtons: 5, showEdges: false, arrows: false });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  assert.deepEqual(directChildren(t, s.ctx._noArrows).map(n => slotLabel(t, n)), ['1', '2', '3']);
  assert.deepEqual(directChildren(t, s.ctx._noEdges).map(n => slotLabel(t, n)), ['4', '5', '6', '7', '8']);
});

// 12. Explicit pages list overrides windowing and filters non-integers / out-of-range / duplicates.
check('12 explicit pages overrides windowing and drops invalid/out-of-range/duplicate items', () => {
  const s = boot(`
    globalThis._calls = [];
    globalThis._explicit = lume.ui.shell.Pagination({
      pageCount: 10, page: 2, arrows: false,
      pages: [0, -1, 2, 2.5, 9, 10, NaN, '3', 2, 5, Infinity],
      onPageChange: function (p) { _calls.push(p); }
    });
    globalThis._nonArr = lume.ui.shell.Pagination({ pageCount: 4, page: 1, arrows: false, pages: 'bad' });
    globalThis._allBad = lume.ui.shell.Pagination({ pageCount: 4, page: 0, arrows: false, pages: [-1, 99, 1.2] });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const exSlots = directChildren(t, s.ctx._explicit);
  assert.deepEqual(exSlots.map(n => slotLabel(t, n)), ['1', '3', '10', '6']);
  assert.equal(exSlots[1].attrs[ATTR_BG_COLOR], INK.accent, 'page 2 (label 3) highlighted');
  vm.runInContext('__lume_dispatchPress(' + exSlots[2].id + ');', s.ctx);
  assert.deepEqual(Array.from(s.ctx._calls), [9]);
  assert.deepEqual(directChildren(t, s.ctx._nonArr).map(n => slotLabel(t, n)), ['1', '2', '3', '4']);
  assert.equal(directChildren(t, s.ctx._allBad).length, 0, 'all-invalid pages yields empty row');
});

// 13. Input validation: default props, RangeError on bad pageCount, page clamp, non-fn callback.
check('13 input validation: empty props ok, bad pageCount throws RangeError, page clamps, bad cb ignored', () => {
  const s = boot(`
    globalThis._empty = lume.ui.shell.Pagination();
    globalThis._arr = lume.ui.shell.Pagination([]);
    globalThis._clampLo = lume.ui.shell.Pagination({ pageCount: 4, page: -99, onPageChange: 'not-a-fn' });
    globalThis._clampHi = lume.ui.shell.Pagination({ pageCount: 4, page: 99, onPageChange: 123 });
    globalThis._clampNan = lume.ui.shell.Pagination({ pageCount: 4, page: NaN });
    globalThis._errs = [];
    [0, -1, 1.5, NaN, Infinity, '5', null].forEach(function (bad) {
      try {
        lume.ui.shell.Pagination({ pageCount: bad });
        globalThis._errs.push('NO_THROW');
      } catch (e) {
        globalThis._errs.push(e.name);
      }
    });
  `);
  assert.equal(s.ctx._err, undefined, 'boot error: ' + s.ctx._err);
  assert.deepEqual(Array.from(s.ctx._errs), new Array(7).fill('RangeError'));
  const t = buildTree(s.messages);
  assert.deepEqual(directChildren(t, s.ctx._empty).map(n => slotLabel(t, n)), ['<', '1', '>']);
  assert.deepEqual(directChildren(t, s.ctx._arr).map(n => slotLabel(t, n)), ['<', '1', '>']);
  const loSlots = directChildren(t, s.ctx._clampLo);
  assert.equal(loSlots[1].attrs[ATTR_BG_COLOR], INK.accent, 'page -99 clamped to 0 (label 1)');
  // Pressing an enabled page with non-function onPageChange must not throw.
  vm.runInContext('__lume_dispatchPress(' + loSlots[2].id + ');', s.ctx);
  const hiSlots = directChildren(t, s.ctx._clampHi);
  assert.equal(hiSlots[4].attrs[ATTR_BG_COLOR], INK.accent, 'page 99 clamped to 3 (label 4)');
  const nanSlots = directChildren(t, s.ctx._clampNan);
  assert.equal(nanSlots[1].attrs[ATTR_BG_COLOR], INK.accent, 'NaN page falls back to 0');
});

// 14. Width resolution chain: width > style.width > parent declared > screen > 448.
check('14 width resolves explicit > style.width > parent declared > screen > 448', () => {
  const s = boot(`
    globalThis._explicit = lume.ui.shell.Pagination({ width: 320, pageCount: 5 });
    globalThis._fromStyle = lume.ui.shell.Pagination({ style: { width: 280 }, pageCount: 5 });
    var parent = View({ style: { width: 350 } }, []);
    globalThis._fromParent = lume.ui.shell.Pagination({ parent: parent, pageCount: 5 });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  assert.equal(t.nodes.get(s.ctx._explicit).attrs[ATTR_WIDTH], 320);
  assert.equal(t.nodes.get(s.ctx._fromStyle).attrs[ATTR_WIDTH], 280);
  assert.equal(t.nodes.get(s.ctx._fromParent).attrs[ATTR_WIDTH], 350);
  const noScreen = boot(`globalThis.__lumeScreen = undefined;
    globalThis._p = lume.ui.shell.Pagination({ pageCount: 5 });`);
  assert.equal(buildTree(noScreen.messages).nodes.get(noScreen.ctx._p).attrs[ATTR_WIDTH], 448);
});

// 15. Slot width allocation (floor + last slot remainder) and exact style.x alignment.
check('15 slots divide width evenly (floor, last absorbs remainder) with flush style.x alignment', () => {
  [449, 448, 400, 361].forEach(width => {
    const s = boot(`globalThis._p = lume.ui.shell.Pagination({ width: ${width}, pageCount: 12, page: 5, maxButtons: 5 });`);
    assert.equal(s.ctx._err, undefined);
    const t = buildTree(s.messages);
    const slots = directChildren(t, s.ctx._p);
    assert.equal(slots.length, 9, '9 slots at width ' + width);
    const base = Math.floor(width / 9);
    const rem = width - base * 9;
    assert.equal(slots[0].attrs[ATTR_X], 0, 'first slot starts at x=0');
    let expectedX = 0;
    for (let i = 0; i < slots.length; i++) {
      const expectedW = (i === slots.length - 1) ? base + rem : base;
      assert.equal(slots[i].attrs[ATTR_X], expectedX, 'slot ' + i + ' x at width ' + width);
      assert.equal(slots[i].attrs[ATTR_WIDTH], expectedW, 'slot ' + i + ' width at width ' + width);
      expectedX += expectedW;
    }
    assert.equal(expectedX, width, 'final slot right edge equals total width (no overflow)');
  });
});

// 16. Custom height, fontSize, parent mounting, style overrides, custom theme colors.
check('16 custom height/fontSize/parent/style overrides and custom theme colors apply', () => {
  const s = boot(`
    lume.theme.set({
      colors: { bg: '#101010', primary: '#101010', surface: '#222222',
        surfaceAlt: '#333333', text: '#EEEEEE', textDim: '#888888',
        accent: '#FFAA00', danger: '#FF4444', success: '#44FF88' },
      radius: 12, fontScale: 1
    });
    var host = View({ style: { width: 400, height: 100 } }, []);
    globalThis._host = host;
    globalThis._p = lume.ui.shell.Pagination({
      parent: host, pageCount: 3, page: 0, height: 48, fontSize: 18,
      style: { y: 12 }
    });
    globalThis._badSize = lume.ui.shell.Pagination({ pageCount: 3, height: -5, fontSize: 0 });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._p);
  assert.equal(root.parent, s.ctx._host);
  assert.equal(root.attrs[ATTR_HEIGHT], 48);
  assert.equal(root.attrs[ATTR_WIDTH], 400);
  const slots = directChildren(t, s.ctx._p);
  assert.equal(slots[0].attrs[ATTR_HEIGHT], 48);
  assert.equal(slots[1].attrs[ATTR_BG_COLOR], 0xFFAA00, 'custom theme accent');
  assert.equal(slotTextNode(t, slots[1]).attrs[ATTR_TEXT_COLOR], 0x101010, 'contrast dark ink from theme bg');
  assert.equal(slotTextNode(t, slots[1]).attrs[ATTR_TEXT_FONT], 18, 'custom fontSize');
  assert.equal(slots[2].attrs[ATTR_BG_COLOR], 0x222222, 'custom theme surface');
  assert.equal(slotTextNode(t, slots[2]).attrs[ATTR_TEXT_COLOR], 0xEEEEEE, 'custom theme text');
  assert.equal(slotTextNode(t, slots[0]).attrs[ATTR_TEXT_COLOR], 0x888888, 'custom theme textDim');
  assert.equal(root.attrs[ATTR_SCROLL_DIR], 0, 'scroll none');
  const badRoot = t.nodes.get(s.ctx._badSize);
  assert.equal(badRoot.attrs[ATTR_HEIGHT], 36, 'negative height falls back to 36');
  assert.equal(slotTextNode(t, directChildren(t, s.ctx._badSize)[1]).attrs[ATTR_TEXT_FONT], 15, '0 fontSize falls back to 15');
});

// 17. shell.dispose(root) removes entire subtree, clears press handlers and is idempotent.
check('17 shell.dispose(root) removes whole subtree, blocks presses and is idempotent', () => {
  const s = boot(`
    globalThis._hits = 0;
    globalThis._p = lume.ui.shell.Pagination({
      pageCount: 5, page: 2,
      onPageChange: function () { _hits++; }
    });
  `);
  assert.equal(s.ctx._err, undefined);
  let t = buildTree(s.messages);
  const rootId = s.ctx._p;
  const slots = directChildren(t, rootId);
  const targetSlot = slots[1]; // page 0 (enabled)
  assert.ok(t.isAlive(rootId) && t.isAlive(targetSlot.id));
  vm.runInContext('__lume_dispatchPress(' + targetSlot.id + ');', s.ctx);
  assert.equal(s.ctx._hits, 1);

  vm.runInContext('lume.ui.shell.dispose(_p); lume.ui.shell.dispose(_p);', s.ctx);
  t = buildTree(s.messages);
  assert.equal(t.isAlive(rootId), false, 'root removed');
  assert.equal(t.isAlive(targetSlot.id), false, 'children removed');
  vm.runInContext('__lume_dispatchPress(' + targetSlot.id + ');', s.ctx);
  assert.equal(s.ctx._hits, 1, 'no callbacks after dispose');
});

// 18. Consumer app examples/pagination_demo/app.js smoke + fallback.
check('18 pagination_demo cycles 3/12/50 pages, toggles SIZE 5/7, navigates and handles fallback', () => {
  const demoSrc = fs.readFileSync('examples/pagination_demo/app.js', 'utf8')
    .replace(/^\s*import\s+['"][^'"]+['"];\s*$/gm, '');
  const s = boot(demoSrc);
  assert.equal(s.ctx._err, undefined, 'demo boot error: ' + s.ctx._err);
  assert.ok(s.ctx.paginationDemo, 'exports paginationDemo');
  assert.equal(vm.runInContext('paginationDemo.scaleIdx()', s.ctx), 0);
  assert.equal(vm.runInContext('paginationDemo.page()', s.ctx), 0);
  assert.equal(vm.runInContext('paginationDemo.maxButtons()', s.ctx), 5);
  assert.ok(vm.runInContext('paginationDemo.echoText()', s.ctx).includes('PAGE 1 / 3'));

  // Navigate to next page via pager '>' arrow.
  let t = buildTree(s.messages);
  let pagerId = vm.runInContext('paginationDemo.getCurrentId()', s.ctx);
  let slots = directChildren(t, pagerId);
  assert.deepEqual(slots.map(n => slotLabel(t, n)), ['<', '1', '2', '3', '>']);
  vm.runInContext('__lume_dispatchPress(' + slots[4].id + ');', s.ctx);
  assert.equal(vm.runInContext('paginationDemo.page()', s.ctx), 1);
  assert.ok(vm.runInContext('paginationDemo.echoText()', s.ctx).includes('PAGE 2 / 3'));

  // CYCLE -> 12 pages.
  const cycleBtn = s.ctx.paginationDemo.cycleBtn;
  const sizeBtn = s.ctx.paginationDemo.sizeBtn;
  vm.runInContext('__lume_dispatchPress(' + cycleBtn + ');', s.ctx);
  assert.equal(vm.runInContext('paginationDemo.scaleIdx()', s.ctx), 1);
  t = buildTree(s.messages);
  pagerId = vm.runInContext('paginationDemo.getCurrentId()', s.ctx);
  slots = directChildren(t, pagerId);
  assert.ok(slots.some(n => slotLabel(t, n) === '...'), '12-page scale shows ellipsis');

  // CYCLE -> 50 pages, then SIZE toggles maxButtons 5 -> 7 -> 5.
  vm.runInContext('__lume_dispatchPress(' + cycleBtn + ');', s.ctx);
  assert.equal(vm.runInContext('paginationDemo.scaleIdx()', s.ctx), 2);
  t = buildTree(s.messages);
  pagerId = vm.runInContext('paginationDemo.getCurrentId()', s.ctx);
  const countAt5 = directChildren(t, pagerId).length;
  vm.runInContext('__lume_dispatchPress(' + sizeBtn + ');', s.ctx);
  assert.equal(vm.runInContext('paginationDemo.maxButtons()', s.ctx), 7);
  t = buildTree(s.messages);
  pagerId = vm.runInContext('paginationDemo.getCurrentId()', s.ctx);
  const countAt7 = directChildren(t, pagerId).length;
  assert.ok(countAt7 > countAt5, 'maxButtons 7 renders more buttons than 5');
  vm.runInContext('__lume_dispatchPress(' + sizeBtn + ');', s.ctx);
  assert.equal(vm.runInContext('paginationDemo.maxButtons()', s.ctx), 5);

  // Fallback when shell.Pagination is absent.
  const fb = boot('delete lume.ui.shell.Pagination;\n' + demoSrc);
  assert.equal(fb.ctx._err, undefined, 'fallback boot error: ' + fb.ctx._err);
  const fbt = buildTree(fb.messages);
  const allTexts = Array.from(fbt.nodes.values())
    .filter(n => n.kind === NODE_TEXT)
    .map(n => n.attrs[ATTR_TEXT]);
  assert.ok(allTexts.includes('pagination n/a'), 'fallback renders pagination n/a');
});

console.log('PASS r368_pagination ' + cases + '/' + cases + ' cases');
