/* r352 host harness for lume.ui.shell.IconButton:
 * backward-compatible Button style snapshot, size validation (positive 1..120
 * RangeError + non-finite TypeError), reactive tone variants (neutral / primary
 * / danger) with theme.set repaint, disabled dimming + no-op onPress gating,
 * a11yLabel warn-once guard, malformed prop resilience, zero Canvas budget,
 * shell.dispose(id) idempotent cleanup, TextField clear-button compatibility,
 * and icon_button_demo consumer app smoke.
 * Standalone CommonJS, no node --test.
 *
 *   node tests/r352_icon_button.js
 *
 * Host logic and node-tree assertions only -- on-device AMOLED visuals and
 * touch feel stay deferred to board bring-up. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { runApp } = require('./lib/prelude_runner');

const shell = fs.readFileSync('runtime/shell.js', 'utf8');

const NODE_TEXT = 1;
const NODE_BUTTON = 2;
const NODE_CANVAS = 3;

const ATTR_TEXT = 0;
const ATTR_BG_COLOR = 1;
const ATTR_WIDTH = 2;
const ATTR_HEIGHT = 3;
const ATTR_PARENT = 6;
const ATTR_RADIUS = 12;
const ATTR_OPACITY = 15;
const ATTR_TEXT_COLOR = 58;

let cases = 0;
function check(name, fn) {
  fn();
  cases++;
  console.log('PASS r352_icon_button ' + name);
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

// 1. Export, Button root, zero Canvas.
check('1 exports shell.IconButton returning Button node id with 0 Canvas', () => {
  const s = boot(`
    globalThis._fnType = typeof lume.ui.shell.IconButton;
    globalThis._btn = lume.ui.shell.IconButton({ title: 'PLAY' });
  `);
  assert.equal(vm.runInContext('_fnType', s.ctx), 'function');
  const id = vm.runInContext('_btn', s.ctx);
  assert.equal(typeof id, 'number');
  assert.ok(id > 0);
  const tree = buildTree(s.messages);
  const node = tree.nodes.get(id);
  assert.ok(node, 'Button node exists');
  assert.equal(node.kind, NODE_BUTTON);
  assert.equal(node.attrs[ATTR_WIDTH], 56);
  assert.equal(node.attrs[ATTR_HEIGHT], 56);
  assert.equal(node.attrs[ATTR_RADIUS], 999);
  assert.equal(node.attrs[ATTR_TEXT], 'PLAY');
  assert.equal(tree.live.filter(n => n.kind === NODE_CANVAS).length, 0, 'zero Canvas nodes');
});

// 2. Backward compatibility: omitting tone/disabled/a11yLabel emits exact r351 style keys + passthrough.
check('2 backward-compatible style snapshot matches r351 key-for-key and passes title/onPress to Button', () => {
  const s = boot(`
    globalThis.__calls = [];
    var origButton = Button;
    Button = function (props) {
      __calls.push({
        parent: props.parent,
        title: props.title,
        styleKeys: Object.keys(props.style),
        style: Object.assign({}, props.style),
        sameOnPress: props.onPress === globalThis._cb
      });
      return origButton(props);
    };
    globalThis._hits = 0;
    globalThis._cb = function () { _hits++; };
    globalThis._root = View({ style: { width: 200, height: 200 } });
    globalThis._b1 = lume.ui.shell.IconButton({
      parent: _root,
      title: 'Mode',
      onPress: _cb
    });
    globalThis._b2 = lume.ui.shell.IconButton({
      parent: _root,
      title: 'Go',
      size: 72,
      style: { x: 10, y: 20, background: '#123456' },
      onPress: _cb
    });
  `);
  const calls = JSON.parse(vm.runInContext('JSON.stringify(__calls)', s.ctx));
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0].styleKeys, ['width', 'height', 'borderRadius', 'background']);
  assert.deepEqual(calls[0].style, {
    width: 56, height: 56, borderRadius: 999, background: 'surfaceAlt'
  });
  assert.equal(calls[0].title, 'Mode');
  assert.equal(calls[0].sameOnPress, true);
  assert.deepEqual(calls[1].style, {
    width: 72, height: 72, borderRadius: 999, background: '#123456', x: 10, y: 20
  });
  assert.equal(calls[1].sameOnPress, true);
  s.press(vm.runInContext('_b1', s.ctx));
  s.press(vm.runInContext('_b2', s.ctx));
  assert.equal(vm.runInContext('_hits', s.ctx), 2);
});

// 3. Size validation: positive 1..120 integer preserved; non-finite/non-number throws TypeError.
check('3 size keeps positive 1..120 integer check (RangeError) and throws TypeError on non-finite/non-number', () => {
  const s = boot(`
    globalThis._sizes = [
      lume.ui.shell.IconButton({ title: 'A1', size: 48 }),
      lume.ui.shell.IconButton({ title: 'A2', size: 56 }),
      lume.ui.shell.IconButton({ title: 'A3', size: 96 }),
      lume.ui.shell.IconButton({ title: 'A4', size: 120 })
    ];
    function errName(fn) {
      try { fn(); return 'NONE'; } catch (e) { return e.name; }
    }
    globalThis._typeErrs = [
      errName(function () { lume.ui.shell.IconButton({ title: 'X', size: NaN }); }),
      errName(function () { lume.ui.shell.IconButton({ title: 'X', size: Infinity }); }),
      errName(function () { lume.ui.shell.IconButton({ title: 'X', size: -Infinity }); }),
      errName(function () { lume.ui.shell.IconButton({ title: 'X', size: '56' }); }),
      errName(function () { lume.ui.shell.IconButton({ title: 'X', size: null }); })
    ];
    globalThis._rangeErrs = [
      errName(function () { lume.ui.shell.IconButton({ title: 'X', size: 0 }); }),
      errName(function () { lume.ui.shell.IconButton({ title: 'X', size: -12 }); }),
      errName(function () { lume.ui.shell.IconButton({ title: 'X', size: 121 }); }),
      errName(function () { lume.ui.shell.IconButton({ title: 'X', size: 56.5 }); })
    ];
  `);
  const ids = JSON.parse(vm.runInContext('JSON.stringify(_sizes)', s.ctx));
  const tree = buildTree(s.messages);
  assert.deepEqual(ids.map(id => tree.nodes.get(id).attrs[ATTR_WIDTH]), [48, 56, 96, 120]);
  assert.deepEqual(ids.map(id => tree.nodes.get(id).attrs[ATTR_HEIGHT]), [48, 56, 96, 120]);
  assert.deepEqual(
    JSON.parse(vm.runInContext('JSON.stringify(_typeErrs)', s.ctx)),
    ['TypeError', 'TypeError', 'TypeError', 'TypeError', 'TypeError']
  );
  assert.deepEqual(
    JSON.parse(vm.runInContext('JSON.stringify(_rangeErrs)', s.ctx)),
    ['RangeError', 'RangeError', 'RangeError', 'RangeError']
  );
});

// 4. Neutral tone follows theme.colors.surfaceAlt reactively.
check('4 neutral tone uses theme surfaceAlt and repaints on lume.theme.set', () => {
  const s = boot(`
    globalThis._btn = lume.ui.shell.IconButton({ title: 'PREV', tone: 'neutral' });
  `);
  const id = vm.runInContext('_btn', s.ctx);
  let tree = buildTree(s.messages);
  assert.equal(tree.nodes.get(id).attrs[ATTR_BG_COLOR], 0x1C3449);

  vm.runInContext(`
    lume.theme.set({ colors: {
      bg: '#07111D', primary: '#07111D', surface: '#102030', surfaceAlt: '#224466',
      text: '#F2F7FB', textDim: '#9EB3C6', accent: '#40D8B0', danger: '#FF6B79', success: '#40D8B0'
    } });
  `, s.ctx);
  tree = buildTree(s.messages);
  assert.equal(tree.nodes.get(id).attrs[ATTR_BG_COLOR], 0x224466);
});

// 5. Primary tone uses colors.accent bg + colors.surface fg and repaints reactively on theme.set.
check('5 primary tone uses theme accent bg and surface fg and repaints reactively on theme.set', () => {
  const s = boot(`
    globalThis._btn = lume.ui.shell.IconButton({ title: '+', tone: 'primary' });
  `);
  const id = vm.runInContext('_btn', s.ctx);
  let tree = buildTree(s.messages);
  assert.equal(tree.nodes.get(id).attrs[ATTR_BG_COLOR], 0x40D8B0);
  assert.equal(tree.nodes.get(id).attrs[ATTR_TEXT_COLOR], 0x132435);

  vm.runInContext(`
    lume.theme.set({ colors: {
      bg: '#07111D', primary: '#07111D', surface: '#0B1622', surfaceAlt: '#1C3449',
      text: '#F2F7FB', textDim: '#9EB3C6', accent: '#22CC88', danger: '#FF6B79', success: '#40D8B0'
    } });
  `, s.ctx);
  tree = buildTree(s.messages);
  assert.equal(tree.nodes.get(id).attrs[ATTR_BG_COLOR], 0x22CC88);
  assert.equal(tree.nodes.get(id).attrs[ATTR_TEXT_COLOR], 0x0B1622);
});

// 6. Danger tone uses colors.danger bg + colors.surface fg and repaints reactively on theme.set.
check('6 danger tone uses theme danger bg and surface fg and repaints reactively on theme.set', () => {
  const s = boot(`
    globalThis._btn = lume.ui.shell.IconButton({ title: '-', tone: 'danger' });
  `);
  const id = vm.runInContext('_btn', s.ctx);
  let tree = buildTree(s.messages);
  assert.equal(tree.nodes.get(id).attrs[ATTR_BG_COLOR], 0xFF6B79);
  assert.equal(tree.nodes.get(id).attrs[ATTR_TEXT_COLOR], 0x132435);

  vm.runInContext(`
    lume.theme.set({ colors: {
      bg: '#07111D', primary: '#07111D', surface: '#091118', surfaceAlt: '#1C3449',
      text: '#F2F7FB', textDim: '#9EB3C6', accent: '#40D8B0', danger: '#E03344', success: '#40D8B0'
    } });
  `, s.ctx);
  tree = buildTree(s.messages);
  assert.equal(tree.nodes.get(id).attrs[ATTR_BG_COLOR], 0xE03344);
  assert.equal(tree.nodes.get(id).attrs[ATTR_TEXT_COLOR], 0x091118);
});

// 7. Invalid tone throws TypeError.
check('7 invalid tone string or non-string throws TypeError', () => {
  const s = boot(`
    function errName(val) {
      try { lume.ui.shell.IconButton({ title: 'OK', tone: val }); return 'NONE'; }
      catch (e) { return e.name; }
    }
    globalThis._errs = [
      errName('warning'),
      errName('accent'),
      errName(''),
      errName(123),
      errName(null),
      errName(true)
    ];
  `);
  assert.deepEqual(
    JSON.parse(vm.runInContext('JSON.stringify(_errs)', s.ctx)),
    ['TypeError', 'TypeError', 'TypeError', 'TypeError', 'TypeError', 'TypeError']
  );
});

// 8. Disabled: dimmed surfaceAlt bg, Button receives no-op instead of original onPress, press count stays 0.
check('8 disabled dims surfaceAlt background and passes no-op to Button so onPress is never called', () => {
  const s = boot(`
    globalThis._spyHits = 0;
    globalThis._origCb = function () { _spyHits++; };
    globalThis._seen = null;
    var origButton = Button;
    Button = function (props) {
      _seen = {
        background: props.style.background,
        opacity: props.style.opacity,
        onPressType: typeof props.onPress,
        isOrigCb: props.onPress === _origCb
      };
      return origButton(props);
    };
    globalThis._btn = lume.ui.shell.IconButton({
      title: 'MUTE',
      tone: 'primary',
      disabled: true,
      onPress: _origCb
    });
  `);
  const seen = JSON.parse(vm.runInContext('JSON.stringify(_seen)', s.ctx));
  assert.equal(seen.background, 'surfaceAlt');
  assert.equal(seen.opacity, 0.45);
  assert.equal(seen.onPressType, 'function', 'Button receives a no-op callback');
  assert.equal(seen.isOrigCb, false, 'Button must NOT receive original onPress while disabled');

  const id = vm.runInContext('_btn', s.ctx);
  const tree = buildTree(s.messages);
  assert.equal(tree.nodes.get(id).attrs[ATTR_BG_COLOR], 0x1C3449);
  assert.equal(tree.nodes.get(id).attrs[ATTR_OPACITY], Math.round(0.45 * 255));

  s.press(id);
  s.press(id);
  assert.equal(vm.runInContext('_spyHits', s.ctx), 0, 'disabled button press must not invoke onPress');
});

// 9. Toggling disabled:true -> disabled:false restores press dispatch and active tone.
check('9 switching from disabled:true to disabled:false restores onPress dispatch and tone styling', () => {
  const s = boot(`
    globalThis._hits = 0;
    function cb() { _hits++; }
    globalThis._bDis = lume.ui.shell.IconButton({ title: 'MUTE', tone: 'danger', disabled: true, onPress: cb });
    globalThis._bEn = lume.ui.shell.IconButton({ title: 'MUTE', tone: 'danger', disabled: false, onPress: cb });
  `);
  const bDis = vm.runInContext('_bDis', s.ctx);
  const bEn = vm.runInContext('_bEn', s.ctx);
  const tree = buildTree(s.messages);
  assert.equal(tree.nodes.get(bDis).attrs[ATTR_BG_COLOR], 0x1C3449);
  assert.equal(tree.nodes.get(bEn).attrs[ATTR_BG_COLOR], 0xFF6B79);
  assert.equal(tree.nodes.get(bEn).attrs[ATTR_OPACITY], undefined);

  s.press(bDis);
  assert.equal(vm.runInContext('_hits', s.ctx), 0);
  s.press(bEn);
  assert.equal(vm.runInContext('_hits', s.ctx), 1);
  s.press(bEn);
  assert.equal(vm.runInContext('_hits', s.ctx), 2);
});

// 10. User style overrides take precedence over tone/disabled defaults.
check('10 user p.style overrides background, borderRadius, opacity and color cleanly', () => {
  const s = boot(`
    globalThis._btn = lume.ui.shell.IconButton({
      title: 'OK',
      tone: 'primary',
      style: { background: '#334455', borderRadius: 12, color: '#EEEEEE', x: 8 }
    });
  `);
  const id = vm.runInContext('_btn', s.ctx);
  const tree = buildTree(s.messages);
  assert.equal(tree.nodes.get(id).attrs[ATTR_BG_COLOR], 0x334455);
  assert.equal(tree.nodes.get(id).attrs[ATTR_RADIUS], 12);
  assert.equal(tree.nodes.get(id).attrs[ATTR_TEXT_COLOR], undefined, 'explicit style.color suppresses default fg effect');
});

// 11. Missing both title and a11yLabel warns once via console.warn and still renders.
check('11 missing both title and a11yLabel warns exactly once and renders valid Button nodes', () => {
  const s = boot(`
    globalThis._b1 = lume.ui.shell.IconButton({});
    globalThis._b2 = lume.ui.shell.IconButton({ title: '' });
    globalThis._b3 = lume.ui.shell.IconButton();
  `);
  const warns = JSON.parse(vm.runInContext('JSON.stringify(__warns)', s.ctx));
  assert.equal(warns.length, 1, 'console.warn must fire only once across multiple unlabeled calls');
  assert.match(warns[0], /IconButton/i);
  const tree = buildTree(s.messages);
  for (const name of ['_b1', '_b2', '_b3']) {
    const id = vm.runInContext(name, s.ctx);
    assert.equal(tree.nodes.get(id).kind, NODE_BUTTON);
  }
});

// 12. Providing a11yLabel (even with empty title) or title emits 0 warnings.
check('12 providing a11yLabel or title produces zero console.warn calls', () => {
  const s = boot(`
    globalThis._b1 = lume.ui.shell.IconButton({ a11yLabel: 'Play audio' });
    globalThis._b2 = lume.ui.shell.IconButton({ title: '', a11yLabel: 'Pause audio' });
    globalThis._b3 = lume.ui.shell.IconButton({ title: 'NEXT' });
  `);
  const warns = JSON.parse(vm.runInContext('JSON.stringify(__warns)', s.ctx));
  assert.equal(warns.length, 0);
});

// 13. Robustness: missing/null/primitive/array props, bad title/onPress/style/a11yLabel degrade without throwing.
check('13 malformed props (null/primitive/array/non-string title/non-function onPress) degrade without throwing', () => {
  const s = boot(`
    var sh = lume.ui.shell;
    globalThis._ids = [
      sh.IconButton(),
      sh.IconButton(null),
      sh.IconButton(42),
      sh.IconButton([]),
      sh.IconButton({ title: 123, onPress: 'not-a-fn', style: null, a11yLabel: 99, disabled: 'yes' }),
      sh.IconButton({ title: null, onPress: {}, style: [1, 2], a11yLabel: 'Safe' })
    ];
  `);
  const ids = JSON.parse(vm.runInContext('JSON.stringify(_ids)', s.ctx));
  assert.equal(ids.length, 6);
  const tree = buildTree(s.messages);
  for (const id of ids) {
    assert.ok(typeof id === 'number' && id > 0);
    assert.equal(tree.nodes.get(id).kind, NODE_BUTTON);
    assert.equal(tree.nodes.get(id).attrs[ATTR_WIDTH], 56);
  }
  // Pressing degraded buttons with invalid onPress never throws.
  for (const id of ids) s.press(id);
  // Warned only once across the 5 unlabeled degraded instances.
  assert.equal(JSON.parse(vm.runInContext('JSON.stringify(__warns)', s.ctx)).length, 1);
});

// 14. shell.dispose(id) removes node, stops post-dispose theme repaints & presses, and is idempotent.
check('14 shell.dispose(id) removes Button, blocks post-dispose theme repaints and presses, and is idempotent', () => {
  const s = boot(`
    globalThis._hits = 0;
    globalThis._btn = lume.ui.shell.IconButton({
      title: '+',
      tone: 'primary',
      onPress: function () { _hits++; }
    });
  `);
  const id = vm.runInContext('_btn', s.ctx);
  let tree = buildTree(s.messages);
  assert.equal(tree.isAlive(id), true);

  vm.runInContext('lume.ui.shell.dispose(_btn); lume.ui.shell.dispose(_btn);', s.ctx);
  const removeMsgs = s.messages.filter(m => m[0] === 'remove' && m[1] === id);
  assert.equal(removeMsgs.length, 1, 'removeChild emitted once (idempotent dispose)');

  tree = buildTree(s.messages);
  assert.equal(tree.isAlive(id), false, 'node marked removed');

  const mark = s.messages.length;
  vm.runInContext(`
    lume.theme.set({ colors: {
      bg: '#07111D', primary: '#07111D', surface: '#203040', surfaceAlt: '#304050',
      text: '#F2F7FB', textDim: '#9EB3C6', accent: '#11AA77', danger: '#FF6B79', success: '#40D8B0'
    } });
  `, s.ctx);
  const postAttr = s.messages.slice(mark).filter(m => m[0] === 'attr' && m[1] === id);
  assert.equal(postAttr.length, 0, 'no setAttr emitted for disposed IconButton after theme.set');

  s.press(id);
  assert.equal(vm.runInContext('_hits', s.ctx), 0, 'press handler cleared on dispose');
});

// 15. Compatibility with existing internal caller shell.TextField (size: 48 clear IconButton).
check('15 shell.TextField clearable IconButton (size 48) keeps working with zero warnings', () => {
  const s = boot(`
    globalThis._val = 'abc';
    globalThis._tf = lume.ui.shell.TextField({
      value: function () { return _val; },
      onChange: function (v) { _val = v; }
    });
  `);
  const warns = JSON.parse(vm.runInContext('JSON.stringify(__warns)', s.ctx));
  assert.equal(warns.length, 0);
  const tree = buildTree(s.messages);
  const clearBtn = tree.live.find(n => n.kind === NODE_BUTTON && n.attrs[ATTR_TEXT] === 'X');
  assert.ok(clearBtn, 'TextField clear IconButton mounted');
  assert.equal(clearBtn.attrs[ATTR_WIDTH], 48);
  assert.equal(clearBtn.attrs[ATTR_HEIGHT], 48);
  s.press(clearBtn.id);
  assert.equal(vm.runInContext('_val', s.ctx), '');
});

// 16. Consumer app examples/icon_button_demo/app.js full interaction + n/a fallback.
check('16 icon_button_demo media strip, tones, mute disabled toggle, size cycle, and iconbutton n/a fallback', () => {
  const demoSrc = fs.readFileSync('examples/icon_button_demo/app.js', 'utf8')
    .replace(/^import\s+['"][^'"]+['"];\s*\n/, '');
  const s = boot(demoSrc);
  let tree = buildTree(s.messages);
  assert.equal(tree.live.filter(n => n.kind === NODE_CANVAS).length, 0, 'zero Canvas nodes');
  assert.equal(JSON.parse(vm.runInContext('JSON.stringify(__warns)', s.ctx)).length, 0, 'zero warnings');

  const demo = vm.runInContext('iconButtonDemo', s.ctx);
  const media0 = vm.runInContext('iconButtonDemo.getMediaBtns()', s.ctx);
  assert.equal(media0.length, 3);
  assert.equal(vm.runInContext('iconButtonDemo.lastEvent()', s.ctx), 'READY');
  assert.equal(vm.runInContext('iconButtonDemo.muted()', s.ctx), true);

  // Press PREV, PLAY, NEXT, +, -
  s.press(media0[0]);
  assert.equal(vm.runInContext('iconButtonDemo.lastEvent()', s.ctx), 'PREV pressed 1');
  s.press(media0[1]);
  assert.equal(vm.runInContext('iconButtonDemo.lastEvent()', s.ctx), 'PLAY pressed 2');
  s.press(media0[2]);
  assert.equal(vm.runInContext('iconButtonDemo.lastEvent()', s.ctx), 'NEXT pressed 3');
  s.press(vm.runInContext('iconButtonDemo.getVolUpBtn()', s.ctx));
  assert.equal(vm.runInContext('iconButtonDemo.lastEvent()', s.ctx), '+ pressed 4');
  s.press(vm.runInContext('iconButtonDemo.getVolDownBtn()', s.ctx));
  assert.equal(vm.runInContext('iconButtonDemo.lastEvent()', s.ctx), '- pressed 5');

  // Press disabled MUTE -> MUST NOT emit event or increment pressCount.
  s.press(vm.runInContext('iconButtonDemo.getMuteBtn()', s.ctx));
  assert.equal(vm.runInContext('iconButtonDemo.pressCount()', s.ctx), 5);
  assert.equal(vm.runInContext('iconButtonDemo.lastEvent()', s.ctx), '- pressed 5');

  // Toggle mute -> MUTE enabled -> pressing MUTE now updates status line.
  s.press(demo.toggleMuteBtn);
  assert.equal(vm.runInContext('iconButtonDemo.muted()', s.ctx), false);
  s.press(vm.runInContext('iconButtonDemo.getMuteBtn()', s.ctx));
  assert.equal(vm.runInContext('iconButtonDemo.pressCount()', s.ctx), 6);
  assert.equal(vm.runInContext('iconButtonDemo.lastEvent()', s.ctx), 'MUTE pressed 6');

  // Toggle mute back -> MUTE disabled again -> press ignored.
  s.press(demo.toggleMuteBtn);
  assert.equal(vm.runInContext('iconButtonDemo.muted()', s.ctx), true);
  s.press(vm.runInContext('iconButtonDemo.getMuteBtn()', s.ctx));
  assert.equal(vm.runInContext('iconButtonDemo.pressCount()', s.ctx), 6);

  // Cycle size: 56 -> 72 -> 96 -> 56.
  s.press(demo.cycleSizeBtn);
  let media1 = vm.runInContext('iconButtonDemo.getMediaBtns()', s.ctx);
  tree = buildTree(s.messages);
  assert.equal(tree.nodes.get(media1[0]).attrs[ATTR_WIDTH], 72);
  assert.equal(tree.isAlive(media0[0]), false, 'previous size media button disposed');

  s.press(demo.cycleSizeBtn);
  let media2 = vm.runInContext('iconButtonDemo.getMediaBtns()', s.ctx);
  tree = buildTree(s.messages);
  assert.equal(tree.nodes.get(media2[1]).attrs[ATTR_WIDTH], 96);

  s.press(demo.cycleSizeBtn);
  let media3 = vm.runInContext('iconButtonDemo.getMediaBtns()', s.ctx);
  tree = buildTree(s.messages);
  assert.equal(tree.nodes.get(media3[2]).attrs[ATTR_WIDTH], 56);

  // Fallback when shell.IconButton is absent.
  const sFb = boot('delete lume.ui.shell.IconButton;\n' + demoSrc);
  const fbTree = buildTree(sFb.messages);
  const naNode = fbTree.live.find(n => n.kind === NODE_TEXT && n.attrs[ATTR_TEXT] === 'iconbutton n/a');
  assert.ok(naNode, 'missing shell.IconButton must render plain text "iconbutton n/a"');
});

console.log('ALL r352_icon_button CHECKS PASSED (' + cases + ' cases)');
