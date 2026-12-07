/* r355 host harness for lume.ui.shell.Divider:
 * pure View separator component (zero Canvas, zero firmware/prelude changes,
 * zero extra onPause hooks).
 * Covers defaults, horizontal/vertical orientations, solid/inset/dashed
 * variants, segment count math (explicit length, parent width/height inference,
 * screen fallback, length=0), margin padding breathing room, live theme textDim
 * and named-token repaint via single root-owned effect, static hex isolation,
 * shell.dispose(root) subtree cleanup & idempotency, malformed props
 * resilience, numeric RangeError checks with field names, color/orientation/
 * variant TypeError checks, parent/style overrides, and divider_demo consumer
 * smoke + 'divider n/a' fallback.
 * Standalone CommonJS, no node --test.
 *
 *   node tests/r355_divider.js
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
const ATTR_WIDTH = 2;
const ATTR_HEIGHT = 3;
const ATTR_PARENT = 6;
const ATTR_FLEX_FLOW = 7;
const ATTR_PADDING = 10;
const ATTR_GAP = 11;
const ATTR_RADIUS = 12;
const ATTR_WIDTH_PCT = 16;
const ATTR_HEIGHT_PCT = 17;
const ATTR_PAD_TOP = 30;
const ATTR_PAD_RIGHT = 31;
const ATTR_PAD_BOTTOM = 32;
const ATTR_PAD_LEFT = 33;
const ATTR_TEXT_FONT = 55;

let cases = 0;
function check(name, fn) {
  fn();
  cases++;
  console.log('PASS r355_divider ' + name);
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

// 1. Export, single View root, defaults, zero Canvas, zero extra onPause.
check('1 exports shell.Divider returning View node with horizontal solid defaults, 0 Canvas and 0 onPause', () => {
  const s = boot(`
    var origOnPause = lume.app.onPause;
    globalThis._pauseAdds = 0;
    lume.app.onPause = function (cb) { _pauseAdds++; return origOnPause(cb); };
    globalThis._fnType = typeof lume.ui.shell.Divider;
    globalThis._d = lume.ui.shell.Divider();
  `);
  assert.equal(vm.runInContext('_fnType', s.ctx), 'function');
  assert.equal(vm.runInContext('_pauseAdds', s.ctx), 0, 'Divider must not subscribe to onPause');
  const id = vm.runInContext('_d', s.ctx);
  assert.equal(typeof id, 'number');
  assert.ok(id > 0);
  const tree = buildTree(s.messages);
  const node = tree.nodes.get(id);
  assert.ok(node, 'root View exists');
  assert.equal(node.kind, NODE_VIEW);
  assert.equal(node.children.length, 0, 'default solid margin=0 is a single View');
  assert.equal(node.attrs[ATTR_WIDTH_PCT], 100, 'default horizontal spans 100% width');
  assert.equal(node.attrs[ATTR_HEIGHT], 1, 'default thickness is 1px');
  assert.equal(node.attrs[ATTR_BG_COLOR], 0x9EB3C6, 'default color is theme textDim');
  assert.equal(node.attrs[ATTR_RADIUS], 0, 'divider borderRadius is 0');
  assert.equal(node.attrs[ATTR_PADDING], 0);
  assert.equal(tree.live.filter(n => n.kind === NODE_CANVAS).length, 0, 'zero Canvas nodes');
});

// 2. Orientation horizontal vs vertical affects real width/height for stretch and explicit length.
check('2 orientation horizontal vs vertical swaps width/height for stretch and explicit length + thickness', () => {
  const s = boot(`
    globalThis._hs = lume.ui.shell.Divider({ orientation: 'horizontal' });
    globalThis._vs = lume.ui.shell.Divider({ orientation: 'vertical' });
    globalThis._hl = lume.ui.shell.Divider({ orientation: 'horizontal', length: 240, thickness: 3 });
    globalThis._vl = lume.ui.shell.Divider({ orientation: 'vertical', length: 180, thickness: 4 });
  `);
  const tree = buildTree(s.messages);
  const hs = tree.nodes.get(vm.runInContext('_hs', s.ctx));
  const vs = tree.nodes.get(vm.runInContext('_vs', s.ctx));
  const hl = tree.nodes.get(vm.runInContext('_hl', s.ctx));
  const vl = tree.nodes.get(vm.runInContext('_vl', s.ctx));

  assert.equal(hs.attrs[ATTR_WIDTH_PCT], 100);
  assert.equal(hs.attrs[ATTR_HEIGHT], 1);
  assert.equal(hs.attrs[ATTR_HEIGHT_PCT], undefined);

  assert.equal(vs.attrs[ATTR_WIDTH], 1);
  assert.equal(vs.attrs[ATTR_HEIGHT_PCT], 100);
  assert.equal(vs.attrs[ATTR_WIDTH_PCT], undefined);

  assert.equal(hl.attrs[ATTR_WIDTH], 240);
  assert.equal(hl.attrs[ATTR_HEIGHT], 3);

  assert.equal(vl.attrs[ATTR_WIDTH], 4);
  assert.equal(vl.attrs[ATTR_HEIGHT], 180);
});

// 3. Variant solid with custom thickness (1..8) and hex color.
check('3 solid variant honors thickness 1..8 and explicit #RRGGBB color', () => {
  const s = boot(`
    globalThis._d1 = lume.ui.shell.Divider({ variant: 'solid', thickness: 1, color: '#40D8B0' });
    globalThis._d8 = lume.ui.shell.Divider({ variant: 'solid', thickness: 8, length: 120, color: '#ff6b79' });
  `);
  const tree = buildTree(s.messages);
  const d1 = tree.nodes.get(vm.runInContext('_d1', s.ctx));
  const d8 = tree.nodes.get(vm.runInContext('_d8', s.ctx));
  assert.equal(d1.attrs[ATTR_HEIGHT], 1);
  assert.equal(d1.attrs[ATTR_BG_COLOR], 0x40D8B0);
  assert.equal(d8.attrs[ATTR_HEIGHT], 8);
  assert.equal(d8.attrs[ATTR_WIDTH], 120);
  assert.equal(d8.attrs[ATTR_BG_COLOR], 0xFF6B79);
});

// 4. Variant inset horizontal and vertical (default 12, custom inset, length subtraction & zero clamp).
check('4 inset variant applies start/end padding and shrinks inner line length cleanly', () => {
  const s = boot(`
    globalThis._hi = lume.ui.shell.Divider({ variant: 'inset' });
    globalThis._hl = lume.ui.shell.Divider({ variant: 'inset', length: 200, inset: 20, thickness: 2 });
    globalThis._hc = lume.ui.shell.Divider({ variant: 'inset', length: 16, inset: 12 });
    globalThis._vi = lume.ui.shell.Divider({ orientation: 'vertical', variant: 'inset', length: 100, inset: 15, thickness: 3 });
  `);
  const tree = buildTree(s.messages);

  const hi = tree.nodes.get(vm.runInContext('_hi', s.ctx));
  assert.equal(hi.attrs[ATTR_WIDTH_PCT], 100);
  assert.equal(hi.attrs[ATTR_PAD_LEFT], 12);
  assert.equal(hi.attrs[ATTR_PAD_RIGHT], 12);
  assert.equal(hi.children.length, 1);
  const hiLine = tree.nodes.get(hi.children[0]);
  assert.equal(hiLine.attrs[ATTR_WIDTH_PCT], 100);
  assert.equal(hiLine.attrs[ATTR_HEIGHT], 1);
  assert.equal(hiLine.attrs[ATTR_BG_COLOR], 0x9EB3C6);

  const hl = tree.nodes.get(vm.runInContext('_hl', s.ctx));
  assert.equal(hl.attrs[ATTR_WIDTH], 200);
  assert.equal(hl.attrs[ATTR_HEIGHT], 2);
  assert.equal(hl.attrs[ATTR_PAD_LEFT], 20);
  assert.equal(hl.attrs[ATTR_PAD_RIGHT], 20);
  const hlLine = tree.nodes.get(hl.children[0]);
  assert.equal(hlLine.attrs[ATTR_WIDTH], 160, '200 - 2*20 = 160');
  assert.equal(hlLine.attrs[ATTR_HEIGHT], 2);

  const hc = tree.nodes.get(vm.runInContext('_hc', s.ctx));
  const hcLine = tree.nodes.get(hc.children[0]);
  assert.equal(hcLine.attrs[ATTR_WIDTH], 0, '2*inset > length clamps inner line to 0');

  const vi = tree.nodes.get(vm.runInContext('_vi', s.ctx));
  assert.equal(vi.attrs[ATTR_WIDTH], 3);
  assert.equal(vi.attrs[ATTR_HEIGHT], 100);
  assert.equal(vi.attrs[ATTR_PAD_TOP], 15);
  assert.equal(vi.attrs[ATTR_PAD_BOTTOM], 15);
  const viLine = tree.nodes.get(vi.children[0]);
  assert.equal(viLine.attrs[ATTR_WIDTH], 3);
  assert.equal(viLine.attrs[ATTR_HEIGHT], 70, '100 - 2*15 = 70');
});

// 5. Variant dashed horizontal and vertical: exact Math.ceil(length/(dash+gap)) segments, pure Views.
check('5 dashed variant creates Math.ceil(length/(dash+gap)) View segments with dash length and gap', () => {
  const s = boot(`
    globalThis._dh = lume.ui.shell.Divider({ variant: 'dashed', length: 100, dash: 4, gap: 4, thickness: 2 });
    globalThis._dh2 = lume.ui.shell.Divider({ variant: 'dashed', length: 50, dash: 6, gap: 3, thickness: 1 });
    globalThis._dv = lume.ui.shell.Divider({ orientation: 'vertical', variant: 'dashed', length: 90, dash: 5, gap: 5, thickness: 3 });
  `);
  const tree = buildTree(s.messages);

  const dh = tree.nodes.get(vm.runInContext('_dh', s.ctx));
  assert.equal(dh.attrs[ATTR_FLEX_FLOW], 0, 'horizontal dashed uses row flex');
  assert.equal(dh.attrs[ATTR_GAP], 4);
  assert.equal(dh.children.length, Math.ceil(100 / (4 + 4)), '13 segments for 100/(4+4)');
  for (const cid of dh.children) {
    const seg = tree.nodes.get(cid);
    assert.equal(seg.kind, NODE_VIEW);
    assert.equal(seg.attrs[ATTR_WIDTH], 4);
    assert.equal(seg.attrs[ATTR_HEIGHT], 2);
    assert.equal(seg.attrs[ATTR_BG_COLOR], 0x9EB3C6);
  }

  const dh2 = tree.nodes.get(vm.runInContext('_dh2', s.ctx));
  assert.equal(dh2.children.length, Math.ceil(50 / (6 + 3)), '6 segments for 50/(6+3)');
  assert.equal(dh2.attrs[ATTR_GAP], 3);
  assert.equal(tree.nodes.get(dh2.children[0]).attrs[ATTR_WIDTH], 6);

  const dv = tree.nodes.get(vm.runInContext('_dv', s.ctx));
  assert.equal(dv.attrs[ATTR_FLEX_FLOW], 1, 'vertical dashed uses column flex');
  assert.equal(dv.attrs[ATTR_GAP], 5);
  assert.equal(dv.children.length, Math.ceil(90 / (5 + 5)), '9 segments for 90/(5+5)');
  for (const cid of dv.children) {
    const seg = tree.nodes.get(cid);
    assert.equal(seg.attrs[ATTR_WIDTH], 3);
    assert.equal(seg.attrs[ATTR_HEIGHT], 5);
  }
  assert.equal(tree.live.filter(n => n.kind === NODE_CANVAS).length, 0);
  assert.equal(tree.live.filter(n => n.kind === NODE_TEXT).length, 0);
});

// 6. Dashed length inference from mocked parent width/height, screen fallback, and length=0.
check('6 dashed infers length from parent style or __lumeScreen and handles length=0', () => {
  const s = boot(`
    globalThis._pH = View({ style: { width: 160, height: 120, padding: 0, gap: 0 } });
    globalThis._dpH = lume.ui.shell.Divider({ parent: _pH, variant: 'dashed', dash: 8, gap: 8 });
    globalThis._dpV = lume.ui.shell.Divider({ parent: _pH, orientation: 'vertical', variant: 'dashed', dash: 10, gap: 10 });
    globalThis._dScr = lume.ui.shell.Divider({ variant: 'dashed', dash: 10, gap: 10 });
    globalThis._dZero = lume.ui.shell.Divider({ variant: 'dashed', length: 0 });
  `, { screen: { w: 320, h: 240 } });
  const tree = buildTree(s.messages);

  assert.equal(tree.nodes.get(vm.runInContext('_dpH', s.ctx)).children.length, Math.ceil(160 / 16));
  assert.equal(tree.nodes.get(vm.runInContext('_dpV', s.ctx)).children.length, Math.ceil(120 / 20));
  assert.equal(tree.nodes.get(vm.runInContext('_dScr', s.ctx)).children.length, Math.ceil(320 / 20));
  const dZero = tree.nodes.get(vm.runInContext('_dZero', s.ctx));
  assert.equal(dZero.children.length, 0, 'length=0 creates zero segments');
  assert.equal(dZero.attrs[ATTR_WIDTH], 0);
});

// 7. Margin breathing room via View padding across solid, inset and dashed.
check('7 margin applies cross-axis View padding and expands container without thickening the line', () => {
  const s = boot(`
    globalThis._sm = lume.ui.shell.Divider({ variant: 'solid', thickness: 2, margin: 6, length: 200 });
    globalThis._vm = lume.ui.shell.Divider({ orientation: 'vertical', variant: 'solid', thickness: 2, margin: 5, length: 80 });
    globalThis._im = lume.ui.shell.Divider({ variant: 'inset', thickness: 1, inset: 10, margin: 8, length: 100 });
    globalThis._dm = lume.ui.shell.Divider({ variant: 'dashed', thickness: 3, margin: 4, length: 40, dash: 4, gap: 4 });
  `);
  const tree = buildTree(s.messages);

  const sm = tree.nodes.get(vm.runInContext('_sm', s.ctx));
  assert.equal(sm.attrs[ATTR_HEIGHT], 2 + 12);
  assert.equal(sm.attrs[ATTR_PAD_TOP], 6);
  assert.equal(sm.attrs[ATTR_PAD_BOTTOM], 6);
  assert.equal(sm.attrs[ATTR_BG_COLOR], undefined, 'margin wrapper is transparent');
  assert.equal(sm.children.length, 1);
  assert.equal(tree.nodes.get(sm.children[0]).attrs[ATTR_HEIGHT], 2);

  const vmNode = tree.nodes.get(vm.runInContext('_vm', s.ctx));
  assert.equal(vmNode.attrs[ATTR_WIDTH], 2 + 10);
  assert.equal(vmNode.attrs[ATTR_PAD_LEFT], 5);
  assert.equal(vmNode.attrs[ATTR_PAD_RIGHT], 5);
  assert.equal(tree.nodes.get(vmNode.children[0]).attrs[ATTR_WIDTH], 2);

  const im = tree.nodes.get(vm.runInContext('_im', s.ctx));
  assert.equal(im.attrs[ATTR_HEIGHT], 1 + 16);
  assert.equal(im.attrs[ATTR_PAD_TOP], 8);
  assert.equal(im.attrs[ATTR_PAD_BOTTOM], 8);
  assert.equal(im.attrs[ATTR_PAD_LEFT], 10);
  assert.equal(im.attrs[ATTR_PAD_RIGHT], 10);

  const dm = tree.nodes.get(vm.runInContext('_dm', s.ctx));
  assert.equal(dm.attrs[ATTR_HEIGHT], 3 + 8);
  assert.equal(dm.attrs[ATTR_PAD_TOP], 4);
  assert.equal(dm.attrs[ATTR_PAD_BOTTOM], 4);
  assert.equal(tree.nodes.get(dm.children[0]).attrs[ATTR_HEIGHT], 3);
});

// 8. Live theme textDim & named token repaint via a SINGLE root-owned effect across all segments.
check('8 live theme textDim and named token repaint all painted nodes via one root-owned effect', () => {
  const s = boot(`
    globalThis._dSolid = lume.ui.shell.Divider();
    globalThis._dToken = lume.ui.shell.Divider({ color: 'accent' });
    globalThis._dDash = lume.ui.shell.Divider({ variant: 'dashed', length: 32, dash: 4, gap: 4 });
  `);
  const idSolid = vm.runInContext('_dSolid', s.ctx);
  const idToken = vm.runInContext('_dToken', s.ctx);
  const idDash = vm.runInContext('_dDash', s.ctx);

  // Exactly 1 owned effect on each root; 0 owned effects on dash child segments.
  assert.equal(vm.runInContext('__ownedEffects[_dSolid].length', s.ctx), 1);
  assert.equal(vm.runInContext('__ownedEffects[_dToken].length', s.ctx), 1);
  assert.equal(vm.runInContext('__ownedEffects[_dDash].length', s.ctx), 1);

  let tree = buildTree(s.messages);
  assert.equal(tree.nodes.get(idSolid).attrs[ATTR_BG_COLOR], 0x9EB3C6);
  assert.equal(tree.nodes.get(idToken).attrs[ATTR_BG_COLOR], 0x40D8B0);
  const dashKids = tree.nodes.get(idDash).children;
  assert.equal(dashKids.length, 4);
  for (const cid of dashKids) {
    assert.equal(vm.runInContext('(__ownedEffects[' + cid + '] || []).length', s.ctx), 0, '0 effects on dash child');
    assert.equal(tree.nodes.get(cid).attrs[ATTR_BG_COLOR], 0x9EB3C6);
  }

  // Trigger theme change and verify repaint on all painted nodes.
  vm.runInContext("lume.theme.set({ colors: { textDim: '#BFAFD1', accent: '#F59E0B' } });", s.ctx);
  tree = buildTree(s.messages);
  assert.equal(tree.nodes.get(idSolid).attrs[ATTR_BG_COLOR], 0xBFAFD1);
  assert.equal(tree.nodes.get(idToken).attrs[ATTR_BG_COLOR], 0xF59E0B);
  for (const cid of dashKids) {
    assert.equal(tree.nodes.get(cid).attrs[ATTR_BG_COLOR], 0xBFAFD1);
  }

  // Missing textDim in theme falls back cleanly to #9EB3C6.
  vm.runInContext("lume.theme.set({ colors: { bg: '#000000' } });", s.ctx);
  tree = buildTree(s.messages);
  assert.equal(tree.nodes.get(idSolid).attrs[ATTR_BG_COLOR], 0x9EB3C6);
});

// 9. Static #RRGGBB color creates 0 owned effects and stays fixed across lume.theme.set.
check('9 static #RRGGBB color creates 0 owned effects and ignores lume.theme.set', () => {
  const s = boot(`
    globalThis._dHex = lume.ui.shell.Divider({ color: '#112233' });
  `);
  const id = vm.runInContext('_dHex', s.ctx);
  assert.equal(vm.runInContext('(__ownedEffects[_dHex] || []).length', s.ctx), 0);
  assert.equal(buildTree(s.messages).nodes.get(id).attrs[ATTR_BG_COLOR], 0x112233);

  const before = s.messages.length;
  vm.runInContext("lume.theme.set({ colors: { textDim: '#EEEEEE' } });", s.ctx);
  const bgUpdates = s.messages.slice(before).filter(m => m[0] === 'attr' && m[1] === id && m[2] === ATTR_BG_COLOR);
  assert.equal(bgUpdates.length, 0);
});

// 10. shell.dispose(root) detaches owned effect, removes subtree, is idempotent, and stops theme writes.
check('10 shell.dispose(root) cleans up subtree and owned effect cleanly and is idempotent', () => {
  const s = boot(`
    globalThis._dSolid = lume.ui.shell.Divider();
    globalThis._dDash = lume.ui.shell.Divider({ variant: 'dashed', length: 32, dash: 4, gap: 4 });
  `);
  const idSolid = vm.runInContext('_dSolid', s.ctx);
  const idDash = vm.runInContext('_dDash', s.ctx);
  const dashKids = buildTree(s.messages).nodes.get(idDash).children.slice();
  assert.equal(dashKids.length, 4);

  vm.runInContext('lume.ui.shell.dispose(_dSolid); lume.ui.shell.dispose(_dSolid);', s.ctx);
  vm.runInContext('lume.ui.shell.dispose(_dDash); lume.ui.shell.dispose(_dDash);', s.ctx);

  assert.equal(s.messages.filter(m => m[0] === 'remove' && m[1] === idSolid).length, 1, 'idempotent single remove');
  assert.equal(s.messages.filter(m => m[0] === 'remove' && m[1] === idDash).length, 1, 'idempotent single remove');
  assert.equal(vm.runInContext('__ownedEffects[_dSolid]', s.ctx), undefined);
  assert.equal(vm.runInContext('__ownedEffects[_dDash]', s.ctx), undefined);

  const before = s.messages.length;
  vm.runInContext("lume.theme.set({ colors: { textDim: '#123456' } });", s.ctx);
  const watched = new Set([idSolid, idDash, ...dashKids]);
  const staleWrites = s.messages.slice(before).filter(m => m[0] === 'attr' && watched.has(m[1]));
  assert.equal(staleWrites.length, 0, 'no post-dispose theme attr writes');
});

// 11. Malformed or omitted props degrade gracefully without throwing.
check('11 missing or non-object props degrade safely to default horizontal solid divider', () => {
  const s = boot(`
    globalThis._ids = [
      lume.ui.shell.Divider(),
      lume.ui.shell.Divider(undefined),
      lume.ui.shell.Divider(null),
      lume.ui.shell.Divider(42),
      lume.ui.shell.Divider('horizontal'),
      lume.ui.shell.Divider([1, 2])
    ];
  `);
  const ids = vm.runInContext('_ids', s.ctx);
  const tree = buildTree(s.messages);
  assert.equal(ids.length, 6);
  for (const id of ids) {
    const n = tree.nodes.get(id);
    assert.equal(n.kind, NODE_VIEW);
    assert.equal(n.attrs[ATTR_WIDTH_PCT], 100);
    assert.equal(n.attrs[ATTR_HEIGHT], 1);
    assert.equal(n.attrs[ATTR_BG_COLOR], 0x9EB3C6);
  }
});

// 12. Numeric validation throws RangeError naming the offending field.
check('12 non-integer or out-of-range numeric props throw RangeError naming the field', () => {
  const s = boot('');
  const casesBad = [
    ['length', ['-1', '1.5', 'NaN', 'Infinity', "'10'", 'null']],
    ['thickness', ['0', '9', '-1', '2.5', 'NaN', "'2'"]],
    ['inset', ['-1', '1.2', 'NaN', 'Infinity', "'12'"]],
    ['margin', ['-1', '0.5', 'NaN', 'Infinity', "'4'"]],
    ['dash', ['0', '33', '-2', '4.5', 'NaN', "'4'"]],
    ['gap', ['0', '33', '-2', '3.5', 'NaN', "'4'"]]
  ];
  for (const [field, badVals] of casesBad) {
    for (const v of badVals) {
      assert.throws(
        () => vm.runInContext('lume.ui.shell.Divider({ ' + field + ': ' + v + ' })', s.ctx),
        e => e.name === 'RangeError' && e.message.includes(field),
        'field ' + field + ' with ' + v
      );
    }
  }
  // Boundary acceptance check.
  vm.runInContext(`
    lume.ui.shell.Divider({ length: 0, thickness: 1, inset: 0, margin: 0, dash: 1, gap: 1 });
    lume.ui.shell.Divider({ length: 480, thickness: 8, inset: 100, margin: 40, dash: 32, gap: 32 });
  `, s.ctx);
});

// 13. Non-string/invalid color and invalid orientation/variant throw TypeError.
check('13 invalid color, orientation, and variant throw TypeError', () => {
  const s = boot('');
  for (const badColor of ['123', 'null', 'true', '{}', '[]', "''", "'#123'", "'#GGGGGG'"]) {
    assert.throws(
      () => vm.runInContext('lume.ui.shell.Divider({ color: ' + badColor + ' })', s.ctx),
      e => e.name === 'TypeError' && e.message.includes('color'),
      'bad color ' + badColor
    );
  }
  for (const badOrient of ["'diagonal'", '0', 'null', 'true']) {
    assert.throws(
      () => vm.runInContext('lume.ui.shell.Divider({ orientation: ' + badOrient + ' })', s.ctx),
      e => e.name === 'TypeError' && e.message.includes('orientation'),
      'bad orientation ' + badOrient
    );
  }
  for (const badVar of ["'dotted'", '1', 'null', 'false']) {
    assert.throws(
      () => vm.runInContext('lume.ui.shell.Divider({ variant: ' + badVar + ' })', s.ctx),
      e => e.name === 'TypeError' && e.message.includes('variant'),
      'bad variant ' + badVar
    );
  }
});

// 14. parent forwarding and p.style override (including background escape hatch).
check('14 parent forwards to root View and caller style overrides derived keys', () => {
  const s = boot(`
    globalThis._host = View({ style: { width: 300, height: 100, padding: 0, gap: 0 } });
    globalThis._d = lume.ui.shell.Divider({
      parent: _host,
      style: { background: '#224466', borderRadius: 2 }
    });
  `);
  const host = vm.runInContext('_host', s.ctx);
  const id = vm.runInContext('_d', s.ctx);
  const tree = buildTree(s.messages);
  const node = tree.nodes.get(id);
  assert.equal(node.parent, host);
  assert.equal(node.attrs[ATTR_BG_COLOR], 0x224466);
  assert.equal(node.attrs[ATTR_RADIUS], 2);
  assert.equal(vm.runInContext('(__ownedEffects[_d] || []).length', s.ctx), 0, 'style.background disables theme overwrite');

  const before = s.messages.length;
  vm.runInContext("lume.theme.set({ colors: { textDim: '#FFFFFF' } });", s.ctx);
  assert.equal(
    s.messages.slice(before).filter(m => m[0] === 'attr' && m[1] === id && m[2] === ATTR_BG_COLOR).length,
    0
  );
});

// 15. Consumer app examples/divider_demo/app.js smoke, theme repaint, cycle variant & fallback.
check('15 divider_demo Card+Stack showcase, CYCLE VARIANT, TOGGLE THEME repaint, and divider n/a fallback', () => {
  const demoSrc = fs.readFileSync('examples/divider_demo/app.js', 'utf8');
  // Pure ASCII discipline on app source.
  for (let i = 0; i < demoSrc.length; i++) {
    assert.ok(demoSrc.charCodeAt(i) < 128, 'non-ASCII char in divider_demo at index ' + i);
  }
  const body = demoSrc.replace(/^\s*import\s+['"][^'"]+['"];\s*\n/, '');
  const s = boot(body);
  let tree = buildTree(s.messages);

  assert.equal(tree.live.filter(n => n.kind === NODE_CANVAS).length, 0, '0 Canvas in divider_demo');
  for (const n of tree.live) {
    if (n.kind === NODE_TEXT && n.attrs[ATTR_TEXT_FONT] !== undefined) {
      assert.ok([14, 20, 32].includes(n.attrs[ATTR_TEXT_FONT]), 'fontSize must be 14/20/32');
    }
  }

  const solidId = vm.runInContext('dividerDemo.solidDiv', s.ctx);
  const insetId = vm.runInContext('dividerDemo.insetDiv', s.ctx);
  const dashedId = vm.runInContext('dividerDemo.dashedDiv', s.ctx);
  const verticalId = vm.runInContext('dividerDemo.verticalDiv', s.ctx);
  const variantBtn = vm.runInContext('dividerDemo.variantBtn', s.ctx);
  const themeBtn = vm.runInContext('dividerDemo.themeBtn', s.ctx);

  assert.ok(solidId > 0 && insetId > 0 && dashedId > 0 && verticalId > 0);
  assert.ok(tree.nodes.get(dashedId).children.length > 10, 'dashed divider has multiple dash segments');
  assert.equal(tree.nodes.get(verticalId).attrs[ATTR_HEIGHT], 52, 'vertical divider height is 52');

  // CYCLE VARIANT: solid -> inset -> dashed -> solid, disposing previous primary divider.
  const prim0 = vm.runInContext('dividerDemo.getPrimaryDiv()', s.ctx);
  assert.equal(vm.runInContext('dividerDemo.variantIdx()', s.ctx), 0);
  vm.runInContext('__lume_dispatchPress(' + variantBtn + ');', s.ctx);
  const prim1 = vm.runInContext('dividerDemo.getPrimaryDiv()', s.ctx);
  assert.equal(vm.runInContext('dividerDemo.variantIdx()', s.ctx), 1);
  assert.notEqual(prim1, prim0);
  tree = buildTree(s.messages);
  assert.equal(tree.isAlive(prim0), false, 'previous primary divider disposed');
  assert.equal(tree.nodes.get(prim1).attrs[ATTR_PAD_LEFT], 20, 'inset variant active');

  vm.runInContext('__lume_dispatchPress(' + variantBtn + ');', s.ctx);
  const prim2 = vm.runInContext('dividerDemo.getPrimaryDiv()', s.ctx);
  assert.equal(vm.runInContext('dividerDemo.variantIdx()', s.ctx), 2);
  tree = buildTree(s.messages);
  assert.equal(tree.isAlive(prim1), false);
  assert.ok(tree.nodes.get(prim2).children.length > 10, 'dashed variant active');

  // TOGGLE THEME: OCEAN (#9EB3C6) -> EMBER (#BFAFD1) repaints live dividers.
  const vLineId = tree.nodes.get(verticalId).children[0];
  assert.equal(tree.nodes.get(vLineId).attrs[ATTR_BG_COLOR], 0x9EB3C6);
  vm.runInContext('__lume_dispatchPress(' + themeBtn + ');', s.ctx);
  tree = buildTree(s.messages);
  assert.equal(vm.runInContext('dividerDemo.themeIdx()', s.ctx), 1);
  assert.equal(tree.nodes.get(vLineId).attrs[ATTR_BG_COLOR], 0xBFAFD1, 'vertical divider repainted to EMBER textDim');
  for (const cid of tree.nodes.get(prim2).children) {
    assert.equal(tree.nodes.get(cid).attrs[ATTR_BG_COLOR], 0xBFAFD1, 'primary dashed segments repainted to EMBER');
  }

  // Fallback check when shell.Divider is absent.
  const fb = runApp(
    shell + '\ndelete lume.ui.shell.Divider;\n' + body
  );
  const fbTree = buildTree(fb.messages);
  const texts = fbTree.live.filter(n => n.kind === NODE_TEXT).map(n => n.attrs[ATTR_TEXT]);
  assert.ok(texts.includes('divider n/a'), 'missing shell.Divider renders divider n/a fallback');
});

console.log('ALL r355_divider CHECKS PASSED (' + cases + ' cases)');
