The standalone LodePNG 20230410 and TJpgDec R0.03 sources were copied from
the LVGL 9.3.0 vendor tree with their licenses. They are image codecs used by
`lume_image.c`, not LVGL display, object, or rendering code.

Local changes to make the copies independent of LVGL:

- LodePNG uses libc allocation and memory functions, replaces the optional
  LVGL file IO with libc file IO (disabled in firmware builds),
  and returns a plain RGBA buffer rather than an `lv_draw_buf_t` wrapper.
- TJpgDec removes the `LV_USE_TJPGD` configuration gate and LVGL config include;
  its decoder implementation and pixel format remain unchanged.

The LVGL fallback still compiles and uses its original vendor sources. Keep
the standalone codec versions in sync when updating that fallback.
