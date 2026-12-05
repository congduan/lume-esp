/* r317c: list_reorder example -- phone-style long-press drag reorder.
 * Contract: longpress owns the press, `hold` streams the finger, `holdend`
 * commits the drop. That is why pan/swipe never fire for this gesture. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { runApp } = require('./lib/prelude_runner');

const ROOT = path.resolve(__dirname, '..');
const src = fs.readFileSync(path.join(ROOT, 'examples/list_reorder/app.js'), 'utf8');
const app = runApp(src);
const ev = code => vm.runInContext(code, app.ctx);
const order = () => Array.from(ev('order()'));
let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('PASS ' + name); };

const order0 = order();

ok('starts with 8 rows', () => {
  assert.strictEqual(order0.length, 8);
  assert.strictEqual(order0[0], 'Sunrise run');
});

ok('move(from,to) reorders and is reversible', () => {
  ev('move(0, 2)');
  const a = order();
  assert.strictEqual(a[2], order0[0]);
  assert.strictEqual(a.length, 8);
  ev('move(2, 0)');
  assert.deepStrictEqual(order(), order0);
});

ok('long-press then drag 2 rows reorders on release', () => {
  /* Resolve row 0's node id here: a touch press enables the row's gesture
   * events natively, so __gestureHandlers is only meaningful once the press
   * has been dispatched. Lowest id with handlers is the topmost row. */
  /* Node 0 is the screen (it carries the global swipe-up-to-home handler);
   * the visible rows are the next ids up. Take the first NON-ZERO id. */
  const rowId = ev('(function(){var b=-1;for(var k in __gestureHandlers){var v=+k;if(v<=0)continue;if(b<0||v<b)b=v;}return b;})()');
  assert(rowId > 0, 'a rendered row registered gesture handlers');
  const ROW = 56;
  app.gesture(rowId, 0, 100, 200, 0);
  for (let t = 16; t <= 450; t += 16) app.gesture(rowId, 1, 100, 200, t);
  let t = 450;
  for (let dy = 10; dy <= 2 * ROW + 10; dy += 10) { t += 16; app.gesture(rowId, 1, 100, 200 + dy, t); }
  assert.strictEqual(ev('hover()'), 2, 'drop target is 2 rows down');
  assert.strictEqual(ev('dragging()'), 0, 'row 0 is lifted while dragging');
  app.gesture(rowId, 2, 100, 200 + 2 * ROW + 10, t + 16);
  const after = order();
  assert.strictEqual(after[2], order0[0], 'the dragged row landed at index 2');
  assert.strictEqual(after.length, 8, 'no rows lost');
});

ok('drag state is clean after release (no stuck DRAG row)', () => {
  assert.strictEqual(ev('dragIndex'), -1);
  assert.strictEqual(ev('dragging()'), -1);
  assert.strictEqual(ev('hover()'), -1);
});

ok('a plain short tap does NOT reorder', () => {
  const before = order();
  const rid = ev('(function(){var b=-1;for(var k in __gestureHandlers){var v=+k;if(v<=0)continue;if(b<0||v<b)b=v;}return b;})()');
  app.gesture(rid, 0, 100, 200, 1000);
  app.gesture(rid, 2, 101, 201, 1060);
  assert.deepStrictEqual(order(), before, 'order untouched by a tap');
});

console.log('ALL LIST_REORDER CHECKS PASSED (' + n + ')');
