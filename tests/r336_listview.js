/* r336 host harness for lume.ui.shell.ListView.
 * Standalone CommonJS; drives the real runtime/shell.js against the firmware
 * prelude via tests/lib/prelude_runner.js.
 *
 *   node tests/r336_listview.js
 *
 * Logic only: touch scroll feel and panel contrast stay deferred to board
 * bring-up. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { runApp } = require('./lib/prelude_runner');

const ROOT = path.resolve(__dirname, '..');
const shellSrc = fs.readFileSync(path.join(ROOT, 'runtime/shell.js'), 'utf8');

const ATTR_TEXT = 0;
const ATTR_HEIGHT = 3;
const ATTR_VISIBLE = 5;
const ATTR_PARENT = 6;
const ATTR_Y = 19;
const ATTR_SCROLL_DIR = 20;
const ATTR_SCROLL_Y = 22;
const ATTR_IGNORE_LAYOUT = 23;

let passed = 0;
function ok(name, fn) {
  fn();
  passed++;
  console.log('PASS ' + name);
}

/* Boot shell + snippet and attach LVGL-style removal-ack + live-node tracking
 * matching tests/list_virtualization.js and tests/inbox_swipe.js. */
function boot(snippet) {
  const app = runApp(shellSrc + '\n' + snippet);
  let removeCursor = 0;
  const parents = {};
  const live = new Set();
  let msgCursor = 0;

  function syncTree() {
    for (; msgCursor < app.messages.length; msgCursor++) {
      const m = app.messages[msgCursor];
      if (m[0] === 'create') {
        live.add(m[1]);
        parents[m[1]] = m[3];
      } else if (m[0] === 'attr' && m[2] === ATTR_PARENT) {
        parents[m[1]] = m[3];
      }
    }
  }
  function isDescendant(id, root) {
    let p = parents[id];
    while (p) {
      if (p === root) return true;
      p = parents[p];
    }
    return false;
  }
  app.ackRemovals = () => {
    syncTree();
    const toAck = [];
    for (; removeCursor < app.messages.length; removeCursor++) {
      const m = app.messages[removeCursor];
      if (m[0] === 'remove') toAck.push(m[1]);
    }
    for (const root of toAck) {
      const subtree = [...live].filter(id => id === root || isDescendant(id, root));
      for (const id of subtree.reverse()) {
        live.delete(id);
        app.removed(id);
      }
    }
    vm.runInContext('__lume_tick()', app.ctx);
    syncTree();
  };
  app.tick = () => {
    vm.runInContext('__lume_tick()', app.ctx);
    syncTree();
  };
  app.liveRowChildren = listId => {
    syncTree();
    /* List creates one spacer View at create time (without ATTR_IGNORE_LAYOUT)
     * and attaches rendered rows with ATTR_IGNORE_LAYOUT = 1 and ATTR_PARENT = listId. */
    const ignored = new Set();
    for (const m of app.messages) {
      if (m[0] === 'attr' && m[2] === ATTR_IGNORE_LAYOUT && m[3] === 1) ignored.add(m[1]);
    }
    return [...live].filter(id => parents[id] === listId && ignored.has(id));
  };
  app.innerListId = rootId => {
    syncTree();
    const lists = vm.runInContext('Object.keys(__lists).map(Number)', app.ctx);
    return lists.find(id => parents[id] === rootId);
  };
  app.lastAttr = (id, attr) => {
    for (let i = app.messages.length - 1; i >= 0; i--) {
      const m = app.messages[i];
      if (m[0] === 'attr' && m[1] === id && m[2] === attr) return m[3];
    }
    return undefined;
  };
  syncTree();
  return app;
}

/* 1. Export presence and delegation to prelude List(). */
ok('1. lume.ui.shell.ListView exists and delegates to prelude List()', () => {
  const a = boot(`
    globalThis.typeofLV = typeof lume.ui.shell.ListView;
    globalThis.lv = lume.ui.shell.ListView({
      style: { width: 320, height: 200 },
      itemHeight: 40,
      items: ['a', 'b', 'c'],
      renderItem: function (item) { return Text({ text: item }); }
    });
  `);
  assert.equal(a.ctx.typeofLV, 'function');
  assert.equal(typeof a.ctx.lv, 'number');
  const innerList = a.innerListId(a.ctx.lv);
  assert.ok(innerList > 0, 'ListView must instantiate a real prelude List inside root');
  assert.equal(a.lastAttr(innerList, ATTR_SCROLL_DIR), 1, 'inner List forces vertical scroll');
});

/* 2. Windowing: 1 section x 30 items, itemHeight 40, viewport 400. */
ok('2. single section 30 items windowing renders ~ceil(400/40)+2*overscan rows, not all 31', () => {
  const a = boot(`
    var data = [];
    for (var i = 0; i < 30; i++) data.push('Row ' + i);
    globalThis.lv = lume.ui.shell.ListView({
      style: { width: 320, height: 400 },
      itemHeight: 40,
      overscan: 3,
      sections: [{ title: 'ALL', items: data }],
      renderItem: function (item) { return Text({ text: item }); }
    });
  `);
  const innerList = a.innerListId(a.ctx.lv);
  /* Initial y=0: [0, min(31, ceil(400/40)+3)) = 13 rows (1 header + 12 items). */
  const topRows = a.liveRowChildren(innerList);
  assert.equal(topRows.length, 13, 'initial window at y=0 should render 13 rows, got ' + topRows.length);
  assert.ok(topRows.length < 31, 'must window rather than render all 31 rows');

  /* Scroll to middle (y=400 -> row 10): [10-3, 20+3) = 16 rows = ceil(400/40) + 2*3. */
  a.scroll(a.ctx.lv, 400);
  a.tick();
  a.ackRemovals();
  const midRows = a.liveRowChildren(innerList);
  const expected = Math.ceil(400 / 40) + 2 * 3; /* 16 */
  assert.ok(Math.abs(midRows.length - expected) <= 1,
    'mid-scroll window rows ' + midRows.length + ' should be within +-1 of ' + expected);
  assert.ok(midRows.length < 31, 'mid-scroll must not render all 31 rows');
});

/* 3. Two sections (10 items each, both titled): header placement + global index 0..19 + sticky. */
ok('3. two sections place headers accurately and pass continuous global index 0..19', () => {
  const a = boot(`
    globalThis.seen = [];
    globalThis.headers = [];
    var s0 = [], s1 = [];
    for (var i = 0; i < 10; i++) { s0.push('A' + i); s1.push('B' + i); }
    globalThis.lv = lume.ui.shell.ListView({
      style: { width: 320, height: 240 },
      itemHeight: 40,
      overscan: 2,
      sections: [
        { key: 'sec0', title: 'GROUP A', items: s0 },
        { key: 'sec1', title: 'GROUP B', items: s1 }
      ],
      renderHeader: function (title, si) {
        var n = Text({ text: 'H:' + title });
        headers.push({ title: title, sectionIndex: si, node: n });
        return n;
      },
      renderItem: function (item, index) {
        seen.push({ item: item, index: index });
        return Text({ text: item });
      }
    });
  `);
  const innerList = a.innerListId(a.ctx.lv);
  /* Scroll through the entire 22-row list (880px) so every row renders once. */
  for (let y = 0; y <= 640; y += 160) {
    a.scroll(a.ctx.lv, y);
    a.tick();
    a.ackRemovals();
  }
  const byIndex = new Map();
  for (const rec of a.ctx.seen) {
    if (byIndex.has(rec.index)) {
      assert.equal(byIndex.get(rec.index), rec.item, 'index ' + rec.index + ' must map consistently');
    }
    byIndex.set(rec.index, rec.item);
  }
  const indices = [...byIndex.keys()].sort((x, y) => x - y);
  assert.deepEqual(indices, Array.from({ length: 20 }, (_, i) => i),
    'renderItem must receive continuous global indices 0..19');
  assert.equal(byIndex.get(0), 'A0');
  assert.equal(byIndex.get(9), 'A9');
  assert.equal(byIndex.get(10), 'B0');
  assert.equal(byIndex.get(19), 'B9');

  /* Header rows must sit at row 0 (y=0) and row 11 (y=440). */
  const h0 = a.ctx.headers.find(h => h.sectionIndex === 0);
  const h1 = a.ctx.headers.find(h => h.sectionIndex === 1);
  assert.ok(h0 && h1, 'both section headers rendered');
  assert.equal(a.lastAttr(h0.node, ATTR_Y), 0, 'section 0 header at y=0');
  assert.equal(a.lastAttr(h1.node, ATTR_Y), 11 * 40, 'section 1 header at row 11 (y=440)');
  assert.equal(a.lastAttr(h0.node, ATTR_PARENT), innerList);
  assert.equal(a.lastAttr(h1.node, ATTR_PARENT), innerList);

  /* Sticky overlay tracks active section title when scrolled into section 0 vs section 1. */
  a.scroll(a.ctx.lv, 80);
  a.tick();
  const stickyTextWrites1 = a.messages.filter(m => m[0] === 'attr' && m[2] === ATTR_TEXT && m[3] === 'GROUP A');
  assert.ok(stickyTextWrites1.length >= 1, 'sticky bar displays GROUP A at y=80');
  a.scroll(a.ctx.lv, 480);
  a.tick();
  const stickyTextWrites2 = a.messages.filter(m => m[0] === 'attr' && m[2] === ATTR_TEXT && m[3] === 'GROUP B');
  assert.ok(stickyTextWrites2.length >= 1, 'sticky bar switches to GROUP B at y=480');
});

/* 4. Empty state: sections: [] renders emptyText and never calls onEndReached. */
ok('4. empty sections renders emptyText and never calls onEndReached', () => {
  const a = boot(`
    globalThis.endCalls = 0;
    globalThis.lv = lume.ui.shell.ListView({
      style: { width: 320, height: 240 },
      itemHeight: 40,
      sections: [],
      emptyText: 'NOTHING HERE',
      onEndReached: function () { endCalls++; },
      renderItem: function (item) { return Text({ text: String(item) }); }
    });
  `);
  /* Locate the emptyText node (direct child of root with text 'NOTHING HERE'). */
  const emptyCreate = a.messages.find(m => m[0] === 'create' && m[3] === a.ctx.lv && m[2] === 1);
  assert.ok(emptyCreate, 'emptyText Text node created under ListView root');
  const emptyId = emptyCreate[1];
  assert.equal(a.lastAttr(emptyId, ATTR_TEXT), 'NOTHING HERE');
  assert.equal(a.lastAttr(emptyId, ATTR_VISIBLE), 1, 'emptyText visible when sections is empty');

  /* Scrolling an empty list must not throw or call onEndReached. */
  a.scroll(a.ctx.lv, 0);
  a.scroll(a.ctx.lv, 200);
  assert.equal(a.ctx.endCalls, 0, 'onEndReached must remain 0 when empty');

  /* Also verify default emptyText = 'NO ITEMS' on empty items: []. */
  const b = boot(`
    globalThis.endCalls = 0;
    globalThis.lv = lume.ui.shell.ListView({
      style: { width: 320, height: 240 },
      itemHeight: 40,
      items: [],
      onEndReached: function () { endCalls++; },
      renderItem: function (item) { return Text({ text: String(item) }); }
    });
  `);
  const defEmpty = b.messages.find(m => m[0] === 'create' && m[3] === b.ctx.lv && m[2] === 1);
  assert.equal(b.lastAttr(defEmpty[1], ATTR_TEXT), 'NO ITEMS');
  assert.equal(b.lastAttr(defEmpty[1], ATTR_VISIBLE), 1);
  b.scroll(b.ctx.lv, 100);
  assert.equal(b.ctx.endCalls, 0);
});

/* 5. onEndReached deduplication and reset on data append. */
ok('5. onEndReached fires once at tail, deduplicates at same offset, resets after append', () => {
  const a = boot(`
    globalThis.endCalls = 0;
    globalThis.data = signal(Array.from({ length: 20 }, function (_, i) { return 'Item ' + i; }));
    globalThis.lv = lume.ui.shell.ListView({
      style: { width: 320, height: 400 },
      itemHeight: 40,
      items: data,
      onEndReached: function () { endCalls++; },
      renderItem: function (item) { return Text({ text: item }); }
    });
  `);
  /* contentHeight = 20*40 = 800, viewport = 400, default threshold = 120 -> triggerY = 280. */
  a.scroll(a.ctx.lv, 400);
  assert.equal(a.ctx.endCalls, 1, 'fires once at tail');
  a.scroll(a.ctx.lv, 400);
  assert.equal(a.ctx.endCalls, 1, 'same offset does not re-fire');
  a.scroll(a.ctx.lv, 350);
  assert.equal(a.ctx.endCalls, 1, 'still inside threshold zone does not re-fire');

  /* Append 10 more items -> contentHeight = 1200, triggerY = 680; fired flag resets. */
  vm.runInContext(`
    var next = data().slice();
    for (var i = 20; i < 30; i++) next.push('Item ' + i);
    data.set(next);
  `, a.ctx);
  a.ackRemovals();
  assert.equal(a.ctx.endCalls, 1, 'append itself does not spuriously fire onEndReached');

  /* Scroll to new tail (800 >= 680) -> fires a second time. */
  a.scroll(a.ctx.lv, 800);
  assert.equal(a.ctx.endCalls, 2, 'fires second time at new tail after append');
  a.scroll(a.ctx.lv, 800);
  assert.equal(a.ctx.endCalls, 2, 'deduplicates again at new tail');
});

/* 6. Mid-list scroll below threshold does not trigger onEndReached. */
ok('6. scrolling in middle below threshold keeps onEndReached at 0', () => {
  const a = boot(`
    globalThis.endCalls = 0;
    globalThis.lv = lume.ui.shell.ListView({
      style: { width: 320, height: 400 },
      itemHeight: 40,
      items: Array.from({ length: 30 }, function (_, i) { return 'Item ' + i; }),
      endReachedThresholdPx: 120,
      onEndReached: function () { endCalls++; },
      renderItem: function (item) { return Text({ text: item }); }
    });
  `);
  /* contentHeight = 1200, viewport = 400, threshold = 120 -> triggerY = 680. */
  a.scroll(a.ctx.lv, 0);
  a.scroll(a.ctx.lv, 200);
  a.scroll(a.ctx.lv, 679);
  assert.equal(a.ctx.endCalls, 0, 'offset 679 < triggerY 680 must not fire');
  a.scroll(a.ctx.lv, 680);
  assert.equal(a.ctx.endCalls, 1, 'offset 680 == triggerY 680 fires once');
});

/* 7. Data shrink clamps out-of-bounds scroll offset without throwing. */
ok('7. data shrink clamps out-of-bounds offset to maxScroll and 0 cleanly', () => {
  const a = boot(`
    globalThis.scrollLog = [];
    globalThis.data = signal(Array.from({ length: 30 }, function (_, i) { return 'Item ' + i; }));
    globalThis.lv = lume.ui.shell.ListView({
      style: { width: 320, height: 400 },
      itemHeight: 40,
      items: data,
      onScroll: function (y) { scrollLog.push(y); },
      renderItem: function (item) { return Text({ text: item }); }
    });
  `);
  const innerList = a.innerListId(a.ctx.lv);
  /* 30 items -> contentH=1200, maxScroll=800. Scroll to 700. */
  a.scroll(a.ctx.lv, 700);
  a.tick();
  a.ackRemovals();
  assert.equal(a.ctx.scrollLog[a.ctx.scrollLog.length - 1], 700);

  /* Shrink to 15 items -> contentH=600, maxScroll=200. Offset must clamp to 200. */
  vm.runInContext('data.set(data().slice(0, 15))', a.ctx);
  a.ackRemovals();
  assert.equal(a.lastAttr(innerList, ATTR_SCROLL_Y), 200,
    'inner List ATTR_SCROLL_Y must be clamped to new maxScroll=200');
  assert.equal(a.ctx.scrollLog[a.ctx.scrollLog.length - 1], 200,
    'onScroll must observe clamped offset 200');

  /* Shrink to 4 items -> contentH=160 <= viewport=400 -> maxScroll=0. */
  vm.runInContext('data.set(data().slice(0, 4))', a.ctx);
  a.ackRemovals();
  assert.equal(a.lastAttr(innerList, ATTR_SCROLL_Y), 0,
    'inner List ATTR_SCROLL_Y must be clamped to 0 when content fits viewport');
  assert.equal(a.ctx.scrollLog[a.ctx.scrollLog.length - 1], 0,
    'onScroll must observe clamped offset 0');

  /* Shrink to 0 items -> empty state appears, no throw. */
  vm.runInContext('data.set([])', a.ctx);
  a.ackRemovals();
  const emptyCreate = a.messages.find(m => m[0] === 'create' && m[3] === a.ctx.lv && m[2] === 1);
  assert.equal(a.lastAttr(emptyCreate[1], ATTR_VISIBLE), 1, 'emptyText becomes visible after shrink to 0');
});

/* 8. Prop validation: overscan > 20, non-positive itemHeight, missing style.height. */
ok('8. invalid overscan, itemHeight, style.height and data props throw', () => {
  assert.throws(() => boot(`
    lume.ui.shell.ListView({
      style: { width: 320, height: 400 }, itemHeight: 40, overscan: 21,
      items: [1], renderItem: function () { return View({}); }
    });
  `), /lume:.*overscan/);

  assert.throws(() => boot(`
    lume.ui.shell.ListView({
      style: { width: 320, height: 400 }, itemHeight: 0,
      items: [1], renderItem: function () { return View({}); }
    });
  `), /lume:.*itemHeight/);

  assert.throws(() => boot(`
    lume.ui.shell.ListView({
      style: { width: 320, height: 400 }, itemHeight: -10,
      items: [1], renderItem: function () { return View({}); }
    });
  `), /lume:.*itemHeight/);

  assert.throws(() => boot(`
    lume.ui.shell.ListView({
      style: { width: 320 }, itemHeight: 40,
      items: [1], renderItem: function () { return View({}); }
    });
  `), /lume:.*style\.height/);

  assert.throws(() => boot(`
    lume.ui.shell.ListView({
      style: { width: 320, height: 400 }, itemHeight: 40,
      items: [1], sections: [{ items: [1] }],
      renderItem: function () { return View({}); }
    });
  `), /lume:.*not both/);

  assert.throws(() => boot(`
    lume.ui.shell.ListView({
      style: { width: 320, height: 400 }, itemHeight: 40,
      renderItem: function () { return View({}); }
    });
  `), /lume:.*sections or items/);
});

/* 9. Custom renderHeader called N times (N = section count) and returned nodes mounted. */
ok('9. custom renderHeader is called N times and returned nodes are mounted', () => {
  const a = boot(`
    globalThis.headerCalls = [];
    globalThis.lv = lume.ui.shell.ListView({
      style: { width: 320, height: 400 },
      itemHeight: 40,
      sections: [
        { title: 'ALPHA', items: ['a1', 'a2'] },
        { title: 'BETA', items: ['b1', 'b2'] },
        { title: 'GAMMA', items: ['g1'] }
      ],
      renderHeader: function (title, si) {
        var node = View({ style: { width: 320, height: 40 } }, [Text({ text: 'HDR-' + title })]);
        headerCalls.push({ title: title, sectionIndex: si, node: node });
        return node;
      },
      renderItem: function (item) { return Text({ text: item }); }
    });
  `);
  const innerList = a.innerListId(a.ctx.lv);
  assert.equal(a.ctx.headerCalls.length, 3, 'renderHeader called exactly N=3 times');
  assert.deepEqual(
    Array.from(a.ctx.headerCalls, h => [h.title, h.sectionIndex]),
    [['ALPHA', 0], ['BETA', 1], ['GAMMA', 2]]
  );
  /* Row indices: 0 (ALPHA), 1, 2, 3 (BETA), 4, 5, 6 (GAMMA), 7. */
  const expectedYs = [0, 3 * 40, 6 * 40];
  a.ctx.headerCalls.forEach((h, i) => {
    assert.equal(a.lastAttr(h.node, ATTR_PARENT), innerList, 'header ' + i + ' mounted inside inner List');
    assert.equal(a.lastAttr(h.node, ATTR_Y), expectedYs[i], 'header ' + i + ' positioned at y=' + expectedYs[i]);
    assert.equal(a.lastAttr(h.node, ATTR_HEIGHT), 40, 'header ' + i + ' height matches itemHeight');
  });
});

/* 10. dispose() cleans up cleanly and is idempotent. */
ok('10. shell.dispose(lv) removes root and is idempotent', () => {
  const a = boot(`
    globalThis.lv = lume.ui.shell.ListView({
      style: { width: 320, height: 200 },
      itemHeight: 40,
      items: ['x', 'y'],
      renderItem: function (item) { return Text({ text: item }); }
    });
  `);
  vm.runInContext('lume.ui.shell.dispose(lv); lume.ui.shell.dispose(lv);', a.ctx);
  const removes = a.messages.filter(m => m[0] === 'remove' && m[1] === a.ctx.lv);
  assert.equal(removes.length, 1, 'dispose removes root once and is idempotent');
});

/* 11. Consumer app examples/contacts_list/app.js end-to-end check. */
ok('11. examples/contacts_list boots, scrolls, adds, filters to empty and toasts on tap', () => {
  const appSrc = fs.readFileSync(path.join(ROOT, 'examples/contacts_list/app.js'), 'utf8')
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '');
  const a = boot(appSrc);
  const api = a.ctx.contactsList;
  assert.equal(api.visibleTotal(), 22, '22 initial contacts across 3 sections');
  assert.equal(api.visibleSections().length, 3, '3 sections A-F / G-M / N-Z');

  /* Scroll down updates scrollY readout signal. */
  a.scroll(api.listView, 260);
  a.tick();
  assert.equal(api.scrollY(), 260, 'onScroll updates scrollY signal');

  /* ADD appends to last section (N-Z). */
  api.addContact();
  a.ackRemovals();
  assert.equal(api.addedCount(), 1);
  assert.equal(api.visibleTotal(), 23);
  assert.equal(api.visibleSections()[2].items.length, 8, 'appended to last section N-Z');

  /* FILTER -> A-F only (shrinks list and clamps scroll if needed) -> EMPTY -> ALL. */
  api.cycleFilter();
  a.ackRemovals();
  assert.equal(api.visibleSections().length, 1, 'FILTER A-F keeps 1 section');
  assert.equal(api.visibleTotal(), 8);

  api.cycleFilter();
  a.ackRemovals();
  assert.equal(api.visibleTotal(), 0, 'FILTER EMPTY produces 0 items');
  assert.equal(api.scrollY(), 0, 'scroll clamped to 0 when empty');

  api.cycleFilter();
  a.ackRemovals();
  assert.equal(api.visibleSections().length, 3, 'FILTER cycles back to ALL');

  /* Press a live rendered contact row -> Toast shows CALL <name>. */
  const innerList = a.innerListId(api.listView);
  const liveRows = a.liveRowChildren(innerList);
  const pressRowId = liveRows.find(id => vm.runInContext('typeof __pressHandlers[' + id + '] === "function"', a.ctx));
  assert.ok(pressRowId, 'a live contact row registered a press handler');
  a.press(pressRowId);
  const toastWrite = a.messages.find(m => m[0] === 'attr' && m[2] === ATTR_TEXT && typeof m[3] === 'string' && m[3].startsWith('CALL '));
  assert.ok(toastWrite, 'row press invokes Toast.show("CALL <name>")');
});

console.log('ALL R336_LISTVIEW CHECKS PASSED (' + passed + ')');
