/* r323 host harness: lock the Canvas.onDraw dirty-rect contract at the only
 * host-observable link (JS -> native INVALIDATE message stream). The C side of
 * the same chain (canvas_dirty -> frame_bands -> lume_render_execute_clipped*
 * clip + flush window) is locked in tests/r323_canvas_dirty_clip.c.
 *
 * Standalone CommonJS script (not node --test), same pattern as tests/particles.js. */
const assert = require('node:assert/strict');
const { runApp } = require('./lib/prelude_runner');

const app = `
var r323mode = signal(0);
Canvas({
  width: 480, height: 480,
  onDraw: function (ctx) {
    ctx.fillColor('#102030');
    if (r323mode() === 1) return { x: 10, y: 20, w: 30, h: 40 };
    if (r323mode() === 2) return [
      { x: 10, y: 20, w: 30, h: 40 },
      { x: 200, y: 210, w: 25, h: 35 }
    ];
    if (r323mode() === 3) return [];
    if (r323mode() === 4) return undefined;
    if (r323mode() === 5) return { x: -4, y: 20, w: 30, h: 40 };
    ctx.fillRect(0, 0, 480, 480);
    return undefined;
  }
});
`;
const ui = runApp(app);
const canvasId = ui.messages.find(m => m[0] === 'create' && m[2] === 3)[1];
const invals = () => ui.messages.filter(m => m[0] === 'invalidate');
const since = n => ui.messages.slice(n).filter(m => m[0] === 'invalidate').map(m => m.slice(1));
const mark = () => ui.messages.length;

/* 0. Creation: undefined -> exactly one full-canvas invalidate (arity 2). */
assert.deepEqual(invals(), [['invalidate', canvasId]]);
console.log('PASS creation: undefined -> full-canvas invalidate (no rect args)');

/* 1. One local rect -> one clipped invalidate, never a full-canvas one. */
let n = mark();
ui.ctx.r323mode.set(1);
assert.deepEqual(since(n), [[canvasId, 10, 20, 30, 40]]);
console.log('PASS 1 rect -> exactly one clipped INVALIDATE (10,20,30,40)');

/* 2. Two disjoint rects -> both posted, neither merged into a full bbox. */
n = mark();
ui.ctx.r323mode.set(2);
assert.deepEqual(since(n), [[canvasId, 10, 20, 30, 40], [canvasId, 200, 210, 25, 35]]);
console.log('PASS 2 disjoint rects -> two clipped INVALIDATEs, no full bbox');

/* 3. Empty array is outside the documented 1..8 contract: the prelude throws
 *    before emitting any INVALIDATE, so there is zero clear / zero raster work
 *    and no accidental full-canvas repaint. */
n = mark();
assert.throws(() => ui.ctx.r323mode.set(3), /expected 1\.\.8 dirty rects/);
assert.deepEqual(since(n), []);
console.log('PASS [] -> rejected before any INVALIDATE (zero clear, zero raster, no full repaint)');

/* 4. undefined -> full-canvas invalidate (existing behaviour preserved). */
n = mark();
ui.ctx.r323mode.set(4);
assert.deepEqual(since(n), [[canvasId]]);
console.log('PASS undefined -> full-canvas INVALIDATE (regression locked)');

/* 5. Out-of-range rect is rejected at the same 0..w/0..h clamp as draw ops. */
n = mark();
assert.throws(() => ui.ctx.r323mode.set(5), /canvas coordinate out of range/);
assert.deepEqual(since(n), []);
console.log('PASS negative rect rejected before INVALIDATE (same clamp as canvas draws)');

console.log('ALL R323 CANVAS DIRTY-CLIP CASES PASSED');
