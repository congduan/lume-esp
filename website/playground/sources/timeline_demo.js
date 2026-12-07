import '../../runtime/shell.js';

/* r230 adaptive: app authored on a 480 logical canvas; map to real screen.
 * At 480 this block is an exact no-op (all wrappers forward unchanged args).
 * Copied verbatim from examples/table_demo/app.js lines 3-98. */
var SW = (typeof __lumeScreen !== 'undefined' && __lumeScreen && __lumeScreen.w > 0) ? __lumeScreen.w : 480;
var SH = (typeof __lumeScreen !== 'undefined' && __lumeScreen && __lumeScreen.h > 0) ? __lumeScreen.h : 480;
var __A_ADAPT = SW !== 480 || SH !== 480;
var __A_KX = SW / 480, __A_KY = SH / 480;
function __A_SX(v) { return Math.round(v * __A_KX); }
function __A_SY(v) { return Math.round(v * __A_KY); }
var __A_XK = ',width,x,borderRadius,borderWidth,gap,margin,marginLeft,marginRight,padding,paddingLeft,paddingRight,minWidth,maxWidth,letterSpacing,translateX,';
var __A_YK = ',height,y,borderRadius,borderWidth,gap,margin,marginTop,marginBottom,padding,paddingTop,paddingBottom,minHeight,maxHeight,lineHeight,translateY,';
function __A_style(s) {
  if (!__A_ADAPT || !s || typeof s !== 'object') return s;
  var o = {}, k;
  for (k in s) {
    var v = s[k];
    if (typeof v === 'number' && __A_XK.indexOf(',' + k + ',') >= 0) o[k] = __A_SX(v);
    else if (typeof v === 'number' && __A_YK.indexOf(',' + k + ',') >= 0) o[k] = __A_SY(v);
    else o[k] = v;
  }
  return o;
}
function __A_ctx(c) {
  if (c.__r230Ctx) return c.__r230Ctx;
  var w = { nodeId: c.nodeId };
  function pt(p) { return [__A_SX(p[0]), __A_SY(p[1])]; }
  function sg(s) { return [__A_SX(s[0]), __A_SY(s[1]), __A_SX(s[2]), __A_SY(s[3])]; }
  w.clear = function () { return c.clear(); };
  w.fillColor = function (x) { return c.fillColor(x); };
  w.fillRect = function (x, y, ww, hh) { return c.fillRect(__A_SX(x), __A_SY(y), __A_SX(ww), __A_SY(hh)); };
  w.line = function (a, b, d, e, col, wd) { return c.line(__A_SX(a), __A_SY(b), __A_SX(d), __A_SY(e), col, wd); };
  w.polyline = function (p, col, wd) { return c.polyline(p.map(pt), col, wd); };
  w.retainPath = function (p, col, wd) { return c.retainPath(p.map(pt), col, wd); };
  w.retainSegments = function (p, col, wd) { return c.retainSegments(p.map(sg), col, wd); };
  w.drawPath = function (id, dx, dy) { return c.drawPath(id, dx === undefined ? 0 : __A_SX(dx), dy === undefined ? 0 : __A_SY(dy)); };
  w.retainImage = function (id, ww, hh, px) {
    var rw = Math.min(SW, __A_SX(ww)), rh = Math.min(SH, __A_SY(hh));
    if (rw === ww && rh === hh) return c.retainImage(id, ww, hh, px);
    var out = new Uint16Array(rw * rh);
    for (var y = 0; y < rh; y++) {
      var sy = Math.min(hh - 1, Math.round(y * hh / rh));
      for (var x = 0; x < rw; x++) {
        var sx = Math.min(ww - 1, Math.round(x * ww / rw));
        out[y * rw + x] = px[sy * ww + sx];
      }
    }
    return c.retainImage(id, rw, rh, out);
  };
  w.drawImage = function (id, dx, dy, flip) { return c.drawImage(id, dx === undefined ? 0 : __A_SX(dx), dy === undefined ? 0 : __A_SY(dy), flip); };
  w.circle = function (x, y, r, col) { return c.circle(__A_SX(x), __A_SY(y), __A_SX(r), col); };
  w.fillCircle = function (x, y, r, col) { return c.fillCircle(__A_SX(x), __A_SY(y), __A_SX(r), col); };
  w.fillEllipse = function (x, y, rx, ry, col) { return c.fillEllipse(__A_SX(x), __A_SY(y), __A_SX(rx), __A_SY(ry), col); };
  w.ellipse = function (x, y, rx, ry, col, wd) { return c.ellipse(__A_SX(x), __A_SY(y), __A_SX(rx), __A_SY(ry), col, wd); };
  w.arc = function (x, y, r, fr, to, wd, col) { return c.arc(__A_SX(x), __A_SY(y), __A_SX(r), fr, to, wd, col); };
  w.text = function (x, y, str, col, sz) { return c['text'](__A_SX(x), __A_SY(y), str, col, sz); };
  c.__r230Ctx = w;
  return w;
}
function __A_Canvas(p) {
  if (!__A_ADAPT || !p) return Canvas(p);
  var o = {}, k;
  for (k in p) o[k] = p[k];
  var cw = Math.min(SW, __A_SX(Number(p.width) || 0)), ch = Math.min(SH, __A_SY(Number(p.height) || 0));
  o.width = cw; o.height = ch; o.style = __A_style(p.style);
  var fn = p.onDraw;
  o.onDraw = function (c) {
    var d = fn(__A_ctx(c));
    if (!d || typeof d !== 'object') return d;
    function rect(r) {
      var x = __A_SX(r.x), y = __A_SY(r.y);
      return { x: x, y: y, w: Math.min(cw - x, __A_SX(r.w)), h: Math.min(ch - y, __A_SY(r.h)) };
    }
    return Array.isArray(d) ? d.map(rect) : rect(d);
  };
  return Canvas(o);
}
function __A_props(p, minTouch) {
  if (!__A_ADAPT || !p || typeof p !== 'object') return p;
  var o = {}, k;
  for (k in p) o[k] = (k === 'style') ? __A_style(p[k]) : p[k];
  if (minTouch && p.style && o.style) {
    if (typeof p.style.width === 'number' && p.style.width >= 48 && o.style.width < 48) o.style.width = 48;
    if (typeof p.style.height === 'number' && p.style.height >= 48 && o.style.height < 48) o.style.height = 48;
  }
  return o;
}
function __A_View(p, kids) { return View(__A_props(p, !!(p && p.onPress)), kids); }
function __A_Text(p, kids) { return Text(__A_props(p), kids); }
function __A_Button(p, kids) { return Button(__A_props(p, true), kids); }
function __A_Image(p, kids) { return Image(__A_props(p), kids); }
function __A_List(p) {
  if (!__A_ADAPT || !p) return List(p);
  var o = __A_props(p);
  o.itemHeight = __A_SY(p.itemHeight);
  return List(o);
}

/** Timeline Demo (r362): vertical timeline showcase through lume.ui.shell.Timeline.
 *
 *  Demonstrates on one 480x480 screen (16px margin -> 448px content width):
 *  1) Three switchable timelines (COMMITS / PACKAGE / ALERTS), each with 4
 *     events, right-aligned timestamps, at least one outline ring dot, and
 *     danger + success semantic tones;
 *  2) CYCLE button rotating across the three timelines;
 *  3) LINE button toggling connecting vertical line segments on/off;
 *  4) RAIL button toggling railWidth between 20 and 32 to show live geometry
 *     re-centering;
 *  5) Fallback outputting 'timeline n/a' when shell.Timeline is absent.
 *  Pure ASCII copy; zero Canvas; 3 font-size levels (12/13/16). */

var CONTENT_W = 448;
var INNER_W = 424;

var feedIdx = signal(0);
var showLine = signal(true);
var railWidth = signal(20);
var statusLine = signal('COMMITS | LINE: ON | RAIL: 20');

var FEEDS = [
  {
    name: 'COMMITS',
    events: [
      { title: 'Release v0.9.4', detail: 'Tag signed and published to board', time: '14:20', tone: 'success' },
      { title: 'Fix touch debounce', detail: 'Clamp CST9220 IRQ jitter under 12 ms', time: '12:05', tone: 'accent' },
      { title: 'Drop legacy stub', detail: 'Revert broken PSRAM fallback path', time: '10:42', tone: 'danger' },
      { title: 'Draft next milestone', detail: 'Pending review on M5 shell list', time: '09:15', tone: 'neutral', outline: true }
    ]
  },
  {
    name: 'PACKAGE',
    events: [
      { title: 'Delivered', detail: 'Signed at front desk locker #4', time: '16:10', tone: 'success' },
      { title: 'Out for delivery', detail: 'Courier van left East Depot', time: '08:30', tone: 'accent' },
      { title: 'Customs delay', detail: 'Cleared after tariff check', time: 'DAY 2', tone: 'danger', outline: true },
      { title: 'Label created', detail: 'Order packed at Shenzhen hub', time: 'DAY 1', tone: 'neutral' }
    ]
  },
  {
    name: 'ALERTS',
    events: [
      { title: 'Battery critical', detail: 'AXP2101 cell dropped below 10 pct', time: '18:02', tone: 'danger' },
      { title: 'WiFi reconnected', detail: 'DHCP lease renewed on 192.168.1.44', time: '17:55', tone: 'success' },
      { title: 'OTA check queued', detail: 'Scheduled for next charger dock', time: '17:40', tone: 'accent', outline: true },
      { title: 'Sensor calibrated', detail: 'QMI8658 gyro bias zeroed', time: '17:12', tone: 'neutral' }
    ]
  }
];

var stage = 0;
var currentId = 0;
var cycleBtn = 0;
var lineBtn = 0;
var railBtn = 0;
var footerText = 0;

var hasTimeline = !!(lume.ui && lume.ui.shell && typeof lume.ui.shell.Timeline === 'function');

function updateStatusLine() {
  var feed = FEEDS[feedIdx()];
  var lineTag = showLine() ? 'ON' : 'OFF';
  statusLine.set(feed.name + ' | LINE: ' + lineTag + ' | RAIL: ' + railWidth());
}

function mountTimeline() {
  if (currentId) {
    lume.ui.shell.dispose(currentId);
    currentId = 0;
  }
  var feed = FEEDS[feedIdx()];
  var effW = __A_ADAPT ? __A_SX(INNER_W) : INNER_W;
  var effRail = __A_ADAPT ? Math.max(12, __A_SX(railWidth())) : railWidth();
  currentId = lume.ui.shell.Timeline({
    parent: stage,
    events: feed.events,
    width: effW,
    railWidth: effRail,
    railGap: 12,
    dotSize: 10,
    itemGap: 16,
    line: showLine()
  });
  updateStatusLine();
}

var frame = __A_View({
  style: {
    width: '100%', height: '100%',
    background: 'bg', display: 'flex', flexDirection: 'column',
    padding: 16, gap: 0, scroll: 'none'
  }
});

var root = __A_View({
  parent: frame,
  style: {
    width: '100%', height: '100%',
    background: 'bg', padding: 0, gap: 0, scroll: 'none'
  }
});

__A_Text({
  parent: root,
  text: 'TIMELINE DEMO',
  style: {
    x: 0, y: 0, width: CONTENT_W, height: 24,
    fontSize: 16, color: 'accent', scroll: 'none'
  }
});

if (!hasTimeline) {
  if (typeof lume.log === 'function') lume.log('timeline n/a');
  __A_Text({
    parent: root,
    text: 'timeline n/a',
    style: {
      x: 0, y: 80, width: CONTENT_W, height: 28,
      fontSize: 16, color: 'danger', scroll: 'none'
    }
  });
} else {
  stage = __A_View({
    parent: root,
    style: {
      x: 0, y: 32, width: CONTENT_W, height: 318,
      background: 'surface', borderRadius: 12,
      padding: 12, gap: 0, scroll: 'vertical', scrollbar: 'auto'
    }
  }, []);

  mountTimeline();

  cycleBtn = __A_Button({
    parent: root,
    title: 'CYCLE',
    style: {
      x: 0, y: 360, width: 144, height: 48,
      borderRadius: 10, background: 'surfaceAlt',
      fontSize: 13, scroll: 'none'
    },
    onPress: function () {
      feedIdx.set((feedIdx() + 1) % FEEDS.length);
      mountTimeline();
    }
  });

  lineBtn = __A_Button({
    parent: root,
    title: 'LINE',
    style: {
      x: 152, y: 360, width: 144, height: 48,
      borderRadius: 10, background: 'surfaceAlt',
      fontSize: 13, scroll: 'none'
    },
    onPress: function () {
      showLine.set(!showLine());
      mountTimeline();
    }
  });

  railBtn = __A_Button({
    parent: root,
    title: 'RAIL',
    style: {
      x: 304, y: 360, width: 144, height: 48,
      borderRadius: 10, background: 'surfaceAlt',
      fontSize: 13, scroll: 'none'
    },
    onPress: function () {
      railWidth.set(railWidth() === 20 ? 32 : 20);
      mountTimeline();
    }
  });

  var footer = __A_View({
    parent: root,
    style: {
      x: 0, y: 416, width: CONTENT_W, height: 28,
      background: 'surface', borderRadius: 8,
      padding: 0, paddingLeft: 10, paddingRight: 10, paddingTop: 4, paddingBottom: 4,
      gap: 0, scroll: 'none'
    }
  });

  footerText = __A_Text({
    parent: footer,
    text: function () { return statusLine(); },
    style: {
      width: '100%', height: 20,
      fontSize: 13, color: 'text', longMode: 'dots', scroll: 'none'
    }
  });
}

globalThis.timelineDemo = {
  feeds: FEEDS,
  feedIdx: feedIdx,
  showLine: showLine,
  railWidth: railWidth,
  statusLine: statusLine,
  stage: stage,
  getCurrentId: function () { return currentId; },
  cycleBtn: cycleBtn,
  lineBtn: lineBtn,
  railBtn: railBtn,
  footerText: footerText
};

lume.app.onBack(function () { return true; });
