/* r284: shared R166 allowlist + gitChanged helper (scatter-pool item 8).
 * The 20 host harnesses used to carry 20 byte-copied copies of this array and
 * helper; r206 asked for convergence on a third recurrence. ALLOWED is the
 * deduplicated union of all 20 original arrays (58 entries). Each entry keeps
 * the round attribution of its original comment; where several harnesses
 * listed the same path under different rounds, both attributions are kept.
 *
 * BASE is deliberately NOT stored here: the harnesses pin different bases
 * (3514c76, plus 94f5d4e for ota_consumers) and must keep their own value.
 * Pass it explicitly as gitChanged(base, paths). The diff recipe is the
 * majority original: git diff --name-only BASE HEAD plus git diff --name-only
 * BASE (worktree), deduplicated. ota_consumers used -M; for its BASE/filter
 * the output is byte-identical with and without -M (see artifacts/r284/).
 */
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..', '..');

const ALLOWED = [
  // r264: create scaffold upgrade (pure CLI tooling, no firmware/runtime change).
  'tools/lume/create.js',
  // r269: dashboard scan ROI recalibration (pure CLI tooling spec).
  'tools/lume/scan_specs.json',
  // r270: layout expectations synced to r233/r235 app geometry (pure tooling spec).
  'tools/emu/layout_expectations.json',

  // r254: MP3 APIC cover parsing + binding.
  'firmware/components/mp3_decoder/id3v2.c',
  'firmware/components/mp3_decoder/include/id3v2.h',
  'firmware/components/mp3_decoder/include/mp3_decoder.h',
  'firmware/components/mp3_decoder/mp3_decoder.c',

  // r251: LV_USE_SNAPSHOT config gate + VENDOR registration (no JS API change).
  // lv_conf.h is also listed under r75; lume_scripts.c is also listed under r177.
  'firmware/components/lvgl/lv_conf.h',
  'firmware/components/lvgl/VENDOR.md',
  'firmware/components/lume-engine/lume_dsp.c',
  'firmware/components/lume-engine/lume_scripts.c',
  'firmware/components/lume-engine/gen_lume_scripts.py',
  'firmware/components/lume-engine/prelude/demo.js',
  'firmware/components/lume-engine/prelude/home.js',
  'firmware/components/lume-engine/prelude/prelude.js',
  'runtime/shell.js',
  'runtime/types/lume.d.ts',
  // r166 ColorPicker and r171 check --visual.
  'tools/lume/check.js',
  'tools/lume/lume.js',
  'tools/lume/lume.test.js',

  // r183: SVG raster-result cache (engine component only).
  // CMakeLists.txt and lume_engine.c are also listed under r177 (ota_consumers).
  'firmware/components/lume-engine/CMakeLists.txt',
  'firmware/components/lume-engine/lume_engine.c',
  'firmware/components/lume-engine/lume_svg_cache.c',
  'firmware/components/lume-engine/include/lume_svg_cache.h',
  // r309-otafw: engine boot-ready gate consumed by the firmware OTA rollback confirm.
  'firmware/components/lume-engine/include/lume_engine.h',

  // r181: emu frame-injection pacing + UI-queue backpressure (named objects only).
  'tools/lume/scan.js',
  'firmware/components/lume-ui-bridge/lume_ui_bridge.c',
  // r257: Text foreground-colour ATTR in the bridge header.
  'firmware/components/lume-ui-bridge/include/lume_ui_bridge.h',

  // r173 companion P1: LUMC file commands FPUT/FLS/FGET/FDEL + CLI fput/fls/fdel.
  // ota.js/protocol.js/shot.js/transport.js are also listed under r177 (ota_consumers).
  'firmware/components/lume-hotreload/CMakeLists.txt',
  'firmware/components/lume-hotreload/include/lume_cmd.h',
  'firmware/components/lume-hotreload/lume_cmd.c',
  'firmware/components/lume-hotreload/lume_hotreload.c',
  // r258: USB CDC resync accounting (no wire-format change).
  'firmware/components/lume-hotreload/include/lume_frame.h',
  'firmware/components/lume-hotreload/lume_frame.c',
  'tools/lume/ota.js',
  'tools/lume/protocol.js',
  'tools/lume/shot.js',
  'tools/lume/transport.js',

  // r75 raster and refresh changes already present on origin/main.
  'firmware/components/lume-svg/lume_svg.c',
  // r179: WiFi PS/coexist knife -- lume-net PS call + sdkconfig (incl. generated).
  'firmware/components/lume-net/lume_net.c',
  'firmware/sdkconfig',
  'firmware/sdkconfig.defaults',

  // r199: lume context is pure tools/lume; no firmware/runtime change.
  'tools/lume/context.js',
  'tools/lume/context.test.js',
  // r206: lume mcp MCP server is pure tools/lume; no firmware/runtime change.
  'tools/lume/mcp.js',
  'tools/lume/mcp.test.js',
  // r207: lume examples metadata catalog CLI is pure tools/lume.
  'tools/lume/examples.js',
  'tools/lume/examples.test.js',

  // r259: PAUS render window (lume-board state machine + capture pending).
  'firmware/components/lume-board/include/lume_board.h',
  'firmware/components/lume-board/lume_board.c',
  'firmware/components/lume-board/lume_board_internal.h',
  'firmware/components/lume-board/lume_display.c',
  'firmware/components/lume-board/lume_render_pause.h',

  // r243: ws_echo registration paths (declarative: outside every guard's
  // diff filter, so no predicate is widened). Kept here for the union.
  'examples/ws_echo/app.js',
  'tests/ws_echo.js',
  'website/playground/apps/ws_echo.js',
  'website/playground/sources/ws_echo.js',
  'docs/r243-report.md',
  'artifacts/r243/',

  // r274 K1/K2/K3: optional LVGL-free draw-list renderer prototype
  // (compile-gated, CONFIG_LUME_RENDER_ENGINE default off). Merged from the
  // branch-only tests/lib/r274_allowed.js so the converged harnesses keep
  // recognizing these intentional historical-baseline additions.
  // Attribution: commit 300e989 (K1 core), ac6987a (K2 font/text),
  // ae56837 (K3 layout).
  'firmware/components/lume-render/CMakeLists.txt',
  'firmware/components/lume-render/Kconfig',
  'firmware/components/lume-render/include/lume_render.h',
  'firmware/components/lume-render/include/lume_render_font.h',
  'firmware/components/lume-render/include/lume_render_layout.h',
  'firmware/components/lume-render/lume_render.c',
  'firmware/components/lume-render/lume_render_font.c',
  'firmware/components/lume-render/lume_render_fonts.c',
  'firmware/components/lume-render/lume_render_layout.c',
  'firmware/components/lume-render/lume_render_text.c',
  'firmware/components/lume-render/gen_fonts.py',
  'firmware/components/lume-ui-bridge/include/lume_raster.h',
  'firmware/sdkconfig.lume-render',

  // r285 K4: raw point read and retained hit pipeline (compile-gated behind
  // CONFIG_LUME_RENDER_ENGINE; the default LVGL build stays byte-identical).
  'firmware/components/lume-board/CMakeLists.txt',
  'firmware/components/lume-board/lume_touch.c',
  'firmware/components/lume-board/lume_touch_raw.c',
  'firmware/components/lume-board/include/lume_touch_raw.h',
  'firmware/components/lume-render/lume_render_hit.c',
  'firmware/components/lume-render/include/lume_render_hit.h',

  // r286 K5 first cut: option-on bridge output layer (compile-gated).
  'firmware/components/lume-ui-bridge/CMakeLists.txt',
  'firmware/components/lume-ui-bridge/lume_render_output.c',
  'firmware/components/lume-ui-bridge/include/lume_render_output.h',
  'firmware/components/lume-ui-bridge/include/lume_render_compat.h',

  // r290 K7: the exact implementation surface, shared with older guards.
  ...require('./r290_allow'),

  // r309: full-image OTA firmware transport and Waveshare dual-slot layout.
  ...require('./r309_allow'),
  ...require('./r313_allow'),
  // r329: firmware image freshness guard (pure tools/lume CLI, commit f9a5942b).
  'tools/lume/fwimage.js',
  // r331: native lume.base64 encode/decode primitive in lume-crypto.
  ...require('./r331_allow'),
  // r335: native lume.compress.deflate primitive in lume-compress.
  ...require('./r335_allow'),
  // r344: alloc-gate unit tests (pure tools/lume CLI, commit 591d8b6c).
  'tools/lume/check.test.js',
  // r346: app composition integrity gate (pure tools/lume CLI).
  'tools/lume/composition.js',
  'tools/lume/composition.test.js',
  // r347: JS <-> .d.ts bidirectional contract drift gate (pure tools/lume CLI).
  'tools/lume/contract.js',
  'tools/lume/contract.test.js',
  // r392: optional wrist component library (pure JS runtime module, no firmware).
  'runtime/wrist.js',
];

function gitChanged(base, paths) {
  const head = execFileSync('git',
    ['diff', '--name-only', base, 'HEAD', '--', ...paths],
    { cwd: root, encoding: 'utf8' }).trim();
  const work = execFileSync('git',
    ['diff', '--name-only', base, '--', ...paths],
    { cwd: root, encoding: 'utf8' }).trim();
  return [...new Set((head + '\n' + work).split('\n').filter(Boolean))];
}

module.exports = { ALLOWED, gitChanged };
