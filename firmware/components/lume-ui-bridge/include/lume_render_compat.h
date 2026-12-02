#pragma once
/* K5 internal shim: lume_render.h (K1) and lume_ui_bridge.h (M1) each declare
 * global enumerators named LUME_DRAW_RECT / LUME_DRAW_ARC / LUME_DRAW_TEXT and
 * a typedef lume_text_align_t. They were never included in one translation
 * unit before K5. Rename ONLY the render-side tokens here, then restore the
 * macros so the bridge-side canvas opcodes keep their wire names. Include
 * lume_ui_bridge.h before this header. */
#define LUME_DRAW_RECT    LUME_RKIND_RECT
#define LUME_DRAW_ARC     LUME_RKIND_ARC
#define LUME_DRAW_TEXT    LUME_RKIND_TEXT
#define lume_text_align_t lume_render_text_align_t
#include "lume_render.h"
#undef LUME_DRAW_RECT
#undef LUME_DRAW_ARC
#undef LUME_DRAW_TEXT
#undef lume_text_align_t
