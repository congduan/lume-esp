/* r325 host harness for shell.SwipeRow (phone-style swipe-to-action row).
 * Standalone CommonJS; reuses tests/lib/prelude_runner.js -- the same fake
 * native layer and gesture driver as tests/clickwheel.js and tests/list_swipe.js.
 *
 *   node tests/SwipeRow.js
 *
 * Native animations are emitted as `animate` messages on the host (no LVGL
 * ticker). This harness mirrors the bridge's end-of-animation attribute write
 * on a fake clock so a released row can be asserted at its final value.
 *
 * Logic only: touch feel, threshold comfort and CO5300 contrast need a board. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { runApp } = require('./lib/prelude_runner');

const shellSrc = fs.readFileSync('runtime/shell.js', 'utf8');
const ACTION_W = 96;
let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('PASS ' + name); };

/* Boot the shell + N rows, wiring a fake clock into lume.anim so the harness
 * can advance animations the way the bridge does (write final attr, fire the
 * completion callback). Returns row handles plus helpers. */
function boot(rows) {
  const app = runApp(shellSrc + '\n' + rows);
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
  /* Drag helper: DOWN, a sequence of MOVE frames, then UP. */
  app.drag = (id, pts, step = 30) => {
    pts.forEach((pt, i) => app.gesture(id, i ? 1 : 0, pt[0], pt[1], i * step));
    const last = pts[pts.length - 1];
    app.gesture(id, 2, last[0], last[1], pts.length * step);
  };
  /* DOWN + MOVE frames only, finger still down: asserts the live follow value
   * before any release animation can overwrite it. */
  app.move = (id, pts, step = 30) => {
    pts.forEach((pt, i) => app.gesture(id, i ? 1 : 0, pt[0], pt[1], i * step));
  };
  /* Release at the last point already reported by move()/drag geometry. */
  app.up = (id, x, y, t = 200) => app.gesture(id, 2, x, y, t);
  return app;
}

/* One 392px row with a single handler set; rows[0] is the SwipeRow api. */
const ONE = `globalThis.calls=[];
globalThis.r=lume.ui.shell.SwipeRow({width:392,height:56,actionLabel:'DELETE',
  onAction:function(){calls.push('act');}});
globalThis.rid=r.row; globalThis.cid=r.content; globalThis.aid=r.action;`;

ok('constructs with defaults and custom actionWidth', () => {
  const a = boot(`globalThis.r=lume.ui.shell.SwipeRow({width:392,height:56});
    globalThis.r2=lume.ui.shell.SwipeRow({width:300,height:48,actionWidth:120});`);
  assert.equal(typeof a.ctx.r.row, 'number');
  assert.equal(a.ctx.r.offset(), 0);
  assert.equal(a.ctx.r.isOpen(), false);
  assert.equal(a.ctx.r2.action !== undefined, true);
});

ok('content follows the finger and clamps at -actionWidth', () => {
  const a = boot(ONE);
  a.move(a.ctx.cid, [[200, 100], [160, 100]]);   /* dx = -40 */
  assert.equal(a.ctx.r.offset(), -40);
  const a2 = boot(ONE);
  a2.move(a2.ctx.cid, [[300, 100], [100, 100]]); /* dx = -200 -> clamp */
  assert.equal(a2.ctx.r.offset(), -ACTION_W);
});

ok('action opacity tracks travel 0 -> full', () => {
  const a = boot(ONE);
  const op = (app) => {
    const m = app.messages.filter(x => x[0] === 'attr' && x[1] === app.ctx.aid && x[2] === 15);
    return m.length ? m[m.length - 1][3] : null;
  };
  a.move(a.ctx.cid, [[300, 100], [252, 100]]);   /* half */
  assert.ok(Math.abs(op(a) - 127) <= 2, 'half travel opacity ~127, got ' + op(a));
  const b = boot(ONE);
  b.move(b.ctx.cid, [[400, 100], [200, 100]]);   /* full clamp */
  assert.equal(op(b), 255);
});

ok('release under the threshold springs back to 0', () => {
  const a = boot(ONE);
  a.drag(a.ctx.cid, [[300, 100], [270, 100]]);   /* dx = -30 < 48 */
  assert.equal(a.ctx.r.isOpen(), false);
  a.advance(200);
  assert.equal(a.ctx.r.offset(), 0);
});

ok('release past the threshold stays open at -actionWidth', () => {
  const a = boot(ONE);
  a.drag(a.ctx.cid, [[300, 100], [230, 100]]);   /* dx = -70 >= 48 */
  assert.equal(a.ctx.r.isOpen(), true);
  a.advance(200);
  assert.equal(a.ctx.r.offset(), -ACTION_W);
});

ok('only one row may be open: opening B closes A', () => {
  const a = boot(`
    globalThis.A=lume.ui.shell.SwipeRow({width:392,height:56});
    globalThis.B=lume.ui.shell.SwipeRow({width:392,height:56});`);
  a.drag(a.ctx.A.content, [[300, 100], [200, 100]]);
  a.advance(200);
  assert.equal(a.ctx.A.isOpen(), true);
  a.drag(a.ctx.B.content, [[300, 200], [200, 200]]);
  a.advance(200);
  assert.equal(a.ctx.B.isOpen(), true);
  assert.equal(a.ctx.A.isOpen(), false);
  assert.equal(a.ctx.A.offset(), 0);
});

ok('closeAll() closes every registered row', () => {
  const a = boot(`
    globalThis.A=lume.ui.shell.SwipeRow({width:392,height:56});
    globalThis.B=lume.ui.shell.SwipeRow({width:392,height:56});`);
  a.drag(a.ctx.A.content, [[300, 100], [200, 100]]);
  a.advance(200);
  a.drag(a.ctx.B.content, [[300, 200], [200, 200]]);
  a.advance(200);
  vm.runInContext('lume.ui.shell.SwipeRow.closeAll()', a.ctx);
  a.advance(200);
  assert.equal(a.ctx.A.offset(), 0);
  assert.equal(a.ctx.B.offset(), 0);
});

ok('dispose() stops pan and leaves the closeAll group', () => {
  const a = boot(`
    globalThis.A=lume.ui.shell.SwipeRow({width:392,height:56});
    globalThis.B=lume.ui.shell.SwipeRow({width:392,height:56});`);
  a.drag(a.ctx.B.content, [[300, 200], [200, 200]]);
  a.advance(200);
  assert.equal(a.ctx.B.isOpen(), true);
  const bid = a.ctx.B.content;
  a.ctx.B.dispose();
  a.drag(bid, [[300, 100], [200, 100]]);   /* handlers unbound */
  assert.equal(a.ctx.B.offset(), -ACTION_W, 'disposed row must not react');
  vm.runInContext('lume.ui.shell.SwipeRow.closeAll()', a.ctx);
  a.advance(200);
  assert.equal(a.ctx.B.offset(), -ACTION_W, 'closeAll must not reach a disposed row');
  const removed = a.messages.filter(x => x[0] === 'remove').map(x => x[1]);
  assert.ok(removed.includes(a.ctx.B.row), 'dispose must remove the root node');
});

ok('tapping the action fires onAction once and closes the row', () => {
  const a = boot(ONE);
  a.drag(a.ctx.cid, [[300, 100], [200, 100]]);
  a.advance(200);
  a.gesture(a.ctx.aid, 0, 400, 100, 0);
  a.gesture(a.ctx.aid, 2, 400, 100, 40);
  assert.deepEqual([...a.ctx.calls], ['act']);
  a.advance(200);
  assert.equal(a.ctx.r.offset(), 0);
  /* a second tap while closed does nothing */
  a.gesture(a.ctx.aid, 0, 400, 100, 0);
  a.gesture(a.ctx.aid, 2, 400, 100, 40);
  assert.deepEqual([...a.ctx.calls], ['act']);
});

ok('vertical pan never writes translateX', () => {
  const a = boot(ONE);
  a.drag(a.ctx.cid, [[200, 100], [200, 160]]);   /* dy = +60, dx = 0 */
  assert.equal(a.ctx.r.offset(), 0);
  const tx = a.messages.filter(x => x[0] === 'attr' && x[1] === a.ctx.cid && x[2] === 49);
  assert.ok(tx.every(m => m[3] === 0), 'no non-zero translateX on a vertical pan');
});

ok('a press that starts vertical then turns horizontal is taken over', () => {
  /* pan only starts once the total displacement passes panMinPx (12) -- the 3rd
   * frame is the first one that reports pan, and it carries the DOWN-relative
   * dx of -40, which the row takes over. Release is a 4th frame, otherwise the
   * 3rd frame would double as MOVE and UP and no panend would be emitted. */
  const a = boot(ONE);
  a.drag(a.ctx.cid, [[200, 100], [200, 140], [160, 140], [160, 140]]);
  assert.equal(a.ctx.r.offset(), 0, 'under threshold: spring back to 0');
  const a2 = boot(ONE);
  a2.move(a2.ctx.cid, [[200, 100], [200, 140], [160, 140]]);
  assert.equal(a2.ctx.r.offset(), -40, 'horizontal takeover must slide, got ' + a2.ctx.r.offset());
});

ok('stationary long-press does not slide and does not fire onAction', () => {
  const a = boot(ONE);
  a.gesture(a.ctx.cid, 0, 200, 100, 0);
  for (let t = 50; t <= 700; t += 50) a.gesture(a.ctx.cid, 1, 201, 100, t);
  a.gesture(a.ctx.cid, 2, 201, 100, 750);
  assert.equal(a.ctx.r.offset(), 0);
  assert.deepEqual([...a.ctx.calls], []);
});

ok('empty options and missing onAction do not throw', () => {
  const a = boot('globalThis.r=lume.ui.shell.SwipeRow();');
  assert.equal(typeof a.ctx.r.row, 'number');
  a.drag(a.ctx.cid || a.ctx.r.content, [[300, 100], [200, 100]]);
  a.advance(200);
  assert.equal(a.ctx.r.isOpen(), true);
  a.gesture(a.ctx.r.action, 0, 400, 100, 0);
  a.gesture(a.ctx.r.action, 2, 400, 100, 40);   /* no onAction: must not throw */
  a.advance(200);
  assert.equal(a.ctx.r.offset(), 0);
});

ok('invalid actionWidth / actionLabel are rejected', () => {
  assert.throws(() => boot("lume.ui.shell.SwipeRow({width:392,actionWidth:0});"), /actionWidth/);
  assert.throws(() => boot("lume.ui.shell.SwipeRow({width:392,actionWidth:999});"), /actionWidth/);
  assert.throws(() => boot("lume.ui.shell.SwipeRow({actionLabel:''});"), /actionLabel/);
  assert.throws(() => boot("lume.ui.shell.SwipeRow({onAction:'x'});"), /onAction/);
});

console.log('PASS ' + n + ' SwipeRow cases');
