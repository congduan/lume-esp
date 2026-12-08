import '../../runtime/shell.js';

/* r230 adaptive: app authored on a 480 logical canvas; map to real screen.
 * At 480 this block is an exact no-op (all wrappers forward unchanged args).
 * Copied verbatim from examples/menu_demo/app.js lines 3-98. */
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

/** NumberInput Demo (r375): controlled numeric stepper via lume.ui.shell.NumberInput.
 *
 *  Three scenarios on a 480x480 screen (16px padding, 448px content width):
 *  - Mode 0 (QTY): 1..99, step 1, label 'QTY', no suffix, formatted 'QTY: n';
 *  - Mode 1 (PRICE): 0..999.9, step 0.1, decimals 1, prefix '$', displays price;
 *  - Mode 2 (TEMP): -20..60, step 5, unit 'C', wrap false, starts at MIN (-20)
 *    so the disabled '-' boundary state is visible immediately.
 *  - CYCLE switches QTY / PRICE / TEMP; SIZE toggles buttonSize 52 <-> 40;
 *    RESET restores the active scenario's initial value.
 *  - Screen readout shows 'val: <formatted>' and logs 'NUMBERINPUT <formatted>'.
 *  Pure ASCII copy. Falls back to 'numberinput n/a' when shell.NumberInput is absent. */

var SAFE = 0;
var CONTENT_W = 448;
var INPUT_W = 360;

var SCENES = [
  {
    name: 'QTY',
    label: 'QTY',
    min: 1,
    max: 99,
    step: 1,
    decimals: 0,
    initial: 3,
    wrap: false,
    format: function (v) { return 'QTY: ' + v.toFixed(0); },
    describe: function (v) { return 'QTY: ' + v.toFixed(0); }
  },
  {
    name: 'PRICE',
    label: 'PRICE',
    min: 0,
    max: 999.9,
    step: 0.1,
    decimals: 1,
    prefix: '$',
    initial: 19.5,
    wrap: false,
    describe: function (v) { return '$' + v.toFixed(1); }
  },
  {
    name: 'TEMP',
    label: 'TEMP',
    min: -20,
    max: 60,
    step: 5,
    decimals: 0,
    unit: 'C',
    initial: -20,
    wrap: false,
    describe: function (v) { return v.toFixed(0) + ' C'; }
  }
];

var sceneIdx = signal(0);
var sceneVals = [SCENES[0].initial, SCENES[1].initial, SCENES[2].initial];
var currentVal = signal(SCENES[0].initial);
var btnSize = signal(52);
var statusLine = signal('val: ' + SCENES[0].describe(SCENES[0].initial));
var metaText = signal('');
var hintText = signal('');

var stage = 0;
var inputHost = 0;
var currentId = 0;
var cycleBtn = 0;
var sizeBtn = 0;
var resetBtn = 0;
var footerText = 0;
var hasNumberInput = !!(lume.ui && lume.ui.shell && typeof lume.ui.shell.NumberInput === 'function');

function emitLog(msg) {
  if (typeof console !== 'undefined' && console && typeof console.log === 'function') {
    console.log(msg);
  }
  if (typeof lume.log === 'function') {
    lume.log(msg);
  }
}

function handleValueChange(nextVal) {
  var idx = sceneIdx();
  var sc = SCENES[idx];
  sceneVals[idx] = nextVal;
  currentVal.set(nextVal);
  var formatted = sc.describe(nextVal);
  statusLine.set('val: ' + formatted);
  emitLog('NUMBERINPUT ' + formatted);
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
  text: 'NUMBER INPUT DEMO',
  style: {
    x: SAFE, y: 0, width: CONTENT_W, height: 24,
    fontSize: 20, color: 'accent', scroll: 'none'
  }
});

if (!hasNumberInput) {
  emitLog('numberinput n/a');
  __A_Text({
    parent: root,
    text: 'numberinput n/a',
    style: {
      x: SAFE, y: 80, width: CONTENT_W, height: 28,
      fontSize: 20, color: 'danger', scroll: 'none'
    }
  });
  statusLine.set('numberinput n/a');
} else {
  __A_Text({
    parent: root,
    text: function () { return metaText(); },
    style: {
      x: SAFE, y: 26, width: CONTENT_W, height: 20,
      fontSize: 13, color: 'textDim', longMode: 'dots', scroll: 'none'
    }
  });

  stage = __A_View({
    parent: root,
    style: {
      x: SAFE, y: 50, width: CONTENT_W, height: 296,
      background: 'surface', borderRadius: 12,
      padding: 0, gap: 0, scroll: 'none'
    }
  }, []);

  __A_Text({
    parent: stage,
    text: function () { return hintText(); },
    style: {
      x: 16, y: 28, width: CONTENT_W - 32, height: 22,
      fontSize: 13, color: 'textDim', textAlign: 'center',
      longMode: 'dots', scroll: 'none'
    }
  });

  inputHost = __A_View({
    parent: stage,
    style: {
      x: 0, y: 72, width: CONTENT_W, height: 150,
      padding: 0, gap: 0, borderRadius: 0, scroll: 'none'
    }
  }, []);

  effect(function () {
    var idx = sceneIdx();
    var val = currentVal();
    var sz = btnSize();
    var sc = SCENES[idx];
    if (currentId) {
      lume.ui.shell.dispose(currentId);
      currentId = 0;
    }
    var offsetX = Math.max(0, Math.floor((CONTENT_W - INPUT_W) / 2));
    var props = {
      parent: inputHost,
      value: val,
      min: sc.min,
      max: sc.max,
      step: sc.step,
      decimals: sc.decimals,
      label: sc.label,
      wrap: sc.wrap,
      buttonSize: sz,
      width: INPUT_W,
      onChange: handleValueChange,
      style: { x: offsetX, y: 40 }
    };
    if (sc.prefix) props.prefix = sc.prefix;
    if (sc.unit) props.unit = sc.unit;
    if (sc.format) props.format = sc.format;
    currentId = lume.ui.shell.NumberInput(props);

    var boundTag = val <= sc.min ? 'MIN' : (val >= sc.max ? 'MAX' : 'OK');
    metaText.set('SCENE ' + (idx + 1) + '/' + SCENES.length + ' ' + sc.name + ' | BTN ' + sz + 'px');
    hintText.set('RANGE ' + sc.min + '..' + sc.max + ' | STEP ' + sc.step + ' | ' + boundTag);
  });

  cycleBtn = __A_Button({
    parent: root,
    title: 'CYCLE',
    style: {
      x: SAFE, y: 356, width: 144, height: 48,
      borderRadius: 10, background: 'surfaceAlt',
      fontSize: 14, scroll: 'none'
    },
    onPress: function () {
      var nextIdx = (sceneIdx() + 1) % SCENES.length;
      sceneIdx.set(nextIdx);
      var nextVal = sceneVals[nextIdx];
      currentVal.set(nextVal);
      statusLine.set('val: ' + SCENES[nextIdx].describe(nextVal));
    }
  });

  sizeBtn = __A_Button({
    parent: root,
    title: 'SIZE',
    style: {
      x: 152, y: 356, width: 144, height: 48,
      borderRadius: 10, background: 'surfaceAlt',
      fontSize: 14, scroll: 'none'
    },
    onPress: function () {
      btnSize.set(btnSize() === 52 ? 40 : 52);
    }
  });

  resetBtn = __A_Button({
    parent: root,
    title: 'RESET',
    style: {
      x: 304, y: 356, width: 144, height: 48,
      borderRadius: 10, background: 'surfaceAlt',
      fontSize: 14, scroll: 'none'
    },
    onPress: function () {
      var idx = sceneIdx();
      var sc = SCENES[idx];
      sceneVals[idx] = sc.initial;
      currentVal.set(sc.initial);
      var formatted = sc.describe(sc.initial);
      statusLine.set('val: ' + formatted);
      emitLog('NUMBERINPUT ' + formatted);
    }
  });

  var footer = __A_View({
    parent: root,
    style: {
      x: SAFE, y: 412, width: CONTENT_W, height: 34,
      background: 'surface', borderRadius: 8,
      padding: 0, paddingLeft: 10, paddingRight: 10, paddingTop: 6, paddingBottom: 6,
      gap: 0, scroll: 'none'
    }
  });

  footerText = __A_Text({
    parent: footer,
    text: function () { return statusLine(); },
    style: {
      width: '100%', height: 22,
      fontSize: 14, color: 'text', longMode: 'dots', scroll: 'none'
    }
  });
}

globalThis.numberInputDemo = {
  scenes: SCENES,
  sceneIdx: sceneIdx,
  currentVal: currentVal,
  btnSize: btnSize,
  statusLine: statusLine,
  metaText: metaText,
  hintText: hintText,
  stage: stage,
  inputHost: inputHost,
  getCurrentId: function () { return currentId; },
  cycleBtn: cycleBtn,
  sizeBtn: sizeBtn,
  resetBtn: resetBtn,
  footerText: footerText
};

lume.app.onBack(function () { return true; });
