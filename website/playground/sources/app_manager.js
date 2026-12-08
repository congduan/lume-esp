/** App Manager (wrist-native reference): one installed app per screen.
 *
 *  Contrast to the phone-settings list this replaces the *pattern* of: a 480px
 *  wrist app shows ONE big app card at a time, readable at a glance, with
 *  large thumb-zone actions and swipe paging. Same visual language as the
 *  contacts_card reference: shared theme, PAD/CW inscribed-square geometry,
 *  page dots and 72px-tall buttons.
 *
 *  Layout (WEARABLE-UI-SPEC aligned):
 *   - Top row: graphical page dots (one per installed app).
 *   - Hero card: initial disc (44) + app label (28) + app id / status (20).
 *   - Bottom thumb zone: three 72px buttons HOME / UNINSTALL-SURE / NEXT.
 *   - Swipe left/right to page; a second tap on UNINSTALL confirms removal.
 *  ASCII-only copy. Adapts to 466 round / 480 square via __lumeScreen.
 */
var __SW = (typeof __lumeScreen !== 'undefined' && __lumeScreen && __lumeScreen.w > 0) ? __lumeScreen.w : 480;
var __SH = (typeof __lumeScreen !== 'undefined' && __lumeScreen && __lumeScreen.h > 0) ? __lumeScreen.h : 480;
var __ROUND = (typeof __lumeScreen === 'object' && __lumeScreen && __lumeScreen.shape === 'round') ||
  (__SW === 466 && __SH === 466);
// Content square: round uses inscribed safe box, square uses ~44px margin.
var PAD = __ROUND ? Math.round((__SW - __SW / Math.SQRT2) / 2) : 44;
var CW = __SW - PAD * 2;   // content width
var CARD_H = __ROUND ? 200 : 248;
var BTN_W = Math.floor((CW - 16) / 3);

lume.theme.set({
  colors: {
    bg: '#07111D', primary: '#07111D', surface: '#132435', surfaceAlt: '#1C3449',
    text: '#F2F7FB', textDim: '#9EB3C6', accent: '#40D8B0', danger: '#FF6B79', success: '#40D8B0'
  },
  radius: 12
});

var rows = signal([]);
var idx = signal(0);
var pendingRemove = signal('');
var status = signal('');

function rebuild() {
  var apps = lume.apps.entries();
  rows.set(apps.map(function (a) { return { id: a.id, label: a.label || a.id }; }));
  if (idx() >= rows().length) idx.set(0);
  status.set(rows().length + ' apps installed');
}
rebuild();

function cur() { return rows()[idx()] || { id: '', label: 'No apps' }; }

function goto(d) {
  var n = rows().length;
  if (n < 2) return;
  var next = idx() + d;
  if (next < 0) next = n - 1;
  if (next >= n) next = 0;
  idx.set(next);
  pendingRemove.set('');
  status.set('');
}

function askRemove(id) {
  if (!id) return;
  if (pendingRemove() === id) {
    var r = lume.apps.remove(id);
    pendingRemove.set('');
    status.set(r === 0 ? 'removed ' + id : 'remove failed ' + r);
    if (r === 0) rebuild();
    return;
  }
  pendingRemove.set(id);
  status.set('tap UNINSTALL again to remove ' + id);
}

var root = View({
  style: {
    width: '100%', height: '100%', background: 'bg', scroll: 'none',
    padding: PAD, display: 'flex', flexDirection: 'column',
    justifyContent: 'space-between', alignItems: 'center'
  }
}, [
  /* graphical page status: one dot per installed app */
  View({
    style: {
      width: CW, height: 48, display: 'flex', flexDirection: 'row',
      justifyContent: 'center', alignItems: 'center', gap: 8, padding: 0
    }
  }, (function () {
    var dots = [];
    for (var i = 0; i < Math.max(1, rows().length); i++) {
      dots.push(View({
        style: {
          width: 8, height: 8, borderRadius: 4, padding: 0, scroll: 'none',
          opacity: function () { return i < rows().length ? 1 : 0; },
          background: function () { return idx() === i ? 'accent' : 'surfaceAlt'; }
        }
      }));
    }
    return dots;
  })()),

  /* hero card: one installed app */
  View({
    style: {
      width: CW, height: CARD_H, background: 'surface', borderRadius: 12,
      padding: 0, scroll: 'none', display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center', gap: 8
    }
  }, [
    View({
      style: {
        width: 88, height: 88, borderRadius: 44, background: 'accent',
        padding: 0, scroll: 'none', display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center'
      }
    }, [
      Text({
        text: function () { return cur().label.charAt(0).toUpperCase(); },
        style: { fontSize: 44, color: 'bg', borderRadius: 0 }
      })
    ]),
    Text({
      text: function () { return cur().label; },
      style: {
        width: CW - 48, height: 40, fontSize: 28, color: 'text',
        textAlign: 'center', longMode: 'dots', borderRadius: 0
      }
    }),
    Text({
      text: function () { return 'id: ' + cur().id; },
      style: {
        width: CW - 48, height: 28, fontSize: 20, color: 'textDim',
        textAlign: 'center', longMode: 'dots', borderRadius: 0
      }
    }),
    Text({
      text: function () { return status() ? status() : (rows().length ? 'swipe to browse' : 'no apps installed'); },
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
      title: '< HOME',
      onPress: function () { lume.apps.home(); },
      style: { width: BTN_W, height: 72, borderRadius: 12, background: 'surfaceAlt', fontSize: 20 }
    }),
    Button({
      title: function () {
        return pendingRemove() === cur().id ? 'SURE' : 'UNINSTALL';
      },
      onPress: function () { askRemove(cur().id); },
      style: {
        width: BTN_W, height: 72, borderRadius: 12,
        background: function () { return pendingRemove() === cur().id ? 'danger' : 'accent'; },
        fontSize: 20
      }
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

globalThis.appManager = {
  root: root, rows: rows, idx: idx, pendingRemove: pendingRemove, status: status,
  cur: cur, goto: goto, askRemove: askRemove
};
lume.app.onBack(function () { return true; });
