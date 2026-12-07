/* r353 host harness for lume.ui.shell.Card:
 * backward-compatible View style snapshot, reactive tone variants
 * (surface / accent / danger / success) with theme.set repaint,
 * padding/radius/gap nonnegative integer RangeError checks, theme.radius
 * default with 12 fallback, disabled opacity dimming + no-op onPress gating,
 * empty-card a11yLabel warn-once guard, malformed prop resilience, zero Canvas
 * budget, shell.dispose(id) idempotent cleanup, and card_demo consumer smoke.
 * Standalone CommonJS, no node --test.
 *
 *   node tests/r353_card.js
 *
 * Host logic and node-tree assertions only -- on-device AMOLED visuals and
 * touch feel stay deferred to board bring-up. */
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
const ATTR_PARENT = 6;
const ATTR_PADDING = 10;
const ATTR_GAP = 11;
const ATTR_RADIUS = 12;
const ATTR_OPACITY = 15;
const ATTR_TEXT_FONT = 55;

let cases = 0;
function check(name, fn) {
  fn();
  cases++;
  console.log('PASS r353_card ' + name);
}

const WARN_CAPTURE_SHIM =
  'globalThis.__warns=[];' +
  'console.warn=function(){__warns.push(Array.prototype.slice.call(arguments).join(" "));};';

function boot(appJs, options) {
  return runApp(WARN_CAPTURE_SHIM + '\n' + shell + '\n' + appJs, options);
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

// 1. Export, View root, defaults, zero Canvas.
check('1 exports shell.Card returning View node id with default metrics and 0 Canvas', () => {
  const s = boot(`
    globalThis._fnType = typeof lume.ui.shell.Card;
    globalThis._card = lume.ui.shell.Card({ children: [Text({ text: 'Hello' })] });
  `);
  assert.equal(vm.runInContext('_fnType', s.ctx), 'function');
  const id = vm.runInContext('_card', s.ctx);
  assert.equal(typeof id, 'number');
  assert.ok(id > 0);
  const tree = buildTree(s.messages);
  const node = tree.nodes.get(id);
  assert.ok(node, 'View node exists');
  assert.equal(node.kind, NODE_VIEW);
  assert.equal(node.attrs[ATTR_BG_COLOR], 0x132435);
  assert.equal(node.attrs[ATTR_RADIUS], 12);
  assert.equal(node.attrs[ATTR_PADDING], 16);
  assert.equal(node.attrs[ATTR_GAP], 12);
  assert.equal(tree.live.filter(n => n.kind === NODE_CANVAS).length, 0, 'zero Canvas nodes');
});

// 2. Backward compatibility: View spy snapshot matches original 7 style keys and p.style overrides all.
check('2 backward-compatible View style snapshot matches key-for-key and p.style overrides defaults', () => {
  const s = boot(`
    globalThis.__calls = [];
    var origView = View;
    View = function (props, children) {
      __calls.push({
        parent: props.parent,
        styleKeys: Object.keys(props.style),
        style: Object.assign({}, props.style),
        sameOnPress: props.onPress === globalThis._cb,
        childCount: Array.isArray(children) ? children.length : -1
      });
      return origView(props, children);
    };
    globalThis._hits = 0;
    globalThis._cb = function () { _hits++; };
    globalThis._root = origView({ style: { width: 480, height: 480 } });
    globalThis._t1 = Text({ text: 'A' });
    globalThis._c1 = lume.ui.shell.Card({
      parent: _root,
      onPress: _cb,
      children: [_t1]
    });
    globalThis._c2 = lume.ui.shell.Card({
      parent: _root,
      tone: 'accent',
      padding: 20,
      radius: 10,
      gap: 6,
      style: { background: '#123456', borderRadius: 4, padding: 8, gap: 2, x: 10, y: 20 },
      onPress: _cb,
      children: [Text({ text: 'B' })]
    });
  `);
  const calls = JSON.parse(vm.runInContext('JSON.stringify(__calls)', s.ctx));
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0].styleKeys, [
    'background', 'borderRadius', 'padding', 'gap', 'display', 'flexDirection', 'scroll'
  ]);
  assert.deepEqual(calls[0].style, {
    background: 'surface',
    borderRadius: 12,
    padding: 16,
    gap: 12,
    display: 'flex',
    flexDirection: 'column',
    scroll: 'none'
  });
  assert.equal(calls[0].sameOnPress, true);
  assert.equal(calls[0].childCount, 1);
  assert.deepEqual(calls[1].style, {
    background: '#123456',
    borderRadius: 4,
    padding: 8,
    gap: 2,
    display: 'flex',
    flexDirection: 'column',
    scroll: 'none',
    x: 10,
    y: 20
  });
  assert.equal(calls[1].sameOnPress, true);
  s.press(vm.runInContext('_c1', s.ctx));
  s.press(vm.runInContext('_c2', s.ctx));
  assert.equal(vm.runInContext('_hits', s.ctx), 2);
});

// 3. Surface tone keeps literal 'surface' token and repaints on lume.theme.set.
check('3 surface tone keeps literal surface token and repaints on lume.theme.set', () => {
  const s = boot(`
    globalThis._c = lume.ui.shell.Card({ tone: 'surface', children: [Text({ text: 'S' })] });
  `);
  const id = vm.runInContext('_c', s.ctx);
  let tree = buildTree(s.messages);
  assert.equal(tree.nodes.get(id).attrs[ATTR_BG_COLOR], 0x132435);

  vm.runInContext(`
    lume.theme.set({ colors: {
      bg: '#07111D', primary: '#07111D', surface: '#223344', surfaceAlt: '#1C3449',
      text: '#F2F7FB', textDim: '#9EB3C6', accent: '#40D8B0', danger: '#FF6B79', success: '#40D8B0'
    } });
  `, s.ctx);
  tree = buildTree(s.messages);
  assert.equal(tree.nodes.get(id).attrs[ATTR_BG_COLOR], 0x223344);
});

// 4. Accent tone uses theme colors.accent and repaints reactively on theme.set.
check('4 accent tone uses theme colors.accent and repaints reactively on lume.theme.set', () => {
  const s = boot(`
    globalThis._c = lume.ui.shell.Card({ tone: 'accent', children: [Text({ text: 'A' })] });
  `);
  const id = vm.runInContext('_c', s.ctx);
  let tree = buildTree(s.messages);
  assert.equal(tree.nodes.get(id).attrs[ATTR_BG_COLOR], 0x40D8B0);

  vm.runInContext(`
    lume.theme.set({ colors: {
      bg: '#07111D', primary: '#07111D', surface: '#132435', surfaceAlt: '#1C3449',
      text: '#F2F7FB', textDim: '#9EB3C6', accent: '#F59E0B', danger: '#FF6B79', success: '#40D8B0'
    } });
  `, s.ctx);
  tree = buildTree(s.messages);
  assert.equal(tree.nodes.get(id).attrs[ATTR_BG_COLOR], 0xF59E0B);
});

// 5. Danger tone uses theme colors.danger and repaints reactively on theme.set.
check('5 danger tone uses theme colors.danger and repaints reactively on lume.theme.set', () => {
  const s = boot(`
    globalThis._c = lume.ui.shell.Card({ tone: 'danger', children: [Text({ text: 'D' })] });
  `);
  const id = vm.runInContext('_c', s.ctx);
  let tree = buildTree(s.messages);
  assert.equal(tree.nodes.get(id).attrs[ATTR_BG_COLOR], 0xFF6B79);

  vm.runInContext(`
    lume.theme.set({ colors: {
      bg: '#07111D', primary: '#07111D', surface: '#132435', surfaceAlt: '#1C3449',
      text: '#F2F7FB', textDim: '#9EB3C6', accent: '#40D8B0', danger: '#E03344', success: '#40D8B0'
    } });
  `, s.ctx);
  tree = buildTree(s.messages);
  assert.equal(tree.nodes.get(id).attrs[ATTR_BG_COLOR], 0xE03344);
});

// 6. Success tone uses theme colors.success and repaints reactively on theme.set.
check('6 success tone uses theme colors.success and repaints reactively on lume.theme.set', () => {
  const s = boot(`
    globalThis._c = lume.ui.shell.Card({ tone: 'success', children: [Text({ text: 'OK' })] });
  `);
  const id = vm.runInContext('_c', s.ctx);
  let tree = buildTree(s.messages);
  assert.equal(tree.nodes.get(id).attrs[ATTR_BG_COLOR], 0x40D8B0);

  vm.runInContext(`
    lume.theme.set({ colors: {
      bg: '#07111D', primary: '#07111D', surface: '#132435', surfaceAlt: '#1C3449',
      text: '#F2F7FB', textDim: '#9EB3C6', accent: '#40D8B0', danger: '#FF6B79', success: '#22C55E'
    } });
  `, s.ctx);
  tree = buildTree(s.messages);
  assert.equal(tree.nodes.get(id).attrs[ATTR_BG_COLOR], 0x22C55E);
});

// 7. Unknown or non-string tone throws TypeError.
check('7 unknown tone string or non-string throws TypeError', () => {
  const s = boot(`
    function errName(val) {
      try { lume.ui.shell.Card({ tone: val, a11yLabel: 'X' }); return 'NONE'; }
      catch (e) { return e.name; }
    }
    globalThis._errs = [
      errName('warning'),
      errName('primary'),
      errName('neutral'),
      errName(''),
      errName(123),
      errName(null),
      errName(true)
    ];
  `);
  assert.deepEqual(
    JSON.parse(vm.runInContext('JSON.stringify(_errs)', s.ctx)),
    ['TypeError', 'TypeError', 'TypeError', 'TypeError', 'TypeError', 'TypeError', 'TypeError']
  );
});

// 8. padding, radius, gap accept nonnegative integers (including 0) and throw RangeError otherwise.
check('8 padding, radius and gap accept 0/positive ints and throw RangeError on invalid values', () => {
  const s = boot(`
    globalThis._zero = lume.ui.shell.Card({ padding: 0, radius: 0, gap: 0, a11yLabel: 'Zero' });
    globalThis._custom = lume.ui.shell.Card({ padding: 24, radius: 8, gap: 6, a11yLabel: 'Custom' });
    function catchErr(fn) {
      try { fn(); return 'NONE'; }
      catch (e) { return e.name + ':' + e.message; }
    }
    var bad = [-1, 1.5, NaN, Infinity, -Infinity, '16', null];
    globalThis._padErrs = bad.map(function (v) {
      return catchErr(function () { lume.ui.shell.Card({ padding: v, a11yLabel: 'X' }); });
    });
    globalThis._radErrs = bad.map(function (v) {
      return catchErr(function () { lume.ui.shell.Card({ radius: v, a11yLabel: 'X' }); });
    });
    globalThis._gapErrs = bad.map(function (v) {
      return catchErr(function () { lume.ui.shell.Card({ gap: v, a11yLabel: 'X' }); });
    });
  `);
  const tree = buildTree(s.messages);
  const z = tree.nodes.get(vm.runInContext('_zero', s.ctx));
  assert.equal(z.attrs[ATTR_PADDING], 0);
  assert.equal(z.attrs[ATTR_RADIUS], 0);
  assert.equal(z.attrs[ATTR_GAP], 0);
  const c = tree.nodes.get(vm.runInContext('_custom', s.ctx));
  assert.equal(c.attrs[ATTR_PADDING], 24);
  assert.equal(c.attrs[ATTR_RADIUS], 8);
  assert.equal(c.attrs[ATTR_GAP], 6);

  const padErrs = JSON.parse(vm.runInContext('JSON.stringify(_padErrs)', s.ctx));
  const radErrs = JSON.parse(vm.runInContext('JSON.stringify(_radErrs)', s.ctx));
  const gapErrs = JSON.parse(vm.runInContext('JSON.stringify(_gapErrs)', s.ctx));
  for (const e of padErrs) assert.equal(e, 'RangeError:lume: Card padding must be nonnegative integer');
  for (const e of radErrs) assert.equal(e, 'RangeError:lume: Card radius must be nonnegative integer');
  for (const e of gapErrs) assert.equal(e, 'RangeError:lume: Card gap must be nonnegative integer');
});

// 9. radius defaults to theme.radius when defined and falls back to 12 when undefined.
check('9 radius defaults to lume.theme.get().radius when defined and falls back to 12 when undefined', () => {
  const s = boot(`
    lume.theme.set({
      colors: { surface: '#132435', bg: '#07111D', text: '#F2F7FB' },
      radius: 6
    });
    globalThis._c6 = lume.ui.shell.Card({ a11yLabel: 'R6' });
    lume.theme.set({
      colors: { surface: '#132435', bg: '#07111D', text: '#F2F7FB' }
    });
    globalThis._c12 = lume.ui.shell.Card({ a11yLabel: 'R12' });
  `);
  const tree = buildTree(s.messages);
  assert.equal(tree.nodes.get(vm.runInContext('_c6', s.ctx)).attrs[ATTR_RADIUS], 6);
  assert.equal(tree.nodes.get(vm.runInContext('_c12', s.ctx)).attrs[ATTR_RADIUS], 12);
});

// 10. disabled:true dims opacity to 0.45 and replaces onPress with a no-op so callback never fires.
check('10 disabled sets opacity 0.45 and passes no-op onPress to View so caller callback never fires', () => {
  const s = boot(`
    globalThis._spyHits = 0;
    globalThis._origCb = function () { _spyHits++; };
    globalThis._seen = null;
    var origView = View;
    View = function (props, children) {
      _seen = {
        opacity: props.style.opacity,
        onPressType: typeof props.onPress,
        isOrigCb: props.onPress === _origCb
      };
      return origView(props, children);
    };
    globalThis._card = lume.ui.shell.Card({
      tone: 'danger',
      disabled: true,
      a11yLabel: 'Locked',
      onPress: _origCb
    });
  `);
  const seen = JSON.parse(vm.runInContext('JSON.stringify(_seen)', s.ctx));
  assert.equal(seen.opacity, 0.45);
  assert.equal(seen.onPressType, 'function', 'View receives a no-op callback');
  assert.equal(seen.isOrigCb, false, 'View must NOT receive original onPress while disabled');

  const id = vm.runInContext('_card', s.ctx);
  const tree = buildTree(s.messages);
  assert.equal(tree.nodes.get(id).attrs[ATTR_BG_COLOR], 0xFF6B79);
  assert.equal(tree.nodes.get(id).attrs[ATTR_OPACITY], Math.round(0.45 * 255));

  s.press(id);
  s.press(id);
  assert.equal(vm.runInContext('_spyHits', s.ctx), 0, 'disabled card press must not invoke onPress');
});

// 11. disabled:false vs disabled:true toggles press dispatch and opacity cleanly.
check('11 disabled:false restores active onPress dispatch without opacity dimming', () => {
  const s = boot(`
    globalThis._hits = 0;
    function cb() { _hits++; }
    globalThis._cDis = lume.ui.shell.Card({ tone: 'accent', disabled: true, a11yLabel: 'Off', onPress: cb });
    globalThis._cEn = lume.ui.shell.Card({ tone: 'accent', disabled: false, a11yLabel: 'On', onPress: cb });
  `);
  const cDis = vm.runInContext('_cDis', s.ctx);
  const cEn = vm.runInContext('_cEn', s.ctx);
  const tree = buildTree(s.messages);
  assert.equal(tree.nodes.get(cDis).attrs[ATTR_OPACITY], Math.round(0.45 * 255));
  assert.equal(tree.nodes.get(cEn).attrs[ATTR_OPACITY], undefined);

  s.press(cDis);
  assert.equal(vm.runInContext('_hits', s.ctx), 0);
  s.press(cEn);
  assert.equal(vm.runInContext('_hits', s.ctx), 1);
  s.press(cEn);
  assert.equal(vm.runInContext('_hits', s.ctx), 2);
});

// 12. Missing both children and a11yLabel warns once via console.warn and still renders.
check('12 empty Card without a11yLabel warns exactly once and renders valid View nodes', () => {
  const s = boot(`
    globalThis._ids = [
      lume.ui.shell.Card(),
      lume.ui.shell.Card({}),
      lume.ui.shell.Card({ children: [], a11yLabel: '' })
    ];
  `);
  const ids = JSON.parse(vm.runInContext('JSON.stringify(_ids)', s.ctx));
  const warns = JSON.parse(vm.runInContext('JSON.stringify(__warns)', s.ctx));
  assert.equal(warns.length, 1, 'console.warn must fire exactly once');
  assert.match(warns[0], /Card/i);
  const tree = buildTree(s.messages);
  for (const id of ids) {
    assert.ok(id > 0);
    assert.equal(tree.nodes.get(id).kind, NODE_VIEW);
  }
});

// 13. Providing children or a11yLabel produces zero warnings and keeps onPress intact.
check('13 Card with children or nonempty a11yLabel produces zero warnings and keeps onPress working', () => {
  const s = boot(`
    globalThis._hits = 0;
    globalThis._c1 = lume.ui.shell.Card({
      children: [Text({ text: 'Filled' })],
      onPress: function () { _hits++; }
    });
    globalThis._c2 = lume.ui.shell.Card({
      a11yLabel: 'Empty placeholder',
      onPress: function () { _hits += 10; }
    });
  `);
  const warns = JSON.parse(vm.runInContext('JSON.stringify(__warns)', s.ctx));
  assert.equal(warns.length, 0);
  s.press(vm.runInContext('_c1', s.ctx));
  s.press(vm.runInContext('_c2', s.ctx));
  assert.equal(vm.runInContext('_hits', s.ctx), 11);
});

// 14. Malformed props degrade without throwing (non-object p, non-array children, bad onPress/style).
check('14 malformed props and non-array children degrade cleanly without throwing', () => {
  const s = boot(`
    globalThis._ids = [
      lume.ui.shell.Card(null),
      lume.ui.shell.Card(42),
      lume.ui.shell.Card([]),
      lume.ui.shell.Card({ a11yLabel: 'BadKids', children: 'not-an-array', onPress: 'nope', style: [1, 2] })
    ];
  `);
  const ids = JSON.parse(vm.runInContext('JSON.stringify(_ids)', s.ctx));
  const tree = buildTree(s.messages);
  for (const id of ids) {
    assert.equal(typeof id, 'number');
    assert.ok(id > 0);
    const n = tree.nodes.get(id);
    assert.equal(n.kind, NODE_VIEW);
    assert.equal(n.children.length, 0);
  }
});

// 15. shell.dispose(id) unregisters effects/press, removes node, and is strictly idempotent.
check('15 shell.dispose(id) removes Card, stops post-dispose theme repaints and presses, and is idempotent', () => {
  const s = boot(`
    globalThis._hits = 0;
    globalThis._c = lume.ui.shell.Card({
      tone: 'accent',
      a11yLabel: 'Disposable',
      onPress: function () { _hits++; }
    });
  `);
  const id = vm.runInContext('_c', s.ctx);
  s.press(id);
  assert.equal(vm.runInContext('_hits', s.ctx), 1);

  vm.runInContext('lume.ui.shell.dispose(_c); lume.ui.shell.dispose(_c);', s.ctx);
  const removes = s.messages.filter(m => m[0] === 'remove' && m[1] === id);
  assert.equal(removes.length, 1, 'second dispose must be a no-op');

  const before = s.messages.length;
  vm.runInContext(`
    lume.theme.set({ colors: {
      bg: '#000000', primary: '#000000', surface: '#111111', surfaceAlt: '#222222',
      text: '#FFFFFF', textDim: '#AAAAAA', accent: '#123456', danger: '#654321', success: '#22C55E'
    } });
  `, s.ctx);
  const postAttr = s.messages.slice(before).filter(m => m[0] === 'attr' && m[1] === id);
  assert.equal(postAttr.length, 0, 'disposed Card must not receive post-dispose theme repaints');

  s.press(id);
  assert.equal(vm.runInContext('_hits', s.ctx), 1, 'disposed Card must not dispatch press');
});

// 16. Consumer app examples/card_demo/app.js full interaction + theme repaint + card n/a fallback.
check('16 card_demo four tones, disabled LOCKED card, tap counter, TOGGLE THEME repaint, and card n/a fallback', () => {
  const demoSrc = fs.readFileSync('examples/card_demo/app.js', 'utf8')
    .replace(/^import\s+['"][^'"]+['"];?\s*\n/, '');
  const s = boot(demoSrc);
  const tree = buildTree(s.messages);
  assert.equal(tree.live.filter(n => n.kind === NODE_CANVAS).length, 0, 'demo uses 0 Canvas');
  assert.equal(vm.runInContext('__warns.length', s.ctx), 0, 'demo emits zero console.warn');

  // Font size discipline: strictly 14 / 20 / 32 only.
  for (const n of tree.live) {
    if (n.kind === NODE_TEXT && n.attrs[ATTR_TEXT_FONT] !== undefined) {
      assert.ok([14, 20, 32].includes(n.attrs[ATTR_TEXT_FONT]),
        'unexpected fontSize ' + n.attrs[ATTR_TEXT_FONT]);
    }
  }

  const surfId = vm.runInContext('cardDemo.surfaceCard', s.ctx);
  const accId = vm.runInContext('cardDemo.accentCard', s.ctx);
  const danId = vm.runInContext('cardDemo.dangerCard', s.ctx);
  const sucId = vm.runInContext('cardDemo.successCard', s.ctx);
  const themeBtn = vm.runInContext('cardDemo.toggleThemeBtn', s.ctx);
  const resetBtn = vm.runInContext('cardDemo.resetBtn', s.ctx);

  // Initial OCEAN colors + disabled opacity on dangerCard.
  assert.equal(tree.nodes.get(surfId).attrs[ATTR_BG_COLOR], 0x132435);
  assert.equal(tree.nodes.get(accId).attrs[ATTR_BG_COLOR], 0x40D8B0);
  assert.equal(tree.nodes.get(danId).attrs[ATTR_BG_COLOR], 0xFF6B79);
  assert.equal(tree.nodes.get(danId).attrs[ATTR_OPACITY], Math.round(0.45 * 255));
  assert.equal(tree.nodes.get(sucId).attrs[ATTR_BG_COLOR], 0x40D8B0);

  // Tap enabled cards -> pressCount increments; tap disabled LOCKED card -> unchanged.
  s.press(surfId);
  assert.equal(vm.runInContext('cardDemo.pressCount()', s.ctx), 1);
  assert.equal(vm.runInContext('cardDemo.lastEvent()', s.ctx), 'SURFACE #1');

  s.press(danId);
  s.press(danId);
  assert.equal(vm.runInContext('cardDemo.pressCount()', s.ctx), 1, 'disabled dangerCard must not increment');
  assert.equal(vm.runInContext('cardDemo.lastEvent()', s.ctx), 'SURFACE #1');

  s.press(accId);
  s.press(sucId);
  assert.equal(vm.runInContext('cardDemo.pressCount()', s.ctx), 3);
  assert.equal(vm.runInContext('cardDemo.lastEvent()', s.ctx), 'SUCCESS #3');

  // TOGGLE THEME -> EMBER repaints all 4 cards live.
  s.press(themeBtn);
  assert.equal(vm.runInContext('cardDemo.themeIdx()', s.ctx), 1);
  const t2 = buildTree(s.messages);
  assert.equal(t2.nodes.get(surfId).attrs[ATTR_BG_COLOR], 0x241B30);
  assert.equal(t2.nodes.get(accId).attrs[ATTR_BG_COLOR], 0xF59E0B);
  assert.equal(t2.nodes.get(danId).attrs[ATTR_BG_COLOR], 0xF43F5E);
  assert.equal(t2.nodes.get(sucId).attrs[ATTR_BG_COLOR], 0x22C55E);

  // TOGGLE THEME again -> restores OCEAN.
  s.press(themeBtn);
  assert.equal(vm.runInContext('cardDemo.themeIdx()', s.ctx), 0);
  const t3 = buildTree(s.messages);
  assert.equal(t3.nodes.get(surfId).attrs[ATTR_BG_COLOR], 0x132435);
  assert.equal(t3.nodes.get(accId).attrs[ATTR_BG_COLOR], 0x40D8B0);
  assert.equal(t3.nodes.get(danId).attrs[ATTR_BG_COLOR], 0xFF6B79);
  assert.equal(t3.nodes.get(sucId).attrs[ATTR_BG_COLOR], 0x40D8B0);

  // RESET clears pressCount.
  s.press(resetBtn);
  assert.equal(vm.runInContext('cardDemo.pressCount()', s.ctx), 0);
  assert.equal(vm.runInContext('cardDemo.lastEvent()', s.ctx), 'READY');

  // Fallback when shell.Card (or shell namespace) is unavailable -> renders 'card n/a'.
  const sNoCard = boot('delete lume.ui.shell.Card;\n' + demoSrc);
  const fbTree1 = buildTree(sNoCard.messages);
  assert.ok(
    fbTree1.live.find(n => n.kind === NODE_TEXT && n.attrs[ATTR_TEXT] === 'card n/a'),
    'missing shell.Card renders card n/a fallback'
  );
  const sNoShell = boot('delete lume.ui.shell;\n' + demoSrc);
  const fbTree2 = buildTree(sNoShell.messages);
  assert.ok(
    fbTree2.live.find(n => n.kind === NODE_TEXT && n.attrs[ATTR_TEXT] === 'card n/a'),
    'missing lume.ui.shell renders card n/a fallback'
  );
});

console.log('ALL r353_card CHECKS PASSED (' + cases + ' cases)');
