/** Contacts List (r385 wrist-native redesign): one contact per screen.
 *
 *  Replaces the grouped/sticky-header long list with the same wrist pattern as
 *  app_manager and contacts_card: one big card, graphical page dots, swipe
 *  paging, and three 72px buttons in the thumb zone. The original 22-contact
 *  sample is kept verbatim (name + phone) with its section attached as a group
 *  tag, so no information is invented and nothing external is loaded. Only the
 *  embedded prelude API is used (no shell import), like both reference apps.
 *
 *  Layout (WEARABLE-UI-SPEC aligned):
 *   - Sliding window of <=9 page dots (one active) at the top.
 *   - Hero card: initial disc (88/64) + name (28) + phone/group/count/hint (20).
 *   - Bottom thumb zone: PREV / CALL / NEXT, each 72px tall.
 *   - Swipe left/right pages between contacts and wraps at both ends.
 *  Font tiers [20, 28, 44]; every literal padding is 0 or on the 8px grid;
 *  ASCII-only copy; adapts to 466 round / 480 square via __lumeScreen.
 */
var __SW = (typeof __lumeScreen !== 'undefined' && __lumeScreen && __lumeScreen.w > 0) ? __lumeScreen.w : 480;
var __SH = (typeof __lumeScreen !== 'undefined' && __lumeScreen && __lumeScreen.h > 0) ? __lumeScreen.h : 480;
var __ROUND = (typeof __lumeScreen === 'object' && __lumeScreen && __lumeScreen.shape === 'round') ||
  (__SW === 466 && __SH === 466);
// Content square: round uses inscribed safe box, square uses ~44px margin.
var PAD = __ROUND ? Math.round((__SW - __SW / Math.SQRT2) / 2) : 44;
var CW = __SW - PAD * 2;
var AV = __ROUND ? 64 : 88;
var CARD_H = __ROUND ? 208 : 264;
var BTN_W = Math.floor((CW - 16) / 3);
var MAX_DOTS = 9;

lume.theme.set({
  colors: {
    bg: '#07111D', primary: '#07111D', surface: '#132435', surfaceAlt: '#1C3449',
    text: '#F2F7FB', textDim: '#9EB3C6', accent: '#40D8B0', danger: '#FF6B79', success: '#40D8B0'
  },
  radius: 12
});

/* Original contacts_list sample, flattened; section kept as a group tag. */
var PEOPLE = [
  { name: 'Alice Chen', phone: '555-0101', group: 'A-F' },
  { name: 'Ben Davis', phone: '555-0104', group: 'A-F' },
  { name: 'Clara Evans', phone: '555-0109', group: 'A-F' },
  { name: 'David Frost', phone: '555-0112', group: 'A-F' },
  { name: 'Emma Grant', phone: '555-0118', group: 'A-F' },
  { name: 'Frank Hayes', phone: '555-0123', group: 'A-F' },
  { name: 'Aaron Bell', phone: '555-0127', group: 'A-F' },
  { name: 'Chloe Diaz', phone: '555-0131', group: 'A-F' },
  { name: 'Grace Hill', phone: '555-0202', group: 'G-M' },
  { name: 'Henry Ives', phone: '555-0208', group: 'G-M' },
  { name: 'Iris Jones', phone: '555-0214', group: 'G-M' },
  { name: 'Jack Klein', phone: '555-0219', group: 'G-M' },
  { name: 'Kate Lewis', phone: '555-0225', group: 'G-M' },
  { name: 'Leo Moore', phone: '555-0230', group: 'G-M' },
  { name: 'Maya Nash', phone: '555-0236', group: 'G-M' },
  { name: 'Noah Owen', phone: '555-0303', group: 'N-Z' },
  { name: 'Olivia Park', phone: '555-0307', group: 'N-Z' },
  { name: 'Paul Quinn', phone: '555-0315', group: 'N-Z' },
  { name: 'Quinn Reed', phone: '555-0321', group: 'N-Z' },
  { name: 'Rose Shaw', phone: '555-0328', group: 'N-Z' },
  { name: 'Sam Tate', phone: '555-0334', group: 'N-Z' },
  { name: 'Uma Vance', phone: '555-0340', group: 'N-Z' }
];

var idx = signal(0);
var lastCall = signal('');

function cur() { return PEOPLE[idx()]; }

function goto(d) {
  var n = idx() + d;
  if (n < 0) n = PEOPLE.length - 1;
  if (n >= PEOPLE.length) n = 0;
  idx.set(n);
  lastCall.set('');
}

/* The dot window follows the cursor; off-window dots fade out. */
function dotStart() {
  var maxStart = Math.max(0, PEOPLE.length - MAX_DOTS);
  return Math.max(0, Math.min(idx() - 4, maxStart));
}

function call() {
  lastCall.set('calling ' + cur().phone);
}

/* One factory per dot so each closure keeps its own index. */
function makeDot(i) {
  return View({
    style: {
      width: 8, height: 8, borderRadius: 4, padding: 0, scroll: 'none',
      opacity: function () { return dotStart() + i < PEOPLE.length ? 1 : 0; },
      background: function () { return dotStart() + i === idx() ? 'accent' : 'surfaceAlt'; }
    }
  });
}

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

  /* hero card: one contact */
  View({
    style: {
      width: CW, height: CARD_H, background: 'surface', borderRadius: 12,
      padding: 0, scroll: 'none', display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center', gap: 8
    }
  }, [
    View({
      style: {
        width: AV, height: AV, borderRadius: AV / 2, background: 'accent',
        padding: 0, scroll: 'none', display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center'
      }
    }, [
      Text({
        text: function () { return cur().name.charAt(0).toUpperCase(); },
        style: { fontSize: 44, color: 'bg', borderRadius: 0 }
      })
    ]),
    Text({
      text: function () { return cur().name; },
      style: {
        width: CW - 48, height: 40, fontSize: 28, color: 'text',
        textAlign: 'center', longMode: 'dots', borderRadius: 0
      }
    }),
    Text({
      text: function () { return cur().phone; },
      style: {
        width: CW - 48, height: 28, fontSize: 20, color: 'textDim',
        textAlign: 'center', longMode: 'dots', borderRadius: 0
      }
    }),
    Text({
      text: function () { return 'GROUP ' + cur().group + '  ' + (idx() + 1) + '/' + PEOPLE.length; },
      style: {
        width: CW - 48, height: 28, fontSize: 20, color: 'textDim',
        textAlign: 'center', longMode: 'dots', borderRadius: 0
      }
    }),
    Text({
      text: function () { return lastCall() ? lastCall() : 'swipe to browse'; },
      style: {
        width: CW - 48, height: 28, fontSize: 20, color: 'accent',
        textAlign: 'center', longMode: 'dots', borderRadius: 0
      }
    })
  ]),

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
      title: 'CALL',
      onPress: call,
      style: { width: BTN_W, height: 72, borderRadius: 12, background: 'accent', fontSize: 20 }
    }),
    Button({
      title: 'NEXT',
      onPress: function () { goto(1); },
      style: { width: BTN_W, height: 72, borderRadius: 12, background: 'surfaceAlt', fontSize: 20 }
    })
  ])
]);

lume.gesture.on(root, 'swipe', function (e) {
  if (e.dir === 1 || e.dir === 'right') goto(-1);
  else goto(1);
});

globalThis.contactsList = {
  people: PEOPLE, root: root, idx: idx, lastCall: lastCall,
  cur: cur, goto: goto, dotStart: dotStart
};
lume.app.onBack(function () { return true; });
