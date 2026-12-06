/* r337 host harness for lume.ui.shell.ActionSheet.
 * Standalone CommonJS; loads the real firmware prelude via prelude_runner.js
 * and prepends runtime/shell.js.
 *
 *   node tests/r337_actionsheet.js
 *
 * Logic and layout geometry only; on-device touch feel and CO5300 contrast
 * remain deferred to physical ESP32-S3 board bring-up. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { runApp } = require('./lib/prelude_runner');

const ROOT = path.resolve(__dirname, '..');
const shellSrc = fs.readFileSync(path.join(ROOT, 'runtime/shell.js'), 'utf8');

const ATTR_TEXT = 0;
const ATTR_WIDTH = 2;
const ATTR_HEIGHT = 3;
const ATTR_PARENT = 6;
const ATTR_OPACITY = 15;
const ATTR_X = 18;
const ATTR_Y = 19;
const ATTR_SCROLL_DIR = 20;

let passed = 0;
function ok(name, fn) {
  fn();
  passed++;
  console.log('PASS ' + name);
}

function boot(extra, options) {
  return runApp(shellSrc + '\n' + (extra || ''), options || {});
}

function buildTree(messages) {
  const nodes = new Map();
  const removed = new Set();
  for (const m of messages) {
    if (m[0] === 'create') {
      nodes.set(m[1], { id: m[1], kind: m[2], parent: m[3], attrs: {} });
    } else if (m[0] === 'attr') {
      const n = nodes.get(m[1]);
      if (!n) continue;
      if (m[2] === ATTR_PARENT) n.parent = m[3];
      else n.attrs[m[2]] = m[3];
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
  for (const n of nodes.values()) {
    if (isAlive(n.id)) live.push(n);
  }
  return { nodes, removed, live, isAlive };
}

function topLevelViews(messages) {
  const { live } = buildTree(messages);
  return live.filter(n => n.kind === 0 && n.parent === 0);
}

function findRowByText(messages, label) {
  const { nodes, isAlive } = buildTree(messages);
  for (const n of nodes.values()) {
    if (!isAlive(n.id)) continue;
    if (n.kind === 1 && n.attrs[ATTR_TEXT] === label) {
      return n.parent;
    }
  }
  return null;
}

ok('1. lume.ui.shell.ActionSheet is a function and returns an idempotent close function', () => {
  const a = boot(`
    globalThis.__fnType = typeof lume.ui.shell.ActionSheet;
    globalThis.__close = lume.ui.shell.ActionSheet({
      items: [{ key: 'open', label: 'OPEN' }],
    });
  `);
  assert.equal(a.ctx.__fnType, 'function');
  assert.equal(typeof a.ctx.__close, 'function');
});

ok('2. opening mounts mask + card top-level overlay nodes with expected attributes', () => {
  const a = boot(`
    globalThis.__close = lume.ui.shell.ActionSheet({
      title: 'ACTIONS',
      message: 'Pick one',
      items: [
        { key: 'open', label: 'OPEN' },
        { key: 'delete', label: 'DELETE', style: 'danger' },
      ],
    });
  `);
  const tops = topLevelViews(a.messages);
  assert.equal(tops.length, 2, 'expected mask + card top-level Views');
  const [mask, card] = tops;
  assert.equal(mask.attrs[ATTR_X], 0);
  assert.equal(mask.attrs[ATTR_Y], 0);
  assert.equal(mask.attrs[ATTR_WIDTH], 480);
  assert.equal(mask.attrs[ATTR_HEIGHT], 480);
  assert.equal(mask.attrs[ATTR_OPACITY], Math.round(0.65 * 255));
  assert.equal(card.attrs[ATTR_WIDTH], 432);
  assert.ok(card.attrs[ATTR_HEIGHT] > 0 && card.attrs[ATTR_HEIGHT] <= 448);
  assert.ok(findRowByText(a.messages, 'OPEN') !== null);
  assert.ok(findRowByText(a.messages, 'DELETE') !== null);
  assert.ok(findRowByText(a.messages, 'CANCEL') !== null);
});

ok('3. items validation throws TypeError/RangeError on invalid inputs', () => {
  const a = boot();
  const run = code => vm.runInContext(code, a.ctx);
  const expectErr = (code, ctorName) => {
    let caught = null;
    try { run(code); } catch (e) { caught = e; }
    assert.ok(caught, 'expected ' + ctorName + ' for: ' + code);
    assert.equal(caught.name, ctorName, 'expected ' + ctorName + ', got ' + caught.name);
  };
  expectErr('lume.ui.shell.ActionSheet({ items: null })', 'TypeError');
  expectErr('lume.ui.shell.ActionSheet({ items: "bad" })', 'TypeError');
  expectErr('lume.ui.shell.ActionSheet({ items: [] })', 'RangeError');
  expectErr(`
    var nine = [];
    for (var i = 0; i < 9; i++) nine.push({ key: 'k' + i, label: 'ITEM ' + i });
    lume.ui.shell.ActionSheet({ items: nine });
  `, 'RangeError');
  expectErr(`
    lume.ui.shell.ActionSheet({
      items: [{ key: 'dup', label: 'ONE' }, { key: 'dup', label: 'TWO' }],
    });
  `, 'TypeError');
  expectErr(`
    lume.ui.shell.ActionSheet({
      items: [{ key: '', label: 'EMPTY' }],
    });
  `, 'TypeError');
  expectErr(`
    lume.ui.shell.ActionSheet({
      items: [{ key: 'k1', label: 'BAD', style: 'primary' }],
    });
  `, 'TypeError');
  expectErr(`
    lume.ui.shell.ActionSheet({
      items: [{ key: 'k1', label: 'OK' }],
      anchor: 'top',
    });
  `, 'TypeError');
});

ok('4. anchor center vs bottom y differ and stay on-screen; out-of-bounds {x,y} clamps cleanly', () => {
  const itemsCode = `[{ key: 'a', label: 'OPEN' }, { key: 'b', label: 'PIN' }]`;

  const bottomApp = boot(`lume.ui.shell.ActionSheet({ items: ${itemsCode}, anchor: 'bottom' });`);
  const bottomCard = topLevelViews(bottomApp.messages)[1];
  const bh = bottomCard.attrs[ATTR_HEIGHT];
  const by = bottomCard.attrs[ATTR_Y];
  assert.equal(by, 464 - bh, 'bottom anchor must sit 16px inside 480px bottom');
  assert.ok(by >= 16 && by + bh <= 464);

  const centerApp = boot(`lume.ui.shell.ActionSheet({ items: ${itemsCode}, anchor: 'center' });`);
  const centerCard = topLevelViews(centerApp.messages)[1];
  const ch = centerCard.attrs[ATTR_HEIGHT];
  const cy = centerCard.attrs[ATTR_Y];
  assert.equal(cy, Math.floor((480 - ch) / 2), 'center anchor must vertically center');
  assert.notEqual(cy, by, 'center and bottom y must differ');

  const negApp = boot(`lume.ui.shell.ActionSheet({ items: ${itemsCode}, anchor: { x: -120, y: -80 } });`);
  const negCard = topLevelViews(negApp.messages)[1];
  assert.equal(negCard.attrs[ATTR_X], 16, 'negative x clamps to safeLeft=16');
  assert.equal(negCard.attrs[ATTR_Y], 16, 'negative y clamps to safeTop=16');
  assert.equal(negCard.attrs[ATTR_WIDTH], 280, 'point anchor uses compact 280px width');

  const hiApp = boot(`lume.ui.shell.ActionSheet({ items: ${itemsCode}, anchor: { x: 900, y: 900 } });`);
  const hiCard = topLevelViews(hiApp.messages)[1];
  const hh = hiCard.attrs[ATTR_HEIGHT];
  assert.equal(hiCard.attrs[ATTR_X], 464 - 280, 'overflow x clamps to safeRight - cardW = 184');
  assert.equal(hiCard.attrs[ATTR_Y], 464 - hh, 'overflow y clamps to safeBottom - cardH');

  const midApp = boot(`lume.ui.shell.ActionSheet({ items: ${itemsCode}, anchor: { x: 110, y: 120 } });`);
  const midCard = topLevelViews(midApp.messages)[1];
  assert.equal(midCard.attrs[ATTR_X], 110, 'in-bounds x preserved');
  assert.equal(midCard.attrs[ATTR_Y], 120, 'in-bounds y preserved');
});

ok('5. round screen (__lumeScreen 466x466 and shape:round) resolves anchor:auto to center within safe square', () => {
  const itemsCode = `[{ key: 'a', label: 'OPEN' }, { key: 'b', label: 'PIN' }]`;
  const round466 = boot(
    `lume.ui.shell.ActionSheet({ items: ${itemsCode}, anchor: 'auto' });`,
    { screen: { w: 466, h: 466 } }
  );
  const card466 = topLevelViews(round466.messages)[1];
  const h466 = card466.attrs[ATTR_HEIGHT];
  assert.equal(card466.attrs[ATTR_WIDTH], 313, '466 round width matches StatusBar safe square (329 - 16)');
  assert.equal(card466.attrs[ATTR_X], 76, '466 round x = 68 + 8 = 76');
  assert.equal(card466.attrs[ATTR_Y], Math.floor((466 - h466) / 2), '466 round auto resolves to center');

  const roundFlag = boot(
    `lume.ui.shell.ActionSheet({ items: ${itemsCode}, anchor: 'auto' });`,
    { screen: { w: 480, h: 480, shape: 'round' } }
  );
  const cardFlag = topLevelViews(roundFlag.messages)[1];
  const hFlag = cardFlag.attrs[ATTR_HEIGHT];
  assert.equal(cardFlag.attrs[ATTR_WIDTH], 323, '480 round width matches StatusBar safe square (339 - 16)');
  assert.equal(cardFlag.attrs[ATTR_X], 78, '480 round x = 70 + 8 = 78');
  assert.equal(cardFlag.attrs[ATTR_Y], Math.floor((480 - hFlag) / 2), 'round screen.shape auto resolves to center');
});

ok('6. item press closes sheet first then fires onSelect(key) once; disabled item is a no-op', () => {
  const a = boot(`
    globalThis.__events = [];
    lume.ui.shell.ActionSheet({
      items: [
        { key: 'open', label: 'OPEN' },
        { key: 'locked', label: 'LOCKED', disabled: true },
      ],
      onClose: function () { globalThis.__events.push('close'); },
      onSelect: function (k) { globalThis.__events.push('select:' + k); },
    });
  `);
  const lockedRow = findRowByText(a.messages, 'LOCKED');
  const openRow = findRowByText(a.messages, 'OPEN');
  assert.ok(lockedRow && openRow);

  a.press(lockedRow);
  assert.equal(topLevelViews(a.messages).length, 2, 'disabled press keeps sheet open');
  assert.deepEqual(Array.from(a.ctx.__events), [], 'disabled press emits neither close nor select');

  a.press(openRow);
  assert.equal(topLevelViews(a.messages).length, 0, 'valid item press removes mask + card');
  assert.deepEqual(Array.from(a.ctx.__events), ['close', 'select:open'], 'closes before invoking onSelect');
});

ok('7. singleton: opening a second ActionSheet closes the first once without stacking', () => {
  const a = boot(`
    globalThis.__c1 = 0;
    globalThis.__c2 = 0;
    lume.ui.shell.ActionSheet({
      items: [{ key: 'one', label: 'FIRST' }],
      onClose: function () { globalThis.__c1++; },
    });
    globalThis.__close2 = lume.ui.shell.ActionSheet({
      items: [{ key: 'two', label: 'SECOND' }],
      onClose: function () { globalThis.__c2++; },
    });
  `);
  assert.equal(a.ctx.__c1, 1, 'first sheet onClose fired exactly once');
  assert.equal(a.ctx.__c2, 0, 'second sheet remains open');
  assert.equal(topLevelViews(a.messages).length, 2, 'only one mask + card layer exists');
  assert.equal(findRowByText(a.messages, 'FIRST'), null, 'first sheet nodes removed');
  assert.ok(findRowByText(a.messages, 'SECOND') !== null, 'second sheet nodes live');
});

ok('8. returned close() is idempotent and invokes onClose only once', () => {
  const a = boot(`
    globalThis.__closed = 0;
    globalThis.__close = lume.ui.shell.ActionSheet({
      items: [{ key: 'k', label: 'ONLY' }],
      onClose: function () { globalThis.__closed++; },
    });
  `);
  vm.runInContext('__close(); __close(); __close();', a.ctx);
  assert.equal(a.ctx.__closed, 1);
  assert.equal(topLevelViews(a.messages).length, 0);
});

ok('9. modal:false ignores mask tap; default modal closes on mask tap', () => {
  const nonModal = boot(`
    globalThis.__closed = 0;
    lume.ui.shell.ActionSheet({
      items: [{ key: 'a', label: 'KEEP' }],
      modal: false,
      onClose: function () { globalThis.__closed++; },
    });
  `);
  const mask1 = topLevelViews(nonModal.messages)[0];
  nonModal.press(mask1.id);
  assert.equal(nonModal.ctx.__closed, 0, 'modal:false mask press does not close');
  assert.equal(topLevelViews(nonModal.messages).length, 2);

  const modalDefault = boot(`
    globalThis.__closed = 0;
    lume.ui.shell.ActionSheet({
      items: [{ key: 'a', label: 'DISMISS' }],
      onClose: function () { globalThis.__closed++; },
    });
  `);
  const mask2 = topLevelViews(modalDefault.messages)[0];
  modalDefault.press(mask2.id);
  assert.equal(modalDefault.ctx.__closed, 1, 'default modal mask press closes sheet');
  assert.equal(topLevelViews(modalDefault.messages).length, 0);
});

ok('10. PAUS lifecycle hook closes active ActionSheet and fires onClose once', () => {
  const a = boot(`
    globalThis.__closed = 0;
    lume.ui.shell.ActionSheet({
      items: [{ key: 'a', label: 'ACTIVE' }],
      onClose: function () { globalThis.__closed++; },
    });
  `);
  assert.equal(topLevelViews(a.messages).length, 2);
  vm.runInContext('__lume_pause();', a.ctx);
  assert.equal(a.ctx.__closed, 1);
  assert.equal(topLevelViews(a.messages).length, 0);
});

ok('11. >4 items enables vertical scrolling inside items container and cancelLabel:null omits cancel row', () => {
  const a = boot(`
    var items = [];
    for (var i = 1; i <= 6; i++) items.push({ key: 'k' + i, label: 'ACTION ' + i });
    lume.ui.shell.ActionSheet({ items: items, cancelLabel: null });
  `);
  assert.equal(findRowByText(a.messages, 'CANCEL'), null, 'cancel row omitted when cancelLabel:null');
  const row1 = findRowByText(a.messages, 'ACTION 1');
  const { nodes } = buildTree(a.messages);
  const listContainer = nodes.get(nodes.get(row1).parent);
  assert.equal(listContainer.attrs[ATTR_SCROLL_DIR], 1, 'items container enables vertical scroll for >4 items');
});

ok('12. examples/actionsheet_demo boots, longpress anchors sheet, OPEN toasts, DELETE opens Dialog and confirms', () => {
  const demoSrc = fs.readFileSync(path.join(ROOT, 'examples/actionsheet_demo/app.js'), 'utf8')
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '');
  const a = boot(demoSrc);
  const api = a.ctx.actionSheetDemo;
  assert.ok(api && api.cardIds.length === 3, 'demo exposes 3 cards');
  assert.equal(api.taps(), 0);
  assert.equal(api.lastKey(), 'NONE');
  assert.equal(api.dialogOpen(), false);

  /* Long-press card 0 at absolute screen coords (120, 140) */
  const card0 = api.cardIds[0];
  a.gesture(card0, 0, 120, 140, 0);
  a.gesture(card0, 1, 120, 140, 420);
  a.gesture(card0, 2, 120, 140, 450);
  assert.equal(api.taps(), 1, 'longpress increments tap count');
  const topsAfterOpen = topLevelViews(a.messages);
  /* root + mask + card = 3 top-level views */
  assert.equal(topsAfterOpen.length, 3, 'root + mask + ActionSheet card mounted');
  const sheetCard = topsAfterOpen[2];
  assert.equal(sheetCard.attrs[ATTR_X], 120, 'gesture screen x forwarded directly to anchor');
  assert.equal(sheetCard.attrs[ATTR_Y], 140, 'gesture screen y forwarded directly to anchor');

  /* Press OPEN -> closes sheet, updates LAST, shows Toast */
  const openRow = findRowByText(a.messages, 'OPEN');
  assert.ok(openRow !== null);
  a.press(openRow);
  assert.equal(api.lastKey(), 'OPEN');
  assert.equal(topLevelViews(a.messages).length, 1, 'only root remains after OPEN');
  assert.ok(a.messages.some(m => m[0] === 'attr' && m[2] === ATTR_TEXT && m[3] === 'KEY OPEN'),
    'OPEN shows Toast KEY OPEN');

  /* Long-press card 1 at (360, 220) -> DELETE -> opens shell.Dialog -> confirm DELETE -> Toast */
  const card1 = api.cardIds[1];
  a.gesture(card1, 0, 360, 220, 1000);
  a.gesture(card1, 1, 360, 220, 1420);
  a.gesture(card1, 2, 360, 220, 1450);
  assert.equal(api.taps(), 2);
  const sheetCard2 = topLevelViews(a.messages)[2];
  assert.equal(sheetCard2.attrs[ATTR_X], 464 - 280, 'x=360 clamps to safeRight - 280 = 184');

  const delRow = findRowByText(a.messages, 'DELETE');
  assert.ok(delRow !== null);
  a.press(delRow);
  assert.equal(api.lastKey(), 'DELETE');
  assert.equal(api.dialogOpen(), true, 'DELETE opens confirmation Dialog');

  /* Find the Dialog danger DELETE button (Button kind === 2, text === 'DELETE') */
  const { live } = buildTree(a.messages);
  const confirmBtn = live.find(n => n.kind === 2 && n.attrs[ATTR_TEXT] === 'DELETE');
  assert.ok(confirmBtn, 'confirmation Dialog danger DELETE button live');
  a.press(confirmBtn.id);
  assert.equal(api.dialogOpen(), false, 'confirming DELETE clears dialogOpen');
  assert.ok(a.messages.some(m => m[0] === 'attr' && m[2] === ATTR_TEXT && m[3] === 'DELETED SENSOR.LOG'),
    'confirming DELETE shows Toast DELETED SENSOR.LOG');
});

console.log('ALL R337_ACTIONSHEET CHECKS PASSED (' + passed + ')');
