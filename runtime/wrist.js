/* Optional wrist component library. Import this file into an app bundle after the embedded prelude. */
(function () {
  var wrist = (lume.ui && lume.ui.wrist) || {};

  /* App code passes either a number or a signal reader function. Keep the
   * wrist contract defensive: bad values degrade to page zero, never throw. */
  function readIndex(value) {
    var v = typeof value === 'function' ? value() : value;
    if (typeof v !== 'number' || !isFinite(v)) return 0;
    return Math.max(0, Math.floor(v));
  }
  function intOrDefault(value, fallback) {
    var v = Number(value);
    if (!isFinite(v) || Math.floor(v) <= 0) return fallback;
    return Math.floor(v);
  }

  /* Wrist geometry: 466 round uses the inscribed safe square (PAD ~68),
   * every other panel gets a 44px square margin. Mirrors the r377-r389
   * __lumeScreen adapter used by the six wrist apps. */
  wrist.geometry = function () {
    var s = (typeof __lumeScreen === 'object' && __lumeScreen) ? __lumeScreen : null;
    var w = (s && s.w > 0) ? s.w : 480;
    var h = (s && s.h > 0) ? s.h : 480;
    var round = (s && s.shape === 'round') || (w === 466 && h === 466);
    var pad = round ? Math.round((w - w / Math.SQRT2) / 2) : 44;
    return { w: w, h: h, round: round, pad: pad, contentW: w - pad * 2 };
  };

  /* Start of the <=maxDots sliding window. Shared by dots() and by apps that
   * still export their own dotStart() for host harnesses. */
  wrist.dotStart = function (index, count, maxDots) {
    var c = intOrDefault(count, 0);
    if (c <= 0) return 0;
    var m = intOrDefault(maxDots, 9);
    var maxStart = Math.max(0, c - m);
    return Math.max(0, Math.min(readIndex(index) - Math.floor(m / 2), maxStart));
  };

  /* Graphical page status: a centered row of <=9 non-clickable dots with
   * exactly one active dot. 8px dots are deliberately NOT touch targets;
   * paging belongs to swipe and the thumb bar. Returns the row node. */
  wrist.dots = function (props) {
    var p = props || {};
    var count = intOrDefault(p.count, 0);
    var maxDots = intOrDefault(p.maxDots, 9);
    var size = intOrDefault(p.size, 8);
    var gap = p.gap === undefined ? 8 : Number(p.gap);
    if (!isFinite(gap) || gap < 0) gap = 8;
    /* Neutral hex fallbacks: a theme-less host has no 'accent'/'surfaceAlt'
     * tokens, so component defaults must resolve on their own. Apps that set
     * a theme pass their own token names explicitly. */
    var activeColor = p.activeColor || '#40D8B0';
    var idleColor = p.idleColor || '#1C3449';
    var index = p.index;
    var n = Math.max(0, Math.min(maxDots, count));
    /* One factory per dot: each closure must keep its own window offset. */
    function makeDot(i) {
      return View({
        style: {
          width: size, height: size, borderRadius: size / 2,
          padding: 0, scroll: 'none',
          background: function () {
            return wrist.dotStart(index, count, maxDots) + i === readIndex(index)
              ? activeColor : idleColor;
          }
        }
      });
    }
    var items = [];
    for (var i = 0; i < n; i++) items.push(makeDot(i));
    return View({
      parent: p.parent,
      style: {
        width: wrist.geometry().contentW, height: 24, display: 'flex',
        flexDirection: 'row', justifyContent: 'center', alignItems: 'center',
        gap: gap, padding: 0
      }
    }, items);
  };

  /* Swipe direction mapping only: e.dir === 1 or 'right' means previous,
   * everything else means next. Wrap and state writes stay in the app's
   * callbacks; this component never swallows the gesture. */
  wrist.pager = function (props) {
    var p = props || {};
    var prev = typeof p.onPrev === 'function' ? p.onPrev : function () {};
    var next = typeof p.onNext === 'function' ? p.onNext : function () {};
    return {
      attach: function (root) {
        if (root === undefined || root === null) return null;
        return lume.gesture.on(root, 'swipe', function (e) {
          var dir = e && e.dir;
          if (dir === 1 || dir === 'right') prev();
          else next();
        });
      }
    };
  };

  /* Bottom thumb zone: at most three 72px buttons on the 8px grid. Theme
   * names such as 'accent' / 'surfaceAlt' / 'danger' pass straight through
   * to the Button style; an empty list yields an empty 72px row. */
  wrist.thumbBar = function (props) {
    var p = props || {};
    var g = wrist.geometry();
    var contentW = p.contentW === undefined ? g.contentW : Number(p.contentW);
    if (!isFinite(contentW)) contentW = g.contentW;
    var gap = p.gap === undefined ? 12 : Number(p.gap);
    if (!isFinite(gap) || gap < 0) gap = 12;
    var list = Array.isArray(p.buttons) ? p.buttons.slice(0, 3) : [];
    var n = list.length;
    var w = n > 0 ? Math.max(1, Math.floor((contentW - gap * (n - 1)) / n)) : 0;
    var items = [];
    for (var i = 0; i < n; i++) {
      var b = list[i] || {};
      items.push(Button({
        title: b.title === undefined ? '' : b.title,
        onPress: typeof b.onPress === 'function' ? b.onPress : function () {},
        style: {
          width: w, height: 72, borderRadius: 12,
          background: b.bg || '#1C3449', fontSize: 20
        }
      }));
    }
    return View({
      parent: p.parent,
      style: {
        width: contentW, height: 72, display: 'flex', flexDirection: 'row',
        justifyContent: 'space-between', alignItems: 'center',
        gap: gap, padding: 0
      }
    }, items);
  };

  /* '3 / 6' counter utility. Out-of-range indices clamp to the last page;
   * count <= 0 degrades to '0 / 0' without throwing. */
  wrist.counter = function (index, count) {
    var c = intOrDefault(count, 0);
    if (c <= 0) return '0 / 0';
    var i = readIndex(index);
    if (i >= c) i = c - 1;
    return (i + 1) + ' / ' + c;
  };

  lume.ui = lume.ui || {};
  lume.ui.wrist = wrist;
})();
