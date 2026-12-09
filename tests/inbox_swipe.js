/* r387 host harness for examples/inbox_swipe (wrist-native one-message-per-screen).
 * Standalone CommonJS: node tests/inbox_swipe.js
 *
 * Runs the real app against the firmware prelude host runner and checks the
 * wrist-native one-per-screen model: one big card, graphical page dots, swipe
 * paging with wrap, and three 72px PREV/ARCHIVE/NEXT buttons. The old r326
 * SwipeRow/List/scroll-arbitration assertions no longer apply; they are mapped
 * to the equivalent one-per-screen semantics below (see docs/r387-report.md).
 * Geometry assertions are source/node-tree level only -- no pixels. No board
 * here: real touch feel and legibility stay deferred to bring-up.
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { runApp } = require('./lib/prelude_runner');

const ROOT = path.resolve(__dirname, '..');
const wrist = fs.readFileSync(path.join(ROOT, 'runtime/wrist.js'), 'utf8');
/* r393: the app imports runtime/wrist.js; the vm harness prepends the module
 * itself, so drop the static import line (same shape as tests/contacts_list.js). */
const appSrc = fs.readFileSync(path.join(ROOT, 'examples/inbox_swipe/app.js'), 'utf8')
  .replace(/^\s*import\s+[^;]+;\s*$/gm, '');

const ATTR_TEXT = 0;
const ATTR_BG = 1;
const ATTR_W = 2;
const ATTR_H = 3;
const ATTR_VISIBLE = 5;
const ATTR_RADIUS = 12;
const ACCENT = 0x2F81F7;
const SURFACE_ALT = 0x222B36;
const DANGER = 0xB4232F;
let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('PASS ' + name); };

/* Boot with the same fake animation clock and gesture/tap/drag helpers the
 * r326 harness used, minus the SwipeRow-only List removal acks. */
function boot(seedMessages, options) {
  const seed = seedMessages !== undefined
    ? 'globalThis.__INBOX_INITIAL = ' + JSON.stringify(seedMessages) + ';\n'
    : '';
  const app = runApp(wrist + '\n' + seed + appSrc, options || {});
  let now = 0;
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
  return app;
}

function lastAttr(app, id, attr) {
  for (let i = app.messages.length - 1; i >= 0; i--) {
    const m = app.messages[i];
    if (m[0] === 'attr' && m[1] === id && m[2] === attr) return m[3];
  }
  return undefined;
}
function textIds(s, text) {
  return s.messages.filter(m => m[0] === 'attr' && m[3] === text).map(m => m[1]);
}
function lastText(s, id) {
  const ms = s.messages.filter(m => m[0] === 'attr' && m[1] === id && m[2] === ATTR_TEXT);
  return ms.length ? ms[ms.length - 1][3] : undefined;
}
function nodes(s) {
  const out = {};
  for (const m of s.messages) {
    if (m[0] === 'create') out[m[1]] = { id: m[1], attrs: {} };
    else if (m[0] === 'attr' && out[m[1]]) out[m[1]].attrs[m[2]] = m[3];
  }
  return out;
}
function dots(s) {
  return Object.values(nodes(s)).filter(n =>
    n.attrs[ATTR_W] === 8 && n.attrs[ATTR_H] === 8 && n.attrs[ATTR_RADIUS] === 4);
}
function buttons(s) {
  return Object.values(nodes(s)).filter(n =>
    n.attrs[ATTR_H] === 72 && typeof n.attrs[ATTR_TEXT] === 'string');
}
function swipe(s, from, to) {
  const id = s.ctx.inboxSwipe.root;
  s.gesture(id, 0, from, 200, 0);
  s.gesture(id, 1, to, 200, 20);
  s.gesture(id, 2, to, 200, 40);
}
function archiveCurrent(s) {
  const id = textIds(s, 'ARCHIVE')[0];
  s.press(id);
  s.press(id);
}

ok('initial render: 8 messages, idx=0, title/summary/position correct and data verbatim', () => {
  assert.ok(/^[\x00-\x7F]*$/.test(appSrc), 'no Unicode glyphs in firmware fonts');
  const s = boot();
  const api = s.ctx.inboxSwipe;
  const msgs = api.items();
  assert.equal(msgs.length, 8);
  assert.equal(api.idx(), 0);
  assert.deepEqual(JSON.parse(JSON.stringify(msgs[0])),
    { id: 'm1', title: 'Build green', summary: 'CI pipeline passed on main' });
  assert.equal(msgs[7].title, 'Weekend hike');
  assert.equal(api.cur().title, 'Build green');
  assert.equal(textIds(s, 'Build green').length, 1, 'one big title Text');
  assert.equal(textIds(s, 'CI pipeline passed on main').length, 1, 'one summary Text');
  assert.equal(textIds(s, '1 / 8  ARCHIVED=0').length, 1, 'position line');
  assert.equal(lastAttr(s, api.emptyText, ATTR_VISIBLE), 0);
  /* geometry: one 392x264 card + 44px square margins, three 72px thumb buttons */
  const card = Object.values(nodes(s)).find(n => n.attrs[ATTR_W] === 392 && n.attrs[ATTR_H] === 264);
  assert.ok(card, 'one 392x264 message card');
  assert.equal(card.attrs[ATTR_W] + 2 * 44, 480);
  const btns = buttons(s);
  assert.deepEqual(btns.map(n => n.attrs[ATTR_TEXT]), ['PREV', 'ARCHIVE', 'NEXT']);
  assert.ok(btns.every(n => n.attrs[ATTR_H] === 72 && n.attrs[ATTR_W] === 125));
  assert.equal(btns[1].attrs[ATTR_BG], DANGER, 'ARCHIVE uses the danger colour');
  assert.equal(textIds(s, 'ARCHIVE').length, 1, 'single primary archive CTA');
});

ok('swipe left advances, swipe right goes back, and both ends wrap', () => {
  const s = boot();
  const api = s.ctx.inboxSwipe;
  const titleId = textIds(s, 'Build green')[0];
  swipe(s, 200, 140);
  assert.equal(api.idx(), 1);
  assert.equal(lastText(s, titleId), 'Board shipment', 'the one title Text rebinds');
  swipe(s, 140, 200);
  assert.equal(api.idx(), 0);
  swipe(s, 140, 200);
  assert.equal(api.idx(), 7, 'right wrap to last message');
  assert.equal(api.cur().title, 'Weekend hike');
  swipe(s, 200, 140);
  assert.equal(api.idx(), 0, 'left wrap back to first');
});

ok('PREV / NEXT buttons page and wrap', () => {
  const s = boot();
  const api = s.ctx.inboxSwipe;
  s.press(textIds(s, 'NEXT')[0]);
  assert.equal(api.idx(), 1);
  s.press(textIds(s, 'PREV')[0]);
  assert.equal(api.idx(), 0);
  s.press(textIds(s, 'PREV')[0]);
  assert.equal(api.idx(), 7, 'PREV wraps to last');
  s.press(textIds(s, 'NEXT')[0]);
  assert.equal(api.idx(), 0, 'NEXT wraps to first');
});

ok('ARCHIVE is two-stage, removes current item, preserves order and auto-advances', () => {
  const s = boot();
  const api = s.ctx.inboxSwipe;
  const before = api.items().map(m => m.title);
  const id = textIds(s, 'ARCHIVE')[0];
  s.press(id);
  assert.equal(api.status(), 'press ARCHIVE again to archive Build green', 'first press only arms');
  assert.equal(api.items().length, 8, 'nothing removed until confirmed');
  assert.equal(api.pendingArchive(), 'm1');
  s.press(id);
  const after = api.items().map(m => m.title);
  assert.equal(after.length, before.length - 1);
  assert.deepEqual(after, before.filter((_, i) => i !== 0), 'remaining order preserved');
  assert.equal(api.status(), 'archived Build green');
  assert.ok(s.ctx.statusText().includes('archived Build green'), 'status line names archived item');
  assert.ok(s.ctx.statusText().includes('ARCHIVED=1'));
  assert.equal(api.idx(), 0, 'next message slides into the same index');
  assert.equal(api.cur().title, 'Board shipment', 'auto-jumped to next message');
  assert.equal(api.pendingArchive(), '', 'confirmation disarmed');
});

ok('ARCHIVE on the last item wraps to first; archiving all shows Inbox empty', () => {
  const s = boot();
  const api = s.ctx.inboxSwipe;
  api.idx.set(7);
  assert.equal(api.cur().title, 'Weekend hike');
  archiveCurrent(s);
  assert.equal(api.idx(), 0, 'wrap to first after removing last item');
  assert.equal(api.cur().title, 'Build green');
  assert.equal(api.items().length, 7);
  while (api.items().length > 0) {
    assert.ok(api.cur(), 'a current message exists before each archive');
    archiveCurrent(s);
  }
  assert.equal(api.items().length, 0);
  assert.equal(api.idx(), 0);
  assert.equal(lastAttr(s, api.emptyText, ATTR_VISIBLE), 1);
  assert.equal(lastText(s, api.emptyText), 'Inbox empty');
});

ok('dot window scrolls with idx (>9 messages), active dot stays unique', () => {
  const many = Array.from({ length: 12 }, (_, i) => ({
    id: 'x' + i, title: 'Msg ' + i, summary: 'Body ' + i
  }));
  const s = boot(many);
  const api = s.ctx.inboxSwipe;
  const ds = dots(s);
  assert.equal(ds.length, 9, 'window capped at 9 dots');
  assert.equal(ds.filter(d => d.attrs[ATTR_BG] === ACCENT).length, 1, 'exactly one active dot');
  assert.equal(ds[0].attrs[ATTR_BG], ACCENT);
  api.idx.set(11);
  assert.equal(api.dotStart(), 3, 'window clamps at last page (12 - 9 = 3)');
  const ds2 = dots(s);
  assert.equal(ds2.filter(d => d.attrs[ATTR_BG] === ACCENT).length, 1, 'still exactly one active dot');
  assert.equal(ds2[8].attrs[ATTR_BG], ACCENT, 'active dot follows cursor into last window slot');
  assert.ok(ds2.slice(0, 8).every(d => d.attrs[ATTR_BG] === SURFACE_ALT));
  api.idx.set(5);
  assert.equal(api.dotStart(), 1, 'window follows cursor mid-list');
});

ok('__INBOX_INITIAL seed override replaces the 8 default messages', () => {
  const seed = [
    { id: 's1', title: 'Seed one', summary: 'First seeded body' },
    { id: 's2', title: 'Seed two', summary: 'Second seeded body' },
    { id: 's3', title: 'Seed three', summary: 'Third seeded body' }
  ];
  const s = boot(seed);
  const api = s.ctx.inboxSwipe;
  assert.equal(api.items().length, 3);
  assert.deepEqual(JSON.parse(JSON.stringify(api.cur())), seed[0]);
  assert.equal(textIds(s, 'Seed one').length, 1);
  assert.equal(textIds(s, '1 / 3  ARCHIVED=0').length, 1);
});

ok('466 round geometry keeps the card, dots and 72px buttons in the safe square; BACK swallowed', () => {
  const s = boot(undefined, { screen: { w: 466, h: 466, shape: 'round' } });
  const api = s.ctx.inboxSwipe;
  const pad = Math.round((466 - 466 / Math.SQRT2) / 2);
  const cw = 466 - 2 * pad;
  const card = Object.values(nodes(s)).find(n => n.attrs[ATTR_W] === cw && n.attrs[ATTR_H] === 208);
  assert.ok(card, 'card width equals 466 - 2*PAD on round');
  assert.equal(card.attrs[ATTR_W] + 2 * pad, 466, 'no horizontal overflow on round');
  assert.ok(dots(s).every(d => d.attrs[ATTR_W] === 8 && d.attrs[ATTR_H] === 8), 'dots stay on 8px grid');
  const btns = buttons(s);
  assert.ok(btns.every(b => b.attrs[ATTR_H] === 72 && b.attrs[ATTR_W] === Math.floor((cw - 16) / 3)));
  assert.equal(vm.runInContext('__lume_back()', s.ctx), true, 'BACK swallowed by app');
});

console.log('PASS ' + n + ' inbox_swipe cases');
