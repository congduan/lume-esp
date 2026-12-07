/* r349 host harness for lume.ui.shell.Badge and lume.ui.shell.Pill:
 * inline status dot/count badges and rounded status pills over existing prelude
 * View/Text/theme tokens. Standalone CommonJS, no node --test.
 *
 *   node tests/r349_badge_pill.js
 *
 * Follows tests/r345_accordion.js boot/instrument/buildTree structure without
 * changing tests/lib/prelude_runner.js semantics. Logic and node-tree contract
 * assertions only -- on-device visuals and CO5300 contrast stay deferred to
 * board bring-up. */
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
const ATTR_VISIBLE = 5;
const ATTR_PARENT = 6;
const ATTR_RADIUS = 12;
const ATTR_OPACITY = 15;
const ATTR_X = 18;
const ATTR_Y = 19;
const ATTR_IGNORE_LAYOUT = 23;
const ATTR_PAD_RIGHT = 31;
const ATTR_PAD_LEFT = 33;
const ATTR_TEXT_FONT = 55;
const ATTR_TEXT_COLOR = 58;

let cases = 0;
function check(name, fn) {
  fn();
  cases++;
  console.log('PASS r349_badge_pill ' + name);
}

function instrument(s) {
  vm.runInContext(
    'var __now=0;lume._nowMs=function(){return __now;};' +
    'lume._systemTime=function(){return __now;};',
    s.ctx
  );
  return s;
}

function boot(appJs) {
  return instrument(runApp(shell + '\n' + appJs));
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

function textChildren(tree, id) {
  const n = tree.nodes.get(id);
  assert.ok(n, 'node #' + id + ' must exist');
  return n.children.map(cid => tree.nodes.get(cid)).filter(c => c && c.kind === NODE_TEXT);
}

// 1. Exports & return types (plus zero Canvas budget).
check('1 exports Badge and Pill returning numeric node ids without Canvas', () => {
  const s = boot(`
    var sh = lume.ui.shell;
    var types = [typeof sh.Badge, typeof sh.Pill];
    var bId = sh.Badge({ value: 3 });
    var pId = sh.Pill({ text: 'OK' });
    globalThis._out = { types: types, bId: bId, pId: pId };
  `);
  const out = JSON.parse(vm.runInContext('JSON.stringify(_out)', s.ctx));
  assert.deepEqual(out.types, ['function', 'function']);
  assert.equal(typeof out.bId, 'number');
  assert.equal(typeof out.pId, 'number');
  assert.ok(out.bId > 0 && out.pId > 0 && out.bId !== out.pId);
  const tree = buildTree(s.messages);
  assert.equal(tree.live.filter(n => n.kind === NODE_CANVAS).length, 0, 'zero Canvas nodes');
});

// 2. Badge values: 3, 0, undefined, null, 150/max 99, 99/max 99, bad props never throw.
check('2 Badge value formatting (3, 0, undefined/null dot, 150->99+, 99->99, safe fallbacks)', () => {
  const s = boot(`
    var sh = lume.ui.shell;
    globalThis._ids = {
      b3: sh.Badge({ value: 3 }),
      b0: sh.Badge({ value: 0 }),
      bUndef: sh.Badge({ value: undefined }),
      bNull: sh.Badge({ value: null }),
      b150: sh.Badge({ value: 150, max: 99 }),
      b99: sh.Badge({ value: 99, max: 99 }),
      bEmptyCall: sh.Badge(),
      bBadProps: sh.Badge({ value: 7, max: -1, size: 'nope', tone: 'bogus', anchor: 'bad' })
    };
  `);
  const ids = vm.runInContext('_ids', s.ctx);
  const tree = buildTree(s.messages);

  assert.equal(textChildren(tree, ids.b3).length, 1);
  assert.equal(textChildren(tree, ids.b3)[0].attrs[ATTR_TEXT], '3');

  assert.equal(textChildren(tree, ids.b0).length, 1);
  assert.equal(textChildren(tree, ids.b0)[0].attrs[ATTR_TEXT], '0');
  assert.equal(tree.nodes.get(ids.b0).attrs[ATTR_VISIBLE], 1);

  assert.equal(textChildren(tree, ids.bUndef).length, 0);
  assert.equal(tree.nodes.get(ids.bUndef).attrs[ATTR_WIDTH], 8);
  assert.equal(tree.nodes.get(ids.bUndef).attrs[ATTR_HEIGHT], 8);

  assert.equal(textChildren(tree, ids.bNull).length, 0);

  assert.equal(textChildren(tree, ids.b150).length, 1);
  assert.equal(textChildren(tree, ids.b150)[0].attrs[ATTR_TEXT], '99+');

  assert.equal(textChildren(tree, ids.b99)[0].attrs[ATTR_TEXT], '99');
  assert.equal(textChildren(tree, ids.bEmptyCall).length, 0);
  assert.equal(textChildren(tree, ids.bBadProps)[0].attrs[ATTR_TEXT], '7');
});

// 3. Badge dot mode.
check('3 Badge dot:true ignores value/max and renders 8x8 circle with no Text child', () => {
  const s = boot(`
    var sh = lume.ui.shell;
    globalThis._ids = {
      d8: sh.Badge({ dot: true, value: 42, max: 10 }),
      d12: sh.Badge({ dot: true, size: 12 })
    };
  `);
  const ids = vm.runInContext('_ids', s.ctx);
  const tree = buildTree(s.messages);
  const d8 = tree.nodes.get(ids.d8);
  assert.equal(textChildren(tree, ids.d8).length, 0);
  assert.equal(d8.children.length, 0);
  assert.equal(d8.attrs[ATTR_WIDTH], 8);
  assert.equal(d8.attrs[ATTR_HEIGHT], 8);
  assert.equal(d8.attrs[ATTR_RADIUS], 999);

  const d12 = tree.nodes.get(ids.d12);
  assert.equal(d12.attrs[ATTR_WIDTH], 12);
  assert.equal(d12.attrs[ATTR_HEIGHT], 12);
});

// 4. Badge visible:false and anchor:{x,y}.
check('4 Badge visible:false sets ATTR_VISIBLE=0 and anchor sets absolute x/y', () => {
  const s = boot(`
    var sh = lume.ui.shell;
    var parent = View({ style: { width: 100, height: 100 } });
    globalThis._ids = {
      hidden: sh.Badge({ value: 5, visible: false }),
      shown: sh.Badge({ value: 5 }),
      anchored: sh.Badge({ parent: parent, value: 2, anchor: { x: 76, y: 4 } })
    };
  `);
  const ids = vm.runInContext('_ids', s.ctx);
  const tree = buildTree(s.messages);
  const hidden = tree.nodes.get(ids.hidden);
  assert.ok(hidden, 'hidden badge node must exist');
  assert.equal(hidden.attrs[ATTR_VISIBLE], 0);
  assert.equal(tree.nodes.get(ids.shown).attrs[ATTR_VISIBLE], 1);

  const anchored = tree.nodes.get(ids.anchored);
  assert.equal(anchored.attrs[ATTR_IGNORE_LAYOUT], 1);
  assert.equal(anchored.attrs[ATTR_X], 76);
  assert.equal(anchored.attrs[ATTR_Y], 4);
});

// 5. Pill normal rendering + required text TypeError validation.
check('5 Pill renders text and throws TypeError on missing/non-string/empty text', () => {
  const s = boot(`
    var sh = lume.ui.shell;
    var okId = sh.Pill({ text: 'OK' });
    var errs = [];
    var bads = [undefined, {}, { text: '' }, { text: 123 }, { text: null }, { text: true }];
    for (var i = 0; i < bads.length; i++) {
      try { sh.Pill(bads[i]); errs.push('no-throw-' + i); }
      catch (e) { errs.push(e instanceof TypeError ? 'TypeError' : String(e)); }
    }
    globalThis._res = { okId: okId, errs: errs };
  `);
  const res = JSON.parse(vm.runInContext('JSON.stringify(_res)', s.ctx));
  const tree = buildTree(s.messages);
  assert.equal(textChildren(tree, res.okId).length, 1);
  assert.equal(textChildren(tree, res.okId)[0].attrs[ATTR_TEXT], 'OK');
  assert.deepEqual(res.errs, ['TypeError', 'TypeError', 'TypeError', 'TypeError', 'TypeError', 'TypeError']);
});

// 6. Pill tone reads from lume.theme.get().colors (proving zero hardcoded hex).
check('6 Pill tone resolves from lume.theme.get().colors and repaints on theme.set', () => {
  const s = boot(`
    var sh = lume.ui.shell;
    lume.theme.set({ colors: { success: '#112233', danger: '#445566', accent: '#778899', surfaceAlt: '#102030', bg: '#050607' } });
    var pSuccess = sh.Pill({ text: 'CONN', tone: 'success' });
    var pDanger = sh.Pill({ text: 'FAIL', tone: 'danger' });
    var pLive = sh.Pill({ text: 'LIVE', tone: 'accent' });
    globalThis._ids = { pSuccess: pSuccess, pDanger: pDanger, pLive: pLive };
  `);
  const ids = vm.runInContext('_ids', s.ctx);
  let tree = buildTree(s.messages);
  assert.equal(textChildren(tree, ids.pSuccess)[0].attrs[ATTR_TEXT_COLOR], 0x112233);
  assert.equal(textChildren(tree, ids.pDanger)[0].attrs[ATTR_TEXT_COLOR], 0x445566);
  assert.equal(textChildren(tree, ids.pLive)[0].attrs[ATTR_TEXT_COLOR], 0x778899);

  // Live theme.set must repaint already-mounted Pill.
  vm.runInContext("lume.theme.set({ colors: { success: '#112233', danger: '#445566', accent: '#AA5511', surfaceAlt: '#102030', bg: '#050607' } });", s.ctx);
  tree = buildTree(s.messages);
  assert.equal(textChildren(tree, ids.pLive)[0].attrs[ATTR_TEXT_COLOR], 0xAA5511);
  assert.notEqual(tree.nodes.get(ids.pLive).attrs[ATTR_BG_COLOR], 0xAA5511);
});

// 7. Pill fill: 'solid' vs 'soft' (default), and never touches ATTR_OPACITY.
check('7 Pill fill solid vs soft uses ATTR_BG_COLOR without ATTR_OPACITY', () => {
  const s = boot(`
    var sh = lume.ui.shell;
    globalThis._ids = {
      solid: sh.Pill({ text: 'SOLID', tone: 'accent', fill: 'solid' }),
      soft: sh.Pill({ text: 'SOFT', tone: 'accent' })
    };
  `);
  const ids = vm.runInContext('_ids', s.ctx);
  const tree = buildTree(s.messages);

  const solidNode = tree.nodes.get(ids.solid);
  const solidText = textChildren(tree, ids.solid)[0];
  assert.equal(solidNode.attrs[ATTR_BG_COLOR], 0x40D8B0);
  assert.equal(solidText.attrs[ATTR_TEXT_COLOR], 0x07111D);
  assert.notEqual(solidText.attrs[ATTR_TEXT_COLOR], solidNode.attrs[ATTR_BG_COLOR]);

  const softNode = tree.nodes.get(ids.soft);
  const softText = textChildren(tree, ids.soft)[0];
  assert.notEqual(softNode.attrs[ATTR_BG_COLOR], 0x40D8B0);
  assert.equal(softNode.attrs[ATTR_BG_COLOR], 0x245860);
  assert.equal(softText.attrs[ATTR_TEXT_COLOR], 0x40D8B0);
  assert.equal(softNode.attrs[ATTR_OPACITY], undefined, 'soft fill must not use ATTR_OPACITY');
});

// 8. Pill size tiers: sm (20/14/8), md (24/14/10), lg (32/20/12).
check('8 Pill size tiers map height, bundled font face (14/14/20) and horizontal padding', () => {
  const s = boot(`
    var sh = lume.ui.shell;
    globalThis._ids = {
      sm: sh.Pill({ text: 'SM', size: 'sm' }),
      md: sh.Pill({ text: 'MD', size: 'md' }),
      lg: sh.Pill({ text: 'LG', size: 'lg' }),
      def: sh.Pill({ text: 'DEF' })
    };
  `);
  const ids = vm.runInContext('_ids', s.ctx);
  const tree = buildTree(s.messages);

  const expect = [
    ['sm',  20, 14, 8],
    ['md',  24, 14, 10],
    ['lg',  32, 20, 12],
    ['def', 24, 14, 10],
  ];
  for (const [k, h, f, pad] of expect) {
    const n = tree.nodes.get(ids[k]);
    const t = textChildren(tree, ids[k])[0];
    assert.equal(n.attrs[ATTR_HEIGHT], h, k + ' height');
    assert.equal(t.attrs[ATTR_TEXT_FONT], f, k + ' fontSize');
    assert.equal(n.attrs[ATTR_PAD_LEFT], pad, k + ' padLeft');
    assert.equal(n.attrs[ATTR_PAD_RIGHT], pad, k + ' padRight');
  }
});

// 9. Pill maxChars ASCII truncation with '..'.
check('9 Pill maxChars truncates ASCII length > maxChars with ".." and leaves exact limit intact', () => {
  const s = boot(`
    var sh = lume.ui.shell;
    globalThis._ids = {
      t8:  sh.Pill({ text: 'ABCDEFGHIJKLMNOP', maxChars: 8 }),
      t16: sh.Pill({ text: 'ABCDEFGHIJKLMNOP', maxChars: 16 }),
      t17: sh.Pill({ text: 'ABCDEFGHIJKLMNOPQ', maxChars: 16 })
    };
  `);
  const ids = vm.runInContext('_ids', s.ctx);
  const tree = buildTree(s.messages);

  const s8 = textChildren(tree, ids.t8)[0].attrs[ATTR_TEXT];
  const s16 = textChildren(tree, ids.t16)[0].attrs[ATTR_TEXT];
  const s17 = textChildren(tree, ids.t17)[0].attrs[ATTR_TEXT];
  assert.equal(s8, 'ABCDEFGH..');
  assert.equal(s8.length, 10);
  assert.equal(s16, 'ABCDEFGHIJKLMNOP');
  assert.equal(s16.length, 16);
  assert.equal(s17, 'ABCDEFGHIJKLMNOP..');
  assert.equal(s17.length, 18);
});

// 10. Pill icon:'dot' vs undefined.
check('10 Pill icon:"dot" prepends dot View child; icon:undefined has Text only', () => {
  const s = boot(`
    var sh = lume.ui.shell;
    globalThis._ids = {
      withDot: sh.Pill({ text: 'ONLINE', tone: 'success', icon: 'dot' }),
      noDot: sh.Pill({ text: 'PLAIN', tone: 'neutral' })
    };
  `);
  const ids = vm.runInContext('_ids', s.ctx);
  const tree = buildTree(s.messages);

  const withDot = tree.nodes.get(ids.withDot);
  assert.equal(withDot.children.length, 2);
  const dotChild = tree.nodes.get(withDot.children[0]);
  const textChild = tree.nodes.get(withDot.children[1]);
  assert.equal(dotChild.kind, NODE_VIEW);
  assert.equal(dotChild.attrs[ATTR_WIDTH], 6);
  assert.equal(dotChild.attrs[ATTR_HEIGHT], 6);
  assert.equal(dotChild.attrs[ATTR_RADIUS], 999);
  assert.equal(textChild.kind, NODE_TEXT);
  assert.equal(textChild.attrs[ATTR_TEXT], 'ONLINE');

  const noDot = tree.nodes.get(ids.noDot);
  assert.equal(noDot.children.length, 1);
  assert.equal(tree.nodes.get(noDot.children[0]).kind, NODE_TEXT);
});

// 11. Multiple instances coexist with distinct IDs + reactive signal getters.
check('11 multiple Badges and Pills coexist with distinct ids and reactive getters', () => {
  const s = boot(`
    var sh = lume.ui.shell;
    var toneSig = signal('success');
    var labelSig = signal('CONNECTED');
    var b1 = sh.Badge({ value: 0 });
    var b2 = sh.Badge({ value: 3, tone: toneSig });
    var b3 = sh.Badge({ value: 150 });
    var p1 = sh.Pill({ text: labelSig, tone: toneSig });
    var p2 = sh.Pill({ text: 'STATIC', tone: 'danger' });
    globalThis._r = { ids: [b1, b2, b3, p1, p2], toneSig: toneSig, labelSig: labelSig };
  `);
  const r = vm.runInContext('_r', s.ctx);
  assert.equal(new Set(r.ids).size, 5, 'all 5 ids distinct');
  let tree = buildTree(s.messages);
  assert.equal(textChildren(tree, r.ids[3])[0].attrs[ATTR_TEXT], 'CONNECTED');
  assert.equal(textChildren(tree, r.ids[3])[0].attrs[ATTR_TEXT_COLOR], 0x40D8B0);

  vm.runInContext("_r.labelSig.set('ADVERTISING'); _r.toneSig.set('info');", s.ctx);
  tree = buildTree(s.messages);
  assert.equal(textChildren(tree, r.ids[3])[0].attrs[ATTR_TEXT], 'ADVERTISING');
  assert.equal(textChildren(tree, r.ids[3])[0].attrs[ATTR_TEXT_COLOR], 0xF2F7FB);
  assert.equal(tree.nodes.get(r.ids[1]).attrs[ATTR_BG_COLOR], 0xF2F7FB);
});

// 12. Read-only / no side effects on theme or top-level lume namespace.
check('12 repeated Badge calls leave lume.theme.get() unchanged and leak no top-level symbols', () => {
  const s = boot(`
    var beforeTheme = JSON.stringify(lume.theme.get());
    var beforeLumeKeys = Object.keys(lume).sort().join(',');
    var beforeShellKeys = Object.keys(lume.ui.shell).sort().join(',');
    lume.ui.shell.Badge({ value: 1 });
    lume.ui.shell.Badge({ value: 1 });
    var afterTheme = JSON.stringify(lume.theme.get());
    var afterLumeKeys = Object.keys(lume).sort().join(',');
    var afterShellKeys = Object.keys(lume.ui.shell).sort().join(',');
    globalThis._side = {
      beforeTheme: beforeTheme, afterTheme: afterTheme,
      beforeLumeKeys: beforeLumeKeys, afterLumeKeys: afterLumeKeys,
      beforeShellKeys: beforeShellKeys, afterShellKeys: afterShellKeys
    };
  `);
  const side = vm.runInContext('_side', s.ctx);
  assert.equal(side.afterTheme, side.beforeTheme);
  assert.equal(side.afterLumeKeys, side.beforeLumeKeys);
  assert.equal(side.afterShellKeys, side.beforeShellKeys);
});

// 13. Consumer app interactive flow + fallback guard when shell.Badge is absent.
check('13 badge_pill_demo interactive buttons and shell n/a fallback guard', () => {
  const appSrc = fs.readFileSync('examples/badge_pill_demo/app.js', 'utf8')
    .replace(/^\s*import\s+['"][^'"]+['"];?\s*\n/, '');
  const s = boot(appSrc);
  assert.equal(vm.runInContext('badgePillDemo.available', s.ctx), true);
  assert.equal(vm.runInContext('badgePillDemo.currentTone()', s.ctx), 'accent');
  assert.equal(vm.runInContext('badgePillDemo.connLabel()', s.ctx), 'CONNECTED');
  const toneBtn = vm.runInContext('badgePillDemo.toneBtn', s.ctx);
  const textBtn = vm.runInContext('badgePillDemo.textBtn', s.ctx);
  s.press(toneBtn);
  assert.equal(vm.runInContext('badgePillDemo.currentTone()', s.ctx), 'danger');
  s.press(textBtn);
  assert.equal(vm.runInContext('badgePillDemo.connLabel()', s.ctx), 'ADVERTISING');

  // Fallback without shell.Badge/Pill: must render 'shell n/a' without throwing.
  const fb = instrument(runApp(appSrc));
  assert.equal(vm.runInContext('badgePillDemo.available', fb.ctx), false);
  const fbTree = buildTree(fb.messages);
  assert.ok(fbTree.live.some(n => n.attrs[ATTR_TEXT] === 'shell n/a'), 'fallback text must render');
});

console.log('ALL r349_badge_pill CHECKS PASSED (' + cases + ' cases)');
