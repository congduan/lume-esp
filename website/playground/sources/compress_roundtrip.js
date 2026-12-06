/* r230 adaptive: app authored on a 480 logical canvas; map to real screen.
 * At 480 this block is an exact no-op (all wrappers forward unchanged args).
 * Copied verbatim from examples/archive_view/app.js lines 1-96. */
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

/** Compress Roundtrip: lume.compress.deflate + inflate verify on one screen (r335).
 *
 *  Compresses a deterministic 2048-byte repetitive telemetry buffer with
 *  lume.compress.deflate(src, out, level, 'raw'), then inflates it back and
 *  verifies byte-for-byte equality. A NEXT button cycles levels 1, 6, 9.
 *  Guards missing lume.compress.deflate gracefully ("deflate n/a").
 *  ASCII-only UI copy (r64). Plain global var/function script.
 */
var SRC_LEN = 2048;
var SRC = new Uint8Array(SRC_LEN);
(function initPayload() {
  var pos = 0;
  var seq = 0;
  while (pos < SRC_LEN) {
    var line = 'LUME-LOG seq=' + (seq < 10 ? '0' : '') + seq +
      ' temp=24.' + (seq % 9) + 'C bat=9' + (seq % 5) + '% imu=0.0' + (seq % 7) + ' status=OK\n';
    for (var i = 0; i < line.length && pos < SRC_LEN; i++) {
      SRC[pos++] = line.charCodeAt(i) & 0x7f;
    }
    seq++;
  }
})();

var DEFL_BUF = new Uint8Array(SRC_LEN + 256);
var INFL_BUF = new Uint8Array(SRC_LEN);
var LEVELS = [1, 6, 9];
var BAR_MAX = 368;
var levelIdx = 0;
var lastState = {
  available: false,
  level: LEVELS[0],
  srcLen: SRC_LEN,
  deflLen: -1,
  inflLen: -1,
  ratioPct: 0,
  match: 'n/a'
};

var theme = { colors: {
  bg: '#07111D', primary: '#07111D', surface: '#132435', surfaceAlt: '#1C3449',
  text: '#F2F7FB', textDim: '#9EB3C6', accent: '#40D8B0', danger: '#FF6B79', success: '#40D8B0'
}, radius: 12, spacing: 12, fontScale: 1 };
lume.theme.set(theme);

var statsText = signal('');
var ratioLabel = signal('');
var bottomText = signal('');
var barWidth = signal(8);
var statusOk = signal(true);

function runRoundtrip() {
  var lv = LEVELS[levelIdx];
  var comp = lume && lume.compress;
  if (!comp || typeof comp.deflate !== 'function') {
    lastState = {
      available: false, level: lv, srcLen: SRC_LEN,
      deflLen: -1, inflLen: -1, ratioPct: 0, match: 'n/a'
    };
    statsText.set('SRC ' + SRC_LEN + ' B  DEFL -  RATIO -');
    ratioLabel.set('deflate n/a');
    bottomText.set('deflate n/a');
    barWidth.set(8);
    statusOk.set(false);
    return lastState;
  }

  var dlen = comp.deflate(SRC, DEFL_BUF, lv, 'raw');
  if (dlen < 0) {
    lastState = {
      available: true, level: lv, srcLen: SRC_LEN,
      deflLen: dlen, inflLen: -1, ratioPct: 0, match: 'ERR ' + dlen
    };
    statsText.set('SRC ' + SRC_LEN + ' B  DEFL ERR ' + dlen + '  RATIO -');
    ratioLabel.set('COMPRESS ERR ' + dlen);
    bottomText.set('LEVEL ' + lv + '  MATCH  ERR ' + dlen);
    barWidth.set(8);
    statusOk.set(false);
    return lastState;
  }

  var matchStr = 'FAIL';
  var ilen = -1;
  if (typeof comp.inflate === 'function') {
    ilen = comp.inflate(DEFL_BUF.subarray(0, dlen), INFL_BUF, 'raw');
    if (ilen === SRC_LEN) {
      var eq = true;
      for (var i = 0; i < SRC_LEN; i++) {
        if (INFL_BUF[i] !== SRC[i]) { eq = false; break; }
      }
      matchStr = eq ? 'OK' : 'FAIL';
    }
  }

  var pct = Math.round(dlen * 100 / SRC_LEN);
  var w = Math.round(dlen * BAR_MAX / SRC_LEN);
  if (w < 8) w = 8;
  if (w > BAR_MAX) w = BAR_MAX;

  lastState = {
    available: true, level: lv, srcLen: SRC_LEN,
    deflLen: dlen, inflLen: ilen, ratioPct: pct, match: matchStr
  };
  statsText.set('SRC ' + SRC_LEN + ' B  DEFL ' + dlen + ' B  RATIO ' + pct + '%');
  ratioLabel.set('COMPRESSED ' + dlen + ' / ' + SRC_LEN + ' B (' + pct + '%)');
  bottomText.set('LEVEL ' + lv + '  MATCH  ' + matchStr);
  barWidth.set(w);
  statusOk.set(matchStr === 'OK');
  return lastState;
}

function nextLevel() {
  levelIdx = (levelIdx + 1) % LEVELS.length;
  return runRoundtrip();
}

function logSummary() {
  var msg = 'DEFLATE level=' + lastState.level +
    ' src=' + lastState.srcLen +
    ' defl=' + lastState.deflLen +
    ' ratio=' + lastState.ratioPct + '%' +
    ' MATCH ' + lastState.match;
  if (lume && typeof lume.log === 'function') {
    lume.log(msg);
  } else if (typeof console !== 'undefined' && console && typeof console.log === 'function') {
    console.log(msg);
  }
}

__A_View({ style: {
  width: '100%', height: '100%', background: '#07111D', scroll: 'none',
  display: 'flex', flexDirection: 'column', justifyContent: 'space-between',
  padding: 36, gap: 16
} }, [
  __A_View({ style: {
    width: '100%', height: 92, background: '#132435', borderRadius: 12,
    borderWidth: 1, borderColor: '#23384E', padding: 16,
    display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 6,
    scroll: 'none'
  } }, [
    __A_Text({ text: 'DEFLATE ROUNDTRIP', style: { fontSize: 13, color: '#9EB3C6' } }),
    __A_Text({ text: statsText, style: { fontSize: 18, color: '#F2F7FB' } })
  ]),
  __A_View({ style: {
    width: '100%', height: 148, background: '#132435', borderRadius: 12,
    borderWidth: 1, borderColor: '#23384E', padding: 20,
    display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 14,
    scroll: 'none'
  } }, [
    __A_Text({ text: ratioLabel, style: { fontSize: 14, color: '#9EB3C6' } }),
    __A_View({ style: {
      width: BAR_MAX, height: 32, background: '#1C3449', borderRadius: 8,
      padding: 0, scroll: 'none'
    } }, [
      __A_View({ style: {
        width: function () { return __A_ADAPT ? __A_SX(barWidth()) : barWidth(); },
        height: 32,
        background: function () { return statusOk() ? '#40D8B0' : '#FF6B79'; },
        borderRadius: 8, scroll: 'none'
      } })
    ]),
    __A_Text({ text: 'RAW RFC 1951  DEFLATE -> INFLATE', style: { fontSize: 12, color: '#9EB3C6' } })
  ]),
  __A_View({ style: {
    width: '100%', height: 124,
    display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 12,
    scroll: 'none'
  } }, [
    __A_Button({ title: 'NEXT', onPress: nextLevel, style: {
      width: '100%', height: 52, borderRadius: 12,
      background: '#116354', borderWidth: 1, borderColor: '#40D8B0',
      color: '#F2F7FB', fontSize: 16
    } }),
    __A_View({ style: {
      width: '100%', height: 56, background: '#132435', borderRadius: 12,
      borderWidth: 1, borderColor: '#23384E', paddingLeft: 16, paddingRight: 16,
      display: 'flex', alignItems: 'center', justifyContent: 'center', scroll: 'none'
    } }, [
      __A_Text({ text: bottomText, style: {
        fontSize: 18,
        color: function () { return statusOk() ? '#40D8B0' : '#FF6B79'; },
        textAlign: 'center'
      } })
    ])
  ])
]);

runRoundtrip();
logSummary();
if (lume && lume.system && typeof lume.system.setInterval === 'function') {
  lume.system.setInterval(logSummary, 1000);
}
