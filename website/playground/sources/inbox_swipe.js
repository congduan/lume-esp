/** r326: Inbox Swipe -- shell.SwipeRow inside a real scrollable List.
 *  Component-in-context reference app: 8 messages in a vertical virtualised
 *  List (itemHeight 84, viewport 324 -> 672px scrollable content), each row
 *  rendered with lume.ui.shell.SwipeRow.
 *
 *  Arbitration and lifecycle notes (verified against prelude.js & bridge):
 *    - SwipeRow invokes onAction() with no arguments (runtime/shell.js:310);
 *      each row captures msg.id in a closure.
 *    - One-open-row exclusivity is owned by SwipeRow's module registry
 *      (runtime/shell.js:202-208, 300); this app keeps no openIndex.
 *    - Row wrappers do not set scroll:'none', so LVGL's vertical scroll chain
 *      walks through to List (lume_ui_bridge.c:1360-1378, 1442-1448).
 *    - List scroll closes any open SwipeRow by chaining __scrollHandlers[list]
 *      (prelude.js:1424, 1819-1821) plus a fallback pan listener on list.
 *    - Touch feel, threshold comfort and display contrast need a real board. */
import '../../runtime/shell.js';

lume.theme.set({ colors: {
  primary: '#0B0F14', surface: '#161B22', accent: '#2F81F7', text: '#E6EDF3'
}, radius: 12 });

/* Square-screen safe margin: 44px ([44, 436], 392px content width). */
var SAFE = 0;
var CONTENT_W = 392;
var ROW_H = 84;
var CARD_H = 78;
var LIST_Y = 68;
var LIST_H = 324;
var ACTION_W = 96;

var DEFAULT_MESSAGES = [
  { id: 'm1', title: 'Build green', summary: 'CI pipeline passed on main' },
  { id: 'm2', title: 'Board shipment', summary: 'Tracking updated for Friday' },
  { id: 'm3', title: 'Design review', summary: 'Notes from Tuesday sync' },
  { id: 'm4', title: 'Battery log', summary: 'Sleep draw check ready' },
  { id: 'm5', title: 'Lunch plan', summary: 'Meet at 12:30 downstairs' },
  { id: 'm6', title: 'Firmware tag', summary: 'Draft release checklist' },
  { id: 'm7', title: 'Sensor drift', summary: 'IMU offset report attached' },
  { id: 'm8', title: 'Weekend hike', summary: 'Trail map and start time' }
];

var initial = Array.isArray(globalThis.__INBOX_INITIAL)
  ? globalThis.__INBOX_INITIAL.slice()
  : DEFAULT_MESSAGES.slice();

var items = signal(initial);
var status = signal(initial.length ? 'swipe left to archive' : 'Inbox empty');

/* Track mounted SwipeRow handles so archive can dispose stale rows before
 * List rebuilds (runtime/shell.js:33 does not auto-call cleanups on remove). */
var renderedRows = [];
var rowsById = {};
var rowByNode = {};

function disposeRows() {
  for (var k in rowByNode) {
    if (Object.prototype.hasOwnProperty.call(rowByNode, k)) {
      rowByNode[k].dispose();
    }
  }
  renderedRows = [];
  rowsById = {};
  rowByNode = {};
}

function archiveById(id) {
  var list = items();
  var found = null;
  var next = [];
  for (var i = 0; i < list.length; i++) {
    if (list[i].id === id && !found) found = list[i];
    else next.push(list[i]);
  }
  if (!found) return;
  disposeRows();
  status.set('archived ' + found.title);
  items.set(next);
}

/* Safe-area frame + inner content canvas */
var frame = View({ style: { width: '100%', height: '100%', background: 'primary',
  display: 'flex', flexDirection: 'column', padding: 44, gap: 0,
  borderWidth: 0, borderRadius: 0, scroll: 'none' } });
var root = View({ parent: frame, style: { width: '100%', height: '100%', background: 'primary',
  padding: 0, gap: 0, borderWidth: 0, borderRadius: 0, scroll: 'none' } });

/* Header bar: 56px tall, >= 48px home target, live count + status readout. */
View({ parent: root, style: { x: SAFE, y: SAFE, width: CONTENT_W, height: 56, background: '#11161D',
  borderRadius: 10, display: 'flex', flexDirection: 'row',
  justifyContent: 'space-between', alignItems: 'center',
  paddingLeft: 10, paddingRight: 10, gap: 10, scroll: 'none' } }, [
  Button({ title: '< HOME', style: { width: 88, height: 48, borderRadius: 8 },
    onPress: function () { lume.apps.home(); } }),
  View({ style: { width: CONTENT_W - 118, height: 48, padding: 0, gap: 2,
    display: 'flex', flexDirection: 'column', justifyContent: 'center',
    alignItems: 'end', scroll: 'none' } }, [
    Text({ text: function () { return 'INBOX (' + items().length + ')'; },
      style: { fontSize: 18, color: '#E6EDF3', scroll: 'none' } }),
    Text({ text: function () { return status(); },
      style: { fontSize: 12, color: '#9EB3C6', scroll: 'none' } })
  ])
]);

var listId = List({
  parent: root,
  style: { x: SAFE, y: LIST_Y, width: CONTENT_W, height: LIST_H,
    background: 'surface', borderRadius: 10, scrollbar: 'auto' },
  items: items,
  itemHeight: ROW_H,
  overscan: 4,
  renderItem: function (msg) {
    /* Do not set scroll:'none' on rowContainer so vertical drags walk up to
     * List's vertical scroll chain without interference. */
    var rowContainer = View({ style: { width: CONTENT_W, height: ROW_H,
      padding: 0, gap: 0 } });
    var body = View({ style: {
      width: CONTENT_W - 24, height: CARD_H - 12,
      display: 'flex', flexDirection: 'column', justifyContent: 'center',
      padding: 0, gap: 4
    } }, [
      Text({ text: msg.title, style: { fontSize: 14, color: '#E6EDF3' } }),
      Text({ text: msg.summary, style: { fontSize: 12, color: '#9EB3C6' } })
    ]);
    var sw = lume.ui.shell.SwipeRow({
      parent: rowContainer,
      width: CONTENT_W,
      height: CARD_H,
      actionWidth: ACTION_W,
      actionLabel: 'ARCHIVE',
      actionBackground: '#B4232F',
      background: '#101828',
      content: body,
      onAction: function () {
        archiveById(msg.id);
      }
    });
    renderedRows.push(sw);
    rowsById[msg.id] = sw;
    rowByNode[rowContainer] = sw;
    return rowContainer;
  }
});

/* Close any open SwipeRow as soon as List begins scrolling:
 * 1. Chain prelude's real LVGL scroll dispatch (__scrollHandlers[listId],
 *    installed by List at prelude.js:1424 and invoked by __lume_dispatchScroll
 *    at prelude.js:1819-1821). LVGL latches vertical scroll at 10px before
 *    panMinPx (12px), so scroll events are the authoritative signal on device.
 * 2. Keep a pan listener on listId as a secondary guard for direct pan events. */
if (typeof __scrollHandlers === 'object' && typeof __scrollHandlers[listId] === 'function') {
  var listScroll = __scrollHandlers[listId];
  __scrollHandlers[listId] = function (offset) {
    lume.ui.shell.SwipeRow.closeAll();
    listScroll(offset);
  };
}
lume.gesture.on(listId, 'pan', function () {
  lume.ui.shell.SwipeRow.closeAll();
});

/* Centered empty state shown once every message has been archived. */
var emptyText = Text({
  text: function () { return items().length === 0 ? 'Inbox empty' : ''; },
  visible: false,
  style: {
    x: SAFE, y: LIST_Y + Math.floor((LIST_H - 28) / 2),
    width: CONTENT_W, height: 28,
    fontSize: 18, color: '#9EB3C6', textAlign: 'center', scroll: 'none'
  }
});
effect(function () {
  lume.setAttr(emptyText, ATTR_VISIBLE, items().length === 0 ? 1 : 0);
});

globalThis.inboxSwipe = {
  items: items,
  status: status,
  listId: listId,
  emptyText: emptyText,
  rows: function () { return renderedRows.slice(); },
  rowById: function (id) { return rowsById[id] || null; },
  archiveById: archiveById
};

lume.app.onBack(function () { return true; });
