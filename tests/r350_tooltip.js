/* r350 host harness for lume.ui.shell.Tooltip:
 * anchored short hint bubble overlay with safe-area clamping (480x480 square
 * and 466x466 round), out-of-bounds fallback, singleton replacement, 180ms
 * opacity fade-out, PAUS cleanup, zero Canvas budget, and tooltip_demo smoke.
 * Standalone CommonJS, no node --test.
 *
 *   node tests/r350_tooltip.js
 *
 * Follows tests/r349_badge_pill.js without changing tests/lib/prelude_runner.js.
 * Host logic and node-tree assertions only -- on-device visuals, contrast, and
 * CST9220 touch timing stay deferred to board bring-up. */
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
const ATTR_PADDING = 10;
const ATTR_RADIUS = 12;
const ATTR_OPACITY = 15;
const ATTR_X = 18;
const ATTR_Y = 19;
const ATTR_TEXT_FONT = 55;
const ATTR_TEXT_COLOR = 58;

let cases = 0;
function check(name, fn) {
  fn();
  cases++;
  console.log('PASS r350_tooltip ' + name);
}

const CLOCK_SHIM =
  'var __now=0;lume._nowMs=function(){return __now;};' +
  'lume._systemTime=function(){return __now;};';

function boot(appJs, options) {
  return runApp(CLOCK_SHIM + '\n' + shell + '\n' + appJs, options);
}

function advance(s, ms) {
  vm.runInContext('__now+=' + Number(ms) + ';__lume_tick();', s.ctx);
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
  const live = [];
  for (const n of nodes.values()) if (isAlive(n.id)) live.push(n);
  return { nodes, removed, live, isAlive };
}

function findBubble(tree) {
  return tree.live.find(n =>
    n.kind === NODE_VIEW &&
    n.parent === 0 &&
    n.attrs[ATTR_RADIUS] === 12 &&
    n.children.some(cid => {
      const c = tree.nodes.get(cid);
      return c && c.kind === NODE_TEXT;
    })
  );
}

function findArrows(tree) {
  return tree.live.filter(n =>
    n.kind === NODE_VIEW &&
    n.parent === 0 &&
    n.attrs[ATTR_WIDTH] === 8 &&
    n.attrs[ATTR_HEIGHT] === 8
  );
}

function findMask(tree, sw, sh) {
  return tree.live.find(n =>
    n.kind === NODE_VIEW &&
    n.parent === 0 &&
    n.attrs[ATTR_WIDTH] === sw &&
    n.attrs[ATTR_HEIGHT] === sh &&
    n.attrs[ATTR_BG_COLOR] === 0x000000
  );
}

function assertInSafe(node, safeLeft, safeTop, safeRight, safeBottom, label) {
  const x = node.attrs[ATTR_X];
  const y = node.attrs[ATTR_Y];
  const w = node.attrs[ATTR_WIDTH];
  const h = node.attrs[ATTR_HEIGHT];
  assert.ok(x >= safeLeft, label + ' x=' + x + ' < safeLeft=' + safeLeft);
  assert.ok(y >= safeTop, label + ' y=' + y + ' < safeTop=' + safeTop);
  assert.ok(x + w <= safeRight, label + ' x+w=' + (x + w) + ' > safeRight=' + safeRight);
  assert.ok(y + h <= safeBottom, label + ' y+h=' + (y + h) + ' > safeBottom=' + safeBottom);
}

// 1. Export, return idempotent close(), bubble styling & zero Canvas.
check('1 exports shell.Tooltip returning idempotent close() with 0 Canvas nodes', () => {
  const s = boot(`
    var sh = lume.ui.shell;
    var closed = 0;
    var close = sh.Tooltip({
      anchor: { x: 240, y: 240 },
      text: 'Saved item',
      durationMs: 0,
      onClose: function () { closed++; }
    });
    globalThis._out = { fnType: typeof sh.Tooltip, closeType: typeof close };
    globalThis._close = close;
    globalThis._closed = function () { return closed; };
  `);
  const out = JSON.parse(vm.runInContext('JSON.stringify(_out)', s.ctx));
  assert.equal(out.fnType, 'function');
  assert.equal(out.closeType, 'function');

  let tree = buildTree(s.messages);
  assert.equal(tree.live.filter(n => n.kind === NODE_CANVAS).length, 0, 'zero Canvas nodes');
  const bubble = findBubble(tree);
  assert.ok(bubble, 'bubble must be mounted');
  assert.equal(bubble.attrs[ATTR_RADIUS], 12);
  assert.equal(bubble.attrs[ATTR_PADDING], 12);
  const txt = tree.nodes.get(bubble.children[0]);
  assert.equal(txt.attrs[ATTR_TEXT], 'Saved item');
  assert.equal(txt.attrs[ATTR_TEXT_FONT], 14);
  assert.equal(findArrows(tree).length, 2, 'default showArrow draws two 8x8 Views');

  // Idempotent close().
  vm.runInContext('_close(); _close(); _close();', s.ctx);
  assert.equal(vm.runInContext('_closed()', s.ctx), 1);
  tree = buildTree(s.messages);
  assert.equal(findBubble(tree), undefined, 'bubble removed after close()');
  assert.equal(findArrows(tree).length, 0, 'arrows removed after close()');
});

// 2. Validation: missing/empty text and bad props throw TypeError.
check('2 missing/empty text and invalid props throw TypeError', () => {
  const s = boot(`
    var sh = lume.ui.shell;
    var cases = [
      undefined,
      {},
      { anchor: { x: 100, y: 100 }, text: '' },
      { anchor: { x: 100, y: 100 }, text: '   ' },
      { anchor: { x: 100, y: 100 }, text: 123 },
      { anchor: null, text: 'OK' },
      { anchor: { x: NaN, y: 100 }, text: 'OK' },
      { anchor: { x: 100, y: 100 }, text: 'OK', placement: 'diagonal' },
      { anchor: { x: 100, y: 100 }, text: 'OK', showArrow: 'yes' },
      { anchor: { x: 100, y: 100 }, text: 'OK', shape: 'hex' },
      { anchor: { x: 100, y: 100 }, text: 'OK', modal: 1 },
      { anchor: { x: 100, y: 100 }, text: 'OK', onClose: 'nope' }
    ];
    globalThis._errs = cases.map(function (c, i) {
      try { sh.Tooltip(c); return 'no-throw-' + i; }
      catch (e) { return e instanceof TypeError ? 'TypeError' : String(e); }
    });
  `);
  const errs = JSON.parse(vm.runInContext('JSON.stringify(_errs)', s.ctx));
  assert.deepEqual(errs, Array(12).fill('TypeError'));
});

// 3. durationMs validation (RangeError) + auto defaults (1800 / 2600) + 0 manual.
check('3 durationMs throws RangeError on non-integer/out-of-range; auto 1800/2600 and 0 manual', () => {
  const s = boot(`
    var sh = lume.ui.shell;
    var bad = [-1, 10001, 1.5, NaN, Infinity, '1000'];
    globalThis._errs = bad.map(function (d, i) {
      try { sh.Tooltip({ anchor: { x: 240, y: 240 }, text: 'Hi', durationMs: d }); return 'no-throw-' + i; }
      catch (e) { return e instanceof RangeError ? 'RangeError' : String(e); }
    });
  `);
  const errs = JSON.parse(vm.runInContext('JSON.stringify(_errs)', s.ctx));
  assert.deepEqual(errs, Array(6).fill('RangeError'));

  // <=16 chars -> 1800ms, >16 chars -> 2600ms, 0 -> stays open.
  const s2 = boot(`
    globalThis._c = { short: 0, long: 0, manual: 0 };
    lume.ui.shell.Tooltip({ anchor: { x: 240, y: 240 }, text: '1234567890123456', onClose: function () { _c.short++; } });
  `);
  advance(s2, 1799);
  assert.equal(vm.runInContext('_c.short', s2.ctx), 0, 'still open at 1799ms');
  advance(s2, 1);
  assert.equal(vm.runInContext('_c.short', s2.ctx), 1, 'closed at 1800ms for <=16 chars');

  vm.runInContext("lume.ui.shell.Tooltip({ anchor: { x: 240, y: 240 }, text: '12345678901234567', onClose: function () { _c.long++; } });", s2.ctx);
  advance(s2, 2599);
  assert.equal(vm.runInContext('_c.long', s2.ctx), 0, 'still open at 2599ms for >16 chars');
  advance(s2, 1);
  assert.equal(vm.runInContext('_c.long', s2.ctx), 1, 'closed at 2600ms for >16 chars');

  vm.runInContext("globalThis._closeManual = lume.ui.shell.Tooltip({ anchor: { x: 240, y: 240 }, text: 'Sticky', durationMs: 0, onClose: function () { _c.manual++; } });", s2.ctx);
  advance(s2, 60000);
  assert.equal(vm.runInContext('_c.manual', s2.ctx), 0, 'durationMs:0 stays open past 60s');
  vm.runInContext('_closeManual();', s2.ctx);
  assert.equal(vm.runInContext('_c.manual', s2.ctx), 1);
});

// 4. Auto placement across top/bottom/right/left + tie-break on 480x480 square.
check('4 auto placement picks side with most room (top/bottom/right/left + tie) on 480x480 square', () => {
  // Safe rect on 480x480 square: [16, 464] x [16, 464].
  const probes = [
    // Center tie (all rooms 224) -> tie-break picks top.
    { name: 'tie->top', anchor: { x: 240, y: 240 }, side: 'top' },
    { name: 'bottomAnchor->top', anchor: { x: 240, y: 420 }, side: 'top' },
    { name: 'topAnchor->bottom', anchor: { x: 240, y: 60 }, side: 'bottom' },
    { name: 'leftAnchor->right', anchor: { x: 50, y: 240 }, side: 'right' },
    { name: 'rightAnchor->left', anchor: { x: 430, y: 240 }, side: 'left' }
  ];
  for (const p of probes) {
    const s = boot(`
      lume.ui.shell.Tooltip({
        anchor: { x: ${p.anchor.x}, y: ${p.anchor.y} },
        text: 'Hint',
        durationMs: 0
      });
    `, { screen: { w: 480, h: 480, shape: 'square' } });
    const tree = buildTree(s.messages);
    const b = findBubble(tree);
    assert.ok(b, p.name + ' bubble');
    assertInSafe(b, 16, 16, 464, 464, p.name + ' bubble');
    for (const a of findArrows(tree)) assertInSafe(a, 16, 16, 464, 464, p.name + ' arrow');
    const bx = b.attrs[ATTR_X], by = b.attrs[ATTR_Y], bw = b.attrs[ATTR_WIDTH], bh = b.attrs[ATTR_HEIGHT];
    if (p.side === 'top') assert.ok(by + bh <= p.anchor.y, p.name + ' expected above anchor');
    if (p.side === 'bottom') assert.ok(by >= p.anchor.y, p.name + ' expected below anchor');
    if (p.side === 'right') assert.ok(bx >= p.anchor.x, p.name + ' expected right of anchor');
    if (p.side === 'left') assert.ok(bx + bw <= p.anchor.x, p.name + ' expected left of anchor');
  }
});

// 5. Auto placement and strict inscribed safe-square clamping on 466x466 round.
check('5 auto placement stays strictly inside 466x466 round inscribed safe square [76..389]', () => {
  // safeInsets('round', 466) = {top:68, right:69, bottom:69, left:68}; +8px margin -> [76, 389].
  const probes = [
    { name: 'round-top->bottom', anchor: { x: 233, y: 100 }, side: 'bottom' },
    { name: 'round-bottom->top', anchor: { x: 233, y: 365 }, side: 'top' },
    { name: 'round-left->right', anchor: { x: 100, y: 233 }, side: 'right' },
    { name: 'round-right->left', anchor: { x: 365, y: 233 }, side: 'left' },
    { name: 'round-rim-corner', anchor: { x: 10, y: 10 }, side: 'any' },
    { name: 'round-far-corner', anchor: { x: 460, y: 460 }, side: 'any' }
  ];
  for (const p of probes) {
    const s = boot(`
      lume.ui.shell.Tooltip({
        anchor: { x: ${p.anchor.x}, y: ${p.anchor.y} },
        text: 'Longer round display hint text',
        durationMs: 0
      });
    `, { screen: { w: 466, h: 466 } });
    const tree = buildTree(s.messages);
    const b = findBubble(tree);
    assert.ok(b, p.name + ' bubble');
    // Strictly inside [76, 389] AND inscribed [68, 397].
    assertInSafe(b, 76, 76, 389, 389, p.name + ' bubble');
    for (const a of findArrows(tree)) assertInSafe(a, 76, 76, 389, 389, p.name + ' arrow');
    const bx = b.attrs[ATTR_X], by = b.attrs[ATTR_Y], bw = b.attrs[ATTR_WIDTH], bh = b.attrs[ATTR_HEIGHT];
    if (p.side === 'top') assert.ok(by + bh <= p.anchor.y, p.name + ' above');
    if (p.side === 'bottom') assert.ok(by >= p.anchor.y, p.name + ' below');
    if (p.side === 'right') assert.ok(bx >= p.anchor.x, p.name + ' right');
    if (p.side === 'left') assert.ok(bx + bw <= p.anchor.x, p.name + ' left');
  }
});

// 6. Out-of-bounds fallback: opposite side flip, and center fallback when all 4 overflow.
check('6 preferred placement flips to opposite side on overflow and centers if all 4 overflow', () => {
  const flips = [
    { pref: 'top', anchor: { x: 240, y: 24 }, expect: 'bottom' },
    { pref: 'bottom', anchor: { x: 240, y: 456 }, expect: 'top' },
    { pref: 'left', anchor: { x: 24, y: 240 }, expect: 'right' },
    { pref: 'right', anchor: { x: 456, y: 240 }, expect: 'left' }
  ];
  for (const f of flips) {
    const s = boot(`
      lume.ui.shell.Tooltip({
        anchor: { x: ${f.anchor.x}, y: ${f.anchor.y} },
        text: 'Flip check',
        placement: '${f.pref}',
        durationMs: 0
      });
    `);
    const tree = buildTree(s.messages);
    const b = findBubble(tree);
    assertInSafe(b, 16, 16, 464, 464, 'flip-' + f.pref);
    const bx = b.attrs[ATTR_X], by = b.attrs[ATTR_Y], bw = b.attrs[ATTR_WIDTH], bh = b.attrs[ATTR_HEIGHT];
    if (f.expect === 'bottom') assert.ok(by >= f.anchor.y, 'top flipped to bottom');
    if (f.expect === 'top') assert.ok(by + bh <= f.anchor.y, 'bottom flipped to top');
    if (f.expect === 'right') assert.ok(bx >= f.anchor.x, 'left flipped to right');
    if (f.expect === 'left') assert.ok(bx + bw <= f.anchor.x, 'right flipped to left');
  }

  // All 4 sides overflow: small 140x140 screen -> safe [16..124] (108x108), anchor at center (70,70),
  // bubbleW=108, bubbleH=60 -> none of the 4 sides can fit 10px + 60px/108px -> centered with 0 arrows.
  const sCenter = boot(`
    lume.ui.shell.Tooltip({
      anchor: { x: 70, y: 70 },
      text: 'Very wide hint message',
      placement: 'top',
      durationMs: 0
    });
  `, { screen: { w: 140, h: 140, shape: 'square' } });
  const treeC = buildTree(sCenter.messages);
  const bc = findBubble(treeC);
  assertInSafe(bc, 16, 16, 124, 124, 'all-overflow-center');
  assert.equal(bc.attrs[ATTR_X], 16);
  assert.equal(bc.attrs[ATTR_Y], 40);
  assert.equal(findArrows(treeC).length, 0, 'center fallback omits directional arrows');
});

// 7. showArrow:false omits arrow blocks; modal:false omits mask; modal:true adds 0.35 mask.
check('7 showArrow:false omits arrows; modal:false has no mask and modal:true adds 0.35 mask', () => {
  const s1 = boot(`
    lume.ui.shell.Tooltip({
      anchor: { x: 240, y: 240 },
      text: 'No arrow',
      showArrow: false,
      durationMs: 0
    });
  `);
  const t1 = buildTree(s1.messages);
  assert.equal(findArrows(t1).length, 0);
  assert.equal(findMask(t1, 480, 480), undefined, 'modal:false creates no backdrop mask');

  const s2 = boot(`
    globalThis._closed = 0;
    lume.ui.shell.Tooltip({
      anchor: { x: 240, y: 240 },
      text: 'Modal hint',
      modal: true,
      durationMs: 0,
      onClose: function () { _closed++; }
    });
  `);
  let t2 = buildTree(s2.messages);
  const mask = findMask(t2, 480, 480);
  const bubble = findBubble(t2);
  assert.ok(mask, 'modal:true must create fullscreen mask');
  assert.equal(mask.attrs[ATTR_OPACITY], Math.round(0.35 * 255));
  assert.ok(mask.id < bubble.id, 'mask appended before bubble so bubble stays on top');

  // Pressing mask closes tooltip and fires onClose once.
  s2.press(mask.id);
  assert.equal(vm.runInContext('_closed', s2.ctx), 1);
  t2 = buildTree(s2.messages);
  assert.equal(findMask(t2, 480, 480), undefined);
  assert.equal(findBubble(t2), undefined);
});

// 8. Singleton replacement: second open closes first (onClose once, old nodes removed).
check('8 singleton replacement closes prior tooltip cleanly and prevents coexistence', () => {
  const s = boot(`
    globalThis._log = [];
    lume.ui.shell.Tooltip({
      anchor: { x: 240, y: 120 },
      text: 'First bubble',
      durationMs: 0,
      onClose: function () { _log.push('close1'); }
    });
    globalThis._after1 = true;
  `);
  const t1 = buildTree(s.messages);
  const b1 = findBubble(t1);
  assert.ok(b1);

  vm.runInContext(`
    lume.ui.shell.Tooltip({
      anchor: { x: 240, y: 360 },
      text: 'Second bubble',
      durationMs: 0,
      onClose: function () { _log.push('close2'); }
    });
  `, s.ctx);
  const t2 = buildTree(s.messages);
  assert.deepEqual(JSON.parse(vm.runInContext('JSON.stringify(_log)', s.ctx)), ['close1']);
  assert.equal(t2.isAlive(b1.id), false, 'first bubble removed from node tree');
  const liveBubbles = t2.live.filter(n =>
    n.kind === NODE_VIEW && n.parent === 0 && n.attrs[ATTR_RADIUS] === 12
  );
  assert.equal(liveBubbles.length, 1, 'at most one live bubble in node tree');
  const txt = t2.nodes.get(liveBubbles[0].children[0]);
  assert.equal(txt.attrs[ATTR_TEXT], 'Second bubble');
});

// 9. Auto-dismiss timer triggers 180ms opacity fade-out animation and fires onClose once.
check('9 auto-dismiss runs 180ms opacity fade-out and handles missing lume.anim gracefully', () => {
  const s = boot(`
    globalThis._closed = 0;
    lume.ui.shell.Tooltip({
      anchor: { x: 240, y: 240 },
      text: 'Auto fade',
      durationMs: 1000,
      onClose: function () { _closed++; }
    });
  `);
  const bubbleId = findBubble(buildTree(s.messages)).id;
  // Before fade start (t=819): no opacity animation yet.
  advance(s, 819);
  assert.equal(s.messages.filter(m => m[0] === 'animate' && m[1] === bubbleId && m[2] === ATTR_OPACITY).length, 0);
  assert.equal(vm.runInContext('_closed', s.ctx), 0);

  // At t=820 (180ms before 1000): opacity -> 0 animation starts, still open.
  advance(s, 1);
  const anims = s.messages.filter(m => m[0] === 'animate' && m[1] === bubbleId && m[2] === ATTR_OPACITY);
  assert.equal(anims.length, 1, 'fade-out animation started 180ms before close');
  assert.equal(anims[0][4], 0, 'opacity target is 0');
  assert.equal(anims[0][5], 180, 'fade duration is 180ms');
  assert.equal(vm.runInContext('_closed', s.ctx), 0);

  // At t=1000: removed and onClose fired once.
  advance(s, 180);
  assert.equal(vm.runInContext('_closed', s.ctx), 1);
  assert.equal(findBubble(buildTree(s.messages)), undefined);

  // Fallback when lume.anim is unavailable: direct removal at durationMs.
  const sNoAnim = boot(`
    lume.anim = null;
    globalThis._closed = 0;
    lume.ui.shell.Tooltip({
      anchor: { x: 240, y: 240 },
      text: 'No anim',
      durationMs: 500,
      onClose: function () { _closed++; }
    });
  `);
  advance(sNoAnim, 499);
  assert.equal(vm.runInContext('_closed', sNoAnim.ctx), 0);
  advance(sNoAnim, 1);
  assert.equal(vm.runInContext('_closed', sNoAnim.ctx), 1);
  assert.equal(findBubble(buildTree(sNoAnim.messages)), undefined);
});

// 10. onPause (PAUS) closes active tooltip, cancels timer, fires onClose once; tap on bubble closes once.
check('10 PAUS clears active tooltip and bubble tap closes once without double onClose', () => {
  const s = boot(`
    globalThis._closed = 0;
    globalThis._close = lume.ui.shell.Tooltip({
      anchor: { x: 240, y: 240 },
      text: 'Pause me',
      durationMs: 2000,
      onClose: function () { _closed++; }
    });
  `);
  vm.runInContext('__lume_pause();', s.ctx);
  assert.equal(vm.runInContext('_closed', s.ctx), 1);
  assert.equal(findBubble(buildTree(s.messages)), undefined);
  // Late close() and advancing past timer must not re-fire onClose.
  vm.runInContext('_close();', s.ctx);
  advance(s, 5000);
  assert.equal(vm.runInContext('_closed', s.ctx), 1);

  // Tap on bubble body closes and fires onClose once.
  const sTap = boot(`
    globalThis._closed = 0;
    lume.ui.shell.Tooltip({
      anchor: { x: 240, y: 240 },
      text: 'Tap bubble',
      durationMs: 0,
      onClose: function () { _closed++; }
    });
  `);
  const bId = findBubble(buildTree(sTap.messages)).id;
  sTap.press(bId);
  assert.equal(vm.runInContext('_closed', sTap.ctx), 1);
  assert.equal(findBubble(buildTree(sTap.messages)), undefined);
});

// 11. Theme reactivity: changing lume.theme.get().colors.text updates bubble text color.
check('11 theme color updates repaint Tooltip text and surface reactively', () => {
  const s = boot(`
    lume.theme.set({ colors: {
      bg: '#07111D', primary: '#07111D', surface: '#102030', surfaceAlt: '#1C3449',
      text: '#11AAEE', textDim: '#9EB3C6', accent: '#40D8B0', danger: '#FF6B79', success: '#40D8B0'
    } });
    lume.ui.shell.Tooltip({
      anchor: { x: 240, y: 240 },
      text: 'Themed hint',
      durationMs: 0
    });
  `);
  let tree = buildTree(s.messages);
  const b = findBubble(tree);
  assert.equal(b.attrs[ATTR_BG_COLOR], 0x102030);
  assert.equal(tree.nodes.get(b.children[0]).attrs[ATTR_TEXT_COLOR], 0x11AAEE);

  // Live theme update must repaint open Tooltip.
  vm.runInContext(`
    lume.theme.set({ colors: {
      bg: '#07111D', primary: '#07111D', surface: '#223344', surfaceAlt: '#1C3449',
      text: '#EEAA11', textDim: '#9EB3C6', accent: '#40D8B0', danger: '#FF6B79', success: '#40D8B0'
    } });
  `, s.ctx);
  tree = buildTree(s.messages);
  assert.equal(tree.nodes.get(b.id).attrs[ATTR_BG_COLOR], 0x223344);
  assert.equal(tree.nodes.get(b.children[0]).attrs[ATTR_TEXT_COLOR], 0xEEAA11);
});

// 12. Rapid multi-open stress: zero Canvas, single live bubble, exact onClose counts.
check('12 rapid 5x Tooltip opens keep exactly 1 live bubble and 0 Canvas nodes', () => {
  const s = boot(`
    globalThis._counts = [0, 0, 0, 0, 0];
    for (var i = 0; i < 5; i++) {
      (function (idx) {
        lume.ui.shell.Tooltip({
          anchor: { x: 100 + idx * 60, y: 240 },
          text: 'Hint #' + idx,
          durationMs: 2000,
          onClose: function () { _counts[idx]++; }
        });
      })(i);
    }
  `);
  const counts = JSON.parse(vm.runInContext('JSON.stringify(_counts)', s.ctx));
  assert.deepEqual(counts, [1, 1, 1, 1, 0]);
  const tree = buildTree(s.messages);
  assert.equal(tree.live.filter(n => n.kind === NODE_CANVAS).length, 0);
  const liveBubbles = tree.live.filter(n =>
    n.kind === NODE_VIEW && n.parent === 0 && n.attrs[ATTR_RADIUS] === 12
  );
  assert.equal(liveBubbles.length, 1);
  assert.equal(tree.nodes.get(liveBubbles[0].children[0]).attrs[ATTR_TEXT], 'Hint #4');
});

// 13. Consumer app examples/tooltip_demo/app.js interaction + fallback guard.
check('13 tooltip_demo card tap, SHOW ALL singleton replace, CLOSE idempotency, and n/a fallback', () => {
  const demoSrc = fs.readFileSync('examples/tooltip_demo/app.js', 'utf8')
    .replace(/^import\s+['"][^'"]+['"];\s*\n/, '');
  const s = boot(demoSrc);
  const demo = vm.runInContext('tooltipDemo', s.ctx);
  assert.equal(demo.cardIds.length, 3);
  assert.ok(demo.showAllBtn > 0 && demo.closeBtn > 0);

  // Tap first card.
  s.press(demo.cardIds[0]);
  assert.equal(vm.runInContext('tooltipDemo.opens()', s.ctx), 1);
  assert.equal(vm.runInContext('tooltipDemo.closes()', s.ctx), 0);
  assert.equal(vm.runInContext('tooltipDemo.active()', s.ctx), true);
  assert.equal(vm.runInContext('tooltipDemo.lastHint()', s.ctx), 'GESTURE');

  // Press SHOW ALL -> opens twice, replacing previous twice (closes += 2 -> 2), active stays true.
  s.press(demo.showAllBtn);
  assert.equal(vm.runInContext('tooltipDemo.opens()', s.ctx), 3);
  assert.equal(vm.runInContext('tooltipDemo.closes()', s.ctx), 2);
  assert.equal(vm.runInContext('tooltipDemo.active()', s.ctx), true);
  assert.equal(vm.runInContext('tooltipDemo.lastHint()', s.ctx), 'BATTERY');

  // Press CLOSE -> calls closeActive() twice, closes increments once to 3, active becomes false.
  s.press(demo.closeBtn);
  assert.equal(vm.runInContext('tooltipDemo.closes()', s.ctx), 3);
  assert.equal(vm.runInContext('tooltipDemo.active()', s.ctx), false);

  // Verify zero Canvas in demo.
  const tree = buildTree(s.messages);
  assert.equal(tree.live.filter(n => n.kind === NODE_CANVAS).length, 0);

  // Fallback when shell.Tooltip is absent.
  const sFallback = boot('delete lume.ui.shell.Tooltip;\n' + demoSrc);
  const fbTree = buildTree(sFallback.messages);
  const naNode = fbTree.live.find(n => n.kind === NODE_TEXT && n.attrs[ATTR_TEXT] === 'tooltip n/a');
  assert.ok(naNode, 'missing shell.Tooltip must render plain text "tooltip n/a"');
});

console.log('ALL r350_tooltip CHECKS PASSED (' + cases + ' cases)');
