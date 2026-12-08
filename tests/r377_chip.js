/* r377 host harness for lume.ui.shell.Chip & lume.ui.shell.ChipGroup:
 * controlled selectable/removable filter chip pills and flow-wrapping
 * single/multiple chip groups built purely from View + Text nodes (pill
 * borderRadius:999, scroll:'none' on all Views, longMode:'dots' on all Texts,
 * sm 28px/12px/pad10 & md 36px/14px/pad14 + minTouch:true 48x48 floor,
 * selected accent fill + luminance-contrasted text, unselected surfaceAlt +
 * textDim, removable ASCII 'x' +18px slot with independent onRemove, controlled
 * onPress(!selected) with zero internal state flip, ChipGroup flow wrapping by
 * maxWidth with flex-column of left-aligned flex-row lines, 1..12 items,
 * unique keys, single/multiple + allowDeselect, non-mutating new arrays,
 * bad-item skipping, disabled 0-handler textDim, theme hex literalization with
 * 0 owned effects, idempotent shell.dispose(root), zero Canvas/timers/effects/
 * extra onPause, zero C/prelude changes).
 * Standalone CommonJS, no node --test.
 *
 *   node tests/r377_chip.js
 *
 * Host logic and node-tree assertions only -- on-device AMOLED visuals, pill
 * radius rendering and CST9220 touch feel stay deferred to board bring-up. */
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
const ATTR_FLEX_MAIN_ALIGN = 8;
const ATTR_FLEX_CROSS_ALIGN = 9;
const ATTR_GAP = 11;
const ATTR_RADIUS = 12;
const ATTR_BORDER_COLOR = 14;
const ATTR_X = 18;
const ATTR_Y = 19;
const ATTR_SCROLL_DIR = 20;
const ATTR_PAD_RIGHT = 31;
const ATTR_PAD_LEFT = 33;
const ATTR_TEXT_LONG_MODE = 54;
const ATTR_TEXT_FONT = 55;
const ATTR_TEXT_COLOR = 58;

const BG = 0x07111D;
const TEXT = 0xF2F7FB;
const TEXT_DIM = 0x9EB3C6;
const ACCENT = 0x40D8B0;
const DANGER = 0xFF6B79;
const SURFACE_ALT = 0x1C3449;

let cases = 0;
function check(name, fn) {
  fn();
  cases++;
  console.log('PASS r377_chip ' + name);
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

function inspectChip(tree, chipId) {
  const root = tree.nodes.get(chipId);
  const kids = directChildren(tree, chipId);
  const labelText = kids.find(k => k.kind === NODE_TEXT) || null;
  const removeBtn = kids.find(k => k.kind === NODE_VIEW) || null;
  const removeText = removeBtn ? (directChildren(tree, removeBtn.id)[0] || null) : null;
  return { root, labelText, removeBtn, removeText };
}

function inspectGroup(tree, groupId) {
  const root = tree.nodes.get(groupId);
  const rows = directChildren(tree, groupId);
  const chips = [];
  const rowChips = rows.map(row => {
    const line = directChildren(tree, row.id).map(c => inspectChip(tree, c.id));
    chips.push(...line);
    return line;
  });
  return { root, rows, rowChips, chips };
}

// 1. Export existence, no helper leaks, and zero-resource invariants.
check('1 exports shell.Chip & shell.ChipGroup with View roots, no leaked helpers, 0 Canvas/timers/effects/onPause', () => {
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
    globalThis._chipType = typeof lume.ui.shell.Chip;
    globalThis._groupType = typeof lume.ui.shell.ChipGroup;
    globalThis._chipEnum = Object.prototype.propertyIsEnumerable.call(lume.ui.shell, 'Chip');
    globalThis._groupEnum = Object.prototype.propertyIsEnumerable.call(lume.ui.shell, 'ChipGroup');
    globalThis._leaks = [
      'chipContrastColor', 'chipEstimateWidth', 'chipGroupNonNegInt', 'chipGroupResolveWidth'
    ].filter(function (k) { return k in lume.ui.shell; });
    globalThis._c = lume.ui.shell.Chip({ label: 'WiFi', selected: true, onPress: function () {} });
    globalThis._g = lume.ui.shell.ChipGroup({
      items: [{ key: 'a', label: 'Alpha' }, { key: 'b', label: 'Beta' }],
      selected: ['a'],
      onChange: function () {}
    });
    globalThis._effectsAfter = __allEffects.length;
  `);
  assert.equal(s.ctx._err, undefined, 'unexpected error: ' + s.ctx._err);
  assert.equal(s.ctx._chipType, 'function');
  assert.equal(s.ctx._groupType, 'function');
  assert.equal(s.ctx._chipEnum, true);
  assert.equal(s.ctx._groupEnum, true);
  assert.deepEqual(Array.from(s.ctx._leaks), [], 'no private helpers leaked onto shell');
  assert.equal(s.ctx._pauseAdds, 0, 'zero extra onPause subscriptions');
  assert.equal(s.ctx._timers, 0, 'zero timers');
  assert.equal(s.ctx._effectsAfter - s.ctx._effectsBefore, 0, 'zero owned effects');
  const t = buildTree(s.messages);
  assert.equal(t.nodes.get(s.ctx._c).kind, NODE_VIEW);
  assert.equal(t.nodes.get(s.ctx._g).kind, NODE_VIEW);
  assert.equal(t.live.filter(n => n.kind === NODE_CANVAS).length, 0, 'zero Canvas nodes');
});

// 2. Chip defaults, sm/md sizing, minTouch:true, width formula and pill borderRadius.
check('2 Chip applies md/sm sizes, width formula, pill radius 999, longMode:dots and minTouch:true floor', () => {
  const s = boot(`
    globalThis._md = lume.ui.shell.Chip({ label: 'Audio' });
    globalThis._sm = lume.ui.shell.Chip({ label: 'Audio', size: 'sm' });
    globalThis._mt = lume.ui.shell.Chip({ label: 'OK', size: 'sm', minTouch: true });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);

  const md = inspectChip(t, s.ctx._md);
  // 'Audio' (5 chars) at 14px: ceil(5 * 14 * 0.62) + 2*14 = 44 + 28 = 72
  assert.equal(md.root.attrs[ATTR_WIDTH], Math.ceil(5 * 14 * 0.62) + 28);
  assert.equal(md.root.attrs[ATTR_HEIGHT], 36);
  assert.equal(md.root.attrs[ATTR_RADIUS], 999);
  assert.equal(md.root.attrs[ATTR_PAD_LEFT], 14);
  assert.equal(md.root.attrs[ATTR_PAD_RIGHT], 14);
  assert.equal(md.root.attrs[ATTR_SCROLL_DIR], 0);
  assert.equal(md.labelText.attrs[ATTR_TEXT], 'Audio');
  assert.equal(md.labelText.attrs[ATTR_TEXT_FONT], 14);
  assert.equal(md.labelText.attrs[ATTR_TEXT_LONG_MODE], 1, 'dots');
  assert.equal(md.removeBtn, null);

  const sm = inspectChip(t, s.ctx._sm);
  // 'Audio' (5 chars) at 12px: ceil(5 * 12 * 0.62) + 2*10 = 38 + 20 = 58
  assert.equal(sm.root.attrs[ATTR_WIDTH], Math.ceil(5 * 12 * 0.62) + 20);
  assert.equal(sm.root.attrs[ATTR_HEIGHT], 28);
  assert.equal(sm.root.attrs[ATTR_PAD_LEFT], 10);
  assert.equal(sm.root.attrs[ATTR_PAD_RIGHT], 10);
  assert.equal(sm.labelText.attrs[ATTR_TEXT_FONT], 12);

  const mt = inspectChip(t, s.ctx._mt);
  assert.equal(mt.root.attrs[ATTR_HEIGHT], 48, 'minTouch raises height to 48');
  assert.equal(mt.root.attrs[ATTR_WIDTH], 48, 'minTouch raises short label width to 48');
});

// 3. Chip unselected vs selected colors and custom color contrast.
check('3 Chip renders unselected surfaceAlt/textDim, selected accent/contrast, and custom color contrast', () => {
  const s = boot(`
    globalThis._off = lume.ui.shell.Chip({ label: 'Off', selected: false });
    globalThis._on = lume.ui.shell.Chip({ label: 'On', selected: true });
    globalThis._danger = lume.ui.shell.Chip({ label: 'Alert', selected: true, color: 'danger' });
    globalThis._darkHex = lume.ui.shell.Chip({ label: 'Dark', selected: true, color: '#112233' });
    globalThis._brightHex = lume.ui.shell.Chip({ label: 'Warm', selected: true, color: '#FFCC00' });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);

  const off = inspectChip(t, s.ctx._off);
  assert.equal(off.root.attrs[ATTR_BG_COLOR], SURFACE_ALT);
  assert.equal(off.labelText.attrs[ATTR_TEXT_COLOR], TEXT_DIM);

  const on = inspectChip(t, s.ctx._on);
  assert.equal(on.root.attrs[ATTR_BG_COLOR], ACCENT);
  assert.equal(on.labelText.attrs[ATTR_TEXT_COLOR], BG, 'bright accent uses dark bg contrast text');

  const danger = inspectChip(t, s.ctx._danger);
  assert.equal(danger.root.attrs[ATTR_BG_COLOR], DANGER);
  assert.equal(danger.labelText.attrs[ATTR_TEXT_COLOR], BG);

  const darkHex = inspectChip(t, s.ctx._darkHex);
  assert.equal(darkHex.root.attrs[ATTR_BG_COLOR], 0x112233);
  assert.equal(darkHex.labelText.attrs[ATTR_TEXT_COLOR], TEXT, 'dark custom color switches to light text');

  const brightHex = inspectChip(t, s.ctx._brightHex);
  assert.equal(brightHex.root.attrs[ATTR_BG_COLOR], 0xFFCC00);
  assert.equal(brightHex.labelText.attrs[ATTR_TEXT_COLOR], BG);
});

// 4. Chip removable:true adds +18px width, ASCII 'x' slot, independent onRemove vs onPress.
check('4 Chip removable:true adds +18px width, renders ASCII x slot and triggers onRemove independently', () => {
  const s = boot(`
    globalThis._events = [];
    globalThis._plain = lume.ui.shell.Chip({ label: 'WiFi' });
    globalThis._rem = lume.ui.shell.Chip({
      label: 'WiFi',
      selected: true,
      removable: true,
      onPress: function (next) { _events.push(['press', next]); },
      onRemove: function () { _events.push(['remove']); }
    });
    globalThis._remNoCb = lume.ui.shell.Chip({
      label: 'Tag',
      removable: true,
      onPress: function () {},
      onRemove: 'not-a-fn'
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);

  const plain = inspectChip(t, s.ctx._plain);
  const rem = inspectChip(t, s.ctx._rem);
  assert.equal(rem.root.attrs[ATTR_WIDTH], plain.root.attrs[ATTR_WIDTH] + 18, 'removable adds +18px');
  assert.ok(rem.removeBtn, 'remove button View present');
  assert.ok(rem.removeText, 'remove Text present');
  assert.equal(rem.removeText.attrs[ATTR_TEXT], 'x');
  assert.equal(rem.removeText.attrs[ATTR_TEXT_COLOR], BG);
  assert.equal(rem.removeText.attrs[ATTR_TEXT_LONG_MODE], 1, 'dots');
  assert.equal(t.pressSet.has(rem.root.id), true);
  assert.equal(t.pressSet.has(rem.removeBtn.id), true);

  vm.runInContext(
    '__lume_dispatchPress(' + rem.root.id + ');' +
    '__lume_dispatchPress(' + rem.removeBtn.id + ');',
    s.ctx
  );
  assert.deepEqual(JSON.parse(JSON.stringify(s.ctx._events)), [['press', false], ['remove']]);

  const remNoCb = inspectChip(t, s.ctx._remNoCb);
  assert.equal(t.pressSet.has(remNoCb.root.id), true);
  assert.equal(t.pressSet.has(remNoCb.removeBtn.id), false, 'non-function onRemove attaches 0 handler');
});

// 5. Chip controlled onPress(!selected) never flips internal state; disabled/bad-cb attach 0 handlers.
check('5 Chip onPress reports toggled target state without internal flip and guards disabled/bad callbacks', () => {
  const s = boot(`
    globalThis._gotOff = [];
    globalThis._gotOn = [];
    globalThis._disHits = 0;
    globalThis._cOff = lume.ui.shell.Chip({
      label: 'BLE',
      selected: false,
      onPress: function (v) { _gotOff.push(v); }
    });
    globalThis._cOn = lume.ui.shell.Chip({
      label: 'BLE',
      selected: true,
      onPress: function (v) { _gotOn.push(v); }
    });
    globalThis._cBadCb = lume.ui.shell.Chip({
      label: 'NoCb',
      onPress: 'nope'
    });
    globalThis._cDis = lume.ui.shell.Chip({
      label: 'Locked',
      selected: true,
      disabled: true,
      removable: true,
      onPress: function () { _disHits++; },
      onRemove: function () { _disHits++; }
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);

  vm.runInContext(
    '__lume_dispatchPress(_cOff); __lume_dispatchPress(_cOff);' +
    '__lume_dispatchPress(_cOn); __lume_dispatchPress(_cOn);',
    s.ctx
  );
  assert.deepEqual(Array.from(s.ctx._gotOff), [true, true], 'unselected repeatedly reports true');
  assert.deepEqual(Array.from(s.ctx._gotOn), [false, false], 'selected repeatedly reports false');
  assert.equal(t.pressSet.has(s.ctx._cBadCb), false, 'non-function onPress attaches 0 handler');

  const dis = inspectChip(t, s.ctx._cDis);
  assert.equal(dis.root.attrs[ATTR_BG_COLOR], SURFACE_ALT);
  assert.equal(dis.labelText.attrs[ATTR_TEXT_COLOR], TEXT_DIM);
  for (const n of subtreeNodes(t, s.ctx._cDis)) {
    assert.equal(t.pressSet.has(n.id), false, 'disabled Chip attaches 0 handlers');
  }
  vm.runInContext(
    '__lume_dispatchPress(' + dis.root.id + '); __lume_dispatchPress(' + dis.removeBtn.id + ');',
    s.ctx
  );
  assert.equal(s.ctx._disHits, 0);
});

// 6. Chip bad props (empty View) vs invalid label/size (TypeError).
check('6 Chip returns legal empty View for null/non-object props and throws TypeError on bad label/size', () => {
  const s = boot(`
    globalThis._empties = [
      lume.ui.shell.Chip(),
      lume.ui.shell.Chip(null),
      lume.ui.shell.Chip(42),
      lume.ui.shell.Chip('bad'),
      lume.ui.shell.Chip([])
    ];
    function catchErr(fn) {
      try { fn(); return { name: 'NONE', msg: '' }; }
      catch (e) { return { name: e.name, msg: String(e.message) }; }
    }
    globalThis._noLabel = catchErr(function () { lume.ui.shell.Chip({}); });
    globalThis._emptyLabel = catchErr(function () { lume.ui.shell.Chip({ label: '' }); });
    globalThis._numLabel = catchErr(function () { lume.ui.shell.Chip({ label: 123 }); });
    globalThis._badSize = catchErr(function () { lume.ui.shell.Chip({ label: 'Ok', size: 'lg' }); });
    globalThis._numSize = catchErr(function () { lume.ui.shell.Chip({ label: 'Ok', size: 14 }); });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  for (const id of s.ctx._empties) {
    const n = t.nodes.get(id);
    assert.equal(n.kind, NODE_VIEW);
    assert.equal(n.attrs[ATTR_WIDTH], 0);
    assert.equal(n.attrs[ATTR_HEIGHT], 0);
    assert.equal(n.attrs[ATTR_RADIUS], 0);
    assert.equal(n.attrs[ATTR_SCROLL_DIR], 0);
    assert.equal(n.children.length, 0);
  }
  assert.equal(s.ctx._noLabel.name, 'TypeError');
  assert.equal(s.ctx._emptyLabel.name, 'TypeError');
  assert.equal(s.ctx._numLabel.name, 'TypeError');
  assert.equal(s.ctx._badSize.name, 'TypeError');
  assert.ok(s.ctx._badSize.msg.includes('sm') && s.ctx._badSize.msg.includes('md'),
    'size TypeError lists allowed values: ' + s.ctx._badSize.msg);
  assert.equal(s.ctx._numSize.name, 'TypeError');
});

// 7. Chip custom theme literalization (0 owned effects), style escape-hatch & structural invariants.
check('7 Chip literalizes custom theme & style colors with 0 owned effects and honors style escape-hatch', () => {
  const s = boot(`
    lume.theme.set({
      colors: {
        bg: '#080C10', primary: '#080C10', surface: '#141B22', surfaceAlt: '#222C36',
        text: '#FFFFFF', textDim: '#8899AA', accent: '#33DD99', danger: '#EE3344', success: '#33DD99'
      },
      radius: 12,
      fontScale: 1
    });
    globalThis._effBefore = __allEffects.length;
    globalThis._p = View({ style: { width: 300, height: 100, borderRadius: 0 } });
    globalThis._c = lume.ui.shell.Chip({
      parent: _p,
      label: 'Custom',
      selected: true,
      removable: true,
      style: {
        x: 12, y: 16, width: 140, height: 42,
        background: 'danger', borderColor: 'accent', borderRadius: 8
      }
    });
    globalThis._cBgAlias = lume.ui.shell.Chip({
      label: 'Alias',
      style: { backgroundColor: '#224466' }
    });
    globalThis._effAfter = __allEffects.length;
  `);
  assert.equal(s.ctx._err, undefined);
  assert.equal(s.ctx._effAfter - s.ctx._effBefore, 0, 'zero owned effects');
  const t = buildTree(s.messages);
  const c = inspectChip(t, s.ctx._c);
  assert.equal(c.root.parent, s.ctx._p);
  assert.equal(c.root.attrs[ATTR_X], 12);
  assert.equal(c.root.attrs[ATTR_Y], 16);
  assert.equal(c.root.attrs[ATTR_WIDTH], 140);
  assert.equal(c.root.attrs[ATTR_HEIGHT], 42);
  assert.equal(c.root.attrs[ATTR_BG_COLOR], 0xEE3344);
  assert.equal(c.root.attrs[ATTR_BORDER_COLOR], 0x33DD99);
  assert.equal(c.root.attrs[ATTR_RADIUS], 8);
  assert.equal(t.nodes.get(s.ctx._cBgAlias).attrs[ATTR_BG_COLOR], 0x224466);

  for (const n of subtreeNodes(t, s.ctx._c)) {
    assert.equal(n.attrs[ATTR_SCROLL_DIR], 0, 'scroll:none on node ' + n.id);
    if (n.kind === NODE_VIEW) {
      assert.equal(typeof n.attrs[ATTR_RADIUS], 'number', 'explicit borderRadius on View ' + n.id);
    } else if (n.kind === NODE_TEXT) {
      assert.equal(n.attrs[ATTR_TEXT_LONG_MODE], 1, 'longMode:dots on Text ' + n.id);
    }
  }
});

// 8. Chip shell.dispose(root) cleans subtree, blocks post-dispose presses, idempotent.
check('8 Chip shell.dispose(root) removes subtree, blocks post-dispose presses and is idempotent', () => {
  const s = boot(`
    globalThis._hits = 0;
    globalThis._c = lume.ui.shell.Chip({
      label: 'Tag',
      removable: true,
      onPress: function () { _hits++; },
      onRemove: function () { _hits++; }
    });
    globalThis._empty = lume.ui.shell.Chip(null);
  `);
  assert.equal(s.ctx._err, undefined);
  const t1 = buildTree(s.messages);
  const c = inspectChip(t1, s.ctx._c);
  const ids = subtreeNodes(t1, s.ctx._c).map(n => n.id);
  assert.equal(ids.length, 4, 'root + label + removeBtn + removeText');

  vm.runInContext('__lume_dispatchPress(' + c.root.id + ');', s.ctx);
  assert.equal(s.ctx._hits, 1);

  vm.runInContext('lume.ui.shell.dispose(_c);', s.ctx);
  const lenAfterFirst = s.messages.length;
  vm.runInContext('lume.ui.shell.dispose(_c);', s.ctx);
  assert.equal(s.messages.length, lenAfterFirst, 'second dispose emits 0 messages');

  vm.runInContext('lume.ui.shell.dispose(_empty); lume.ui.shell.dispose(_empty);', s.ctx);
  const t2 = buildTree(s.messages);
  for (const id of ids) {
    assert.equal(t2.isAlive(id), false, 'node ' + id + ' removed');
  }
  assert.equal(t2.isAlive(s.ctx._empty), false);

  vm.runInContext(
    '__lume_dispatchPress(' + c.root.id + '); __lume_dispatchPress(' + c.removeBtn.id + ');',
    s.ctx
  );
  assert.equal(s.ctx._hits, 1, 'post-dispose presses blocked');
});

// 9. ChipGroup single mode: keeps first matching key and replaces on click without mutating input.
check('9 ChipGroup single mode takes first matching key and replaces selection with new array', () => {
  const s = boot(`
    globalThis._initial = Object.freeze(['b', 'c']);
    globalThis._out = [];
    globalThis._g = lume.ui.shell.ChipGroup({
      mode: 'single',
      items: [
        { key: 'a', label: 'Alpha' },
        { key: 'b', label: 'Beta' },
        { key: 'c', label: 'Gamma' }
      ],
      selected: _initial,
      onChange: function (next) { _out.push({ next: next, sameRef: next === _initial }); }
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const g = inspectGroup(t, s.ctx._g);
  assert.equal(g.chips.length, 3);
  assert.equal(g.chips[0].root.attrs[ATTR_BG_COLOR], SURFACE_ALT, 'a unselected');
  assert.equal(g.chips[1].root.attrs[ATTR_BG_COLOR], ACCENT, 'b selected (first match)');
  assert.equal(g.chips[2].root.attrs[ATTR_BG_COLOR], SURFACE_ALT, 'c ignored in single mode');

  vm.runInContext('__lume_dispatchPress(' + g.chips[2].root.id + ');', s.ctx);
  const out = JSON.parse(JSON.stringify(s.ctx._out));
  assert.deepEqual(out, [{ next: ['c'], sameRef: false }]);
  assert.deepEqual(Array.from(s.ctx._initial), ['b', 'c'], 'caller selected array untouched');
});

// 10. ChipGroup single mode allowDeselect:true (default) vs allowDeselect:false.
check('10 ChipGroup single mode honors allowDeselect true (clears) and false (retains key)', () => {
  const s = boot(`
    globalThis._outTrue = [];
    globalThis._outFalse = [];
    var items = [{ key: 'a', label: 'One' }, { key: 'b', label: 'Two' }];
    globalThis._gTrue = lume.ui.shell.ChipGroup({
      mode: 'single',
      items: items,
      selected: ['a'],
      onChange: function (next) { _outTrue.push(next); }
    });
    globalThis._gFalse = lume.ui.shell.ChipGroup({
      mode: 'single',
      allowDeselect: false,
      items: items,
      selected: ['a'],
      onChange: function (next) { _outFalse.push(next); }
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const gT = inspectGroup(t, s.ctx._gTrue);
  const gF = inspectGroup(t, s.ctx._gFalse);

  vm.runInContext(
    '__lume_dispatchPress(' + gT.chips[0].root.id + ');' +
    '__lume_dispatchPress(' + gF.chips[0].root.id + ');',
    s.ctx
  );
  assert.deepEqual(JSON.parse(JSON.stringify(s.ctx._outTrue)), [[]], 'allowDeselect:true clears');
  assert.deepEqual(JSON.parse(JSON.stringify(s.ctx._outFalse)), [['a']], 'allowDeselect:false retains');
});

// 11. ChipGroup multiple mode (default): add/remove keys, non-mutation, non-array selected -> [].
check('11 ChipGroup multiple mode adds/removes keys cleanly without mutating frozen inputs', () => {
  const s = boot(`
    globalThis._sel = Object.freeze(['a', 'c']);
    globalThis._items = Object.freeze([
      Object.freeze({ key: 'a', label: 'WiFi' }),
      Object.freeze({ key: 'b', label: 'BLE' }),
      Object.freeze({ key: 'c', label: 'NFC' })
    ]);
    globalThis._events = [];
    globalThis._g = lume.ui.shell.ChipGroup({
      items: _items,
      selected: _sel,
      onChange: function (next) { _events.push({ next: next, sameRef: next === _sel }); }
    });
    globalThis._gNonArr = lume.ui.shell.ChipGroup({
      items: _items,
      selected: 'not-an-array',
      onChange: function (next) { _events.push({ nonArr: next }); }
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const g = inspectGroup(t, s.ctx._g);
  assert.equal(g.chips[0].root.attrs[ATTR_BG_COLOR], ACCENT);
  assert.equal(g.chips[1].root.attrs[ATTR_BG_COLOR], SURFACE_ALT);
  assert.equal(g.chips[2].root.attrs[ATTR_BG_COLOR], ACCENT);

  const gNA = inspectGroup(t, s.ctx._gNonArr);
  for (const ch of gNA.chips) {
    assert.equal(ch.root.attrs[ATTR_BG_COLOR], SURFACE_ALT, 'non-array selected treated as []');
  }

  vm.runInContext(
    '__lume_dispatchPress(' + g.chips[1].root.id + ');' +
    '__lume_dispatchPress(' + g.chips[0].root.id + ');' +
    '__lume_dispatchPress(' + gNA.chips[0].root.id + ');',
    s.ctx
  );
  assert.deepEqual(JSON.parse(JSON.stringify(s.ctx._events)), [
    { next: ['a', 'c', 'b'], sameRef: false },
    { next: ['c'], sameRef: false },
    { nonArr: ['a'] }
  ]);
  assert.deepEqual(Array.from(s.ctx._sel), ['a', 'c'], 'caller selected array untouched');
});

// 12. ChipGroup missing/non-function onChange attaches 0 press handlers.
check('12 ChipGroup attaches 0 press handlers when onChange is missing or non-function', () => {
  const s = boot(`
    var items = [{ key: 'a', label: 'One' }, { key: 'b', label: 'Two' }];
    globalThis._gNone = lume.ui.shell.ChipGroup({ items: items, selected: ['a'] });
    globalThis._gBad = lume.ui.shell.ChipGroup({ items: items, selected: ['a'], onChange: 'bad' });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  for (const id of [s.ctx._gNone, s.ctx._gBad]) {
    const sub = subtreeNodes(t, id);
    const handlers = sub.filter(n => t.pressSet.has(n.id));
    assert.equal(handlers.length, 0, '0 press handlers without valid onChange');
  }
});

// 13. ChipGroup flow wrapping, row count/height, gap/rowGap, maxWidth resolution & oversized chip clamp.
check('13 ChipGroup wraps rows by maxWidth, computes exact height with gap/rowGap and resolves width chain', () => {
  const s = boot(`
    var items = [
      { key: 'k1', label: 'Wireless' },
      { key: 'k2', label: 'Bluetooth' },
      { key: 'k3', label: 'Sensors' },
      { key: 'k4', label: 'Storage' },
      { key: 'k5', label: 'Battery' }
    ];
    // Each chip at md (14px, padX 14):
    // Wireless (8): ceil(8*14*0.62)+28 = 70+28 = 98
    // Bluetooth (9): ceil(9*14*0.62)+28 = 79+28 = 107
    // Sensors (7): ceil(7*14*0.62)+28 = 61+28 = 89
    // Storage (7): 89
    // Battery (7): 89
    // At maxWidth 240, gap 8:
    //   Row 0: 98 + 8 + 107 = 213 <= 240 (2 chips)
    //   Row 1: 89 + 8 + 89 = 186 <= 240 (2 chips)
    //   Row 2: 89 (1 chip) -> 3 rows, height = 3*36 + 2*12 = 132
    globalThis._gWrap = lume.ui.shell.ChipGroup({
      items: items, maxWidth: 240, gap: 8, rowGap: 12
    });
    // At maxWidth 448, gap 8:
    //   Row 0: 98 + 8 + 107 + 8 + 89 + 8 + 89 = 407 <= 448 (4 chips)
    //   Row 1: 89 (1 chip) -> 2 rows, height = 2*36 + 8 = 80
    globalThis._gWide = lume.ui.shell.ChipGroup({
      items: items, maxWidth: 448
    });
    // Oversized single chip clamps to maxWidth 100
    globalThis._gClamp = lume.ui.shell.ChipGroup({
      items: [{ key: 'long', label: 'SuperLongFilterLabelName' }],
      maxWidth: 100
    });
    // Width chain: maxWidth > style.width > declared[parent].width > __lumeScreen.w > 448
    globalThis._p320 = View({ style: { width: 320, height: 100, borderRadius: 0 } });
    var one = [{ key: 'x', label: 'Tag' }];
    globalThis._wMax = lume.ui.shell.ChipGroup({ parent: _p320, maxWidth: 220, style: { width: 280 }, items: one });
    globalThis._wStyle = lume.ui.shell.ChipGroup({ parent: _p320, style: { width: 280 }, items: one });
    globalThis._wParent = lume.ui.shell.ChipGroup({ parent: _p320, items: one });
    globalThis.__lumeScreen = { w: 466, h: 466 };
    globalThis._wScreen = lume.ui.shell.ChipGroup({ items: one });
    globalThis.__lumeScreen = undefined;
    globalThis._wDefault = lume.ui.shell.ChipGroup({ items: one });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);

  const gw = inspectGroup(t, s.ctx._gWrap);
  assert.equal(gw.root.attrs[ATTR_FLEX_FLOW], 1, 'root flexDirection: column');
  assert.equal(gw.root.attrs[ATTR_WIDTH], 240);
  assert.equal(gw.rows.length, 3, 'wrapped into 3 rows at maxWidth 240');
  assert.deepEqual(gw.rowChips.map(r => r.length), [2, 2, 1]);
  assert.equal(gw.root.attrs[ATTR_HEIGHT], 3 * 36 + 2 * 12, 'height = 3*36 + 2*12 = 132');
  assert.equal(gw.root.attrs[ATTR_GAP], 12, 'root gap equals rowGap');
  for (const row of gw.rows) {
    assert.equal(row.attrs[ATTR_FLEX_FLOW], 0, 'row flexDirection: row');
    assert.equal(row.attrs[ATTR_FLEX_MAIN_ALIGN], 0, 'row left-aligned');
    assert.equal(row.attrs[ATTR_GAP], 8, 'row gap equals gap');
    assert.equal(row.attrs[ATTR_HEIGHT], 36);
  }

  const gwide = inspectGroup(t, s.ctx._gWide);
  assert.equal(gwide.rows.length, 2, 'wrapped into 2 rows at maxWidth 448');
  assert.deepEqual(gwide.rowChips.map(r => r.length), [4, 1]);
  assert.equal(gwide.root.attrs[ATTR_HEIGHT], 2 * 36 + 8, 'height = 2*36 + 8 = 80');

  const gclamp = inspectGroup(t, s.ctx._gClamp);
  assert.equal(gclamp.chips[0].root.attrs[ATTR_WIDTH], 100, 'oversized chip clamped to maxWidth');

  assert.equal(t.nodes.get(s.ctx._wMax).attrs[ATTR_WIDTH], 220);
  assert.equal(t.nodes.get(s.ctx._wStyle).attrs[ATTR_WIDTH], 280);
  assert.equal(t.nodes.get(s.ctx._wParent).attrs[ATTR_WIDTH], 320);
  assert.equal(t.nodes.get(s.ctx._wScreen).attrs[ATTR_WIDTH], 466);
  assert.equal(t.nodes.get(s.ctx._wDefault).attrs[ATTR_WIDTH], 448);
});

// 14. ChipGroup validation errors: non-array, empty, >12 items, duplicate keys, bad mode/size/gap/rowGap.
check('14 ChipGroup validates items 1..12, unique keys, mode/size TypeError and gap/rowGap RangeError', () => {
  const s = boot(`
    function catchName(fn) {
      try { fn(); return 'OK'; }
      catch (e) { return e.name; }
    }
    var twelve = [];
    for (var i = 0; i < 12; i++) twelve.push({ key: 'k' + i, label: 'T' + i });
    var thirteen = twelve.concat([{ key: 'k12', label: 'T12' }]);
    var validOne = [{ key: 'a', label: 'A' }];
    globalThis._ok12 = lume.ui.shell.ChipGroup({ items: twelve });
    globalThis._rNoProps = catchName(function () { lume.ui.shell.ChipGroup(); });
    globalThis._rNull = catchName(function () { lume.ui.shell.ChipGroup(null); });
    globalThis._rNotArr = catchName(function () { lume.ui.shell.ChipGroup({ items: 'bad' }); });
    globalThis._rEmpty = catchName(function () { lume.ui.shell.ChipGroup({ items: [] }); });
    globalThis._rOver12 = catchName(function () { lume.ui.shell.ChipGroup({ items: thirteen }); });
    globalThis._rDupKey = catchName(function () {
      lume.ui.shell.ChipGroup({ items: [{ key: 'a', label: 'One' }, { key: 'a', label: 'Two' }] });
    });
    globalThis._rBadMode = catchName(function () { lume.ui.shell.ChipGroup({ items: validOne, mode: 'toggle' }); });
    globalThis._rBadSize = catchName(function () { lume.ui.shell.ChipGroup({ items: validOne, size: 'xl' }); });
    globalThis._rNegGap = catchName(function () { lume.ui.shell.ChipGroup({ items: validOne, gap: -1 }); });
    globalThis._rFracGap = catchName(function () { lume.ui.shell.ChipGroup({ items: validOne, gap: 4.5 }); });
    globalThis._rNegRowGap = catchName(function () { lume.ui.shell.ChipGroup({ items: validOne, rowGap: -2 }); });
    globalThis._rNanRowGap = catchName(function () { lume.ui.shell.ChipGroup({ items: validOne, rowGap: NaN }); });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  assert.equal(inspectGroup(t, s.ctx._ok12).chips.length, 12);
  assert.equal(s.ctx._rNoProps, 'TypeError');
  assert.equal(s.ctx._rNull, 'TypeError');
  assert.equal(s.ctx._rNotArr, 'TypeError');
  assert.equal(s.ctx._rEmpty, 'RangeError');
  assert.equal(s.ctx._rOver12, 'RangeError');
  assert.equal(s.ctx._rDupKey, 'TypeError');
  assert.equal(s.ctx._rBadMode, 'TypeError');
  assert.equal(s.ctx._rBadSize, 'TypeError');
  assert.equal(s.ctx._rNegGap, 'RangeError');
  assert.equal(s.ctx._rFracGap, 'RangeError');
  assert.equal(s.ctx._rNegRowGap, 'RangeError');
  assert.equal(s.ctx._rNanRowGap, 'RangeError');
});

// 15. ChipGroup skips malformed items and returns empty legal View when all items are bad.
check('15 ChipGroup skips malformed items and returns legal empty View when all items are bad', () => {
  const s = boot(`
    globalThis._allBad = lume.ui.shell.ChipGroup({
      items: [null, 42, {}, { key: '', label: 'A' }, { key: 'a', label: '' }, ['arr']]
    });
    globalThis._hits = [];
    globalThis._mixed = lume.ui.shell.ChipGroup({
      items: [
        null,
        { key: 'a', label: 'Good1' },
        { key: '', label: 'BadKey' },
        { key: 'bad2', label: '' },
        { key: 'b', label: 'Good2' }
      ],
      selected: ['a'],
      onChange: function (next) { _hits.push(next); }
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const empty = t.nodes.get(s.ctx._allBad);
  assert.equal(empty.kind, NODE_VIEW);
  assert.equal(empty.attrs[ATTR_WIDTH], 0);
  assert.equal(empty.attrs[ATTR_HEIGHT], 0);
  assert.equal(empty.attrs[ATTR_RADIUS], 0);
  assert.equal(empty.children.length, 0);

  const mixed = inspectGroup(t, s.ctx._mixed);
  assert.deepEqual(mixed.chips.map(c => c.labelText.attrs[ATTR_TEXT]), ['Good1', 'Good2']);
  vm.runInContext('__lume_dispatchPress(' + mixed.chips[1].root.id + ');', s.ctx);
  assert.deepEqual(JSON.parse(JSON.stringify(s.ctx._hits)), [['a', 'b']]);
});

// 16. ChipGroup disabled items have textDim and 0 press handler while enabled siblings work.
check('16 ChipGroup renders disabled chips in textDim with 0 press handler while siblings remain active', () => {
  const s = boot(`
    globalThis._hits = [];
    globalThis._g = lume.ui.shell.ChipGroup({
      items: [
        { key: 'a', label: 'Active' },
        { key: 'b', label: 'Locked', disabled: true },
        { key: 'c', label: 'Other' }
      ],
      selected: ['a'],
      onChange: function (next) { _hits.push(next); }
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const g = inspectGroup(t, s.ctx._g);
  assert.equal(g.chips[1].labelText.attrs[ATTR_TEXT_COLOR], TEXT_DIM);
  assert.equal(t.pressSet.has(g.chips[0].root.id), true);
  assert.equal(t.pressSet.has(g.chips[1].root.id), false, 'disabled chip has 0 press handler');
  assert.equal(t.pressSet.has(g.chips[2].root.id), true);

  vm.runInContext(
    '__lume_dispatchPress(' + g.chips[1].root.id + ');' +
    '__lume_dispatchPress(' + g.chips[2].root.id + ');',
    s.ctx
  );
  assert.deepEqual(JSON.parse(JSON.stringify(s.ctx._hits)), [['a', 'c']]);
});

// 17. ChipGroup structural invariants, theme literalization (0 owned effects), size/minTouch/color passthrough.
check('17 ChipGroup enforces scroll:none, explicit borderRadius, longMode:dots, 0 effects and passthrough props', () => {
  const s = boot(`
    lume.theme.set({
      colors: {
        bg: '#090D12', primary: '#090D12', surface: '#151F2A', surfaceAlt: '#1F2D3D',
        text: '#F5FAFF', textDim: '#8FA3B8', accent: '#22CCAA', danger: '#FF5566', success: '#22CCAA'
      },
      radius: 12,
      fontScale: 1
    });
    globalThis._effBefore = __allEffects.length;
    globalThis._g = lume.ui.shell.ChipGroup({
      items: [{ key: 'a', label: 'One' }, { key: 'b', label: 'Two' }],
      selected: ['a'],
      size: 'sm',
      minTouch: true,
      color: 'danger',
      maxWidth: 320,
      style: { background: 'surface', borderColor: 'accent', borderRadius: 6, padding: 8 }
    });
    globalThis._effAfter = __allEffects.length;
  `);
  assert.equal(s.ctx._err, undefined);
  assert.equal(s.ctx._effAfter - s.ctx._effBefore, 0, 'zero owned effects');
  const t = buildTree(s.messages);
  const g = inspectGroup(t, s.ctx._g);
  assert.equal(g.root.attrs[ATTR_BG_COLOR], 0x151F2A);
  assert.equal(g.root.attrs[ATTR_BORDER_COLOR], 0x22CCAA);
  assert.equal(g.root.attrs[ATTR_RADIUS], 6);
  assert.equal(g.chips[0].root.attrs[ATTR_BG_COLOR], 0xFF5566, 'color forwarded to selected chip');
  assert.equal(g.chips[0].root.attrs[ATTR_HEIGHT], 48, 'minTouch forwarded to chips');
  assert.equal(g.chips[0].labelText.attrs[ATTR_TEXT_FONT], 12, 'size sm forwarded to chips');

  for (const n of subtreeNodes(t, s.ctx._g)) {
    assert.equal(n.attrs[ATTR_SCROLL_DIR], 0, 'scroll:none on node ' + n.id);
    if (n.kind === NODE_VIEW) {
      assert.equal(typeof n.attrs[ATTR_RADIUS], 'number', 'explicit borderRadius on View ' + n.id);
    } else if (n.kind === NODE_TEXT) {
      assert.equal(n.attrs[ATTR_TEXT_LONG_MODE], 1, 'longMode:dots on Text ' + n.id);
    }
  }
});

// 18. ChipGroup shell.dispose(root) cleans all child Chips, blocks post-dispose presses, idempotent.
check('18 ChipGroup shell.dispose(root) removes full subtree, clears all chip handlers and is idempotent', () => {
  const s = boot(`
    globalThis._hits = 0;
    globalThis._g = lume.ui.shell.ChipGroup({
      items: [
        { key: 'a', label: 'Alpha' },
        { key: 'b', label: 'Beta' },
        { key: 'c', label: 'Gamma' }
      ],
      selected: ['a'],
      maxWidth: 160,
      onChange: function () { _hits++; }
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t1 = buildTree(s.messages);
  const g = inspectGroup(t1, s.ctx._g);
  const ids = subtreeNodes(t1, s.ctx._g).map(n => n.id);
  assert.ok(g.rows.length >= 2, 'multi-row group');

  vm.runInContext('__lume_dispatchPress(' + g.chips[1].root.id + ');', s.ctx);
  assert.equal(s.ctx._hits, 1);

  vm.runInContext('lume.ui.shell.dispose(_g);', s.ctx);
  const afterFirst = s.messages.length;
  vm.runInContext('lume.ui.shell.dispose(_g);', s.ctx);
  assert.equal(s.messages.length, afterFirst, 'second dispose emits 0 messages');

  const t2 = buildTree(s.messages);
  for (const id of ids) {
    assert.equal(t2.isAlive(id), false, 'node ' + id + ' removed on dispose');
  }
  for (const ch of g.chips) {
    vm.runInContext('__lume_dispatchPress(' + ch.root.id + ');', s.ctx);
  }
  assert.equal(s.ctx._hits, 1, 'all child chip handlers cleared after dispose');
});

// 19. Consumer demo smoke test: FILTERS multi-select, OTA disabled, MODE single/multiple, CYCLE, RESET.
check('19 chip_group_demo toggles chips, enforces disabled OTA, switches MODE single/multiple, cycles and resets', () => {
  const demoSrc = fs.readFileSync('examples/chip_group_demo/app.js', 'utf8')
    .replace(/^\s*import\s+['"][^'"]+['"];\s*$/m, '');
  const s = boot(
    'globalThis._logs = []; globalThis.console = { log: function (m) { _logs.push(String(m)); } };\n' +
    demoSrc,
    { screen: { w: 480, h: 480 } }
  );
  assert.equal(s.ctx._err, undefined, 'demo error: ' + s.ctx._err);
  assert.equal(s.ctx.chipGroupDemo.statusLine(), 'sel: wifi,ble');
  assert.equal(s.ctx.chipGroupDemo.mode(), 'multiple');

  let t = buildTree(s.messages);
  let g = inspectGroup(t, s.ctx.chipGroupDemo.getCurrentId());
  assert.equal(g.rows.length, 2, 'FILTERS wraps across 2 rows');
  assert.equal(g.chips.length, 8);
  // OTA (index 7) is disabled -> 0 press handler
  assert.equal(t.pressSet.has(g.chips[7].root.id), false, 'OTA disabled chip has 0 press handler');

  // Press Audio (index 2) -> adds audio
  vm.runInContext('__lume_dispatchPress(' + g.chips[2].root.id + ');', s.ctx);
  assert.equal(s.ctx.chipGroupDemo.statusLine(), 'sel: wifi,ble,audio');
  assert.equal(s.ctx._logs.includes('CHIP wifi,ble,audio'), true);

  // Switch MODE to single -> trims selection to first key 'wifi'
  vm.runInContext('__lume_dispatchPress(chipGroupDemo.modeBtn);', s.ctx);
  assert.equal(s.ctx.chipGroupDemo.mode(), 'single');
  assert.equal(s.ctx.chipGroupDemo.statusLine(), 'sel: wifi');

  // In single mode, pressing Display (index 3) replaces with ['disp']
  t = buildTree(s.messages);
  g = inspectGroup(t, s.ctx.chipGroupDemo.getCurrentId());
  vm.runInContext('__lume_dispatchPress(' + g.chips[3].root.id + ');', s.ctx);
  assert.equal(s.ctx.chipGroupDemo.statusLine(), 'sel: disp');
  assert.equal(s.ctx._logs.includes('CHIP disp'), true);

  // CYCLE to SENSORS (scene 1)
  vm.runInContext('__lume_dispatchPress(chipGroupDemo.cycleBtn);', s.ctx);
  assert.equal(s.ctx.chipGroupDemo.sceneIdx(), 1);
  assert.equal(s.ctx.chipGroupDemo.statusLine(), 'sel: temp');

  // RESET restores SENSORS initial and multiple mode
  vm.runInContext('__lume_dispatchPress(chipGroupDemo.resetBtn);', s.ctx);
  assert.equal(s.ctx.chipGroupDemo.mode(), 'multiple');
  assert.equal(s.ctx.chipGroupDemo.statusLine(), 'sel: temp');
  assert.equal(s.ctx._logs.includes('CHIP temp'), true);
});

// 20. Consumer demo fallback when shell.ChipGroup is absent.
check('20 chip_group_demo renders and logs chip n/a without throwing when shell.ChipGroup is absent', () => {
  const demoSrc = fs.readFileSync('examples/chip_group_demo/app.js', 'utf8')
    .replace(/^\s*import\s+['"][^'"]+['"];\s*$/m, '');
  const s = boot(
    'globalThis._logs = []; globalThis.console = { log: function (m) { _logs.push(String(m)); } };\n' +
    'delete lume.ui.shell.ChipGroup;\n' +
    demoSrc,
    { screen: { w: 480, h: 480 } }
  );
  assert.equal(s.ctx._err, undefined, 'fallback threw: ' + s.ctx._err);
  assert.equal(s.ctx.chipGroupDemo.statusLine(), 'chip n/a');
  assert.equal(s.ctx._logs.includes('chip n/a'), true);
  const t = buildTree(s.messages);
  assert.ok(t.live.some(n => n.kind === NODE_TEXT && n.attrs[ATTR_TEXT] === 'chip n/a'));
});

console.log('PASS r377_chip ' + cases + '/' + cases + ' cases');
