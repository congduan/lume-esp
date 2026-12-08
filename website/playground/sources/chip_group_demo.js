import '../../runtime/shell.js';

/* r230 adaptive: app authored on a 480 logical canvas; map to real screen.
 * At 480 this block is an exact no-op (all wrappers forward unchanged args).
 * Copied verbatim from examples/number_input_demo/app.js lines 3-98. */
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

/** ChipGroup Demo (r377): filter chips via lume.ui.shell.Chip & ChipGroup.
 *
 *  Three tag-filter scenes on a 480x480 screen (16px padding, 448px content width):
 *  - Scene 0 (FILTERS): WiFi, BLE, Audio, IMU, NFC, OTA (disabled); multi-row wrap;
 *  - Scene 1 (SENSORS): Temp, Light, Gyro, Accel, Battery;
 *  - Scene 2 (PRIORITY): Low, Medium, High, Critical.
 *  - MODE toggles multiple <-> single selection; CYCLE switches scene; RESET
 *    restores the active scene's initial keys and multiple mode.
 *  - Uses minTouch:true so every tappable chip meets >=48x48 touch targets.
 *  - Readout shows 'sel: <keys>' and logs 'CHIP <keys>'.
 *  Pure ASCII copy. Falls back to 'chip n/a' when shell.Chip/ChipGroup is absent. */

var SAFE = 0;
var CONTENT_W = 448;
var GROUP_W = 416;

var SCENES = [
  {
    name: 'FILTERS',
    hint: 'TAP CHIPS TO TOGGLE | OTA DISABLED',
    items: [
      { key: 'wifi', label: 'WiFi' },
      { key: 'ble', label: 'Bluetooth' },
      { key: 'audio', label: 'Audio' },
      { key: 'disp', label: 'Display' },
      { key: 'stor', label: 'Storage' },
      { key: 'batt', label: 'Battery' },
      { key: 'sens', label: 'Sensors' },
      { key: 'ota', label: 'OTA', disabled: true }
    ],
    initial: ['wifi', 'ble']
  },
  {
    name: 'SENSORS',
    hint: 'FLOW WRAP ACROSS MULTIPLE ROWS',
    items: [
      { key: 'temp', label: 'Temp' },
      { key: 'light', label: 'Light' },
      { key: 'gyro', label: 'Gyro' },
      { key: 'accel', label: 'Accel' },
      { key: 'batt', label: 'Battery' }
    ],
    initial: ['temp']
  },
  {
    name: 'PRIORITY',
    hint: 'TRY SINGLE MODE FOR EXCLUSIVE PICK',
    items: [
      { key: 'low', label: 'Low' },
      { key: 'mid', label: 'Medium' },
      { key: 'high', label: 'High' },
      { key: 'crit', label: 'Critical' }
    ],
    initial: ['mid']
  }
];

function formatKeys(keys) {
  return (keys && keys.length > 0) ? keys.join(',') : 'none';
}

var sceneIdx = signal(0);
var mode = signal('multiple');
var sceneSelections = [
  SCENES[0].initial.slice(),
  SCENES[1].initial.slice(),
  SCENES[2].initial.slice()
];
var selectedKeys = signal(SCENES[0].initial.slice());
var statusLine = signal('sel: ' + formatKeys(SCENES[0].initial));
var metaText = signal('');
var hintText = signal('');

var stage = 0;
var groupHost = 0;
var currentId = 0;
var modeBtn = 0;
var cycleBtn = 0;
var resetBtn = 0;
var footerText = 0;
var hasChip = !!(lume.ui && lume.ui.shell &&
  typeof lume.ui.shell.Chip === 'function' &&
  typeof lume.ui.shell.ChipGroup === 'function');

function emitLog(msg) {
  if (typeof console !== 'undefined' && console && typeof console.log === 'function') {
    console.log(msg);
  }
  if (typeof lume.log === 'function') {
    lume.log(msg);
  }
}

function handleSelectionChange(nextKeys) {
  var idx = sceneIdx();
  var copy = nextKeys.slice();
  sceneSelections[idx] = copy;
  selectedKeys.set(copy);
  var formatted = formatKeys(copy);
  statusLine.set('sel: ' + formatted);
  emitLog('CHIP ' + formatted);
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
  text: 'CHIP GROUP DEMO',
  style: {
    x: SAFE, y: 0, width: CONTENT_W, height: 24,
    fontSize: 20, color: 'accent', scroll: 'none'
  }
});

if (!hasChip) {
  emitLog('chip n/a');
  __A_Text({
    parent: root,
    text: 'chip n/a',
    style: {
      x: SAFE, y: 80, width: CONTENT_W, height: 28,
      fontSize: 20, color: 'danger', scroll: 'none'
    }
  });
  statusLine.set('chip n/a');
} else {
  __A_Text({
    parent: root,
    text: function () { return metaText(); },
    style: {
      x: SAFE, y: 28, width: CONTENT_W, height: 20,
      fontSize: 14, color: 'textDim', longMode: 'dots', scroll: 'none'
    }
  });

  stage = __A_View({
    parent: root,
    style: {
      x: SAFE, y: 54, width: CONTENT_W, height: 292,
      background: 'surface', borderRadius: 12,
      padding: 0, gap: 0, scroll: 'none'
    }
  }, []);

  __A_Text({
    parent: stage,
    text: function () { return hintText(); },
    style: {
      x: 16, y: 16, width: GROUP_W, height: 22,
      fontSize: 14, color: 'textDim', textAlign: 'left',
      longMode: 'dots', scroll: 'none'
    }
  });

  groupHost = __A_View({
    parent: stage,
    style: {
      x: 16, y: 50, width: GROUP_W, height: 226,
      padding: 0, gap: 0, borderRadius: 0, scroll: 'none'
    }
  }, []);

  effect(function () {
    var idx = sceneIdx();
    var m = mode();
    var sel = selectedKeys();
    var sc = SCENES[idx];
    if (currentId) {
      lume.ui.shell.dispose(currentId);
      currentId = 0;
    }
    currentId = lume.ui.shell.ChipGroup({
      parent: groupHost,
      items: sc.items,
      mode: m,
      selected: sel,
      gap: 8,
      rowGap: 10,
      maxWidth: __A_ADAPT ? __A_SX(GROUP_W) : GROUP_W,
      minTouch: true,
      onChange: handleSelectionChange
    });

    metaText.set('SCENE ' + (idx + 1) + '/' + SCENES.length + ' ' + sc.name + ' | MODE ' + m);
    hintText.set(sc.hint);
  });

  modeBtn = __A_Button({
    parent: root,
    title: 'MODE',
    style: {
      x: SAFE, y: 356, width: 144, height: 48,
      borderRadius: 10, background: 'surfaceAlt',
      fontSize: 14, scroll: 'none'
    },
    onPress: function () {
      var nextMode = mode() === 'multiple' ? 'single' : 'multiple';
      mode.set(nextMode);
      if (nextMode === 'single') {
        var cur = selectedKeys();
        if (cur.length > 1) {
          var trimmed = [cur[0]];
          sceneSelections[sceneIdx()] = trimmed;
          selectedKeys.set(trimmed);
          var formatted = formatKeys(trimmed);
          statusLine.set('sel: ' + formatted);
          emitLog('CHIP ' + formatted);
        }
      }
    }
  });

  cycleBtn = __A_Button({
    parent: root,
    title: 'CYCLE',
    style: {
      x: 152, y: 356, width: 144, height: 48,
      borderRadius: 10, background: 'surfaceAlt',
      fontSize: 14, scroll: 'none'
    },
    onPress: function () {
      var nextIdx = (sceneIdx() + 1) % SCENES.length;
      sceneIdx.set(nextIdx);
      var nextSel = sceneSelections[nextIdx].slice();
      if (mode() === 'single' && nextSel.length > 1) {
        nextSel = [nextSel[0]];
        sceneSelections[nextIdx] = nextSel;
      }
      selectedKeys.set(nextSel);
      statusLine.set('sel: ' + formatKeys(nextSel));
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
      var fresh = sc.initial.slice();
      mode.set('multiple');
      sceneSelections[idx] = fresh;
      selectedKeys.set(fresh);
      var formatted = formatKeys(fresh);
      statusLine.set('sel: ' + formatted);
      emitLog('CHIP ' + formatted);
    }
  });

  var footer = __A_View({
    parent: root,
    style: {
      x: SAFE, y: 412, width: CONTENT_W, height: 36,
      background: 'surface', borderRadius: 8,
      padding: 0, paddingLeft: 10, paddingRight: 10, paddingTop: 7, paddingBottom: 7,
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

globalThis.chipGroupDemo = {
  scenes: SCENES,
  sceneIdx: sceneIdx,
  mode: mode,
  selectedKeys: selectedKeys,
  statusLine: statusLine,
  metaText: metaText,
  hintText: hintText,
  stage: stage,
  groupHost: groupHost,
  getCurrentId: function () { return currentId; },
  modeBtn: modeBtn,
  cycleBtn: cycleBtn,
  resetBtn: resetBtn,
  footerText: footerText
};

lume.app.onBack(function () { return true; });
