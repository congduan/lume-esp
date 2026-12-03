/* r292: Mobile Motion host verification harness (pure integer physics + real
 * prelude execution at 480x480 and 466x466 + dirty-rect & registration guards).
 * Standalone CommonJS: node tests/mobile_motion.js */
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { runApp } = require('./lib/prelude_runner');

const ROOT = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const SOURCE = read('examples/mobile_motion/app.js');

// 1. ASCII-only source discipline + conservative global script (no import/export).
assert(!/[^\x00-\x7F]/.test(SOURCE), 'examples/mobile_motion/app.js must be ASCII-only');
assert(!/^\s*(import|export)\b/m.test(SOURCE), 'app.js must be a plain global script');
console.log('PASS ASCII and global-script discipline');

// 2. Pure integer physics engine (split at /* GAME UI */ marker).
const splitIdx = SOURCE.indexOf('/* GAME UI */');
assert(splitIdx > 0, 'missing /* GAME UI */ split marker');
const logicSrc = SOURCE.slice(0, splitIdx);
const logicCtx = vm.createContext({});
vm.runInContext(logicSrc, logicCtx);

// 2a. Integer helpers: symmetric Q8 multiply, hyperbolic rubber-band, RGB blend.
{
  const { mmMulQ8, mmRubber, mmBlendHex, MM_OVERSCROLL_MAX } = logicCtx;
  assert.equal(mmMulQ8(256, 248), 248);
  assert.equal(mmMulQ8(-256, 248), -248);
  // Crucially, small negative values truncate to 0 (no -1 arithmetic-shift stall).
  assert.equal(mmMulQ8(-1, 248), 0);
  // Hyperbolic rubber-band: strictly sub-linear, bounded by MM_OVERSCROLL_MAX.
  const r20 = mmRubber(20);
  const r200 = mmRubber(200);
  const rNeg = mmRubber(-200);
  assert(r20 > 0 && r20 < 20, `expected sub-linear pull for 20px, got ${r20}`);
  assert(r200 > r20 && r200 <= MM_OVERSCROLL_MAX, `rubber cap violated: ${r200}`);
  assert.equal(rNeg, -r200, 'rubber-band must be odd-symmetric');
  // Integer RGB blend matches r291 (s*a + d*(256-a) + 128) >> 8.
  assert.equal(mmBlendHex(0x000000, 0xFFFFFF, 0), 0x000000);
  assert.equal(mmBlendHex(0x000000, 0xFFFFFF, 256), 0xFFFFFF);
  assert.equal(mmBlendHex(0x000000, 0xFFFFFF, 128), 0x808080);
  console.log('PASS integer Q8 math, rubber-band curve, and r291 RGB blend');
}

// 2b. Scene 0 (LIST): inertia deceleration + overscroll bounce convergence.
{
  const { mmCreateState, mmListPanStart, mmListPanMove, mmListPanEnd, mmStep, MM_LIST_MAX_Y } = logicCtx;
  const st = mmCreateState();
  // Fling upward (scroll down) from y=0.
  mmListPanStart(st, 0);
  mmListPanMove(st, -18);
  mmListPanMove(st, -36);
  mmListPanMove(st, -54);
  mmListPanEnd(st);
  const yRelease = st.listY >> 8;
  assert(st.listVy > 0, 'expected positive scroll velocity after upward drag');
  let ticks = 0;
  while (!st.settled && ticks < 240) { mmStep(st); ticks++; }
  assert(st.settled, 'inertial scroll did not settle within 240 ticks');
  assert((st.listY >> 8) > yRelease, `list did not coast after release: ${yRelease} -> ${st.listY >> 8}`);
  assert((st.listY >> 8) <= MM_LIST_MAX_Y, 'list settled past max scroll bound');

  // Pull down past top edge (overscroll) -> rubber-band -> spring bounce back to 0.
  st.listY = 0; st.listVy = 0;
  mmListPanStart(st, 0);
  mmListPanMove(st, 90);
  const pullY = st.listY >> 8;
  assert(pullY < 0 && pullY >= -64, `overscroll out of range: ${pullY}`);
  mmListPanEnd(st);
  ticks = 0;
  while (!st.settled && ticks < 120) { mmStep(st); ticks++; }
  assert(st.settled && st.listY === 0 && st.listVy === 0,
    `overscroll bounce did not settle at 0: y=${st.listY} vy=${st.listVy} ticks=${ticks}`);
  console.log(`PASS Scene 0 LIST (inertia coast + overscroll pull=${pullY}px -> bounce settled in ${ticks} ticks)`);
}

// 2c. Scene 1 (DRAWER): edge drag, 50% threshold snap, and velocity flick override.
{
  const { mmCreateState, mmSwitchScene, mmDrawerPanStart, mmDrawerPanMove, mmDrawerPanEnd, mmStep, MM_DRAWER_W, MM_FP } = logicCtx;
  const st = mmSwitchScene(mmCreateState(), 1);
  // Slow pull < 50% (60px) -> snaps back closed.
  mmDrawerPanStart(st, 12, 0);
  for (let x = 2; x <= 60; x += 2) mmDrawerPanMove(st, x);
  mmDrawerPanEnd(st);
  assert.equal(st.drawerTarget, 0, 'slow drag below 50% should snap closed');
  let ticks = 0;
  while (!st.settled && ticks < 80) { mmStep(st); ticks++; }
  assert(st.settled && st.drawerX === 0, 'drawer did not ease back to 0');

  // Fast right flick (even < 50%) -> velocity override snaps open!
  mmDrawerPanStart(st, 10, 0);
  mmDrawerPanMove(st, 18);
  mmDrawerPanMove(st, 38);
  mmDrawerPanMove(st, 60);
  mmDrawerPanEnd(st);
  assert.equal(st.drawerTarget, MM_DRAWER_W * MM_FP, 'fast right flick should snap open');
  ticks = 0;
  while (!st.settled && ticks < 80) { mmStep(st); ticks++; }
  assert(st.settled && st.drawerX === MM_DRAWER_W * MM_FP,
    `drawer did not settle open: x=${st.drawerX} ticks=${ticks}`);
  console.log(`PASS Scene 1 DRAWER (threshold snap + velocity flick -> settled in ${ticks} ticks)`);
}

// 2d. Scene 2 (PRESS): native lume.anim intent; no JS Q8 physics/timer.
{
  const { mmCreateState, mmSwitchScene, mmPressTrigger, mmPressRelease, mmStep, MM_BTN_CX, MM_BTN_W } = logicCtx;
  let dip = 0, release = 0;
  logicCtx.runNativePress = function (x, y, hold) { dip++; assert.equal(hold, false); };
  logicCtx.runNativeRelease = function () { release++; };
  const st = mmSwitchScene(mmCreateState(), 2);
  mmPressTrigger(st, 160, 88, false);
  assert.equal(dip, 1, 'tap must start the native press animation');
  assert.equal(st.pressCount, 1);
  assert.equal(st.settled, true, 'Scene 2 must not run the 16 ms JS physics loop');
  assert(st.rippleX >= MM_BTN_CX - (MM_BTN_W >> 1) + 12, 'ripple origin must clamp inside button');
  assert.equal(mmStep(st), false, 'native scene must not request Canvas redraw from JS step');

  // Hold then release both route to native anim (not to Q8 spring state).
  logicCtx.runNativePress = function (x, y, hold) { dip++; assert.equal(hold, true); };
  mmPressTrigger(st, 150, 85, true);
  assert.equal(dip, 2);
  mmPressRelease(st);
  assert.equal(release, 1, 'release must trigger the native return animation');
  console.log('PASS Scene 2 PRESS (native tap/hold/release intent, zero JS tick physics)');
}

// 2e. Scene 3 (PAGER): drag + 35% threshold + flick + spring snap.
{
  const { mmCreateState, mmSwitchScene, mmPagePanStart, mmPagePanMove, mmPagePanEnd, mmStep, MM_PAGE_W, MM_FP } = logicCtx;
  const st = mmSwitchScene(mmCreateState(), 3);
  // Slow drag past 35% (140px left) -> snaps to Page 1.
  mmPagePanStart(st, 0);
  for (let d = -4; d >= -140; d -= 4) mmPagePanMove(st, d);
  mmPagePanEnd(st);
  assert.equal(st.pageTarget, 1, 'drag past 35% should snap to Page 1');
  let ticks = 0;
  while (!st.settled && ticks < 100) { mmStep(st); ticks++; }
  assert(st.settled && st.pageX === MM_PAGE_W * MM_FP, `pager did not settle at Page 1: ${st.pageX}`);
  // Flick right -> snaps back to Page 0.
  mmPagePanStart(st, 0);
  mmPagePanMove(st, 22);
  mmPagePanMove(st, 48);
  mmPagePanEnd(st);
  assert.equal(st.pageTarget, 0, 'right flick should snap back to Page 0');
  ticks = 0;
  while (!st.settled && ticks < 100) { mmStep(st); ticks++; }
  assert(st.settled && st.pageX === 0, 'pager did not settle at Page 0');
  console.log(`PASS Scene 3 PAGER (35% threshold + flick snap settled in ${ticks} ticks)`);
}

// 3. Real prelude integration at both 480x480 and native 466x466 + dirty-rect check.
for (const size of [480, 466]) {
  const h = runApp(SOURCE, { screen: { w: size, h: size } });
  const idleAnimateOps = h.messages.filter(m => m[0] === 'animate');
  assert.equal(idleAnimateOps.length, 0, 'no native animation before Scene 2 is entered');

  // Verify idle tick emits 0 new draw ops when settled.
  const beforeIdle = h.messages.length;
  vm.runInContext('tick(); tick(); tick();', h.ctx);
  assert.equal(h.messages.length, beforeIdle, 'idle ticks must not redraw when settled');

  // Exercise Scene 2 (PRESS): native ANIMATE ops replace per-tick Canvas dirty rects.
  vm.runInContext('mobileMotion.selectScene(2);', h.ctx);
  const beforePress = h.messages.length;
  vm.runInContext('mobileMotion.triggerPress(164, 88, false);', h.ctx);
  const animOps = h.messages.slice(beforePress).filter(m => m[0] === 'animate');
  assert(animOps.length >= 16, `expected native x/y/width/height/opacity animate ops on PRESS, got ${animOps.length}`);
  // r302: the r301 pre-coloured deep-layer crossfade is now a real bg colour
  // animation with mmBlendHex-exact endpoints, not an opacity approximation.
  const bgOps = animOps.filter(m => m[2] === 1);
  assert.equal(bgOps.length, 3, `expected 3 bg ANIMATE ops on PRESS, got ${bgOps.length}`);
  assert.deepEqual(bgOps.map(m => [m[3], m[4]]), [
    [0x40D8B0, 0x26A589], // base teal -> mmBlendHex(base, deep, 141)
    [0xF2F7FB, 0xFFD78E], // white outer ring -> warning yellow
    [0xFFD78E, 0xFFB347], // warning yellow inner ring -> amber
  ], 'bg ANIMATE endpoints must carry the exact 0xRRGGBB blend values');

  // Exercise Scene 1 (DRAWER) and Scene 3 (PAGER) without throwing.
  vm.runInContext('mobileMotion.selectScene(1); mobileMotion.toggleDrawer(); for (var i=0;i<20;i++) mobileMotion.step();', h.ctx);
  vm.runInContext('mobileMotion.selectScene(3); mobileMotion.togglePage(); for (var i=0;i<20;i++) mobileMotion.step();', h.ctx);
  assert(h.messages.filter(m => m[0] === 'animate').length >= 16, 'Scene 2 must emit native animate ops');
  console.log(`PASS real prelude ${size}x${size} (0 idle draws, PRESS native anim ops=${animOps.length})`);
}

// 4. Playground & website registration consistency.
{
  const buildSrc = read('tools/playground/build.mjs');
  const pageSrc = read('website/playground/page.js');
  const indexSrc = read('website/playground/index.html');
  const exHtml = read('website/examples.html');
  assert(buildSrc.includes("'mobile_motion'"), 'mobile_motion missing from build.mjs');
  assert(pageSrc.includes("['mobile_motion'"), 'mobile_motion missing from page.js');
  assert(indexSrc.includes('<script defer src="apps/mobile_motion.js"></script>'),
    'mobile_motion script tag missing from website/playground/index.html');
  assert(fs.existsSync(path.join(ROOT, 'website/playground/apps/mobile_motion.js')),
    'generated mobile_motion bundle missing');
  assert(fs.existsSync(path.join(ROOT, 'website/playground/sources/mobile_motion.js')),
    'generated mobile_motion source missing');
  assert(fs.existsSync(path.join(ROOT, 'website/assets/shots/mobile_motion.webp')),
    'esp32sim thumbnail website/assets/shots/mobile_motion.webp missing');
  assert(exHtml.includes('data-app="mobile_motion"'), 'mobile_motion card missing from examples.html');
  assert(!exHtml.match(/data-app="mobile_motion"[^>]*data-hw="1"/),
    'mobile_motion must not be falsely badged as board-hardware');
  console.log('PASS registration metadata, generated bundles, and gallery card');
}

console.log('ALL MOBILE_MOTION TESTS PASSED');
