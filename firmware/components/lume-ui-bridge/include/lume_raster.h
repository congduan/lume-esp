/* Canonical anti-aliased RGB565 rasteriser now lives in the standalone
 * lume-render submodule (r296 S1). Keep this forwarding header so both
 * CONFIG_LUME_RENDER_ENGINE=n (LVGL bridge) and host harnesses keep working
 * with unchanged include paths. */
#include "../../lume-render/lume-render-ext/include/lume/lume_raster.h"
