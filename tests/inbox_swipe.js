/* r326 host harness for examples/inbox_swipe (shell.SwipeRow inside a real List).
 * Standalone CommonJS; reuses tests/lib/prelude_runner.js and the same fake
 * clock / gesture driver as tests/SwipeRow.js.
 *
 *   node tests/inbox_swipe.js
 *
 * Logic only: touch feel, swipe threshold comfort, scroll smoothness and
 * CO5300 display contrast require physical board bring-up. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { runApp } = require('./lib/prelude_runner');

const ROOT = path.resolve(__dirname, '..');
const shellSrc = fs.readFileSync(path.join(ROOT, 'runtime/shell.js'), 'utf8');
const appSrc = fs.readFileSync(path.join(ROOT, 'examples/inbox_swipe/app.js'), 'utf8')
  .replace(/^\s*import\s+[^;]+;\s*$/gm, '');

const ATTR_TEXT = 0;
const ATTR_HEIGHT = 3;
const ATTR_VISIBLE = 5;
const ATTR_SCROLL_DIR = 20;
const ATTR_TRANSLATE_X = 49;
const ACTION_W = 96;
let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('PASS ' + name); };

/* Boot shell + real examples/inbox_swipe/app.js with the same fake animation
 * clock and drag/move/up helpers as tests/SwipeRow.js. */
function boot(initialMessages) {
  const seed = initialMessages !== undefined
    ? 'globalThis.__INBOX_INITIAL = ' + JSON.stringify(initialMessages) + ';\n'
    : '';
  const app = runApp(shellSrc + '\n' + seed + appSrc);
  let now = 0;
  let removedCursor = 0;
  const pending = new Map();
  vm.runInContext('var __now=0; lume._nowMs=function(){return __now;};', app.ctx);
  const nativeAnimate = app.lume.nativeAnimate;
  app.lume.nativeAnimate = (id, attr, from, to, duration, easing) => {
    const t = nativeAnimate(id, attr, from, to, duration, easing);
    pending.set(t, { id, attr, to, end: now + duration });
    return t;
  };
  app.advance = ms => {
    now += ms;
    vm.runInContext('__now=' + now + ';', app.ctx);
    for (const [t, p] of [...pending]) {
      if (p.end <= now) {
        pending.delete(t);
        vm.runInContext(
          'lume.setAttr(' + p.id + ',' + p.attr + ',' + p.to + ');' +
          '__lume_dispatchAnimComplete(' + t + ');', app.ctx);
      }
    }
  };
  app.drag = (id, pts, step = 30) => {
    pts.forEach((pt, i) => app.gesture(id, i ? 1 : 0, pt[0], pt[1], i * step));
    const last = pts[pts.length - 1];
    app.gesture(id, 2, last[0], last[1], pts.length * step);
  };
  app.move = (id, pts, step = 30) => {
    pts.forEach((pt, i) => app.gesture(id, i ? 1 : 0, pt[0], pt[1], i * step));
  };
  app.up = (id, x, y, t = 200) => app.gesture(id, 2, x, y, t);
  app.tap = (id, x = 400, y = 160) => {
    app.gesture(id, 0, x, y, 0);
    app.gesture(id, 2, x, y, 40);
  };
  /* Mirror LVGL remove acknowledgements so List's waiting queue drains and
   * flushes the rebuilt rows on the next tick. */
  app.ackRemovals = () => {
    const toAck = [];
    for (; removedCursor < app.messages.length; removedCursor++) {
      const m = app.messages[removedCursor];
      if (m[0] === 'remove') toAck.push(m[1]);
    }
    for (const id of toAck) app.removed(id);
    vm.runInContext('__lume_tick()', app.ctx);
  };
  return app;
}

function lastAttr(app, id, attr) {
  for (let i = app.messages.length - 1; i >= 0; i--) {
    const m = app.messages[i];
    if (m[0] === 'attr' && m[1] === id && m[2] === attr) return m[3];
  }
  return undefined;
}

ok('renders 8 initial items as SwipeRow instances inside a scrollable List', () => {
  const a = boot();
  const api = a.ctx.inboxSwipe;
  const items = api.items();
  const rows = api.rows();
  assert.equal(items.length, 8);
  assert.equal(rows.length, 8);
  for (const r of rows) {
    assert.equal(typeof r.row, 'number');
    assert.equal(typeof r.content, 'number');
    assert.equal(typeof r.action, 'number');
    assert.equal(r.offset(), 0);
    assert.equal(r.isOpen(), false);
  }
  /* List forces vertical scroll (ATTR_SCROLL_DIR = 1) and spacer height 8*84 = 672 > 324. */
  assert.equal(lastAttr(a, api.listId, ATTR_SCROLL_DIR), 1);
  const spacer = a.messages.find(m => m[0] === 'create' && m[3] === api.listId && m[2] === 0);
  assert.ok(spacer, 'List spacer View created');
  assert.equal(lastAttr(a, spacer[1], ATTR_HEIGHT), 8 * 84);
  assert.equal(lastAttr(a, api.emptyText, ATTR_VISIBLE), 0);
});

ok('opening row A then opening row B auto-closes A to 0', () => {
  const a = boot();
  const rows = a.ctx.inboxSwipe.rows();
  const A = rows[0], B = rows[1];
  a.drag(A.content, [[320, 150], [220, 150]]);
  a.advance(200);
  assert.equal(A.isOpen(), true);
  assert.equal(A.offset(), -ACTION_W);
  assert.equal(lastAttr(a, A.content, ATTR_TRANSLATE_X), -ACTION_W);

  a.drag(B.content, [[320, 234], [220, 234]]);
  a.advance(200);
  assert.equal(B.isOpen(), true);
  assert.equal(B.offset(), -ACTION_W);
  assert.equal(A.isOpen(), false);
  assert.equal(A.offset(), 0);
  assert.equal(lastAttr(a, A.content, ATTR_TRANSLATE_X), 0);
});

ok('tapping B action removes B, preserves order, updates status and rebuilds rows', () => {
  const a = boot();
  const api = a.ctx.inboxSwipe;
  const before = api.items().map(m => m.title);
  const targetTitle = before[1];
  const B = api.rows()[1];

  /* Closed tap does nothing. */
  a.tap(B.action);
  assert.equal(api.items().length, 8);

  /* Swipe open B then tap its ARCHIVE action. */
  a.drag(B.content, [[320, 234], [220, 234]]);
  a.advance(200);
  assert.equal(B.isOpen(), true);
  a.tap(B.action);

  const after = api.items().map(m => m.title);
  assert.equal(after.length, before.length - 1);
  assert.ok(!after.includes(targetTitle), 'archived title must be gone');
  assert.deepEqual(after, before.filter((_, i) => i !== 1), 'remaining order preserved');
  assert.ok(api.status().includes('archived'), 'status includes archived: ' + api.status());
  assert.ok(api.status().includes(targetTitle), 'status names archived item: ' + api.status());

  /* Flush List rebuild after remove acks: 7 fresh SwipeRows rendered. */
  a.ackRemovals();
  assert.equal(api.rows().length, 7);
  assert.equal(api.rowById('m2'), null);
});

ok('vertical pan does not change any row offset or write translateX', () => {
  const a = boot();
  const rows = a.ctx.inboxSwipe.rows();
  const beforeTx = a.messages.filter(m => m[0] === 'attr' && m[2] === ATTR_TRANSLATE_X).length;
  const beforeAnims = a.messages.filter(m => m[0] === 'animate').length;

  a.drag(rows[0].content, [[220, 260], [220, 180]]);   /* dy = -80, dx = 0 */
  a.drag(rows[2].content, [[220, 180], [222, 260]]);   /* dy = +80, dx = +2 */
  a.advance(200);

  for (const r of rows) {
    assert.equal(r.offset(), 0);
    assert.equal(r.isOpen(), false);
  }
  assert.equal(a.messages.filter(m => m[0] === 'attr' && m[2] === ATTR_TRANSLATE_X).length, beforeTx);
  assert.equal(a.messages.filter(m => m[0] === 'animate').length, beforeAnims);
});

ok('List scroll event triggers closeAll and returns open row to 0', () => {
  const a = boot();
  const api = a.ctx.inboxSwipe;
  const A = api.rows()[0];
  a.drag(A.content, [[320, 150], [220, 150]]);
  a.advance(200);
  assert.equal(A.isOpen(), true);
  assert.equal(A.offset(), -ACTION_W);

  /* Native LVGL scroll dispatch on listId. */
  a.scroll(api.listId, 90);
  a.advance(200);
  assert.equal(A.isOpen(), false);
  assert.equal(A.offset(), 0);
  assert.equal(lastAttr(a, A.content, ATTR_TRANSLATE_X), 0);

  /* Fallback pan gesture directly on listId also closes an open row. */
  const B = api.rows()[1];
  a.drag(B.content, [[320, 234], [220, 234]]);
  a.advance(200);
  assert.equal(B.isOpen(), true);
  a.move(api.listId, [[220, 300], [220, 240]]);
  a.advance(200);
  assert.equal(B.isOpen(), false);
  assert.equal(B.offset(), 0);
});

ok('archiving every message empties items and shows Inbox empty state', () => {
  const a = boot();
  const api = a.ctx.inboxSwipe;
  while (api.items().length > 0) {
    const first = api.rows()[0];
    assert.ok(first, 'mounted SwipeRow available for remaining item');
    a.drag(first.content, [[320, 150], [220, 150]]);
    a.advance(200);
    a.tap(first.action);
    a.ackRemovals();
  }
  assert.equal(api.items().length, 0);
  assert.equal(api.rows().length, 0);
  assert.equal(lastAttr(a, api.emptyText, ATTR_VISIBLE), 1);
  assert.equal(lastAttr(a, api.emptyText, ATTR_TEXT), 'Inbox empty');
});

ok('initializing with an empty list does not throw and shows empty state', () => {
  const a = boot([]);
  const api = a.ctx.inboxSwipe;
  assert.equal(api.items().length, 0);
  assert.equal(api.rows().length, 0);
  assert.equal(lastAttr(a, api.emptyText, ATTR_VISIBLE), 1);
  assert.equal(lastAttr(a, api.emptyText, ATTR_TEXT), 'Inbox empty');
  /* Scroll on empty list is also safe. */
  a.scroll(api.listId, 0);
});

ok('List scroll preserves vertical virtualization and row wrappers do not set scroll none', () => {
  const many = Array.from({ length: 12 }, (_, i) => ({
    id: 'x' + i, title: 'Msg ' + i, summary: 'Body ' + i
  }));
  const a = boot(many);
  const api = a.ctx.inboxSwipe;
  assert.equal(api.rows().length, 8, 'overscan 4 + 4 visible mounts 8 of 12 at y=0');
  assert.equal(api.rowById('x10'), null);
  /* Verify List row containers (direct non-spacer children of listId) do not
   * emit ATTR_SCROLL_DIR = 0 (scroll:'none'). */
  const rowIds = a.messages
    .filter(m => m[0] === 'attr' && m[2] === 6 && m[3] === api.listId)
    .map(m => m[1]);
  assert.equal(rowIds.length, 8);
  for (const rid of rowIds) {
    assert.notEqual(lastAttr(a, rid, ATTR_SCROLL_DIR), 0, 'rowContainer must not set scroll:none');
  }
  /* Open row 0, then scroll down so x10 enters the window: row 0 closes AND
   * List's chained onScroll handler advances the virtual window. */
  const first = api.rows()[0];
  a.drag(first.content, [[320, 150], [220, 150]]);
  a.advance(200);
  assert.equal(first.isOpen(), true);
  a.scroll(api.listId, 260);
  a.advance(200);
  a.ackRemovals();
  assert.equal(first.isOpen(), false);
  assert.ok(api.rowById('x10'), 'chained scroll handler still mounts newly visible rows');
});

console.log('PASS ' + n + ' inbox_swipe cases');
