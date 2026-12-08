/* r373 host harness for lume.ui.shell.Breadcrumb:
 * horizontal path navigation breadcrumb bar built purely from View + Text
 * nodes (flex-row layout, gap:6 default, interleaved textDim separators with
 * none after the last segment, current accent segment with 0 press handler,
 * disabled textDim segment with 0 press handler, onSelect(item, index),
 * automatic middle collapse to non-interactive '...' keeping first + last
 * keepTail segments, RangeError above 12 items, zero Canvas, zero timers,
 * zero effects, zero extra onPause subscriptions, zero C/prelude changes).
 * Standalone CommonJS, no node --test.
 *
 *   node tests/r373_breadcrumb.js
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
const ATTR_BORDER_COLOR = 14;
const ATTR_X = 18;
const ATTR_Y = 19;
const ATTR_SCROLL_DIR = 20;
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
  console.log('PASS r373_breadcrumb ' + name);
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

function inspectBar(tree, rootId) {
  const kids = directChildren(tree, rootId);
  const segments = [];
  const separators = [];
  for (let i = 0; i < kids.length; i++) {
    const k = kids[i];
    if (k.kind === NODE_VIEW) {
      const sub = directChildren(tree, k.id);
      segments.push({ view: k, text: sub[0] || null, childIndex: i });
    } else if (k.kind === NODE_TEXT) {
      separators.push({ text: k, childIndex: i });
    }
  }
  return { kids, segments, separators };
}

// 1. Export and zero-resource invariants.
check('1 exports shell.Breadcrumb with View root, 0 Canvas, 0 timers, 0 effects and 0 extra onPause', () => {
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
    globalThis._fnType = typeof lume.ui.shell.Breadcrumb;
    globalThis._isEnum = Object.prototype.propertyIsEnumerable.call(lume.ui.shell, 'Breadcrumb');
    globalThis._bc = lume.ui.shell.Breadcrumb({
      items: [
        { key: 'home', label: 'Home' },
        { key: 'docs', label: 'Docs' },
        { key: 'api', label: 'API' }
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
  const root = t.nodes.get(s.ctx._bc);
  assert.equal(root.kind, NODE_VIEW);
  assert.equal(t.live.filter(n => n.kind === NODE_CANVAS).length, 0, 'zero Canvas nodes');
});

// 2. Horizontal flex-row layout, gap:6, alternating segments/separators, no trailing separator.
check('2 lays out flexDirection:row, alignItems:center, gap:6, fontSize:14 and no trailing separator', () => {
  const s = boot(`
    globalThis._bc = lume.ui.shell.Breadcrumb({
      width: 448,
      items: [
        { label: 'Home' },
        { label: 'Docs' },
        { label: 'Guide' }
      ]
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._bc);
  assert.equal(root.attrs[ATTR_WIDTH], 448);
  assert.equal(root.attrs[ATTR_FLEX_FLOW], 0, 'flexDirection: row');
  assert.equal(root.attrs[ATTR_FLEX_CROSS_ALIGN], 2, 'alignItems: center');
  assert.equal(root.attrs[ATTR_GAP], 6, 'default segmentGap: 6');

  const bar = inspectBar(t, root.id);
  assert.equal(bar.kids.length, 5, '3 segments + 2 separators');
  assert.equal(bar.segments.length, 3);
  assert.equal(bar.separators.length, 2);
  assert.deepEqual(bar.kids.map(k => k.kind), [NODE_VIEW, NODE_TEXT, NODE_VIEW, NODE_TEXT, NODE_VIEW]);
  assert.deepEqual(bar.segments.map(seg => seg.text.attrs[ATTR_TEXT]), ['Home', 'Docs', 'Guide']);
  assert.deepEqual(bar.separators.map(sep => sep.text.attrs[ATTR_TEXT]), ['/', '/']);
  for (const sep of bar.separators) {
    assert.equal(sep.text.attrs[ATTR_TEXT_COLOR], TEXT_DIM);
    assert.equal(sep.text.attrs[ATTR_TEXT_FONT], 14);
    assert.equal(sep.text.attrs[ATTR_TEXT_LONG_MODE], 1, 'dots');
    assert.equal(t.pressSet.has(sep.text.id), false);
  }
  for (const seg of bar.segments) {
    assert.equal(seg.text.attrs[ATTR_TEXT_FONT], 14);
    assert.equal(seg.text.attrs[ATTR_TEXT_LONG_MODE], 1, 'dots');
  }
});

// 3. Default current is last segment (accent, 0 press handler); single-item trail.
check('3 defaults current to last segment in accent with 0 press handler and handles single item', () => {
  const s = boot(`
    globalThis._hits = [];
    globalThis._bc = lume.ui.shell.Breadcrumb({
      width: 448,
      items: [{ label: 'Home' }, { label: 'Projects' }, { label: 'Lume' }],
      onSelect: function (item, idx) { _hits.push([item.label, idx]); }
    });
    globalThis._single = lume.ui.shell.Breadcrumb({
      width: 448,
      items: [{ label: 'Only' }],
      onSelect: function (item, idx) { _hits.push([item.label, idx]); }
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);

  const bar = inspectBar(t, s.ctx._bc);
  assert.equal(bar.segments[0].text.attrs[ATTR_TEXT_COLOR], TEXT);
  assert.equal(bar.segments[1].text.attrs[ATTR_TEXT_COLOR], TEXT);
  assert.equal(bar.segments[2].text.attrs[ATTR_TEXT_COLOR], ACCENT);
  assert.equal(t.pressSet.has(bar.segments[0].view.id), true);
  assert.equal(t.pressSet.has(bar.segments[1].view.id), true);
  assert.equal(t.pressSet.has(bar.segments[2].view.id), false, 'current has 0 press handler');

  const single = inspectBar(t, s.ctx._single);
  assert.equal(single.kids.length, 1);
  assert.equal(single.separators.length, 0);
  assert.equal(single.segments[0].text.attrs[ATTR_TEXT_COLOR], ACCENT);
  assert.equal(t.pressSet.has(single.segments[0].view.id), false);
});

// 4. Explicit current index and out-of-range clamping.
check('4 honors explicit current index in accent with 0 press handler and clamps out-of-range', () => {
  const s = boot(`
    globalThis._hits = [];
    var items = [{ label: 'Root' }, { label: 'Mid' }, { label: 'Tail' }];
    globalThis._bcMid = lume.ui.shell.Breadcrumb({
      width: 448, items: items, current: 1,
      onSelect: function (it, idx) { _hits.push([it.label, idx]); }
    });
    globalThis._bcLow = lume.ui.shell.Breadcrumb({
      width: 448, items: items, current: -5,
      onSelect: function () {}
    });
    globalThis._bcHigh = lume.ui.shell.Breadcrumb({
      width: 448, items: items, current: 99,
      onSelect: function () {}
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);

  const mid = inspectBar(t, s.ctx._bcMid);
  assert.equal(mid.segments[0].text.attrs[ATTR_TEXT_COLOR], TEXT);
  assert.equal(mid.segments[1].text.attrs[ATTR_TEXT_COLOR], ACCENT);
  assert.equal(mid.segments[2].text.attrs[ATTR_TEXT_COLOR], TEXT);
  assert.equal(t.pressSet.has(mid.segments[0].view.id), true);
  assert.equal(t.pressSet.has(mid.segments[1].view.id), false);
  assert.equal(t.pressSet.has(mid.segments[2].view.id), true);

  vm.runInContext(
    '__lume_dispatchPress(' + mid.segments[0].view.id + ');' +
    '__lume_dispatchPress(' + mid.segments[1].view.id + ');' +
    '__lume_dispatchPress(' + mid.segments[2].view.id + ');',
    s.ctx
  );
  assert.deepEqual(JSON.parse(JSON.stringify(s.ctx._hits)), [['Root', 0], ['Tail', 2]]);

  const low = inspectBar(t, s.ctx._bcLow);
  assert.equal(low.segments[0].text.attrs[ATTR_TEXT_COLOR], ACCENT);
  assert.equal(t.pressSet.has(low.segments[0].view.id), false);

  const high = inspectBar(t, s.ctx._bcHigh);
  assert.equal(high.segments[2].text.attrs[ATTR_TEXT_COLOR], ACCENT);
  assert.equal(t.pressSet.has(high.segments[2].view.id), false);
});

// 5. onSelect(item, index) echoes key (defaulting to string index) and does not mutate input.
check('5 invokes onSelect(item, index) with explicit or index-derived key without mutating items', () => {
  const s = boot(`
    globalThis._raw = [
      { key: 'root-k', label: 'Home' },
      { label: 'Docs' },
      { key: 'end-k', label: 'API' }
    ];
    globalThis._events = [];
    globalThis._bc = lume.ui.shell.Breadcrumb({
      width: 448,
      items: _raw,
      onSelect: function (item, idx) {
        _events.push({ label: item.label, key: item.key, disabled: item.disabled, idx: idx });
      }
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const bar = inspectBar(t, s.ctx._bc);

  vm.runInContext(
    '__lume_dispatchPress(' + bar.segments[0].view.id + ');' +
    '__lume_dispatchPress(' + bar.segments[1].view.id + ');' +
    '__lume_dispatchPress(' + bar.segments[2].view.id + ');',
    s.ctx
  );
  assert.deepEqual(JSON.parse(JSON.stringify(s.ctx._events)), [
    { label: 'Home', key: 'root-k', disabled: false, idx: 0 },
    { label: 'Docs', key: '1', disabled: false, idx: 1 }
  ]);
  assert.equal(s.ctx._raw[1].key, undefined, 'caller item not mutated');
});

// 6. Disabled segments (textDim, 0 handler) and missing/non-function onSelect (0 handlers).
check('6 renders disabled segments in textDim with 0 handlers and attaches 0 handlers without onSelect', () => {
  const s = boot(`
    globalThis._hits = [];
    globalThis._bcDis = lume.ui.shell.Breadcrumb({
      width: 448,
      items: [
        { label: 'Root' },
        { label: 'Locked', disabled: true },
        { label: 'Docs' },
        { label: 'End' }
      ],
      onSelect: function (it, idx) { _hits.push([it.label, idx]); }
    });
    globalThis._bcNoCb = lume.ui.shell.Breadcrumb({
      width: 448,
      items: [{ label: 'One' }, { label: 'Two' }, { label: 'Three' }]
    });
    globalThis._bcBadCb = lume.ui.shell.Breadcrumb({
      width: 448,
      items: [{ label: 'One' }, { label: 'Two' }, { label: 'Three' }],
      onSelect: 'not-a-fn'
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);

  const dis = inspectBar(t, s.ctx._bcDis);
  assert.equal(dis.segments[0].text.attrs[ATTR_TEXT_COLOR], TEXT);
  assert.equal(dis.segments[1].text.attrs[ATTR_TEXT_COLOR], TEXT_DIM);
  assert.equal(dis.segments[2].text.attrs[ATTR_TEXT_COLOR], TEXT);
  assert.equal(dis.segments[3].text.attrs[ATTR_TEXT_COLOR], ACCENT);
  assert.equal(t.pressSet.has(dis.segments[0].view.id), true);
  assert.equal(t.pressSet.has(dis.segments[1].view.id), false, 'disabled has 0 handler');
  assert.equal(t.pressSet.has(dis.segments[2].view.id), true);
  assert.equal(t.pressSet.has(dis.segments[3].view.id), false, 'current has 0 handler');

  vm.runInContext(
    '__lume_dispatchPress(' + dis.segments[1].view.id + ');' +
    '__lume_dispatchPress(' + dis.segments[2].view.id + ');',
    s.ctx
  );
  assert.deepEqual(JSON.parse(JSON.stringify(s.ctx._hits)), [['Docs', 2]]);

  for (const id of [s.ctx._bcNoCb, s.ctx._bcBadCb]) {
    const sub = subtreeNodes(t, id);
    const handlers = sub.filter(n => t.pressSet.has(n.id));
    assert.equal(handlers.length, 0, '0 press handlers when onSelect missing/non-function');
  }
});

// 7. Custom separator and fontSize with fallbacks.
check('7 honors custom separator and fontSize and falls back on empty/invalid values', () => {
  const s = boot(`
    globalThis._bcCustom = lume.ui.shell.Breadcrumb({
      width: 448,
      separator: '>',
      fontSize: 16,
      items: [{ label: 'Home' }, { label: 'Docs' }, { label: 'Ref' }]
    });
    globalThis._bcFallback = lume.ui.shell.Breadcrumb({
      width: 448,
      separator: '',
      fontSize: -4,
      items: [{ label: 'Home' }, { label: 'Docs' }]
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);

  const c = inspectBar(t, s.ctx._bcCustom);
  assert.deepEqual(c.separators.map(sep => sep.text.attrs[ATTR_TEXT]), ['>', '>']);
  assert.equal(c.segments[0].text.attrs[ATTR_TEXT_FONT], 16);
  assert.equal(c.separators[0].text.attrs[ATTR_TEXT_FONT], 16);

  const f = inspectBar(t, s.ctx._bcFallback);
  assert.deepEqual(f.separators.map(sep => sep.text.attrs[ATTR_TEXT]), ['/']);
  assert.equal(f.segments[0].text.attrs[ATTR_TEXT_FONT], 14);
});

// 8. Width resolution chain: props.width > style.width > declared[parent].width > __lumeScreen.w > 448.
check('8 resolves width via props.width > style.width > declared[parent].width > __lumeScreen.w > 448', () => {
  const s = boot(`
    var items = [{ label: 'Home' }, { label: 'End' }];
    globalThis._p = View({ style: { width: 340, height: 120, borderRadius: 0 } });
    globalThis._bProp = lume.ui.shell.Breadcrumb({ parent: _p, width: 260, style: { width: 300 }, items: items });
    globalThis._bStyle = lume.ui.shell.Breadcrumb({ parent: _p, style: { width: 300 }, items: items });
    globalThis._bParent = lume.ui.shell.Breadcrumb({ parent: _p, items: items });
    globalThis.__lumeScreen = { w: 466, h: 466 };
    globalThis._bScreen = lume.ui.shell.Breadcrumb({ items: items });
    globalThis.__lumeScreen = undefined;
    globalThis._bDefault = lume.ui.shell.Breadcrumb({ items: items });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  assert.equal(t.nodes.get(s.ctx._bProp).attrs[ATTR_WIDTH], 260);
  assert.equal(t.nodes.get(s.ctx._bStyle).attrs[ATTR_WIDTH], 300);
  assert.equal(t.nodes.get(s.ctx._bParent).attrs[ATTR_WIDTH], 340);
  assert.equal(t.nodes.get(s.ctx._bScreen).attrs[ATTR_WIDTH], 466);
  assert.equal(t.nodes.get(s.ctx._bDefault).attrs[ATTR_WIDTH], 448);
});

// 9. Automatic collapse when trail exceeds width, preserving original indices in onSelect.
check('9 collapses overflowing trail into first + non-interactive ellipsis + keepTail and preserves original index', () => {
  const s = boot(`
    globalThis._hits = [];
    var items = [
      { key: 'k0', label: 'Home' },
      { key: 'k1', label: 'Projects' },
      { key: 'k2', label: 'Lume' },
      { key: 'k3', label: 'Shell' },
      { key: 'k4', label: 'Path' }
    ];
    // Natural full width at 14px = 394 -> fits 448, collapses at 360.
    globalThis._wide = lume.ui.shell.Breadcrumb({ width: 448, items: items, onSelect: function (it, i) { _hits.push(['w', it.key, i]); } });
    globalThis._narrow = lume.ui.shell.Breadcrumb({ width: 360, items: items, onSelect: function (it, i) { _hits.push(['n', it.key, i]); } });
    globalThis._tail2 = lume.ui.shell.Breadcrumb({ width: 360, keepTail: 2, items: items, onSelect: function (it, i) { _hits.push(['t2', it.key, i]); } });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);

  const wide = inspectBar(t, s.ctx._wide);
  assert.deepEqual(wide.segments.map(seg => seg.text.attrs[ATTR_TEXT]), ['Home', 'Projects', 'Lume', 'Shell', 'Path']);

  const narrow = inspectBar(t, s.ctx._narrow);
  assert.deepEqual(narrow.segments.map(seg => seg.text.attrs[ATTR_TEXT]), ['Home', '...', 'Path']);
  assert.equal(narrow.separators.length, 2);
  assert.equal(narrow.segments[1].text.attrs[ATTR_TEXT_COLOR], TEXT_DIM);
  assert.equal(t.pressSet.has(narrow.segments[0].view.id), true);
  assert.equal(t.pressSet.has(narrow.segments[1].view.id), false, 'ellipsis has 0 press handler');
  assert.equal(t.pressSet.has(narrow.segments[2].view.id), false, 'current tail has 0 press handler');

  const tail2 = inspectBar(t, s.ctx._tail2);
  assert.deepEqual(tail2.segments.map(seg => seg.text.attrs[ATTR_TEXT]), ['Home', '...', 'Shell', 'Path']);
  assert.equal(t.pressSet.has(tail2.segments[0].view.id), true);
  assert.equal(t.pressSet.has(tail2.segments[1].view.id), false);
  assert.equal(t.pressSet.has(tail2.segments[2].view.id), true);
  assert.equal(t.pressSet.has(tail2.segments[3].view.id), false);

  vm.runInContext(
    '__lume_dispatchPress(' + narrow.segments[0].view.id + ');' +
    '__lume_dispatchPress(' + narrow.segments[1].view.id + ');' +
    '__lume_dispatchPress(' + tail2.segments[2].view.id + ');',
    s.ctx
  );
  assert.deepEqual(JSON.parse(JSON.stringify(s.ctx._hits)), [
    ['n', 'k0', 0],
    ['t2', 'k3', 3]
  ]);
});

// 10. collapse:false shows all segments and clamps widths within rootWidth.
check('10 collapse:false renders every segment without ellipsis and clamps total width to rootWidth', () => {
  const s = boot(`
    globalThis._bc = lume.ui.shell.Breadcrumb({
      width: 300,
      collapse: false,
      items: [
        { label: 'Home' },
        { label: 'Workspace' },
        { label: 'Firmware' },
        { label: 'Runtime' },
        { label: 'Breadcrumb' }
      ]
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const bar = inspectBar(t, s.ctx._bc);
  assert.deepEqual(bar.segments.map(seg => seg.text.attrs[ATTR_TEXT]), ['Home', 'Workspace', 'Firmware', 'Runtime', 'Breadcrumb']);
  assert.equal(bar.separators.length, 4);
  const gap = t.nodes.get(s.ctx._bc).attrs[ATTR_GAP];
  const childSum = bar.kids.reduce((acc, k) => acc + k.attrs[ATTR_WIDTH], 0);
  const totalWithGaps = childSum + gap * (bar.kids.length - 1);
  assert.ok(totalWithGaps <= 300, 'total width ' + totalWithGaps + ' must fit within 300');
});

// 11. keepTail edge cases: keepTail >= length-1, 2-item trail, invalid keepTail.
check('11 handles keepTail edge cases: oversized keepTail, 2-item trail and invalid keepTail fallback', () => {
  const s = boot(`
    var items5 = [
      { label: 'AlphaOne' }, { label: 'BetaTwo' }, { label: 'GammaThree' },
      { label: 'DeltaFour' }, { label: 'EpsilonFive' }
    ];
    globalThis._noMiddle = lume.ui.shell.Breadcrumb({ width: 220, keepTail: 4, items: items5 });
    globalThis._twoItems = lume.ui.shell.Breadcrumb({ width: 140, items: [{ label: 'VeryLongFirst' }, { label: 'VeryLongSecond' }] });
    globalThis._badKeep = lume.ui.shell.Breadcrumb({ width: 240, keepTail: 0, items: items5 });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);

  assert.equal(inspectBar(t, s.ctx._noMiddle).segments.length, 5, 'no middle to collapse when 1 + keepTail >= N');
  assert.equal(inspectBar(t, s.ctx._twoItems).segments.length, 2, '2-item trail never collapses');
  assert.deepEqual(
    inspectBar(t, s.ctx._badKeep).segments.map(seg => seg.text.attrs[ATTR_TEXT]),
    ['AlphaOne', '...', 'EpsilonFive'],
    'invalid keepTail falls back to 1'
  );
});

// 12. Max 12 items boundary: 12 succeeds, 13 throws RangeError.
check('12 accepts 12 items and throws RangeError when items.length > 12', () => {
  const s = boot(`
    var twelve = [];
    for (var i = 0; i < 12; i++) twelve.push({ label: 'Seg' + i });
    globalThis._ok12 = lume.ui.shell.Breadcrumb({ width: 448, collapse: false, items: twelve });
    var thirteen = twelve.concat([{ label: 'Seg12' }]);
    try {
      lume.ui.shell.Breadcrumb({ items: thirteen });
      globalThis._threw = 'none';
    } catch (e) {
      globalThis._threw = e.name;
    }
    var thirteenBad = [];
    for (var j = 0; j < 13; j++) thirteenBad.push({ label: '' });
    try {
      lume.ui.shell.Breadcrumb({ items: thirteenBad });
      globalThis._threwBad = 'none';
    } catch (e) {
      globalThis._threwBad = e.name;
    }
  `);
  assert.equal(s.ctx._err, undefined);
  assert.equal(s.ctx._threw, 'RangeError');
  assert.equal(s.ctx._threwBad, 'RangeError');
  const t = buildTree(s.messages);
  assert.equal(inspectBar(t, s.ctx._ok12).segments.length, 12);
});

// 13. Empty/bad props and bad items degrade gracefully without throwing.
check('13 returns legal empty View on missing/bad props or empty/all-bad items and skips malformed entries', () => {
  const s = boot(`
    globalThis._empties = [
      lume.ui.shell.Breadcrumb(),
      lume.ui.shell.Breadcrumb(null),
      lume.ui.shell.Breadcrumb([]),
      lume.ui.shell.Breadcrumb({ items: 'bad' }),
      lume.ui.shell.Breadcrumb({ items: [] }),
      lume.ui.shell.Breadcrumb({ items: [null, 42, {}, { label: '' }, { label: 123 }, ['arr']] })
    ];
    globalThis._hits = [];
    globalThis._mixed = lume.ui.shell.Breadcrumb({
      width: 448,
      items: [null, { label: 'Home' }, { label: '' }, { label: 99 }, { label: 'Docs' }, { label: 'End' }],
      onSelect: function (it, idx) { _hits.push([it.label, it.key, idx]); }
    });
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
  const mixed = inspectBar(t, s.ctx._mixed);
  assert.deepEqual(mixed.segments.map(seg => seg.text.attrs[ATTR_TEXT]), ['Home', 'Docs', 'End']);
  vm.runInContext('__lume_dispatchPress(' + mixed.segments[1].view.id + ');', s.ctx);
  assert.deepEqual(JSON.parse(JSON.stringify(s.ctx._hits)), [['Docs', '1', 1]]);
});

// 14. Custom theme palette and hex literalization with 0 owned effects.
check('14 honors custom theme palette and literalizes style background/borderColor with 0 owned effects', () => {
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
    globalThis._bc = lume.ui.shell.Breadcrumb({
      width: 448,
      items: [
        { label: 'Home' },
        { label: 'Locked', disabled: true },
        { label: 'Current' }
      ],
      style: { background: 'surfaceAlt', borderColor: 'accent', borderRadius: 6 }
    });
    globalThis._bcBgColor = lume.ui.shell.Breadcrumb({
      width: 448,
      items: [{ label: 'Only' }],
      style: { backgroundColor: '#112233' }
    });
    globalThis._effectsAfter = __allEffects.length;
  `);
  assert.equal(s.ctx._err, undefined);
  assert.equal(s.ctx._effectsAfter - s.ctx._effectsBefore, 0, 'zero owned effects');
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._bc);
  assert.equal(root.attrs[ATTR_BG_COLOR], 0x283040);
  assert.equal(root.attrs[ATTR_BORDER_COLOR], 0xFF8800);
  assert.equal(root.attrs[ATTR_RADIUS], 6);

  const bar = inspectBar(t, root.id);
  assert.equal(bar.segments[0].text.attrs[ATTR_TEXT_COLOR], 0xEEEEEE);
  assert.equal(bar.segments[1].text.attrs[ATTR_TEXT_COLOR], 0x778899);
  assert.equal(bar.segments[2].text.attrs[ATTR_TEXT_COLOR], 0xFF8800);
  assert.equal(bar.separators[0].text.attrs[ATTR_TEXT_COLOR], 0x778899);
  assert.equal(t.nodes.get(s.ctx._bcBgColor).attrs[ATTR_BG_COLOR], 0x112233);
});

// 15. Structural invariants: scroll:none, explicit borderRadius on all Views, longMode:dots on all Texts, parent/style.
check('15 sets scroll:none, explicit borderRadius on all Views, longMode:dots on Texts and preserves row layout', () => {
  const s = boot(`
    globalThis._host = View({ style: { width: 448, height: 100, borderRadius: 0 } });
    globalThis._bc = lume.ui.shell.Breadcrumb({
      parent: _host,
      width: 420,
      items: [{ label: 'Home' }, { label: 'Docs' }, { label: 'API' }],
      style: { x: 14, y: 10, borderRadius: 8, flexDirection: 'column', alignItems: 'start', gap: 4 }
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._bc);
  assert.equal(root.parent, s.ctx._host);
  assert.equal(root.attrs[ATTR_X], 14);
  assert.equal(root.attrs[ATTR_Y], 10);
  assert.equal(root.attrs[ATTR_RADIUS], 8);
  assert.equal(root.attrs[ATTR_FLEX_FLOW], 0, 'flexDirection forced to row');
  assert.equal(root.attrs[ATTR_FLEX_CROSS_ALIGN], 2, 'alignItems forced to center');
  assert.equal(root.attrs[ATTR_GAP], 4);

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

// 16. shell.dispose(root) removes subtree, clears handlers, blocks post-dispose presses, and is idempotent.
check('16 shell.dispose(root) removes full subtree, blocks post-dispose presses and is idempotent', () => {
  const s = boot(`
    globalThis._hits = 0;
    globalThis._bc = lume.ui.shell.Breadcrumb({
      width: 448,
      items: [{ label: 'Home' }, { label: 'Docs' }, { label: 'API' }],
      onSelect: function () { _hits++; }
    });
    globalThis._empty = lume.ui.shell.Breadcrumb();
  `);
  assert.equal(s.ctx._err, undefined);
  const tBefore = buildTree(s.messages);
  const bar = inspectBar(tBefore, s.ctx._bc);
  const firstSegId = bar.segments[0].view.id;
  const subIds = subtreeNodes(tBefore, s.ctx._bc).map(n => n.id);

  vm.runInContext('lume.ui.shell.dispose(_bc);', s.ctx);
  const msgCountAfterFirst = s.messages.length;
  vm.runInContext('lume.ui.shell.dispose(_bc); lume.ui.shell.dispose(_empty); lume.ui.shell.dispose(_empty);', s.ctx);
  const msgCountAfterEmpty = s.messages.length;
  // Second dispose on _bc must be a no-op; empty emits remove once.
  const tAfter = buildTree(s.messages);
  for (const id of subIds) {
    assert.equal(tAfter.isAlive(id), false, 'node ' + id + ' removed');
  }
  assert.equal(tAfter.isAlive(s.ctx._empty), false, 'empty View removed');

  vm.runInContext('lume.ui.shell.dispose(_bc);', s.ctx);
  assert.equal(s.messages.length, msgCountAfterEmpty, 'idempotent dispose emits 0 messages');

  vm.runInContext('__lume_dispatchPress(' + firstSegId + ');', s.ctx);
  assert.equal(s.ctx._hits, 0, 'post-dispose press blocked');
  assert.ok(msgCountAfterFirst > 0);
});

// 17. Consumer demo smoke test: DEEP 5, segment press, NARROW 448<->360, CYCLE presets (DISABLED + NARROW 360).
check('17 breadcrumb_demo selects segments, toggles NARROW 448<->360 collapse and cycles 3 presets', () => {
  const demoSrc = fs.readFileSync('examples/breadcrumb_demo/app.js', 'utf8')
    .replace(/^\s*import\s+['"][^'"]+['"];\s*$/m, '');
  const logs = [];
  const s = boot(`
    lume.log = function (m) { _logs.push(String(m)); };
    globalThis._logs = [];
    ` + demoSrc);
  assert.equal(s.ctx._err, undefined, 'demo error: ' + s.ctx._err);
  const demo = s.ctx.breadcrumbDemo;
  assert.equal(demo.statusLine(), 'sel: none');
  assert.equal(demo.barWidth(), 448);

  // Initial state: DEEP 5 at 448 -> 5 segments, plus 360 preview bar collapsed with '>'.
  let t = buildTree(s.messages);
  let active = inspectBar(t, demo.getCurrentId());
  assert.deepEqual(active.segments.map(seg => seg.text.attrs[ATTR_TEXT]), ['Home', 'Projects', 'Lume', 'Shell', 'Path']);
  const preview = inspectBar(t, demo.previewId);
  assert.deepEqual(preview.segments.map(seg => seg.text.attrs[ATTR_TEXT]), ['Home', '...', 'Breadcrumb']);
  assert.deepEqual(preview.separators.map(sep => sep.text.attrs[ATTR_TEXT]), ['>', '>']);

  // Press 'Home' segment -> statusLine becomes 'sel: Home'.
  vm.runInContext('__lume_dispatchPress(' + active.segments[0].view.id + ');', s.ctx);
  assert.equal(demo.statusLine(), 'sel: Home');
  assert.ok(s.ctx._logs.some(m => m.includes('onSelect home [0] -> Home')));

  // Press NARROW -> barWidth 360 -> DEEP 5 collapses to Home / ... / Path.
  vm.runInContext('__lume_dispatchPress(' + demo.narrowBtn + ');', s.ctx);
  assert.equal(demo.barWidth(), 360);
  t = buildTree(s.messages);
  active = inspectBar(t, demo.getCurrentId());
  assert.deepEqual(active.segments.map(seg => seg.text.attrs[ATTR_TEXT]), ['Home', '...', 'Path']);

  // Press CYCLE -> Preset 1 (DISABLED) at 448: Locked has 0 press handler, Docs triggers 'sel: Docs'.
  vm.runInContext('__lume_dispatchPress(' + demo.cycleBtn + ');', s.ctx);
  assert.equal(demo.presetIdx(), 1);
  assert.equal(demo.barWidth(), 448);
  t = buildTree(s.messages);
  active = inspectBar(t, demo.getCurrentId());
  assert.deepEqual(active.segments.map(seg => seg.text.attrs[ATTR_TEXT]), ['Root', 'Locked', 'Docs', 'Guide']);
  assert.equal(t.pressSet.has(active.segments[1].view.id), false, 'Locked disabled segment has 0 handler');
  vm.runInContext('__lume_dispatchPress(' + active.segments[2].view.id + ');', s.ctx);
  assert.equal(demo.statusLine(), 'sel: Docs');

  // Press CYCLE -> Preset 2 (NARROW 360) at 360 -> collapsed to Home / ... / Breadcrumb.
  vm.runInContext('__lume_dispatchPress(' + demo.cycleBtn + ');', s.ctx);
  assert.equal(demo.presetIdx(), 2);
  assert.equal(demo.barWidth(), 360);
  t = buildTree(s.messages);
  active = inspectBar(t, demo.getCurrentId());
  assert.deepEqual(active.segments.map(seg => seg.text.attrs[ATTR_TEXT]), ['Home', '...', 'Breadcrumb']);
});

// 18. Consumer demo fallback when shell.Breadcrumb is absent.
check('18 breadcrumb_demo renders and logs breadcrumb n/a without throwing when shell.Breadcrumb is absent', () => {
  const demoSrc = fs.readFileSync('examples/breadcrumb_demo/app.js', 'utf8')
    .replace(/^\s*import\s+['"][^'"]+['"];\s*$/m, '');
  const s = boot(
    'globalThis._logs = []; lume.log = function (m) { _logs.push(String(m)); };\n' +
    'delete lume.ui.shell.Breadcrumb;\n' +
    demoSrc,
    { screen: { w: 480, h: 480 } }
  );
  assert.equal(s.ctx._err, undefined, 'fallback threw: ' + s.ctx._err);
  assert.equal(s.ctx.breadcrumbDemo.statusLine(), 'breadcrumb n/a');
  assert.ok(Array.from(s.ctx._logs).includes('breadcrumb n/a'), 'logged breadcrumb n/a');
  const t = buildTree(s.messages);
  assert.ok(t.live.some(n => n.kind === NODE_TEXT && n.attrs[ATTR_TEXT] === 'breadcrumb n/a'));
});

console.log('PASS r373_breadcrumb ' + cases + '/' + cases + ' cases');
