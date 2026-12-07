/* r362 host harness for lume.ui.shell.Timeline:
 * pure View/Text vertical timeline (zero Canvas, zero timers, zero effects,
 * zero extra onPause subscriptions, zero firmware/prelude changes). Covers
 * export & defaults, width resolution priority (explicit / style / parent /
 * screen / 448 fallback), row & rail geometry with exact centered dot x/width,
 * vertical connecting line continuity extending itemGap/2 without a trailing
 * line under the last event, line: false (0 line segments), filled vs outline
 * ring dots (borderWidth + transparent bg, no Canvas/Unicode), 4 semantic tones
 * and illegal-tone TypeError, title/detail/time typography & longMode, empty &
 * malformed-item handling ('No events' + bad-item skip), non-object props
 * TypeError, numeric RangeError naming fields & dotSize > railWidth RangeError,
 * idempotent shell.dispose(root), parent & style overrides, and consumer app
 * examples/timeline_demo/app.js smoke + fallback.
 * Standalone CommonJS, no node --test.
 *
 *   node tests/r362_timeline.js
 *
 * Host logic and node-tree assertions only -- on-device AMOLED visuals stay
 * deferred to board bring-up. */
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
const ATTR_GAP = 11;
const ATTR_RADIUS = 12;
const ATTR_BORDER_WIDTH = 13;
const ATTR_BORDER_COLOR = 14;
const ATTR_X = 18;
const ATTR_Y = 19;
const ATTR_PAD_TOP = 30;
const ATTR_PAD_BOTTOM = 32;
const ATTR_FLEX_GROW = 39;
const ATTR_TEXT_ALIGN = 53;
const ATTR_TEXT_LONG_MODE = 54;
const ATTR_TEXT_FONT = 55;
const ATTR_TEXT_COLOR = 58;

const LONG_MODE_WRAP = 0;
const LONG_MODE_DOTS = 1;
const TEXT_ALIGN_LEFT = 0;
const TEXT_ALIGN_RIGHT = 2;

let cases = 0;
function check(name, fn) {
  fn();
  cases++;
  console.log('PASS r362_timeline ' + name);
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

function eventRowsOf(tree, rootId) {
  const root = tree.nodes.get(rootId);
  return root.children.map(id => tree.nodes.get(id)).filter(Boolean);
}

function railChildrenOf(tree, rowNode) {
  const rail = tree.nodes.get(rowNode.children[0]);
  return rail.children.map(id => tree.nodes.get(id)).filter(Boolean);
}

function lineNodesIn(tree, rootId) {
  const lines = [];
  for (const row of eventRowsOf(tree, rootId)) {
    for (const child of railChildrenOf(tree, row)) {
      if (child.kind === NODE_VIEW && child.attrs[ATTR_WIDTH] === 1) {
        lines.push(child);
      }
    }
  }
  return lines;
}

function dotNodeOf(tree, rowNode) {
  const kids = railChildrenOf(tree, rowNode);
  return kids.find(n => n.kind === NODE_VIEW && n.attrs[ATTR_WIDTH] !== 1);
}

// 1. Export, View root, defaults, 0 Canvas, 0 timers, 0 effects, 0 extra onPause.
check('1 exports shell.Timeline with View root, defaults, 0 Canvas, 0 timers, 0 effects and 0 extra onPause', () => {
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
    globalThis._fnType = typeof lume.ui.shell.Timeline;
    globalThis._tl = lume.ui.shell.Timeline({
      events: [
        { title: 'Build started', detail: 'ESP-IDF v5.5 target', time: '09:41', tone: 'accent' },
        { title: 'Flash complete', time: '09:44', tone: 'success' }
      ]
    });
    globalThis._effectsAfter = __allEffects.length;
  `);
  assert.equal(s.ctx._fnType, 'function');
  assert.equal(s.ctx._pauseAdds, 0, 'Timeline must not register onPause hooks');
  assert.equal(s.ctx._timers, 0, 'Timeline must not allocate timers');
  assert.equal(s.ctx._effectsAfter, s.ctx._effectsBefore, 'Timeline must allocate 0 effects');
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._tl);
  assert.ok(root, 'root node created');
  assert.equal(root.kind, NODE_VIEW);
  assert.equal(root.attrs[ATTR_FLEX_FLOW], 1, 'root flexDirection column');
  assert.equal(t.live.filter(n => n.kind === NODE_CANVAS).length, 0, '0 Canvas nodes');
  const rows = eventRowsOf(t, root.id);
  assert.equal(rows.length, 2, '2 event rows');
  for (const r of rows) {
    assert.equal(r.kind, NODE_VIEW);
    assert.equal(r.attrs[ATTR_FLEX_FLOW], 0, 'event row flexDirection row');
    assert.equal(r.attrs[ATTR_GAP], 12, 'default railGap 12');
    assert.equal(t.nodes.get(r.children[0]).attrs[ATTR_WIDTH], 20, 'default railWidth 20');
    assert.equal(t.nodes.get(r.children[1]).attrs[ATTR_FLEX_GROW], 1, 'text column flexGrow 1');
  }
});

// 2. Width resolution priority: explicit width > style.width > declared[parent].width > __lumeScreen.w > 448 fallback.
check('2 width resolves explicit > style.width > parent width > screen width > 448 fallback', () => {
  const s = boot(`
    var p = View({ style: { width: 320, height: 240, padding: 0, gap: 0, borderRadius: 0 } });
    globalThis._explicit = lume.ui.shell.Timeline({ parent: p, width: 300, events: [{ title: 'A' }] });
    globalThis._fromStyle = lume.ui.shell.Timeline({ parent: p, style: { width: 280 }, events: [{ title: 'A' }] });
    globalThis._fromParent = lume.ui.shell.Timeline({ parent: p, events: [{ title: 'A' }] });
    globalThis._fromScreen = lume.ui.shell.Timeline({ events: [{ title: 'A' }] });
    var savedScreen = __lumeScreen;
    __lumeScreen = { w: 0, h: 0 };
    globalThis._fallback = lume.ui.shell.Timeline({ events: [{ title: 'A' }] });
    __lumeScreen = savedScreen;
  `);
  const t = buildTree(s.messages);
  assert.equal(t.nodes.get(s.ctx._explicit).attrs[ATTR_WIDTH], 300);
  assert.equal(t.nodes.get(s.ctx._fromStyle).attrs[ATTR_WIDTH], 280);
  assert.equal(t.nodes.get(s.ctx._fromParent).attrs[ATTR_WIDTH], 320);
  assert.equal(t.nodes.get(s.ctx._fromScreen).attrs[ATTR_WIDTH], 480);
  assert.equal(t.nodes.get(s.ctx._fallback).attrs[ATTR_WIDTH], 448);
});

// 3. Dot centering geometry x = Math.round((railWidth - dotSize) / 2), borderRadius = Math.floor(dotSize / 2).
check('3 dot centers horizontally in rail with exact x, width, height and borderRadius', () => {
  const s = boot(`
    globalThis._d20 = lume.ui.shell.Timeline({
      width: 400, railWidth: 20, dotSize: 10, railGap: 14,
      events: [{ title: 'E1' }, { title: 'E2' }]
    });
    globalThis._d32 = lume.ui.shell.Timeline({
      width: 400, railWidth: 32, dotSize: 10,
      events: [{ title: 'E1' }]
    });
    globalThis._dOdd = lume.ui.shell.Timeline({
      width: 400, railWidth: 21, dotSize: 10,
      events: [{ title: 'E1' }]
    });
  `);
  const t = buildTree(s.messages);

  for (const row of eventRowsOf(t, s.ctx._d20)) {
    assert.equal(row.attrs[ATTR_GAP], 14);
    assert.equal(t.nodes.get(row.children[0]).attrs[ATTR_WIDTH], 20);
    const dot = dotNodeOf(t, row);
    assert.equal(dot.attrs[ATTR_X], 5, 'round((20-10)/2) = 5');
    assert.equal(dot.attrs[ATTR_WIDTH], 10);
    assert.equal(dot.attrs[ATTR_HEIGHT], 10);
    assert.equal(dot.attrs[ATTR_RADIUS], 5, 'floor(10/2) = 5');
  }

  const dot32 = dotNodeOf(t, eventRowsOf(t, s.ctx._d32)[0]);
  assert.equal(dot32.attrs[ATTR_X], 11, 'round((32-10)/2) = 11');
  assert.equal(dot32.attrs[ATTR_WIDTH], 10);

  const dotOdd = dotNodeOf(t, eventRowsOf(t, s.ctx._dOdd)[0]);
  assert.equal(dotOdd.attrs[ATTR_X], 6, 'round((21-10)/2) = 6');
});

// 4. Vertical connecting line continuity across itemGap/2, no trailing line below last event, 0 lines on single event.
check('4 vertical 1px line connects consecutive dots across itemGap/2 with no line below last event', () => {
  const s = boot(`
    globalThis._three = lume.ui.shell.Timeline({
      width: 400, railWidth: 20, dotSize: 10, itemGap: 16, line: true,
      events: [
        { title: 'First', detail: 'Step one' },
        { title: 'Second', detail: 'Step two' },
        { title: 'Third', detail: 'Step three' }
      ]
    });
    globalThis._one = lume.ui.shell.Timeline({
      width: 400, line: true,
      events: [{ title: 'Solo' }]
    });
  `);
  const t = buildTree(s.messages);
  const rows = eventRowsOf(t, s.ctx._three);
  assert.equal(rows.length, 3);

  // First event: dot + lower line only (no upper line above first dot).
  const r0Kids = railChildrenOf(t, rows[0]);
  const r0Lines = r0Kids.filter(n => n.attrs[ATTR_WIDTH] === 1);
  const r0Dot = dotNodeOf(t, rows[0]);
  assert.equal(r0Lines.length, 1, 'first event has lower segment only');
  assert.equal(r0Lines[0].attrs[ATTR_X], 9, 'round(20/2) - 1 = 9');
  assert.equal(r0Lines[0].attrs[ATTR_Y], r0Dot.attrs[ATTR_Y] + 10, 'lower segment starts right below dot 0');
  assert.equal(r0Lines[0].attrs[ATTR_Y] + r0Lines[0].attrs[ATTR_HEIGHT], rows[0].attrs[ATTR_HEIGHT],
    'lower segment reaches exact bottom edge of row 0');
  assert.equal(r0Lines[0].attrs[ATTR_BG_COLOR], hexVal('#9EB3C6'), 'line uses textDim');
  assert.equal(t.nodes.get(rows[0].children[1]).attrs[ATTR_PAD_TOP], 0);
  assert.equal(t.nodes.get(rows[0].children[1]).attrs[ATTR_PAD_BOTTOM], 8, 'extends itemGap/2 below row 0');

  // Middle event: upper line (y=0 -> dotY) + dot + lower line (dotY+dotSize -> rowH).
  const r1Kids = railChildrenOf(t, rows[1]);
  const r1Lines = r1Kids.filter(n => n.attrs[ATTR_WIDTH] === 1);
  const r1Dot = dotNodeOf(t, rows[1]);
  assert.equal(r1Lines.length, 2, 'middle event has upper and lower segments');
  assert.equal(r1Lines[0].attrs[ATTR_X], 9);
  assert.equal(r1Lines[0].attrs[ATTR_Y], 0, 'upper segment starts at row top to join previous row seamlessly');
  assert.equal(r1Lines[0].attrs[ATTR_HEIGHT], r1Dot.attrs[ATTR_Y], 'upper segment meets top of dot 1');
  assert.equal(r1Lines[1].attrs[ATTR_X], 9);
  assert.equal(r1Lines[1].attrs[ATTR_Y], r1Dot.attrs[ATTR_Y] + 10, 'lower segment starts below dot 1');
  assert.equal(r1Lines[1].attrs[ATTR_Y] + r1Lines[1].attrs[ATTR_HEIGHT], rows[1].attrs[ATTR_HEIGHT],
    'lower segment reaches exact bottom edge of row 1');
  assert.equal(t.nodes.get(rows[1].children[1]).attrs[ATTR_PAD_TOP], 8, 'extends itemGap/2 above row 1');
  assert.equal(t.nodes.get(rows[1].children[1]).attrs[ATTR_PAD_BOTTOM], 8, 'extends itemGap/2 below row 1');

  // Last event: upper line only, NO lower line below the last dot.
  const r2Kids = railChildrenOf(t, rows[2]);
  const r2Lines = r2Kids.filter(n => n.attrs[ATTR_WIDTH] === 1);
  const r2Dot = dotNodeOf(t, rows[2]);
  assert.equal(r2Lines.length, 1, 'last event has upper segment only, no trailing line below');
  assert.equal(r2Lines[0].attrs[ATTR_Y], 0);
  assert.equal(r2Lines[0].attrs[ATTR_HEIGHT], r2Dot.attrs[ATTR_Y], 'stops at top of last dot');
  assert.ok(r2Lines.every(l => l.attrs[ATTR_Y] < r2Dot.attrs[ATTR_Y]), 'no line segment below last dot');
  assert.equal(t.nodes.get(rows[2].children[1]).attrs[ATTR_PAD_TOP], 8);
  assert.equal(t.nodes.get(rows[2].children[1]).attrs[ATTR_PAD_BOTTOM], 0);

  // Single event: 0 connecting lines.
  assert.equal(lineNodesIn(t, s.ctx._one).length, 0, 'single event renders 0 line segments');
});

// 5. line: false renders 0 line segment nodes.
check('5 line: false produces 0 connecting line nodes across multi-event timeline', () => {
  const s = boot(`
    globalThis._noLine = lume.ui.shell.Timeline({
      width: 400,
      line: false,
      events: [
        { title: 'A' },
        { title: 'B', detail: 'Detail B' },
        { title: 'C', time: '12:00' }
      ]
    });
  `);
  const t = buildTree(s.messages);
  assert.equal(eventRowsOf(t, s.ctx._noLine).length, 3);
  assert.equal(lineNodesIn(t, s.ctx._noLine).length, 0, '0 line segments when line: false');
  for (const r of eventRowsOf(t, s.ctx._noLine)) {
    assert.equal(railChildrenOf(t, r).length, 1, 'rail contains dot only');
    assert.ok(dotNodeOf(t, r));
  }
});

// 6. Filled vs outline ring dot (pure View, borderWidth + transparent bg, no Canvas/Unicode).
check('6 outline dot uses borderWidth and transparent background while filled dot uses background fill', () => {
  const s = boot(`
    globalThis._tl = lume.ui.shell.Timeline({
      width: 400,
      dotSize: 12,
      railWidth: 24,
      events: [
        { title: 'Filled', tone: 'accent', outline: false },
        { title: 'Ring', tone: 'danger', outline: true }
      ]
    });
  `);
  const t = buildTree(s.messages);
  assert.equal(t.live.filter(n => n.kind === NODE_CANVAS).length, 0, '0 Canvas');
  const rows = eventRowsOf(t, s.ctx._tl);
  const filledDot = dotNodeOf(t, rows[0]);
  const ringDot = dotNodeOf(t, rows[1]);

  assert.equal(filledDot.kind, NODE_VIEW);
  assert.equal(filledDot.attrs[ATTR_RADIUS], 6);
  assert.equal(filledDot.attrs[ATTR_BG_COLOR], hexVal('#40D8B0'), 'filled dot has background');
  assert.equal(filledDot.attrs[ATTR_BORDER_WIDTH], undefined, 'filled dot has no borderWidth');

  assert.equal(ringDot.kind, NODE_VIEW);
  assert.equal(ringDot.attrs[ATTR_RADIUS], 6);
  assert.equal(ringDot.attrs[ATTR_BG_COLOR], undefined, 'outline dot has transparent background');
  assert.ok(ringDot.attrs[ATTR_BORDER_WIDTH] >= 1, 'outline dot uses borderWidth');
  assert.equal(ringDot.attrs[ATTR_BORDER_COLOR], hexVal('#FF6B79'), 'outline dot border matches tone');
  assert.equal(ringDot.children.length, 0, 'outline dot has no Unicode text child');
});

// 7. All 4 tones map to theme colors (default + custom) without luminance inversion; illegal tone throws TypeError.
check('7 tones map neutral/accent/danger/success directly to theme colors and illegal tone throws TypeError', () => {
  const s = boot(`
    globalThis._def = lume.ui.shell.Timeline({
      width: 400,
      events: [
        { title: 'DefaultNeutral' },
        { title: 'ExplicitNeutral', tone: 'neutral' },
        { title: 'Accent', tone: 'accent' },
        { title: 'Danger', tone: 'danger' },
        { title: 'Success', tone: 'success' }
      ]
    });
    lume.theme.set({
      colors: {
        bg: '#081018',
        primary: '#081018',
        surface: '#122030',
        surfaceAlt: '#203040',
        text: '#FFFFFF',
        textDim: '#778899',
        accent: '#11AAEE',
        danger: '#EE3344',
        success: '#22CC66'
      }
    });
    globalThis._custom = lume.ui.shell.Timeline({
      width: 400,
      events: [
        { title: 'N', tone: 'neutral' },
        { title: 'A', tone: 'accent' },
        { title: 'D', tone: 'danger' },
        { title: 'S', tone: 'success' }
      ]
    });
    globalThis._badToneErr = null;
    try {
      lume.ui.shell.Timeline({ events: [{ title: 'Oops', tone: 'warning' }] });
    } catch (e) {
      globalThis._badToneErr = { name: e && e.name, msg: e && e.message };
    }
  `);
  const t = buildTree(s.messages);
  const defColors = eventRowsOf(t, s.ctx._def).map(r => dotNodeOf(t, r).attrs[ATTR_BG_COLOR]);
  assert.deepEqual(defColors, [
    hexVal('#9EB3C6'),
    hexVal('#9EB3C6'),
    hexVal('#40D8B0'),
    hexVal('#FF6B79'),
    hexVal('#40D8B0')
  ]);
  const custColors = eventRowsOf(t, s.ctx._custom).map(r => dotNodeOf(t, r).attrs[ATTR_BG_COLOR]);
  assert.deepEqual(custColors, [
    hexVal('#778899'),
    hexVal('#11AAEE'),
    hexVal('#EE3344'),
    hexVal('#22CC66')
  ]);
  assert.ok(s.ctx._badToneErr, 'illegal tone must throw');
  assert.equal(s.ctx._badToneErr.name, 'TypeError');
  for (const allowed of ['neutral', 'accent', 'danger', 'success']) {
    assert.ok(s.ctx._badToneErr.msg.includes(allowed), 'TypeError message lists ' + allowed);
  }
});

// 8. Typography: title 16px text (single-line dots), detail 13px textDim (wrap), time 12px textDim right-aligned.
check('8 typography sets 16px title (dots), 13px detail (wrap) and 12px right-aligned time', () => {
  const s = boot(`
    globalThis._tl = lume.ui.shell.Timeline({
      width: 400,
      events: [
        { title: 'Full event', detail: 'Longer description that wraps cleanly', time: '09:41' },
        { title: 'Title only' }
      ]
    });
  `);
  const t = buildTree(s.messages);
  const rows = eventRowsOf(t, s.ctx._tl);

  // Row 0: headerRow [title, time] + detail.
  const col0 = t.nodes.get(rows[0].children[1]);
  assert.equal(col0.children.length, 2, 'headerRow + detail');
  const hdr0 = t.nodes.get(col0.children[0]);
  assert.equal(hdr0.attrs[ATTR_FLEX_FLOW], 0, 'header row horizontal');
  assert.equal(hdr0.children.length, 2, 'title + time');
  const title0 = t.nodes.get(hdr0.children[0]);
  const time0 = t.nodes.get(hdr0.children[1]);
  const detail0 = t.nodes.get(col0.children[1]);

  assert.equal(title0.attrs[ATTR_TEXT], 'Full event');
  assert.equal(title0.attrs[ATTR_TEXT_FONT], 16);
  assert.equal(title0.attrs[ATTR_TEXT_COLOR], hexVal('#F2F7FB'));
  assert.equal(title0.attrs[ATTR_TEXT_LONG_MODE], LONG_MODE_DOTS);
  assert.equal(title0.attrs[ATTR_TEXT_ALIGN], TEXT_ALIGN_LEFT);

  assert.equal(time0.attrs[ATTR_TEXT], '09:41');
  assert.equal(time0.attrs[ATTR_TEXT_FONT], 12);
  assert.equal(time0.attrs[ATTR_TEXT_COLOR], hexVal('#9EB3C6'));
  assert.equal(time0.attrs[ATTR_TEXT_ALIGN], TEXT_ALIGN_RIGHT);

  assert.equal(detail0.attrs[ATTR_TEXT], 'Longer description that wraps cleanly');
  assert.equal(detail0.attrs[ATTR_TEXT_FONT], 13);
  assert.equal(detail0.attrs[ATTR_TEXT_COLOR], hexVal('#9EB3C6'));
  assert.equal(detail0.attrs[ATTR_TEXT_LONG_MODE], LONG_MODE_WRAP);

  // Row 1: title only (no time node, no detail node).
  const col1 = t.nodes.get(rows[1].children[1]);
  assert.equal(col1.children.length, 1, 'only headerRow when detail omitted');
  const hdr1 = t.nodes.get(col1.children[0]);
  assert.equal(hdr1.children.length, 1, 'only title when time omitted');
  assert.equal(t.nodes.get(hdr1.children[0]).attrs[ATTR_TEXT], 'Title only');
});

// 9. Empty / missing / non-array events return valid View with single dim 'No events' (13px, textDim) without throwing.
check('9 missing, empty, non-array or all-bad events render single dim No events text without throwing', () => {
  const s = boot(`
    globalThis._undef = lume.ui.shell.Timeline();
    globalThis._emptyObj = lume.ui.shell.Timeline({});
    globalThis._emptyArr = lume.ui.shell.Timeline({ events: [] });
    globalThis._badArr = lume.ui.shell.Timeline({ events: 'not-an-array' });
    globalThis._allBad = lume.ui.shell.Timeline({ events: [null, 42, {}, { title: '' }, { title: '   ' }] });
  `);
  const t = buildTree(s.messages);
  for (const key of ['_undef', '_emptyObj', '_emptyArr', '_badArr', '_allBad']) {
    const root = t.nodes.get(s.ctx[key]);
    assert.ok(root, key + ' creates root');
    assert.equal(root.kind, NODE_VIEW);
    assert.equal(root.children.length, 1, key + ' has single No events child');
    const txt = t.nodes.get(root.children[0]);
    assert.equal(txt.kind, NODE_TEXT);
    assert.equal(txt.attrs[ATTR_TEXT], 'No events');
    assert.equal(txt.attrs[ATTR_TEXT_FONT], 13);
    assert.equal(txt.attrs[ATTR_TEXT_COLOR], hexVal('#9EB3C6'));
  }
});

// 10. Malformed individual items inside events are skipped without throwing; valid siblings keep continuous lines.
check('10 malformed items in events are skipped cleanly while valid events render with proper line topology', () => {
  const s = boot(`
    globalThis._tl = lume.ui.shell.Timeline({
      width: 400,
      events: [
        null,
        'string-item',
        ['array-item'],
        { detail: 'missing title' },
        { title: '   ' },
        { title: 12345 },
        { title: 'Keep First', tone: 'accent' },
        { title: '' },
        { title: 'Keep Second', tone: 'success' }
      ]
    });
  `);
  const t = buildTree(s.messages);
  const rows = eventRowsOf(t, s.ctx._tl);
  assert.equal(rows.length, 2, 'only the 2 valid events survive');
  const titles = rows.map(r => t.nodes.get(t.nodes.get(t.nodes.get(r.children[1]).children[0]).children[0]).attrs[ATTR_TEXT]);
  assert.deepEqual(titles, ['Keep First', 'Keep Second']);
  // First valid event has lower line only; second valid event has upper line only.
  assert.equal(railChildrenOf(t, rows[0]).filter(n => n.attrs[ATTR_WIDTH] === 1).length, 1);
  assert.equal(railChildrenOf(t, rows[1]).filter(n => n.attrs[ATTR_WIDTH] === 1).length, 1);
});

// 11. Non-object non-undefined props throws TypeError.
check('11 non-object non-undefined props throws TypeError', () => {
  const s = boot(`
    var badInputs = [null, 42, 'hello', true, []];
    globalThis._results = badInputs.map(function (v) {
      try {
        lume.ui.shell.Timeline(v);
        return 'NO_THROW';
      } catch (e) {
        return e && e.name ? e.name : String(e);
      }
    });
  `);
  assert.deepEqual(Array.from(s.ctx._results), ['TypeError', 'TypeError', 'TypeError', 'TypeError', 'TypeError']);
});

// 12. Numeric props (railGap/railWidth/dotSize/width/itemGap) non-finite or negative throw RangeError naming the field.
check('12 non-finite or negative numeric props throw RangeError naming the field and 0 is accepted', () => {
  const s = boot(`
    var fields = ['railGap', 'railWidth', 'dotSize', 'width', 'itemGap'];
    var badVals = [-1, -0.5, NaN, Infinity, -Infinity, '10', null];
    globalThis._errs = [];
    for (var fi = 0; fi < fields.length; fi++) {
      for (var bi = 0; bi < badVals.length; bi++) {
        var obj = { events: [{ title: 'A' }] };
        obj[fields[fi]] = badVals[bi];
        try {
          lume.ui.shell.Timeline(obj);
          globalThis._errs.push('NO_THROW:' + fields[fi]);
        } catch (e) {
          globalThis._errs.push({ field: fields[fi], name: e && e.name, msg: e && e.message });
        }
      }
    }
    globalThis._zeroOk = lume.ui.shell.Timeline({
      railGap: 0, itemGap: 0, railWidth: 10, dotSize: 0, width: 200,
      events: [{ title: 'Zero gaps' }, { title: 'Second' }]
    });
  `);
  assert.equal(s.ctx._errs.length, 35);
  for (const r of s.ctx._errs) {
    assert.equal(typeof r, 'object', 'must throw on every bad numeric input');
    assert.equal(r.name, 'RangeError', 'must be RangeError for ' + r.field);
    assert.ok(r.msg.includes(r.field), 'RangeError must name field ' + r.field + ', got: ' + r.msg);
  }
  const t = buildTree(s.messages);
  assert.ok(t.nodes.get(s.ctx._zeroOk), 'zero railGap/itemGap/dotSize succeeds');
});

// 13. dotSize > railWidth throws RangeError; dotSize === railWidth succeeds with dotX = 0.
check('13 dotSize > railWidth throws RangeError and dotSize === railWidth succeeds', () => {
  const s = boot(`
    globalThis._e1 = null;
    try {
      lume.ui.shell.Timeline({ dotSize: 22, events: [{ title: 'Too big' }] });
    } catch (e) {
      globalThis._e1 = { name: e && e.name, msg: e && e.message };
    }
    globalThis._e2 = null;
    try {
      lume.ui.shell.Timeline({ railWidth: 8, dotSize: 10, events: [{ title: 'Too big' }] });
    } catch (e) {
      globalThis._e2 = { name: e && e.name, msg: e && e.message };
    }
    globalThis._eq = lume.ui.shell.Timeline({
      railWidth: 12, dotSize: 12, events: [{ title: 'Exact fit' }]
    });
  `);
  assert.equal(s.ctx._e1.name, 'RangeError');
  assert.ok(s.ctx._e1.msg.includes('dotSize') && s.ctx._e1.msg.includes('railWidth'));
  assert.equal(s.ctx._e2.name, 'RangeError');
  const t = buildTree(s.messages);
  const dot = dotNodeOf(t, eventRowsOf(t, s.ctx._eq)[0]);
  assert.equal(dot.attrs[ATTR_X], 0);
  assert.equal(dot.attrs[ATTR_WIDTH], 12);
});

// 14. shell.dispose(root) removes full subtree cleanly for populated and empty roots and is idempotent.
check('14 shell.dispose(root) removes full subtree cleanly and is idempotent', () => {
  const s = boot(`
    globalThis._full = lume.ui.shell.Timeline({
      width: 400,
      events: [
        { title: 'One', detail: 'D1', time: '09:00', tone: 'accent' },
        { title: 'Two', detail: 'D2', time: '09:30', tone: 'success', outline: true }
      ]
    });
    globalThis._empty = lume.ui.shell.Timeline();
  `);
  const before = buildTree(s.messages);
  const fullDesc = before.descendants(s.ctx._full);
  const emptyDesc = before.descendants(s.ctx._empty);
  assert.ok(fullDesc.length > 0);
  assert.equal(emptyDesc.length, 1);

  vm.runInContext('lume.ui.shell.dispose(_full); lume.ui.shell.dispose(_empty);', s.ctx);
  const after = buildTree(s.messages);
  assert.equal(after.isAlive(s.ctx._full), false);
  for (const id of fullDesc) assert.equal(after.isAlive(id), false, 'descendant removed ' + id);
  assert.equal(after.isAlive(s.ctx._empty), false);
  for (const id of emptyDesc) assert.equal(after.isAlive(id), false, 'empty descendant removed ' + id);

  const countBefore = s.messages.length;
  vm.runInContext('lume.ui.shell.dispose(_full); lume.ui.shell.dispose(_empty);', s.ctx);
  assert.equal(s.messages.length, countBefore, 'second dispose is idempotent');
});

// 15. parent mounting and props.style overrides apply with highest priority.
check('15 parent mounting and style overrides apply with highest priority', () => {
  const s = boot(`
    globalThis._host = View({ style: { width: 380, height: 300, padding: 0, gap: 0, borderRadius: 0 } });
    globalThis._tl = lume.ui.shell.Timeline({
      parent: _host,
      events: [{ title: 'Mounted' }],
      style: { background: '#112233', borderRadius: 8 }
    });
  `);
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._tl);
  assert.equal(root.parent, s.ctx._host);
  assert.equal(root.attrs[ATTR_WIDTH], 380, 'inherits host parent width');
  assert.equal(root.attrs[ATTR_BG_COLOR], hexVal('#112233'));
  assert.equal(root.attrs[ATTR_RADIUS], 8);
});

// 16. Consumer app examples/timeline_demo/app.js smoke + CYCLE / LINE / RAIL + fallback.
check('16 timeline_demo cycles 3 feeds, toggles line and railWidth 20/32, and handles missing Timeline', () => {
  const appSrc = fs.readFileSync('examples/timeline_demo/app.js', 'utf8');
  assert.equal(/[^\x00-\x7F]/.test(appSrc), false, 'timeline_demo must stay pure ASCII');
  const stripped = appSrc.replace(/^\s*import\s+['"][^'"]+['"];\s*$/m, '');
  const s = boot(stripped);
  const t0 = buildTree(s.messages);
  assert.equal(t0.live.filter(n => n.kind === NODE_CANVAS).length, 0, 'timeline_demo uses 0 Canvas');

  // Verify <= 3 distinct font sizes across entire live tree (12, 13, 16).
  const fonts = new Set();
  for (const n of t0.live) {
    if (typeof n.attrs[ATTR_TEXT_FONT] === 'number') fonts.add(n.attrs[ATTR_TEXT_FONT]);
  }
  assert.ok(fonts.size <= 3, 'distinct font levels <= 3, got ' + [...fonts].join(','));

  assert.equal(s.ctx.timelineDemo.feedIdx(), 0);
  assert.equal(s.ctx.timelineDemo.showLine(), true);
  assert.equal(s.ctx.timelineDemo.railWidth(), 20);
  assert.equal(s.ctx.timelineDemo.statusLine(), 'COMMITS | LINE: ON | RAIL: 20');

  const firstId = s.ctx.timelineDemo.getCurrentId();
  assert.ok(firstId > 0);
  assert.equal(lineNodesIn(t0, firstId).length, 6, '4 events -> 1 + 2 + 2 + 1 = 6 line segments');
  assert.equal(dotNodeOf(t0, eventRowsOf(t0, firstId)[0]).attrs[ATTR_X], 5, 'railWidth 20 -> dotX 5');

  // Toggle RAIL 20 -> 32: verify dotX shifts 5 -> 11, lineX shifts 9 -> 15, old timeline disposed.
  vm.runInContext('__lume_dispatchPress(timelineDemo.railBtn);', s.ctx);
  assert.equal(s.ctx.timelineDemo.railWidth(), 32);
  assert.equal(s.ctx.timelineDemo.statusLine(), 'COMMITS | LINE: ON | RAIL: 32');
  const rail32Id = s.ctx.timelineDemo.getCurrentId();
  const tR = buildTree(s.messages);
  assert.equal(tR.isAlive(firstId), false, 'previous timeline disposed on rail toggle');
  assert.equal(dotNodeOf(tR, eventRowsOf(tR, rail32Id)[0]).attrs[ATTR_X], 11, 'railWidth 32 -> dotX 11');
  assert.equal(lineNodesIn(tR, rail32Id)[0].attrs[ATTR_X], 15, 'railWidth 32 -> lineX 15');

  // Toggle LINE ON -> OFF: verify 0 line segments.
  vm.runInContext('__lume_dispatchPress(timelineDemo.lineBtn);', s.ctx);
  assert.equal(s.ctx.timelineDemo.showLine(), false);
  assert.equal(s.ctx.timelineDemo.statusLine(), 'COMMITS | LINE: OFF | RAIL: 32');
  const noLineId = s.ctx.timelineDemo.getCurrentId();
  const tNL = buildTree(s.messages);
  assert.equal(tNL.isAlive(rail32Id), false, 'previous timeline disposed on line toggle');
  assert.equal(lineNodesIn(tNL, noLineId).length, 0, '0 line segments when LINE OFF');

  // Toggle LINE OFF -> ON and RAIL 32 -> 20.
  vm.runInContext('__lume_dispatchPress(timelineDemo.lineBtn); __lume_dispatchPress(timelineDemo.railBtn);', s.ctx);
  assert.equal(s.ctx.timelineDemo.showLine(), true);
  assert.equal(s.ctx.timelineDemo.railWidth(), 20);

  // Cycle COMMITS -> PACKAGE -> ALERTS -> COMMITS.
  vm.runInContext('__lume_dispatchPress(timelineDemo.cycleBtn);', s.ctx);
  assert.equal(s.ctx.timelineDemo.feedIdx(), 1);
  assert.equal(s.ctx.timelineDemo.statusLine(), 'PACKAGE | LINE: ON | RAIL: 20');

  vm.runInContext('__lume_dispatchPress(timelineDemo.cycleBtn);', s.ctx);
  assert.equal(s.ctx.timelineDemo.feedIdx(), 2);
  assert.equal(s.ctx.timelineDemo.statusLine(), 'ALERTS | LINE: ON | RAIL: 20');

  vm.runInContext('__lume_dispatchPress(timelineDemo.cycleBtn);', s.ctx);
  assert.equal(s.ctx.timelineDemo.feedIdx(), 0);
  assert.equal(s.ctx.timelineDemo.statusLine(), 'COMMITS | LINE: ON | RAIL: 20');

  // Fallback when shell.Timeline is absent.
  const fbLogs = [];
  const fb = runApp(shell + '\ndelete lume.ui.shell.Timeline;\n' + stripped, {
    onLog: (...args) => fbLogs.push(args.join(' '))
  });
  assert.ok(fbLogs.some(l => l.indexOf('timeline n/a') >= 0), 'fallback logs timeline n/a');
  const fbTree = buildTree(fb.messages);
  assert.ok(
    fbTree.live.some(n => n.kind === NODE_TEXT && n.attrs[ATTR_TEXT] === 'timeline n/a'),
    'fallback renders timeline n/a text'
  );
});

console.log('ALL ' + cases + ' r362_timeline checks passed');
