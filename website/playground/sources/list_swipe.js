/** Swipe-to-action list: the second phone-style touch pattern alongside
 *  examples/list_reorder (long-press drag). Swipe a row LEFT to reveal a red
 *  DELETE action on the right; release past half the action width to stay open,
 *  otherwise the row springs back. No new API is used: per-row
 *  lume.gesture.on(panstart/pan/panend) + lume.anim.to(translateX) + the
 *  r317 per-frame swipe gate are enough. */
lume.theme.set({ colors: {
  primary: '#0B0F14', surface: '#161B22', accent: '#2F81F7', text: '#E6EDF3'
}, radius: 12 });

/* r233: square-screen margin is 44px ([44,436], 392px content width). */
var SAFE = 44;
var CONTENT_W = 392;
var ROW_H = 56;
var LIST_Y = 112;
var LIST_H = 324;
var ACTION_W = 96;

var order = signal(['Sunrise run', 'Team sync', 'Write notes', 'Grocery list',
                    'Call the vet', 'Read a chapter', 'Fix the lamp', 'Evening walk']);
var status = signal('swipe a row left to reveal DELETE');
/* Plain vars: gesture callbacks only, no signal fan-out needed. */
var openIndex = -1;
var closeOpen = {};   /* index -> function that animates that row back to 0 */

function clamp(x, lo, hi) { return x < lo ? lo : (x > hi ? hi : x); }

function removeAt(index) {
  if (index < 0 || index >= order().length) return;
  var next = order().slice();
  var name = next.splice(index, 1)[0];
  order.set(next);
  status.set('deleted ' + name);
  if (openIndex === index) openIndex = -1;
  else if (openIndex > index) openIndex--;
  closeOpen = {};
}

/* full-bleed backdrop */
View({ style: { x: 0, y: 0, width: 480, height: 480, background: 'primary',
  borderWidth: 0, borderRadius: 0 } });

View({ style: { x: SAFE, y: SAFE, width: CONTENT_W, height: 56, background: '#11161D',
  borderRadius: 10, display: 'flex', flexDirection: 'row',
  justifyContent: 'space-between', alignItems: 'center',
  paddingLeft: 10, paddingRight: 10, scroll: 'none' } }, [
  Button({ title: '< HOME', style: { width: 88, height: 48, borderRadius: 8 },
    onPress: function () { lume.apps.home(); } }),
  Text({ text: function () { return status(); }, style: {} })
]);

List({ style: { x: SAFE, y: LIST_Y, width: CONTENT_W, height: LIST_H,
  background: 'surface', borderRadius: 10, scrollbar: 'auto' },
  items: order, itemHeight: ROW_H, overscan: 2,
  renderItem: function (item, index) {
    /* cell is the List-owned row; the action sits at its right edge (fixed)
     * and `row` (the foreground content) is the node that translates. */
    var cell = View({ style: { width: '100%', height: ROW_H, borderRadius: 8 } });
    var action = View({ style: {
      position: 'absolute', x: CONTENT_W - ACTION_W, y: 0,
      width: ACTION_W, height: ROW_H, background: '#B4232F', borderRadius: 8,
      opacity: 0, display: 'flex', flexDirection: 'row',
      justifyContent: 'center', alignItems: 'center', scroll: 'none'
    } }, [
      Text({ text: 'DELETE', style: { fontSize: 14 } })
    ]);
    var row = View({ style: {
      position: 'absolute', x: 0, y: 0, width: CONTENT_W, height: ROW_H,
      display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 10,
      paddingLeft: 12, paddingRight: 12, background: '#101828', borderRadius: 8
    } }, [
      Text({ text: String(index + 1) + '.', style: {} }),
      Text({ text: item, style: {} })
    ]);

    /* Live press state is closure-local: the List window re-creates rows on
     * every items set, and lume.gesture drops handlers of disposed nodes. */
    var armed = false;         /* only a HORIZONTAL press owns translateX */
    var base = 0;              /* translateX at panstart (0 closed, -96 open) */
    var offset = 0;            /* current translateX, -ACTION_W..0 */

    function setOffset(x) {
      offset = clamp(x, -ACTION_W, 0);
      lume.setAttr(row, ATTR_TRANSLATE_X, offset);
      /* ATTR_OPACITY is 0..255 (prelude __opacity); keep it 1:1 with travel. */
      lume.setAttr(action, ATTR_OPACITY, Math.round(-offset / ACTION_W * 255));
    }
    function settle(to, durationMs) {
      lume.anim.to(row, { attr: 'translateX', to: to, durationMs: durationMs, easing: 'ease-out' });
      lume.anim.to(action, { attr: 'opacity', to: (to === 0 ? 0 : 1), durationMs: durationMs, easing: 'ease-out' });
      offset = to;
    }
    closeOpen[index] = function () { settle(0, 180); };

    /* Phone arbitration in the prelude: longpress wins the press and suppresses
     * pan/panstart/panend/swipe (prelude.js:1747-1764, 1790-1810). This app has
     * no longpress handler and no `hold` stream, so a stationary hold can never
     * start a slide. No `armed=false` guard is needed. */
    lume.gesture.on(row, 'panstart', function (e) {
      /* Vertical pan stays with the List (List forces scroll:'vertical' at
       * prelude.js:1421; the bridge latches scroll only on an axis with a
       * scrollable ancestor, lume_ui_bridge.c:1360-1378). */
      armed = Math.abs(e.dx || 0) > Math.abs(e.dy || 0);
      if (armed) base = offset;
    });
    lume.gesture.on(row, 'pan', function (e) {
      /* e.dx is displacement from DOWN (prelude.js:1719), NOT a per-frame
       * delta -- the per-frame vector is only used by the swipe gate. */
      if (armed) setOffset(base + (e.dx || 0));
    });
    lume.gesture.on(row, 'panend', function () {
      if (!armed) return;
      armed = false;
      if (-offset >= ACTION_W * 0.5) {
        if (openIndex >= 0 && openIndex !== index && closeOpen[openIndex]) closeOpen[openIndex]();
        openIndex = index;
        settle(-ACTION_W, 160);
        status.set('swiped ' + item);
      } else {
        settle(0, 180);
        if (openIndex === index) openIndex = -1;
      }
    });
    lume.gesture.on(action, 'tap', function () {
      /* An action is only live while its own row is the open one. */
      if (openIndex === index) removeAt(index);
    });
    return cell;
  } });

lume.app.onBack(function () { return true; });
