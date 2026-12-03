#pragma once
/* r300 P1/P2: Dependency-free integer animation and interpolation state machine
 * for CONFIG_LUME_RENDER_ENGINE=y. Zero malloc, zero float, static table.
 * Compiled only on the ON path and host harnesses; OFF/LVGL never includes this. */
#include <stdint.h>
#include <stddef.h>
#include <stdbool.h>
#include <string.h>

#define LUME_RENDER_ANIM_MAX 64

typedef struct {
    uint16_t node_id;
    uint8_t  attr;
    uint8_t  easing;     /* 0=LINEAR, 1=IN, 2=OUT, 3=IN_OUT (matches lume_easing_t) */
    uint8_t  active;
    uint8_t  is_interp;  /* 0=explicit lume.anim, 1=opt-in P2 numeric interpolation */
    int32_t  from;
    int32_t  to;
    int64_t  start_us;
    int64_t  duration_us;
    uint32_t token;      /* 0 = no completion callback */
} lume_render_anim_slot_t;

typedef struct {
    lume_render_anim_slot_t slots[LUME_RENDER_ANIM_MAX];
    uint16_t active_count;
} lume_render_anim_table_t;

typedef struct {
    uint16_t node_id;
    uint8_t  attr;
    int32_t  value;
} lume_render_anim_update_t;

static inline void lume_render_anim_init(lume_render_anim_table_t *tbl)
{
    if (!tbl) return;
    memset(tbl, 0, sizeof(*tbl));
}

static inline void lume_render_anim_reset(lume_render_anim_table_t *tbl)
{
    lume_render_anim_init(tbl);
}

static inline bool lume_render_anim_has_active(const lume_render_anim_table_t *tbl)
{
    return tbl != NULL && tbl->active_count > 0u;
}

/* Q16 fixed-point (0..65536) integer easing curves matching LVGL's four
 * animation paths: linear, cubic ease-in, cubic ease-out, cubic ease-in-out. */
static inline int32_t lume_render_anim_ease_q16(int32_t t_q16, uint8_t easing)
{
    if (t_q16 <= 0) return 0;
    if (t_q16 >= 65536) return 65536;
    uint64_t t = (uint64_t)t_q16;
    switch (easing) {
        case 1u: { /* LUME_EASE_IN: t^3 */
            uint64_t t2 = (t * t) >> 16;
            return (int32_t)((t2 * t) >> 16);
        }
        case 2u: { /* LUME_EASE_OUT: 1 - (1 - t)^3 */
            uint64_t u = 65536ULL - t;
            uint64_t u2 = (u * u) >> 16;
            return (int32_t)(65536ULL - ((u2 * u) >> 16));
        }
        case 3u: { /* LUME_EASE_IN_OUT: 3t^2 - 2t^3 */
            uint64_t t2 = (t * t) >> 16;
            uint64_t t3 = (t2 * t) >> 16;
            int64_t v = (int64_t)(3ULL * t2) - (int64_t)(2ULL * t3);
            if (v < 0) v = 0;
            if (v > 65536) v = 65536;
            return (int32_t)v;
        }
        default: /* LUME_EASE_LINEAR */
            return t_q16;
    }
}

static inline int32_t lume_render_anim_eval(int32_t from, int32_t to,
                                            int64_t elapsed_us,
                                            int64_t duration_us,
                                            uint8_t easing)
{
    if (duration_us <= 0 || elapsed_us >= duration_us) return to;
    if (elapsed_us <= 0 || from == to) return from;
    int32_t t_q16 = (int32_t)((elapsed_us * 65536LL) / duration_us);
    int32_t e_q16 = lume_render_anim_ease_q16(t_q16, easing);
    int64_t diff = (int64_t)to - (int64_t)from;
    int64_t delta;
    if (diff >= 0) {
        delta = (diff * (int64_t)e_q16 + 32768LL) / 65536LL;
    } else {
        delta = -(((-diff) * (int64_t)e_q16 + 32768LL) / 65536LL);
    }
    return from + (int32_t)delta;
}

/* r302: 24-bit colour attributes still occupy one int32 slot (0xRRGGBB), but
 * interpolate R/G/B independently. Reusing the Q16 easing above with the same
 * round-at-half rule makes a linear midpoint bit-exact with mmBlendHex's
 * (s*a + d*(256-a) + 128) >> 8; a packed-value lerp would bleed carries between
 * channels (0xFF0000 -> 0 at t=0.5 gives 0x7F8000 instead of 0x800000).
 * Local wire constant mirrors LUME_ATTR_BG_COLOR so this header stays
 * dependency-free; tests/r300_anim_fsm.c asserts the two agree. */
#define LUME_RENDER_ANIM_ATTR_BG_COLOR 1u

static inline int32_t lume_render_anim_eval_color(int32_t from, int32_t to,
                                                  int64_t elapsed_us,
                                                  int64_t duration_us,
                                                  uint8_t easing)
{
    if (duration_us <= 0 || elapsed_us >= duration_us) return to;
    if (elapsed_us <= 0 || from == to) return from;
    int32_t t_q16 = (int32_t)((elapsed_us * 65536LL) / duration_us);
    int32_t e = lume_render_anim_ease_q16(t_q16, easing);
    uint32_t w = (uint32_t)e, inv = 65536u - w;
    uint32_t f = (uint32_t)from & 0xFFFFFFu;
    uint32_t d = (uint32_t)to & 0xFFFFFFu;
    uint32_t r = (((f >> 16) & 255u) * inv + ((d >> 16) & 255u) * w + 32768u) >> 16;
    uint32_t g = (((f >> 8) & 255u) * inv + ((d >> 8) & 255u) * w + 32768u) >> 16;
    uint32_t b = ((f & 255u) * inv + (d & 255u) * w + 32768u) >> 16;
    return (int32_t)((r << 16) | (g << 8) | b);
}

static inline int32_t lume_render_anim_eval_attr(int32_t from, int32_t to,
                                                 int64_t elapsed_us,
                                                 int64_t duration_us,
                                                 uint8_t attr, uint8_t easing)
{
    if (attr == LUME_RENDER_ANIM_ATTR_BG_COLOR)
        return lume_render_anim_eval_color(from, to, elapsed_us, duration_us, easing);
    return lume_render_anim_eval(from, to, elapsed_us, duration_us, easing);
}

static inline int lume_render_anim_find(const lume_render_anim_table_t *tbl,
                                        uint16_t node_id, uint8_t attr)
{
    if (!tbl || tbl->active_count == 0u) return -1;
    for (int i = 0; i < LUME_RENDER_ANIM_MAX; i++) {
        if (tbl->slots[i].active &&
            tbl->slots[i].node_id == node_id &&
            tbl->slots[i].attr == attr) {
            return i;
        }
    }
    return -1;
}

/* Sample the current interpolated value of an active animation (if any).
 * Returns true when an active slot exists for (node_id, attr). */
static inline bool lume_render_anim_sample(const lume_render_anim_table_t *tbl,
                                           uint16_t node_id, uint8_t attr,
                                           int64_t now_us, int32_t *out_val)
{
    int idx = lume_render_anim_find(tbl, node_id, attr);
    if (idx < 0) return false;
    const lume_render_anim_slot_t *s = &tbl->slots[idx];
    if (out_val) {
        *out_val = lume_render_anim_eval_attr(s->from, s->to,
                                              now_us - s->start_us,
                                              s->duration_us, s->attr, s->easing);
    }
    return true;
}

/* Cancel one (node_id, attr) animation without emitting a completion token. */
static inline bool lume_render_anim_cancel(lume_render_anim_table_t *tbl,
                                           uint16_t node_id, uint8_t attr)
{
    int idx = lume_render_anim_find(tbl, node_id, attr);
    if (idx < 0) return false;
    tbl->slots[idx].active = 0u;
    tbl->slots[idx].token = 0u;
    if (tbl->active_count > 0u) tbl->active_count--;
    return true;
}

/* Cancel every animation belonging to node_id (on node remove or id reuse). */
static inline void lume_render_anim_cancel_node(lume_render_anim_table_t *tbl,
                                                uint16_t node_id)
{
    if (!tbl || tbl->active_count == 0u) return;
    for (int i = 0; i < LUME_RENDER_ANIM_MAX; i++) {
        if (tbl->slots[i].active && tbl->slots[i].node_id == node_id) {
            tbl->slots[i].active = 0u;
            tbl->slots[i].token = 0u;
            if (tbl->active_count > 0u) tbl->active_count--;
        }
    }
}

/* Start or replace an animation on (node_id, attr). Replacing an existing slot
 * discards its old completion token (matching LVGL / prelude semantics). */
static inline bool lume_render_anim_start(lume_render_anim_table_t *tbl,
                                          uint16_t node_id, uint8_t attr,
                                          int32_t from, int32_t to,
                                          uint32_t duration_ms, uint8_t easing,
                                          uint32_t token, int64_t now_us,
                                          uint8_t is_interp)
{
    if (!tbl || node_id == 0u || duration_ms == 0u || easing > 3u) return false;
    int idx = lume_render_anim_find(tbl, node_id, attr);
    if (idx < 0) {
        for (int i = 0; i < LUME_RENDER_ANIM_MAX; i++) {
            if (!tbl->slots[i].active) {
                idx = i;
                break;
            }
        }
        if (idx < 0) return false;
        tbl->active_count++;
    }
    lume_render_anim_slot_t *s = &tbl->slots[idx];
    s->node_id = node_id;
    s->attr = attr;
    s->easing = easing;
    s->active = 1u;
    s->is_interp = is_interp;
    s->from = from;
    s->to = to;
    s->start_us = now_us;
    s->duration_us = (int64_t)duration_ms * 1000LL;
    s->token = token;
    return true;
}

/* Advance all active animations to now_us.
 * Writes current attribute values into out_updates (up to max_updates) and
 * finished non-zero tokens into out_tokens (up to max_tokens).
 * Returns the number of updates emitted. */
static inline size_t lume_render_anim_step(lume_render_anim_table_t *tbl,
                                           int64_t now_us,
                                           lume_render_anim_update_t *out_updates,
                                           size_t max_updates,
                                           uint32_t *out_tokens,
                                           size_t max_tokens,
                                           size_t *out_token_count)
{
    size_t u_count = 0;
    size_t t_count = 0;
    if (out_token_count) *out_token_count = 0;
    if (!tbl || tbl->active_count == 0u) return 0;

    for (int i = 0; i < LUME_RENDER_ANIM_MAX; i++) {
        lume_render_anim_slot_t *s = &tbl->slots[i];
        if (!s->active) continue;
        int64_t elapsed = now_us - s->start_us;
        int32_t val = lume_render_anim_eval_attr(s->from, s->to, elapsed,
                                                 s->duration_us, s->attr, s->easing);
        if (out_updates && u_count < max_updates) {
            out_updates[u_count].node_id = s->node_id;
            out_updates[u_count].attr = s->attr;
            out_updates[u_count].value = val;
            u_count++;
        }
        if (elapsed >= s->duration_us) {
            uint32_t tok = s->token;
            s->active = 0u;
            s->token = 0u;
            if (tbl->active_count > 0u) tbl->active_count--;
            if (tok != 0u && out_tokens && t_count < max_tokens) {
                out_tokens[t_count++] = tok;
            }
        }
    }
    if (out_token_count) *out_token_count = t_count;
    return u_count;
}
