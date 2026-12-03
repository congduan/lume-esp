/* r290 K7 renderer dependency cut. Historical app-only diff guards allow only
 * these intentional firmware edits; unrelated firmware changes still fail. */
module.exports = [
  'firmware/components/lume-board/lume_display_render.c',
  'firmware/components/lume-board/lume_touch_render.c',
  'firmware/components/lume-ui-bridge/lume_ui_bridge_render.c',
  'firmware/components/lume-engine/lume_image.c',
  'firmware/components/lvgl/CMakeLists.txt',
  'firmware/components/lume-image-codecs/CMakeLists.txt',
  'firmware/components/lume-image-codecs/LICENSE.txt',
  'firmware/components/lume-image-codecs/TJPGD-LICENSE.txt',
  'firmware/components/lume-image-codecs/VENDOR.md',
  'firmware/components/lume-image-codecs/include/lodepng.h',
  'firmware/components/lume-image-codecs/include/tjpgd.h',
  'firmware/components/lume-image-codecs/include/tjpgdcnf.h',
  'firmware/components/lume-image-codecs/lodepng.c',
  'firmware/components/lume-image-codecs/tjpgd.c',
  'firmware/sdkconfig.r290-on',
  'firmware/sdkconfig.r290-on-perf',
  // r296 S1: standalone lume-render library mounted as a git submodule.
  'firmware/components/lume-render/lume-render-ext',
  // r299 TE/SRAM work and r300 ON-only render scheduling/animation helpers.
  'firmware/components/lume-board/Kconfig.projbuild',
  'firmware/components/lume-board/lume_te_sync.h',
  'firmware/sdkconfig.r299-orig-off',
  'firmware/components/lume-ui-bridge/lume_render_anim.h',
  'firmware/components/lume-ui-bridge/lume_render_suppress.h',
  'firmware/components/lume-ui-bridge/lume_wake_edge.h',
];
