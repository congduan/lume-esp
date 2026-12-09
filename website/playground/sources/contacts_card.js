/** Contacts Card (wrist-native reference): one contact per screen.
 *
 *  Contrast to contacts_list (grouped scrollable ListView = phone paradigm this
 *  app replaces the *pattern* of): a 480px wrist app shows ONE big thing at a
 *  time, readable at a glance, with large thumb-zone actions and swipe paging.
 *
 *  Layout (WEARABLE-UI-SPEC aligned):
 *   - Big avatar disc + name (28) + phone (20) centered in the safe square.
 *   - "3 / 6" page dots below.
 *   - Bottom thumb zone: two 72px-tall buttons CALL / NEXT.
 *   - Swipe left/right to page between contacts.
 *  r393: geometry, dots, paging and the thumb bar come from the optional
 *  lume.ui.wrist component library; theme and app state stay local.
 *  ASCII-only copy. Adapts to 466 round / 480 square via lume.ui.wrist.geometry().
 */
import '../../runtime/wrist.js';

var GEO = lume.ui.wrist.geometry();
var PAD = GEO.pad;
var CW = GEO.contentW;
var MAX_DOTS = 9;

lume.theme.set({
  colors: {
    bg: '#07111D', primary: '#07111D', surface: '#132435', surfaceAlt: '#1C3449',
    text: '#F2F7FB', textDim: '#9EB3C6', accent: '#40D8B0', danger: '#FF6B79', success: '#40D8B0'
  },
  radius: 12
});

var PEOPLE = [
  { name: 'Alice Chen', phone: '555-0101' },
  { name: 'Ben Davis', phone: '555-0104' },
  { name: 'Clara Evans', phone: '555-0109' },
  { name: 'David Frost', phone: '555-0112' },
  { name: 'Emma Grant', phone: '555-0118' },
  { name: 'Frank Hayes', phone: '555-0123' }
];

var idx = signal(0);
var lastCall = signal('');

function cur() { return PEOPLE[idx()]; }

function goto(d) {
  var n = idx() + d;
  if (n < 0) n = PEOPLE.length - 1;
  if (n >= PEOPLE.length) n = 0;
  idx.set(n);
}

function page(d) { goto(d); lastCall.set(''); }

var dots = lume.ui.wrist.dots({
  count: PEOPLE.length, index: idx, maxDots: MAX_DOTS,
  activeColor: '#40D8B0', idleColor: '#1C3449'
});

var bar = lume.ui.wrist.thumbBar({
  contentW: CW, gap: 12,
  buttons: [
    { title: 'CALL', bg: 'accent', onPress: function () { lastCall.set('calling ' + cur().phone); } },
    { title: 'NEXT', bg: 'surfaceAlt', onPress: function () { page(1); } }
  ]
});

var root = View({
  style: {
    width: '100%', height: '100%', background: 'bg', scroll: 'none',
    padding: PAD, display: 'flex', flexDirection: 'column',
    justifyContent: 'space-between', alignItems: 'center'
  }
}, [
  /* page dots */
  dots,

  /* hero card: one big contact */
  View({
    style: {
      width: CW, height: (GEO.round ? 300 : 320), background: 'surface',
      borderRadius: 12, padding: 0, scroll: 'none',
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 14
    }
  }, [
    /* avatar disc with initial */
    View({
      style: {
        width: 96, height: 96, borderRadius: 48, background: 'accent',
        padding: 0, scroll: 'none',
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center'
      }
    }, [
      Text({
        text: function () { return cur().name.charAt(0); },
        style: { fontSize: 44, color: 'bg', borderRadius: 0 }
      })
    ]),
    Text({
      text: function () { return cur().name; },
      style: { width: CW - 40, height: 40, fontSize: 28, color: 'text', textAlign: 'center', borderRadius: 0 }
    }),
    Text({
      text: function () { return cur().phone; },
      style: { width: CW - 40, height: 28, fontSize: 20, color: 'textDim', textAlign: 'center', borderRadius: 0 }
    }),
    Text({
      text: function () { return lastCall() ? lastCall() : 'swipe to change'; },
      style: { width: CW - 40, height: 26, fontSize: 20, color: 'accent', textAlign: 'center', borderRadius: 0 }
    })
  ]),

  /* thumb zone: two big buttons */
  bar
]);

lume.ui.wrist.pager({
  onPrev: function () { page(-1); },
  onNext: function () { page(1); }
}).attach(root);

globalThis.contactsCard = { people: PEOPLE, idx: idx, lastCall: lastCall, goto: goto };
lume.app.onBack(function () { return true; });
