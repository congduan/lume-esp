import '../../runtime/shell.js';

/* r230 adaptive: app authored on a 480 logical canvas; map to real screen.
 * At 480 this block is an exact no-op (all wrappers forward unchanged args).
 * Copied verbatim from examples/tooltip_demo/app.js lines 1-98. */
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

/** Skeleton Demo (r351): loading placeholder to content swap via lume.ui.shell.Skeleton.
 *
 *  Starts with Skeleton({ preset: 'card' }), swaps to a real shell.Card after 1.5s,
 *  and lets the user RELOAD or CYCLE PRESET across card / lines / avatar.
 *  Falls back to plain text 'skeleton n/a' when shell.Skeleton is unavailable.
 *  All visible copy is pure ASCII. */

var SAFE = 36;
var CONTENT_W = 328;
var PRESETS = ['card', 'lines', 'avatar'];
var LOAD_MS = 1500;

var CONTENT = {
  card: {
    tag: 'SENSOR SNAPSHOT',
    title: 'ESP32-S3 TELEMETRY',
    body: 'PMIC 4.18V  IMU 6-AXIS READY',
    foot: 'CO5300 480X480  PSRAM OK'
  },
  lines: {
    tag: 'SYNC LOG',
    title: 'BUNDLE VERIFIED',
    body: 'HOT RELOAD CRC-32 MATCHED',
    foot: 'ZERO CANVAS ALLOCATIONS'
  },
  avatar: {
    tag: 'DEVICE PROFILE',
    title: 'LUME NODE 01',
    body: 'FIRMWARE READY  BLE IDLE',
    foot: 'TOUCH CST9220 ONLINE'
  }
};

var presetIdx = signal(0);
var loading = signal(true);
var loads = signal(0);

var stageNode = 0;
var stageIsSkeleton = false;
var loadTimer = 0;
var reloadBtn = 0;
var cycleBtn = 0;

var hasSkeleton = !!(lume.ui && lume.ui.shell && typeof lume.ui.shell.Skeleton === 'function');

var frame = __A_View({
  style: {
    width: '100%', height: '100%',
    background: 'bg', display: 'flex', flexDirection: 'column',
    padding: 40, gap: 0, scroll: 'none'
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
  text: function () {
    var name = PRESETS[presetIdx()].toUpperCase();
    return 'SKELETON  ' + name + '  ' + (loading() ? 'LOADING' : 'READY');
  },
  style: {
    x: SAFE, y: 38, width: CONTENT_W, height: 22,
    fontSize: 14, color: 'accent', scroll: 'none'
  }
});

var stage = __A_View({
  parent: root,
  style: {
    x: SAFE, y: 68, width: CONTENT_W, height: 192,
    padding: 0, gap: 0, borderRadius: 0, scroll: 'none'
  }
});

function clearStage() {
  if (loadTimer) {
    lume.system.clearTimeout(loadTimer);
    loadTimer = 0;
  }
  if (stageNode) {
    if (stageIsSkeleton && lume.ui && lume.ui.shell && typeof lume.ui.shell.dispose === 'function') {
      lume.ui.shell.dispose(stageNode);
    } else {
      lume.removeChild(stageNode);
    }
    stageNode = 0;
    stageIsSkeleton = false;
  }
}

function mountLoadedCard(preset) {
  var info = CONTENT[preset] || CONTENT.card;
  stageNode = lume.ui.shell.Card({
    parent: stage,
    style: __A_style({
      x: 0, y: 0, width: CONTENT_W, height: 176,
      borderRadius: 12, padding: 14, gap: 8,
      background: 'surface', scroll: 'none'
    }),
    children: [
      __A_Text({
        text: info.tag,
        style: { fontSize: 12, color: 'accent', scroll: 'none' }
      }),
      __A_Text({
        text: info.title,
        style: { fontSize: 16, color: 'text', scroll: 'none' }
      }),
      __A_Text({
        text: info.body,
        style: { fontSize: 14, color: 'textDim', scroll: 'none' }
      }),
      __A_Text({
        text: info.foot,
        style: { fontSize: 12, color: 'textDim', scroll: 'none' }
      })
    ]
  });
  stageIsSkeleton = false;
}

function startLoading() {
  if (!hasSkeleton) return;
  clearStage();
  var preset = PRESETS[presetIdx()];
  loading.set(true);
  stageNode = lume.ui.shell.Skeleton({
    parent: stage,
    preset: preset,
    style: __A_style({
      x: 0, y: 0, width: CONTENT_W
    })
  });
  stageIsSkeleton = true;
  loadTimer = lume.system.setTimeout(function () {
    loadTimer = 0;
    clearStage();
    mountLoadedCard(preset);
    loading.set(false);
    loads.set(loads() + 1);
  }, LOAD_MS);
}

if (!hasSkeleton) {
  __A_Text({
    parent: stage,
    text: 'skeleton n/a',
    style: {
      x: 0, y: 12, width: CONTENT_W, height: 24,
      fontSize: 14, color: 'danger', scroll: 'none'
    }
  });
} else {
  startLoading();

  reloadBtn = __A_Button({
    parent: root,
    title: 'RELOAD',
    style: {
      x: SAFE, y: 270, width: 158, height: 48,
      borderRadius: 10, background: 'surfaceAlt', scroll: 'none'
    },
    onPress: function () {
      startLoading();
    }
  });

  cycleBtn = __A_Button({
    parent: root,
    title: 'CYCLE PRESET',
    style: {
      x: SAFE + 170, y: 270, width: 158, height: 48,
      borderRadius: 10, background: 'surfaceAlt', scroll: 'none'
    },
    onPress: function () {
      presetIdx.set((presetIdx() + 1) % PRESETS.length);
      startLoading();
    }
  });
}

__A_Text({
  parent: root,
  text: function () {
    return 'PRESET ' + PRESETS[presetIdx()].toUpperCase() + '  LOADS ' + loads();
  },
  style: {
    x: SAFE, y: 328, width: CONTENT_W, height: 22,
    fontSize: 12, color: 'textDim', scroll: 'none'
  }
});

lume.app.onPause(function () {
  if (loadTimer) {
    lume.system.clearTimeout(loadTimer);
    loadTimer = 0;
  }
});

globalThis.skeletonDemo = {
  reloadBtn: reloadBtn,
  cycleBtn: cycleBtn,
  presetIdx: presetIdx,
  loading: loading,
  loads: loads,
  presets: PRESETS,
  getStageNode: function () { return stageNode; },
  isStageSkeleton: function () { return stageIsSkeleton; }
};

lume.app.onBack(function () { return true; });
