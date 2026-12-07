/* r354 host harness for lume.ui.shell.Stack:
 * responsive flex layout container built purely on View + owned effects
 * (zero Canvas, zero firmware/prelude changes, zero extra onPause hooks).
 * Covers defaults, row/column + wrap validation, dynamic direction getter
 * reactive ATTR_FLEX_FLOW updates, live theme.spacing gap + fallback 12 +
 * explicit gap isolation + RangeError checks, numeric and per-side padding
 * forms, justify/align whitelists with rich TypeError diagnostics, grow 0..255
 * validation, children flattening/filtering/TypeError guards, p.style highest-
 * priority overrides, shell.dispose(root) idempotent teardown of owned effects
 * and nested subtrees, and stack_demo consumer smoke + 'stack n/a' fallback.
 * Standalone CommonJS, no node --test.
 *
 *   node tests/r354_stack.js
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
const ATTR_FLEX_FLOW = 7;
const ATTR_FLEX_MAIN_ALIGN = 8;
const ATTR_FLEX_CROSS_ALIGN = 9;
const ATTR_PADDING = 10;
const ATTR_GAP = 11;
const ATTR_PAD_TOP = 30;
const ATTR_PAD_RIGHT = 31;
const ATTR_PAD_BOTTOM = 32;
const ATTR_PAD_LEFT = 33;
const ATTR_FLEX_GROW = 39;
const ATTR_TEXT_FONT = 55;

let cases = 0;
function check(name, fn) {
  fn();
  cases++;
  console.log('PASS r354_stack ' + name);
}

function boot(appJs, options) {
  return runApp(shell + '\n' + appJs, options);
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
check('1 exports shell.Stack returning View node id with defaults and 0 Canvas', () => {
  const s = boot(`
    globalThis._fnType = typeof lume.ui.shell.Stack;
    globalThis._st = lume.ui.shell.Stack();
  `);
  assert.equal(vm.runInContext('_fnType', s.ctx), 'function');
  const id = vm.runInContext('_st', s.ctx);
  assert.equal(typeof id, 'number');
  assert.ok(id > 0);
  const tree = buildTree(s.messages);
  const node = tree.nodes.get(id);
  assert.ok(node, 'View node exists');
  assert.equal(node.kind, NODE_VIEW);
  assert.equal(node.attrs[ATTR_FLEX_FLOW], 1, 'default direction is column (1)');
  assert.equal(node.attrs[ATTR_FLEX_MAIN_ALIGN], 0, 'default justify is start (0)');
  assert.equal(node.attrs[ATTR_FLEX_CROSS_ALIGN], 3, 'default align is stretch (3)');
  assert.equal(node.attrs[ATTR_PADDING], 0, 'default padding is 0');
  assert.equal(node.attrs[ATTR_GAP], 12, 'default gap follows theme spacing (12)');
  assert.equal(tree.live.filter(n => n.kind === NODE_CANVAS).length, 0, 'zero Canvas nodes');
});

// 2. direction row/column + wrap:'wrap' emit display:'flex', flexDirection, flexWrap via View spy.
check('2 row/column and row+wrap emit display:flex, flexDirection and flexWrap', () => {
  const s = boot(`
    globalThis.__calls = [];
    var origView = View;
    View = function (props, children) {
      __calls.push({
        parent: props.parent,
        style: Object.assign({}, props.style),
        childCount: Array.isArray(children) ? children.length : -1
      });
      return origView(props, children);
    };
    globalThis._r = lume.ui.shell.Stack({ direction: 'row' });
    globalThis._c = lume.ui.shell.Stack({ direction: 'column' });
    globalThis._rw = lume.ui.shell.Stack({ direction: 'row', wrap: 'wrap' });
  `);
  const calls = JSON.parse(vm.runInContext('JSON.stringify(__calls)', s.ctx));
  assert.equal(calls.length, 3);
  assert.equal(calls[0].style.display, 'flex');
  assert.equal(calls[0].style.flexDirection, 'row');
  assert.equal(calls[0].style.flexWrap, undefined);
  assert.equal(calls[1].style.display, 'flex');
  assert.equal(calls[1].style.flexDirection, 'column');
  assert.equal(calls[2].style.display, 'flex');
  assert.equal(calls[2].style.flexDirection, 'row');
  assert.equal(calls[2].style.flexWrap, 'wrap');

  const tree = buildTree(s.messages);
  assert.equal(tree.nodes.get(vm.runInContext('_r', s.ctx)).attrs[ATTR_FLEX_FLOW], 0);
  assert.equal(tree.nodes.get(vm.runInContext('_c', s.ctx)).attrs[ATTR_FLEX_FLOW], 1);
  assert.equal(tree.nodes.get(vm.runInContext('_rw', s.ctx)).attrs[ATTR_FLEX_FLOW], 2);
});

// 3. wrap:'wrap' on column throws RangeError; invalid direction/wrap throws TypeError.
check('3 wrap:wrap on column throws RangeError and invalid direction/wrap throws TypeError', () => {
  const s = boot('');
  assert.throws(
    () => vm.runInContext("lume.ui.shell.Stack({ direction: 'column', wrap: 'wrap' })", s.ctx),
    e => e.name === 'RangeError' && e.message === 'lume: Stack wrap is only supported on row direction'
  );
  assert.throws(
    () => vm.runInContext("lume.ui.shell.Stack({ wrap: 'wrap' })", s.ctx),
    e => e.name === 'RangeError' && e.message === 'lume: Stack wrap is only supported on row direction'
  );
  assert.throws(
    () => vm.runInContext("lume.ui.shell.Stack({ direction: 'diagonal' })", s.ctx),
    e => e.name === 'TypeError' && e.message.includes('diagonal')
  );
  assert.throws(
    () => vm.runInContext("lume.ui.shell.Stack({ wrap: 'reverse' })", s.ctx),
    e => e.name === 'TypeError' && e.message.includes('reverse')
  );
});

// 4. Dynamic direction getter re-applies ATTR_FLEX_FLOW reactively on signal change.
check('4 dynamic direction getter updates ATTR_FLEX_FLOW reactively on signal change', () => {
  const s = boot(`
    globalThis._dir = signal('row');
    globalThis._st = lume.ui.shell.Stack({ direction: function () { return _dir(); } });
  `);
  const id = vm.runInContext('_st', s.ctx);
  const initialFlowMsgs = s.messages.filter(m => m[0] === 'attr' && m[1] === id && m[2] === ATTR_FLEX_FLOW);
  assert.equal(initialFlowMsgs.length, 1, 'no redundant initial ATTR_FLEX_FLOW write');
  assert.equal(initialFlowMsgs[0][3], 0, 'starts in row (0)');

  vm.runInContext("_dir.set('column');", s.ctx);
  let tree = buildTree(s.messages);
  assert.equal(tree.nodes.get(id).attrs[ATTR_FLEX_FLOW], 1, 'switches to column (1)');

  vm.runInContext("_dir.set('row');", s.ctx);
  tree = buildTree(s.messages);
  assert.equal(tree.nodes.get(id).attrs[ATTR_FLEX_FLOW], 0, 'switches back to row (0)');

  // Dynamic getter + wrap:'wrap' rejects switching to column with RangeError.
  vm.runInContext(`
    globalThis._wrapDir = signal('row');
    globalThis._wst = lume.ui.shell.Stack({ direction: _wrapDir, wrap: 'wrap' });
  `, s.ctx);
  assert.equal(buildTree(s.messages).nodes.get(vm.runInContext('_wst', s.ctx)).attrs[ATTR_FLEX_FLOW], 2);
  assert.throws(
    () => vm.runInContext("_wrapDir.set('column');", s.ctx),
    e => e.name === 'RangeError' && e.message === 'lume: Stack wrap is only supported on row direction'
  );
});

// 5. Default gap tracks live theme.spacing, falls back to 12 when omitted, and adds 0 onPause hooks.
check('5 default gap tracks live theme.spacing, falls back to 12, and adds 0 onPause subscriptions', () => {
  const s = boot(`
    var origOnPause = lume.app.onPause;
    globalThis._pauseAdds = 0;
    lume.app.onPause = function (cb) { _pauseAdds++; return origOnPause(cb); };
    globalThis._beforeEff = __allEffects.length;
    globalThis._st = lume.ui.shell.Stack({});
    globalThis._afterEff = __allEffects.length;
  `);
  const id = vm.runInContext('_st', s.ctx);
  assert.equal(vm.runInContext('_pauseAdds', s.ctx), 0, 'Stack must not add any onPause hook');
  // 1 implicit radius effect from View + 1 owned Stack effect = 2 total effects.
  const ownedCount = vm.runInContext('__ownedEffects[_st].length', s.ctx);
  assert.equal(ownedCount, 2, '1 View radius effect + 1 Stack live gap effect');
  assert.equal(buildTree(s.messages).nodes.get(id).attrs[ATTR_GAP], 12);

  vm.runInContext("lume.theme.set({ spacing: 20, colors: { bg: '#07111D' } });", s.ctx);
  assert.equal(buildTree(s.messages).nodes.get(id).attrs[ATTR_GAP], 20, 'gap updates to theme.spacing=20');

  vm.runInContext("lume.theme.set({ spacing: 0, colors: { bg: '#07111D' } });", s.ctx);
  assert.equal(buildTree(s.messages).nodes.get(id).attrs[ATTR_GAP], 0, 'gap accepts theme.spacing=0');

  vm.runInContext("lume.theme.set({ colors: { bg: '#07111D' } });", s.ctx);
  assert.equal(buildTree(s.messages).nodes.get(id).attrs[ATTR_GAP], 12, 'undefined theme.spacing falls back to 12');
});

// 6. Explicit gap stays fixed across theme.set; invalid gap throws RangeError.
check('6 explicit gap ignores theme.set and invalid gap throws exact RangeError', () => {
  const s = boot(`
    globalThis._s0 = lume.ui.shell.Stack({ gap: 0 });
    globalThis._s8 = lume.ui.shell.Stack({ gap: 8 });
  `);
  const id0 = vm.runInContext('_s0', s.ctx);
  const id8 = vm.runInContext('_s8', s.ctx);
  assert.equal(buildTree(s.messages).nodes.get(id0).attrs[ATTR_GAP], 0);
  assert.equal(buildTree(s.messages).nodes.get(id8).attrs[ATTR_GAP], 8);

  const before = s.messages.length;
  vm.runInContext("lume.theme.set({ spacing: 24, colors: { bg: '#07111D' } });", s.ctx);
  const gapUpdates = s.messages.slice(before).filter(
    m => m[0] === 'attr' && (m[1] === id0 || m[1] === id8) && m[2] === ATTR_GAP
  );
  assert.equal(gapUpdates.length, 0, 'explicit gap must not react to theme.set');

  for (const bad of ['-1', '1.5', 'NaN', 'Infinity', "'12'", 'null']) {
    assert.throws(
      () => vm.runInContext('lume.ui.shell.Stack({ gap: ' + bad + ' })', s.ctx),
      e => e.name === 'RangeError' && e.message === 'lume: Stack gap must be a nonnegative integer',
      'bad gap ' + bad
    );
  }
});

// 7. padding numeric shorthand vs invalid types/ranges.
check('7 padding accepts nonnegative integer shorthand and rejects bad range/type', () => {
  const s = boot(`
    globalThis._p0 = lume.ui.shell.Stack({ padding: 0 });
    globalThis._p16 = lume.ui.shell.Stack({ padding: 16 });
  `);
  const tree = buildTree(s.messages);
  assert.equal(tree.nodes.get(vm.runInContext('_p0', s.ctx)).attrs[ATTR_PADDING], 0);
  assert.equal(tree.nodes.get(vm.runInContext('_p16', s.ctx)).attrs[ATTR_PADDING], 16);

  for (const bad of ['-4', '2.5', 'NaN', 'Infinity']) {
    assert.throws(
      () => vm.runInContext('lume.ui.shell.Stack({ padding: ' + bad + ' })', s.ctx),
      e => e.name === 'RangeError',
      'bad numeric padding ' + bad
    );
  }
  for (const bad of ["'12'", 'null', 'true', '[4,8]']) {
    assert.throws(
      () => vm.runInContext('lume.ui.shell.Stack({ padding: ' + bad + ' })', s.ctx),
      e => e.name === 'TypeError',
      'bad type padding ' + bad
    );
  }
});

// 8. padding per-side object fills missing sides with 0 and throws RangeError on negatives.
check('8 padding object maps per-side attrs, defaults missing sides to 0, rejects negative values', () => {
  const s = boot(`
    globalThis._po = lume.ui.shell.Stack({ padding: { top: 4, left: 10 } });
    globalThis._pa = lume.ui.shell.Stack({ padding: { top: 2, right: 6, bottom: 8, left: 12 } });
  `);
  const tree = buildTree(s.messages);
  const po = tree.nodes.get(vm.runInContext('_po', s.ctx));
  assert.equal(po.attrs[ATTR_PAD_TOP], 4);
  assert.equal(po.attrs[ATTR_PAD_RIGHT], 0);
  assert.equal(po.attrs[ATTR_PAD_BOTTOM], 0);
  assert.equal(po.attrs[ATTR_PAD_LEFT], 10);

  const pa = tree.nodes.get(vm.runInContext('_pa', s.ctx));
  assert.equal(pa.attrs[ATTR_PAD_TOP], 2);
  assert.equal(pa.attrs[ATTR_PAD_RIGHT], 6);
  assert.equal(pa.attrs[ATTR_PAD_BOTTOM], 8);
  assert.equal(pa.attrs[ATTR_PAD_LEFT], 12);

  for (const expr of [
    '{ top: -1 }', '{ right: -2 }', '{ bottom: 1.5 }', '{ left: NaN }'
  ]) {
    assert.throws(
      () => vm.runInContext('lume.ui.shell.Stack({ padding: ' + expr + ' })', s.ctx),
      e => e.name === 'RangeError',
      'bad side padding ' + expr
    );
  }
});

// 9. justify whitelist passthrough + TypeError with invalid value and allowed set.
check('9 justify accepts all 6 valid values and throws descriptive TypeError on invalid', () => {
  const valid = ['start', 'end', 'center', 'space-between', 'space-around', 'space-evenly'];
  const s = boot(`
    globalThis._ids = ${JSON.stringify(valid)}.map(function (j) {
      return lume.ui.shell.Stack({ justify: j });
    });
  `);
  const ids = vm.runInContext('_ids', s.ctx);
  const tree = buildTree(s.messages);
  valid.forEach((v, idx) => {
    assert.equal(tree.nodes.get(ids[idx]).attrs[ATTR_FLEX_MAIN_ALIGN], idx, 'justify ' + v);
  });

  assert.throws(
    () => vm.runInContext("lume.ui.shell.Stack({ justify: 'middle' })", s.ctx),
    e => e.name === 'TypeError' &&
      e.message.includes('middle') &&
      e.message.includes('space-between') &&
      e.message.includes('space-evenly')
  );
  assert.throws(
    () => vm.runInContext('lume.ui.shell.Stack({ justify: 123 })', s.ctx),
    e => e.name === 'TypeError' && e.message.includes('123')
  );
});

// 10. align whitelist passthrough + TypeError with invalid value and allowed set.
check('10 align accepts all 4 valid values and throws descriptive TypeError on invalid', () => {
  const valid = ['start', 'end', 'center', 'stretch'];
  const s = boot(`
    globalThis._ids = ${JSON.stringify(valid)}.map(function (a) {
      return lume.ui.shell.Stack({ align: a });
    });
  `);
  const ids = vm.runInContext('_ids', s.ctx);
  const tree = buildTree(s.messages);
  valid.forEach((v, idx) => {
    assert.equal(tree.nodes.get(ids[idx]).attrs[ATTR_FLEX_CROSS_ALIGN], idx, 'align ' + v);
  });

  assert.throws(
    () => vm.runInContext("lume.ui.shell.Stack({ align: 'baseline' })", s.ctx),
    e => e.name === 'TypeError' &&
      e.message.includes('baseline') &&
      e.message.includes('stretch') &&
      e.message.includes('center')
  );
  assert.throws(
    () => vm.runInContext('lume.ui.shell.Stack({ align: false })', s.ctx),
    e => e.name === 'TypeError' && e.message.includes('false')
  );
});

// 11. grow integer 0..255 maps to ATTR_FLEX_GROW; invalid values throw RangeError.
check('11 grow accepts integer 0..255 and throws RangeError outside range', () => {
  const s = boot(`
    globalThis._g0 = lume.ui.shell.Stack({ grow: 0 });
    globalThis._g2 = lume.ui.shell.Stack({ grow: 2 });
    globalThis._g255 = lume.ui.shell.Stack({ grow: 255 });
  `);
  const tree = buildTree(s.messages);
  assert.equal(tree.nodes.get(vm.runInContext('_g0', s.ctx)).attrs[ATTR_FLEX_GROW], 0);
  assert.equal(tree.nodes.get(vm.runInContext('_g2', s.ctx)).attrs[ATTR_FLEX_GROW], 2);
  assert.equal(tree.nodes.get(vm.runInContext('_g255', s.ctx)).attrs[ATTR_FLEX_GROW], 255);

  for (const bad of ['-1', '256', '1.2', 'NaN', "'1'"]) {
    assert.throws(
      () => vm.runInContext('lume.ui.shell.Stack({ grow: ' + bad + ' })', s.ctx),
      e => e.name === 'RangeError',
      'bad grow ' + bad
    );
  }
});

// 12. children normalization: undefined, single id, nested arrays, null/false dropped, bad throws TypeError.
check('12 children accepts undefined, single id, nested arrays with null/false dropped, rejects bad values', () => {
  const s = boot(`
    globalThis._empty = lume.ui.shell.Stack({}, undefined);
    globalThis._emptyArr = lume.ui.shell.Stack({}, [null, false, undefined]);
    globalThis._t1 = Text({ text: 'One' });
    globalThis._single = lume.ui.shell.Stack({}, _t1);
    globalThis._a = Text({ text: 'A' });
    globalThis._b = Text({ text: 'B' });
    globalThis._c = Text({ text: 'C' });
    globalThis._nested = lume.ui.shell.Stack({}, [
      _a,
      false && Text({ text: 'Nope' }),
      null,
      [_b, [undefined, _c, false]]
    ]);
  `);
  const tree = buildTree(s.messages);
  assert.deepEqual(tree.nodes.get(vm.runInContext('_empty', s.ctx)).children, []);
  assert.deepEqual(tree.nodes.get(vm.runInContext('_emptyArr', s.ctx)).children, []);
  assert.deepEqual(tree.nodes.get(vm.runInContext('_single', s.ctx)).children, [vm.runInContext('_t1', s.ctx)]);
  assert.deepEqual(tree.nodes.get(vm.runInContext('_nested', s.ctx)).children, [
    vm.runInContext('_a', s.ctx),
    vm.runInContext('_b', s.ctx),
    vm.runInContext('_c', s.ctx)
  ]);

  for (const bad of ["'oops'", '{}', 'true', '[_a, "bad"]', '-1', '1.5', 'NaN']) {
    assert.throws(
      () => vm.runInContext('lume.ui.shell.Stack({}, ' + bad + ')', s.ctx),
      e => e.name === 'TypeError',
      'bad children ' + bad
    );
  }
});

// 13. p.style has highest priority over every Stack-derived key (including flexDirection, gap, padding).
check('13 p.style wins over Stack-derived keys including flexDirection, gap, and padding', () => {
  const s = boot(`
    globalThis._dir = signal('column');
    globalThis._st = lume.ui.shell.Stack({
      direction: _dir,
      justify: 'start',
      align: 'start',
      padding: { top: 10, left: 10 },
      grow: 1,
      style: {
        flexDirection: 'row',
        justifyContent: 'center',
        alignItems: 'center',
        gap: 4,
        padding: 20,
        flexGrow: 3,
        background: '#123456'
      }
    });
  `);
  const id = vm.runInContext('_st', s.ctx);
  const tree = buildTree(s.messages);
  const node = tree.nodes.get(id);
  assert.equal(node.attrs[ATTR_FLEX_FLOW], 0, 'style.flexDirection row wins over column');
  assert.equal(node.attrs[ATTR_FLEX_MAIN_ALIGN], 2, 'style.justifyContent center wins');
  assert.equal(node.attrs[ATTR_FLEX_CROSS_ALIGN], 2, 'style.alignItems center wins');
  assert.equal(node.attrs[ATTR_GAP], 4, 'style.gap wins');
  assert.equal(node.attrs[ATTR_PADDING], 20, 'style.padding wins');
  assert.equal(node.attrs[ATTR_PAD_TOP], undefined, 'per-side padding cleared when style.padding overrides');
  assert.equal(node.attrs[ATTR_FLEX_GROW], 3, 'style.flexGrow wins');
  assert.equal(node.attrs[ATTR_BG_COLOR], 0x123456, 'style.background applied');

  // Post-mount updates to dir signal and theme.spacing must not clobber style overrides.
  const before = s.messages.length;
  vm.runInContext("_dir.set('row'); _dir.set('column'); lume.theme.set({ spacing: 30, colors: { bg: '#07111D' } });", s.ctx);
  const clobber = s.messages.slice(before).filter(
    m => m[0] === 'attr' && m[1] === id && (m[2] === ATTR_FLEX_FLOW || m[2] === ATTR_GAP)
  );
  assert.equal(clobber.length, 0, 'style overrides must not be overwritten by live effects');
});

// 14. parent prop attaches Stack directly under given parent node id.
check('14 parent prop mounts Stack under specified parent node id', () => {
  const s = boot(`
    globalThis._host = View({ style: { width: 480, height: 480 } });
    globalThis._st = lume.ui.shell.Stack({ parent: _host, direction: 'row' }, [Text({ text: 'Hi' })]);
  `);
  const tree = buildTree(s.messages);
  const hostId = vm.runInContext('_host', s.ctx);
  const stId = vm.runInContext('_st', s.ctx);
  assert.equal(tree.nodes.get(stId).parent, hostId);
  assert.ok(tree.nodes.get(hostId).children.includes(stId));
});

// 15. shell.dispose(root) detaches owned effects and nested subtree, blocks post-dispose updates, and is idempotent.
check('15 shell.dispose(root) detaches owned effects and nested subtree idempotently', () => {
  const s = boot(`
    globalThis._dir = signal('row');
    globalThis._txt = signal('LIVE');
    globalThis._inner = lume.ui.shell.Stack({ direction: _dir }, [Text({ text: _txt })]);
    globalThis._outer = lume.ui.shell.Stack({ direction: _dir }, [_inner]);
  `);
  const outerId = vm.runInContext('_outer', s.ctx);
  const innerId = vm.runInContext('_inner', s.ctx);
  assert.ok(vm.runInContext('__ownedEffects[_outer].length > 0', s.ctx));
  assert.ok(vm.runInContext('__ownedEffects[_inner].length > 0', s.ctx));

  vm.runInContext('lume.ui.shell.dispose(_outer); lume.ui.shell.dispose(_outer);', s.ctx);
  assert.equal(
    s.messages.filter(m => m[0] === 'remove' && m[1] === outerId).length,
    1,
    'second dispose must be a no-op'
  );
  assert.equal(vm.runInContext('__ownedEffects[_outer]', s.ctx), undefined);
  assert.equal(vm.runInContext('__ownedEffects[_inner]', s.ctx), undefined);

  const before = s.messages.length;
  vm.runInContext(`
    _dir.set('column');
    _txt.set('DEAD');
    lume.theme.set({ spacing: 28, colors: { bg: '#000000' } });
  `, s.ctx);
  const postAttr = s.messages.slice(before).filter(
    m => m[0] === 'attr' && (m[1] === outerId || m[1] === innerId)
  );
  assert.equal(postAttr.length, 0, 'disposed outer and nested inner Stack receive zero post-dispose attrs');
});

// 16. Consumer app examples/stack_demo/app.js full interaction, theme spacing repaint, and stack n/a fallback.
check('16 stack_demo row strip, signal direction toggle, justify cycle, theme spacing repaint, and stack n/a fallback', () => {
  const demoSrc = fs.readFileSync('examples/stack_demo/app.js', 'utf8')
    .replace(/^import\s+['"][^'"]+['"];?\s*\n/, '');
  const s = boot(demoSrc);
  const tree = buildTree(s.messages);
  assert.equal(tree.live.filter(n => n.kind === NODE_CANVAS).length, 0, 'demo uses 0 Canvas');

  // Font size discipline: strictly 14 / 20 / 32 only.
  for (const n of tree.live) {
    if (n.kind === NODE_TEXT && n.attrs[ATTR_TEXT_FONT] !== undefined) {
      assert.ok([14, 20, 32].includes(n.attrs[ATTR_TEXT_FONT]),
        'unexpected fontSize ' + n.attrs[ATTR_TEXT_FONT]);
    }
  }

  const stripId = vm.runInContext('stackDemo.stripStack', s.ctx);
  const dynId = vm.runInContext('stackDemo.dynamicStack', s.ctx);
  const dirBtn = vm.runInContext('stackDemo.dirBtn', s.ctx);
  const justifyBtn = vm.runInContext('stackDemo.justifyBtn', s.ctx);
  const themeBtn = vm.runInContext('stackDemo.themeBtn', s.ctx);

  // Initial state: row strip, dynamic row, justify start (0), gap 12.
  assert.equal(tree.nodes.get(stripId).attrs[ATTR_FLEX_FLOW], 0);
  assert.equal(tree.nodes.get(stripId).attrs[ATTR_GAP], 12);
  assert.equal(tree.nodes.get(dynId).attrs[ATTR_FLEX_FLOW], 0);
  assert.equal(tree.nodes.get(dynId).attrs[ATTR_GAP], 12);
  const j0 = vm.runInContext('stackDemo.getJustifyStack()', s.ctx);
  assert.equal(tree.nodes.get(j0).attrs[ATTR_FLEX_MAIN_ALIGN], 0, 'initial justify is start (0)');

  // Toggle direction: row -> column -> row via signal getter.
  s.press(dirBtn);
  assert.equal(vm.runInContext('stackDemo.dir()', s.ctx), 'column');
  assert.equal(buildTree(s.messages).nodes.get(dynId).attrs[ATTR_FLEX_FLOW], 1);
  s.press(dirBtn);
  assert.equal(vm.runInContext('stackDemo.dir()', s.ctx), 'row');
  assert.equal(buildTree(s.messages).nodes.get(dynId).attrs[ATTR_FLEX_FLOW], 0);

  // Cycle justify: start (0) -> center (2) -> space-between (3) -> start (0), disposing prior Stack.
  s.press(justifyBtn);
  const j1 = vm.runInContext('stackDemo.getJustifyStack()', s.ctx);
  assert.notEqual(j1, j0);
  let t = buildTree(s.messages);
  assert.equal(t.isAlive(j0), false, 'previous justify Stack disposed');
  assert.equal(t.nodes.get(j1).attrs[ATTR_FLEX_MAIN_ALIGN], 2, 'justify center (2)');

  s.press(justifyBtn);
  const j2 = vm.runInContext('stackDemo.getJustifyStack()', s.ctx);
  t = buildTree(s.messages);
  assert.equal(t.isAlive(j1), false);
  assert.equal(t.nodes.get(j2).attrs[ATTR_FLEX_MAIN_ALIGN], 3, 'justify space-between (3)');

  // Toggle theme: OCEAN (spacing 12) -> EMBER (spacing 18) repaints live gaps across all Stacks.
  s.press(themeBtn);
  assert.equal(vm.runInContext('stackDemo.themeIdx()', s.ctx), 1);
  t = buildTree(s.messages);
  assert.equal(t.nodes.get(stripId).attrs[ATTR_GAP], 18);
  assert.equal(t.nodes.get(dynId).attrs[ATTR_GAP], 18);
  assert.equal(t.nodes.get(j2).attrs[ATTR_GAP], 18);

  // Toggle theme back -> OCEAN (spacing 12).
  s.press(themeBtn);
  assert.equal(vm.runInContext('stackDemo.themeIdx()', s.ctx), 0);
  t = buildTree(s.messages);
  assert.equal(t.nodes.get(stripId).attrs[ATTR_GAP], 12);
  assert.equal(t.nodes.get(dynId).attrs[ATTR_GAP], 12);
  assert.equal(t.nodes.get(j2).attrs[ATTR_GAP], 12);

  // Fallback when shell.Stack (or lume.ui.shell) is unavailable -> renders 'stack n/a'.
  const sNoStack = boot('delete lume.ui.shell.Stack;\n' + demoSrc);
  const fb1 = buildTree(sNoStack.messages);
  assert.ok(
    fb1.live.find(n => n.kind === NODE_TEXT && n.attrs[ATTR_TEXT] === 'stack n/a'),
    'missing shell.Stack renders stack n/a fallback'
  );
  const sNoShell = boot('delete lume.ui.shell;\n' + demoSrc);
  const fb2 = buildTree(sNoShell.messages);
  assert.ok(
    fb2.live.find(n => n.kind === NODE_TEXT && n.attrs[ATTR_TEXT] === 'stack n/a'),
    'missing lume.ui.shell renders stack n/a fallback'
  );
});

console.log('ALL r354_stack CHECKS PASSED (' + cases + ' cases)');
