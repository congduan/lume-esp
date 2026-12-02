/* Intentional K1/K2 renderer source additions against historical app baselines.
 * This is a closed list: unrelated firmware changes still fail those guards. */
module.exports = [
  'firmware/components/lume-render/CMakeLists.txt',
  'firmware/components/lume-render/Kconfig',
  'firmware/components/lume-render/include/lume_render.h',
  'firmware/components/lume-render/include/lume_render_font.h',
  'firmware/components/lume-render/include/lume_render_layout.h',
  'firmware/components/lume-render/lume_render.c',
  'firmware/components/lume-render/lume_render_text.c',
  'firmware/components/lume-render/lume_render_font.c',
  'firmware/components/lume-render/lume_render_fonts.c',
  'firmware/components/lume-render/lume_render_layout.c',
  'firmware/components/lume-render/gen_fonts.py',
  'firmware/components/lume-ui-bridge/include/lume_raster.h',
  'firmware/sdkconfig.lume-render',
  // r285 K4: raw point read + retained hit pipeline (compile-gated default off).
  'firmware/components/lume-board/CMakeLists.txt',
  'firmware/components/lume-board/lume_touch.c',
  'firmware/components/lume-board/lume_touch_raw.c',
  'firmware/components/lume-board/include/lume_touch_raw.h',
  'firmware/components/lume-render/lume_render_hit.c',
  'firmware/components/lume-render/include/lume_render_hit.h',
  // r286 K5: option-on bridge output layer (compile-gated behind the same switch).
  'firmware/components/lume-ui-bridge/CMakeLists.txt',
  'firmware/components/lume-ui-bridge/lume_ui_bridge.c',
  'firmware/components/lume-ui-bridge/lume_render_output.c',
  'firmware/components/lume-ui-bridge/include/lume_render_output.h',
  'firmware/components/lume-ui-bridge/include/lume_render_compat.h',
  'firmware/components/lume-board/lume_board.c',
  'firmware/components/lume-board/lume_display.c',
];
