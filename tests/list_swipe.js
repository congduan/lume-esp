/* r324 host harness for examples/list_swipe (swipe-to-action list).
 * Standalone CommonJS; reuses tests/lib/prelude_runner.js, the same fake
 * native layer and gesture driver as tests/list_reorder.js.
 *
 *   node tests/list_swipe.js
 *
 * Native animations are emitted as `animate` messages on the host (no LVGL
 * ticker). This harness mirrors the bridge's end-of-animation attribute write
 * on a fake clock so released rows can be asserted at their final value. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { runApp } = require('./lib/prelude_runner');

const ROOT = path.resolve(__dirname, '..');
const src = fs.readFileSync(path.join(ROOT, 'examples/list_swipe/app.js'), 'utf8');
const TX = 49;   /* ATTR_TRANSLATE_X */
const OP = 15;   /* ATTR_OPACITY */
const ACTION_W = 96;
let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('PASS ' + name); };

function launch() {
  const app = runApp(src);
  let now = 0;
  const pending = new Map();
  vm.runInContext('var __now=0; lume._nowMs=function(){return __now;};', app.ctx);
  /* Mirror the native animator: keep the runner's `animate` message, remember
   * its target, then write the final attribute and fire completion when the
   * fake clock passes the end time. */
  const nativeAnimate = app.lume.nativeAnimate;
  app.lume.nativeAnimate = (id, attr, from, to, duration, easing) => {
    const t = nativeAnimate(id, attr, from, to, duration, easing);
    pending.set(t, { id, attr, to, end: now + duration, easing });
    return t;
  };
  app.advance = ms => {
    now += ms;
    vm.runInContext('__now=' + now + ';', app.ctx);
    for (const [t, a] of Array.from(pending)) {
      if (a.end <= now) {
        pending.delete(t);
        app.lume.setAttr(a.id, a.attr, a.to);
        vm.runInContext('__lume_dispatchAnimComplete(' + t + ')', app.ctx);
      }
    }
  };
  return app;
}
const ev = (app, code) => vm.runInContext(code, app.ctx);
const ids = (app, type) => ev(app, '(function(){var a=[];for(var k in __gestureHandlers){if(__gestureHandlers[k].' +
  type + ')a.push(+k);}return a.sort(function(x,y){return x-y;});})()');
const attr = (app, id, a) => {
  const m = app.messages.filter(x => x[0] === 'attr' && x[1] === id && x[2] === a);
  return m.length ? m[m.length - 1][3] : undefined;
};
const anims = app => app.messages.filter(m => m[0] === 'animate').map(m => m.slice(1));
const tx = (app, id) => attr(app, id, TX) || 0;
const opacity = (app, id) => (attr(app, id, OP) || 0) / 255;
/* Host removeChild only emits a message for the List cell; native disposal of
 * its children is simulated by acking every gesture-bearing row/action node. */
function resetList(app) {
  const removed = app.messages.filter(m => m[0] === 'remove').map(m => m[1]);
  for (const id of [...removed, ...ids(app, 'pan'), ...ids(app, 'tap')]) app.removed(id);
  vm.runInContext('__lume_tick()', app.ctx);
}
function pan(app, id, dx, dy, t0 = 0) {
  app.gesture(id, 0, 200, 200, t0);
  app.gesture(id, 1, 200 + dx, 200 + dy, t0 + 16);
}
function release(app, id, dx, dy, t) {
  app.gesture(id, 2, 200 + dx, 200 + dy, t);
}
function tap(app, id) {
  app.gesture(id, 0, 300, 200, 0);
  app.gesture(id, 2, 300, 200, 40);
}

ok('starts with 8 rows and a hidden action', () => {
  const app = launch();
  const rows = ids(app, 'pan'), actions = ids(app, 'tap');
  assert.equal(rows.length, 8);
  assert.equal(actions.length, 8);
  assert.equal(tx(app, rows[0]), 0);
  assert.equal(opacity(app, actions[0]), 0);
});

ok('pan -40 follows the finger 1:1 and action opacity tracks travel', () => {
  const app = launch();
  const rows = ids(app, 'pan'), actions = ids(app, 'tap');
  pan(app, rows[0], -40, 0);
  assert.equal(tx(app, rows[0]), -40, 'translateX = dx from DOWN');
  assert.equal(opacity(app, actions[0]), Math.round(40 / ACTION_W * 255) / 255);
  assert.ok(opacity(app, actions[0]) > 0 && opacity(app, actions[0]) < 1);
});

ok('pan past ACTION_W is clamped to -96 and opacity saturates at 1', () => {
  const app = launch();
  const rows = ids(app, 'pan'), actions = ids(app, 'tap');
  pan(app, rows[0], -200, 0);
  assert.equal(tx(app, rows[0]), -ACTION_W);
  assert.equal(opacity(app, actions[0]), 1);
});

ok('release below half threshold springs back to 0', () => {
  const app = launch();
  const rows = ids(app, 'pan');
  pan(app, rows[0], -40, 0);
  release(app, rows[0], -40, 0, 32);
  assert.deepEqual(anims(app).slice(-2).map(a => [a[1], a[3], a[4], a[5]]),
    [[TX, 0, 180, 2], [OP, 0, 180, 2]]);
  app.advance(200);
  assert.equal(tx(app, rows[0]), 0);
  assert.equal(ev(app, 'openIndex'), -1);
});

ok('release past half threshold settles open at -ACTION_W', () => {
  const app = launch();
  const rows = ids(app, 'pan'), actions = ids(app, 'tap');
  pan(app, rows[0], -60, 0);
  release(app, rows[0], -60, 0, 32);
  assert.equal(ev(app, 'openIndex'), 0);
  app.advance(200);
  assert.equal(tx(app, rows[0]), -ACTION_W);
  assert.equal(opacity(app, actions[0]), 1);
  assert.ok(ev(app, 'status()').indexOf('swiped Sunrise run') >= 0);
});

ok('only one row is open: opening B closes A', () => {
  const app = launch();
  const rows = ids(app, 'pan');
  pan(app, rows[0], -60, 0);
  release(app, rows[0], -60, 0, 32);
  app.advance(200);
  assert.equal(tx(app, rows[0]), -ACTION_W);
  pan(app, rows[1], -60, 0, 100);
  release(app, rows[1], -60, 0, 132);
  assert.equal(ev(app, 'openIndex'), 1);
  app.advance(200);
  assert.equal(tx(app, rows[0]), 0, 'previous row was animated back');
  assert.equal(tx(app, rows[1]), -ACTION_W);
});

ok('tapping the revealed action deletes only that item', () => {
  const app = launch();
  const rows = ids(app, 'pan'), actions = ids(app, 'tap');
  const before = ev(app, 'order().slice()');
  pan(app, rows[0], -60, 0);
  release(app, rows[0], -60, 0, 32);
  app.advance(200);
  tap(app, actions[0]);
  assert.deepEqual(ev(app, 'order().slice()'), before.slice(1));
  assert.equal(ev(app, 'order().length'), 7);
  assert.equal(ev(app, 'status()'), 'deleted ' + before[0]);
  assert.equal(ev(app, 'openIndex'), -1);
});

ok('a tap on a closed action does not delete', () => {
  const app = launch();
  const before = ev(app, 'order().slice()');
  tap(app, ids(app, 'tap')[0]);
  assert.deepEqual(ev(app, 'order().slice()'), before);
});

ok('vertical pan leaves translateX alone and lets the List scroll', () => {
  const app = launch();
  const rows = ids(app, 'pan');
  const before = app.messages.filter(m => m[0] === 'attr' && m[1] === rows[0] && m[2] === TX).length;
  pan(app, rows[0], 0, 40);
  assert.equal(tx(app, rows[0]), 0, 'no horizontal offset from a vertical drag');
  assert.equal(app.messages.filter(m => m[0] === 'attr' && m[1] === rows[0] && m[2] === TX).length,
    before, 'no translateX write at all');
  release(app, rows[0], 0, 40, 32);
  assert.equal(anims(app).length, 0, 'no settle animation for a vertical pan');
});

ok('longpress does not start a slide (prelude suppresses pan after hold)', () => {
  const app = launch();
  const rows = ids(app, 'pan');
  app.gesture(rows[0], 0, 200, 200, 0);
  for (let t = 16; t <= 432; t += 16) app.gesture(rows[0], 1, 200, 200, t);
  app.gesture(rows[0], 1, 160, 200, 448);
  assert.equal(tx(app, rows[0]), 0, 'no translateX after longpress + horizontal move');
  app.gesture(rows[0], 2, 160, 200, 464);
  assert.equal(anims(app).length, 0, 'no panend settle after longpress');
});

ok('empty list and single row do not throw', () => {
  const app = launch();
  ev(app, 'order.set([])');
  resetList(app);
  assert.equal(ids(app, 'pan').length, 0);
  ev(app, "order.set(['Only one'])");
  vm.runInContext('__lume_tick()', app.ctx);
  const rows = ids(app, 'pan');
  assert.equal(rows.length, 1);
  pan(app, rows[0], -40, 0);
  assert.equal(tx(app, rows[0]), -40);
  release(app, rows[0], -40, 0, 32);
  app.advance(200);
  assert.equal(tx(app, rows[0]), 0);
});

console.log('ALL LIST_SWIPE CHECKS PASSED (' + n + ')');
