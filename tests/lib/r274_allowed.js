/* Intentional K1 renderer source additions against historical app baselines.
 * This is a closed list: unrelated firmware changes still fail those guards. */
module.exports = [
  'firmware/components/lume-render/CMakeLists.txt',
  'firmware/components/lume-render/Kconfig',
  'firmware/components/lume-render/include/lume_render.h',
  'firmware/components/lume-render/lume_render.c',
  'firmware/components/lume-ui-bridge/include/lume_raster.h',
];
