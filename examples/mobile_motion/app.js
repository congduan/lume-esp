/* Lume r292 - Mobile Motion Showcase (pure JS app: signals + Canvas).
 * Four phone-grade interactive motion patterns driven by a single 16 ms
 * (60 Hz target) integer fixed-point (Q8 = 256) loop:
 *   0 LIST   : vertical card list with 1:1 follow-finger drag, inertial
 *              deceleration and hyperbolic overscroll rubber-band bounce.
 *   1 DRAWER : edge-swipe sidebar with 1:1 tracking, velocity/halfway snap,
 *              depth parallax and quantized backdrop dimming.
 *   2 PRESS  : tactile button scale + opacity + radial ripple driven by
 *              signals and integer interpolation (no system transition).
 *   3 PAGER  : horizontal follow-finger page switcher with snap spring and
 *              integer RGB crossfade (same (s*a + d*(256-a) + 128) >> 8 blend
 *              formula as r291 lume_raster_blend; r291's native C snapshot
 *              crossfade runs automatically at app-to-app reload boundaries).
 *
 * Layout: all interactive controls and text live inside the round-466 safe
 * square ([76, 404] x [76, 404] in 480 logical coords; scaled via r227
 * adaptive wrappers on native 466x466 screens). All touch targets >= 48x48
 * even after 466/480 scaling. All UI strings are ASCII-only.
 *
 * Dirty-rect discipline:
 *   - Canvas is 328x212 (69,536 px = 30% of 480x480; double-buffered PSRAM
 *     278,144 B vs 921,600 B pool).
 *   - When all motion settles, tick() skips signal writes and redraws (0 idle
 *     draw calls).
 *   - Per-scene dirty rects repaint only the moved/changed bands (swept drawer
 *     edge, button+ripple union box, pager cards vs dot strip).
 *
 * Conservative global script: var / function only, no import / export. */

/* ---------------- pure integer motion engine (host-testable) -------------- */
var MM_FP = 256;            /* Q8 fixed-point unit (1.0 = 256) */
var MM_TICK_MS = 16;        /* single 60 Hz animation loop tick (ms) */
var MM_STAGE_X = 76;        /* round-466 safe square x0 (480 logical) */
var MM_STAGE_Y = 132;       /* canvas stage y0 below header + hint */
var MM_STAGE_W = 328;       /* 404 - 76 = 328 px (safe width) */
var MM_STAGE_H = 212;       /* 344 - 132 = 212 px (canvas area = 69,536 px) */

/* Scene 0 (LIST) physics constants:
 * - Deceleration: Apple WWDC 2018 Session 803 (Designing Fluid Interfaces)
 *   UIScrollView.DecelerationRate.normal = 0.998 / ms.
 *   Over 16 ms: 0.998^16 = 0.9685 -> 248 / 256 = 0.96875.
 * - Rubber-band coefficient: public iOS UIScrollView hyperbolic resistance
 *   c = 0.55 -> 141 / 256 = 0.5508, capped at 64 px max pull.
 * - Boundary bounce spring: semi-implicit Euler matching Android SpringForce
 *   STIFFNESS_LOW / iOS ~260 ms bounce-back (k = 44/256, damp = 180/256 ->
 *   lightly underdamped zeta ~ 0.86, settles cleanly in ~18 frames). */
var MM_LIST_FRICTION_Q8 = 248;
var MM_RUBBER_C_Q8 = 141;
var MM_OVERSCROLL_MAX = 64;
var MM_SPRING_K_Q8 = 20;
var MM_SPRING_DAMP_Q8 = 184;
var MM_VEL_STOP_Q8 = 24;        /* < 0.09 px/frame -> snap to 0 */
var MM_POS_STOP_Q8 = 64;        /* < 0.25 px error -> snap to target */
var MM_CARD_H = 52;
var MM_CARD_GAP = 10;
var MM_CARD_PAD = 8;
var MM_CARD_COUNT = 6;
var MM_LIST_CONTENT_H = MM_CARD_PAD * 2 + MM_CARD_COUNT * MM_CARD_H + (MM_CARD_COUNT - 1) * MM_CARD_GAP;
var MM_LIST_MAX_Y = MM_LIST_CONTENT_H - MM_STAGE_H; /* 176 px */

/* Scene 1 (DRAWER) physics constants:
 * - Drawer width = 216 px (~66% of 328 px stage, Material 3 narrow drawer).
 * - Snap threshold = 50% (108 px) or flick >= 6 px/frame (~375 px/s, matching
 *   Android ViewConfiguration minimum fling velocity ~400 dp/s).
 * - Ease-out factor = 64/256 (0.25 per 16 ms frame -> 90% in 8 frames / 128 ms). */
var MM_DRAWER_W = 216;
var MM_DRAWER_EDGE_PX = 108;
var MM_DRAWER_SNAP_PX = 108;
var MM_DRAWER_FLICK_Q8 = 6 * MM_FP;
var MM_DRAWER_EASE_Q8 = 64;

/* Scene 2 (PRESS) physics constants:
 * - Tactile scale: Apple HIG / SwiftUI press scale 0.92 -> 235/256 (91.8%).
 * - Ripple expansion: Material 3 ripple ~225 ms (14 frames to R=112 px -> 8 px/tick).
 * - Opacity fade: Material 3 150-225 ms fade (224 -> 0 at -14/tick = 16 frames). */
var MM_BTN_CX = 164;
var MM_BTN_CY = 88;
var MM_BTN_W = 212;
var MM_BTN_H = 78;
var MM_SCALE_REST_Q8 = 256;
var MM_SCALE_DOWN_Q8 = 235;
var MM_RIPPLE_MAX_R = 72;
var MM_RIPPLE_STEP = 6;
var MM_RIPPLE_FADE = 14;

/* Scene 3 (PAGER) physics constants:
 * - Snap threshold = 35% of stage width (115 px, iOS/ViewPager2 convention)
 *   or flick >= 5 px/frame (~312 px/s). */
var MM_PAGE_W = MM_STAGE_W;
var MM_PAGE_SNAP_PX = 115;
var MM_PAGE_FLICK_Q8 = 5 * MM_FP;

/* Symmetric integer Q8 multiply: always truncates toward zero so negative
 * velocities/displacements converge to 0 instead of stalling at -1. */
function mmMulQ8(v, k) {
  return v >= 0 ? ((v * k) >> 8) : (-(((-v) * k) >> 8) | 0);
}
function mmClamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
function mmAbs(v) { return v < 0 ? -v : v; }

/* Integer hyperbolic rubber-band curve: c = 141/256 (~0.55), limit = 64 px. */
function mmRubber(overshootPx) {
  var sign = overshootPx < 0 ? -1 : 1;
  var d = mmAbs(overshootPx);
  if (d === 0) return 0;
  var num = d * MM_RUBBER_C_Q8 * MM_OVERSCROLL_MAX;
  var den = MM_OVERSCROLL_MAX * MM_FP + MM_RUBBER_C_Q8 * d;
  var res = (num / den) | 0;
  if (res > MM_OVERSCROLL_MAX) res = MM_OVERSCROLL_MAX;
  return sign * res;
}

/* Integer RGB linear blend matching r291 lume_raster_blend rounding:
 * (src * a + dst * (256 - a) + 128) >> 8, alpha in [0, 256]. */
function mmBlendHex(c0, c1, alphaQ8) {
  var a = mmClamp(alphaQ8 | 0, 0, 256);
  var inv = 256 - a;
  var r0 = (c0 >> 16) & 255, g0 = (c0 >> 8) & 255, b0 = c0 & 255;
  var r1 = (c1 >> 16) & 255, g1 = (c1 >> 8) & 255, b1 = c1 & 255;
  var r = (r0 * inv + r1 * a + 128) >> 8;
  var g = (g0 * inv + g1 * a + 128) >> 8;
  var b = (b0 * inv + b1 * a + 128) >> 8;
  return (r << 16) | (g << 8) | b;
}

function mmCreateState() {
  return {
    scene: 0,
    settled: true,
    tickCount: 0,
    /* Scene 0: LIST */
    listY: 0,           /* Q8 scroll offset (0 .. MM_LIST_MAX_Y*256) */
    listVy: 0,          /* Q8 px/tick */
    listDrag: false,
    listDragStartY: 0,  /* raw scroll px at drag start */
    listLastDy: 0,
    /* Scene 1: DRAWER */
    drawerX: 0,         /* Q8 px (0 .. MM_DRAWER_W*256) */
    drawerTarget: 0,    /* 0 or MM_DRAWER_W*256 */
    drawerVx: 0,        /* last drag velocity Q8 */
    drawerDrag: false,
    drawerDragStartX: 0,
    drawerLastDx: 0,
    drawerItem: 0,      /* active nav row 0..2 */
    /* Scene 2: PRESS */
    pressHeld: false,
    pressCount: 0,
    scaleQ8: MM_SCALE_REST_Q8,
    scaleV: 0,          /* Q8 velocity for spring release */
    alphaQ8: 0,         /* 0..255 press overlay / ripple opacity */
    rippleR: 0,         /* px radius */
    rippleX: MM_BTN_CX,
    rippleY: MM_BTN_CY,
    rippleActive: false,
    /* Scene 3: PAGER */
    pageX: 0,           /* Q8 offset: 0 = Page 0, MM_PAGE_W*256 = Page 1 */
    pageVx: 0,          /* Q8 px/tick */
    pageTarget: 0,      /* 0 or 1 */
    pageDrag: false,
    pageDragStartX: 0,
    pageLastDx: 0
  };
}

function mmSwitchScene(st, idx) {
  var next = mmClamp(idx | 0, 0, 3);
  st.scene = next;
  st.listDrag = false;
  st.drawerDrag = false;
  st.pageDrag = false;
  st.pressHeld = false;
  st.settled = false;
  return st;
}

/* ---- Scene 0 handlers ---- */
function mmListPanStart(st, dy) {
  st.listDrag = true;
  st.listVy = 0;
  st.listDragStartY = st.listY >> 8;
  st.listLastDy = dy | 0;
  st.settled = false;
}
function mmListPanMove(st, dy) {
  dy = dy | 0;
  var step = dy - st.listLastDy;
  st.listLastDy = dy;
  /* Exponential moving average on drag velocity (0.5 old + 0.5 new) in Q8 */
  st.listVy = (st.listVy >> 1) + ((-step * MM_FP) >> 1);
  var raw = st.listDragStartY - dy;
  var disp;
  if (raw < 0) disp = mmRubber(raw);
  else if (raw > MM_LIST_MAX_Y) disp = MM_LIST_MAX_Y + mmRubber(raw - MM_LIST_MAX_Y);
  else disp = raw;
  st.listY = disp * MM_FP;
  st.settled = false;
}
function mmListPanEnd(st) {
  st.listDrag = false;
  var maxY = MM_LIST_MAX_Y * MM_FP;
  if (st.listY < 0 || st.listY > maxY) {
    /* Releasing from overscroll hands control straight to the boundary spring */
    st.listVy = 0;
  } else {
    st.listVy = mmClamp(st.listVy, -40 * MM_FP, 40 * MM_FP);
  }
  st.settled = false;
}
function mmListTap(st, localY) {
  /* Tap near top/bottom nudges the list with an inertial impulse so even
   * single-click users experience momentum scrolling immediately. */
  var impulse = localY < (MM_STAGE_H >> 1) ? -14 * MM_FP : 14 * MM_FP;
  st.listVy = impulse;
  st.settled = false;
}

/* ---- Scene 1 handlers ---- */
function mmDrawerToggle(st) {
  st.drawerDrag = false;
  st.drawerTarget = st.drawerTarget > 0 ? 0 : MM_DRAWER_W * MM_FP;
  st.settled = false;
}
function mmDrawerPanStart(st, localX, dx) {
  var openPx = st.drawerX >> 8;
  /* Allow drag when already open, or starting near left edge, or rightward pull */
  if (openPx > 8 || localX <= MM_DRAWER_EDGE_PX || dx > 0) {
    st.drawerDrag = true;
    st.drawerDragStartX = openPx;
    st.drawerLastDx = dx | 0;
    st.drawerVx = 0;
    st.settled = false;
  }
}
function mmDrawerPanMove(st, dx) {
  if (!st.drawerDrag) return;
  dx = dx | 0;
  var step = dx - st.drawerLastDx;
  st.drawerLastDx = dx;
  st.drawerVx = (st.drawerVx >> 1) + ((step * MM_FP) >> 1);
  var nx = mmClamp(st.drawerDragStartX + dx, 0, MM_DRAWER_W);
  st.drawerX = nx * MM_FP;
  st.settled = false;
}
function mmDrawerPanEnd(st) {
  if (!st.drawerDrag) return;
  st.drawerDrag = false;
  var openPx = st.drawerX >> 8;
  var shouldOpen;
  if (st.drawerVx >= MM_DRAWER_FLICK_Q8) shouldOpen = true;
  else if (st.drawerVx <= -MM_DRAWER_FLICK_Q8) shouldOpen = false;
  else shouldOpen = openPx >= MM_DRAWER_SNAP_PX;
  st.drawerTarget = shouldOpen ? MM_DRAWER_W * MM_FP : 0;
  st.settled = false;
}
function mmDrawerTap(st, localX, localY) {
  var openPx = st.drawerX >> 8;
  if (openPx > 24) {
    if (localX > openPx) {
      st.drawerTarget = 0;
    } else if (localY >= 56 && localY < 194) {
      st.drawerItem = mmClamp(((localY - 56) / 46) | 0, 0, 2);
      st.drawerTarget = 0;
    } else {
      st.drawerTarget = 0;
    }
  } else {
    st.drawerTarget = MM_DRAWER_W * MM_FP;
  }
  st.settled = false;
}

/* ---- Scene 2 handlers ---- */
function mmPressTrigger(st, localX, localY, hold) {
  st.pressHeld = !!hold;
  st.pressCount++;
  /* Clamp ripple origin inside button rect so visual stays crisp */
  var bx0 = MM_BTN_CX - (MM_BTN_W >> 1), by0 = MM_BTN_CY - (MM_BTN_H >> 1);
  st.rippleX = mmClamp(localX | 0, bx0 + 12, bx0 + MM_BTN_W - 12);
  st.rippleY = mmClamp(localY | 0, by0 + 12, by0 + MM_BTN_H - 12);
  /* r301: press/ripple/scale are native lume.anim on View nodes; the Q8
   * signal+timer state is retired for Scene 2 and kept only for telemetry. */
  st.rippleR = 0;
  st.alphaQ8 = 0;
  st.scaleQ8 = MM_SCALE_REST_Q8;
  st.scaleV = 0;
  st.settled = true;
  runNativePress(st.rippleX, st.rippleY, !!hold);
}
function mmPressRelease(st) {
  if (!st.pressHeld) return;
  st.pressHeld = false;
  st.settled = true;
  runNativeRelease();
}

/* ---- Scene 3 handlers ---- */
function mmPageToggle(st) {
  st.pageDrag = false;
  st.pageTarget = st.pageTarget === 0 ? 1 : 0;
  st.settled = false;
}
function mmPagePanStart(st, dx) {
  st.pageDrag = true;
  st.pageDragStartX = st.pageX >> 8;
  st.pageLastDx = dx | 0;
  st.pageVx = 0;
  st.settled = false;
}
function mmPagePanMove(st, dx) {
  if (!st.pageDrag) return;
  dx = dx | 0;
  var step = dx - st.pageLastDx;
  st.pageLastDx = dx;
  st.pageVx = (st.pageVx >> 1) + ((-step * MM_FP) >> 1);
  var raw = st.pageDragStartX - dx;
  var disp;
  if (raw < 0) disp = mmRubber(raw);
  else if (raw > MM_PAGE_W) disp = MM_PAGE_W + mmRubber(raw - MM_PAGE_W);
  else disp = raw;
  st.pageX = disp * MM_FP;
  st.settled = false;
}
function mmPagePanEnd(st) {
  if (!st.pageDrag) return;
  st.pageDrag = false;
  var curPx = st.pageX >> 8;
  var startPage = st.pageTarget;
  if (st.pageVx >= MM_PAGE_FLICK_Q8) st.pageTarget = 1;
  else if (st.pageVx <= -MM_PAGE_FLICK_Q8) st.pageTarget = 0;
  else if (startPage === 0) st.pageTarget = curPx >= MM_PAGE_SNAP_PX ? 1 : 0;
  else st.pageTarget = curPx <= (MM_PAGE_W - MM_PAGE_SNAP_PX) ? 0 : 1;
  st.settled = false;
}

/* ---- Single-tick integer physics step (returns true if visuals changed) -- */
function mmStep(st) {
  st.tickCount++;
  var changed = false;

  if (st.scene === 0) {
    if (st.listDrag) {
      st.settled = false;
      return true;
    }
    var minY = 0, maxY = MM_LIST_MAX_Y * MM_FP;
    var bound = st.listY < minY ? minY : (st.listY > maxY ? maxY : -1);
    if (bound >= 0) {
      /* Critically-damped overscroll spring bounce back to boundary (no
       * fly-out past bound into free inertial glide, matching iOS UIScrollView). */
      var prevY = st.listY;
      var disp = prevY - bound;
      var acc = -mmMulQ8(disp, MM_SPRING_K_Q8);
      st.listVy = mmMulQ8(st.listVy + acc, MM_SPRING_DAMP_Q8);
      st.listY = prevY + st.listVy;
      var crossed = (prevY < bound && st.listY >= bound) || (prevY > bound && st.listY <= bound);
      if (crossed || (mmAbs(st.listY - bound) <= MM_POS_STOP_Q8 && mmAbs(st.listVy) <= MM_VEL_STOP_Q8)) {
        st.listY = bound;
        st.listVy = 0;
        st.settled = true;
      } else {
        st.settled = false;
      }
      changed = true;
    } else if (st.listVy !== 0) {
      /* Free inertial glide with iOS-like 0.998^16 = 248/256 decay */
      st.listY = st.listY + st.listVy;
      st.listVy = mmMulQ8(st.listVy, MM_LIST_FRICTION_Q8);
      /* Entering overscroll damps excess momentum immediately */
      if (st.listY < minY || st.listY > maxY) {
        st.listVy = st.listVy >> 1;
      }
      if (mmAbs(st.listVy) <= MM_VEL_STOP_Q8 && st.listY >= minY && st.listY <= maxY) {
        st.listVy = 0;
        st.settled = true;
      } else {
        st.settled = false;
      }
      changed = true;
    } else {
      st.settled = true;
    }
    return changed;
  }

  if (st.scene === 1) {
    if (st.drawerDrag) {
      st.settled = false;
      return true;
    }
    var diff = st.drawerTarget - st.drawerX;
    if (diff !== 0) {
      if (mmAbs(diff) <= MM_POS_STOP_Q8) {
        st.drawerX = st.drawerTarget;
        st.settled = true;
      } else {
        var step = mmMulQ8(diff, MM_DRAWER_EASE_Q8);
        if (step === 0) step = diff > 0 ? MM_POS_STOP_Q8 : -MM_POS_STOP_Q8;
        st.drawerX = st.drawerX + step;
        st.settled = false;
      }
      changed = true;
    } else {
      st.settled = true;
    }
    return changed;
  }

  if (st.scene === 2) {
    /* r301: the 16 ms JS physics/timer loop is retired for this scene.
     * Scale, ripple diffusion and opacity now run on the ON renderer via
     * lume.anim (ANIMATE op + completion token); no signal write per tick. */
    st.settled = true;
    return false;
  }

  /* Scene 3: PAGER */
  if (st.pageDrag) {
    st.settled = false;
    return true;
  }
  var pTarget = st.pageTarget * MM_PAGE_W * MM_FP;
  var pDisp = st.pageX - pTarget;
  if (pDisp !== 0 || st.pageVx !== 0) {
    var pAcc = -mmMulQ8(pDisp, MM_SPRING_K_Q8);
    st.pageVx = mmMulQ8(st.pageVx + pAcc, MM_SPRING_DAMP_Q8);
    st.pageX = st.pageX + st.pageVx;
    if (mmAbs(st.pageX - pTarget) <= MM_POS_STOP_Q8 && mmAbs(st.pageVx) <= MM_VEL_STOP_Q8) {
      st.pageX = pTarget;
      st.pageVx = 0;
      st.settled = true;
    } else {
      st.settled = false;
    }
    changed = true;
  } else {
    st.settled = true;
  }
  return changed;
}

/* GAME UI */
/* r227 adaptive wrappers: authored on 480 logical coords; scales cleanly on
 * native 466x466 round screens. All interactive controls stay inside the
 * round-466 safe square [76, 404] x [76, 404]. */
var SW = (typeof __lumeScreen !== 'undefined' && __lumeScreen && __lumeScreen.w > 0) ? __lumeScreen.w : 480;
var SH = (typeof __lumeScreen !== 'undefined' && __lumeScreen && __lumeScreen.h > 0) ? __lumeScreen.h : 480;
var __A_ADAPT = SW !== 480 || SH !== 480;
var __A_KX = SW / 480, __A_KY = SH / 480;
function __A_SX(v) { return Math.round(v * __A_KX); }
function __A_SY(v) { return Math.round(v * __A_KY); }
function __A_UNX(v) { return __A_ADAPT ? Math.round(v * 480 / SW) : Math.round(v); }
function __A_UNY(v) { return __A_ADAPT ? Math.round(v * 480 / SH) : Math.round(v); }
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
  w.clear = function () { return c.clear(); };
  w.fillColor = function (x) { return c.fillColor(x); };
  w.fillRect = function (x, y, ww, hh) { return c.fillRect(__A_SX(x), __A_SY(y), __A_SX(ww), __A_SY(hh)); };
  w.line = function (a, b, d, e, col, wd) { return c.line(__A_SX(a), __A_SY(b), __A_SX(d), __A_SY(e), col, wd); };
  w.circle = function (x, y, r, col) { return c.circle(__A_SX(x), __A_SY(y), __A_SX(r), col); };
  w.fillCircle = function (x, y, r, col) { return c.fillCircle(__A_SX(x), __A_SY(y), __A_SX(r), col); };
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
      var x = mmClamp(__A_SX(r.x), 0, cw - 1);
      var y = mmClamp(__A_SY(r.y), 0, ch - 1);
      return { x: x, y: y, w: mmClamp(__A_SX(r.w), 1, cw - x), h: mmClamp(__A_SY(r.h), 1, ch - y) };
    }
    return Array.isArray(d) ? d.map(rect) : rect(d);
  };
  return Canvas(o);
}
function __A_View(p, kids) { return View(__A_style(p), kids); }
function __A_Text(p, kids) { return Text(__A_style(p), kids); }
function __A_Button(p, kids) { return Button(__A_style(p), kids); }

/* DESIGN-TOKENS.md palette (AMOLED dark) */
var COL_BG0 = 0x000000;
var COL_BG1 = 0x0D1420;
var COL_BG2 = 0x16202E;
var COL_BG3 = 0x1F2C3D;
var COL_TEXT_HI = 0xF2F7FB;
var COL_TEXT_MID = 0x9EB3C6;
var COL_TEXT_LOW = 0x5C7794;
var COL_ACCENT = 0x40D8B0;
var COL_ACCENT_DEEP = 0x117B69;
var COL_WARN = 0xFFD78E;
var COL_DANGER = 0xFF6B79;
var COL_INFO = 0x5B9DF7;

var LIST_CARDS = [
  { title: 'INERTIA ENGINE', sub: 'DECEL 0.998/MS', badge: '60HZ', bar: 92, col: COL_ACCENT },
  { title: 'RUBBER BOUNCE',  sub: 'HYPERBOLIC 0.55', badge: 'Q8',   bar: 78, col: COL_INFO },
  { title: 'DIRTY BANDS',    sub: 'PARTIAL BLIT',    badge: 'FAST', bar: 86, col: COL_WARN },
  { title: 'EDGE DRAWER',    sub: 'FLING SNAP 50%',  badge: 'PULL', bar: 70, col: COL_ACCENT },
  { title: 'RIPPLE SCALE',   sub: 'SIGNAL INTERP',   badge: '92%',  bar: 84, col: COL_DANGER },
  { title: 'PAGE CROSSFADE', sub: 'INTEGER BLEND',   badge: '2PG',  bar: 95, col: COL_INFO }
];

var DRAWER_NAV = ['FEED MOTION', 'DRAWER SNAP', 'FRAME STATS'];
var SCENE_HINTS = [
  'DRAG UP/DOWN FOR INERTIA & BOUNCE',
  'DRAG RIGHT FROM EDGE OR TAP TOGGLE',
  'TAP OR HOLD FOR SCALE & RIPPLE',
  'DRAG LEFT/RIGHT OR TAP TO SWITCH'
];

var st = mmCreateState();
var sScene = signal(0);
var sFrame = signal(0);
var sStatus = signal('LIST y=0');
var sHint = signal(SCENE_HINTS[0]);

var paintedScene = -1;
var prevDrawerPx = 0;
var prevDrawerDimBucket = 0;
var prevPressBox = null;
var prevPagePx = 0;
var timerId = null;
var paused = false;
var perfTicks = 0, perfSumMs = 0, perfMaxMs = 0;

/* Clipped integer rect drawing so no draw op ever escapes [0, W] x [0, H]. */
function drawClipRect(ctx, col, x, y, w, h, clip) {
  var x0 = x | 0, y0 = y | 0, x1 = (x + w) | 0, y1 = (y + h) | 0;
  var cx0 = clip ? clip.x : 0, cy0 = clip ? clip.y : 0;
  var cx1 = clip ? clip.x + clip.w : MM_STAGE_W, cy1 = clip ? clip.y + clip.h : MM_STAGE_H;
  if (x0 < cx0) x0 = cx0;
  if (y0 < cy0) y0 = cy0;
  if (x1 > cx1) x1 = cx1;
  if (y1 > cy1) y1 = cy1;
  if (x1 <= x0 || y1 <= y0) return;
  ctx.fillColor(col);
  ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
}

function drawSafeText(ctx, x, y, str, col, clip) {
  var xi = x | 0, yi = y | 0;
  var cLeft = clip ? clip.x : 0;
  var cRight = clip ? (clip.x + clip.w) : MM_STAGE_W;
  var cTop = clip ? clip.y : 0;
  var cBot = clip ? (clip.y + clip.h) : MM_STAGE_H;
  if (yi < 2 || yi > MM_STAGE_H - 16 || yi + 14 <= cTop || yi >= cBot) return;
  if (xi < cLeft || xi >= cRight - 8) return;
  var maxChars = ((cRight - xi - 4) / 8) | 0;
  if (maxChars <= 0) return;
  var out = str.length > maxChars ? str.slice(0, maxChars) : str;
  ctx.text(xi, yi, out, col);
}

function makeDirty(x, y, w, h) {
  var x0 = mmClamp(x | 0, 0, MM_STAGE_W - 1);
  var y0 = mmClamp(y | 0, 0, MM_STAGE_H - 1);
  var x1 = mmClamp((x + w) | 0, x0 + 1, MM_STAGE_W);
  var y1 = mmClamp((y + h) | 0, y0 + 1, MM_STAGE_H);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

function unionDirty(a, b) {
  if (!a) return b;
  if (!b) return a;
  var x0 = a.x < b.x ? a.x : b.x;
  var y0 = a.y < b.y ? a.y : b.y;
  var x1 = (a.x + a.w) > (b.x + b.w) ? (a.x + a.w) : (b.x + b.w);
  var y1 = (a.y + a.h) > (b.y + b.h) ? (a.y + a.h) : (b.y + b.h);
  return makeDirty(x0, y0, x1 - x0, y1 - y0);
}

function fullStage() { return { x: 0, y: 0, w: MM_STAGE_W, h: MM_STAGE_H }; }

/* ---- Scene 0 renderer: vertical card list + scrollbar ------------------- */
function renderList(ctx, full) {
  var dirty = full ? fullStage() : makeDirty(0, 0, MM_STAGE_W, MM_STAGE_H);
  drawClipRect(ctx, COL_BG1, 0, 0, MM_STAGE_W, MM_STAGE_H, dirty);
  var scrollPx = st.listY >> 8;

  /* Overscroll pull indicator band at top/bottom when stretched past bounds */
  if (scrollPx < 0) {
    var topGlow = mmClamp(-scrollPx, 2, 24);
    drawClipRect(ctx, COL_ACCENT_DEEP, 10, 2, MM_STAGE_W - 28, topGlow, dirty);
  } else if (scrollPx > MM_LIST_MAX_Y) {
    var botGlow = mmClamp(scrollPx - MM_LIST_MAX_Y, 2, 24);
    drawClipRect(ctx, COL_ACCENT_DEEP, 10, MM_STAGE_H - botGlow - 2, MM_STAGE_W - 28, botGlow, dirty);
  }

  for (var i = 0; i < MM_CARD_COUNT; i++) {
    var cy = MM_CARD_PAD + i * (MM_CARD_H + MM_CARD_GAP) - scrollPx;
    if (cy + MM_CARD_H <= 0 || cy >= MM_STAGE_H) continue;
    var c = LIST_CARDS[i];
    drawClipRect(ctx, COL_BG2, 8, cy, MM_STAGE_W - 24, MM_CARD_H, dirty);
    drawClipRect(ctx, c.col, 8, cy, 5, MM_CARD_H, dirty);
    /* Mini progress bar inside right half */
    var barW = ((c.bar * 72) / 100) | 0;
    drawClipRect(ctx, COL_BG3, 212, cy + 30, 72, 8, dirty);
    drawClipRect(ctx, c.col, 212, cy + 30, barW, 8, dirty);
    drawSafeText(ctx, 20, cy + 8, c.title, COL_TEXT_HI, dirty);
    drawSafeText(ctx, 20, cy + 28, c.sub, COL_TEXT_MID, dirty);
    drawSafeText(ctx, 240, cy + 8, c.badge, c.col, dirty);
  }

  /* Dynamic scrollbar thumb (compresses during overscroll like iOS) */
  var trackH = MM_STAGE_H - 16;
  var over = scrollPx < 0 ? -scrollPx : (scrollPx > MM_LIST_MAX_Y ? scrollPx - MM_LIST_MAX_Y : 0);
  var baseThumb = ((MM_STAGE_H * trackH) / MM_LIST_CONTENT_H) | 0;
  var thumbH = mmClamp(baseThumb - (over >> 1), 18, trackH);
  var clampedY = mmClamp(scrollPx, 0, MM_LIST_MAX_Y);
  var thumbY = 8 + (((clampedY * (trackH - thumbH)) / MM_LIST_MAX_Y) | 0);
  drawClipRect(ctx, COL_BG3, MM_STAGE_W - 10, 8, 4, trackH, dirty);
  drawClipRect(ctx, COL_ACCENT, MM_STAGE_W - 10, thumbY, 4, thumbH, dirty);
  return [dirty];
}

/* ---- Scene 1 renderer: edge drawer + quantized backdrop dim ------------- */
function renderDrawer(ctx, full) {
  var openPx = mmClamp(st.drawerX >> 8, 0, MM_DRAWER_W);
  /* Quantize backdrop dimming into 8 steps so tiny tail motion only repaints
   * the narrow moving edge band instead of the entire right backdrop. */
  var dimBucket = ((openPx * 8) / MM_DRAWER_W) | 0;
  var needFull = full || dimBucket !== prevDrawerDimBucket;
  var dirty;
  if (needFull) {
    dirty = fullStage();
  } else {
    var xMax = openPx > prevDrawerPx ? openPx : prevDrawerPx;
    dirty = makeDirty(0, 0, xMax + 6, MM_STAGE_H);
  }
  prevDrawerPx = openPx;
  prevDrawerDimBucket = dimBucket;

  var dimAlpha = (dimBucket * 24) | 0; /* 0..192 Q8 darkening */
  var bgMain = mmBlendHex(COL_BG1, COL_BG0, dimAlpha);
  var cardMain = mmBlendHex(COL_BG2, COL_BG0, dimAlpha);
  var pillMain = mmBlendHex(COL_BG3, COL_BG0, dimAlpha);
  var textMain = mmBlendHex(COL_TEXT_HI, COL_TEXT_LOW, dimAlpha);
  var subMain = mmBlendHex(COL_TEXT_MID, COL_BG1, dimAlpha);
  var parallax = openPx >> 3; /* 12.5% depth parallax */

  /* Right content area (backdrop), strictly clipped to [openPx, MM_STAGE_W) */
  if (openPx < MM_STAGE_W) {
    var backX = openPx > dirty.x ? openPx : dirty.x;
    var backX2 = dirty.x + dirty.w;
    var backClip = backX2 > backX ? { x: backX, y: dirty.y, w: backX2 - backX, h: dirty.h } : null;
    if (backClip) {
      drawClipRect(ctx, bgMain, openPx, 0, MM_STAGE_W - openPx, MM_STAGE_H, backClip);
      /* Left edge grab indicator when drawer is closed */
      if (openPx < 20) {
        drawClipRect(ctx, COL_ACCENT, 4, 72, 4, 68, backClip);
      }
      var cx = 20 + parallax;
      drawClipRect(ctx, cardMain, cx, 16, 286, 56, backClip);
      drawSafeText(ctx, cx + 12, 24, 'MAIN VIEWPORT', textMain, backClip);
      drawSafeText(ctx, cx + 12, 46, 'ACTIVE: ' + DRAWER_NAV[st.drawerItem], subMain, backClip);
      drawClipRect(ctx, cardMain, cx, 84, 286, 112, backClip);
      drawClipRect(ctx, pillMain, cx + 14, 102, 258, 22, backClip);
      drawClipRect(ctx, pillMain, cx + 14, 134, 192, 22, backClip);
      drawSafeText(ctx, cx + 14, 168, 'PULL RIGHT -> OPEN DRAWER', subMain, backClip);
    }
  }

  /* Sliding drawer panel + soft edge divider, strictly clipped to [0, openPx) */
  if (openPx > 0) {
    var drawX2 = openPx < (dirty.x + dirty.w) ? openPx : (dirty.x + dirty.w);
    var drawClip = drawX2 > dirty.x ? { x: dirty.x, y: dirty.y, w: drawX2 - dirty.x, h: dirty.h } : null;
    var shift = openPx - MM_DRAWER_W; /* -216 .. 0 */
    if (drawClip) {
      drawClipRect(ctx, COL_BG2, 0, 0, openPx, MM_STAGE_H, drawClip);
      /* Header inside drawer */
      drawClipRect(ctx, COL_BG3, 0, 0, openPx, 46, drawClip);
      if (shift + 22 >= 12 && shift + 32 <= openPx - 4) ctx.fillCircle(shift + 22, 23, 10, COL_ACCENT);
      drawSafeText(ctx, shift + 40, 16, 'LUME MENU', COL_TEXT_HI, drawClip);

      for (var i = 0; i < 3; i++) {
        var ry = 56 + i * 46;
        var active = i === st.drawerItem;
        drawClipRect(ctx, active ? COL_ACCENT_DEEP : COL_BG1, shift + 10, ry, MM_DRAWER_W - 20, 38, drawClip);
        if (active) drawClipRect(ctx, COL_ACCENT, shift + 10, ry, 4, 38, drawClip);
        drawSafeText(ctx, shift + 22, ry + 12, DRAWER_NAV[i], active ? COL_TEXT_HI : COL_TEXT_MID, drawClip);
      }
      /* Crisp right border */
      drawClipRect(ctx, COL_ACCENT, openPx - 2, 0, 2, MM_STAGE_H, drawClip);
    }
    if (openPx + 4 <= MM_STAGE_W) drawClipRect(ctx, COL_BG0, openPx, 0, 4, MM_STAGE_H, dirty);
  }
  return [dirty];
}

/* ---- Scene 2 renderer: static card + telemetry; motion is native ------- */
function renderPress(ctx, full) {
  /* r301: button/ripple/scale live on native View nodes animated by
   * lume.anim. The Canvas only paints the static card and telemetry frame. */
  var dirty = fullStage();
  drawClipRect(ctx, COL_BG1, 0, 0, MM_STAGE_W, MM_STAGE_H, dirty);
  drawClipRect(ctx, COL_BG2, 16, 12, MM_STAGE_W - 32, 146, dirty);
  var teleBox = makeDirty(24, 166, MM_STAGE_W - 48, 34);
  drawClipRect(ctx, COL_BG2, teleBox.x, teleBox.y, teleBox.w, teleBox.h, teleBox);
  var tele = 'TAPS ' + st.pressCount + '  NATIVE ANIM';
  drawSafeText(ctx, 36, 176, tele, COL_TEXT_HI, teleBox);
  return [dirty];
}

/* ---- Scene 3 renderer: follow-finger pager + integer crossfade ---------- */
function drawPageCard(ctx, ox, pageIdx, alphaQ8, clip) {
  if (ox + MM_STAGE_W <= 8 || ox >= MM_STAGE_W - 8) return;
  var x0 = ox + 10, w = MM_STAGE_W - 20, y0 = 10, h = 166;
  var bg = mmBlendHex(COL_BG1, pageIdx === 0 ? COL_BG2 : 0x132630, alphaQ8);
  var barBg = mmBlendHex(COL_BG1, COL_BG3, alphaQ8);
  var hi = mmBlendHex(COL_BG1, COL_TEXT_HI, alphaQ8);
  var mid = mmBlendHex(COL_BG1, COL_TEXT_MID, alphaQ8);
  var acc = mmBlendHex(COL_BG1, pageIdx === 0 ? COL_ACCENT : COL_INFO, alphaQ8);

  drawClipRect(ctx, bg, x0, y0, w, h, clip);
  drawClipRect(ctx, acc, x0, y0, w, 4, clip);

  if (pageIdx === 0) {
    drawSafeText(ctx, x0 + 14, y0 + 14, 'PAGE 1 / OVERVIEW', hi, clip);
    drawSafeText(ctx, x0 + 14, y0 + 36, 'SLIDE + INTEGER CROSSFADE', mid, clip);
    /* KPI bars */
    drawClipRect(ctx, barBg, x0 + 14, y0 + 68, 280, 14, clip);
    drawClipRect(ctx, acc,   x0 + 14, y0 + 68, 252, 14, clip);
    drawSafeText(ctx, x0 + 14, y0 + 88, 'FRAME BUDGET  90% HEADROOM', mid, clip);
    drawClipRect(ctx, barBg, x0 + 14, y0 + 114, 280, 14, clip);
    drawClipRect(ctx, mmBlendHex(COL_BG1, COL_WARN, alphaQ8), x0 + 14, y0 + 114, 196, 14, clip);
    drawSafeText(ctx, x0 + 14, y0 + 134, 'PSRAM POOL    30% CANVAS', mid, clip);
  } else {
    drawSafeText(ctx, x0 + 14, y0 + 14, 'PAGE 2 / RENDERER', hi, clip);
    drawSafeText(ctx, x0 + 14, y0 + 36, 'LUME NATIVE RGB565 PIPELINE', mid, clip);
    /* 4 telemetry pillars */
    var heights = [74, 92, 60, 84];
    var cols = [COL_ACCENT, COL_INFO, COL_WARN, COL_DANGER];
    for (var k = 0; k < 4; k++) {
      var px = x0 + 22 + k * 70;
      var ph = heights[k];
      drawClipRect(ctx, barBg, px, y0 + 60, 44, 92, clip);
      drawClipRect(ctx, mmBlendHex(COL_BG1, cols[k], alphaQ8), px, y0 + 60 + (92 - ph), 44, ph, clip);
    }
  }
}

function renderPager(ctx, full) {
  var px = st.pageX >> 8;
  var progQ8 = mmClamp(((px * MM_FP) / MM_PAGE_W) | 0, 0, MM_FP);
  var cardArea = makeDirty(0, 6, MM_STAGE_W, 174);
  var dotsArea = makeDirty(112, 184, 104, 22);
  var dirty = full ? fullStage() : cardArea;
  prevPagePx = px;

  if (full) drawClipRect(ctx, COL_BG1, 0, 0, MM_STAGE_W, MM_STAGE_H, dirty);
  else drawClipRect(ctx, COL_BG1, cardArea.x, cardArea.y, cardArea.w, cardArea.h, cardArea);

  /* Both pages slide horizontally AND blend opacity via integer crossfade */
  var a0 = mmClamp(MM_FP - (progQ8 >> 1), 96, MM_FP);
  var a1 = mmClamp(96 + ((progQ8 * 160) >> 8), 96, MM_FP);
  var textClip = makeDirty(10, 10, MM_STAGE_W - 20, 166);
  drawPageCard(ctx, -px, 0, a0, textClip);
  drawPageCard(ctx, MM_PAGE_W - px, 1, a1, textClip);

  /* Page indicator dots (separate compact dirty rect) */
  drawClipRect(ctx, COL_BG1, dotsArea.x, dotsArea.y, dotsArea.w, dotsArea.h, dotsArea);
  var d0 = mmBlendHex(COL_TEXT_LOW, COL_ACCENT, MM_FP - progQ8);
  var d1 = mmBlendHex(COL_TEXT_LOW, COL_ACCENT, progQ8);
  ctx.fillCircle(150, 195, 6, d0);
  ctx.fillCircle(178, 195, 6, d1);

  if (full) return [fullStage()];
  return [cardArea, dotsArea];
}

/* ---- Status formatting -------------------------------------------------- */
function formatStatus() {
  if (st.scene === 0) return 'LIST y=' + (st.listY >> 8) + ' v=' + (st.listVy >> 8);
  if (st.scene === 1) return 'DRAW ' + (((st.drawerX >> 8) * 100) / MM_DRAWER_W | 0) + '%';
  if (st.scene === 2) return 'TAP s=' + ((st.scaleQ8 * 100) >> 8) + '%';
  return 'PAGE ' + (st.pageTarget + 1) + '/2';
}

function publishFrame() {
  sStatus.set(formatStatus());
  sFrame.set(sFrame() + 1);
}

/* ---- Native UI tree inside round-466 safe square [76, 404] x [76, 404] -- */
var root = __A_View({ style: { width: 480, height: 480, background: '#0D1420', scroll: 'none' } });

/* Header (y = 76..104) */
__A_Text({ parent: root, text: 'MOBILE MOTION',
  style: { position: 'absolute', x: 76, y: 76, width: 176, height: 24,
    fontSize: 16, color: '#F2F7FB', borderRadius: 0 } });
__A_Text({ parent: root, text: function () { return sStatus(); },
  style: { position: 'absolute', x: 256, y: 78, width: 148, height: 22,
    fontSize: 14, color: '#40D8B0', textAlign: 'right', borderRadius: 0 } });
/* Per-scene hint (y = 104..124) */
__A_Text({ parent: root, text: function () { return sHint(); },
  style: { position: 'absolute', x: 76, y: 104, width: 328, height: 20,
    fontSize: 13, color: '#9EB3C6', borderRadius: 0 } });

/* Interactive Canvas stage (328x212 inside [76, 404] x [132, 344]) */
var stage = __A_Canvas({ parent: root, width: MM_STAGE_W, height: MM_STAGE_H,
  style: { position: 'absolute', x: MM_STAGE_X, y: MM_STAGE_Y, borderRadius: 12 },
  onDraw: function (ctx) {
    var sc = sScene();
    var full = paintedScene !== sc;
    paintedScene = sc;
    if (sc === 2) return renderPress(ctx, full);
    sFrame();
    if (sc === 0) return renderList(ctx, full);
    if (sc === 1) return renderDrawer(ctx, full);
    return renderPager(ctx, full);
  } });

/* ---- r301/r302: Scene 2 native animation layer (ON-path ANIMATE op) -----
 * Press scale / ripple radius diffusion / opacity run on retained View nodes
 * via lume.anim (x/y/width/height/opacity + completion token), not on the
 * signal+timer Canvas path. r302 replaces r301's pre-coloured deep-layer
 * opacity crossfade with an exact bg colour animation: the target is
 * mmBlendHex(base, deep, 141) -- the same integer blend the old 0.55 overlay
 * approximated, so every interpolation frame is byte-exact. */
var MM_BTN_BG = 0x40D8B0;           /* base teal (style background '#40D8B0') */
var MM_PRESS_BG = mmBlendHex(MM_BTN_BG, 0x117B69, 141); /* 0x26A589 */
var MM_RIPPLE_OUT_BG = 0xF2F7FB;    /* white outer ring */
var MM_RIPPLE_OUT_END = 0xFFD78E;   /* r302: drifts to warning yellow */
var MM_RIPPLE_IN_BG = 0xFFD78E;     /* warning yellow inner ring */
var MM_RIPPLE_IN_END = 0xFFB347;    /* r302: deepens toward amber */
var nativeBtn = __A_View({ parent: root, style: { position: 'absolute',
  x: 134, y: 181, width: 212, height: 78, background: '#40D8B0',
  borderRadius: 12, opacity: 0, scroll: 'none' } });
var nativeRippleOuter = __A_View({ parent: root, style: { position: 'absolute',
  x: 230, y: 210, width: 20, height: 20, background: '#F2F7FB',
  borderRadius: 999, opacity: 0, scroll: 'none' } });
var nativeRippleInner = __A_View({ parent: root, style: { position: 'absolute',
  x: 234, y: 214, width: 12, height: 12, background: '#FFD78E',
  borderRadius: 999, opacity: 0, scroll: 'none' } });
var nativePressLabel = __A_Text({ parent: root, text: 'TAP OR HOLD',
  style: { position: 'absolute', x: 186, y: 212, width: 108, height: 24,
    fontSize: 16, color: '#0D1420', textAlign: 'center', borderRadius: 0, opacity: 0 } });
var PRESS_NODES = [nativeBtn, nativeRippleOuter, nativeRippleInner, nativePressLabel];

function pressCancelAll() {
  var attrs = ['x', 'y', 'width', 'height', 'opacity', 'bg'];
  for (var i = 0; i < PRESS_NODES.length; i++) {
    for (var j = 0; j < attrs.length; j++) lume.anim.cancel(PRESS_NODES[i], attrs[j]);
  }
}
function pressShow(on) {
  if (!on) pressCancelAll();
  for (var i = 0; i < PRESS_NODES.length; i++) {
    lume.anim.to(PRESS_NODES[i], { attr: 'opacity', from: on ? 0 : 1, to: on ? 1 : 0, durationMs: 1 });
  }
}

var pressAnimSeq = 0;
function runNativePress(localX, localY, hold) {
  pressAnimSeq++;
  var seq = pressAnimSeq;
  var rx = MM_STAGE_X + localX, ry = MM_STAGE_Y + localY;
  lume.log('MM PRESS NATIVE seq=' + seq + ' hold=' + (hold ? 1 : 0));
  /* Tactile 0.92x dip: native x/y/width/height + opacity */
  lume.anim.to(nativeBtn, { attr: 'x', from: 134, to: 143, durationMs: 120, easing: 'ease-out-back' });
  lume.anim.to(nativeBtn, { attr: 'y', from: 181, to: 184, durationMs: 120, easing: 'ease-out' });
  lume.anim.to(nativeBtn, { attr: 'width', from: 212, to: 195, durationMs: 120, easing: 'ease-out' });
  lume.anim.to(nativeBtn, { attr: 'height', from: 78, to: 72, durationMs: 120, easing: 'ease-out' });
  lume.anim.to(nativeBtn, { attr: 'opacity', from: 1, to: 0.72, durationMs: 120, easing: 'ease-out',
    onComplete: function () {
      lume.log('MM ANIM_COMPLETE phase=dip seq=' + seq);
      if (!hold && seq === pressAnimSeq) runNativeRelease();
    } });
  /* r302: exact integer RGB blend -- base -> mmBlendHex(base, deep, 141),
   * per-channel interpolation on the render side (no extra overlay View). */
  lume.anim.to(nativeBtn, { attr: 'bg', from: MM_BTN_BG, to: MM_PRESS_BG,
    durationMs: 120, easing: 'ease-out' });
  /* Radius diffusion via native width/height growth + opacity fade */
  lume.anim.to(nativeRippleOuter, { attr: 'x', from: rx - 10, to: rx - 72, durationMs: 320, easing: 'ease-out' });
  lume.anim.to(nativeRippleOuter, { attr: 'y', from: ry - 10, to: ry - 72, durationMs: 320, easing: 'ease-out' });
  lume.anim.to(nativeRippleOuter, { attr: 'width', from: 20, to: 144, durationMs: 320, easing: 'ease-out' });
  lume.anim.to(nativeRippleOuter, { attr: 'height', from: 20, to: 144, durationMs: 320, easing: 'ease-out' });
  lume.anim.to(nativeRippleOuter, { attr: 'opacity', from: 0.85, to: 0, durationMs: 320, easing: 'ease-out',
    onComplete: function () { lume.log('MM ANIM_COMPLETE phase=ripple seq=' + seq); } });
  /* r302: white outer ring drifts toward warning yellow as it expands. */
  lume.anim.to(nativeRippleOuter, { attr: 'bg', from: MM_RIPPLE_OUT_BG,
    to: MM_RIPPLE_OUT_END, durationMs: 320, easing: 'ease-out' });
  lume.anim.to(nativeRippleInner, { attr: 'x', from: rx - 6, to: rx - 40, durationMs: 280, easing: 'ease-out' });
  lume.anim.to(nativeRippleInner, { attr: 'y', from: ry - 6, to: ry - 40, durationMs: 280, easing: 'ease-out' });
  lume.anim.to(nativeRippleInner, { attr: 'width', from: 12, to: 80, durationMs: 280, easing: 'ease-out' });
  lume.anim.to(nativeRippleInner, { attr: 'height', from: 12, to: 80, durationMs: 280, easing: 'ease-out' });
  lume.anim.to(nativeRippleInner, { attr: 'opacity', from: 0.5, to: 0, durationMs: 280, easing: 'ease-out' });
  /* r302: warning yellow inner ring deepens toward amber. The concentric
   * two-ring structure stays: a true radial gradient is not a node attr. */
  lume.anim.to(nativeRippleInner, { attr: 'bg', from: MM_RIPPLE_IN_BG,
    to: MM_RIPPLE_IN_END, durationMs: 280, easing: 'ease-out' });
}
function runNativeRelease() {
  var seq = pressAnimSeq;
  lume.anim.to(nativeBtn, { attr: 'x', to: 134, durationMs: 220, easing: 'ease-in-out' });
  lume.anim.to(nativeBtn, { attr: 'y', to: 181, durationMs: 220, easing: 'ease-in-out' });
  lume.anim.to(nativeBtn, { attr: 'width', to: 212, durationMs: 220, easing: 'ease-in-out' });
  lume.anim.to(nativeBtn, { attr: 'height', to: 78, durationMs: 220, easing: 'ease-in-out' });
  lume.anim.to(nativeBtn, { attr: 'opacity', to: 1, durationMs: 220, easing: 'ease-in-out' });
  lume.anim.to(nativeBtn, { attr: 'bg', to: MM_BTN_BG, durationMs: 220, easing: 'ease-in-out',
    onComplete: function () { lume.log('MM ANIM_COMPLETE phase=release seq=' + seq); } });
  /* Ripple rings reset their colour for the next press (from = current value). */
  lume.anim.to(nativeRippleOuter, { attr: 'bg', to: MM_RIPPLE_OUT_BG, durationMs: 1 });
  lume.anim.to(nativeRippleInner, { attr: 'bg', to: MM_RIPPLE_IN_BG, durationMs: 1 });
}

/* 4-scene tab bar (y = 352..402, 76x50 each -> 74x49 at native 466 >= 48x48) */
var TAB_LABELS = ['LIST', 'DRAW', 'TAP', 'PAGE'];
function selectScene(idx) {
  var prev = st.scene;
  mmSwitchScene(st, idx);
  paintedScene = -1;
  prevPressBox = null;
  pressShow(st.scene === 2);
  sHint.set(SCENE_HINTS[st.scene]);
  sStatus.set(formatStatus());
  if (st.scene !== prev) sScene.set(st.scene);
  else publishFrame();
}
for (var t = 0; t < 4; t++) {
  (function (idx) {
    var tx = MM_STAGE_X + idx * 84; /* 76 + 8 gap = 84; last ends at 76+252+76=404 */
    __A_Button({ parent: root, title: TAB_LABELS[idx],
      onPress: function () { selectScene(idx); },
      style: {
        position: 'absolute', x: tx, y: 352, width: 76, height: 50,
        borderRadius: 10, fontSize: 14,
        background: function () { return sScene() === idx ? '#117B69' : '#1F2C3D'; },
        borderColor: function () { return sScene() === idx ? '#40D8B0' : '#1F2C3D'; },
        borderWidth: 2
      } });
  })(t);
}

/* ---- Gesture wiring on the Canvas stage --------------------------------- */
function localPt(e) {
  return {
    x: __A_UNX(e.x || 0) - MM_STAGE_X,
    y: __A_UNY(e.y || 0) - MM_STAGE_Y,
    dx: __A_UNX(e.dx || 0),
    dy: __A_UNY(e.dy || 0)
  };
}

lume.gesture.on(stage, 'panstart', function (e) {
  var p = localPt(e);
  if (st.scene === 0) mmListPanStart(st, p.dy);
  else if (st.scene === 1) mmDrawerPanStart(st, p.x - p.dx, p.dx);
  else if (st.scene === 2) mmPressTrigger(st, p.x, p.y, true);
  else mmPagePanStart(st, p.dx);
  publishFrame();
});

lume.gesture.on(stage, 'pan', function (e) {
  var p = localPt(e);
  if (st.scene === 0) mmListPanMove(st, p.dy);
  else if (st.scene === 1) mmDrawerPanMove(st, p.dx);
  else if (st.scene === 3) mmPagePanMove(st, p.dx);
  publishFrame();
});

lume.gesture.on(stage, 'panend', function () {
  if (st.scene === 0) mmListPanEnd(st);
  else if (st.scene === 1) mmDrawerPanEnd(st);
  else if (st.scene === 2) mmPressRelease(st);
  else mmPagePanEnd(st);
  publishFrame();
});

lume.gesture.on(stage, 'tap', function (e) {
  var p = localPt(e);
  if (st.scene === 0) mmListTap(st, p.y);
  else if (st.scene === 1) mmDrawerTap(st, p.x, p.y);
  else if (st.scene === 2) mmPressTrigger(st, p.x, p.y, false);
  else mmPageToggle(st);
  publishFrame();
});

lume.gesture.on(stage, 'longpress', function (e) {
  var p = localPt(e);
  if (st.scene === 2) {
    mmPressTrigger(st, p.x, p.y, true);
    publishFrame();
  }
});

lume.gesture.on(stage, 'swipe', function (e) {
  if (st.scene === 1 && !st.drawerDrag) {
    if (e.dir === 'right') st.drawerTarget = MM_DRAWER_W * MM_FP;
    else if (e.dir === 'left') st.drawerTarget = 0;
    st.settled = false;
    publishFrame();
  } else if (st.scene === 3 && !st.pageDrag) {
    if (e.dir === 'left') st.pageTarget = 1;
    else if (e.dir === 'right') st.pageTarget = 0;
    st.settled = false;
    publishFrame();
  }
});

/* ---- Single 16 ms animation loop (sleeps cleanly when settled) ---------- */
function tick() {
  if (paused || st.settled) return;
  var t0 = Date.now();
  var changed = mmStep(st);
  if (changed) publishFrame();
  var dt = Date.now() - t0;
  perfTicks++;
  perfSumMs += dt;
  if (dt > perfMaxMs) perfMaxMs = dt;
  if (perfTicks === 60) {
    lume.log('MM PERF avg_ms=' + (perfSumMs / 60).toFixed(2) + ' max_ms=' + perfMaxMs + ' scene=' + st.scene);
    perfTicks = 0; perfSumMs = 0; perfMaxMs = 0;
  }
}

function startLoop() {
  if (timerId === null) timerId = lume.system.setInterval(tick, MM_TICK_MS);
}
function stopLoop() {
  if (timerId !== null) lume.system.clearInterval(timerId);
  timerId = null;
}

lume.app.onStart(function () { startLoop(); });
lume.app.onPause(function () { paused = true; stopLoop(); });
lume.app.onResume(function () { paused = false; paintedScene = -1; publishFrame(); startLoop(); });

globalThis.mobileMotion = {
  state: st,
  selectScene: selectScene,
  step: function () { var c = mmStep(st); if (c) publishFrame(); return c; },
  toggleDrawer: function () { mmDrawerToggle(st); publishFrame(); },
  triggerPress: function (x, y, hold) { mmPressTrigger(st, x, y, hold); publishFrame(); },
  releasePress: function () { mmPressRelease(st); publishFrame(); },
  togglePage: function () { mmPageToggle(st); publishFrame(); }
};

lume.log('MOBILE MOTION READY scenes=4 canvas=' + MM_STAGE_W + 'x' + MM_STAGE_H);
startLoop();
publishFrame();
