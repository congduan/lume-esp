/* r360 host harness for lume.ui.shell.EmptyState:
 * pure View/Text/Button empty-state placeholder (zero Canvas, zero timers,
 * zero effects, zero extra onPause subscriptions, zero firmware/prelude
 * changes). Covers export & defaults, root flex/padding/width layout, fixed
 * child order (badge -> title -> description -> actions), optional glyph badge
 * & custom badgeSize, optional description, all 4 tones (neutral/info/warning/
 * error) including custom theme warning token & contrast ink, 0..2 action cap
 * & primary/secondary variant defaults/overrides, real __lume_dispatchPress
 * callback invocation, bad/empty actions & malformed props resilience,
 * idempotent shell.dispose(root) cleanup, parent & style overrides, and
 * examples/empty_state_demo/app.js consumer smoke + fallback.
 * Standalone CommonJS, no node --test.
 *
 *   node tests/r360_empty_state.js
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
const NODE_BUTTON = 2;
const NODE_CANVAS = 3;

const ATTR_TEXT = 0;
const ATTR_BG_COLOR = 1;
const ATTR_WIDTH = 2;
const ATTR_HEIGHT = 3;
const ATTR_PARENT = 6;
const ATTR_FLEX_FLOW = 7;
const ATTR_FLEX_MAIN_ALIGN = 8;
const ATTR_FLEX_CROSS_ALIGN = 9;
const ATTR_PADDING = 10;
const ATTR_RADIUS = 12;
const ATTR_BORDER_WIDTH = 13;
const ATTR_WIDTH_PCT = 16;
const ATTR_HEIGHT_PCT = 17;
const ATTR_TEXT_FONT = 55;
const ATTR_TEXT_COLOR = 58;

let cases = 0;
function check(name, fn) {
  fn();
  cases++;
  console.log('PASS r360_empty_state ' + name);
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

// 1. Export, View root, defaults, 0 Canvas, 0 timers, 0 effects, 0 extra onPause.
check('1 exports shell.EmptyState with View root, defaults, 0 Canvas, 0 timers, 0 effects and 0 extra onPause', () => {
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
    globalThis._fnType = typeof lume.ui.shell.EmptyState;
    globalThis._e = lume.ui.shell.EmptyState();
    globalThis._effectsAfter = __allEffects.length;
  `);
  assert.equal(s.ctx._fnType, 'function');
  assert.equal(s.ctx._pauseAdds, 0, 'EmptyState must not register onPause hooks');
  assert.equal(s.ctx._timers, 0, 'EmptyState must not allocate timers');
  assert.equal(s.ctx._effectsAfter, s.ctx._effectsBefore, 'EmptyState must allocate 0 effects');
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._e);
  assert.ok(root, 'root node created');
  assert.equal(root.kind, NODE_VIEW);
  assert.equal(root.attrs[ATTR_FLEX_FLOW], 1, 'flexDirection column');
  assert.equal(root.attrs[ATTR_FLEX_MAIN_ALIGN], 2, 'justifyContent center');
  assert.equal(root.attrs[ATTR_FLEX_CROSS_ALIGN], 2, 'alignItems center');
  assert.equal(root.attrs[ATTR_PADDING], 32, 'default padding 32');
  assert.equal(root.attrs[ATTR_WIDTH_PCT], 100, 'width 100%');
  assert.equal(root.attrs[ATTR_HEIGHT_PCT], 100, 'height 100%');
  assert.equal(root.children.length, 1, 'default renders only title Text');
  const titleNode = t.nodes.get(root.children[0]);
  assert.equal(titleNode.kind, NODE_TEXT);
  assert.equal(titleNode.attrs[ATTR_TEXT], 'Nothing here');
  assert.equal(t.live.filter(n => n.kind === NODE_CANVAS).length, 0);
});

// 2. Custom padding and root layout verification.
check('2 custom padding applies integer metric to centered column root', () => {
  const s = boot(`
    globalThis._e = lume.ui.shell.EmptyState({ title: 'EMPTY', padding: 20 });
  `);
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._e);
  assert.equal(root.attrs[ATTR_PADDING], 20);
  assert.equal(root.attrs[ATTR_FLEX_FLOW], 1);
  assert.equal(root.attrs[ATTR_FLEX_MAIN_ALIGN], 2);
  assert.equal(root.attrs[ATTR_FLEX_CROSS_ALIGN], 2);
  assert.equal(root.attrs[ATTR_WIDTH_PCT], 100);
});

// 3. Fixed child order: glyph badge -> title -> description -> actions.
check('3 child order is strictly badge -> title -> description -> actions', () => {
  const s = boot(`
    globalThis._e = lume.ui.shell.EmptyState({
      glyph: '!',
      title: 'OFFLINE',
      description: 'CHECK WIFI CONNECTION',
      actions: [
        { label: 'RETRY', onPress: function () {} },
        { label: 'SETTINGS', onPress: function () {} }
      ]
    });
  `);
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._e);
  assert.equal(root.children.length, 5);
  const kids = root.children.map(id => t.nodes.get(id));
  assert.equal(kids[0].kind, NODE_VIEW, 'child 0 is glyph badge View');
  assert.equal(kids[1].kind, NODE_TEXT, 'child 1 is title Text');
  assert.equal(kids[1].attrs[ATTR_TEXT], 'OFFLINE');
  assert.equal(kids[2].kind, NODE_TEXT, 'child 2 is description Text');
  assert.equal(kids[2].attrs[ATTR_TEXT], 'CHECK WIFI CONNECTION');
  assert.equal(kids[3].kind, NODE_BUTTON, 'child 3 is primary action Button');
  assert.equal(kids[3].attrs[ATTR_TEXT], 'RETRY');
  assert.equal(kids[4].kind, NODE_BUTTON, 'child 4 is secondary action Button');
  assert.equal(kids[4].attrs[ATTR_TEXT], 'SETTINGS');
});

// 4. Glyph badge present vs omitted (child count decreases by 1 when omitted).
check('4 glyph badge renders 96px circle with scaled font and is omitted when absent', () => {
  const s = boot(`
    globalThis._with = lume.ui.shell.EmptyState({
      glyph: '?',
      title: 'NO RESULTS',
      description: 'TRY ANOTHER QUERY'
    });
    globalThis._without = lume.ui.shell.EmptyState({
      title: 'NO RESULTS',
      description: 'TRY ANOTHER QUERY'
    });
    globalThis._blank = lume.ui.shell.EmptyState({
      glyph: '   ',
      title: 'NO RESULTS',
      description: 'TRY ANOTHER QUERY'
    });
  `);
  const t = buildTree(s.messages);
  const rWith = t.nodes.get(s.ctx._with);
  const rWithout = t.nodes.get(s.ctx._without);
  const rBlank = t.nodes.get(s.ctx._blank);
  assert.equal(rWith.children.length, 3);
  assert.equal(rWithout.children.length, rWith.children.length - 1, 'omitted glyph removes 1 child');
  assert.equal(rBlank.children.length, rWith.children.length - 1, 'whitespace glyph removes 1 child');
  const badge = t.nodes.get(rWith.children[0]);
  assert.equal(badge.kind, NODE_VIEW);
  assert.equal(badge.attrs[ATTR_WIDTH], 96);
  assert.equal(badge.attrs[ATTR_HEIGHT], 96);
  assert.equal(badge.attrs[ATTR_RADIUS], 48);
  assert.equal(badge.attrs[ATTR_FLEX_MAIN_ALIGN], 2);
  assert.equal(badge.attrs[ATTR_FLEX_CROSS_ALIGN], 2);
  assert.equal(badge.children.length, 1);
  const gText = t.nodes.get(badge.children[0]);
  assert.equal(gText.kind, NODE_TEXT);
  assert.equal(gText.attrs[ATTR_TEXT], '?');
  assert.equal(gText.attrs[ATTR_TEXT_FONT], Math.round(96 * 0.42));
  assert.equal(t.nodes.get(rWithout.children[0]).kind, NODE_TEXT);
});

// 5. Custom badgeSize computes integer radius and scaled fontSize >= 12.
check('5 custom badgeSize sets diameter, floor(size/2) radius and ~0.42 fontSize', () => {
  const s = boot(`
    globalThis._b76 = lume.ui.shell.EmptyState({ glyph: '0', badgeSize: 76 });
    globalThis._b55 = lume.ui.shell.EmptyState({ glyph: '!', badgeSize: 55 });
    globalThis._b20 = lume.ui.shell.EmptyState({ glyph: 'X', badgeSize: 20 });
  `);
  const t = buildTree(s.messages);
  const casesMap = [
    ['_b76', 76, 38, 32],
    ['_b55', 55, 27, 23],
    ['_b20', 20, 10, 12],
  ];
  for (const [key, sz, rad, font] of casesMap) {
    const root = t.nodes.get(s.ctx[key]);
    const badge = t.nodes.get(root.children[0]);
    const gText = t.nodes.get(badge.children[0]);
    assert.equal(badge.attrs[ATTR_WIDTH], sz, key + ' width');
    assert.equal(badge.attrs[ATTR_HEIGHT], sz, key + ' height');
    assert.equal(badge.attrs[ATTR_RADIUS], rad, key + ' radius');
    assert.equal(gText.attrs[ATTR_TEXT_FONT], font, key + ' glyph fontSize');
  }
});

// 6. Optional description omitted vs rendered.
check('6 description is hidden when omitted and rendered below title when supplied', () => {
  const s = boot(`
    globalThis._noDesc = lume.ui.shell.EmptyState({ title: 'EMPTY' });
    globalThis._withDesc = lume.ui.shell.EmptyState({ title: 'EMPTY', description: 'ADD ITEMS TO START' });
  `);
  const t = buildTree(s.messages);
  const rNo = t.nodes.get(s.ctx._noDesc);
  const rWith = t.nodes.get(s.ctx._withDesc);
  assert.equal(rNo.children.length, 1);
  assert.equal(rWith.children.length, 2);
  const desc = t.nodes.get(rWith.children[1]);
  assert.equal(desc.kind, NODE_TEXT);
  assert.equal(desc.attrs[ATTR_TEXT], 'ADD ITEMS TO START');
  assert.equal(desc.attrs[ATTR_TEXT_COLOR], hexVal('#9EB3C6'));
});

// 7. Tone mapping on default theme (real keys: surfaceAlt/accent/danger; warning -> accent fallback) & contrast ink.
check('7 tones map to real theme tokens with warning fallback to accent and contrast ink', () => {
  const s = boot(`
    globalThis._keys = Object.keys(lume.theme.get().colors);
    globalThis._neutral = lume.ui.shell.EmptyState({ glyph: '0', tone: 'neutral' });
    globalThis._info    = lume.ui.shell.EmptyState({ glyph: 'i', tone: 'info' });
    globalThis._warning = lume.ui.shell.EmptyState({ glyph: '!', tone: 'warning' });
    globalThis._error   = lume.ui.shell.EmptyState({ glyph: 'X', tone: 'error' });
  `);
  assert.equal(s.ctx._keys.includes('warning'), false, 'default theme has no warning key');
  const t = buildTree(s.messages);
  const expected = [
    ['_neutral', '#1C3449', '#F2F7FB'], // surfaceAlt -> light text ink
    ['_info',    '#40D8B0', '#07111D'], // accent -> dark bg ink
    ['_warning', '#40D8B0', '#07111D'], // fallback accent -> dark bg ink
    ['_error',   '#FF6B79', '#07111D'], // danger -> dark bg ink
  ];
  for (const [key, bgHex, fgHex] of expected) {
    const badge = t.nodes.get(t.nodes.get(s.ctx[key]).children[0]);
    const gText = t.nodes.get(badge.children[0]);
    assert.equal(badge.attrs[ATTR_BG_COLOR], hexVal(bgHex), key + ' badge bg');
    assert.equal(gText.attrs[ATTR_TEXT_COLOR], hexVal(fgHex), key + ' badge contrast fg');
  }
});

// 8. Custom theme supplying explicit colors.warning uses it directly; unknown tone defaults to neutral.
check('8 custom theme warning color is honored when defined and invalid tone defaults to neutral', () => {
  const s = boot(`
    lume.theme.set({
      colors: {
        bg: '#07111D', primary: '#07111D', surface: '#132435', surfaceAlt: '#1C3449',
        text: '#F2F7FB', textDim: '#9EB3C6', accent: '#40D8B0', danger: '#FF6B79',
        success: '#40D8B0', warning: '#F59E0B'
      },
      radius: 12, spacing: 12, fontScale: 1
    });
    globalThis._warn = lume.ui.shell.EmptyState({ glyph: '!', tone: 'warning' });
    globalThis._bad  = lume.ui.shell.EmptyState({ glyph: '?', tone: 'unknown' });
  `);
  const t = buildTree(s.messages);
  const warnBadge = t.nodes.get(t.nodes.get(s.ctx._warn).children[0]);
  const badBadge = t.nodes.get(t.nodes.get(s.ctx._bad).children[0]);
  assert.equal(warnBadge.attrs[ATTR_BG_COLOR], hexVal('#F59E0B'), 'explicit warning token used');
  assert.equal(badBadge.attrs[ATTR_BG_COLOR], hexVal('#1C3449'), 'unknown tone falls back to surfaceAlt');
});

// 9. Actions capped at 2; default variants primary then secondary; explicit variant override honored.
check('9 actions cap at 2 buttons with default primary/secondary variants and explicit overrides', () => {
  const s = boot(`
    globalThis._def = lume.ui.shell.EmptyState({
      title: 'ACTIONS',
      actions: [
        { label: 'FIRST', onPress: function () {} },
        { label: 'SECOND', onPress: function () {} },
        { label: 'THIRD', onPress: function () {} }
      ]
    });
    globalThis._ovr = lume.ui.shell.EmptyState({
      title: 'OVERRIDE',
      actions: [
        { label: 'CANCEL', variant: 'secondary', onPress: function () {} },
        { label: 'CONFIRM', variant: 'primary', onPress: function () {} }
      ]
    });
  `);
  const t = buildTree(s.messages);
  const rDef = t.nodes.get(s.ctx._def);
  const defBtns = rDef.children.map(id => t.nodes.get(id)).filter(n => n.kind === NODE_BUTTON);
  assert.equal(defBtns.length, 2, '3rd action ignored');
  assert.equal(defBtns[0].attrs[ATTR_TEXT], 'FIRST');
  assert.equal(defBtns[0].attrs[ATTR_WIDTH_PCT], 100);
  assert.equal(defBtns[0].attrs[ATTR_HEIGHT], 48);
  assert.equal(defBtns[0].attrs[ATTR_BG_COLOR], hexVal('#40D8B0'), 'first action defaults to primary');
  assert.equal(defBtns[1].attrs[ATTR_TEXT], 'SECOND');
  assert.equal(defBtns[1].attrs[ATTR_BG_COLOR], hexVal('#1C3449'), 'second action defaults to secondary');
  assert.equal(defBtns[1].attrs[ATTR_BORDER_WIDTH], 1, 'secondary action has 1px border');

  const rOvr = t.nodes.get(s.ctx._ovr);
  const ovrBtns = rOvr.children.map(id => t.nodes.get(id)).filter(n => n.kind === NODE_BUTTON);
  assert.equal(ovrBtns.length, 2);
  assert.equal(ovrBtns[0].attrs[ATTR_BG_COLOR], hexVal('#1C3449'), 'explicit secondary on first');
  assert.equal(ovrBtns[1].attrs[ATTR_BG_COLOR], hexVal('#40D8B0'), 'explicit primary on second');
});

// 10. Action button press really invokes onPress callback (verified via counters).
check('10 pressing rendered action buttons invokes onPress callbacks', () => {
  const s = boot(`
    globalThis._aCount = 0;
    globalThis._bCount = 0;
    globalThis._e = lume.ui.shell.EmptyState({
      title: 'OFFLINE',
      actions: [
        { label: 'RETRY', onPress: function () { _aCount++; } },
        { label: 'DISMISS', onPress: function () { _bCount++; } }
      ]
    });
  `);
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._e);
  const btns = root.children.map(id => t.nodes.get(id)).filter(n => n.kind === NODE_BUTTON);
  assert.equal(btns.length, 2);
  vm.runInContext('__lume_dispatchPress(' + btns[0].id + ');', s.ctx);
  vm.runInContext('__lume_dispatchPress(' + btns[0].id + ');', s.ctx);
  vm.runInContext('__lume_dispatchPress(' + btns[1].id + ');', s.ctx);
  assert.equal(s.ctx._aCount, 2, 'first action onPress invoked twice');
  assert.equal(s.ctx._bCount, 1, 'second action onPress invoked once');
});

// 11. Non-array / empty / malformed actions render zero or only valid buttons without throwing.
check('11 non-array, empty and partially invalid actions degrade cleanly without throwing', () => {
  const s = boot(`
    globalThis._nonArr1 = lume.ui.shell.EmptyState({ actions: null });
    globalThis._nonArr2 = lume.ui.shell.EmptyState({ actions: 'retry' });
    globalThis._nonArr3 = lume.ui.shell.EmptyState({ actions: { label: 'X' } });
    globalThis._empty   = lume.ui.shell.EmptyState({ actions: [] });
    globalThis._allBad  = lume.ui.shell.EmptyState({ actions: [null, undefined, 42, {}, { label: '' }, { label: '   ' }] });
    globalThis._mixed   = lume.ui.shell.EmptyState({
      actions: [null, { onPress: function () {} }, { label: 'VALID', onPress: function () {} }]
    });
  `);
  const t = buildTree(s.messages);
  for (const key of ['_nonArr1', '_nonArr2', '_nonArr3', '_empty', '_allBad']) {
    const btns = t.nodes.get(s.ctx[key]).children.map(id => t.nodes.get(id)).filter(n => n.kind === NODE_BUTTON);
    assert.equal(btns.length, 0, key + ' renders 0 buttons');
  }
  const mixedBtns = t.nodes.get(s.ctx._mixed).children.map(id => t.nodes.get(id)).filter(n => n.kind === NODE_BUTTON);
  assert.equal(mixedBtns.length, 1, 'mixed skips invalid items and keeps valid action');
  assert.equal(mixedBtns[0].attrs[ATTR_TEXT], 'VALID');
  assert.equal(mixedBtns[0].attrs[ATTR_BG_COLOR], hexVal('#40D8B0'), 'first valid action gets primary');
});

// 12. Malformed props / non-finite / <=0 badgeSize and padding degrade safely to defaults.
check('12 malformed props and non-finite or non-positive badgeSize/padding fall back to defaults', () => {
  const s = boot(`
    globalThis._u   = lume.ui.shell.EmptyState(undefined);
    globalThis._nul = lume.ui.shell.EmptyState(null);
    globalThis._num = lume.ui.shell.EmptyState(123);
    globalThis._arr = lume.ui.shell.EmptyState(['bad']);
    globalThis._badMetrics = lume.ui.shell.EmptyState({
      glyph: '!',
      title: 999,
      description: 42,
      badgeSize: NaN,
      padding: -10
    });
    globalThis._zeroMetrics = lume.ui.shell.EmptyState({
      glyph: '!',
      badgeSize: 0,
      padding: Infinity
    });
  `);
  const t = buildTree(s.messages);
  for (const key of ['_u', '_nul', '_num', '_arr']) {
    const r = t.nodes.get(s.ctx[key]);
    assert.equal(r.kind, NODE_VIEW);
    assert.equal(r.attrs[ATTR_PADDING], 32);
    assert.equal(t.nodes.get(r.children[0]).attrs[ATTR_TEXT], 'Nothing here');
  }
  for (const key of ['_badMetrics', '_zeroMetrics']) {
    const r = t.nodes.get(s.ctx[key]);
    assert.equal(r.attrs[ATTR_PADDING], 32, key + ' padding fallback');
    const badge = t.nodes.get(r.children[0]);
    assert.equal(badge.attrs[ATTR_WIDTH], 96, key + ' badgeSize fallback');
    assert.equal(badge.attrs[ATTR_HEIGHT], 96, key + ' badgeSize fallback');
    assert.equal(t.nodes.get(r.children[1]).attrs[ATTR_TEXT], 'Nothing here');
    assert.equal(r.children.length, 2, key + ' ignores non-string description');
  }
});

// 13. shell.dispose(root) removes entire subtree, clears press handlers, is idempotent, and adds 0 onPause.
check('13 shell.dispose(root) removes subtree, blocks further presses and is idempotent', () => {
  const s = boot(`
    globalThis._hits = 0;
    globalThis._e = lume.ui.shell.EmptyState({
      glyph: '0',
      title: 'NO MESSAGES',
      description: 'INBOX EMPTY',
      actions: [{ label: 'COMPOSE', onPress: function () { _hits++; } }]
    });
  `);
  let t = buildTree(s.messages);
  const rootId = s.ctx._e;
  const descIds = t.descendants(rootId);
  assert.ok(descIds.length >= 4, 'has badge, glyph, title, desc, button descendants');
  const btn = t.nodes.get(rootId).children.map(id => t.nodes.get(id)).find(n => n.kind === NODE_BUTTON);
  vm.runInContext('__lume_dispatchPress(' + btn.id + ');', s.ctx);
  assert.equal(s.ctx._hits, 1);

  vm.runInContext('lume.ui.shell.dispose(_e);', s.ctx);
  t = buildTree(s.messages);
  assert.equal(t.isAlive(rootId), false, 'root removed');
  for (const cid of descIds) assert.equal(t.isAlive(cid), false, 'descendant ' + cid + ' removed');

  // Post-dispose press must be a no-op and second dispose must be idempotent.
  vm.runInContext('__lume_dispatchPress(' + btn.id + ');', s.ctx);
  assert.equal(s.ctx._hits, 1, 'disposed button handler does not fire');
  const lenBefore = s.messages.length;
  vm.runInContext('lume.ui.shell.dispose(_e);', s.ctx);
  assert.equal(s.messages.length, lenBefore, 'second dispose is idempotent no-op');
});

// 14. parent mounting and p.style override priority.
check('14 parent mounting and style override work cleanly', () => {
  const s = boot(`
    globalThis._box = View({ style: { width: 320, height: 240, padding: 0, gap: 0, scroll: 'none' } }, []);
    globalThis._e = lume.ui.shell.EmptyState({
      parent: _box,
      title: 'NESTED',
      padding: 16,
      style: { background: '#112233' }
    });
  `);
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._e);
  assert.equal(root.parent, s.ctx._box);
  assert.equal(root.attrs[ATTR_PADDING], 16);
  assert.equal(root.attrs[ATTR_BG_COLOR], hexVal('#112233'));
});

// 15. Consumer app examples/empty_state_demo/app.js smoke, CYCLE, TOGGLE ACTIONS, action press & fallback.
check('15 empty_state_demo cycles 3 scenes, toggles actions, fires action onPress and handles missing EmptyState', () => {
  const demoSrc = fs.readFileSync('examples/empty_state_demo/app.js', 'utf8');
  for (let i = 0; i < demoSrc.length; i++) {
    assert.ok(demoSrc.charCodeAt(i) < 128, 'non-ASCII char in empty_state_demo at index ' + i);
  }
  const body = demoSrc.replace(/^\s*import\s+['"][^'"]+['"];\s*\n/, '');
  const s = boot(body);
  let t = buildTree(s.messages);
  assert.equal(t.live.filter(n => n.kind === NODE_CANVAS).length, 0, '0 Canvas in empty_state_demo');

  const es0 = vm.runInContext('emptyStateDemo.getCurrentId()', s.ctx);
  assert.ok(es0 > 0, 'initial EmptyState mounted');
  let root0 = t.nodes.get(es0);
  let texts0 = t.descendants(es0).map(id => t.nodes.get(id)).filter(n => n.kind === NODE_TEXT).map(n => n.attrs[ATTR_TEXT]);
  assert.ok(texts0.includes('NO MESSAGES'), 'scene 0 title is NO MESSAGES');
  let btns0 = root0.children.map(id => t.nodes.get(id)).filter(n => n.kind === NODE_BUTTON);
  assert.equal(btns0.length, 1, 'scene 0 renders 1 action button');

  // Press the EmptyState action button -> tap count increments.
  vm.runInContext('__lume_dispatchPress(' + btns0[0].id + ');', s.ctx);
  assert.equal(vm.runInContext('emptyStateDemo.tapCount()', s.ctx), 1);

  // Press CYCLE -> NO RESULTS (scene 1).
  const cycleBtn = vm.runInContext('emptyStateDemo.cycleBtn', s.ctx);
  vm.runInContext('__lume_dispatchPress(' + cycleBtn + ');', s.ctx);
  const es1 = vm.runInContext('emptyStateDemo.getCurrentId()', s.ctx);
  assert.notEqual(es1, es0);
  t = buildTree(s.messages);
  assert.equal(t.isAlive(es0), false, 'scene 0 EmptyState disposed');
  let texts1 = t.descendants(es1).map(id => t.nodes.get(id)).filter(n => n.kind === NODE_TEXT).map(n => n.attrs[ATTR_TEXT]);
  assert.ok(texts1.includes('NO RESULTS'), 'scene 1 title is NO RESULTS');

  // Press CYCLE -> OFFLINE (scene 2, 2 action buttons).
  vm.runInContext('__lume_dispatchPress(' + cycleBtn + ');', s.ctx);
  const es2 = vm.runInContext('emptyStateDemo.getCurrentId()', s.ctx);
  t = buildTree(s.messages);
  assert.equal(t.isAlive(es1), false, 'scene 1 EmptyState disposed');
  let texts2 = t.descendants(es2).map(id => t.nodes.get(id)).filter(n => n.kind === NODE_TEXT).map(n => n.attrs[ATTR_TEXT]);
  assert.ok(texts2.includes('OFFLINE'), 'scene 2 title is OFFLINE');
  let btns2 = t.nodes.get(es2).children.map(id => t.nodes.get(id)).filter(n => n.kind === NODE_BUTTON);
  assert.equal(btns2.length, 2, 'OFFLINE scene renders 2 action buttons');

  // Press TOGGLE ACTIONS -> hides actions (0 buttons).
  const toggleBtn = vm.runInContext('emptyStateDemo.toggleActionsBtn', s.ctx);
  vm.runInContext('__lume_dispatchPress(' + toggleBtn + ');', s.ctx);
  const es3 = vm.runInContext('emptyStateDemo.getCurrentId()', s.ctx);
  t = buildTree(s.messages);
  assert.equal(t.isAlive(es2), false, 'previous EmptyState disposed on toggle');
  let btns3 = t.nodes.get(es3).children.map(id => t.nodes.get(id)).filter(n => n.kind === NODE_BUTTON);
  assert.equal(btns3.length, 0, 'TOGGLE ACTIONS hides buttons');

  // Press TOGGLE ACTIONS again -> restores 2 buttons.
  vm.runInContext('__lume_dispatchPress(' + toggleBtn + ');', s.ctx);
  const es4 = vm.runInContext('emptyStateDemo.getCurrentId()', s.ctx);
  t = buildTree(s.messages);
  let btns4 = t.nodes.get(es4).children.map(id => t.nodes.get(id)).filter(n => n.kind === NODE_BUTTON);
  assert.equal(btns4.length, 2, 'TOGGLE ACTIONS restores buttons');

  // Fallback when shell.EmptyState is absent.
  const fbLogs = [];
  const fb = runApp(shell + '\ndelete lume.ui.shell.EmptyState;\n' + body, {
    onLog: (...args) => fbLogs.push(args.join(' '))
  });
  const fbTree = buildTree(fb.messages);
  const fbTexts = fbTree.live.filter(n => n.kind === NODE_TEXT).map(n => n.attrs[ATTR_TEXT]);
  assert.ok(fbTexts.includes('empty state n/a'), 'missing shell.EmptyState renders empty state n/a');
  assert.ok(fbLogs.some(line => line.includes('empty state n/a')), 'missing shell.EmptyState logs empty state n/a');
});

console.log('ALL ' + cases + ' r360_empty_state checks passed');
