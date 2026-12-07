/* r351 host harness for lume.ui.shell.Skeleton:
 * loading placeholder blocks (lines / card / avatar / custom), single-interval
 * shimmer animation (0 timers when shimmerMs===0, auto-stop on shimmerCount),
 * live 8% textDim-over-surface theme blend, explicit color passthrough,
 * shell.dispose(root) + shared onPause cleanup, zero Canvas budget, malformed
 * prop resilience, and skeleton_demo consumer smoke.
 * Standalone CommonJS, no node --test.
 *
 *   node tests/r351_skeleton.js
 *
 * Host logic and node-tree assertions only -- on-device AMOLED visuals and
 * contrast stay deferred to board bring-up. */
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
const ATTR_GAP = 11;
const ATTR_RADIUS = 12;
const ATTR_WIDTH_PCT = 16;
const ATTR_FLEX_GROW = 39;

let cases = 0;
function check(name, fn) {
  fn();
  cases++;
  console.log('PASS r351_skeleton ' + name);
}

const CLOCK_AND_SPY_SHIM =
  'var __now=0;lume._nowMs=function(){return __now;};' +
  'lume._systemTime=function(){return __now;};' +
  'globalThis.__spy={setIntervalCalls:0,clearIntervalCalls:0,activeIntervals:0};' +
  'var __origSetInterval=lume.system.setInterval,__origClearInterval=lume.system.clearInterval;' +
  'var __liveIds={};' +
  'lume.system.setInterval=function(cb,ms){' +
  '  __spy.setIntervalCalls++;__spy.activeIntervals++;' +
  '  var id=__origSetInterval(cb,ms);__liveIds[id]=true;return id;' +
  '};' +
  'lume.system.clearInterval=function(id){' +
  '  if(__liveIds[id]){delete __liveIds[id];__spy.activeIntervals--;}' +
  '  __spy.clearIntervalCalls++;return __origClearInterval(id);' +
  '};';

function boot(appJs, options) {
  return runApp(CLOCK_AND_SPY_SHIM + '\n' + shell + '\n' + appJs, options);
}

function advance(s, ms) {
  vm.runInContext('__now+=' + Number(ms) + ';__lume_tick();', s.ctx);
}

function mixHexInt(fgHex, bgHex, alpha) {
  const f = parseInt(fgHex.slice(1), 16);
  const b = parseInt(bgHex.slice(1), 16);
  const r = Math.round(((f >> 16) & 255) * alpha + ((b >> 16) & 255) * (1 - alpha));
  const g = Math.round(((f >> 8) & 255) * alpha + ((b >> 8) & 255) * (1 - alpha));
  const bl = Math.round((f & 255) * alpha + (b & 255) * (1 - alpha));
  return (r << 16) | (g << 8) | bl;
}

function buildTree(messages) {
  const nodes = new Map();
  const removed = new Set();
  let pressCount = 0;
  let gestureCount = 0;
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
    } else if (m[0] === 'press') {
      pressCount++;
    } else if (m[0] === 'gesture' && m[1] !== 0) {
      gestureCount++;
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
  return { nodes, removed, live, isAlive, pressCount, gestureCount };
}

// 1. Export, View root, zero Canvas, pure layout (no press/gesture handlers).
check('1 exports shell.Skeleton returning View root with 0 Canvas and no interaction', () => {
  const s = boot(`
    globalThis._fnType = typeof lume.ui.shell.Skeleton;
    globalThis._root = lume.ui.shell.Skeleton();
  `);
  assert.equal(vm.runInContext('_fnType', s.ctx), 'function');
  const rootId = vm.runInContext('_root', s.ctx);
  assert.equal(typeof rootId, 'number');
  assert.ok(rootId > 0);
  const tree = buildTree(s.messages);
  const root = tree.nodes.get(rootId);
  assert.ok(root, 'root node exists');
  assert.equal(root.kind, NODE_VIEW);
  assert.equal(tree.live.filter(n => n.kind === NODE_CANVAS).length, 0, 'zero Canvas nodes');
  assert.equal(tree.pressCount, 0, 'no press handlers registered');
  assert.equal(tree.gestureCount, 0, 'no gesture handlers registered');
});

// 2. Default 'lines' preset: 3 text lines, last at 60%, height 14, radius 4, gap 8.
check('2 default lines preset renders 3 text blocks (100%, 100%, 60%) with 14px height and 4px radius', () => {
  const s = boot(`globalThis._root = lume.ui.shell.Skeleton({ shimmerMs: 0 });`);
  const rootId = vm.runInContext('_root', s.ctx);
  const tree = buildTree(s.messages);
  const root = tree.nodes.get(rootId);
  assert.equal(root.attrs[ATTR_FLEX_FLOW], 1, 'column flex flow');
  assert.equal(root.attrs[ATTR_GAP], 8, 'default gap 8px');
  assert.equal(root.children.length, 3, '3 text lines');
  const kids = root.children.map(id => tree.nodes.get(id));
  assert.deepEqual(kids.map(k => k.kind), [NODE_VIEW, NODE_VIEW, NODE_VIEW]);
  assert.deepEqual(kids.map(k => k.attrs[ATTR_WIDTH_PCT]), [100, 100, 60]);
  assert.deepEqual(kids.map(k => k.attrs[ATTR_HEIGHT]), [14, 14, 14]);
  assert.deepEqual(kids.map(k => k.attrs[ATTR_RADIUS]), [4, 4, 4]);
});

// 3. 'card' preset: 96px rect (radius 12) + 3 text lines (last 60%).
check('3 card preset renders 96px rect (radius 12) followed by 3 text lines', () => {
  const s = boot(`globalThis._root = lume.ui.shell.Skeleton({ preset: 'card', gap: 10, shimmerMs: 0 });`);
  const rootId = vm.runInContext('_root', s.ctx);
  const tree = buildTree(s.messages);
  const root = tree.nodes.get(rootId);
  assert.equal(root.attrs[ATTR_GAP], 10);
  assert.equal(root.children.length, 4, '1 rect + 3 text lines');
  const kids = root.children.map(id => tree.nodes.get(id));
  assert.equal(kids[0].attrs[ATTR_WIDTH_PCT], 100);
  assert.equal(kids[0].attrs[ATTR_HEIGHT], 96);
  assert.equal(kids[0].attrs[ATTR_RADIUS], 12);
  assert.deepEqual(kids.slice(1).map(k => k.attrs[ATTR_WIDTH_PCT]), [100, 100, 60]);
  assert.deepEqual(kids.slice(1).map(k => k.attrs[ATTR_HEIGHT]), [14, 14, 14]);
  assert.deepEqual(kids.slice(1).map(k => k.attrs[ATTR_RADIUS]), [4, 4, 4]);
});

// 4. 'avatar' preset: 48px circle (radius 24) beside 3 text lines in a flex column.
check('4 avatar preset renders 48px circle beside 3 stacked text lines', () => {
  const s = boot(`globalThis._root = lume.ui.shell.Skeleton({ preset: 'avatar', shimmerMs: 0 });`);
  const rootId = vm.runInContext('_root', s.ctx);
  const tree = buildTree(s.messages);
  const root = tree.nodes.get(rootId);
  assert.equal(root.attrs[ATTR_FLEX_FLOW], 0, 'row flex flow');
  assert.equal(root.children.length, 2, 'circle + lines column');
  const circle = tree.nodes.get(root.children[0]);
  const col = tree.nodes.get(root.children[1]);
  assert.equal(circle.attrs[ATTR_WIDTH], 48);
  assert.equal(circle.attrs[ATTR_HEIGHT], 48);
  assert.equal(circle.attrs[ATTR_RADIUS], 24);
  assert.equal(col.attrs[ATTR_FLEX_FLOW], 1, 'lines column is vertical flex');
  assert.equal(col.attrs[ATTR_FLEX_GROW], 1, 'lines column grows to fill row');
  assert.equal(col.children.length, 3);
  const lines = col.children.map(id => tree.nodes.get(id));
  assert.deepEqual(lines.map(k => k.attrs[ATTR_WIDTH_PCT]), [100, 100, 60]);
  assert.deepEqual(lines.map(k => k.attrs[ATTR_HEIGHT]), [14, 14, 14]);
});

// 5. 'custom' preset honors items in exact order, empty items -> valid empty View, non-custom ignores items.
check('5 custom preset renders exact items in order; empty items returns empty View; non-custom ignores items', () => {
  const s = boot(`
    globalThis._rCustom = lume.ui.shell.Skeleton({
      preset: 'custom',
      shimmerMs: 0,
      items: [
        { variant: 'circle', width: 32 },
        { variant: 'rect', width: 200, height: 64, radius: 8 },
        { variant: 'text', width: 120, height: 18, radius: 6 }
      ]
    });
    globalThis._rEmpty = lume.ui.shell.Skeleton({
      preset: 'custom',
      shimmerMs: 1200,
      items: []
    });
    globalThis._rIgnored = lume.ui.shell.Skeleton({
      preset: 'lines',
      shimmerMs: 0,
      items: [{ variant: 'rect', height: 200 }]
    });
  `);
  const tree = buildTree(s.messages);
  const spy = JSON.parse(vm.runInContext('JSON.stringify(__spy)', s.ctx));
  assert.equal(spy.setIntervalCalls, 0, 'empty custom items creates 0 timers');

  const rCustom = tree.nodes.get(vm.runInContext('_rCustom', s.ctx));
  assert.equal(rCustom.children.length, 3);
  const c0 = tree.nodes.get(rCustom.children[0]);
  const c1 = tree.nodes.get(rCustom.children[1]);
  const c2 = tree.nodes.get(rCustom.children[2]);
  assert.equal(c0.attrs[ATTR_WIDTH], 32);
  assert.equal(c0.attrs[ATTR_HEIGHT], 32);
  assert.equal(c0.attrs[ATTR_RADIUS], 16);
  assert.equal(c1.attrs[ATTR_WIDTH], 200);
  assert.equal(c1.attrs[ATTR_HEIGHT], 64);
  assert.equal(c1.attrs[ATTR_RADIUS], 8);
  assert.equal(c2.attrs[ATTR_WIDTH], 120);
  assert.equal(c2.attrs[ATTR_HEIGHT], 18);
  assert.equal(c2.attrs[ATTR_RADIUS], 6);

  const rEmpty = tree.nodes.get(vm.runInContext('_rEmpty', s.ctx));
  assert.ok(rEmpty && rEmpty.kind === NODE_VIEW);
  assert.equal(rEmpty.children.length, 0, 'empty items renders zero children');

  const rIgnored = tree.nodes.get(vm.runInContext('_rIgnored', s.ctx));
  assert.equal(rIgnored.children.length, 3, 'items ignored when preset !== custom');
  assert.equal(tree.nodes.get(rIgnored.children[0]).attrs[ATTR_HEIGHT], 14);
});

// 6. shimmerMs > 0 creates exactly 1 setInterval across all blocks and animates bg color.
check('6 shimmerMs > 0 uses a single setInterval across all blocks and breathes bg color', () => {
  const s = boot(`globalThis._root = lume.ui.shell.Skeleton({ preset: 'card', shimmerMs: 1200 });`);
  const spy = JSON.parse(vm.runInContext('JSON.stringify(__spy)', s.ctx));
  assert.equal(spy.setIntervalCalls, 1, 'exactly 1 setInterval for 4-block card skeleton');
  assert.equal(spy.activeIntervals, 1);

  const rootId = vm.runInContext('_root', s.ctx);
  const expectedBase = mixHexInt('#9EB3C6', '#132435', 0.08);
  const expectedPeak = mixHexInt('#9EB3C6', '#132435', 0.22);

  let tree = buildTree(s.messages);
  const blockIds = tree.nodes.get(rootId).children;
  assert.equal(blockIds.length, 4);
  for (const id of blockIds) {
    assert.equal(tree.nodes.get(id).attrs[ATTR_BG_COLOR], expectedBase, 'initial base color');
  }

  // Half period -> peak highlight.
  advance(s, 600);
  tree = buildTree(s.messages);
  for (const id of blockIds) {
    assert.equal(tree.nodes.get(id).attrs[ATTR_BG_COLOR], expectedPeak, 'peak highlight at half period');
  }

  // Full period -> back to base color, infinite shimmer keeps timer alive.
  advance(s, 600);
  tree = buildTree(s.messages);
  for (const id of blockIds) {
    assert.equal(tree.nodes.get(id).attrs[ATTR_BG_COLOR], expectedBase, 'returns to base at full period');
  }
  const spyAfter = JSON.parse(vm.runInContext('JSON.stringify(__spy)', s.ctx));
  assert.equal(spyAfter.setIntervalCalls, 1);
  assert.equal(spyAfter.activeIntervals, 1, 'infinite shimmer stays active');
});

// 7. shimmerMs === 0 creates zero setInterval timers.
check('7 shimmerMs === 0 starts zero interval timers', () => {
  const s = boot(`
    lume.ui.shell.Skeleton({ preset: 'card', shimmerMs: 0 });
    lume.ui.shell.Skeleton({ preset: 'avatar', shimmerMs: 0 });
  `);
  const spy = JSON.parse(vm.runInContext('JSON.stringify(__spy)', s.ctx));
  assert.equal(spy.setIntervalCalls, 0, '0 setInterval calls when shimmerMs === 0');
  const beforeMsgs = s.messages.length;
  advance(s, 10000);
  assert.equal(s.messages.length, beforeMsgs, 'no bridge messages emitted over 10s when static');
});

// 8. shimmerCount > 0 auto-stops via clearInterval after exact pass count.
check('8 shimmerCount > 0 auto-clears interval after exact pass count and settles at base color', () => {
  const s = boot(`globalThis._root = lume.ui.shell.Skeleton({ preset: 'lines', shimmerMs: 400, shimmerCount: 2 });`);
  const rootId = vm.runInContext('_root', s.ctx);
  const expectedBase = mixHexInt('#9EB3C6', '#132435', 0.08);
  const expectedPeak = mixHexInt('#9EB3C6', '#132435', 0.22);

  // Mid pass 1 (t=200).
  advance(s, 200);
  let tree = buildTree(s.messages);
  const blockIds = tree.nodes.get(rootId).children;
  assert.equal(tree.nodes.get(blockIds[0]).attrs[ATTR_BG_COLOR], expectedPeak);
  assert.equal(vm.runInContext('__spy.clearIntervalCalls', s.ctx), 0);

  // Near end of pass 2 (t=750).
  advance(s, 550);
  assert.equal(vm.runInContext('__spy.clearIntervalCalls', s.ctx), 0, 'still active before 2*400ms');

  // Complete pass 2 (t=800).
  advance(s, 50);
  assert.equal(vm.runInContext('__spy.clearIntervalCalls', s.ctx), 1, 'clearInterval called after 2 passes');
  assert.equal(vm.runInContext('__spy.activeIntervals', s.ctx), 0);
  tree = buildTree(s.messages);
  for (const id of blockIds) {
    assert.equal(tree.nodes.get(id).attrs[ATTR_BG_COLOR], expectedBase, 'settled back to base color');
  }

  // Further time advance emits nothing.
  const msgCount = s.messages.length;
  advance(s, 5000);
  assert.equal(s.messages.length, msgCount);
  assert.equal(vm.runInContext('__spy.clearIntervalCalls', s.ctx), 1);
});

// 9. Default color computes live 8% blend of textDim over surface and repaints on theme.set.
check('9 default color is live 8% textDim-over-surface blend and repaints on theme.set', () => {
  const s = boot(`
    lume.theme.set({ colors: {
      bg: '#07111D', primary: '#07111D', surface: '#102030', surfaceAlt: '#1C3449',
      text: '#F2F7FB', textDim: '#B0C0D0', accent: '#40D8B0', danger: '#FF6B79', success: '#40D8B0'
    } });
    globalThis._root = lume.ui.shell.Skeleton({ preset: 'lines', shimmerMs: 0 });
  `);
  const rootId = vm.runInContext('_root', s.ctx);
  const blend1 = mixHexInt('#B0C0D0', '#102030', 0.08);
  let tree = buildTree(s.messages);
  const blockIds = tree.nodes.get(rootId).children;
  for (const id of blockIds) {
    assert.equal(tree.nodes.get(id).attrs[ATTR_BG_COLOR], blend1, 'initial 8% blend');
  }

  vm.runInContext(`
    lume.theme.set({ colors: {
      bg: '#07111D', primary: '#07111D', surface: '#203040', surfaceAlt: '#1C3449',
      text: '#F2F7FB', textDim: '#F0E0D0', accent: '#40D8B0', danger: '#FF6B79', success: '#40D8B0'
    } });
  `, s.ctx);
  const blend2 = mixHexInt('#F0E0D0', '#203040', 0.08);
  tree = buildTree(s.messages);
  for (const id of blockIds) {
    assert.equal(tree.nodes.get(id).attrs[ATTR_BG_COLOR], blend2, 'repainted 8% blend after theme.set');
  }
});

// 10. Explicit color prop uses caller hex directly and is unaffected by theme.set.
check('10 explicit color hex is used directly and survives theme.set unchanged', () => {
  const s = boot(`
    globalThis._root = lume.ui.shell.Skeleton({ preset: 'lines', color: '#2A3B4C', shimmerMs: 600 });
  `);
  const rootId = vm.runInContext('_root', s.ctx);
  let tree = buildTree(s.messages);
  const blockIds = tree.nodes.get(rootId).children;
  for (const id of blockIds) {
    assert.equal(tree.nodes.get(id).attrs[ATTR_BG_COLOR], 0x2A3B4C);
  }

  // Theme change does not override explicit hex color.
  vm.runInContext(`
    lume.theme.set({ colors: {
      bg: '#000000', primary: '#000000', surface: '#445566', surfaceAlt: '#556677',
      text: '#FFFFFF', textDim: '#AABBCC', accent: '#40D8B0', danger: '#FF6B79', success: '#40D8B0'
    } });
  `, s.ctx);
  tree = buildTree(s.messages);
  assert.equal(tree.nodes.get(blockIds[0]).attrs[ATTR_BG_COLOR], 0x2A3B4C);

  // Shimmer peak moves away from #2A3B4C and returns at full period.
  advance(s, 300);
  tree = buildTree(s.messages);
  const peakColor = tree.nodes.get(blockIds[0]).attrs[ATTR_BG_COLOR];
  assert.notEqual(peakColor, 0x2A3B4C, 'custom color still shimmers at half period');
  advance(s, 300);
  tree = buildTree(s.messages);
  assert.equal(tree.nodes.get(blockIds[0]).attrs[ATTR_BG_COLOR], 0x2A3B4C, 'returns to custom hex');
});

// 11. shell.dispose(root) clears interval, removes subtree, stops theme repaints, and is idempotent.
check('11 shell.dispose(root) stops interval, removes subtree, blocks post-dispose repaints, and is idempotent', () => {
  const s = boot(`globalThis._root = lume.ui.shell.Skeleton({ preset: 'card', shimmerMs: 800 });`);
  const rootId = vm.runInContext('_root', s.ctx);
  let tree = buildTree(s.messages);
  const blockIds = tree.nodes.get(rootId).children.slice();
  assert.equal(vm.runInContext('__spy.activeIntervals', s.ctx), 1);

  vm.runInContext('lume.ui.shell.dispose(_root); lume.ui.shell.dispose(_root);', s.ctx);
  assert.equal(vm.runInContext('__spy.clearIntervalCalls', s.ctx), 1, 'clearInterval called once');
  assert.equal(vm.runInContext('__spy.activeIntervals', s.ctx), 0);

  tree = buildTree(s.messages);
  assert.equal(tree.isAlive(rootId), false, 'root removed');
  for (const id of blockIds) assert.equal(tree.isAlive(id), false, 'child removed with root');

  const afterDisposeMsgs = s.messages.length;
  advance(s, 2000);
  vm.runInContext(`
    lume.theme.set({ colors: {
      bg: '#07111D', primary: '#07111D', surface: '#334455', surfaceAlt: '#1C3449',
      text: '#F2F7FB', textDim: '#CCDDEE', accent: '#40D8B0', danger: '#FF6B79', success: '#40D8B0'
    } });
  `, s.ctx);
  const postMsgs = s.messages.slice(afterDisposeMsgs);
  const touchedDisposed = postMsgs.filter(m => m[0] === 'attr' && (m[1] === rootId || blockIds.includes(m[1])));
  assert.equal(touchedDisposed.length, 0, 'no setAttr emitted for disposed blocks after theme.set/tick');
});

// 12. lume.app.onPause (PAUS) clears all live Skeletons using the single shared onPause hook.
check('12 PAUS clears all live Skeleton instances via existing single onPause hook', () => {
  // Structural check: Skeleton must reuse the existing onPause line, not add a new subscription.
  const skStart = shell.indexOf('function Skeleton(p)');
  const skEnd = shell.indexOf('shell.StatusBar = StatusBar;', skStart);
  assert.ok(skStart > 0 && skEnd > skStart);
  const skBody = shell.slice(skStart, skEnd);
  assert.equal(skBody.includes('onPause'), false, 'Skeleton must not add a separate lume.app.onPause subscription');

  const s = boot(`
    globalThis._r1 = lume.ui.shell.Skeleton({ preset: 'card', shimmerMs: 1000 });
    globalThis._r2 = lume.ui.shell.Skeleton({ preset: 'avatar', shimmerMs: 1000 });
  `);
  assert.equal(vm.runInContext('__spy.setIntervalCalls', s.ctx), 2);
  assert.equal(vm.runInContext('__spy.activeIntervals', s.ctx), 2);

  vm.runInContext('__lume_pause();', s.ctx);
  assert.equal(vm.runInContext('__spy.clearIntervalCalls', s.ctx), 2, 'both shimmer timers cleared on PAUS');
  assert.equal(vm.runInContext('__spy.activeIntervals', s.ctx), 0);

  const tree = buildTree(s.messages);
  assert.equal(tree.isAlive(vm.runInContext('_r1', s.ctx)), false);
  assert.equal(tree.isAlive(vm.runInContext('_r2', s.ctx)), false);

  // Subsequent shell.dispose is a safe no-op.
  vm.runInContext('lume.ui.shell.dispose(_r1); lume.ui.shell.dispose(_r2);', s.ctx);
  assert.equal(vm.runInContext('__spy.clearIntervalCalls', s.ctx), 2);
});

// 13. Robustness: missing/bad props, non-array items, null items, negative/NaN/Infinity shimmerMs never throw.
check('13 missing/malformed props, bad items, and invalid shimmerMs degrade gracefully without throwing', () => {
  const s = boot(`
    var sh = lume.ui.shell;
    var roots = [];
    roots.push(sh.Skeleton());
    roots.push(sh.Skeleton(null));
    roots.push(sh.Skeleton(42));
    roots.push(sh.Skeleton([]));
    roots.push(sh.Skeleton({ preset: 'unknown', shimmerMs: -100 }));
    roots.push(sh.Skeleton({ preset: 'custom', items: 'not-an-array', shimmerMs: NaN }));
    roots.push(sh.Skeleton({ preset: 'custom', items: null, shimmerMs: Infinity }));
    roots.push(sh.Skeleton({
      preset: 'custom',
      shimmerMs: -1,
      gap: -8,
      color: 12345,
      items: [null, undefined, 99, { variant: 'bogus', width: -5, height: NaN, radius: Infinity }]
    }));
    globalThis._roots = roots;
  `);
  const roots = JSON.parse(vm.runInContext('JSON.stringify(_roots)', s.ctx));
  assert.equal(roots.length, 8);
  const tree = buildTree(s.messages);
  for (const id of roots) {
    assert.ok(typeof id === 'number' && id > 0);
    assert.equal(tree.nodes.get(id).kind, NODE_VIEW);
  }
  // First 4 calls use default shimmerMs=1200 (4 timers); last 4 have negative/NaN/Infinity shimmerMs (0 timers).
  assert.equal(vm.runInContext('__spy.setIntervalCalls', s.ctx), 4, 'negative/NaN/Infinity shimmerMs create 0 timers');
  // Non-array custom items degrade to 3 default lines.
  assert.equal(tree.nodes.get(roots[5]).children.length, 3);
  assert.equal(tree.nodes.get(roots[6]).children.length, 3);
  // Array with null/bad entries keeps 4 degraded text blocks without throwing.
  const badArrKids = tree.nodes.get(roots[7]).children.map(id => tree.nodes.get(id));
  assert.equal(badArrKids.length, 4);
  for (const k of badArrKids) {
    assert.equal(k.attrs[ATTR_WIDTH_PCT], 100);
    assert.equal(k.attrs[ATTR_HEIGHT], 14);
    assert.equal(k.attrs[ATTR_RADIUS], 4);
  }
});

// 14. Consumer app examples/skeleton_demo/app.js loading->card swap, RELOAD, CYCLE PRESET, and n/a fallback.
check('14 skeleton_demo loading->card transition, RELOAD, CYCLE PRESET, and skeleton n/a fallback', () => {
  const demoSrc = fs.readFileSync('examples/skeleton_demo/app.js', 'utf8')
    .replace(/^import\s+['"][^'"]+['"];\s*\n/, '');
  const s = boot(demoSrc);
  const demo = vm.runInContext('skeletonDemo', s.ctx);
  assert.ok(demo.reloadBtn > 0 && demo.cycleBtn > 0);
  assert.equal(vm.runInContext('skeletonDemo.loading()', s.ctx), true);
  assert.equal(vm.runInContext('skeletonDemo.presetIdx()', s.ctx), 0);
  assert.equal(vm.runInContext('skeletonDemo.isStageSkeleton()', s.ctx), true);
  assert.equal(vm.runInContext('__spy.activeIntervals', s.ctx), 1, 'initial card skeleton shimmers');

  // At 1499ms: still loading.
  advance(s, 1499);
  assert.equal(vm.runInContext('skeletonDemo.loading()', s.ctx), true);
  assert.equal(vm.runInContext('skeletonDemo.loads()', s.ctx), 0);

  // At 1500ms: swaps to real shell.Card and disposes skeleton timer.
  advance(s, 1);
  assert.equal(vm.runInContext('skeletonDemo.loading()', s.ctx), false);
  assert.equal(vm.runInContext('skeletonDemo.loads()', s.ctx), 1);
  assert.equal(vm.runInContext('skeletonDemo.isStageSkeleton()', s.ctx), false);
  assert.equal(vm.runInContext('__spy.activeIntervals', s.ctx), 0, 'skeleton timer disposed on swap');

  let tree = buildTree(s.messages);
  assert.equal(tree.live.filter(n => n.kind === NODE_CANVAS).length, 0, 'zero Canvas nodes');
  const loadedTitle = tree.live.find(n => n.kind === NODE_TEXT && n.attrs[ATTR_TEXT] === 'ESP32-S3 TELEMETRY');
  assert.ok(loadedTitle, 'real shell.Card content rendered after 1.5s');

  // Press RELOAD -> re-enters skeleton loading state, then resolves to card again.
  s.press(demo.reloadBtn);
  assert.equal(vm.runInContext('skeletonDemo.loading()', s.ctx), true);
  assert.equal(vm.runInContext('skeletonDemo.isStageSkeleton()', s.ctx), true);
  assert.equal(vm.runInContext('__spy.activeIntervals', s.ctx), 1);
  advance(s, 1500);
  assert.equal(vm.runInContext('skeletonDemo.loading()', s.ctx), false);
  assert.equal(vm.runInContext('skeletonDemo.loads()', s.ctx), 2);
  assert.equal(vm.runInContext('__spy.activeIntervals', s.ctx), 0);

  // Press CYCLE PRESET -> card(0) -> lines(1) -> avatar(2) -> card(0).
  s.press(demo.cycleBtn);
  assert.equal(vm.runInContext('skeletonDemo.presetIdx()', s.ctx), 1);
  assert.equal(vm.runInContext('skeletonDemo.loading()', s.ctx), true);
  advance(s, 1500);
  assert.equal(vm.runInContext('skeletonDemo.loading()', s.ctx), false);

  s.press(demo.cycleBtn);
  assert.equal(vm.runInContext('skeletonDemo.presetIdx()', s.ctx), 2);
  assert.equal(vm.runInContext('skeletonDemo.loading()', s.ctx), true);
  advance(s, 1500);
  assert.equal(vm.runInContext('skeletonDemo.loading()', s.ctx), false);

  s.press(demo.cycleBtn);
  assert.equal(vm.runInContext('skeletonDemo.presetIdx()', s.ctx), 0);

  // Fallback when shell.Skeleton is absent.
  const sFallback = boot('delete lume.ui.shell.Skeleton;\n' + demoSrc);
  const fbTree = buildTree(sFallback.messages);
  const naNode = fbTree.live.find(n => n.kind === NODE_TEXT && n.attrs[ATTR_TEXT] === 'skeleton n/a');
  assert.ok(naNode, 'missing shell.Skeleton must render plain text "skeleton n/a"');
});

console.log('ALL r351_skeleton CHECKS PASSED (' + cases + ' cases)');
