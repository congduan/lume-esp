/* r371 host harness for lume.ui.shell.Toolbar:
 * top header action bar built purely from View + Text nodes (title + optional
 * subtitle + leading action + up to 3 right-to-left trailing actions + optional
 * bottom status summary + optional 1px textDim bottom divider). Zero Canvas,
 * zero timers, zero effects, zero extra onPause subscriptions, zero C/prelude
 * changes.
 * Covers exports/zero-resource invariants, defaults, width resolution chain,
 * exact horizontal flush geometry (no overlap, no overflow, RTL action order),
 * title/subtitle typography & alignment, status summary ordering, explicit
 * height & custom font sizes, divider toggle, tones & custom theme, action
 * press dispatch & disabled dimming, non-function onAction zero-handler guard,
 * actions RangeError (>3) & non-array degradation, malformed action/leading
 * skipping, missing/non-object props empty View, scroll:none / borderRadius /
 * hex literalization / parent overrides, idempotent shell.dispose(root) +
 * post-dispose press blocking, and examples/toolbar_demo/app.js smoke +
 * fallback.
 * Standalone CommonJS, no node --test.
 *
 *   node tests/r371_toolbar.js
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
const ATTR_FLEX_GROW = 39;
const ATTR_TEXT_ALIGN = 53;
const ATTR_TEXT_LONG_MODE = 54;
const ATTR_TEXT_FONT = 55;
const ATTR_TEXT_COLOR = 58;

const TEXT = 0xF2F7FB;
const TEXT_DIM = 0x9EB3C6;
const ACCENT = 0x40D8B0;
const DANGER = 0xFF6B79;
const SUCCESS = 0x40D8B0;
const SURFACE = 0x132435;
const SURFACE_ALT = 0x1C3449;

let cases = 0;
function check(name, fn) {
  fn();
  cases++;
  console.log('PASS r371_toolbar ' + name);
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

function findSlotByLabel(tree, rootId, label) {
  const kids = directChildren(tree, rootId);
  for (const kid of kids) {
    if (kid.kind !== NODE_VIEW) continue;
    const sub = directChildren(tree, kid.id);
    if (sub.length === 1 && sub[0].kind === NODE_TEXT && sub[0].attrs[ATTR_TEXT] === label) {
      return { slot: kid, text: sub[0] };
    }
  }
  return null;
}

function findTitleCol(tree, rootId) {
  return directChildren(tree, rootId).find(n => n.kind === NODE_VIEW && n.attrs[ATTR_FLEX_GROW] === 1);
}

function findDivider(tree, rootId) {
  return directChildren(tree, rootId).find(n => n.kind === NODE_VIEW && n.attrs[ATTR_HEIGHT] === 1);
}

function findStatusText(tree, rootId) {
  return directChildren(tree, rootId).find(n => n.kind === NODE_TEXT);
}

// 1. Export and zero-resource invariants.
check('1 exports shell.Toolbar with View root, 0 Canvas, 0 timers, 0 effects and 0 extra onPause', () => {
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
    globalThis._fnType = typeof lume.ui.shell.Toolbar;
    globalThis._isEnum = Object.prototype.propertyIsEnumerable.call(lume.ui.shell, 'Toolbar');
    globalThis._tb = lume.ui.shell.Toolbar({
      title: 'INBOX',
      subtitle: '12 unread',
      leading: { label: '<' },
      actions: [{ label: 'SRCH' }, { label: 'EDIT', tone: 'accent' }],
      status: 'SYNC 09:41',
      onAction: function () {}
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
  const root = t.nodes.get(s.ctx._tb);
  assert.equal(root.kind, NODE_VIEW);
  assert.equal(t.live.filter(n => n.kind === NODE_CANVAS).length, 0, 'zero Canvas nodes');
});

// 2. Default {} renders headerless bar with default width, 56+1 divider height, 0 texts, 0 handlers.
check('2 default {} renders headerless bar with width=screen.w, height=57 (56+1 divider), 0 texts and 0 handlers', () => {
  const s = boot('globalThis._tb = lume.ui.shell.Toolbar({});', { screen: { w: 480, h: 480 } });
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._tb);
  assert.equal(root.attrs[ATTR_WIDTH], 480);
  assert.equal(root.attrs[ATTR_HEIGHT], 57);
  assert.equal(root.attrs[ATTR_BG_COLOR], SURFACE);
  const titleCol = findTitleCol(t, root.id);
  assert.ok(titleCol, 'titleCol present');
  assert.equal(titleCol.attrs[ATTR_X], 0);
  assert.equal(titleCol.attrs[ATTR_WIDTH], 480);
  assert.equal(directChildren(t, titleCol.id).length, 0, 'headerless bar has 0 title texts');
  const div = findDivider(t, root.id);
  assert.ok(div, 'default divider present');
  assert.equal(div.attrs[ATTR_Y], 56);
  assert.equal(div.attrs[ATTR_WIDTH], 480);
  assert.equal(div.attrs[ATTR_BG_COLOR], TEXT_DIM);
  assert.equal(t.pressSet.size, 0);
});

// 3. Width resolution chain: props.width > style.width > declared[parent].width > __lumeScreen.w > 448.
check('3 resolves width via props.width > style.width > declared[parent].width > __lumeScreen.w > 448', () => {
  const s = boot(`
    globalThis._p = View({ style: { width: 360, height: 120, borderRadius: 0 } });
    globalThis._wProp   = lume.ui.shell.Toolbar({ parent: _p, width: 300, style: { width: 320 } });
    globalThis._wStyle  = lume.ui.shell.Toolbar({ parent: _p, style: { width: 320 } });
    globalThis._wParent = lume.ui.shell.Toolbar({ parent: _p });
    globalThis._wScreen = lume.ui.shell.Toolbar({});
    var origScreen = globalThis.__lumeScreen;
    globalThis.__lumeScreen = undefined;
    globalThis._wFallback = lume.ui.shell.Toolbar({});
    globalThis.__lumeScreen = origScreen;
  `, { screen: { w: 466, h: 466 } });
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  assert.equal(t.nodes.get(s.ctx._wProp).attrs[ATTR_WIDTH], 300);
  assert.equal(t.nodes.get(s.ctx._wStyle).attrs[ATTR_WIDTH], 320);
  assert.equal(t.nodes.get(s.ctx._wParent).attrs[ATTR_WIDTH], 360);
  assert.equal(t.nodes.get(s.ctx._wScreen).attrs[ATTR_WIDTH], 466);
  assert.equal(t.nodes.get(s.ctx._wFallback).attrs[ATTR_WIDTH], 448);
});

// 4. Exact horizontal geometry: leading left, titleCol flush in middle, actions RTL flush right, no overlap/overflow.
check('4 aligns leading, titleCol and RTL actions flush with zero overlap and x + width <= rootWidth', () => {
  const s = boot(`
    globalThis._tb = lume.ui.shell.Toolbar({
      width: 400,
      title: 'MESSAGES',
      leading: { label: '<' },
      actions: [{ label: 'A1' }, { label: 'A2' }, { label: 'A3' }],
      onAction: function () {}
    });
    globalThis._tbCustom = lume.ui.shell.Toolbar({
      width: 400,
      leadingSize: 56,
      title: 'WIDE',
      leading: { label: '<' },
      actions: [{ label: 'SRCH' }, { label: 'EDIT' }],
      onAction: function () {}
    });
    globalThis._tbNarrow = lume.ui.shell.Toolbar({
      width: 100,
      leadingSize: 40,
      title: 'TIGHT',
      leading: { label: '<' },
      actions: [{ label: 'A' }, { label: 'B' }, { label: 'C' }]
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);

  // Default leadingSize = 40, rootWidth = 400, 1 leading + 3 actions.
  const lead = findSlotByLabel(t, s.ctx._tb, '<').slot;
  const a1 = findSlotByLabel(t, s.ctx._tb, 'A1').slot;
  const a2 = findSlotByLabel(t, s.ctx._tb, 'A2').slot;
  const a3 = findSlotByLabel(t, s.ctx._tb, 'A3').slot;
  const tc = findTitleCol(t, s.ctx._tb);

  assert.equal(lead.attrs[ATTR_X], 0);
  assert.equal(lead.attrs[ATTR_WIDTH], 40);
  assert.equal(tc.attrs[ATTR_X], 40);
  assert.equal(tc.attrs[ATTR_WIDTH], 400 - 40 - 3 * 40);
  assert.equal(a3.attrs[ATTR_X], 400 - 3 * 40);
  assert.equal(a2.attrs[ATTR_X], 400 - 2 * 40);
  assert.equal(a1.attrs[ATTR_X], 400 - 1 * 40);
  assert.equal(a1.attrs[ATTR_X] + a1.attrs[ATTR_WIDTH], 400, 'first action flush right');
  assert.equal(tc.attrs[ATTR_X], lead.attrs[ATTR_X] + lead.attrs[ATTR_WIDTH], 'title flush with leading');
  assert.equal(tc.attrs[ATTR_X] + tc.attrs[ATTR_WIDTH], a3.attrs[ATTR_X], 'title flush with leftmost action');

  // Custom leadingSize = 56, 1 leading + 2 actions.
  const lead2 = findSlotByLabel(t, s.ctx._tbCustom, '<').slot;
  const srch = findSlotByLabel(t, s.ctx._tbCustom, 'SRCH').slot;
  const edit = findSlotByLabel(t, s.ctx._tbCustom, 'EDIT').slot;
  const tc2 = findTitleCol(t, s.ctx._tbCustom);
  assert.equal(lead2.attrs[ATTR_X], 0);
  assert.equal(lead2.attrs[ATTR_WIDTH], 56);
  assert.equal(tc2.attrs[ATTR_X], 56);
  assert.equal(tc2.attrs[ATTR_WIDTH], 400 - 56 - 2 * 56);
  assert.equal(edit.attrs[ATTR_X], 400 - 2 * 56);
  assert.equal(srch.attrs[ATTR_X], 400 - 56);
  assert.equal(srch.attrs[ATTR_X] + srch.attrs[ATTR_WIDTH], 400);

  // Narrow clamping: 4 slots in 100px -> each clamped to 25px, x + width <= 100.
  for (const lbl of ['<', 'A', 'B', 'C']) {
    const sl = findSlotByLabel(t, s.ctx._tbNarrow, lbl).slot;
    assert.ok(sl.attrs[ATTR_X] >= 0, lbl + ' x >= 0');
    assert.ok(sl.attrs[ATTR_X] + sl.attrs[ATTR_WIDTH] <= 100, lbl + ' does not overflow rootWidth');
  }
});

// 5. Title + subtitle typography, alignment (align='center' leaves subtitle left), longMode='dots'.
check('5 renders title (18px text) and subtitle (12px textDim below title), align=center keeps subtitle left, longMode=dots', () => {
  const s = boot(`
    globalThis._tLeft = lume.ui.shell.Toolbar({
      width: 400, title: 'INBOX', subtitle: '12 unread'
    });
    globalThis._tCenter = lume.ui.shell.Toolbar({
      width: 400, title: 'ORDER #4417', subtitle: 'Pending', align: 'center'
    });
    globalThis._tTitleOnly = lume.ui.shell.Toolbar({
      width: 400, title: 'SOLO'
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);

  // Title only: height = 56 + 1 = 57.
  assert.equal(t.nodes.get(s.ctx._tTitleOnly).attrs[ATTR_HEIGHT], 57);

  // With subtitle: height > 57 (56 + 18 + 1 = 75).
  const leftRoot = t.nodes.get(s.ctx._tLeft);
  assert.equal(leftRoot.attrs[ATTR_HEIGHT], 56 + 18 + 1);
  const leftCol = findTitleCol(t, leftRoot.id);
  const leftTexts = directChildren(t, leftCol.id);
  assert.equal(leftTexts.length, 2);
  const [titleN, subN] = leftTexts;
  assert.equal(titleN.attrs[ATTR_TEXT], 'INBOX');
  assert.equal(titleN.attrs[ATTR_TEXT_FONT], 18);
  assert.equal(titleN.attrs[ATTR_TEXT_COLOR], TEXT);
  assert.equal(titleN.attrs[ATTR_TEXT_ALIGN], 0); // left
  assert.equal(titleN.attrs[ATTR_TEXT_LONG_MODE], 1); // dots
  assert.equal(subN.attrs[ATTR_TEXT], '12 unread');
  assert.equal(subN.attrs[ATTR_TEXT_FONT], 12);
  assert.equal(subN.attrs[ATTR_TEXT_COLOR], TEXT_DIM);
  assert.equal(subN.attrs[ATTR_TEXT_ALIGN], 0); // left
  assert.equal(subN.attrs[ATTR_TEXT_LONG_MODE], 1); // dots
  assert.ok(subN.attrs[ATTR_Y] >= titleN.attrs[ATTR_Y] + titleN.attrs[ATTR_HEIGHT], 'subtitle below title');

  // Center align affects title only; subtitle stays left.
  const centerCol = findTitleCol(t, s.ctx._tCenter);
  const [cTitle, cSub] = directChildren(t, centerCol.id);
  assert.equal(cTitle.attrs[ATTR_TEXT_ALIGN], 1, 'title centered');
  assert.equal(cSub.attrs[ATTR_TEXT_ALIGN], 0, 'subtitle stays left when align=center');
});

// 6. Status summary line: omitted when empty, rendered at bottom after subtitle when both present.
check('6 renders optional bottom status line with captionFontSize + textDim after subtitle and omits when empty', () => {
  const s = boot(`
    globalThis._noStatus = lume.ui.shell.Toolbar({ width: 400, title: 'A', status: '' });
    globalThis._statusOnly = lume.ui.shell.Toolbar({ width: 400, title: 'A', status: '3 selected' });
    globalThis._both = lume.ui.shell.Toolbar({ width: 400, title: 'INBOX', subtitle: '12 unread', status: 'SYNC 09:41' });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);

  assert.equal(findStatusText(t, s.ctx._noStatus), undefined, 'empty status omitted');
  assert.equal(t.nodes.get(s.ctx._noStatus).attrs[ATTR_HEIGHT], 57);

  const stOnly = findStatusText(t, s.ctx._statusOnly);
  assert.ok(stOnly, 'status rendered');
  assert.equal(stOnly.attrs[ATTR_TEXT], '3 selected');
  assert.equal(stOnly.attrs[ATTR_TEXT_FONT], 12);
  assert.equal(stOnly.attrs[ATTR_TEXT_COLOR], TEXT_DIM);
  assert.equal(stOnly.attrs[ATTR_TEXT_LONG_MODE], 1);
  assert.equal(t.nodes.get(s.ctx._statusOnly).attrs[ATTR_HEIGHT], 56 + 20 + 1);
  assert.equal(stOnly.attrs[ATTR_Y], 56);

  // Both subtitle and status: height = 56 + 18 + 20 + 1 = 95, status below subtitle & top row.
  const bothRoot = t.nodes.get(s.ctx._both);
  assert.equal(bothRoot.attrs[ATTR_HEIGHT], 56 + 18 + 20 + 1);
  const bothCol = findTitleCol(t, bothRoot.id);
  const [, bothSub] = directChildren(t, bothCol.id);
  const bothStatus = findStatusText(t, bothRoot.id);
  assert.equal(bothStatus.attrs[ATTR_TEXT], 'SYNC 09:41');
  assert.ok(bothStatus.attrs[ATTR_Y] >= bothCol.attrs[ATTR_HEIGHT], 'status below title/subtitle row');
  assert.ok(bothSub.attrs[ATTR_Y] + bothSub.attrs[ATTR_HEIGHT] <= bothStatus.attrs[ATTR_Y], 'subtitle above status');
  const bothDiv = findDivider(t, bothRoot.id);
  assert.equal(bothDiv.attrs[ATTR_Y], 56 + 18 + 20, 'divider sits below status');
});

// 7. Explicit height and custom titleFontSize / captionFontSize.
check('7 honors explicit height (divider +1 outside height) and custom titleFontSize / captionFontSize', () => {
  const s = boot(`
    globalThis._tb = lume.ui.shell.Toolbar({
      width: 400, height: 84, titleFontSize: 22, captionFontSize: 14,
      title: 'HEAD', subtitle: 'Sub', status: 'OK',
      leading: { label: '<' }, actions: [{ label: 'GO' }]
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._tb);
  assert.equal(root.attrs[ATTR_HEIGHT], 85, 'explicit height 84 + 1px divider');
  assert.equal(findDivider(t, root.id).attrs[ATTR_Y], 84);
  const tc = findTitleCol(t, root.id);
  const [titleN, subN] = directChildren(t, tc.id);
  assert.equal(titleN.attrs[ATTR_TEXT_FONT], 22);
  assert.equal(subN.attrs[ATTR_TEXT_FONT], 14);
  assert.equal(findStatusText(t, root.id).attrs[ATTR_TEXT_FONT], 14);
  assert.equal(findSlotByLabel(t, root.id, '<').text.attrs[ATTR_TEXT_FONT], 14);
  assert.equal(findSlotByLabel(t, root.id, 'GO').text.attrs[ATTR_TEXT_FONT], 14);
});

// 8. Divider toggle: divider: true/default adds 1px textDim View outside height; divider: false omits it.
check('8 divider:false omits bottom 1px divider and keeps rootHeight === barHeight', () => {
  const s = boot(`
    globalThis._on = lume.ui.shell.Toolbar({ width: 400, title: 'ON', divider: true });
    globalThis._off = lume.ui.shell.Toolbar({ width: 400, title: 'OFF', divider: false });
    globalThis._offH = lume.ui.shell.Toolbar({ width: 400, height: 64, title: 'OFFH', divider: false });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  assert.equal(t.nodes.get(s.ctx._on).attrs[ATTR_HEIGHT], 57);
  assert.ok(findDivider(t, s.ctx._on));
  assert.equal(t.nodes.get(s.ctx._off).attrs[ATTR_HEIGHT], 56);
  assert.equal(findDivider(t, s.ctx._off), undefined);
  assert.equal(t.nodes.get(s.ctx._offH).attrs[ATTR_HEIGHT], 64);
  assert.equal(findDivider(t, s.ctx._offH), undefined);
});

// 9. Action tones (text/accent/danger/success), disabled dimming, invalid tone fallback, and custom theme.
check('9 maps action tones to theme hex, dims disabled actions and honors custom theme', () => {
  const s = boot(`
    globalThis._tb1 = lume.ui.shell.Toolbar({
      width: 400,
      leading: { label: 'L', tone: 'accent' },
      actions: [
        { label: 'T', tone: 'text' },
        { label: 'D', tone: 'danger' },
        { label: 'S', tone: 'success' }
      ]
    });
    globalThis._tb2 = lume.ui.shell.Toolbar({
      width: 400,
      leading: { label: 'BAD', tone: 'warning' },
      actions: [{ label: 'DIS', tone: 'danger', disabled: true }]
    });
    lume.theme.set({
      colors: {
        bg: '#010203', primary: '#111111', surface: '#222222', surfaceAlt: '#333333',
        text: '#EEEEEE', textDim: '#555555', accent: '#1080E0', danger: '#E02040', success: '#20C060'
      },
      radius: 8, fontScale: 1
    });
    globalThis._tb3 = lume.ui.shell.Toolbar({
      width: 400,
      title: 'CUSTOM',
      leading: { label: '<', tone: 'accent' },
      actions: [
        { label: 'OK', tone: 'success' },
        { label: 'RM', tone: 'danger' }
      ]
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  assert.equal(findSlotByLabel(t, s.ctx._tb1, 'L').text.attrs[ATTR_TEXT_COLOR], ACCENT);
  assert.equal(findSlotByLabel(t, s.ctx._tb1, 'T').text.attrs[ATTR_TEXT_COLOR], TEXT);
  assert.equal(findSlotByLabel(t, s.ctx._tb1, 'D').text.attrs[ATTR_TEXT_COLOR], DANGER);
  assert.equal(findSlotByLabel(t, s.ctx._tb1, 'S').text.attrs[ATTR_TEXT_COLOR], SUCCESS);
  assert.equal(findSlotByLabel(t, s.ctx._tb2, 'BAD').text.attrs[ATTR_TEXT_COLOR], TEXT, 'invalid tone -> text');
  assert.equal(findSlotByLabel(t, s.ctx._tb2, 'DIS').text.attrs[ATTR_TEXT_COLOR], TEXT_DIM, 'disabled -> textDim');

  assert.equal(t.nodes.get(s.ctx._tb3).attrs[ATTR_BG_COLOR], 0x222222);
  assert.equal(findDivider(t, s.ctx._tb3).attrs[ATTR_BG_COLOR], 0x555555);
  assert.equal(findSlotByLabel(t, s.ctx._tb3, '<').text.attrs[ATTR_TEXT_COLOR], 0x1080E0);
  assert.equal(findSlotByLabel(t, s.ctx._tb3, 'OK').text.attrs[ATTR_TEXT_COLOR], 0x20C060);
  assert.equal(findSlotByLabel(t, s.ctx._tb3, 'RM').text.attrs[ATTR_TEXT_COLOR], 0xE02040);
});

// 10. Action press dispatch: leading + trailing call onAction(id || label); disabled attaches 0 handler.
check('10 dispatches onAction(id || label) for leading/trailing actions and blocks disabled slots', () => {
  const s = boot(`
    globalThis._fired = [];
    globalThis._tb = lume.ui.shell.Toolbar({
      width: 400,
      title: 'ACT',
      leading: { label: '<', id: 'back' },
      actions: [
        { label: 'SRCH' },
        { label: 'DEL', id: 'delete_item', tone: 'danger' },
        { label: 'ARCH', id: 'archive', disabled: true }
      ],
      onAction: function (id) { _fired.push(id); }
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const backSlot = findSlotByLabel(t, s.ctx._tb, '<').slot;
  const srchSlot = findSlotByLabel(t, s.ctx._tb, 'SRCH').slot;
  const delSlot = findSlotByLabel(t, s.ctx._tb, 'DEL').slot;
  const archSlot = findSlotByLabel(t, s.ctx._tb, 'ARCH').slot;

  assert.equal(t.pressSet.has(backSlot.id), true);
  assert.equal(t.pressSet.has(srchSlot.id), true);
  assert.equal(t.pressSet.has(delSlot.id), true);
  assert.equal(t.pressSet.has(archSlot.id), false, 'disabled slot attaches no press handler');

  vm.runInContext(
    `__lume_dispatchPress(${backSlot.id});` +
    `__lume_dispatchPress(${srchSlot.id});` +
    `__lume_dispatchPress(${delSlot.id});` +
    `__lume_dispatchPress(${archSlot.id});`,
    s.ctx
  );
  assert.deepEqual(Array.from(s.ctx._fired), ['back', 'SRCH', 'delete_item']);
});

// 11. Missing or non-function onAction attaches 0 press handlers without throwing.
check('11 missing or non-function onAction attaches 0 press handlers', () => {
  const s = boot(`
    globalThis._a = lume.ui.shell.Toolbar({
      width: 400, leading: { label: '<' }, actions: [{ label: 'GO' }]
    });
    globalThis._b = lume.ui.shell.Toolbar({
      width: 400, leading: { label: '<' }, actions: [{ label: 'GO' }], onAction: 'not-a-fn'
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  assert.equal(t.pressSet.size, 0, 'zero press handlers attached when onAction is absent/non-function');
  for (const rootId of [s.ctx._a, s.ctx._b]) {
    const sl = findSlotByLabel(t, rootId, 'GO').slot;
    vm.runInContext(`__lume_dispatchPress(${sl.id});`, s.ctx);
  }
});

// 12. actions.length > 3 throws RangeError; non-array actions treated as empty without throwing.
check('12 throws RangeError when actions.length > 3 and treats non-array actions as empty', () => {
  const s = boot(`
    function catchErr(fn) {
      try { fn(); return 'OK'; } catch (e) { return e.name; }
    }
    globalThis._err4 = catchErr(function () {
      lume.ui.shell.Toolbar({
        actions: [{ label: '1' }, { label: '2' }, { label: '3' }, { label: '4' }]
      });
    });
    globalThis._err4Bad = catchErr(function () {
      lume.ui.shell.Toolbar({ actions: [null, null, null, null] });
    });
    globalThis._nonArr = [
      lume.ui.shell.Toolbar({ width: 400, title: 'S', actions: 'EDIT' }),
      lume.ui.shell.Toolbar({ width: 400, title: 'N', actions: 42 }),
      lume.ui.shell.Toolbar({ width: 400, title: 'O', actions: { label: 'X' } }),
      lume.ui.shell.Toolbar({ width: 400, title: 'U', actions: null })
    ];
  `);
  assert.equal(s.ctx._err, undefined);
  assert.equal(s.ctx._err4, 'RangeError');
  assert.equal(s.ctx._err4Bad, 'RangeError');
  const t = buildTree(s.messages);
  for (const id of s.ctx._nonArr) {
    assert.equal(findTitleCol(t, id).attrs[ATTR_WIDTH], 400, 'non-array actions leave full width for title');
  }
});

// 13. Bad action items (non-object, empty/non-string label) skipped silently without gaps.
check('13 skips malformed actions without throwing and keeps valid slots flush', () => {
  const s = boot(`
    globalThis._tb = lume.ui.shell.Toolbar({
      width: 400,
      title: 'CLEAN',
      actions: [{ label: 'OK' }, { label: '' }, { label: 123 }]
    });
    globalThis._tb2 = lume.ui.shell.Toolbar({
      width: 400,
      title: 'MIX',
      actions: [null, { label: 'ONE' }, { label: 'TWO' }]
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  const ok = findSlotByLabel(t, s.ctx._tb, 'OK').slot;
  const tc = findTitleCol(t, s.ctx._tb);
  assert.equal(ok.attrs[ATTR_X], 360);
  assert.equal(tc.attrs[ATTR_WIDTH], 360);

  const one = findSlotByLabel(t, s.ctx._tb2, 'ONE').slot;
  const two = findSlotByLabel(t, s.ctx._tb2, 'TWO').slot;
  const tc2 = findTitleCol(t, s.ctx._tb2);
  assert.equal(one.attrs[ATTR_X], 360);
  assert.equal(two.attrs[ATTR_X], 320);
  assert.equal(tc2.attrs[ATTR_WIDTH], 320);
});

// 14. Malformed leading skipped silently; array leading keeps first and ignores extras.
check('14 skips malformed leading silently and ignores extra leading entries beyond the first', () => {
  const s = boot(`
    globalThis._bad = [
      lume.ui.shell.Toolbar({ width: 400, leading: null }),
      lume.ui.shell.Toolbar({ width: 400, leading: '<' }),
      lume.ui.shell.Toolbar({ width: 400, leading: { label: '' } }),
      lume.ui.shell.Toolbar({ width: 400, leading: { label: 9 } })
    ];
    globalThis._arr = lume.ui.shell.Toolbar({
      width: 400,
      leading: [{ label: '<' }, { label: 'EXTRA' }]
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const t = buildTree(s.messages);
  for (const id of s.ctx._bad) {
    assert.equal(findTitleCol(t, id).attrs[ATTR_X], 0);
    assert.equal(findTitleCol(t, id).attrs[ATTR_WIDTH], 400);
  }
  assert.ok(findSlotByLabel(t, s.ctx._arr, '<'), 'first leading kept');
  assert.equal(findSlotByLabel(t, s.ctx._arr, 'EXTRA'), null, 'extra leading ignored');
  assert.equal(findTitleCol(t, s.ctx._arr).attrs[ATTR_X], 40);
});

// 15. Missing or non-object props returns legal empty View without throwing.
check('15 missing or non-object props returns legal empty View without throwing', () => {
  const s = boot(`
    globalThis._ids = [
      lume.ui.shell.Toolbar(),
      lume.ui.shell.Toolbar(null),
      lume.ui.shell.Toolbar(42),
      lume.ui.shell.Toolbar('bar'),
      lume.ui.shell.Toolbar([1, 2])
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

// 16. scroll:none, explicit borderRadius on all Views, hex literalization (0 effects), parent & style overrides.
check('16 sets scroll:none, explicit borderRadius, literalizes theme style keys (0 effects) and honors parent/style', () => {
  const s = boot(`
    globalThis._host = View({ style: { width: 380, height: 100, borderRadius: 0 } });
    globalThis._before = __allEffects.length;
    globalThis._tb = lume.ui.shell.Toolbar({
      parent: _host,
      width: 340,
      title: 'STYLED',
      leading: { label: '<' },
      actions: [{ label: 'GO' }],
      status: 'READY',
      style: { x: 12, y: 8, width: 200, background: 'surfaceAlt', borderColor: 'accent', borderWidth: 1, borderRadius: 10 }
    });
    globalThis._after = __allEffects.length;
  `);
  assert.equal(s.ctx._err, undefined);
  assert.equal(s.ctx._after - s.ctx._before, 0, 'zero owned effects even with named theme style keys');
  const t = buildTree(s.messages);
  const root = t.nodes.get(s.ctx._tb);
  assert.equal(root.parent, s.ctx._host);
  assert.equal(root.attrs[ATTR_X], 12);
  assert.equal(root.attrs[ATTR_Y], 8);
  assert.equal(root.attrs[ATTR_WIDTH], 340, 'props.width beats style.width');
  assert.equal(root.attrs[ATTR_BG_COLOR], SURFACE_ALT);
  assert.equal(root.attrs[ATTR_BORDER_COLOR], ACCENT);
  assert.equal(root.attrs[ATTR_RADIUS], 10);
  for (const n of subtreeNodes(t, root.id)) {
    assert.equal(n.attrs[ATTR_SCROLL_DIR], 0, 'every node has scroll:none');
    if (n.kind === NODE_VIEW) {
      assert.equal(typeof n.attrs[ATTR_RADIUS], 'number', 'every View has explicit borderRadius');
    }
    if (n.kind === NODE_TEXT) {
      assert.equal(n.attrs[ATTR_TEXT_LONG_MODE], 1, 'every Text uses longMode:dots');
    }
  }
});

// 17. shell.dispose(root) removes full subtree, blocks post-dispose presses, and is idempotent.
check('17 shell.dispose(root) removes full subtree, blocks post-dispose presses and is idempotent', () => {
  const s = boot(`
    globalThis._hits = [];
    globalThis._tb = lume.ui.shell.Toolbar({
      width: 400,
      title: 'INBOX',
      subtitle: '12 unread',
      leading: { label: '<' },
      actions: [{ label: 'SRCH' }, { label: 'EDIT' }],
      status: 'SYNC',
      onAction: function (id) { _hits.push(id); }
    });
  `);
  assert.equal(s.ctx._err, undefined);
  const tBefore = buildTree(s.messages);
  const srchSlot = findSlotByLabel(tBefore, s.ctx._tb, 'SRCH').slot;
  const allIds = subtreeNodes(tBefore, s.ctx._tb).map(n => n.id);
  assert.ok(allIds.length >= 10, 'full subtree present');

  vm.runInContext(`__lume_dispatchPress(${srchSlot.id});`, s.ctx);
  assert.deepEqual(Array.from(s.ctx._hits), ['SRCH']);

  const msgBefore = s.messages.length;
  vm.runInContext('lume.ui.shell.dispose(_tb);', s.ctx);
  const tAfter = buildTree(s.messages);
  for (const id of allIds) {
    assert.equal(tAfter.isAlive(id), false, 'node ' + id + ' removed after dispose');
  }

  vm.runInContext(`__lume_dispatchPress(${srchSlot.id});`, s.ctx);
  assert.deepEqual(Array.from(s.ctx._hits), ['SRCH'], 'post-dispose press blocked');

  const msgAfterFirst = s.messages.length;
  assert.ok(msgAfterFirst > msgBefore);
  vm.runInContext('lume.ui.shell.dispose(_tb);', s.ctx);
  assert.equal(s.messages.length, msgAfterFirst, 'second dispose is idempotent');
});

// 18. Consumer demo examples/toolbar_demo/app.js smoke + fallback when shell.Toolbar absent.
check('18 toolbar_demo cycles INBOX/DETAIL/SELECT, logs/renders ACTION + last:, blocks disabled ARCH and handles fallback', () => {
  const demoSrc = fs.readFileSync('examples/toolbar_demo/app.js', 'utf8')
    .replace(/^import\s+['"][^'"]+['"];\s*/m, '');
  const s = boot(
    'globalThis._logs = []; lume.log = function (m) { _logs.push(String(m)); };\n' + demoSrc,
    { screen: { w: 480, h: 480 } }
  );
  assert.equal(s.ctx._err, undefined, 'demo boot error: ' + s.ctx._err);
  assert.ok(s.ctx.toolbarDemo, 'toolbarDemo exported');

  // Initial INBOX scene and statusLine 'last: none'.
  assert.equal(s.ctx.toolbarDemo.sceneIdx(), 0);
  assert.equal(s.ctx.toolbarDemo.statusLine(), 'last: none');
  let t = buildTree(s.messages);
  let curId = s.ctx.toolbarDemo.getCurrentId();
  assert.equal(findStatusText(t, curId).attrs[ATTR_TEXT], 'SYNC 09:41');
  const srchSlot = findSlotByLabel(t, curId, 'SRCH').slot;
  vm.runInContext(`__lume_dispatchPress(${srchSlot.id});`, s.ctx);
  assert.equal(s.ctx.toolbarDemo.statusLine(), 'last: SRCH');
  assert.equal(s.ctx.toolbarDemo.actionText(), 'ACTION SRCH');
  assert.ok(Array.from(s.ctx._logs).includes('ACTION SRCH'));

  // CYCLE -> DETAIL (centered title, SHARE + danger DEL).
  vm.runInContext('__lume_dispatchPress(toolbarDemo.cycleBtn);', s.ctx);
  assert.equal(s.ctx.toolbarDemo.sceneIdx(), 1);
  t = buildTree(s.messages);
  curId = s.ctx.toolbarDemo.getCurrentId();
  const detailCol = findTitleCol(t, curId);
  assert.equal(directChildren(t, detailCol.id)[0].attrs[ATTR_TEXT_ALIGN], 1, 'DETAIL centered');
  const delSlot = findSlotByLabel(t, curId, 'DEL');
  assert.equal(delSlot.text.attrs[ATTR_TEXT_COLOR], DANGER);
  vm.runInContext(`__lume_dispatchPress(${delSlot.slot.id});`, s.ctx);
  assert.equal(s.ctx.toolbarDemo.statusLine(), 'last: DEL');
  assert.ok(Array.from(s.ctx._logs).includes('ACTION DEL'));

  // CYCLE -> SELECT (leading X, danger DEL, disabled ARCH, divider:false).
  vm.runInContext('__lume_dispatchPress(toolbarDemo.cycleBtn);', s.ctx);
  assert.equal(s.ctx.toolbarDemo.sceneIdx(), 2);
  t = buildTree(s.messages);
  curId = s.ctx.toolbarDemo.getCurrentId();
  assert.equal(findDivider(t, curId), undefined, 'SELECT has divider:false');
  const arch = findSlotByLabel(t, curId, 'ARCH');
  assert.equal(arch.text.attrs[ATTR_TEXT_COLOR], TEXT_DIM);
  assert.equal(t.pressSet.has(arch.slot.id), false, 'ARCH disabled');
  vm.runInContext(`__lume_dispatchPress(${arch.slot.id});`, s.ctx);
  assert.equal(s.ctx.toolbarDemo.statusLine(), 'last: DEL', 'disabled ARCH does not overwrite last');

  // Leading 'X' fires ACTION X.
  const xSlot = findSlotByLabel(t, curId, 'X').slot;
  vm.runInContext(`__lume_dispatchPress(${xSlot.id});`, s.ctx);
  assert.equal(s.ctx.toolbarDemo.statusLine(), 'last: X');
  assert.ok(Array.from(s.ctx._logs).includes('ACTION X'));

  // RESET restores 'last: none'.
  vm.runInContext('__lume_dispatchPress(toolbarDemo.resetBtn);', s.ctx);
  assert.equal(s.ctx.toolbarDemo.statusLine(), 'last: none');

  // CYCLE wraps back to INBOX.
  vm.runInContext('__lume_dispatchPress(toolbarDemo.cycleBtn);', s.ctx);
  assert.equal(s.ctx.toolbarDemo.sceneIdx(), 0);

  // Fallback when shell.Toolbar is absent.
  const sFb = boot(
    'globalThis._logs = []; lume.log = function (m) { _logs.push(String(m)); };\n' +
    'delete lume.ui.shell.Toolbar;\n' +
    demoSrc,
    { screen: { w: 480, h: 480 } }
  );
  assert.equal(sFb.ctx._err, undefined, 'fallback error: ' + sFb.ctx._err);
  assert.ok(Array.from(sFb.ctx._logs).includes('toolbar n/a'));
  assert.equal(sFb.ctx.toolbarDemo.statusLine(), 'toolbar n/a');
  const tFb = buildTree(sFb.messages);
  const allTexts = Array.from(tFb.nodes.values())
    .filter(n => n.kind === NODE_TEXT)
    .map(n => n.attrs[ATTR_TEXT]);
  assert.ok(allTexts.includes('toolbar n/a'));
});

console.log('PASS r371_toolbar ' + cases + '/' + cases + ' cases');
