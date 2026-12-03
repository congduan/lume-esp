/* K4 host harness: source-level invariants for the touch hit pipeline.
 * Standalone CommonJS: node tests/lume_k4_touch.js
 *
 * The behavioral golden assertions live in the two C harnesses
 * (tests/lume_touch_raw.c, tests/lume_render_hit.c). This harness locks the
 * contract those harnesses rely on: prelude gesture thresholds, untouched
 * bridge wire IDs / queue record, default-off config, and no K4 -> bridge
 * output wiring (K5 owns that). All reads are source text; no hardware is
 * claimed. */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const check = (name, fn) => { fn(); console.log('PASS ' + name); };

const prelude = read('firmware/components/lume-engine/prelude/prelude.js');
const hitHdr = read('firmware/components/lume-render/lume-render-ext/include/lume/lume_render_hit.h');
const bridgeHdr = read('firmware/components/lume-ui-bridge/include/lume_ui_bridge.h');
const bridgeSrc = read('firmware/components/lume-ui-bridge/lume_ui_bridge.c');
const kconfig = read('firmware/components/lume-render/Kconfig');
const renderCmake = read('firmware/components/lume-render/CMakeLists.txt');
const boardCmake = read('firmware/components/lume-board/CMakeLists.txt');
const abi = read('tests/bridge_protocol.c');

check('prelude GESTURE thresholds stay at LVGL-derived values', () => {
  for (const [name, value] of [
    ['tapMovePx', 10], ['tapMaxMs', 400], ['longpressMs', 400],
    ['panMinPx', 12], ['swipeMinPx', 50], ['swipeMinVel', 0.1],
  ]) {
    assert.ok(new RegExp('\\b' + name + ':\\s*' + value + '\\b').test(prelude),
      name + ' drifted in prelude.js');
  }
});

check('render hit header mirrors the same thresholds', () => {
  for (const [macro, value] of [
    ['LUME_HIT_TAP_MOVE_PX', 10], ['LUME_HIT_PAN_MIN_PX', 12],
    ['LUME_HIT_SWIPE_MIN_PX', 50], ['LUME_HIT_TAP_MAX_MS', 400],
    ['LUME_HIT_LONGPRESS_MS', 400],
  ]) {
    assert.ok(new RegExp('#define\\s+' + macro + '\\s+' + value + '\\b').test(hitHdr),
      macro + ' drifted in lume_render_hit.h');
  }
});

check('bridge wire IDs unchanged: anchor/align-target reuse, no new attrs/ops', () => {
  assert.ok(/#define LUME_ALIGN_TARGET_PARENT 0/.test(bridgeHdr));
  assert.ok(/LUME_ATTR_ALIGN_TARGET,\s*\/\* base node_id for ALIGN/.test(bridgeHdr));
  assert.ok(/LUME_ATTR_TEXT_COLOR/.test(bridgeHdr));
  assert.ok(/LUME_OP_CANVAS_SPRITE_DRAW/.test(bridgeHdr));
  // The wire record itself is untouched.
  assert.ok(/MAX_TEXT_BYTES|lume_ui_msg_t/.test(bridgeHdr));
  assert.ok(/LUME_ATTR_ALIGN_TARGET == 40/.test(abi));
  assert.ok(/LUME_ATTR_TEXT_COLOR == 58/.test(abi));
  assert.ok(/LUME_OP_CANVAS_SPRITE_DRAW == 19/.test(abi));
});

check('no K4 hit code included by the bridge (K5 owns output wiring)', () => {
  assert.ok(!/lume_render_hit\.h|lume_hit_/.test(bridgeSrc));
  assert.ok(!/lume_render_hit\.h|lume_hit_/.test(bridgeHdr));
});

check('CONFIG_LUME_RENDER_ENGINE still defaults off', () => {
  assert.ok(/config LUME_RENDER_ENGINE/.test(kconfig));
  assert.ok(/default n/.test(kconfig));
  assert.ok(/if\(CONFIG_LUME_RENDER_ENGINE\)/.test(renderCmake));
  // The raw point helper is linked only for the option-on build.
  assert.ok(/if\(CONFIG_LUME_RENDER_ENGINE\)/.test(boardCmake));
  assert.ok(/lume_touch_raw\.c/.test(boardCmake));
});

check('new K4 sources are freestanding (no LVGL / ESP-IDF includes)', () => {
  const raw = read('firmware/components/lume-board/lume_touch_raw.c');
  const hit = read('firmware/components/lume-render/lume-render-ext/src/lume_render_hit.c');
  for (const src of [raw, hit]) {
    assert.ok(!/^\s*#include\s*[<"]lvgl\.h/.test(src));
    assert.ok(!/^\s*#include\s*[<"]esp_/.test(src));
    assert.ok(!/^\s*#include\s*[<"]driver\//.test(src));
  }
});

console.log('PASS lume_k4_touch harness: all source invariants green');
