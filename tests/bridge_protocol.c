/* Host protocol ABI check: numeric prelude IDs, fixed-size queue record and
 * (r43b) the push-channel frame constants / bytecode payload header. */
#include "lume_ui_bridge.h"
#include "lume_frame.h"
#include "lume_bytecode.h"
_Static_assert(LUME_ATTR_TEXT == 0 && LUME_ATTR_PARENT == 6, "M1 ABI");
_Static_assert(LUME_ATTR_FLEX_FLOW == 7 && LUME_ATTR_FLEX_MAIN_ALIGN == 8 &&
               LUME_ATTR_FLEX_CROSS_ALIGN == 9 && LUME_ATTR_PADDING == 10 &&
               LUME_ATTR_GAP == 11 && LUME_ATTR_RADIUS == 12 &&
               LUME_ATTR_BORDER_WIDTH == 13 && LUME_ATTR_BORDER_COLOR == 14 &&
               LUME_ATTR_OPACITY == 15 && LUME_ATTR_WIDTH_PCT == 16 &&
               LUME_ATTR_HEIGHT_PCT == 17 && LUME_ATTR_X == 18 &&
               LUME_ATTR_Y == 19, "M3 ABI");
_Static_assert(LUME_NODE_ARC == 5, "arc node id");
_Static_assert(LUME_ATTR_ARC_VALUE == 24 && LUME_ATTR_ARC_START == 25 &&
               LUME_ATTR_ARC_END == 26 && LUME_ATTR_ARC_THICKNESS == 27 &&
               LUME_ATTR_ARC_TRACK == 28 && LUME_ATTR_ARC_COLOR == 29,
               "arc attribute ids");
_Static_assert(LUME_ATTR_ARC_COLOR == 29, "arc colour id");
_Static_assert(LUME_ATTR_PAD_TOP == 30 && LUME_ATTR_PAD_RIGHT == 31 &&
               LUME_ATTR_PAD_BOTTOM == 32 && LUME_ATTR_PAD_LEFT == 33 &&
               LUME_ATTR_MARGIN == 34 && LUME_ATTR_MARGIN_TOP == 35 &&
               LUME_ATTR_MARGIN_RIGHT == 36 && LUME_ATTR_MARGIN_BOTTOM == 37 &&
               LUME_ATTR_MARGIN_LEFT == 38 && LUME_ATTR_FLEX_GROW == 39 &&
               LUME_ATTR_ALIGN_TARGET == 40 && LUME_ATTR_ALIGN_OFS_X == 41 &&
               LUME_ATTR_ALIGN_OFS_Y == 42, "layout extension attribute ids");
_Static_assert(LUME_ATTR_WIDTH_AUTO == 43 && LUME_ATTR_HEIGHT_AUTO == 44 &&
               LUME_ATTR_MIN_WIDTH == 45 && LUME_ATTR_MAX_WIDTH == 46 &&
               LUME_ATTR_MIN_HEIGHT == 47 && LUME_ATTR_MAX_HEIGHT == 48 &&
               LUME_ATTR_TRANSLATE_X == 49 && LUME_ATTR_TRANSLATE_X_PCT == 50 &&
               LUME_ATTR_TRANSLATE_Y == 51 && LUME_ATTR_TRANSLATE_Y_PCT == 52 &&
               LUME_ATTR_TEXT_ALIGN == 53 && LUME_ATTR_TEXT_LONG_MODE == 54 &&
               LUME_ATTR_TEXT_FONT == 55 && LUME_ATTR_LETTER_SPACE == 56 &&
               LUME_ATTR_LINE_SPACE == 57,
               "sizing/text attribute ids");
/* r257: TEXT_COLOR is appended at the tail; 0xRRGGBB travels in the same
 * int32_t value slot as BG_COLOR (24 bits fit without a sign change). */
_Static_assert(LUME_ATTR_TEXT_COLOR == 58 &&
               sizeof(((lume_ui_msg_t *)0)->value) >= 3,
               "r257 text-colour id and 0xRRGGBB value slot");
_Static_assert(LUME_ALIGN_TARGET_PARENT == 0 && LUME_ALIGN_RIGHT_MID == 8,
               "align wire values");
_Static_assert(LUME_ALIGN_OUT_FIRST == LUME_ALIGN_OUT_TOP_LEFT &&
               LUME_ALIGN_OUT_TOP_LEFT == 9 && LUME_ALIGN_OUT_BOTTOM_MID == 13 &&
               LUME_ALIGN_OUT_RIGHT_MID == 19 &&
               LUME_ALIGN_OUT_RIGHT_BOTTOM == 20, "outside align wire values");
_Static_assert(LUME_TEXT_ALIGN_LEFT == 0 && LUME_TEXT_ALIGN_AUTO == 3 &&
               LUME_TEXT_LONG_WRAP == 0 && LUME_TEXT_LONG_CLIP == 4,
               "text layout wire values");
_Static_assert(sizeof(lume_ui_msg_t) <= 128, "bounded copy message");
_Static_assert(LUME_TEXT_LIMIT == 256 && LUME_TEXT_MAX == 64,
               "text payload limits");
_Static_assert(LUME_NODE_CANVAS == 3 && LUME_OP_CANVAS_DRAW == 6 &&
               LUME_OP_CANVAS_INVALIDATE == 7 && LUME_OP_CANVAS_BATCH == 11 &&
               LUME_OP_CANVAS_PATH_DEFINE == 12 && LUME_OP_CANVAS_PATH_DRAW == 13,
               "canvas wire ids");
/* r48: canvas draw opcodes, ARC appended at the tail (5), existing values
 * unchanged. Locked here so a renumber breaks the host ABI check. */
_Static_assert(LUME_DRAW_CLEAR == 0 && LUME_DRAW_RECT == 1 &&
               LUME_DRAW_LINE == 2 && LUME_DRAW_CIRCLE == 3 &&
               LUME_DRAW_TEXT == 4 && LUME_DRAW_ARC == 5,
               "r48 canvas draw opcode ids (ARC appended at tail)");
_Static_assert(LUME_DRAW_FILL_CIRCLE == 6 && LUME_DRAW_FILL_ELLIPSE == 7 &&
               LUME_DRAW_ELLIPSE == 8, "r89 canvas primitives appended at tail");
_Static_assert(LUME_NODE_IMAGE == 4 && LUME_OP_IMAGE_SOURCE == 10, "image wire ids");
_Static_assert(LUME_FLEX_SPACE_BETWEEN == 3 && LUME_FLEX_CROSS_STRETCH == 3,
               "axis-specific align wire values");
/* r46: FIRSTFRAME / TRANSITION_COVER are appended at the op-enum tail
 * (after CANVAS_PATH_DRAW=13), never renumbering existing IDs. */
_Static_assert(LUME_OP_CANVAS_PATH_DRAW == 13 && LUME_OP_FIRSTFRAME == 14 &&
               LUME_OP_TRANSITION_COVER == 15,
               "r46 FIRSTFRAME / TRANSITION_COVER op ids (appended at tail)");
/* r81: canvas sprite ops are appended at the tail; existing IDs unchanged. */
_Static_assert(LUME_OP_CANVAS_SPRITE_DEFINE == 18 && LUME_OP_CANVAS_SPRITE_DRAW == 19,
               "r81 canvas sprite op ids (appended at tail)");
_Static_assert(LUME_CANVAS_SPRITES == 8, "sprite slot count mirrors the JS 1..8 API");
/* r303: deferred raycast ops (16/17) and retained-path wire limits. The ON
 * renderer consumes these records; the numeric ids and payload bounds are ABI. */
_Static_assert(LUME_OP_RAYCAST_RENDER == 16 && LUME_OP_RAYCAST_BARRIER == 17,
               "r286 raycast wire ids (appended before sprite ops)");
_Static_assert(LUME_CANVAS_PATHS == 8 && LUME_CANVAS_PATH_SEG_MAX == 240 &&
               LUME_CANVAS_PATH_BUDGET == 32u * 1024u &&
               sizeof(lume_canvas_line_t) == 16,
               "r303 retained path slot / segment / budget limits");
/* r298: retained static canvas sub-layer op appended at tail (20); 0..19 unchanged. */
_Static_assert(LUME_OP_CANVAS_LAYER_FREEZE == 20 &&
               LUME_CANVAS_LAYER_OP_FREEZE == 0 &&
               LUME_CANVAS_LAYER_OP_RESTORE == 1 &&
               LUME_CANVAS_LAYER_OP_INVALIDATE == 2 &&
               LUME_CANVAS_STATIC_BUDGET == 480u * 480u * 2u,
               "r298 canvas static layer wire ids (appended at tail)");
_Static_assert(LUME_OP_INTERP_CONFIG == 21,
               "r300 opt-in render interpolation wire id");

/* r43b: the "LUMB" frame variant and the 16-byte "LQBC" payload header must
 * stay in lockstep with tools/lume/protocol.js and lume_frame.c. */
_Static_assert(LUME_FRAME_MAGIC_LEN == 4, "4-byte frame magic");
_Static_assert(LUME_FRAME_HDR_LEN == 12, "12-byte frame header");
_Static_assert(LUME_FRAME_MAX_PAYLOAD == 256u * 1024u, "256 KiB max payload");
_Static_assert(LUME_FRAME_KIND_SOURCE == 0 && LUME_FRAME_KIND_CMD == 1 &&
               LUME_FRAME_KIND_BYTECODE == 2, "frame kind ids");
_Static_assert(LUME_FRAME_EV_BYTECODE == 7, "bytecode frame event id");
_Static_assert(LUME_BC_MAGIC_LEN == 4, "4-byte LQBC magic");
_Static_assert(LUME_BC_HDR_LEN == 16, "16-byte bytecode payload header");
_Static_assert(LUME_BC_OFF_MAJOR == 4 && LUME_BC_OFF_MINOR == 5 &&
               LUME_BC_OFF_PATCH == 6 && LUME_BC_OFF_BCVER == 7 &&
               LUME_BC_OFF_RESERVED == 8 && LUME_BC_OFF_BODYLEN == 12,
               "bytecode header field offsets");
_Static_assert(LUME_BC_OFF_BODYLEN + 4 == LUME_BC_HDR_LEN,
               "body_len field ends at the header boundary");

int main(void) { return 0; }
