/* r356 host harness for lume.ui.shell.Banner:
 * pure View/Text inline notification bar (zero Canvas, zero timers, zero
 * firmware/prelude changes, zero extra onPause hooks).
 * Covers defaults, all 4 tones (info/success/warning/danger) + hex mixing,
 * missing theme-key fallbacks, illegal tone TypeError, content paths
 * (title only, message only, both, neither TypeError), live theme repaint
 * via a single root-owned effect, action button & validation, dismiss pure
 * View-stroke X glyph & hide-before-onDismiss semantics, dismiss idempotency
 * & missing onDismiss, dismissible=false, zero timers spy, shell.dispose(root)
 * subtree cleanup & idempotency, malformed props/style resilience, parent and
 * p.style escape-hatch priority, and banner_demo consumer smoke + 'banner n/a'
 * fallback.
 * Standalone CommonJS, no node --test.
 *
 *   node tests/r356_banner.js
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
const NODE_BUTTON = 2;
const NODE_CANVAS = 3;

const ATTR_TEXT = 0;
const ATTR_BG_COLOR = 1;
const ATTR_WIDTH = 2;
const ATTR_HEIGHT = 3;
const ATTR_VISIBLE = 5;
const ATTR_PARENT = 6;
const ATTR_PADDING = 10;
const ATTR_RADIUS = 12;
const ATTR_BORDER_COLOR = 14;
const ATTR_OPACITY = 15;
const ATTR_MARGIN_TOP = 35;
const ATTR_TEXT_LONG_MODE = 54;
const ATTR_TEXT_FONT = 55;
const ATTR_TEXT_COLOR = 58;

let cases = 0;
function check(name, fn) {
  fn();
  cases++;
  console.log('PASS r356_banner ' + name);
}

function boot(appJs, options) {
  return runApp(shell + '\n' + appJs, options);
}

function mixHexVal(fg, bg, alpha) {
  const f = parseInt(fg.slice(1), 16);
  const b = parseInt(bg.slice(1), 16);
  const r = Math.round(((f >> 16) & 255) * alpha + ((b >> 16) & 255) * (1 - alpha));
  const g = Math.round(((f >> 8) & 255) * alpha + ((b >> 8) & 255) * (1 - alpha));
  const bl = Math.round((f & 255) * alpha + (b & 255) * (1 - alpha));
  return (r << 16) | (g << 8) | bl;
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

// 1. Export, View root, pure View/Text (0 Canvas, 0 Button), default info tone, 0 onPause, 0 timers.
check('1 exports shell.Banner returning View root with pure View/Text, default info tone, 0 Canvas and 0 onPause', () => {
  const s = boot(`
    var origOnPause = lume.app.onPause;
    globalThis._pauseAdds = 0;
    lume.app.onPause = function (cb) { _pauseAdds++; return origOnPause(cb); };
    globalThis._fnType = typeof lume.ui.shell.Banner;
    globalThis._b = lume.ui.shell.Banner({ title: 'Notice', message: 'All systems nominal.' });
  `);
  assert.equal(vm.runInContext('_fnType', s.ctx), 'function');
  assert.equal(vm.runInContext('_pauseAdds', s.ctx), 0, 'Banner must not subscribe to onPause');
  const id = vm.runInContext('_b', s.ctx);
  assert.equal(typeof id, 'number');
  assert.ok(id > 0);
  const tree = buildTree(s.messages);
  const root = tree.nodes.get(id);
  assert.ok(root, 'root node exists');
  assert.equal(root.kind, NODE_VIEW);
  assert.equal(root.attrs[ATTR_BG_COLOR], 0x1C3449, 'default info uses surfaceAlt bg');
  assert.equal(tree.live.filter(n => n.kind === NODE_CANVAS).length, 0, '0 Canvas nodes');
  assert.equal(tree.live.filter(n => n.kind === NODE_BUTTON).length, 0, 'pure View/Text, 0 Button nodes');
  for (const n of tree.live) {
    assert.ok(n.kind === NODE_VIEW || n.kind === NODE_TEXT, 'only View/Text nodes created');
  }
});

// 2. All 4 tones resolve expected tinted bg + stripe fg from theme colors.
check('2 all four tones (info/success/warning/danger) resolve expected bg and accent stripe colors', () => {
  const s = boot(`
    globalThis._info = lume.ui.shell.Banner({ tone: 'info', title: 'Info', dismissible: false });
    globalThis._ok = lume.ui.shell.Banner({ tone: 'success', title: 'Ok', dismissible: false });
    globalThis._warn = lume.ui.shell.Banner({ tone: 'warning', title: 'Warn', dismissible: false });
    globalThis._err = lume.ui.shell.Banner({ tone: 'danger', title: 'Err', dismissible: false });
  `);
  const tree = buildTree(s.messages);
  const info = tree.nodes.get(vm.runInContext('_info', s.ctx));
  const ok = tree.nodes.get(vm.runInContext('_ok', s.ctx));
  const warn = tree.nodes.get(vm.runInContext('_warn', s.ctx));
  const err = tree.nodes.get(vm.runInContext('_err', s.ctx));

  assert.equal(info.attrs[ATTR_BG_COLOR], 0x1C3449, 'info bg = surfaceAlt');
  assert.equal(tree.nodes.get(info.children[0]).attrs[ATTR_BG_COLOR], 0x40D8B0, 'info stripe = accent');

  assert.equal(ok.attrs[ATTR_BG_COLOR], mixHexVal('#40D8B0', '#132435', 0.16), 'success bg mixed from success+surface');
  assert.equal(tree.nodes.get(ok.children[0]).attrs[ATTR_BG_COLOR], 0x40D8B0, 'success stripe = success');

  assert.equal(warn.attrs[ATTR_BG_COLOR], mixHexVal('#40D8B0', '#132435', 0.22), 'warning bg mixed from accent+surface');
  assert.equal(tree.nodes.get(warn.children[0]).attrs[ATTR_BG_COLOR], 0x40D8B0, 'warning stripe = accent');

  assert.equal(err.attrs[ATTR_BG_COLOR], mixHexVal('#FF6B79', '#132435', 0.16), 'danger bg mixed from danger+surface');
  assert.equal(tree.nodes.get(err.children[0]).attrs[ATTR_BG_COLOR], 0xFF6B79, 'danger stripe = danger');
});

// 3. Missing theme keys degrade safely to built-in fallback constants across all tones.
check('3 missing theme keys fall back cleanly to built-in constants for all tones', () => {
  const s = boot(`
    lume.theme.set({ colors: {} });
    globalThis._info = lume.ui.shell.Banner({ tone: 'info', title: 'Fallback info', dismissible: false });
    globalThis._ok = lume.ui.shell.Banner({ tone: 'success', title: 'Fallback ok', dismissible: false });
    globalThis._warn = lume.ui.shell.Banner({ tone: 'warning', title: 'Fallback warn', dismissible: false });
    globalThis._err = lume.ui.shell.Banner({ tone: 'danger', title: 'Fallback err', dismissible: false });
  `);
  const tree = buildTree(s.messages);
  assert.equal(tree.nodes.get(vm.runInContext('_info', s.ctx)).attrs[ATTR_BG_COLOR], 0x1C3449);
  assert.equal(tree.nodes.get(vm.runInContext('_ok', s.ctx)).attrs[ATTR_BG_COLOR], mixHexVal('#40D8B0', '#132435', 0.16));
  assert.equal(tree.nodes.get(vm.runInContext('_warn', s.ctx)).attrs[ATTR_BG_COLOR], mixHexVal('#40D8B0', '#132435', 0.22));
  assert.equal(tree.nodes.get(vm.runInContext('_err', s.ctx)).attrs[ATTR_BG_COLOR], mixHexVal('#FF6B79', '#132435', 0.16));
});

// 4. Illegal tone throws TypeError naming allowed values.
check('4 illegal tone values throw TypeError naming allowed tone values', () => {
  const s = boot(`
    globalThis._errs = [];
    var bad = ['warn', 'error', '', 'INFO', 123, null, {}];
    for (var i = 0; i < bad.length; i++) {
      try {
        lume.ui.shell.Banner({ tone: bad[i], title: 'Hi' });
        _errs.push('NO_THROW:' + i);
      } catch (e) {
        _errs.push((e instanceof TypeError ? 'TE:' : 'OTHER:') + e.message);
      }
    }
  `);
  const errs = vm.runInContext('_errs', s.ctx);
  assert.equal(errs.length, 7);
  for (const msg of errs) {
    assert.ok(msg.startsWith('TE:'), 'expected TypeError, got ' + msg);
    assert.ok(
      msg.includes('info') && msg.includes('success') && msg.includes('warning') && msg.includes('danger'),
      'error message must list allowed tones: ' + msg
    );
  }
});

// 5. Content paths: title-only, message-only, both (title above message), and neither (TypeError).
check('5 content covers title-only, message-only, title+message ordering, and neither throws TypeError', () => {
  const s = boot(`
    globalThis._tOnly = lume.ui.shell.Banner({ title: 'Title Only', dismissible: false });
    globalThis._mOnly = lume.ui.shell.Banner({ message: 'Body only wraps nicely.', dismissible: false });
    globalThis._both = lume.ui.shell.Banner({ title: 'Heading', message: 'Body copy below.', dismissible: false });
    globalThis._badContent = [];
    var cases = [{}, { title: '' }, { message: '' }, { title: '', message: '' }, { title: 42 }, { message: 99 }];
    for (var i = 0; i < cases.length; i++) {
      try {
        lume.ui.shell.Banner(cases[i]);
        _badContent.push('NO_THROW');
      } catch (e) {
        _badContent.push(e instanceof TypeError ? 'TE' : 'OTHER');
      }
    }
  `);
  const tree = buildTree(s.messages);

  const tCol = tree.nodes.get(tree.nodes.get(vm.runInContext('_tOnly', s.ctx)).children[1]);
  assert.equal(tCol.children.length, 1);
  const tNode = tree.nodes.get(tCol.children[0]);
  assert.equal(tNode.attrs[ATTR_TEXT], 'Title Only');
  assert.equal(tNode.attrs[ATTR_TEXT_FONT], 14);
  assert.equal(tNode.attrs[ATTR_TEXT_LONG_MODE], 1, 'title uses dots longMode');

  const mCol = tree.nodes.get(tree.nodes.get(vm.runInContext('_mOnly', s.ctx)).children[1]);
  assert.equal(mCol.children.length, 1);
  const mNode = tree.nodes.get(mCol.children[0]);
  assert.equal(mNode.attrs[ATTR_TEXT], 'Body only wraps nicely.');
  assert.equal(mNode.attrs[ATTR_TEXT_FONT], 14);
  assert.equal(mNode.attrs[ATTR_TEXT_LONG_MODE], 0, 'message uses wrap longMode');

  const bCol = tree.nodes.get(tree.nodes.get(vm.runInContext('_both', s.ctx)).children[1]);
  assert.equal(bCol.children.length, 2);
  assert.equal(tree.nodes.get(bCol.children[0]).attrs[ATTR_TEXT], 'Heading', 'title rendered first (on top)');
  assert.equal(tree.nodes.get(bCol.children[1]).attrs[ATTR_TEXT], 'Body copy below.', 'message rendered second (below)');

  const bad = Array.from(vm.runInContext('_badContent', s.ctx));
  assert.deepEqual(bad, ['TE', 'TE', 'TE', 'TE', 'TE', 'TE']);
});

// 6. Live theme reactivity via exactly ONE root-owned effect (0 effects on descendants).
check('6 lume.theme.set repaints all banner elements via a single root-owned effect (0 descendant effects)', () => {
  const s = boot(`
    globalThis._b = lume.ui.shell.Banner({
      tone: 'warning',
      title: 'Alert',
      message: 'Theme should repaint.',
      action: { label: 'FIX', onPress: function () {} },
      dismissible: true
    });
  `);
  const rootId = vm.runInContext('_b', s.ctx);
  let tree = buildTree(s.messages);
  const descIds = tree.descendants(rootId);
  assert.ok(descIds.length >= 12, 'expected stripe, content, action, dismiss + strokes');

  const rootEffCount = vm.runInContext('(__ownedEffects[' + rootId + '] || []).length', s.ctx);
  assert.equal(rootEffCount, 1, 'Banner root must own exactly 1 effect');
  for (const cid of descIds) {
    const childEffCount = vm.runInContext('(__ownedEffects[' + cid + '] || []).length', s.ctx);
    assert.equal(childEffCount, 0, 'descendant node ' + cid + ' must own 0 effects');
  }

  vm.runInContext(`lume.theme.set({
    colors: {
      bg: '#140E1A', primary: '#140E1A', surface: '#241B30', surfaceAlt: '#332744',
      text: '#FAF5FF', textDim: '#BFAFD1', accent: '#F59E0B', danger: '#F43F5E',
      success: '#22C55E'
    }
  });`, s.ctx);

  tree = buildTree(s.messages);
  const root = tree.nodes.get(rootId);
  const stripe = tree.nodes.get(root.children[0]);
  const contentCol = tree.nodes.get(root.children[1]);
  const titleNode = tree.nodes.get(contentCol.children[0]);
  const msgNode = tree.nodes.get(contentCol.children[1]);
  const actionBtn = tree.nodes.get(root.children[2]);
  const actionText = tree.nodes.get(actionBtn.children[0]);
  const dismissBtn = tree.nodes.get(root.children[3]);

  assert.equal(root.attrs[ATTR_BG_COLOR], mixHexVal('#F59E0B', '#241B30', 0.22), 'root bg repainted');
  assert.equal(stripe.attrs[ATTR_BG_COLOR], 0xF59E0B, 'stripe fg repainted to EMBER accent');
  assert.equal(titleNode.attrs[ATTR_TEXT_COLOR], 0xFAF5FF, 'title color repainted');
  assert.equal(msgNode.attrs[ATTR_TEXT_COLOR], 0xBFAFD1, 'message color repainted');
  assert.equal(actionText.attrs[ATTR_TEXT_COLOR], 0xF59E0B, 'action text repainted to tone fg');
  assert.equal(actionBtn.attrs[ATTR_BORDER_COLOR], 0xF59E0B, 'action border repainted to tone fg');
  for (const sid of dismissBtn.children) {
    assert.equal(tree.nodes.get(sid).attrs[ATTR_BG_COLOR], 0xBFAFD1, 'dismiss stroke repainted to textDim');
  }
});

// 7. Action button press fires onPress once; invalid action throws TypeError.
check('7 action renders tone-colored >=48x48 button calling onPress once and rejects invalid specs with TypeError', () => {
  const s = boot(`
    globalThis._clicks = 0;
    globalThis._b = lume.ui.shell.Banner({
      tone: 'danger',
      title: 'Offline',
      action: { label: 'RETRY', onPress: function () { _clicks++; } },
      dismissible: false
    });
    globalThis._badAction = [];
    var bad = [
      { label: '', onPress: function () {} },
      { label: 'GO', onPress: 'not-fn' },
      { label: 'GO' },
      { onPress: function () {} },
      'RETRY',
      []
    ];
    for (var i = 0; i < bad.length; i++) {
      try {
        lume.ui.shell.Banner({ title: 'T', action: bad[i] });
        _badAction.push('NO_THROW');
      } catch (e) {
        _badAction.push(e instanceof TypeError ? 'TE' : 'OTHER');
      }
    }
  `);
  const rootId = vm.runInContext('_b', s.ctx);
  const tree = buildTree(s.messages);
  const root = tree.nodes.get(rootId);
  const actionBtn = tree.nodes.get(root.children[2]);
  const actionText = tree.nodes.get(actionBtn.children[0]);

  assert.ok(actionBtn.attrs[ATTR_WIDTH] >= 48, 'action width >= 48');
  assert.ok(actionBtn.attrs[ATTR_HEIGHT] >= 48, 'action height >= 48');
  assert.equal(actionText.attrs[ATTR_TEXT], 'RETRY');
  assert.equal(actionText.attrs[ATTR_TEXT_COLOR], 0xFF6B79, 'action label follows danger tone');

  vm.runInContext('__lume_dispatchPress(' + actionBtn.id + ');', s.ctx);
  assert.equal(vm.runInContext('_clicks', s.ctx), 1, 'onPress invoked once');
  vm.runInContext('__lume_dispatchPress(' + actionBtn.id + ');', s.ctx);
  assert.equal(vm.runInContext('_clicks', s.ctx), 2, 'second click increments to 2');

  assert.deepEqual(Array.from(vm.runInContext('_badAction', s.ctx)), ['TE', 'TE', 'TE', 'TE', 'TE', 'TE']);
});

// 8. Dismiss default renders pure View-stroke X glyph and hides root BEFORE invoking onDismiss.
check('8 dismissible default renders pure View-stroke X glyph and hides root before invoking onDismiss', () => {
  const s = boot(`
    globalThis._events = [];
    globalThis._b = lume.ui.shell.Banner({
      title: 'Update available',
      onDismiss: function () { _events.push('onDismiss'); }
    });
  `);
  const rootId = vm.runInContext('_b', s.ctx);
  let tree = buildTree(s.messages);
  const root = tree.nodes.get(rootId);
  const dismissBtn = tree.nodes.get(root.children[2]);

  assert.equal(dismissBtn.kind, NODE_VIEW);
  assert.equal(dismissBtn.attrs[ATTR_WIDTH], 48);
  assert.equal(dismissBtn.attrs[ATTR_HEIGHT], 48);
  assert.equal(dismissBtn.children.length, 9, 'X glyph composed of 9 pure View stroke blocks');
  for (const sid of dismissBtn.children) {
    const stroke = tree.nodes.get(sid);
    assert.equal(stroke.kind, NODE_VIEW, 'dismiss glyph must use View strokes, not Text/Unicode');
  }

  // Record message index when onDismiss runs to verify root hides BEFORE callback.
  const beforeLen = s.messages.length;
  vm.runInContext(`
    var origEvents = _events;
    var rootId = _b;
    var origDispatch = __pressHandlers[${dismissBtn.id}];
    __lume_dispatchPress(${dismissBtn.id});
  `, s.ctx);

  const afterMsgs = s.messages.slice(beforeLen);
  const setH0 = afterMsgs.some(m => m[0] === 'attr' && m[1] === rootId && m[2] === ATTR_HEIGHT && m[3] === 0);
  const setOp0 = afterMsgs.some(m => m[0] === 'attr' && m[1] === rootId && m[2] === ATTR_OPACITY && m[3] === 0);
  const setVis0 = afterMsgs.some(m => m[0] === 'attr' && m[1] === rootId && m[2] === ATTR_VISIBLE && m[3] === 0);
  assert.ok(setH0, 'dismiss sets root height=0');
  assert.ok(setOp0, 'dismiss sets root opacity=0');
  assert.ok(setVis0, 'dismiss sets root visible=0 (LV_OBJ_FLAG_HIDDEN / display:none)');
  assert.deepEqual(Array.from(vm.runInContext('_events', s.ctx)), ['onDismiss']);

  // Verify ordering: hide attrs posted BEFORE onDismiss callback executes.
  const s2 = boot(`
    globalThis._order = [];
    var origSetAttr = lume.setAttr;
    lume.setAttr = function (id, attr, val) {
      if (id === globalThis._b && (attr === 3 || attr === 15 || attr === 5) && val === 0) {
        _order.push('hide:' + attr);
      }
      return origSetAttr(id, attr, val);
    };
    globalThis._b = lume.ui.shell.Banner({
      title: 'Order check',
      onDismiss: function () { _order.push('cb'); }
    });
  `);
  const t2 = buildTree(s2.messages);
  const dBtn2 = t2.nodes.get(vm.runInContext('_b', s2.ctx)).children[2];
  vm.runInContext('__lume_dispatchPress(' + dBtn2 + ');', s2.ctx);
  const order = vm.runInContext('_order', s2.ctx);
  assert.equal(order[order.length - 1], 'cb', 'onDismiss must run AFTER hide attrs: ' + JSON.stringify(order));
  assert.ok(order.indexOf('hide:5') < order.indexOf('cb'));
  assert.ok(order.indexOf('hide:3') < order.indexOf('cb'));
  assert.ok(order.indexOf('hide:15') < order.indexOf('cb'));
});

// 9. Repeated dismiss presses and missing onDismiss never throw; post-dismiss action is ignored.
check('9 repeated dismiss clicks and missing onDismiss are safe; action is ignored after dismiss', () => {
  const s = boot(`
    globalThis._dismissCalls = 0;
    globalThis._actionCalls = 0;
    globalThis._b1 = lume.ui.shell.Banner({
      title: 'With cb',
      action: { label: 'RUN', onPress: function () { _actionCalls++; } },
      onDismiss: function () { _dismissCalls++; }
    });
    globalThis._b2 = lume.ui.shell.Banner({ title: 'No cb' });
  `);
  const tree = buildTree(s.messages);
  const b1 = tree.nodes.get(vm.runInContext('_b1', s.ctx));
  const action1 = b1.children[2];
  const dismiss1 = b1.children[3];
  const b2 = tree.nodes.get(vm.runInContext('_b2', s.ctx));
  const dismiss2 = b2.children[2];

  vm.runInContext(`
    __lume_dispatchPress(${dismiss1});
    __lume_dispatchPress(${dismiss1});
    __lume_dispatchPress(${dismiss1});
    __lume_dispatchPress(${action1});
    __lume_dispatchPress(${dismiss2});
    __lume_dispatchPress(${dismiss2});
  `, s.ctx);

  assert.equal(vm.runInContext('_dismissCalls', s.ctx), 1, 'onDismiss called only once');
  assert.equal(vm.runInContext('_actionCalls', s.ctx), 0, 'action ignored after banner dismissed');
});

// 10. dismissible: false omits dismiss button and stroke nodes completely.
check('10 dismissible=false removes dismiss button, stroke nodes, and handler entirely', () => {
  const s = boot(`
    globalThis._b = lume.ui.shell.Banner({ title: 'Pinned', dismissible: false });
  `);
  const rootId = vm.runInContext('_b', s.ctx);
  const tree = buildTree(s.messages);
  const root = tree.nodes.get(rootId);
  assert.equal(root.children.length, 2, 'only stripe + content column when dismissible=false and no action');
  assert.equal(Object.keys(vm.runInContext('__pressHandlers', s.ctx)).length, 0, 'no press handler registered');
});

// 11. Zero timers across full Banner lifecycle.
check('11 zero setInterval/setTimeout calls across mount, theme switch, action, dismiss, and dispose', () => {
  const s = boot(`
    globalThis._timers = 0;
    var origTI = lume.system.setInterval;
    var origTO = lume.system.setTimeout;
    lume.system.setInterval = function () { _timers++; return origTI.apply(null, arguments); };
    lume.system.setTimeout = function () { _timers++; return origTO.apply(null, arguments); };
    globalThis._b = lume.ui.shell.Banner({
      tone: 'success',
      title: 'Zero timer',
      message: 'Inline bar never schedules timers.',
      action: { label: 'OK', onPress: function () {} },
      onDismiss: function () {}
    });
    lume.theme.set({ colors: { surface: '#101010', success: '#22C55E', text: '#FFFFFF', textDim: '#AAAAAA' } });
  `);
  const rootId = vm.runInContext('_b', s.ctx);
  const tree = buildTree(s.messages);
  const root = tree.nodes.get(rootId);
  vm.runInContext(`
    __lume_dispatchPress(${root.children[2]});
    __lume_dispatchPress(${root.children[3]});
    lume.ui.shell.dispose(${rootId});
  `, s.ctx);
  assert.equal(vm.runInContext('_timers', s.ctx), 0, 'Banner must make 0 timer calls');
});

// 12. shell.dispose(root) cleans up subtree, press handlers, and owned effect idempotently.
check('12 shell.dispose(root) removes subtree and owned effect cleanly and is idempotent', () => {
  const s = boot(`
    globalThis._b = lume.ui.shell.Banner({
      tone: 'info',
      title: 'Disposable',
      message: 'Clean up everything.',
      action: { label: 'DO', onPress: function () {} },
      dismissible: true
    });
  `);
  const rootId = vm.runInContext('_b', s.ctx);
  let tree = buildTree(s.messages);
  const root = tree.nodes.get(rootId);
  const actionBtnId = root.children[2];
  const dismissBtnId = root.children[3];

  assert.equal(vm.runInContext('(__ownedEffects[' + rootId + '] || []).length', s.ctx), 1);
  assert.equal(vm.runInContext('typeof __pressHandlers[' + actionBtnId + ']', s.ctx), 'function');
  assert.equal(vm.runInContext('typeof __pressHandlers[' + dismissBtnId + ']', s.ctx), 'function');

  vm.runInContext(`
    lume.ui.shell.dispose(${rootId});
    lume.ui.shell.dispose(${rootId});
  `, s.ctx);

  const removeCount = s.messages.filter(m => m[0] === 'remove' && m[1] === rootId).length;
  assert.equal(removeCount, 1, 'removeChild called once despite double dispose');
  assert.equal(vm.runInContext('__ownedEffects[' + rootId + ']', s.ctx), undefined, 'owned effect cleaned');
  assert.equal(vm.runInContext('__pressHandlers[' + actionBtnId + ']', s.ctx), undefined, 'action handler cleaned');
  assert.equal(vm.runInContext('__pressHandlers[' + dismissBtnId + ']', s.ctx), undefined, 'dismiss handler cleaned');

  const beforeTheme = s.messages.length;
  vm.runInContext("lume.theme.set({ colors: { surfaceAlt: '#222222', accent: '#FFFFFF', text: '#EEEEEE' } });", s.ctx);
  const allBannerIds = new Set([rootId, ...tree.descendants(rootId)]);
  const postWrites = s.messages.slice(beforeTheme).filter(m => m[0] === 'attr' && allBannerIds.has(m[1]));
  assert.equal(postWrites.length, 0, 'disposed banner receives 0 attr writes on theme.set');
});

// 13. Robustness on missing/non-object props and malformed style values.
check('13 missing/non-object props throw clean content TypeError and malformed style degrades safely', () => {
  const s = boot(`
    globalThis._propRes = [];
    var badProps = [undefined, null, 42, 'hello', [1, 2], true];
    for (var i = 0; i < badProps.length; i++) {
      try {
        lume.ui.shell.Banner(badProps[i]);
        _propRes.push('NO_THROW');
      } catch (e) {
        _propRes.push((e instanceof TypeError && e.message.indexOf('lume: Banner') === 0) ? 'CLEAN_TE' : 'BAD:' + e);
      }
    }
    globalThis._styleIds = [];
    var badStyles = [null, 123, 'red', [1, 2], false, undefined];
    for (var j = 0; j < badStyles.length; j++) {
      _styleIds.push(lume.ui.shell.Banner({ title: 'Safe ' + j, style: badStyles[j], dismissible: false }));
    }
  `);
  assert.deepEqual(
    Array.from(vm.runInContext('_propRes', s.ctx)),
    ['CLEAN_TE', 'CLEAN_TE', 'CLEAN_TE', 'CLEAN_TE', 'CLEAN_TE', 'CLEAN_TE']
  );
  const ids = vm.runInContext('_styleIds', s.ctx);
  assert.equal(ids.length, 6);
  for (const id of ids) assert.ok(typeof id === 'number' && id > 0);
});

// 14. parent forwarding and p.style highest-priority escape hatch.
check('14 parent forwards to root View and caller style overrides derived keys including background', () => {
  const s = boot(`
    globalThis._host = View({ style: { width: 400, height: 200, padding: 0, gap: 0, borderRadius: 0 } });
    globalThis._b = lume.ui.shell.Banner({
      parent: _host,
      tone: 'info',
      title: 'Custom styled',
      dismissible: false,
      style: {
        background: '#223344',
        borderRadius: 6,
        padding: 14,
        marginTop: 8
      }
    });
  `);
  const hostId = vm.runInContext('_host', s.ctx);
  const rootId = vm.runInContext('_b', s.ctx);
  let tree = buildTree(s.messages);
  const root = tree.nodes.get(rootId);

  assert.equal(root.parent, hostId, 'parent forwarded to root View');
  assert.equal(root.attrs[ATTR_BG_COLOR], 0x223344, 'caller style.background wins');
  assert.equal(root.attrs[ATTR_RADIUS], 6, 'caller style.borderRadius wins');
  assert.equal(root.attrs[ATTR_PADDING], 14, 'caller style.padding wins');
  assert.equal(root.attrs[ATTR_MARGIN_TOP], 8, 'caller style.marginTop applied');

  // Theme change must NOT clobber caller's explicit background, while stripe still repaints.
  vm.runInContext("lume.theme.set({ colors: { surfaceAlt: '#999999', accent: '#F59E0B', text: '#FFFFFF' } });", s.ctx);
  tree = buildTree(s.messages);
  assert.equal(tree.nodes.get(rootId).attrs[ATTR_BG_COLOR], 0x223344, 'caller background preserved across theme.set');
  assert.equal(tree.nodes.get(tree.nodes.get(rootId).children[0]).attrs[ATTR_BG_COLOR], 0xF59E0B, 'stripe still repaints');
});

// 15. Consumer app examples/banner_demo/app.js smoke, actions, dismiss, RESTORE, THEME & fallback.
check('15 banner_demo 4-tone Stack, action/dismiss status, RESTORE, THEME repaint, and banner n/a fallback', () => {
  const demoSrc = fs.readFileSync('examples/banner_demo/app.js', 'utf8');
  for (let i = 0; i < demoSrc.length; i++) {
    assert.ok(demoSrc.charCodeAt(i) < 128, 'non-ASCII char in banner_demo at index ' + i);
  }
  const body = demoSrc.replace(/^\s*import\s+['"][^'"]+['"];\s*\n/, '');
  const s = boot(body);
  let tree = buildTree(s.messages);

  assert.equal(tree.live.filter(n => n.kind === NODE_CANVAS).length, 0, '0 Canvas in banner_demo');
  for (const n of tree.live) {
    if (n.kind === NODE_TEXT && n.attrs[ATTR_TEXT_FONT] !== undefined) {
      assert.ok([14, 20, 32].includes(n.attrs[ATTR_TEXT_FONT]), 'fontSize must be 14/20/32');
    }
  }

  const ids0 = vm.runInContext('bannerDemo.getBannerIds()', s.ctx);
  assert.equal(ids0.length, 4, '4 tone banners mounted');
  assert.equal(vm.runInContext('bannerDemo.activeCount()', s.ctx), 4);

  // Press action on banner 0 (info / SYNC).
  const b0Action = tree.nodes.get(ids0[0]).children[2];
  vm.runInContext('__lume_dispatchPress(' + b0Action + ');', s.ctx);
  assert.equal(vm.runInContext('bannerDemo.lastEvent()', s.ctx), 'ACTION: INFO (SYNC)');

  // Dismiss banner 2 (warning).
  const b2Dismiss = tree.nodes.get(ids0[2]).children[3];
  vm.runInContext('__lume_dispatchPress(' + b2Dismiss + ');', s.ctx);
  assert.equal(vm.runInContext('bannerDemo.activeCount()', s.ctx), 3);
  assert.equal(vm.runInContext('bannerDemo.lastEvent()', s.ctx), 'DISMISSED: WARNING (3 LEFT)');
  tree = buildTree(s.messages);
  assert.equal(tree.nodes.get(ids0[2]).attrs[ATTR_VISIBLE], 0, 'dismissed banner hidden');

  // Press RESTORE -> disposes old 4 and mounts 4 fresh banners.
  const restoreBtn = vm.runInContext('bannerDemo.restoreBtn', s.ctx);
  vm.runInContext('__lume_dispatchPress(' + restoreBtn + ');', s.ctx);
  const ids1 = vm.runInContext('bannerDemo.getBannerIds()', s.ctx);
  assert.equal(ids1.length, 4);
  assert.notEqual(ids1[0], ids0[0], 'RESTORE mounts fresh banner ids');
  assert.equal(vm.runInContext('bannerDemo.activeCount()', s.ctx), 4);
  assert.equal(vm.runInContext('bannerDemo.lastEvent()', s.ctx), 'RESTORED ALL 4 BANNERS');
  tree = buildTree(s.messages);
  for (const oldId of ids0) assert.equal(tree.isAlive(oldId), false, 'old banner disposed on RESTORE');

  // Press THEME -> OCEAN -> EMBER repaints danger banner stripe to #F43F5E.
  const themeBtn = vm.runInContext('bannerDemo.themeBtn', s.ctx);
  vm.runInContext('__lume_dispatchPress(' + themeBtn + ');', s.ctx);
  assert.equal(vm.runInContext('bannerDemo.themeIdx()', s.ctx), 1);
  assert.equal(vm.runInContext('bannerDemo.lastEvent()', s.ctx), 'THEME: EMBER');
  tree = buildTree(s.messages);
  const dangerStripe = tree.nodes.get(ids1[3]).children[0];
  assert.equal(tree.nodes.get(dangerStripe).attrs[ATTR_BG_COLOR], 0xF43F5E, 'danger stripe repainted to EMBER');

  // Fallback when shell.Banner is absent.
  const fb = runApp(shell + '\ndelete lume.ui.shell.Banner;\n' + body);
  const fbTree = buildTree(fb.messages);
  const texts = fbTree.live.filter(n => n.kind === NODE_TEXT).map(n => n.attrs[ATTR_TEXT]);
  assert.ok(texts.includes('banner n/a'), 'missing shell.Banner renders banner n/a fallback');
});

console.log('ALL r356_banner CHECKS PASSED (' + cases + ' cases)');
