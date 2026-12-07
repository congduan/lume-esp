/* r370 host harness for lume.ui.shell.Rating:
 * star rating display and interactive picker built purely from View + Text
 * nodes (ASCII '*' glyphs inside fixed size x size slots). Zero Canvas, zero
 * timers, zero effects, zero extra onPause subscriptions, zero C/prelude edits.
 * Covers exports/zero-resource invariants, defaults, exact style.x alignment
 * and natural width, fractional/half-star blending and boundary clamping,
 * tones and custom themes, width precedence, max 1..10 & size 12..48 bounds,
 * RangeError guards, missing/non-object props, interactive onRate(1..max),
 * read-only / non-function onRate zero-handler guarantee, no-scroll & hex
 * literalization (0 owned effects), parent/style overrides, idempotent dispose
 * + post-dispose press blocking, and examples/rating_demo/app.js smoke +
 * fallback.
 * Standalone CommonJS, no node --test.
 *
 *   node tests/r370_rating.js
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
const ATTR_TEXT_FONT = 55;
const ATTR_TEXT_COLOR = 58;

const ACCENT = 0x40D8B0;
const SUCCESS = 0x40D8B0;
const DANGER = 0xFF6B79;
const SURFACE = 0x132435;
const TEXT_DIM = 0x9EB3C6;

function blendRgb(a, b) {
  const r = (((a >> 16) & 255) + ((b >> 16) & 255)) >> 1;
  const g = (((a >> 8) & 255) + ((b >> 8) & 255)) >> 1;
  const bl = ((a & 255) + (b & 255)) >> 1;
  return (r << 16) | (g << 8) | bl;
}

let cases = 0;
function check(name, fn) {
  fn();
  cases++;
  console.log('PASS r370_rating ' + name);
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

function starTexts(tree, rootId) {
  const slots = directChildren(tree, rootId);
  return slots.map(slot => directChildren(tree, slot.id).find(n => n.kind === NODE_TEXT));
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

// 1. Export and zero-resource invariants (0 Canvas, 0 timers, 0 effects, 0 extra onPause).
check('1 exports shell.Rating with View root, 0 Canvas, 0 timers, 0 effects and 0 extra onPause', () => {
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
    globalThis._fnType = typeof lume.ui.shell.Rating;
    globalThis._ratingEnum = Object.prototype.propertyIsEnumerable.call(lume.ui.shell, 'Rating');
    globalThis._r = lume.ui.shell.Rating({ value: 3.5 });
    globalThis._effectsAfter = __allEffects.length;
  `);
  assert.equal(s.ctx._err, undefined, 'unexpected error: ' + s.ctx._err);
  assert.equal(s.ctx._fnType, 'function');
  assert.equal(s.ctx._ratingEnum, true);
  assert.equal(s.ctx._pauseAdds, 0, 'zero extra onPause subscriptions');
  assert.equal(s.ctx._timers, 0, 'zero timers');
  assert.equal(s.ctx._effectsAfter - s.ctx._effectsBefore, 0, 'zero owned effects');
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._r);
  assert.equal(root.kind, NODE_VIEW);
  assert.equal(t.live.filter(n => n.kind === NODE_CANVAS).length, 0, 'zero Canvas nodes');
});

// 2. Default props {}: 5 dim stars, 24x24 slots, gap 6, natural width 144, fontSize 19, zero handlers.
check('2 default {} renders 5 dim 24x24 stars with gap 6, width 144, fontSize 19 and 0 handlers', () => {
  const s = boot('globalThis._r = lume.ui.shell.Rating({});');
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._r);
  assert.equal(root.attrs[ATTR_WIDTH], 5 * 24 + 4 * 6);
  assert.equal(root.attrs[ATTR_HEIGHT], 24);
  const slots = directChildren(t, root.id);
  assert.equal(slots.length, 5);
  const texts = starTexts(t, root.id);
  assert.equal(texts.length, 5);
  for (let i = 0; i < 5; i++) {
    assert.equal(slots[i].kind, NODE_VIEW);
    assert.equal(slots[i].attrs[ATTR_WIDTH], 24);
    assert.equal(slots[i].attrs[ATTR_HEIGHT], 24);
    assert.equal(slots[i].attrs[ATTR_X], i * (24 + 6));
    assert.equal(slots[i].attrs[ATTR_Y], 0);
    assert.equal(t.pressSet.has(slots[i].id), false, 'read-only default has no press event');
    assert.equal(texts[i].attrs[ATTR_TEXT], '*');
    assert.equal(texts[i].attrs[ATTR_TEXT_FONT], Math.round(24 * 0.8));
    assert.equal(texts[i].attrs[ATTR_TEXT_COLOR], TEXT_DIM);
    assert.equal(texts[i].attrs[ATTR_TEXT_ALIGN], 1); // center
  }
});

// 3. Exact slot x alignment across default gap, custom gap (including 0), and various sizes.
check('3 aligns every star slot at x = k * (size + gap) with natural width = size*max + gap*(max-1)', () => {
  const s = boot(`
    globalThis._r12 = lume.ui.shell.Rating({ max: 5, size: 12 });
    globalThis._r20 = lume.ui.shell.Rating({ max: 10, size: 20 });
    globalThis._r32 = lume.ui.shell.Rating({ max: 5, size: 32 });
    globalThis._rG0 = lume.ui.shell.Rating({ max: 4, size: 24, gap: 0 });
    globalThis._rG9 = lume.ui.shell.Rating({ max: 3, size: 28, gap: 9 });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const specs = [
    { id: s.ctx._r12, max: 5, size: 12, gap: 3, font: 12 },
    { id: s.ctx._r20, max: 10, size: 20, gap: 5, font: 16 },
    { id: s.ctx._r32, max: 5, size: 32, gap: 8, font: 26 },
    { id: s.ctx._rG0, max: 4, size: 24, gap: 0, font: 19 },
    { id: s.ctx._rG9, max: 3, size: 28, gap: 9, font: 22 }
  ];
  for (const sp of specs) {
    const root = t.nodes.get(sp.id);
    const expectedW = sp.size * sp.max + sp.gap * (sp.max - 1);
    assert.equal(root.attrs[ATTR_WIDTH], expectedW, 'natural width for size ' + sp.size);
    assert.equal(root.attrs[ATTR_HEIGHT], sp.size);
    const slots = directChildren(t, root.id);
    assert.equal(slots.length, sp.max);
    const texts = starTexts(t, root.id);
    for (let k = 0; k < sp.max; k++) {
      assert.equal(slots[k].attrs[ATTR_X], k * (sp.size + sp.gap), 'slot x for k=' + k);
      assert.equal(slots[k].attrs[ATTR_WIDTH], sp.size);
      assert.equal(slots[k].attrs[ATTR_HEIGHT], sp.size);
      assert.equal(texts[k].attrs[ATTR_TEXT_FONT], sp.font);
    }
  }
});

// 4. Fractional fill, half-star midpoint colour, and clamping at boundaries / non-finite values.
check('4 fills full, half (>=0.5 midpoint between textDim and tone), and dim stars with value clamping', () => {
  const s = boot(`
    globalThis._v0   = lume.ui.shell.Rating({ value: 0 });
    globalThis._v3   = lume.ui.shell.Rating({ value: 3 });
    globalThis._v34  = lume.ui.shell.Rating({ value: 3.4 });
    globalThis._v35  = lume.ui.shell.Rating({ value: 3.5 });
    globalThis._v45  = lume.ui.shell.Rating({ value: 4.5 });
    globalThis._v5   = lume.ui.shell.Rating({ value: 5 });
    globalThis._vNeg = lume.ui.shell.Rating({ value: -2.5 });
    globalThis._vHi  = lume.ui.shell.Rating({ value: 99 });
    globalThis._vNaN = lume.ui.shell.Rating({ value: NaN });
    globalThis._vInf = lume.ui.shell.Rating({ value: Infinity });
    globalThis._vStr = lume.ui.shell.Rating({ value: '4' });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const half = blendRgb(TEXT_DIM, ACCENT);
  assert.notEqual(half, ACCENT, 'half colour differs from full tone');
  assert.notEqual(half, TEXT_DIM, 'half colour differs from empty textDim');
  const cols = id => starTexts(t, id).map(n => n.attrs[ATTR_TEXT_COLOR]);

  assert.deepEqual(cols(s.ctx._v0), [TEXT_DIM, TEXT_DIM, TEXT_DIM, TEXT_DIM, TEXT_DIM]);
  assert.deepEqual(cols(s.ctx._v3), [ACCENT, ACCENT, ACCENT, TEXT_DIM, TEXT_DIM]);
  assert.deepEqual(cols(s.ctx._v34), [ACCENT, ACCENT, ACCENT, TEXT_DIM, TEXT_DIM]);
  assert.deepEqual(cols(s.ctx._v35), [ACCENT, ACCENT, ACCENT, half, TEXT_DIM]);
  assert.deepEqual(cols(s.ctx._v45), [ACCENT, ACCENT, ACCENT, ACCENT, half]);
  assert.deepEqual(cols(s.ctx._v5), [ACCENT, ACCENT, ACCENT, ACCENT, ACCENT]);
  assert.deepEqual(cols(s.ctx._vNeg), [TEXT_DIM, TEXT_DIM, TEXT_DIM, TEXT_DIM, TEXT_DIM]);
  assert.deepEqual(cols(s.ctx._vHi), [ACCENT, ACCENT, ACCENT, ACCENT, ACCENT]);
  assert.deepEqual(cols(s.ctx._vNaN), [TEXT_DIM, TEXT_DIM, TEXT_DIM, TEXT_DIM, TEXT_DIM]);
  assert.deepEqual(cols(s.ctx._vInf), [TEXT_DIM, TEXT_DIM, TEXT_DIM, TEXT_DIM, TEXT_DIM]);
  assert.deepEqual(cols(s.ctx._vStr), [TEXT_DIM, TEXT_DIM, TEXT_DIM, TEXT_DIM, TEXT_DIM]);
});

// 5. Tones (accent/success/danger), invalid tone fallback, and custom theme palette resolution.
check('5 resolves accent/success/danger tones, falls back invalid tone to accent and honours custom theme', () => {
  const s = boot(`
    globalThis._tAcc = lume.ui.shell.Rating({ value: 2.5, tone: 'accent' });
    globalThis._tSuc = lume.ui.shell.Rating({ value: 2.5, tone: 'success' });
    globalThis._tDng = lume.ui.shell.Rating({ value: 2.5, tone: 'danger' });
    globalThis._tBad = lume.ui.shell.Rating({ value: 2, tone: 'warning' });
    globalThis._tNum = lume.ui.shell.Rating({ value: 2, tone: 123 });
    lume.theme.set({
      colors: {
        bg: '#000000', primary: '#111111', surface: '#222222', surfaceAlt: '#333333',
        text: '#FFFFFF', textDim: '#404040', accent: '#1080E0', danger: '#E02040', success: '#20C060'
      },
      radius: 8, fontScale: 1
    });
    globalThis._cSuc = lume.ui.shell.Rating({ value: 1.5, max: 3, tone: 'success' });
    globalThis._cDng = lume.ui.shell.Rating({ value: 1.5, max: 3, tone: 'danger' });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const cols = id => starTexts(t, id).map(n => n.attrs[ATTR_TEXT_COLOR]);

  assert.deepEqual(cols(s.ctx._tAcc), [ACCENT, ACCENT, blendRgb(TEXT_DIM, ACCENT), TEXT_DIM, TEXT_DIM]);
  assert.deepEqual(cols(s.ctx._tSuc), [SUCCESS, SUCCESS, blendRgb(TEXT_DIM, SUCCESS), TEXT_DIM, TEXT_DIM]);
  assert.deepEqual(cols(s.ctx._tDng), [DANGER, DANGER, blendRgb(TEXT_DIM, DANGER), TEXT_DIM, TEXT_DIM]);
  assert.deepEqual(cols(s.ctx._tBad), [ACCENT, ACCENT, TEXT_DIM, TEXT_DIM, TEXT_DIM]);
  assert.deepEqual(cols(s.ctx._tNum), [ACCENT, ACCENT, TEXT_DIM, TEXT_DIM, TEXT_DIM]);

  assert.deepEqual(cols(s.ctx._cSuc), [0x20C060, blendRgb(0x404040, 0x20C060), 0x404040]);
  assert.deepEqual(cols(s.ctx._cDng), [0xE02040, blendRgb(0x404040, 0xE02040), 0x404040]);
});

// 6. Width resolution precedence: props.width > style.width > natural width.
check('6 resolves width with precedence props.width > style.width > natural width', () => {
  const s = boot(`
    globalThis._wProp  = lume.ui.shell.Rating({ max: 5, size: 24, width: 220, style: { width: 180 } });
    globalThis._wStyle = lume.ui.shell.Rating({ max: 5, size: 24, style: { width: 180 } });
    globalThis._wNat   = lume.ui.shell.Rating({ max: 5, size: 24 });
    globalThis._wZero  = lume.ui.shell.Rating({ max: 5, size: 24, width: 0 });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  assert.equal(t.nodes.get(s.ctx._wProp).attrs[ATTR_WIDTH], 220);
  assert.equal(t.nodes.get(s.ctx._wStyle).attrs[ATTR_WIDTH], 180);
  assert.equal(t.nodes.get(s.ctx._wNat).attrs[ATTR_WIDTH], 144);
  assert.equal(t.nodes.get(s.ctx._wZero).attrs[ATTR_WIDTH], 144);
});

// 7. Boundary values: max=1, max=10, size=12, size=48.
check('7 accepts boundary max 1..10 and size 12..48 cleanly', () => {
  const s = boot(`
    globalThis._min = lume.ui.shell.Rating({ value: 1, max: 1, size: 12 });
    globalThis._max = lume.ui.shell.Rating({ value: 10, max: 10, size: 48, gap: 2 });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const rMin = t.nodes.get(s.ctx._min);
  assert.equal(rMin.attrs[ATTR_WIDTH], 12);
  assert.equal(rMin.attrs[ATTR_HEIGHT], 12);
  assert.equal(directChildren(t, rMin.id).length, 1);
  assert.equal(starTexts(t, rMin.id)[0].attrs[ATTR_TEXT_FONT], 12);
  assert.equal(starTexts(t, rMin.id)[0].attrs[ATTR_TEXT_COLOR], ACCENT);

  const rMax = t.nodes.get(s.ctx._max);
  assert.equal(rMax.attrs[ATTR_WIDTH], 10 * 48 + 9 * 2);
  assert.equal(rMax.attrs[ATTR_HEIGHT], 48);
  const maxSlots = directChildren(t, rMax.id);
  assert.equal(maxSlots.length, 10);
  assert.equal(maxSlots[9].attrs[ATTR_X], 9 * 50);
  assert.equal(starTexts(t, rMax.id)[9].attrs[ATTR_TEXT_FONT], Math.round(48 * 0.8));
});

// 8. RangeError on out-of-range or non-integer max and out-of-range size.
check('8 throws RangeError on invalid max (outside integer 1..10) and size (outside 12..48)', () => {
  const s = boot(`
    function catchErr(fn) {
      try { fn(); return 'OK'; } catch (e) { return e.name; }
    }
    globalThis._errs = [
      catchErr(function () { lume.ui.shell.Rating({ max: 0 }); }),
      catchErr(function () { lume.ui.shell.Rating({ max: 11 }); }),
      catchErr(function () { lume.ui.shell.Rating({ max: -1 }); }),
      catchErr(function () { lume.ui.shell.Rating({ max: 3.5 }); }),
      catchErr(function () { lume.ui.shell.Rating({ max: NaN }); }),
      catchErr(function () { lume.ui.shell.Rating({ max: '5' }); }),
      catchErr(function () { lume.ui.shell.Rating({ size: 11 }); }),
      catchErr(function () { lume.ui.shell.Rating({ size: 49 }); }),
      catchErr(function () { lume.ui.shell.Rating({ size: 0 }); }),
      catchErr(function () { lume.ui.shell.Rating({ size: -12 }); }),
      catchErr(function () { lume.ui.shell.Rating({ size: NaN }); }),
      catchErr(function () { lume.ui.shell.Rating({ size: Infinity }); }),
      catchErr(function () { lume.ui.shell.Rating({ size: '24' }); })
    ];
  `);
  assert.equal(s.ctx._err, undefined);
  for (let i = 0; i < s.ctx._errs.length; i++) {
    assert.equal(s.ctx._errs[i], 'RangeError', 'bad input #' + i + ' must throw RangeError');
  }
});

// 9. Missing or non-object props returns legal empty View without throwing.
check('9 missing or non-object props returns legal empty View without throwing', () => {
  const s = boot(`
    globalThis._ids = [
      lume.ui.shell.Rating(),
      lume.ui.shell.Rating(null),
      lume.ui.shell.Rating(42),
      lume.ui.shell.Rating('five'),
      lume.ui.shell.Rating([1, 2, 3])
    ];
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  for (const id of s.ctx._ids) {
    const n = t.nodes.get(id);
    assert.equal(n.kind, NODE_VIEW);
    assert.equal(n.attrs[ATTR_WIDTH], 0);
    assert.equal(n.attrs[ATTR_HEIGHT], 0);
    assert.equal(n.attrs[ATTR_RADIUS], 0);
    assert.equal(directChildren(t, id).length, 0);
  }
});

// 10. Interactive mode attaches onPress per slot and fires onRate(1..max) on tap.
check('10 interactive mode wires onPress per star and calls onRate with 1-based index 1..max', () => {
  const s = boot(`
    globalThis._picked = [];
    globalThis._r = lume.ui.shell.Rating({
      value: 2, max: 5, interactive: true,
      onRate: function (k) { _picked.push(k); }
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const slots = directChildren(t, s.ctx._r);
  assert.equal(slots.length, 5);
  for (let i = 0; i < 5; i++) {
    assert.equal(t.pressSet.has(slots[i].id), true, 'slot ' + i + ' has press event');
  }
  vm.runInContext(
    `__lume_dispatchPress(${slots[0].id});` +
    `__lume_dispatchPress(${slots[4].id});` +
    `__lume_dispatchPress(${slots[2].id});` +
    `__lume_dispatchPress(${slots[2].id});`,
    s.ctx
  );
  assert.deepEqual(Array.from(s.ctx._picked), [1, 5, 3, 3]);
});

// 11. Read-only mode and missing/non-function onRate attach zero handlers without throwing.
check('11 read-only mode and missing/non-function onRate attach zero press handlers', () => {
  const s = boot(`
    globalThis._fired = 0;
    globalThis._ro = lume.ui.shell.Rating({
      value: 4, interactive: false,
      onRate: function () { _fired++; }
    });
    globalThis._noCb = lume.ui.shell.Rating({ value: 4, interactive: true });
    globalThis._badCb = lume.ui.shell.Rating({ value: 4, interactive: true, onRate: 'not-a-fn' });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  for (const id of [s.ctx._ro, s.ctx._noCb, s.ctx._badCb]) {
    const slots = directChildren(t, id);
    assert.equal(slots.length, 5);
    for (const slot of slots) {
      assert.equal(t.pressSet.has(slot.id), false, 'must not attach press event');
      vm.runInContext(`__lume_dispatchPress(${slot.id});`, s.ctx);
    }
  }
  assert.equal(s.ctx._fired, 0);
});

// 12. No scroll, explicit borderRadius on every View, and theme style keys resolve to hex (0 effects).
check('12 sets scroll:none and explicit borderRadius on all Views, literalizes theme style keys with 0 effects', () => {
  const s = boot(`
    globalThis._before = __allEffects.length;
    globalThis._r = lume.ui.shell.Rating({
      value: 4, max: 5,
      style: { background: 'surface', borderColor: 'accent', borderWidth: 1, borderRadius: 8 }
    });
    globalThis._after = __allEffects.length;
  `);
  assert.equal(s.ctx._err, undefined);
  assert.equal(s.ctx._after - s.ctx._before, 0, 'zero owned effects even with named theme style keys');
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._r);
  assert.equal(root.attrs[ATTR_BG_COLOR], SURFACE);
  assert.equal(root.attrs[ATTR_BORDER_COLOR], ACCENT);
  assert.equal(root.attrs[ATTR_RADIUS], 8);
  const all = subtreeNodes(t, root.id);
  for (const n of all) {
    assert.equal(n.attrs[ATTR_SCROLL_DIR], 0, 'every node has scroll:none');
    if (n.kind === NODE_VIEW) {
      assert.equal(typeof n.attrs[ATTR_RADIUS], 'number', 'every View has explicit borderRadius');
    }
  }
});

// 13. Parent mounting and style overrides preserve explicit width precedence.
check('13 mounts under parent and applies style overrides while keeping explicit width precedence', () => {
  const s = boot(`
    globalThis._host = View({ style: { width: 320, height: 80, borderRadius: 0 } });
    globalThis._r = lume.ui.shell.Rating({
      parent: _host, value: 3, max: 5, size: 24, width: 200,
      style: { x: 14, y: 20, width: 150, borderRadius: 6 }
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._r);
  assert.equal(root.parent, s.ctx._host);
  assert.equal(root.attrs[ATTR_X], 14);
  assert.equal(root.attrs[ATTR_Y], 20);
  assert.equal(root.attrs[ATTR_WIDTH], 200);
  assert.equal(root.attrs[ATTR_RADIUS], 6);
});

// 14. shell.dispose(root) removes full subtree, blocks post-dispose presses, and is idempotent.
check('14 shell.dispose(root) removes subtree, blocks post-dispose presses and is idempotent', () => {
  const s = boot(`
    globalThis._hits = [];
    globalThis._r = lume.ui.shell.Rating({
      value: 3, max: 5, interactive: true,
      onRate: function (k) { _hits.push(k); }
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const tBefore = buildTree(s.messages);
  const slots = directChildren(tBefore, s.ctx._r);
  const allIds = subtreeNodes(tBefore, s.ctx._r).map(n => n.id);
  assert.equal(allIds.length, 1 + 5 + 5); // root + 5 slot Views + 5 Texts

  vm.runInContext(`__lume_dispatchPress(${slots[1].id});`, s.ctx);
  assert.deepEqual(Array.from(s.ctx._hits), [2]);

  const msgCountBeforeDispose = s.messages.length;
  vm.runInContext('lume.ui.shell.dispose(_r);', s.ctx);
  const tAfter = buildTree(s.messages);
  for (const id of allIds) {
    assert.equal(tAfter.isAlive(id), false, 'node ' + id + ' removed after dispose');
  }

  // Pressing after dispose must be a no-op.
  vm.runInContext(`__lume_dispatchPress(${slots[3].id});`, s.ctx);
  assert.deepEqual(Array.from(s.ctx._hits), [2], 'post-dispose press must not invoke onRate');

  // Second dispose must be idempotent (no new remove messages, no throw).
  const msgCountAfterFirst = s.messages.length;
  assert.ok(msgCountAfterFirst > msgCountBeforeDispose);
  vm.runInContext('lume.ui.shell.dispose(_r);', s.ctx);
  assert.equal(s.messages.length, msgCountAfterFirst, 'second dispose is idempotent');
});

// 15. Consumer demo examples/rating_demo/app.js smoke: CYCLE, interactive RATED k/5, SIZE 20/32, TONE.
check('15 rating_demo cycles PRODUCT/SERVICE/SCORE, rates interactively, toggles SIZE 20/32 and TONE', () => {
  const demoSrc = fs.readFileSync('examples/rating_demo/app.js', 'utf8')
    .replace(/^import\s+['"][^'"]+['"];\s*/m, '');
  const s = boot(demoSrc, { screen: { w: 480, h: 480 } });
  assert.equal(s.ctx._err, undefined, 'demo boot error: ' + s.ctx._err);
  assert.ok(s.ctx.ratingDemo, 'ratingDemo handle exported');

  // Initial scene: PRODUCT (5 stars, 4.5, read-only, size 20, accent).
  assert.equal(s.ctx.ratingDemo.sceneIdx(), 0);
  assert.equal(s.ctx.ratingDemo.starSize(), 20);
  assert.equal(s.ctx.ratingDemo.toneIdx(), 0);
  assert.ok(s.ctx.ratingDemo.statusLine().includes('PRODUCT'));
  let t = buildTree(s.messages);
  let curId = s.ctx.ratingDemo.getCurrentId();
  let slots = directChildren(t, curId);
  assert.equal(slots.length, 5);
  assert.equal(t.nodes.get(curId).attrs[ATTR_WIDTH], 5 * 20 + 4 * 5);
  assert.equal(slots.some(sl => t.pressSet.has(sl.id)), false, 'PRODUCT is read-only');

  // SIZE button toggles 20 -> 32 and recalculates layout width/x.
  vm.runInContext('__lume_dispatchPress(ratingDemo.sizeBtn);', s.ctx);
  assert.equal(s.ctx.ratingDemo.starSize(), 32);
  t = buildTree(s.messages);
  curId = s.ctx.ratingDemo.getCurrentId();
  slots = directChildren(t, curId);
  assert.equal(t.nodes.get(curId).attrs[ATTR_WIDTH], 5 * 32 + 4 * 8);
  assert.equal(slots[1].attrs[ATTR_X], 32 + 8);

  // Toggle SIZE back to 20.
  vm.runInContext('__lume_dispatchPress(ratingDemo.sizeBtn);', s.ctx);
  assert.equal(s.ctx.ratingDemo.starSize(), 20);

  // TONE button cycles accent -> success -> danger -> accent.
  vm.runInContext('__lume_dispatchPress(ratingDemo.toneBtn);', s.ctx);
  assert.equal(s.ctx.ratingDemo.toneIdx(), 1);
  assert.ok(s.ctx.ratingDemo.statusLine().includes('SUCCESS'));
  vm.runInContext('__lume_dispatchPress(ratingDemo.toneBtn);', s.ctx);
  assert.equal(s.ctx.ratingDemo.toneIdx(), 2);
  assert.ok(s.ctx.ratingDemo.statusLine().includes('DANGER'));
  t = buildTree(s.messages);
  assert.equal(starTexts(t, s.ctx.ratingDemo.getCurrentId())[0].attrs[ATTR_TEXT_COLOR], DANGER);
  vm.runInContext('__lume_dispatchPress(ratingDemo.toneBtn);', s.ctx);
  assert.equal(s.ctx.ratingDemo.toneIdx(), 0);

  // CYCLE -> SERVICE (interactive, tapping star 4 shows RATED 4/5).
  vm.runInContext('__lume_dispatchPress(ratingDemo.cycleBtn);', s.ctx);
  assert.equal(s.ctx.ratingDemo.sceneIdx(), 1);
  t = buildTree(s.messages);
  curId = s.ctx.ratingDemo.getCurrentId();
  slots = directChildren(t, curId);
  assert.equal(slots.length, 5);
  assert.equal(t.pressSet.has(slots[3].id), true, 'SERVICE star 4 is pressable');
  vm.runInContext(`__lume_dispatchPress(${slots[3].id});`, s.ctx);
  assert.equal(s.ctx.ratingDemo.serviceValue(), 4);
  assert.equal(s.ctx.ratingDemo.readoutText(), 'RATED 4/5');
  assert.ok(s.ctx.ratingDemo.statusLine().includes('RATED 4/5'));

  // CYCLE -> SCORE (10 stars, max 10, size 20).
  vm.runInContext('__lume_dispatchPress(ratingDemo.cycleBtn);', s.ctx);
  assert.equal(s.ctx.ratingDemo.sceneIdx(), 2);
  t = buildTree(s.messages);
  curId = s.ctx.ratingDemo.getCurrentId();
  slots = directChildren(t, curId);
  assert.equal(slots.length, 10);
  assert.equal(t.nodes.get(curId).attrs[ATTR_WIDTH], 10 * 20 + 9 * 5);
  assert.equal(slots[9].attrs[ATTR_X], 9 * 25);

  // CYCLE wraps back to PRODUCT.
  vm.runInContext('__lume_dispatchPress(ratingDemo.cycleBtn);', s.ctx);
  assert.equal(s.ctx.ratingDemo.sceneIdx(), 0);
});

// 16. Consumer demo fallback when shell.Rating is absent.
check('16 rating_demo renders and logs rating n/a when shell.Rating is absent', () => {
  const demoSrc = fs.readFileSync('examples/rating_demo/app.js', 'utf8')
    .replace(/^\s*import\s+['"][^'"]+['"];\s*$/gm, '');
  const s = boot(
    'globalThis._logs = []; lume.log = function (m) { _logs.push(String(m)); };\n' +
    'delete lume.ui.shell.Rating;\n' +
    demoSrc,
    { screen: { w: 480, h: 480 } }
  );
  assert.equal(s.ctx._err, undefined, 'fallback error: ' + s.ctx._err);
  assert.ok(Array.from(s.ctx._logs).includes('rating n/a'), 'logged rating n/a');
  assert.equal(s.ctx.ratingDemo.statusLine(), 'rating n/a');
  const t = buildTree(s.messages);
  const allTexts = Array.from(t.nodes.values())
    .filter(n => n.kind === NODE_TEXT)
    .map(n => n.attrs[ATTR_TEXT]);
  assert.ok(allTexts.includes('rating n/a'), 'rendered rating n/a text');
});

console.log('PASS r370_rating ' + cases + '/' + cases + ' cases');
