/** List reorder: long-press a row to lift it, drag to move, release to drop.
 *  Mirrors the phone model (iOS UICollectionView / Android
 *  ItemTouchHelper.SimpleCallback drag): the long-press recogniser OWNS the
 *  press, so the list must not also scroll or swipe -- that arbitration lives
 *  in the prelude (r317b), the app only has to react to `longpress`.
 *
 *  The row being dragged follows the finger through `translateY`, not `y`:
 *  translate is layout-independent, so it does not fight List's ATTR_Y
 *  ownership and does not re-lay-out the row. Gesture callbacks here are
 *  subscribed per row node (lume.gesture.on(row, ...)), the same pattern the
 *  gestures example uses, so no hit-test API is needed. */
lume.theme.set({ colors: {
  primary: '#0B0F14', surface: '#161B22', accent: '#2F81F7', text: '#E6EDF3'
}, radius: 12 });

/* r233: square-screen margin is 44px ([44,436], 392px content width). */
var SAFE = 44;
var CONTENT_W = 392;
var ROW_H = 56;
var LIST_Y = 112;
var LIST_H = 324;

var order = signal(['Sunrise run', 'Team sync', 'Write notes', 'Grocery list',
                    'Call the vet', 'Read a chapter', 'Fix the lamp', 'Evening walk']);
var dragging = signal(-1);      /* index being dragged, -1 = idle */
var hover = signal(-1);         /* index the dragged row would drop into */
var status = signal('long-press a row to move it');

/* Live drag bookkeeping (plain vars: only read from gesture callbacks). */
var dragIndex = -1;
var dragStartPx = 0;
var dragNode = 0;

function move(from, to) {
  if (from === to || from < 0 || to < 0) return;
  var next = order().slice();
  var item = next.splice(from, 1)[0];
  next.splice(to, 0, item);
  order.set(next);
  status.set('moved "' + item + '" to ' + (to + 1));
}

/* full-bleed backdrop */
View({ style: { x: 0, y: 0, width: 480, height: 480, background: 'primary',
  borderWidth: 0, borderRadius: 0 } });

/* header: 56px tall so every tap target is >= 48px. */
View({ style: { x: SAFE, y: SAFE, width: CONTENT_W, height: 56, background: '#11161D',
  borderRadius: 10, display: 'flex', flexDirection: 'row',
  justifyContent: 'space-between', alignItems: 'center',
  paddingLeft: 10, paddingRight: 10, scroll: 'none' } }, [
  Button({ title: '< HOME', style: { width: 88, height: 48, borderRadius: 8 },
    onPress: function () { lume.apps.home(); } }),
  Text({ text: function () { return status(); }, style: {} })
]);

function beginDrag(index, nodeId, panDy) {
  if (index < 0 || index >= order().length) return;
  dragIndex = index;
  dragNode = nodeId;
  dragStartPx = panDy | 0;
  dragging.set(index);
  hover.set(index);
  status.set('release to drop');
}

/* r317c: after a longpress the press belongs to the drag, but the prelude no
 * longer emits pan/panstart (phone arbitration). The app therefore tracks the
 * finger through the 'longpress' stream itself when the prelude provides one;
 * otherwise it derives the offset from the press origin, which is what the
 * longpress event carries (dx/dy are measured from DOWN). */
function updateDragFromLongpress(e) {
  if (dragIndex < 0) return;
  var dy = (e.dy | 0) - dragStartPx;
  if (!dragNode) return;
  lume.setAttr(dragNode, ATTR_TRANSLATE_Y, dy);
  var to = dragIndex + Math.round(dy / ROW_H);
  if (to < 0) to = 0;
  if (to > order().length - 1) to = order().length - 1;
  if (to !== hover()) hover.set(to);
}

function updateDrag(panDy) {
  if (dragIndex < 0 || !dragNode) return;
  var dy = (panDy | 0) - dragStartPx;
  /* translate is layout-independent: the row follows the finger 1:1 without
   * touching the List's row layout. */
  lume.setAttr(dragNode, ATTR_TRANSLATE_Y, dy);
  var to = dragIndex + Math.round(dy / ROW_H);
  if (to < 0) to = 0;
  if (to > order().length - 1) to = order().length - 1;
  if (to !== hover()) hover.set(to);
}

function endDrag() {
  if (dragIndex < 0) return;
  var from = dragIndex, to = hover();
  if (dragNode) lume.setAttr(dragNode, ATTR_TRANSLATE_Y, 0);
  dragIndex = -1; dragNode = 0; dragStartPx = 0;
  dragging.set(-1); hover.set(-1);
  if (to >= 0 && to !== from) move(from, to);
  else status.set('long-press a row to move it');
}

List({ style: { x: SAFE, y: LIST_Y, width: CONTENT_W, height: LIST_H,
  background: 'surface', borderRadius: 10, scrollbar: 'auto' },
  items: order, itemHeight: ROW_H, overscan: 2,
  renderItem: function (item, index) {
    var row = View({
      style: { display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 10,
        width: '100%', height: ROW_H, paddingLeft: 12, paddingRight: 12, borderRadius: 8,
        scroll: 'none',
        /* The lifted row stays visible and slightly faded while it moves. */
        opacity: function () { return dragging() === index ? 0.85 : 1; },
        background: function () {
          if (dragging() === index) return '#24405F';
          if (hover() === index) return '#1B2A3A';
          return '#101828';
        } } }, [
      Text({ text: String(index + 1) + '.', style: {} }),
      Text({ text: item, style: {} }),
      Text({ text: function () { return dragging() === index ? 'DRAG' : ''; }, style: {} }),
    ]);
    /* Per-row subscriptions: the row is removed/re-created by the List window,
     * and lume.gesture drops a node's handlers when the node is disposed, so
     * re-rendering cannot leak callbacks. */
    /* longpress arms the drag; `hold` then streams the finger (phone
     * arbitration suppresses pan/swipe for this press). A press that starts as
     * a drag still works through panstart/pan/panend. */
    lume.gesture.on(row, 'longpress', function (e) { beginDrag(index, row, e.dy || 0); });
    lume.gesture.on(row, 'hold', function (e) { if (dragIndex === index) updateDragFromLongpress(e); });
    lume.gesture.on(row, 'holdend', function () { if (dragIndex === index) endDrag(); });
    lume.gesture.on(row, 'panstart', function (e) { if (dragIndex < 0) beginDrag(index, row, e.dy || 0); });
    lume.gesture.on(row, 'pan', function (e) { if (dragIndex === index) updateDrag(e.dy || 0); });
    lume.gesture.on(row, 'panend', function () { if (dragIndex === index) endDrag(); });
    return row;
  } });

lume.app.onBack(function () { return true; });
