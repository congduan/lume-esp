/* Lume r273 - 2D SPH fluid demo. Pure app layer: no firmware / prelude / type
 * changes. One 480x480 canvas holds a real smoothed-particle-hydrodynamics
 * simulation with the Clavet double-density-relaxation solver:
 *   spiky kernel q^2 and poly6 kernel q^3 density estimates -> pressure,
 *   near-pressure, symmetric position relaxation, linear+quadratic viscosity
 *   impulses, gravity and container collision with restitution.
 * This is NOT the older examples/particles separation approximation.
 *
 * Kernels are normalised to unit peak (q = 1 - r / H); mass is folded into the
 * stiffness constants. Grid neighbourhood is rebuilt every tick, so the cost
 * is O(N * neighbours) with no per-frame allocation.
 *
 * Rendering: one union dirty rect cleared with fillRect, then one fillCircle
 * per particle. No per-particle circle is drawn twice; no retained sprite or
 * extra canvas is needed. All UI strings are ASCII.
 *
 * Input: lume.imu.read() gives m/s^2; a straight tilt mapping plus a constant
 * downward bias drives gravity when a sensor is present. Without IMU a slowly
 * rotating demo vector is used. swipe / pan / tap gestures are available in
 * the playground and on the device: swipe locks gravity to a direction, drag
 * stirs the fluid, tap injects a radial burst. MODE toggles AUTO / GESTURE.
 *
 * Conservative global script: var / function only, no import / export. */
var FCW = 480, FCH = 480;
var FN = 120;                       /* start small; see docs/r273-report.md */
var FH = 26, FH2 = FH * FH;         /* smoothing radius */
var FCELL = FH, FGW = 19, FGH = 19; /* 480 / 26 -> 19x19 uniform grid */
var FSTRIDE = 4;                    /* x, y, vx, vy interleaved */
var FK = 60, FKNEAR = 120, FRHO0 = 10;
var FSIGMA = 0.06, FBETA = 0.12;
var FDT = 0.05;                     /* 20 Hz physics tick */
var FGRAV = 150;                    /* px/s^2 in gesture mode */
var FIMU_GAIN = 14, FIMU_BIAS = 150;
var FMAXV = 340, FREST = 0.3, FMARGIN = 5;
var FRAD = 3;                       /* rendered particle radius */
var FDEMO_TURN = 0.012;             /* demo gravity angle, rad / tick */
var PBG = '#080E1A';
var PPAL = ['#3FD0C9', '#5AE0D0', '#2FA8C8', '#8FE8D8', '#267FBF', '#B7F0E4'];

function fClamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
function fRnd(s) { s.seed = (Math.imul(s.seed, 1664525) + 1013904223) >>> 0; return s.seed / 4294967296; }

/* Fresh state. Positions start as a dense central drop so gravity visibly
 * spreads them. All buffers are preallocated and reused every tick. */
function fState(seed) {
  var s = { seed: (seed >>> 0) || 1, p: new Float32Array(FN * FSTRIDE),
    old: new Float32Array(FN * 2), head: new Int32Array(FGW * FGH),
    visc: new Float32Array(FN * 2),
    next: new Int32Array(FN), rho: new Float32Array(FN),
    rn: new Float32Array(FN), pr: new Float32Array(FN),
    pn: new Float32Array(FN), tick: 0 };
  var i, o;
  for (i = 0; i < FN; i++) {
    o = i * FSTRIDE;
    s.p[o] = 150 + (i % 15) * 13 + (fRnd(s) - 0.5) * 4;
    s.p[o + 1] = 120 + Math.floor(i / 15) * 13 + (fRnd(s) - 0.5) * 4;
    s.p[o + 2] = 0; s.p[o + 3] = 0;
  }
  return s;
}

/* One SPH step. gx/gy are px/s^2. Pass 1 grids the predicted positions and
 * accumulates density (spiky q^2) and near-density (poly6 q^3) over each
 * unordered pair once. Pass 2 applies symmetric pressure / near-pressure
 * displacements. Pass 3 applies approaching-pair viscosity impulses. Finally
 * velocity is recovered from the position delta and walls bounce. */
function fStep(s, gx, gy, dt) {
  var p = s.p, old = s.old, visc = s.visc, head = s.head, next = s.next;
  var rho = s.rho, rn = s.rn, pr = s.pr, pn = s.pn;
  var i, o, q, c, cx, cy, j, k, dx, dy, d2, d, r, nx, ny, u, imp;
  visc.fill(0);
  for (i = 0; i < FN; i++) {
    o = i * FSTRIDE;
    old[i * 2] = p[o]; old[i * 2 + 1] = p[o + 1];
    p[o + 2] += gx * dt; p[o + 3] += gy * dt;
    p[o] += p[o + 2] * dt; p[o + 1] += p[o + 3] * dt;
  }
  head.fill(-1);
  for (i = 0; i < FN; i++) {
    o = i * FSTRIDE;
    cx = fClamp((p[o] / FCELL) | 0, 0, FGW - 1);
    cy = fClamp((p[o + 1] / FCELL) | 0, 0, FGH - 1);
    c = cy * FGW + cx;
    next[i] = head[c]; head[c] = i;
  }
  rho.fill(0); rn.fill(0);
  for (i = 0; i < FN; i++) {
    o = i * FSTRIDE;
    cx = fClamp((p[o] / FCELL) | 0, 0, FGW - 1);
    cy = fClamp((p[o + 1] / FCELL) | 0, 0, FGH - 1);
    for (var y2 = cy - 1; y2 <= cy + 1; y2++) {
      if (y2 < 0 || y2 >= FGH) continue;
      for (var x2 = cx - 1; x2 <= cx + 1; x2++) {
        if (x2 < 0 || x2 >= FGW) continue;
        j = head[y2 * FGW + x2];
        while (j !== -1) {
          if (j > i) {
            q = j * FSTRIDE;
            dx = p[o] - p[q]; dy = p[o + 1] - p[q + 1];
            d2 = dx * dx + dy * dy;
            if (d2 < FH2 && d2 > 0.000001) {
              r = 1 - Math.sqrt(d2) / FH;
              rho[i] += r * r; rho[j] += r * r;
              rn[i] += r * r * r; rn[j] += r * r * r;
            }
          }
          j = next[j];
        }
      }
    }
  }
  for (i = 0; i < FN; i++) {
    pr[i] = FK * (rho[i] - FRHO0);
    pn[i] = FKNEAR * rn[i];
  }
  for (i = 0; i < FN; i++) {
    o = i * FSTRIDE;
    cx = fClamp((p[o] / FCELL) | 0, 0, FGW - 1);
    cy = fClamp((p[o + 1] / FCELL) | 0, 0, FGH - 1);
    for (var y3 = cy - 1; y3 <= cy + 1; y3++) {
      if (y3 < 0 || y3 >= FGH) continue;
      for (var x3 = cx - 1; x3 <= cx + 1; x3++) {
        if (x3 < 0 || x3 >= FGW) continue;
        k = head[y3 * FGW + x3];
        while (k !== -1) {
          if (k !== i) {
            q = k * FSTRIDE;
            dx = p[o] - p[q]; dy = p[o + 1] - p[q + 1];
            d2 = dx * dx + dy * dy;
            if (d2 < FH2 && d2 > 0.000001) {
              d = Math.sqrt(d2); r = 1 - d / FH;
              nx = dx / d; ny = dy / d;
              imp = dt * dt * (pr[i] * r + pn[i] * r * r) * 0.5;
              p[o] += imp * nx; p[o + 1] += imp * ny;
              p[q] -= imp * nx; p[q + 1] -= imp * ny;
            }
          }
          k = next[k];
        }
      }
    }
  }
  for (i = 0; i < FN; i++) {
    o = i * FSTRIDE;
    cx = fClamp((p[o] / FCELL) | 0, 0, FGW - 1);
    cy = fClamp((p[o + 1] / FCELL) | 0, 0, FGH - 1);
    for (var y4 = cy - 1; y4 <= cy + 1; y4++) {
      if (y4 < 0 || y4 >= FGH) continue;
      for (var x4 = cx - 1; x4 <= cx + 1; x4++) {
        if (x4 < 0 || x4 >= FGW) continue;
        k = head[y4 * FGW + x4];
        while (k !== -1) {
          if (k > i) {
            q = k * FSTRIDE;
            dx = p[o] - p[q]; dy = p[o + 1] - p[q + 1];
            d2 = dx * dx + dy * dy;
            if (d2 < FH2 && d2 > 0.000001) {
              d = Math.sqrt(d2); r = 1 - d / FH;
              nx = dx / d; ny = dy / d;
              u = (p[o + 2] - p[q + 2]) * nx + (p[o + 3] - p[q + 3]) * ny;
              if (u < 0) {
                imp = dt * r * (-FSIGMA * u + FBETA * u * u) * 0.5;
                visc[i * 2] += imp * nx; visc[i * 2 + 1] += imp * ny;
                visc[k * 2] -= imp * nx; visc[k * 2 + 1] -= imp * ny;
              }
            }
          }
          k = next[k];
        }
      }
    }
  }
  for (i = 0; i < FN; i++) {
    o = i * FSTRIDE;
    var vx = (p[o] - old[i * 2]) / dt + visc[i * 2];
    var vy = (p[o + 1] - old[i * 2 + 1]) / dt + visc[i * 2 + 1];
    var sp2 = vx * vx + vy * vy;
    if (sp2 > FMAXV * FMAXV) {
      var f = FMAXV / Math.sqrt(sp2); vx *= f; vy *= f;
    }
    var x = p[o], y = p[o + 1];
    if (x < FMARGIN) { x = FMARGIN; vx = -vx * FREST; }
    else if (x > FCW - FMARGIN) { x = FCW - FMARGIN; vx = -vx * FREST; }
    if (y < FMARGIN) { y = FMARGIN; vy = -vy * FREST; }
    else if (y > FCH - FMARGIN) { y = FCH - FMARGIN; vy = -vy * FREST; }
    p[o] = x; p[o + 1] = y; p[o + 2] = vx; p[o + 3] = vy;
  }
  s.tick++;
  return s;
}

/* Inject a velocity field near (cx, cy): radial burst plus directional stir. */
function fPerturb(s, cx, cy, dirX, dirY, radius) {
  var p = s.p, n = 0, i, o;
  if (!(radius > 0)) radius = 70;
  var r2 = radius * radius;
  for (i = 0; i < FN; i++) {
    o = i * FSTRIDE;
    var dx = p[o] - cx, dy = p[o + 1] - cy, d2 = dx * dx + dy * dy;
    if (d2 > r2) continue;
    var d = Math.sqrt(d2), fall = 1 - d / radius;
    var rx = d > 0.001 ? dx / d : 1, ry = d > 0.001 ? dy / d : 0;
    p[o + 2] += (dirX * 0.8 + rx * 110) * fall;
    p[o + 3] += (dirY * 0.8 + ry * 110) * fall;
    n++;
  }
  return n;
}

/* Demo gravity: constant magnitude, slowly rotating direction. */
function fDemoGravity(tick) {
  var a = tick * FDEMO_TURN;
  return [FGRAV * Math.cos(a), FGRAV * Math.sin(a)];
}

/* IMU sample (m/s^2) -> lateral gravity; null when no sensor / not ready. */
function fImuGravity(sample) {
  if (!sample || typeof sample.ax !== 'number' || typeof sample.ay !== 'number') return null;
  if (!isFinite(sample.ax) || !isFinite(sample.ay)) return null;
  return [sample.ax * FIMU_GAIN, sample.ay * FIMU_GAIN + FIMU_BIAS];
}

/* GAME UI */
/* r227 adaptive wrappers: authored on a 480 logical canvas; on a 466 round
 * screen all geometry and canvas drawing are scaled to the native viewport. */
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
  if (c.__r227Ctx) return c.__r227Ctx;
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
  w.text = function (x, y, str, col, sz) { return c.text(__A_SX(x), __A_SY(y), str, col, sz); };
  c.__r227Ctx = w;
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
function __A_View(p, kids) { return View(__A_style(p), kids); }
function __A_Text(p, kids) { return Text(__A_style(p), kids); }
function __A_Button(p, kids) { return Button(__A_style(p), kids); }

var fs = fState(27319);
var sroot = __A_View({ style: { width: FCW, height: FCH, background: PBG, scroll: 'none' } });
var sframe = signal(0), sMode = signal('AUTO'), sInfo = signal('N=' + FN);
var paused = false, stimer = null, painted = false, lastBox = null;
var gestureMode = false, gx = 0, gy = FGRAV, tickCount = 0;
var perfCount = 0, perfSum = 0, perfMax = 0;

function fFullBox() { return { x: 0, y: 0, w: FCW, h: FCH }; }
function fCurrentBox() {
  var minx = FCW, miny = FCH, maxx = 0, maxy = 0, p = fs.p, i, o, x, y;
  for (i = 0; i < FN; i++) {
    o = i * FSTRIDE; x = p[o]; y = p[o + 1];
    if (x - FRAD - 1 < minx) minx = x - FRAD - 1;
    if (y - FRAD - 1 < miny) miny = y - FRAD - 1;
    if (x + FRAD + 1 > maxx) maxx = x + FRAD + 1;
    if (y + FRAD + 1 > maxy) maxy = y + FRAD + 1;
  }
  return { x: minx, y: miny, w: maxx - minx, h: maxy - miny };
}
function fUnion(a, b) {
  var x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x: x, y: y, w: Math.max(a.x + a.w, b.x + b.w) - x,
    h: Math.max(a.y + a.h, b.y + b.h) - y };
}
function fSnap(r) {
  var x = fClamp(Math.round(r.x), 0, FCW - 1), y = fClamp(Math.round(r.y), 0, FCH - 1);
  return { x: x, y: y, w: fClamp(Math.round(r.x + r.w) - x, 1, FCW - x),
    h: fClamp(Math.round(r.y + r.h) - y, 1, FCH - y) };
}

var scene = __A_Canvas({ parent: sroot, width: FCW, height: FCH,
  style: { position: 'absolute', x: 0, y: 0 }, onDraw: function (ctx) {
    sframe();
    var now = fCurrentBox();
    var area = painted ? fSnap(fUnion(lastBox, now)) : fFullBox();
    ctx.fillColor(PBG); ctx.fillRect(area.x, area.y, area.w, area.h);
    var p = fs.p;
    for (var i = 0; i < FN; i++) {
      var o = i * FSTRIDE;
      ctx.fillCircle(Math.round(p[o]), Math.round(p[o + 1]), FRAD, PPAL[i % PPAL.length]);
    }
    painted = true; lastBox = now;
    return [area];
  } });

__A_Text({ parent: sroot, text: 'SPH FLUID',
  style: { position: 'absolute', x: 44, y: 32, width: 392, height: 28, fontSize: 20, color: '#F2F7FB', borderRadius: 0 } });
__A_Text({ parent: sroot, text: function () { return sMode() + '  ' + sInfo(); },
  style: { position: 'absolute', x: 44, y: 62, width: 392, height: 24, fontSize: 16, color: '#40D8B0', borderRadius: 0 } });
__A_Text({ parent: sroot, text: 'SWIPE=GRAVITY  DRAG=STIR  TAP=BURST',
  style: { position: 'absolute', x: 44, y: 86, width: 392, height: 22, fontSize: 13, color: '#9EB3C6', borderRadius: 0 } });
__A_Button({ parent: sroot, title: 'STIR', onPress: function () { stirRandom(); },
  style: { position: 'absolute', x: 44, y: 396, width: 190, height: 48, background: '#1F2C3D', borderRadius: 8, fontSize: 16, color: '#F2F7FB' } });
__A_Button({ parent: sroot, title: 'MODE', onPress: function () { toggleMode(); },
  style: { position: 'absolute', x: 246, y: 396, width: 190, height: 48, background: '#1F2C3D', borderRadius: 8, fontSize: 16, color: '#F2F7FB' } });

function stirRandom() {
  fPerturb(fs, FCW / 2, FCH / 2,
    (Math.random() - 0.5) * 260, (Math.random() - 0.5) * 260, FCH * 0.55);
  sframe.set(sframe() + 1);
}
function toggleMode() {
  gestureMode = !gestureMode;
  sMode.set(gestureMode ? 'GESTURE' : 'AUTO');
  if (gestureMode) { gx = 0; gy = FGRAV; }
  sframe.set(sframe() + 1);
}
function setGravityDir(dir) {
  gestureMode = true;
  if (dir === 'left') { gx = -FGRAV; gy = 0; }
  else if (dir === 'right') { gx = FGRAV; gy = 0; }
  else if (dir === 'up') { gx = 0; gy = -FGRAV; }
  else { gx = 0; gy = FGRAV; }
  sMode.set('GESTURE');
}
lume.gesture.on(sroot, 'tap', function (e) {
  fPerturb(fs, e.x, e.y, 0, 0, 80);
  sframe.set(sframe() + 1);
});
lume.gesture.on(sroot, 'swipe', function (e) {
  var dir = e.dir;
  if (!dir) {
    var ax = Math.abs(e.dx || 0), ay = Math.abs(e.dy || 0);
    dir = ax >= ay ? ((e.dx || 0) > 0 ? 'right' : 'left') : ((e.dy || 0) > 0 ? 'down' : 'up');
  }
  setGravityDir(dir);
  fPerturb(fs, e.x, e.y, (e.dx || 0) * 0.6, (e.dy || 0) * 0.6, 90);
  sframe.set(sframe() + 1);
});
lume.gesture.on(sroot, 'pan', function (e) {
  fPerturb(fs, e.x, e.y, (e.dx || 0) * 0.5, (e.dy || 0) * 0.5, 85);
  sframe.set(sframe() + 1);
});

function imuSample() {
  try { if (lume.imu && typeof lume.imu.read === 'function') return lume.imu.read(); } catch (e) { /* no IMU */ }
  return null;
}
function fluidTick() {
  if (paused) return;
  var t0 = Date.now(), imu = imuSample(), m = fImuGravity(imu);
  if (gestureMode) {
    sMode.set('GESTURE');
  } else if (m) {
    gx = m[0]; gy = m[1];
    sMode.set('AUTO IMU');
  } else {
    var d = fDemoGravity(tickCount);
    gx = d[0]; gy = d[1];
    sMode.set('AUTO DEMO');
  }
  fStep(fs, gx, gy, FDT);
  tickCount++;
  sInfo.set('N=' + FN + '  T=' + tickCount);
  sframe.set(sframe() + 1);
  var cost = Date.now() - t0;
  perfCount++; perfSum += cost; perfMax = Math.max(perfMax, cost);
  if (perfCount === 25) {
    lume.log('SPH PERF js_avg_ms=' + (perfSum / 25).toFixed(2) + ' js_max_ms=' + perfMax + ' n=' + FN);
    perfCount = 0; perfSum = 0; perfMax = 0;
  }
}
function startTimer() { if (stimer === null) stimer = lume.system.setInterval(fluidTick, 50); }
function stopTimer() { if (stimer !== null) lume.system.clearInterval(stimer); stimer = null; }

lume.app.onStart(function () { startTimer(); });
lume.app.onPause(function () { paused = true; stopTimer(); });
lume.app.onResume(function () { paused = false; startTimer(); });
globalThis.fluidSph = { state: fs, step: fStep, perturb: fPerturb,
  gravity: setGravityDir, count: FN, tick: function () { return tickCount; } };
lume.log('SPH READY n=' + FN + ' h=' + FH + ' imu=' + (imuSample() ? 'present' : 'absent'));
startTimer();
