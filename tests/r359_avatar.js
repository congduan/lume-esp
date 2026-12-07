/* r359 host harness for lume.ui.shell.Avatar:
 * pure View/Text (+ optional Image) avatar component (zero Canvas, zero timers,
 * zero firmware/prelude changes, single existing onPause teardown line).
 * Covers export & defaults, size presets (sm/md/lg) & fontSize bands {14,20,32},
 * numeric size clamping (24..96), circle & rounded shapes (including odd px),
 * initials truncation/uppercasing, label word-initial derivation, src Image
 * precedence spy & ArrayBuffer readBinary forwarding, src failure fallback,
 * deterministic theme-tinted background, explicit #RRGGBB color & contrast ink,
 * single root-owned theme effect live repaint, all 4 status dot colors & min
 * 8px bottom-right absolute placement, omitted/invalid status zero-node rule,
 * shell.dispose(root) cleanup & idempotency, single onPause teardown, malformed
 * input resilience, parent + p.style priority, and avatar_demo consumer smoke.
 * Standalone CommonJS, no node --test.
 *
 *   node tests/r359_avatar.js
 *
 * Host logic and node-tree assertions only -- on-device AMOLED visuals, LVGL
 * circular image clipping and CO5300 contrast stay deferred to board bring-up. */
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
const ATTR_BORDER_WIDTH = 13;
const ATTR_BORDER_COLOR = 14;
const ATTR_OPACITY = 15;
const ATTR_X = 18;
const ATTR_Y = 19;
const ATTR_IGNORE_LAYOUT = 23;
const ATTR_TEXT_FONT = 55;
const ATTR_TEXT_COLOR = 58;

let cases = 0;
function check(name, fn) {
  fn();
  cases++;
  console.log('PASS r359_avatar ' + name);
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

// 1. Export, View root, pure View/Text (0 Canvas, 0 timers, 0 extra onPause), default md 48px circle, empty = 0 children.
check('1 exports shell.Avatar with View root, default md 48px circle, 0 Canvas, 0 timers and 0 extra onPause', () => {
  const s = boot(`
    var origOnPause = lume.app.onPause;
    var origSetInterval = lume.system.setInterval;
    var origSetTimeout = lume.system.setTimeout;
    globalThis._pauseAdds = 0;
    globalThis._timers = 0;
    lume.app.onPause = function (cb) { _pauseAdds++; return origOnPause(cb); };
    lume.system.setInterval = function () { _timers++; return origSetInterval.apply(this, arguments); };
    lume.system.setTimeout = function () { _timers++; return origSetTimeout.apply(this, arguments); };
    globalThis._fnType = typeof lume.ui.shell.Avatar;
    globalThis._a = lume.ui.shell.Avatar();
  `);
  assert.equal(s.ctx._fnType, 'function');
  assert.equal(s.ctx._pauseAdds, 0, 'Avatar must not register extra onPause hooks');
  assert.equal(s.ctx._timers, 0, 'Avatar must not allocate timers');
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._a);
  assert.ok(root, 'root node created');
  assert.equal(root.kind, NODE_VIEW);
  assert.equal(root.attrs[ATTR_WIDTH], 48);
  assert.equal(root.attrs[ATTR_HEIGHT], 48);
  assert.equal(root.attrs[ATTR_RADIUS], 24);
  assert.equal(root.children.length, 0, 'empty avatar has no text or dot children');
  assert.equal(t.live.filter(n => n.kind === NODE_CANVAS).length, 0);
});

// 2. Size presets sm/md/lg -> 32/48/72 px and fontSize strictly in {14, 20, 32}.
check('2 size presets sm/md/lg map to 32/48/72 px and font sizes 14/20/32', () => {
  const s = boot(`
    globalThis._sm = lume.ui.shell.Avatar({ initials: 'SM', size: 'sm' });
    globalThis._md = lume.ui.shell.Avatar({ initials: 'MD', size: 'md' });
    globalThis._lg = lume.ui.shell.Avatar({ initials: 'LG', size: 'lg' });
  `);
  const t = buildTree(s.messages);
  const expected = [
    ['_sm', 32, 16, 14, 'SM'],
    ['_md', 48, 24, 20, 'MD'],
    ['_lg', 72, 36, 32, 'LG'],
  ];
  for (const [key, px, rad, font, txt] of expected) {
    const root = t.nodes.get(s.ctx[key]);
    assert.equal(root.attrs[ATTR_WIDTH], px, key + ' width');
    assert.equal(root.attrs[ATTR_HEIGHT], px, key + ' height');
    assert.equal(root.attrs[ATTR_RADIUS], rad, key + ' radius');
    assert.equal(root.children.length, 1);
    const child = t.nodes.get(root.children[0]);
    assert.equal(child.kind, NODE_TEXT);
    assert.equal(child.attrs[ATTR_TEXT], txt);
    assert.equal(child.attrs[ATTR_TEXT_FONT], font, key + ' fontSize');
  }
});

// 3. Explicit numeric sizes clamp to 24..96; non-positive / non-finite degrade to 48; fontSize stays in {14, 20, 32}.
check('3 numeric sizes clamp to 24..96 and bad numbers degrade to 48 with {14,20,32} font scale', () => {
  const s = boot(`
    globalThis._low  = lume.ui.shell.Avatar({ initials: 'A', size: 10 });
    globalThis._min  = lume.ui.shell.Avatar({ initials: 'B', size: 24 });
    globalThis._mid  = lume.ui.shell.Avatar({ initials: 'C', size: 55 });
    globalThis._max  = lume.ui.shell.Avatar({ initials: 'D', size: 96 });
    globalThis._high = lume.ui.shell.Avatar({ initials: 'E', size: 240 });
    globalThis._zero = lume.ui.shell.Avatar({ initials: 'F', size: 0 });
    globalThis._neg  = lume.ui.shell.Avatar({ initials: 'G', size: -12 });
    globalThis._nan  = lume.ui.shell.Avatar({ initials: 'H', size: NaN });
    globalThis._inf  = lume.ui.shell.Avatar({ initials: 'I', size: Infinity });
  `);
  const t = buildTree(s.messages);
  const casesMap = [
    ['_low', 24, 14],
    ['_min', 24, 14],
    ['_mid', 55, 20],
    ['_max', 96, 32],
    ['_high', 96, 32],
    ['_zero', 48, 20],
    ['_neg', 48, 20],
    ['_nan', 48, 20],
    ['_inf', 48, 20],
  ];
  for (const [key, px, font] of casesMap) {
    const root = t.nodes.get(s.ctx[key]);
    assert.equal(root.attrs[ATTR_WIDTH], px, key + ' clamped width');
    assert.equal(root.attrs[ATTR_HEIGHT], px, key + ' clamped height');
    const txt = t.nodes.get(root.children[0]);
    assert.equal(txt.attrs[ATTR_TEXT_FONT], font, key + ' fontSize');
    assert.ok([14, 20, 32].includes(txt.attrs[ATTR_TEXT_FONT]));
  }
});

// 4. Shapes: circle (floor(size/2), including odd numeric size) vs rounded (round(size * 0.28)).
check('4 circle and rounded shapes compute integer borderRadius cleanly', () => {
  const s = boot(`
    globalThis._cOdd = lume.ui.shell.Avatar({ size: 33, shape: 'circle' });
    globalThis._rSm  = lume.ui.shell.Avatar({ size: 'sm', shape: 'rounded' });
    globalThis._rMd  = lume.ui.shell.Avatar({ size: 'md', shape: 'rounded' });
    globalThis._rLg  = lume.ui.shell.Avatar({ size: 'lg', shape: 'rounded' });
  `);
  const t = buildTree(s.messages);
  assert.equal(t.nodes.get(s.ctx._cOdd).attrs[ATTR_RADIUS], 16);
  assert.equal(t.nodes.get(s.ctx._rSm).attrs[ATTR_RADIUS], Math.round(32 * 0.28));
  assert.equal(t.nodes.get(s.ctx._rMd).attrs[ATTR_RADIUS], Math.round(48 * 0.28));
  assert.equal(t.nodes.get(s.ctx._rLg).attrs[ATTR_RADIUS], Math.round(72 * 0.28));
});

// 5. Initials truncation to 2 chars and uppercasing; empty/whitespace initials ignored.
check('5 initials truncate to 2 uppercase chars and empty whitespace falls through', () => {
  const s = boot(`
    globalThis._a = lume.ui.shell.Avatar({ initials: 'ab' });
    globalThis._b = lume.ui.shell.Avatar({ initials: 'wxyz' });
    globalThis._c = lume.ui.shell.Avatar({ initials: '  q  ' });
    globalThis._d = lume.ui.shell.Avatar({ initials: '   ' });
  `);
  const t = buildTree(s.messages);
  assert.equal(t.nodes.get(t.nodes.get(s.ctx._a).children[0]).attrs[ATTR_TEXT], 'AB');
  assert.equal(t.nodes.get(t.nodes.get(s.ctx._b).children[0]).attrs[ATTR_TEXT], 'WX');
  assert.equal(t.nodes.get(t.nodes.get(s.ctx._c).children[0]).attrs[ATTR_TEXT], 'Q');
  assert.equal(t.nodes.get(s.ctx._d).children.length, 0);
});

// 6. Label word-initial derivation (first letter, max 2) and initials > label precedence.
check('6 label derives word initials (max 2) and explicit initials overrides label', () => {
  const s = boot(`
    globalThis._l1 = lume.ui.shell.Avatar({ label: 'Ada Lovelace' });
    globalThis._l2 = lume.ui.shell.Avatar({ label: 'Alan Mathison Turing' });
    globalThis._l3 = lume.ui.shell.Avatar({ label: 'plato' });
    globalThis._l4 = lume.ui.shell.Avatar({ label: '  grace   hopper  ' });
    globalThis._p  = lume.ui.shell.Avatar({ initials: 'zk', label: 'Ada Lovelace' });
    globalThis._fb = lume.ui.shell.Avatar({ initials: '  ', label: 'Linus Torvalds' });
  `);
  const t = buildTree(s.messages);
  assert.equal(t.nodes.get(t.nodes.get(s.ctx._l1).children[0]).attrs[ATTR_TEXT], 'AL');
  assert.equal(t.nodes.get(t.nodes.get(s.ctx._l2).children[0]).attrs[ATTR_TEXT], 'AM');
  assert.equal(t.nodes.get(t.nodes.get(s.ctx._l3).children[0]).attrs[ATTR_TEXT], 'P');
  assert.equal(t.nodes.get(t.nodes.get(s.ctx._l4).children[0]).attrs[ATTR_TEXT], 'GH');
  assert.equal(t.nodes.get(t.nodes.get(s.ctx._p).children[0]).attrs[ATTR_TEXT], 'ZK');
  assert.equal(t.nodes.get(t.nodes.get(s.ctx._fb).children[0]).attrs[ATTR_TEXT], 'LT');
});

// 7. src takes precedence over initials/label via Image spy + storage readBinary forwarding.
check('7 src takes precedence over initials/label via Image spy and forwards storage ArrayBuffer', () => {
  const s = boot(`
    globalThis._imgCalls = [];
    globalThis.Image = function (p) {
      _imgCalls.push(p);
      return View({ style: { width: p.style.width, height: p.style.height, borderRadius: p.style.borderRadius, padding: 0, gap: 0, scroll: 'none' } }, []);
    };
    globalThis._a1 = lume.ui.shell.Avatar({ src: '/sd/user.png', initials: 'AB', label: 'Ada Lovelace', size: 'lg', shape: 'rounded' });
    var buf = new ArrayBuffer(16);
    lume.storage = lume.storage || {};
    lume.storage.Sd = { readBinary: function (path) { return path === '/sd/bin.png' ? buf : -2; } };
    globalThis._a2 = lume.ui.shell.Avatar({ src: '/sd/bin.png', initials: 'CD', size: 'md' });
    globalThis._isBuf = (_imgCalls[1].src === buf);
  `);
  assert.equal(s.ctx._imgCalls.length, 2);
  assert.equal(s.ctx._imgCalls[0].src, '/sd/user.png');
  assert.equal(s.ctx._imgCalls[0].style.width, 72);
  assert.equal(s.ctx._imgCalls[0].style.height, 72);
  assert.equal(s.ctx._imgCalls[0].style.borderRadius, Math.round(72 * 0.28));
  assert.equal(s.ctx._isBuf, true, 'Sd.readBinary ArrayBuffer forwarded to Image');
  const t = buildTree(s.messages);
  const r1 = t.nodes.get(s.ctx._a1);
  assert.equal(r1.children.length, 1);
  assert.equal(t.nodes.get(r1.children[0]).kind, NODE_VIEW, 'spy image child mounted, no Text fallback');
  assert.equal(t.descendants(s.ctx._a1).filter(id => t.nodes.get(id).kind === NODE_TEXT).length, 0);
});

// 8. src failure falls back cleanly to initials without throwing; empty src skips Image.
check('8 failed Image call falls back to initials and empty src never invokes Image', () => {
  const s = boot(`
    globalThis._calls = 0;
    globalThis.Image = function () { _calls++; return -2; };
    globalThis._fail = lume.ui.shell.Avatar({ src: '/missing.png', initials: 'FB' });
    globalThis._empty = lume.ui.shell.Avatar({ src: '', initials: 'EM' });
    globalThis._ws = lume.ui.shell.Avatar({ src: '   ', label: 'Space Only' });
    globalThis.Image = function () { _calls++; throw new Error('boom'); };
    globalThis._boom = lume.ui.shell.Avatar({ src: '/throw.png', initials: 'OK' });
  `);
  assert.equal(s.ctx._calls, 2, 'only non-empty src invokes Image');
  const t = buildTree(s.messages);
  assert.equal(t.nodes.get(t.nodes.get(s.ctx._fail).children[0]).attrs[ATTR_TEXT], 'FB');
  assert.equal(t.nodes.get(t.nodes.get(s.ctx._empty).children[0]).attrs[ATTR_TEXT], 'EM');
  assert.equal(t.nodes.get(t.nodes.get(s.ctx._ws).children[0]).attrs[ATTR_TEXT], 'SO');
  assert.equal(t.nodes.get(t.nodes.get(s.ctx._boom).children[0]).attrs[ATTR_TEXT], 'OK');
});

// 9. Deterministic theme-tinted background color: identical input -> identical color; distinct inputs spread across palette.
check('9 deterministic background color matches across repeated calls and varies across inputs', () => {
  const s = boot(`
    globalThis._a1 = lume.ui.shell.Avatar({ initials: 'AB' });
    globalThis._a2 = lume.ui.shell.Avatar({ initials: 'AB' });
    globalThis._a3 = lume.ui.shell.Avatar({ initials: 'ab' });
    globalThis._l1 = lume.ui.shell.Avatar({ label: 'Ada Lovelace' });
    globalThis._l2 = lume.ui.shell.Avatar({ label: 'Ada Lovelace' });
    globalThis._v0 = lume.ui.shell.Avatar({ initials: 'CD' });
    globalThis._v1 = lume.ui.shell.Avatar({ initials: 'AB' });
    globalThis._v2 = lume.ui.shell.Avatar({ initials: 'XY' });
    globalThis._v3 = lume.ui.shell.Avatar({ initials: 'GH' });
    globalThis._v4 = lume.ui.shell.Avatar({ initials: 'EF' });
  `);
  const t = buildTree(s.messages);
  const bg = key => t.nodes.get(s.ctx[key]).attrs[ATTR_BG_COLOR];
  assert.equal(bg('_a1'), bg('_a2'), 'same initials yield same bg');
  assert.equal(bg('_a1'), bg('_a3'), 'case-insensitive initials yield same bg');
  assert.equal(bg('_l1'), bg('_l2'), 'same label yields same bg');
  const distinct = new Set([bg('_v0'), bg('_v1'), bg('_v2'), bg('_v3'), bg('_v4')]);
  assert.equal(distinct.size, 5, 'all 5 theme-tinted palette buckets are distinct');
});

// 10. Explicit #RRGGBB color override + contrast ink; malformed color degrades safely.
check('10 explicit color override applies directly with contrast ink and bad color degrades safely', () => {
  const s = boot(`
    globalThis._dark  = lume.ui.shell.Avatar({ initials: 'DK', color: '#223344' });
    globalThis._light = lume.ui.shell.Avatar({ initials: 'LT', color: '#F0F4F8' });
    globalThis._bad   = lume.ui.shell.Avatar({ initials: 'BD', color: 'not-hex' });
  `);
  const t = buildTree(s.messages);
  const darkRoot = t.nodes.get(s.ctx._dark);
  const lightRoot = t.nodes.get(s.ctx._light);
  const badRoot = t.nodes.get(s.ctx._bad);
  assert.equal(darkRoot.attrs[ATTR_BG_COLOR], hexVal('#223344'));
  assert.equal(t.nodes.get(darkRoot.children[0]).attrs[ATTR_TEXT_COLOR], hexVal('#F2F7FB'));
  assert.equal(lightRoot.attrs[ATTR_BG_COLOR], hexVal('#F0F4F8'));
  assert.equal(t.nodes.get(lightRoot.children[0]).attrs[ATTR_TEXT_COLOR], hexVal('#07111D'));
  assert.equal(typeof badRoot.attrs[ATTR_BG_COLOR], 'number');
});

// 11. Live theme repaint via single root-owned effect; explicit color & style.background are preserved.
check('11 single root-owned effect repaints bg/text/dot on lume.theme.set while preserving explicit color', () => {
  const s = boot(`
    globalThis._auto = lume.ui.shell.Avatar({ initials: 'AB', status: 'online' });
    globalThis._fixed = lume.ui.shell.Avatar({ initials: 'FX', color: '#334455', status: 'busy' });
    globalThis._effCount = (__ownedEffects[_auto] || []).length;
  `);
  assert.equal(s.ctx._effCount, 1, 'exactly one root-owned theme effect');
  const before = buildTree(s.messages);
  const autoBgBefore = before.nodes.get(s.ctx._auto).attrs[ATTR_BG_COLOR];
  const autoDotId = before.nodes.get(s.ctx._auto).children[1];
  const autoDotBefore = before.nodes.get(autoDotId).attrs[ATTR_BG_COLOR];

  const mark = s.messages.length;
  vm.runInContext(`
    lume.theme.set({
      colors: {
        bg: '#140E1A', primary: '#140E1A', surface: '#241B30', surfaceAlt: '#332744',
        text: '#FAF5FF', textDim: '#BFAFD1', accent: '#F59E0B', danger: '#F43F5E',
        success: '#22C55E'
      },
      radius: 12, spacing: 12, fontScale: 1
    });
  `, s.ctx);

  const after = buildTree(s.messages);
  const autoBgAfter = after.nodes.get(s.ctx._auto).attrs[ATTR_BG_COLOR];
  const autoTxtAfter = after.nodes.get(after.nodes.get(s.ctx._auto).children[0]).attrs[ATTR_TEXT_COLOR];
  const autoDotAfter = after.nodes.get(autoDotId).attrs[ATTR_BG_COLOR];
  const autoRingAfter = after.nodes.get(autoDotId).attrs[ATTR_BORDER_COLOR];
  const fixedBgAfter = after.nodes.get(s.ctx._fixed).attrs[ATTR_BG_COLOR];

  assert.notEqual(autoBgAfter, autoBgBefore, 'theme bg repainted');
  assert.equal(autoTxtAfter, hexVal('#FAF5FF'), 'text color repainted to new theme text');
  assert.notEqual(autoDotAfter, autoDotBefore, 'online dot repainted');
  assert.equal(autoDotAfter, hexVal('#22C55E'), 'online dot matches new theme success');
  assert.equal(autoRingAfter, hexVal('#140E1A'), 'dot border ring matches new theme bg');
  assert.equal(fixedBgAfter, hexVal('#334455'), 'explicit color preserved across theme change');
  const fixedBgWrites = s.messages.slice(mark).filter(m => m[0] === 'attr' && m[1] === s.ctx._fixed && m[2] === ATTR_BG_COLOR);
  assert.equal(fixedBgWrites.length, 0, 'explicit color root received zero bg writes');
});

// 12. Status dot colors (online/busy/away/offline), bottom-right absolute offset, and min 8px floor.
check('12 status dot renders all 4 status colors at bottom-right with 8px minimum size', () => {
  const s = boot(`
    globalThis._on  = lume.ui.shell.Avatar({ initials: 'ON', size: 'md', status: 'online' });
    globalThis._bs  = lume.ui.shell.Avatar({ initials: 'BS', size: 'md', status: 'busy' });
    globalThis._aw  = lume.ui.shell.Avatar({ initials: 'AW', size: 'md', status: 'away' });
    globalThis._off = lume.ui.shell.Avatar({ initials: 'OF', size: 'md', status: 'offline' });
    globalThis._min = lume.ui.shell.Avatar({ initials: 'MN', size: 24, status: 'online' });
    globalThis._lg  = lume.ui.shell.Avatar({ initials: 'LG', size: 'lg', status: 'busy' });
  `);
  const t = buildTree(s.messages);
  const expectedColors = [
    ['_on',  '#40D8B0'],
    ['_bs',  '#FF6B79'],
    ['_aw',  '#40D8B0'],
    ['_off', '#9EB3C6'],
  ];
  const mdDot = Math.max(8, Math.round(48 * 0.28)); // 13
  for (const [key, hex] of expectedColors) {
    const root = t.nodes.get(s.ctx[key]);
    assert.equal(root.children.length, 2, key + ' has text + dot');
    const dot = t.nodes.get(root.children[1]);
    assert.equal(dot.kind, NODE_VIEW);
    assert.equal(dot.attrs[ATTR_IGNORE_LAYOUT], 1, key + ' absolute position');
    assert.equal(dot.attrs[ATTR_WIDTH], mdDot);
    assert.equal(dot.attrs[ATTR_HEIGHT], mdDot);
    assert.equal(dot.attrs[ATTR_X], 48 - mdDot);
    assert.equal(dot.attrs[ATTR_Y], 48 - mdDot);
    assert.equal(dot.attrs[ATTR_RADIUS], Math.floor(mdDot / 2));
    assert.equal(dot.attrs[ATTR_BORDER_WIDTH], 2);
    assert.equal(dot.attrs[ATTR_BG_COLOR], hexVal(hex), key + ' dot color');
  }
  const minDot = t.nodes.get(t.nodes.get(s.ctx._min).children[1]);
  assert.equal(minDot.attrs[ATTR_WIDTH], 8, 'min 8px dot at size 24');
  assert.equal(minDot.attrs[ATTR_HEIGHT], 8);
  assert.equal(minDot.attrs[ATTR_X], 24 - 8);
  assert.equal(minDot.attrs[ATTR_Y], 24 - 8);

  const lgDotSize = Math.max(8, Math.round(72 * 0.28)); // 20
  const lgDot = t.nodes.get(t.nodes.get(s.ctx._lg).children[1]);
  assert.equal(lgDot.attrs[ATTR_WIDTH], lgDotSize);
  assert.equal(lgDot.attrs[ATTR_X], 72 - lgDotSize);
  assert.equal(lgDot.attrs[ATTR_Y], 72 - lgDotSize);
});

// 13. Omitted or invalid status produces ZERO dot nodes.
check('13 omitted or invalid status creates no dot child node', () => {
  const s = boot(`
    globalThis._none = lume.ui.shell.Avatar({ initials: 'NO' });
    globalThis._bad  = lume.ui.shell.Avatar({ initials: 'BD', status: 'invisible' });
    globalThis._num  = lume.ui.shell.Avatar({ initials: 'NM', status: 123 });
  `);
  const t = buildTree(s.messages);
  assert.equal(t.nodes.get(s.ctx._none).children.length, 1);
  assert.equal(t.nodes.get(s.ctx._bad).children.length, 1);
  assert.equal(t.nodes.get(s.ctx._num).children.length, 1);
});

// 14. shell.dispose(root) cleans owned effect + removes subtree and is idempotent.
check('14 shell.dispose(root) removes subtree, tears down theme effect and is idempotent', () => {
  const s = boot(`
    globalThis._a = lume.ui.shell.Avatar({ initials: 'DP', status: 'online' });
  `);
  const before = buildTree(s.messages);
  const kids = before.descendants(s.ctx._a);
  const trackedIds = new Set([s.ctx._a, ...kids]);

  vm.runInContext(`
    lume.ui.shell.dispose(_a);
    lume.ui.shell.dispose(_a);
  `, s.ctx);

  const afterDispose = buildTree(s.messages);
  assert.equal(afterDispose.isAlive(s.ctx._a), false, 'root removed');
  for (const cid of kids) assert.equal(afterDispose.isAlive(cid), false, 'child removed');

  const mark = s.messages.length;
  vm.runInContext(`
    lume.theme.set({
      colors: {
        bg: '#000000', primary: '#000000', surface: '#111111', surfaceAlt: '#222222',
        text: '#FFFFFF', textDim: '#AAAAAA', accent: '#00FF00', danger: '#FF0000',
        success: '#00FF88'
      },
      radius: 12, spacing: 12, fontScale: 1
    });
  `, s.ctx);
  const leakedWrites = s.messages.slice(mark).filter(m => m[0] === 'attr' && trackedIds.has(m[1]));
  assert.equal(leakedWrites.length, 0, 'disposed avatar emits zero setAttr on theme change');
});

// 15. Existing single lume.app.onPause line disposes live avatars cleanly.
check('15 existing single lume.app.onPause disposes all live avatars and stops theme updates', () => {
  const pauseLines = shell.split('\n').filter(l => /lume\.app\.onPause\s*\(/.test(l));
  // Verify Avatar was added to the single top-level onPause teardown line, not a new subscription.
  const avatarPauseLines = pauseLines.filter(l => l.includes('disposeAvatar'));
  assert.equal(avatarPauseLines.length, 1, 'disposeAvatar wired into existing single onPause line');
  assert.ok(avatarPauseLines[0].includes('disposeSkeleton'), 'shares the single shell onPause line with Skeleton/Tooltip/Toast');

  const s = boot(`
    globalThis._a1 = lume.ui.shell.Avatar({ initials: 'P1', status: 'online' });
    globalThis._a2 = lume.ui.shell.Avatar({ initials: 'P2', status: 'away' });
  `);
  const before = buildTree(s.messages);
  const tracked = new Set([s.ctx._a1, s.ctx._a2, ...before.descendants(s.ctx._a1), ...before.descendants(s.ctx._a2)]);

  vm.runInContext('__lume_pause();', s.ctx);

  const afterPause = buildTree(s.messages);
  assert.equal(afterPause.isAlive(s.ctx._a1), false, 'a1 removed on pause');
  assert.equal(afterPause.isAlive(s.ctx._a2), false, 'a2 removed on pause');

  const mark = s.messages.length;
  vm.runInContext(`
    lume.theme.set({
      colors: {
        bg: '#0A0A0A', primary: '#0A0A0A', surface: '#1A1A1A', surfaceAlt: '#2A2A2A',
        text: '#EEEEEE', textDim: '#999999', accent: '#123456', danger: '#654321',
        success: '#33AA55'
      },
      radius: 12, spacing: 12, fontScale: 1
    });
    lume.ui.shell.dispose(_a1);
  `, s.ctx);
  const leaked = s.messages.slice(mark).filter(m => m[0] === 'attr' && tracked.has(m[1]));
  assert.equal(leaked.length, 0, 'paused avatars emit zero setAttr on subsequent theme changes');
});

// 16. Malformed props resilience: never throws on any bad input types.
check('16 malformed props degrade to safe defaults without throwing', () => {
  const s = boot(`
    globalThis._ids = [
      lume.ui.shell.Avatar(),
      lume.ui.shell.Avatar(null),
      lume.ui.shell.Avatar([]),
      lume.ui.shell.Avatar(42),
      lume.ui.shell.Avatar({ size: 'xxl', shape: 'star', status: {}, color: 999, initials: 12345, label: false, src: 0 }),
      lume.ui.shell.Avatar({ size: NaN, initials: null, label: undefined, style: 'bad' }),
      lume.ui.shell.Avatar({ size: -999, initials: {}, label: [], style: [1, 2] })
    ];
  `);
  const t = buildTree(s.messages);
  assert.equal(s.ctx._ids.length, 7);
  for (const id of s.ctx._ids) {
    const n = t.nodes.get(id);
    assert.ok(n && n.kind === NODE_VIEW);
    assert.equal(n.attrs[ATTR_WIDTH], 48);
    assert.equal(n.attrs[ATTR_HEIGHT], 48);
    assert.equal(n.attrs[ATTR_RADIUS], 24);
  }
});

// 17. parent mounting and p.style highest-priority override.
check('17 parent mounting and p.style override take highest priority', () => {
  const s = boot(`
    globalThis._box = View({ style: { width: 200, height: 100, padding: 0, gap: 0, scroll: 'none' } }, []);
    globalThis._a = lume.ui.shell.Avatar({
      parent: _box,
      initials: 'ST',
      size: 'md',
      style: { x: 14, y: 22, background: '#112233', opacity: 0.8 }
    });
  `);
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._a);
  assert.equal(root.parent, s.ctx._box);
  assert.equal(root.attrs[ATTR_X], 14);
  assert.equal(root.attrs[ATTR_Y], 22);
  assert.equal(root.attrs[ATTR_BG_COLOR], hexVal('#112233'));
  assert.equal(root.attrs[ATTR_OPACITY], Math.round(0.8 * 255));

  const mark = s.messages.length;
  vm.runInContext(`
    lume.theme.set({
      colors: {
        bg: '#140E1A', primary: '#140E1A', surface: '#241B30', surfaceAlt: '#332744',
        text: '#FAF5FF', textDim: '#BFAFD1', accent: '#F59E0B', danger: '#F43F5E',
        success: '#22C55E'
      },
      radius: 12, spacing: 12, fontScale: 1
    });
  `, s.ctx);
  const bgWrites = s.messages.slice(mark).filter(m => m[0] === 'attr' && m[1] === s.ctx._a && m[2] === ATTR_BG_COLOR);
  assert.equal(bgWrites.length, 0, 'style.background override preserved across theme updates');
});

// 18. Consumer app examples/avatar_demo/app.js smoke, CYCLE STATUS, ROTATE, TOGGLE THEME & 'avatar n/a' fallback.
check('18 avatar_demo sizes/status/label/rounded, CYCLE STATUS, ROTATE, TOGGLE THEME and avatar n/a fallback', () => {
  const demoSrc = fs.readFileSync('examples/avatar_demo/app.js', 'utf8');
  for (let i = 0; i < demoSrc.length; i++) {
    assert.ok(demoSrc.charCodeAt(i) < 128, 'non-ASCII char in avatar_demo at index ' + i);
  }
  const body = demoSrc.replace(/^\s*import\s+['"][^'"]+['"];\s*\n/, '');
  const s = boot(body);
  let tree = buildTree(s.messages);

  assert.equal(tree.live.filter(n => n.kind === NODE_CANVAS).length, 0, '0 Canvas in avatar_demo');
  for (const n of tree.live) {
    if (n.kind === NODE_TEXT && n.attrs[ATTR_TEXT_FONT] !== undefined) {
      assert.ok([14, 20, 32].includes(n.attrs[ATTR_TEXT_FONT]), 'fontSize must be 14/20/32');
    }
  }

  const ids0 = vm.runInContext('avatarDemo.getAvatarIds()', s.ctx);
  assert.equal(ids0.length, 5, '5 avatars mounted (sm, md+status, lg+status, label+status, rounded)');
  assert.equal(tree.nodes.get(ids0[0]).attrs[ATTR_WIDTH], 32);
  assert.equal(tree.nodes.get(ids0[1]).attrs[ATTR_WIDTH], 48);
  assert.equal(tree.nodes.get(ids0[2]).attrs[ATTR_WIDTH], 72);
  assert.equal(tree.nodes.get(tree.nodes.get(ids0[3]).children[0]).attrs[ATTR_TEXT], 'AL', 'label Ada Lovelace -> AL');
  assert.equal(tree.nodes.get(ids0[4]).attrs[ATTR_RADIUS], Math.round(32 * 0.28), 'rounded avatar radius');

  // Press CYCLE STATUS: online -> offline.
  const cycleBtn = vm.runInContext('avatarDemo.cycleStatusBtn', s.ctx);
  vm.runInContext('__lume_dispatchPress(' + cycleBtn + ');', s.ctx);
  assert.equal(vm.runInContext('avatarDemo.statusIdx()', s.ctx), 1);
  const ids1 = vm.runInContext('avatarDemo.getAvatarIds()', s.ctx);
  assert.notEqual(ids1[0], ids0[0], 'CYCLE STATUS disposes and remounts avatars');
  tree = buildTree(s.messages);
  for (const oldId of ids0) assert.equal(tree.isAlive(oldId), false, 'old avatar disposed');
  const mdDotOffline = tree.nodes.get(tree.nodes.get(ids1[1]).children[1]);
  assert.equal(mdDotOffline.attrs[ATTR_BG_COLOR], hexVal('#9EB3C6'), 'offline dot uses textDim');

  // Press ROTATE: switches roster to JK/LM/NP + Grace Hopper (GH).
  const rotateBtn = vm.runInContext('avatarDemo.rotateBtn', s.ctx);
  vm.runInContext('__lume_dispatchPress(' + rotateBtn + ');', s.ctx);
  assert.equal(vm.runInContext('avatarDemo.rosterIdx()', s.ctx), 1);
  const ids2 = vm.runInContext('avatarDemo.getAvatarIds()', s.ctx);
  tree = buildTree(s.messages);
  assert.equal(tree.nodes.get(tree.nodes.get(ids2[0]).children[0]).attrs[ATTR_TEXT], 'JK');
  assert.equal(tree.nodes.get(tree.nodes.get(ids2[3]).children[0]).attrs[ATTR_TEXT], 'GH', 'label Grace Hopper -> GH');

  // Press TOGGLE THEME: OCEAN -> EMBER repaints existing avatars in-place via single effect.
  const bgBeforeTheme = tree.nodes.get(ids2[0]).attrs[ATTR_BG_COLOR];
  const themeBtn = vm.runInContext('avatarDemo.themeBtn', s.ctx);
  vm.runInContext('__lume_dispatchPress(' + themeBtn + ');', s.ctx);
  assert.equal(vm.runInContext('avatarDemo.themeIdx()', s.ctx), 1);
  assert.deepEqual(vm.runInContext('avatarDemo.getAvatarIds()', s.ctx), ids2, 'TOGGLE THEME repaints live without remounting');
  tree = buildTree(s.messages);
  assert.notEqual(tree.nodes.get(ids2[0]).attrs[ATTR_BG_COLOR], bgBeforeTheme, 'avatar bg repainted to EMBER');

  // Fallback when shell.Avatar is absent.
  const fb = runApp(shell + '\ndelete lume.ui.shell.Avatar;\n' + body);
  const fbTree = buildTree(fb.messages);
  const texts = fbTree.live.filter(n => n.kind === NODE_TEXT).map(n => n.attrs[ATTR_TEXT]);
  assert.ok(texts.includes('avatar n/a'), 'missing shell.Avatar renders avatar n/a fallback');
});

console.log('ALL ' + cases + ' r359_avatar checks passed');
