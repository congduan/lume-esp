/** Inbox Swipe (r387 wrist-native redesign): one message per screen.
 *
 *  Replaces the r326 phone-style shell.SwipeRow inside a virtualised List
 *  (8 rows of 84px, small 12/14px text, scroll-vs-swipe arbitration) with the
 *  same wrist pattern as contacts_card / app_manager / contacts_list / files:
 *  one big card, graphical page dots, swipe paging, and three 72px buttons in
 *  the thumb zone. The original 8-message sample is kept verbatim; swipe to
 *  archive becomes a big ARCHIVE button with r206 two-stage confirmation.
 *  Only the embedded prelude API is used (no shell import).
 *
 *  Layout (WEARABLE-UI-SPEC aligned):
 *   - Sliding window of <=9 page dots (pure indicator, not a button) at top.
 *   - Hero card: title (28) + summary (20, single line, dots-truncated) +
 *     status/position line (20).
 *   - Bottom thumb zone: PREV / ARCHIVE / NEXT, each 72px tall.
 *   - Swipe left/right pages between messages and wraps at both ends.
 *  Font tiers [20, 28]; every literal padding is 0 or on the 8px grid;
 *  ASCII-only copy; adapts to 466 round / 480 square via __lumeScreen.
 */
var __SW = (typeof __lumeScreen !== 'undefined' && __lumeScreen && __lumeScreen.w > 0) ? __lumeScreen.w : 480;
var __SH = (typeof __lumeScreen !== 'undefined' && __lumeScreen && __lumeScreen.h > 0) ? __lumeScreen.h : 480;
var __ROUND = (typeof __lumeScreen === 'object' && __lumeScreen && __lumeScreen.shape === 'round') ||
  (__SW === 466 && __SH === 466);
var PAD = __ROUND ? Math.round((__SW - __SW / Math.SQRT2) / 2) : 44;
var CW = __SW - PAD * 2;
var CARD_H = __ROUND ? 208 : 264;
var BTN_W = Math.floor((CW - 16) / 3);
var MAX_DOTS = 9;

/* r326 palette kept for identity, registered as tokens for card contrast. */
lume.theme.set({
  colors: {
    bg: '#0B0F14', primary: '#0B0F14', surface: '#161B22', surfaceAlt: '#222B36',
    text: '#E6EDF3', textDim: '#9EB3C6', accent: '#2F81F7', danger: '#B4232F'
  },
  radius: 12
});

/* Original r326 sample, kept verbatim. */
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
var idx = signal(0);
var archivedCount = signal(0);
var status = signal('');
var pendingArchive = signal('');

function cur() { return items()[idx()]; }
function titleText() { var m = cur(); return m ? m.title : ''; }
function summaryText() { var m = cur(); return m ? m.summary : ''; }

function goto(d) {
  var n = items().length;
  if (n === 0) return;
  var next = idx() + d;
  if (next < 0) next = n - 1;
  if (next >= n) next = 0;
  idx.set(next);
  status.set('');
  pendingArchive.set('');
}

/* The dot window follows the cursor; off-window dots fade out. */
function dotStart() {
  var maxStart = Math.max(0, items().length - MAX_DOTS);
  return Math.max(0, Math.min(idx() - 4, maxStart));
}

function statusText() {
  var n = items().length;
  var pos = n ? (idx() + 1) + ' / ' + n + '  ARCHIVED=' + archivedCount()
              : 'ARCHIVED=' + archivedCount();
  var s = status();
  return s ? s + '  ' + pos : pos;
}

/* Two-stage ARCHIVE (r206 semantics): first press arms, second removes.
 * After removal the next message slides into the same index; removing the
 * last one wraps to the first (or shows the empty state). */
function archive() {
  var msg = cur();
  if (!msg) return;
  if (pendingArchive() === msg.id) {
    var list = items();
    var next = [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].id !== msg.id) next.push(list[i]);
    }
    items.set(next);
    archivedCount.set(archivedCount() + 1);
    status.set('archived ' + msg.title);
    pendingArchive.set('');
    if (idx() >= next.length) idx.set(0);
    return;
  }
  pendingArchive.set(msg.id);
  status.set('press ARCHIVE again to archive ' + msg.title);
}

/* One factory per dot so each closure keeps its own window slot. */
function makeDot(i) {
  return View({
    style: {
      width: 8, height: 8, borderRadius: 4, padding: 0, scroll: 'none',
      opacity: function () { return dotStart() + i < items().length ? 1 : 0; },
      background: function () { return dotStart() + i === idx() ? 'accent' : 'surfaceAlt'; }
    }
  });
}

/* Centered empty state, shown once every message has been archived. */
var emptyText = Text({
  text: 'Inbox empty',
  visible: false,
  style: {
    width: CW, height: 28, fontSize: 28, color: 'textDim',
    textAlign: 'center', borderRadius: 0, scroll: 'none'
  }
});

var root = View({
  style: {
    width: '100%', height: '100%', background: 'bg', scroll: 'none',
    padding: PAD, display: 'flex', flexDirection: 'column',
    justifyContent: 'space-between', alignItems: 'center'
  }
}, [
  /* graphical page status: sliding window, one active dot */
  View({
    style: {
      width: CW, height: 24, display: 'flex', flexDirection: 'row',
      justifyContent: 'center', alignItems: 'center', gap: 8, padding: 0
    }
  }, (function () {
    var dots = [];
    for (var i = 0; i < MAX_DOTS; i++) dots.push(makeDot(i));
    return dots;
  })()),

  /* hero card: one message */
  View({
    style: {
      width: CW, height: CARD_H, background: 'surface', borderRadius: 12,
      padding: 0, scroll: 'none', display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center', gap: 8
    }
  }, [
    Text({
      text: titleText,
      style: {
        width: CW - 48, height: 40, fontSize: 28, color: 'text',
        textAlign: 'center', longMode: 'dots', borderRadius: 0
      }
    }),
    Text({
      text: summaryText,
      style: {
        width: CW - 48, height: 28, fontSize: 20, color: 'textDim',
        textAlign: 'center', longMode: 'dots', borderRadius: 0
      }
    }),
    Text({
      text: statusText,
      style: {
        width: CW - 48, height: 28, fontSize: 20, color: 'accent',
        textAlign: 'center', longMode: 'dots', borderRadius: 0
      }
    })
  ]),

  /* centered empty state (shown once every message has been archived) */
  emptyText,

  /* thumb zone: three big actions */
  View({
    style: {
      width: CW, height: 72, display: 'flex', flexDirection: 'row',
      justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: 0
    }
  }, [
    Button({
      title: 'PREV',
      onPress: function () { goto(-1); },
      style: { width: BTN_W, height: 72, borderRadius: 12, background: 'surfaceAlt', fontSize: 20 }
    }),
    Button({
      title: 'ARCHIVE',
      onPress: archive,
      style: { width: BTN_W, height: 72, borderRadius: 12, background: 'danger', fontSize: 20 }
    }),
    Button({
      title: 'NEXT',
      onPress: function () { goto(1); },
      style: { width: BTN_W, height: 72, borderRadius: 12, background: 'surfaceAlt', fontSize: 20 }
    })
  ])
]);

effect(function () {
  lume.setAttr(emptyText, ATTR_VISIBLE, items().length === 0 ? 1 : 0);
});

lume.gesture.on(root, 'swipe', function (e) {
  if (e.dir === 1 || e.dir === 'right') goto(-1);
  else goto(1);
});

globalThis.inboxSwipe = {
  items: items, idx: idx, status: status, archivedCount: archivedCount,
  pendingArchive: pendingArchive, root: root,
  emptyText: emptyText, cur: cur, goto: goto, dotStart: dotStart,
  archive: archive, statusText: statusText
};
lume.app.onBack(function () { return true; });
