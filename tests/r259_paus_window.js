// r259 host harness entry. Compiles the PRODUCTION render-pause state machine
// header with tests/r259_paus_window.c (no board, no ESP-IDF), then checks the
// source wiring that connects those transitions to lvgl_task, the hotreload
// control dispatch, the rx disconnect fallbacks and the capture completion
// path. Standalone CommonJS; participates in `for t in tests/*.js`.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');

// --- 1. compile + run the C tests against the exact production header ---
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'lume-r259-paus-'));
try {
  const cc = process.env.CC || 'cc';
  const bin = path.join(scratch, 'r259_paus_window');
  let r = spawnSync(cc, [
    '-std=c11', '-Wall', '-Wextra', '-Werror',
    `-I${path.join(root, 'firmware/components/lume-board')}`,
    path.join(__dirname, 'r259_paus_window.c'),
    '-o', bin,
  ], { stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status || 1);
  r = spawnSync(bin, [], { stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status || 1);
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}

// --- 2. source wiring contracts (the C tests alone cannot see these) ---
const board = read('firmware/components/lume-board/lume_board.c');
const display = read('firmware/components/lume-board/lume_display.c');
const renderDisplay = read('firmware/components/lume-board/lume_display_render.c');
const hotreload = read('firmware/components/lume-hotreload/lume_hotreload.c');
const header = read('firmware/components/lume-board/lume_render_pause.h');
const transport = read('tools/lume/transport.js');

function slice(src, begin, end) {
  const i = src.indexOf(begin);
  assert.ok(i >= 0, 'missing slice start: ' + begin);
  const j = src.indexOf(end, i + begin.length);
  assert.ok(j >= 0, 'missing slice end: ' + end);
  return src.slice(i, j + end.length);
}
const count = (src, needle) => src.split(needle).length - 1;

assert.ok(board.includes('#include "lume_render_pause.h"'),
  'lume_board.c must use the shared state machine header');
const headerIncludes = header.split('\n').filter(l => /^\s*#include/.test(l)).join('\n');
assert.ok(/^#include <(stdbool|stdatomic)\.h>$/m.test(headerIncludes) &&
          !/esp_|freertos|lvgl|driver\//i.test(headerIncludes),
  'state machine header stays host-compilable (no platform includes)');

// Paused branch: ack + capture tick + refresh only while a capture is pending.
const paused = slice(board,
  'if (atomic_load(&s_render.frame_paused)) {',
  'ulTaskNotifyTake(pdTRUE, pdMS_TO_TICKS(10));');
assert.ok(paused.includes('lume_display_capture_tick()'),
  'paused branch services the capture state machine');
assert.ok(paused.includes('lume_render_paused_capture_refresh'),
  'paused branch guards refresh with the shared state machine');
assert.ok(paused.includes('lv_timer_handler()'),
  'paused branch drives REFR_READY for a SHOT');
assert.ok(paused.includes('xSemaphoreGive(s_pause_ack)'),
  'paused branch still acknowledges panel sleep');

// Normal branch keeps the previous behaviour (no forced redraw regression).
const normal = slice(board,
  'if (lume_render_take_redraw(&s_render)) lume_display_invalidate_all();',
  'uint32_t wait_ms = lv_timer_handler();');
assert.ok(normal.includes('(void)lume_display_capture_tick();'),
  'normal branch still consumes capture requests');

// Dispatch: PAUS = app tick + render pause; RESM = render resume + app tick.
const dispatch = slice(hotreload,
  'case LUME_FRAME_EV_PAUSE:', 'case LUME_FRAME_EV_CMD:');
assert.ok(dispatch.includes('lume_engine_post_lifecycle(LUME_EVT_PAUSE)'),
  'PAUS keeps the existing app-tick lifecycle');
assert.ok(dispatch.includes('lume_board_pause_rendering()'),
  'PAUS also parks rendering');
assert.ok(dispatch.includes('lume_board_resume_rendering()'),
  'RESM unparks rendering');
assert.ok(dispatch.includes('lume_engine_post_lifecycle(LUME_EVT_RESUME)'),
  'RESM keeps the existing app-tick lifecycle');
assert.ok(dispatch.indexOf('lume_board_resume_rendering()') <
          dispatch.indexOf('lume_engine_post_lifecycle(LUME_EVT_RESUME)'),
  'render pump resumes before the JS tick on RESM');

// Three disconnect fallbacks: USB frame timeout, TCP client entry, TCP EOF.
assert.ok(count(hotreload, 'lume_board_resume_rendering();') >= 4,
  'RESM + USB timeout + TCP entry + TCP EOF all release the window');
const usbTimeout = slice(hotreload,
  '"USB RX frame idle timeout', '"timeout");');
assert.ok(usbTimeout.includes('lume_board_resume_rendering()'),
  'USB rx timeout releases a stranded window');
const otaDone = slice(hotreload, 'done:\n', 'close(sock);');
assert.ok(otaDone.includes('lume_board_resume_rendering()'),
  'TCP EOF releases a stranded window');

// Capture completion still goes through REFR_READY, now with pending state.
assert.ok(display.includes('bool lume_display_capture_tick(void)'),
  'capture tick reports status');
assert.ok(display.includes('pending = s_cap_done != NULL;'),
  'capture tick reports an armed/copying capture as pending');
assert.ok(display.includes('return pending;'), 'capture tick returns pending');
assert.ok(display.includes('LV_EVENT_REFR_READY'),
  'capture completion still uses REFR_READY');
// r290 ON has no LVGL refresh event. The same paused branch services SHOT,
// and the renderer copies its completed RGB565 frame before signalling done.
assert.ok(paused.includes('#else\n            (void)cap_pending;'),
  'ON paused branch consumes captures without an LVGL timer');
assert.ok(renderDisplay.includes('lume_render_output_copy_frame(s_cap_buf,') &&
          renderDisplay.includes('xSemaphoreGive(done);'),
  'ON capture copies the rendered frame and releases the SHOT waiter');
const nativeNormal = slice(board,
  'if (lume_render_take_redraw(&s_render)) lume_render_output_invalidate_all();',
  '(void)lume_display_capture_tick();');
assert.ok(nativeNormal.includes('lume_ui_bridge_drain();'),
  'ON normal branch services SHOT after drawing queued records');
assert.ok(board.includes('lume_render_pause_begin(&s_render)') &&
          board.includes('lume_render_pause_end(&s_render)'),
  'both backends share the production PAUS/RESM transitions');

// No wire change: control frames are unchanged.
const lumeTest = read('tools/lume/lume.test.js');
assert.ok(lumeTest.includes("CONTROL.pause.toString('hex'), '50415553'"),
  'PAUS magic unchanged');
assert.ok(lumeTest.includes("CONTROL.resume.toString('hex'), '5245534d'"),
  'RESM magic unchanged');
assert.ok(transport.includes('lume_lvgl_wake') === false); // host has no firmware API
assert.ok(transport.includes('app JS tick'),
  'host comment still documents the app-tick half of PAUS');
assert.ok(/LVGL frame pump/.test(transport),
  'host comment documents the new render-pump half of PAUS');

console.log('PASS r259 source wiring: dispatch, fallbacks, capture path, no wire change');
