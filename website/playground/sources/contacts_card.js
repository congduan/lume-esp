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
 *  ASCII-only copy. Adapts to 466 round / 480 square via __lumeScreen.
 */
var __SW = (typeof __lumeScreen !== 'undefined' && __lumeScreen && __lumeScreen.w > 0) ? __lumeScreen.w : 480;
var __SH = (typeof __lumeScreen !== 'undefined' && __lumeScreen && __lumeScreen.h > 0) ? __lumeScreen.h : 480;
var __ROUND = (typeof __lumeScreen === 'object' && __lumeScreen && __lumeScreen.shape === 'round') ||
  (__SW === 466 && __SH === 466);
// Content square: round uses inscribed safe box, square uses ~44px margin.
var PAD = __ROUND ? Math.round((__SW - __SW / Math.SQRT2) / 2) : 44;
var CW = __SW - PAD * 2;   // content width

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

var root = View({
  style: {
    width: '100%', height: '100%', background: 'bg', scroll: 'none',
    padding: PAD, display: 'flex', flexDirection: 'column',
    justifyContent: 'space-between', alignItems: 'center'
  }
}, [
  /* page dots */
  View({
    style: {
      width: CW, height: 20, display: 'flex', flexDirection: 'row',
      justifyContent: 'center', alignItems: 'center', gap: 8, padding: 0
    }
  }, PEOPLE.map(function (p, i) {
    return View({
      style: {
        width: 8, height: 8, borderRadius: 4, padding: 0, scroll: 'none',
        background: function () { return idx() === i ? '#40D8B0' : '#1C3449'; }
      }
    });
  })),

  /* hero card: one big contact */
  View({
    style: {
      width: CW, height: (__ROUND ? 300 : 320), background: 'surface',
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
      style: { width: CW - 40, height: 22, fontSize: 14, color: 'accent', textAlign: 'center', borderRadius: 0 }
    })
  ]),

  /* thumb zone: two big buttons */
  View({
    style: {
      width: CW, height: 72, display: 'flex', flexDirection: 'row',
      justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: 0
    }
  }, [
    Button({
      title: 'CALL',
      onPress: function () { lastCall.set('calling ' + cur().phone); },
      style: { width: (CW - 12) / 2, height: 72, borderRadius: 12, background: 'accent', fontSize: 18 }
    }),
    Button({
      title: 'NEXT',
      onPress: function () { goto(1); lastCall.set(''); },
      style: { width: (CW - 12) / 2, height: 72, borderRadius: 12, background: 'surfaceAlt', fontSize: 18 }
    })
  ])
]);

lume.gesture.on(root, 'swipe', function (e) {
  if (e.dir === 1 || e.dir === 'right') goto(-1);
  else goto(1);
  lastCall.set('');
});

globalThis.contactsCard = { people: PEOPLE, idx: idx, lastCall: lastCall, goto: goto };
lume.app.onBack(function () { return true; });
